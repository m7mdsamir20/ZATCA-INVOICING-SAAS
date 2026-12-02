import type { ZatcaEnv } from './csr.js';

/** Base URLs (docs/ZATCA.md §1). */
export const ZATCA_BASE_URL: Record<ZatcaEnv, string> = {
  sandbox: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal',
  simulation: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation',
  production: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core',
};

/** binarySecurityToken + secret from a CSID response: the Basic-auth pair of every later call. */
export interface ZatcaCredentials {
  token: string;
  secret: string;
}

export interface CsidResult extends ZatcaCredentials {
  requestId: string;
}

export interface ZatcaMessage {
  type?: string;
  code?: string | null;
  category?: string | null;
  message: string;
}

export interface DocumentRequest {
  invoiceHash: string;
  uuid: string;
  /** The signed XML; sent base64-encoded. */
  xml: string;
}

/**
 * Outcome of a compliance check, clearance or reporting call. `accepted` covers 200/202 and the
 * "already submitted" answers (208 clearance, 409 reporting). `retry` = not a verdict on the
 * document (network, 401, 429, 5xx): send the same XML again later.
 */
export interface DocumentResult {
  status: number;
  accepted: boolean;
  retry: boolean;
  /** Clearance: the stamped XML ZATCA returns (decoded). */
  clearedXml?: string;
  /** 303 on clearance: clearance is switched off, report the document instead. */
  useReporting?: boolean;
  warnings: ZatcaMessage[];
  errors: ZatcaMessage[];
}

export class ZatcaError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errors: ZatcaMessage[],
    /** True when the call may succeed later unchanged (network, 5xx, 429). */
    readonly retry: boolean,
  ) {
    super(message);
    this.name = 'ZatcaError';
  }
}

export interface ZatcaClientOptions {
  env: ZatcaEnv;
  /** Overrides the official URL — tests and a local mock only. */
  baseUrl?: string;
  /** ar | en: language of ZATCA's messages. */
  language?: 'ar' | 'en';
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const basic = (c: ZatcaCredentials) => `Basic ${Buffer.from(`${c.token}:${c.secret}`, 'utf8').toString('base64')}`;

function messages(list: unknown): ZatcaMessage[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null)
    .map((m) => ({
      type: typeof m.type === 'string' ? m.type : undefined,
      code: typeof m.code === 'string' ? m.code : null,
      category: typeof m.category === 'string' ? m.category : null,
      message: typeof m.message === 'string' ? m.message : JSON.stringify(m),
    }));
}

/** The error list in any of ZATCA's shapes: {errors: []}, {validationResults: {errorMessages}}, {code, message}. */
function errorsOf(body: unknown): ZatcaMessage[] {
  if (typeof body === 'string') return body ? [{ message: body }] : [];
  if (typeof body !== 'object' || body === null) return [];
  const b = body as Record<string, unknown>;
  const vr = b.validationResults as Record<string, unknown> | undefined;
  const list = [...messages(b.errors), ...messages(vr?.errorMessages)];
  if (list.length === 0 && typeof b.message === 'string') list.push({ code: typeof b.code === 'string' ? b.code : null, message: b.message });
  return list;
}

const warningsOf = (body: unknown) =>
  messages(((body as Record<string, unknown> | null)?.validationResults as Record<string, unknown> | undefined)?.warningMessages);

const retryable = (status: number) => status === 0 || status === 401 || status === 429 || status >= 500;

/**
 * ZATCA e-invoicing API (developer-portal Swagger, docs/ZATCA.md §2). Every call sends
 * Accept-Version: V2. Credentials and OTPs are only ever put in headers, never logged here.
 */
