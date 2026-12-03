import { createPublicKey, generateKeyPairSync, randomBytes, verify, X509Certificate } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { children, readItem } from '../der.js';
import { invoiceHash, parseXml } from '../hash.js';
import { issueTestCertificate } from './self-signed.js';

export interface MockZatcaOptions {
  /** The OTP the mock accepts (the developer portal's fixed one is 123345). */
  otp?: string;
}

/** A document the mock received on clearance or reporting. */
export interface MockDocument {
  uuid: string;
  path: string;
  xml: string;
}

interface Issued {
  token: string;
  secret: string;
  kind: 'compliance' | 'production';
  requestId: string;
  publicKey: ReturnType<typeof createPublicKey>;
  checks: number;
}

/** Calls the mock received, without secrets: for assertions in tests. */
export interface MockCall {
  method: string;
  path: string;
  hasOtp: boolean;
  acceptVersion: string | undefined;
}

/**
 * A local stand-in for ZATCA's onboarding API, for tests: issues test certificates for the CSR's
 * own public key, checks the OTP, Basic auth, Accept-Version, the invoice hash and the ECDSA
 * signature of compliance documents, and refuses the production CSID before the checks. Clearance
 * and reporting check the same, refuse the wrong profile, and answer a repeated UUID as ZATCA does.
 * `failNext` makes the next call to a path answer with the given status and error.
 */
export class MockZatca {
  readonly calls: MockCall[] = [];
  private server?: Server;
  private readonly ca = generateKeyPairSync('ec', { namedCurve: 'secp256k1' }).privateKey;
  private readonly issued = new Map<string, Issued>();
  private readonly failures = new Map<string, { status: number; code: string; message: string }>();
  private serial = 1000n;
  /** Accepted clearance/reporting documents by UUID (a second send is "already submitted"). */
  readonly documents = new Map<string, MockDocument>();
  /** When true, clearance answers 303 (ZATCA switched clearance off): report instead. */
  clearanceOff = false;
  url = '';

  constructor(private readonly options: MockZatcaOptions = {}) {}

  failNext(path: string, status: number, code: string, message: string): void {
    this.failures.set(path, { status, code, message });
  }

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      void this.handle(req).then(({ status, body }) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this.url;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  private issue(kind: Issued['kind'], spki: Buffer, requestId: string, checks = 0): Issued {
    this.serial += 1n;
    const cert = issueTestCertificate({ issuerKey: this.ca, subjectPublicKey: spki, serial: this.serial });
    const entry: Issued = {
      token: Buffer.from(cert).toString('base64'),
      secret: randomBytes(24).toString('base64'),
      kind,
      requestId,
      publicKey: new X509Certificate(Buffer.from(cert, 'base64')).publicKey,
      checks,
    };
    this.issued.set(`${entry.token}:${entry.secret}`, entry);
    return entry;
  }

  private auth(req: IncomingMessage, kind: Issued['kind']): Issued | undefined {
    const header = req.headers.authorization ?? '';
    if (!header.startsWith('Basic ')) return undefined;
    const entry = this.issued.get(Buffer.from(header.slice(6), 'base64').toString('utf8'));
    return entry?.kind === kind ? entry : undefined;
  }

  private async handle(req: IncomingMessage): Promise<{ status: number; body: unknown }> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const path = (req.url ?? '').replace(/\/+$/, '');
    this.calls.push({ method: req.method ?? '', path, hasOtp: Boolean(req.headers.otp), acceptVersion: req.headers['accept-version'] as string | undefined });
    if (req.headers['accept-version'] !== 'V2') return { status: 406, body: 'This Version is not supported or not provided in the header.' };
    const failure = this.failures.get(path);
    if (failure) {
      this.failures.delete(path);
      return { status: failure.status, body: { errors: [{ code: failure.code, message: failure.message }] } };
    }
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
    } catch {
      return { status: 400, body: { errors: [{ code: 'Invalid-Request', message: 'Body is not JSON' }] } };
    }

    if (req.method === 'POST' && path === '/compliance') {
      if (!req.headers.otp) return { status: 400, body: { errors: [{ code: 'Missing-OTP', message: 'OTP is required field' }] } };
      if (req.headers.otp !== (this.options.otp ?? '123345')) return { status: 400, body: { errors: [{ code: 'Invalid-OTP', message: 'OTP is not valid' }] } };
      let spki: Buffer;
      try {
        const pem = Buffer.from(String(body.csr), 'base64').toString('utf8');
        const der = Buffer.from(pem.replace(/-----[A-Z ]+-----|\s/g, ''), 'base64');
        const info = children(der, readItem(der, 0))[0]!;
        const parts = children(der, info);
        spki = der.subarray(parts[2]!.start, parts[2]!.end);
        createPublicKey({ key: spki, format: 'der', type: 'spki' });
      } catch {
        return { status: 400, body: { errors: [{ code: 'Invalid-CSR', message: 'CSR could not be parsed' }] } };
      }
      const entry = this.issue('compliance', spki, String(Date.now()).padStart(13, '1'));
      return { status: 200, body: { requestID: Number(entry.requestId), dispositionMessage: 'ISSUED', binarySecurityToken: entry.token, secret: entry.secret, errors: null } };
    }