export class ZatcaClient {
  private readonly baseUrl: string;
  private readonly language: 'ar' | 'en';
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ZatcaClientOptions) {
    this.baseUrl = (options.baseUrl ?? ZATCA_BASE_URL[options.env]).replace(/\/+$/, '');
    this.language = options.language ?? 'ar';
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchImpl = options.fetch ?? fetch;
  }

  private async call(method: 'POST' | 'PATCH', path: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; body: unknown }> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Version': 'V2', 'Accept-Language': this.language, ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'manual',
      });
    } catch (err) {
      const reason = err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'network';
      throw new ZatcaError(`ZATCA unreachable (${reason})`, 0, [{ code: reason, message: reason }], true);
    }
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* plain-text answers, e.g. 406 */
    }
    return { status: res.status, body: parsed };
  }

  private async csid(method: 'POST' | 'PATCH', path: string, headers: Record<string, string>, body: unknown): Promise<CsidResult> {
    const { status, body: res } = await this.call(method, path, headers, body);
    const b = (res ?? {}) as Record<string, unknown>;
    if (status === 200 && typeof b.binarySecurityToken === 'string' && typeof b.secret === 'string') {
      return { token: b.binarySecurityToken, secret: b.secret, requestId: String(b.requestID ?? '') };
    }
    throw new ZatcaError(`ZATCA ${path} failed (${status})`, status, errorsOf(res), retryable(status));
  }

  /** Step 1: compliance CSID. The OTP is used here once and must not be stored. */
  complianceCsid(csrBase64: string, otp: string): Promise<CsidResult> {
    return this.csid('POST', '/compliance', { OTP: otp }, { csr: csrBase64 });
  }

  /** Step 3: production CSID, authenticated with the compliance CSID. */
  productionCsid(compliance: ZatcaCredentials, complianceRequestId: string): Promise<CsidResult> {
    return this.csid('POST', '/production/csids', { Authorization: basic(compliance) }, { compliance_request_id: complianceRequestId });
  }

  /** Renewal: a new CSR and a new OTP, authenticated with the current production CSID. */
  renewProductionCsid(production: ZatcaCredentials, csrBase64: string, otp: string): Promise<CsidResult> {
    return this.csid('PATCH', '/production/csids', { Authorization: basic(production), OTP: otp }, { csr: csrBase64 });
  }

  private async document(path: string, credentials: ZatcaCredentials, doc: DocumentRequest, extra: Record<string, string>): Promise<DocumentResult> {
    const body = { invoiceHash: doc.invoiceHash, uuid: doc.uuid, invoice: Buffer.from(doc.xml, 'utf8').toString('base64') };
    let status: number;
    let res: unknown;
    try {
      ({ status, body: res } = await this.call('POST', path, { Authorization: basic(credentials), ...extra }, body));
    } catch (err) {
      if (err instanceof ZatcaError) return { status: 0, accepted: false, retry: true, warnings: [], errors: err.errors };
      throw err;
    }
    const b = (res ?? {}) as Record<string, unknown>;
    const cleared = typeof b.clearedInvoice === 'string' ? Buffer.from(b.clearedInvoice, 'base64').toString('utf8') : undefined;
    const alreadyDone = (path.includes('clearance') && status === 208) || (path.includes('reporting') && status === 409);
    return {
      status,
      accepted: status === 200 || status === 202 || alreadyDone,
      retry: retryable(status),
      ...(cleared ? { clearedXml: cleared } : {}),
      ...(status === 303 ? { useReporting: true } : {}),
      warnings: warningsOf(res),
      errors: status === 200 || status === 202 ? [] : errorsOf(res),
    };
  }

  /** Step 2: one compliance check document, authenticated with the compliance CSID. */
  complianceCheck(compliance: ZatcaCredentials, doc: DocumentRequest): Promise<DocumentResult> {
    return this.document('/compliance/invoices', compliance, doc, {});
  }

  /** Standard (B2B) documents: synchronous clearance. */
  clearance(production: ZatcaCredentials, doc: DocumentRequest): Promise<DocumentResult> {
    return this.document('/invoices/clearance/single', production, doc, { 'Clearance-Status': '1' });
  }

  /** Simplified (B2C) documents, and standard ones when clearance is off (303). */
  reporting(production: ZatcaCredentials, doc: DocumentRequest): Promise<DocumentResult> {
    return this.document('/invoices/reporting/single', production, doc, { 'Clearance-Status': '0' });
  }
}