    if (req.method === 'POST' && path === '/compliance/invoices') {
      const entry = this.auth(req, 'compliance');
      if (!entry) return { status: 401, body: { status: 401, error: 'Unauthorized', message: '' } };
      const { errorMessages } = checkDocument(body, entry);
      if (errorMessages.length > 0) {
        return { status: 400, body: { validationResults: { infoMessages: [], warningMessages: [], errorMessages, status: 'ERROR' } } };
      }
      entry.checks += 1;
      return { status: 200, body: { validationResults: { infoMessages: [], warningMessages: [], errorMessages: [], status: 'PASS' } } };
    }

    if (req.method === 'POST' && path === '/production/csids') {
      const entry = this.auth(req, 'compliance');
      if (!entry) return { status: 401, body: { status: 401, error: 'Unauthorized', message: '' } };
      if (String(body.compliance_request_id) !== entry.requestId) return { status: 400, body: { errors: [{ code: 'Invalid-Request-ID', message: 'Request ID is not valid' }] } };
      if (entry.checks < 3) return { status: 400, body: { errors: [{ code: 'Missing-ComplianceSteps', message: 'Compliance steps for this CSID are not yet complete' }] } };
      const prod = this.issue('production', entry.publicKey.export({ type: 'spki', format: 'der' }), entry.requestId);
      return { status: 200, body: { requestID: Number(prod.requestId), dispositionMessage: 'ISSUED', binarySecurityToken: prod.token, secret: prod.secret } };
    }

    if (req.method === 'POST' && (path === '/invoices/clearance/single' || path === '/invoices/reporting/single')) {
      const entry = this.auth(req, 'production');
      if (!entry) return { status: 401, body: { status: 401, error: 'Unauthorized', message: '' } };
      const clearance = path.endsWith('clearance/single');
      if (clearance && this.clearanceOff) return { status: 303, body: { message: 'Clearance is deactivated. Please use the /invoices/reporting/single endpoint instead.' } };
      const { xml, uuid, simplified, errorMessages } = checkDocument(body, entry);
      if (errorMessages.length === 0 && clearance && simplified) errorMessages.push({ code: 'invoice-type', message: 'Simplified documents are reported, not cleared' });
      if (errorMessages.length === 0 && !clearance && !simplified && !this.clearanceOff) errorMessages.push({ code: 'invoice-type', message: 'Standard documents must be cleared' });
      if (errorMessages.length > 0) {
        return { status: 400, body: { validationResults: { infoMessages: [], warningMessages: [], errorMessages, status: 'ERROR' }, ...(clearance ? { clearanceStatus: 'NOT_CLEARED' } : { reportingStatus: 'NOT_REPORTED' }) } };
      }
      const again = this.documents.has(uuid);
      this.documents.set(uuid, { uuid, path, xml });
      const results = { infoMessages: [], warningMessages: [], errorMessages: [], status: 'PASS' };
      if (clearance) {
        // ZATCA returns the document with its own stamp; the mock marks it with a comment.
        const cleared = xml.replace('<Invoice', '<!-- cleared by MockZatca --><Invoice');
        return { status: again ? 208 : 200, body: { validationResults: results, clearanceStatus: 'CLEARED', clearedInvoice: Buffer.from(cleared, 'utf8').toString('base64') } };
      }
      return { status: again ? 409 : 200, body: { validationResults: results, reportingStatus: 'REPORTED' } };
    }

    return { status: 404, body: { message: 'Not found' } };
  }
}

/** Checks the hash, the ECDSA signature and the UUID of a signed document sent to the API. */
function checkDocument(body: Record<string, unknown>, entry: Issued) {
  const xml = Buffer.from(String(body.invoice ?? ''), 'base64').toString('utf8');
  const errorMessages: { code: string; message: string }[] = [];
  let uuid = '';
  let simplified = false;
  try {
    if (invoiceHash(xml) !== body.invoiceHash) errorMessages.push({ code: 'invalid-invoice-hash', message: 'The invoice hash API body does not match the (calculated) Hash of the XML' });
    const value = /<ds:SignatureValue>([^<]+)</.exec(xml)?.[1] ?? '';
    if (!verify('sha256', Buffer.from(String(body.invoiceHash), 'base64'), entry.publicKey, Buffer.from(value, 'base64'))) {
      errorMessages.push({ code: 'signature', message: 'Invalid signature' });
    }
    const root = parseXml(xml).documentElement;
    uuid = root?.getElementsByTagName('cbc:UUID')[0]?.textContent ?? '';
    if (uuid !== body.uuid) errorMessages.push({ code: 'uuid', message: 'UUID does not match' });
    simplified = root?.getElementsByTagName('cbc:InvoiceTypeCode')[0]?.getAttribute('name')?.startsWith('02') ?? false;
  } catch {
    errorMessages.push({ code: 'XSD', message: 'Invalid XML' });
  }
  return { xml, uuid, simplified, errorMessages };
}
