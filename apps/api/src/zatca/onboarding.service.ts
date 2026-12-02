import { createPrivateKey, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@zatca/db';
import type { ZatcaInvoiceType, ZatcaOnboardInput } from '@zatca/shared';
import {
  complianceInputs,
  createCsr,
  generateEgsKeyPair,
  readCertificate,
  runComplianceChecks,
  ZatcaClient,
  ZatcaError,
  type Seller,
  type ZatcaMessage,
} from '@zatca/zatca';
import type { TenantAuth } from '../auth/auth.types.js';
import { AuditService } from '../common/audit.service.js';
import { DatabaseService } from '../common/database.service.js';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { SecretBox } from '../common/secret-box.js';
import { CONFIG, type AppConfig } from '../config.js';
import { UnitVault } from './unit-vault.js';

/** Onboarding steps, in order. A failure keeps the unit at the step that failed. */
export type OnboardingStep = 'CSID' | 'CHECKS' | 'PRODUCTION' | 'ACTIVE';

/** A run that has not finished after this long is treated as dead (e.g. the server restarted). */
const RUN_TIMEOUT_MS = 5 * 60_000;
/** Second part of the CSR serial number: our solution's version. */
const SOLUTION = '1-EInvoicing|2-1.0';

/** What the API tells the browser about a unit. Never any key, token or secret. */
export interface ZatcaStatus {
  env: string;
  step: OnboardingStep | null;
  invoiceType: ZatcaInvoiceType | null;
  running: boolean;
  lastError: LastError | null;
  certSerial: string | null;
  certExpiresAt: Date | null;
  linkedAt: Date | null;
}

export interface LastError {
  step: OnboardingStep;
  /** ZATCA's HTTP status; 0 = ZATCA could not be reached. */
  status: number;
  /** True when trying again unchanged may work (network, ZATCA busy or down). */
  retry: boolean;
  messages: { code: string | null; message: string }[];
  /** For a refused compliance document: which one. */
  document?: string;
}

type Branch = NonNullable<Awaited<ReturnType<ReturnType<DatabaseService['tenant']>['branch']['findFirst']>>>;
type Company = NonNullable<Awaited<ReturnType<ReturnType<DatabaseService['tenant']>['tenant']['findFirst']>>>;
type Unit = NonNullable<Awaited<ReturnType<ReturnType<DatabaseService['tenant']>['egsUnit']['findFirst']>>>;

const isRunning = (unit: { runningSince: Date | null }) =>
  unit.runningSince !== null && unit.runningSince.getTime() > Date.now() - RUN_TIMEOUT_MS;

const short = (messages: ZatcaMessage[]) => messages.slice(0, 20).map((m) => ({ code: m.code ?? null, message: m.message.slice(0, 500) }));

/**
 * Links a branch with ZATCA as an EGS unit (docs/ZATCA.md §3): key pair + CSR → compliance CSID
 * (OTP) → compliance documents → production CSID. The run continues in the background after the
 * request returns; the page polls the status. Each step is saved as it succeeds, so a failed run
 * resumes from the step that failed — only the first step needs an OTP, which is never stored.
 */
@Injectable()
export class OnboardingService {
  private readonly logger = new Logger('ZatcaOnboarding');
  /** Runs in progress in this process (tests wait for them; shutdown could too). */
  readonly inFlight = new Set<Promise<void>>();

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
  ) {}

  private client(): ZatcaClient {
    return new ZatcaClient({
      env: this.config.ZATCA_ENV,
      ...(this.config.ZATCA_BASE_URL ? { baseUrl: this.config.ZATCA_BASE_URL } : {}),
    });
  }

  async status(auth: TenantAuth, branchId: string): Promise<ZatcaStatus> {
    const db = this.db.tenant(auth.tenantId);
    const branch = await db.branch.findFirst({ where: { id: branchId }, select: { id: true } });
    if (!branch) throw notFound();
    const unit = await db.egsUnit.findFirst({ where: { branchId, env: this.config.ZATCA_ENV } });
    return toStatus(this.config.ZATCA_ENV, unit);
  }

  async start(auth: TenantAuth, branchId: string, input: ZatcaOnboardInput): Promise<ZatcaStatus> {
    const db = this.db.tenant(auth.tenantId);
    const env = this.config.ZATCA_ENV;
    const branch = await db.branch.findFirst({ where: { id: branchId } });
    if (!branch) throw notFound();
    const company = await db.tenant.findFirst({ where: { id: auth.tenantId } });
    if (!company) throw notFound();
    if (!branch.isActive) throw badRequest('zatca.branchInactive');
    const seller = sellerOf(company, branch); // 400 when the address is incomplete

    let unit = await db.egsUnit.findFirst({ where: { branchId, env } });
    if (unit?.step === 'ACTIVE') throw conflict('zatca.alreadyLinked');
    if (unit && isRunning(unit)) throw conflict('zatca.busy');

    const needsCsid = !unit || unit.step === 'CSID';
    if (needsCsid && !input.otp) throw badRequest('validation', { otp: 'otp.required' });

    if (!unit) {
      unit = await this.createUnit(auth, branch, company, input.invoiceType);
    } else if (unit.step === 'CSID') {
      // Nothing was issued yet: rebuild the CSR from the current company/branch data and type.
      const vault = UnitVault.open(this.box, UnitVault.context(unit), unit.dekEnc);
      const privateKey = createPrivateKey(vault.open('privateKey', unit.privateKeyEnc));
      const csr = createCsr(csrInput(env, unit.unitUuid, company, branch, input.invoiceType), privateKey);
      await db.egsUnit.updateMany({ where: { id: unit.id }, data: { invoiceType: input.invoiceType, csrPem: csr.pem } });
      unit = { ...unit, invoiceType: input.invoiceType, csrPem: csr.pem };
    }

    // Claim the unit: only one run at a time, also across API processes.
    const claimed = await db.egsUnit.updateMany({
      where: { id: unit.id, OR: [{ runningSince: null }, { runningSince: { lt: new Date(Date.now() - RUN_TIMEOUT_MS) } }] },
      data: { runningSince: new Date(), lastError: Prisma.DbNull },
    });
    if (claimed.count === 0) throw conflict('zatca.busy');

    await this.audit.log({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: 'zatca.onboarding.started',
      entityType: 'EgsUnit',
      entityId: unit.id,
      meta: { env, step: unit.step, invoiceType: unit.invoiceType, branchId },
      ip: auth.ip,
    });

    const run = this.run(auth, unit.id, seller, input.otp).finally(() => this.inFlight.delete(run));
    this.inFlight.add(run);
    return toStatus(env, { ...unit, runningSince: new Date(), lastError: null });
  }

  private async createUnit(auth: TenantAuth, branch: Branch, company: Company, invoiceType: ZatcaInvoiceType): Promise<Unit> {
    const env = this.config.ZATCA_ENV;
    const unitUuid = randomUUID();
    const keys = generateEgsKeyPair();
    const csr = createCsr(csrInput(env, unitUuid, company, branch, invoiceType), keys.privateKey);
    const vault = UnitVault.create(this.box, UnitVault.context({ tenantId: auth.tenantId, branchId: branch.id, env }));
    try {
      return await this.db.tenant(auth.tenantId).egsUnit.create({
        data: {
          tenantId: auth.tenantId,
          branchId: branch.id,
          env,
          invoiceType,
          unitUuid,
          dekEnc: vault.dekEnc,
          privateKeyEnc: vault.seal('privateKey', keys.privateKeyPem),
          csrPem: csr.pem,
        },
      });
    } catch (err) {
      // Two first clicks at the same moment: the other request created the unit and runs it.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('zatca.busy');
      throw err;
    }
  }

  /** The background part. Never throws: every outcome is saved on the unit. */
  private async run(auth: TenantAuth, unitId: string, seller: Seller, otp: string | undefined): Promise<void> {
    const db = this.db.tenant(auth.tenantId);
    const client = this.client();
    let step: OnboardingStep = 'CSID';
    const fail = async (error: LastError) => {
      await db.egsUnit.updateMany({ where: { id: unitId }, data: { lastError: error as unknown as Prisma.InputJsonValue } });
      await this.audit.log({
        tenantId: auth.tenantId,
        actorId: auth.userId,
        action: 'zatca.onboarding.failed',
        entityType: 'EgsUnit',
        entityId: unitId,
        meta: { step: error.step, status: error.status, codes: error.messages.map((m) => m.code).filter(Boolean) as string[] },
        ip: auth.ip,
      });
    };

    try {
      let unit = await db.egsUnit.findFirstOrThrow({ where: { id: unitId } });
      const vault = UnitVault.open(this.box, UnitVault.context(unit), unit.dekEnc);
      step = unit.step as OnboardingStep;

      if (step === 'CSID') {
        const csrBase64 = Buffer.from(unit.csrPem, 'utf8').toString('base64');
        const compliance = await client.complianceCsid(csrBase64, otp ?? '');
        unit = await this.save(auth.tenantId, unitId, {
          step: 'CHECKS',
          complianceRequestId: compliance.requestId,
          complianceTokenEnc: vault.seal('complianceToken', compliance.token),
          complianceSecretEnc: vault.seal('complianceSecret', compliance.secret),
        });
        step = 'CHECKS';
      }

      const compliance = {
        token: vault.open('complianceToken', unit.complianceTokenEnc ?? ''),
        secret: vault.open('complianceSecret', unit.complianceSecretEnc ?? ''),
      };

      if (step === 'CHECKS') {
        const privateKey = createPrivateKey(vault.open('privateKey', unit.privateKeyEnc));
        const outcome = await runComplianceChecks(client, compliance, privateKey, complianceInputs(unit.invoiceType as ZatcaInvoiceType, seller));
        if (!outcome.passed) {
          const last = outcome.results.at(-1)!;
          await fail({
            step,
            status: last.result.status,
            retry: last.result.retry,
            messages: short(last.result.errors),
            document: `${last.profile}:${last.kind}`,
          });
          return;
        }
        unit = await this.save(auth.tenantId, unitId, { step: 'PRODUCTION' });
        step = 'PRODUCTION';
      }

      if (step === 'PRODUCTION') {
        const production = await client.productionCsid(compliance, unit.complianceRequestId ?? '');
        const cert = readCertificate(production.token);
        await this.save(auth.tenantId, unitId, {
          step: 'ACTIVE',
          productionTokenEnc: vault.seal('productionToken', production.token),
          productionSecretEnc: vault.seal('productionSecret', production.secret),
          certSerial: cert.serialNumber.slice(0, 80),
          certExpiresAt: cert.validTo,
          linkedAt: new Date(),
        });
        await this.audit.log({
          tenantId: auth.tenantId,
          actorId: auth.userId,
          action: 'zatca.linked',
          entityType: 'EgsUnit',
          entityId: unitId,
          meta: { env: unit.env, invoiceType: unit.invoiceType, certExpiresAt: cert.validTo.toISOString() },
          ip: auth.ip,
        });
      }
    } catch (err) {
      if (err instanceof ZatcaError) {
        await fail({ step, status: err.status, retry: err.retry, messages: short(err.errors) }).catch(() => undefined);
      } else {
        // Our own failure (database, a certificate we cannot read...): no details to the browser.
        this.logger.error(`onboarding ${unitId} failed at ${step}: ${(err as Error).message}`);
        await fail({ step, status: -1, retry: true, messages: [{ code: 'internal', message: 'internal' }] }).catch(() => undefined);
      }
    } finally {
      await db.egsUnit.updateMany({ where: { id: unitId }, data: { runningSince: null } }).catch(() => undefined);
    }
  }

  private async save(tenantId: string, unitId: string, data: Prisma.EgsUnitUpdateManyMutationInput): Promise<Unit> {
    const db = this.db.tenant(tenantId);
    await db.egsUnit.updateMany({ where: { id: unitId }, data });
    return db.egsUnit.findFirstOrThrow({ where: { id: unitId } });
  }
}

function toStatus(env: string, unit: Pick<Unit, 'step' | 'invoiceType' | 'runningSince' | 'lastError' | 'certSerial' | 'certExpiresAt' | 'linkedAt'> | null): ZatcaStatus {
  return {
    env,
    step: (unit?.step as OnboardingStep | undefined) ?? null,
    invoiceType: (unit?.invoiceType as ZatcaInvoiceType | undefined) ?? null,
    running: unit ? isRunning(unit) : false,
    lastError: (unit?.lastError as LastError | null | undefined) ?? null,
    certSerial: unit?.certSerial ?? null,
    certExpiresAt: unit?.certExpiresAt ?? null,
    linkedAt: unit?.linkedAt ?? null,
  };
}

/**
 * The seller as ZATCA sees it: the company's registration name and VAT number with the branch's
 * national address. ZATCA requires street, building number, district, city and postal code.
 */
function sellerOf(company: Company, branch: Branch): Seller {
  const missing: Record<string, string> = {};
  for (const field of ['street', 'buildingNumber', 'district', 'city', 'postalCode'] as const) {
    if (!branch[field]) missing[field] = 'required';
  }
  if (Object.keys(missing).length > 0) throw badRequest('zatca.addressIncomplete', missing);
  const crNumber = branch.crNumber ?? company.crNumber;
  return {
    name: company.nameAr,
    vatNumber: company.vatNumber,
    ...(crNumber ? { otherId: { scheme: 'CRN' as const, value: crNumber } } : {}),
    address: {
      street: branch.street!,
      buildingNumber: branch.buildingNumber!,
      district: branch.district!,
      city: branch.city,
      postalCode: branch.postalCode!,
      country: 'SA',
    },
  };
}

function csrInput(env: AppConfig['ZATCA_ENV'], unitUuid: string, company: Company, branch: Branch, invoiceType: ZatcaInvoiceType) {
  return {
    env,
    commonName: `EGS-${unitUuid.slice(0, 8)}`,
    serialNumber: `${SOLUTION}|3-${unitUuid}`,
    vatNumber: company.vatNumber,
    organizationUnit: branch.nameAr,
    organizationName: company.nameAr,
    invoiceType,
    location: [branch.buildingNumber, branch.street, branch.city].filter(Boolean).join(' '),
    industry: 'Trade',
  };
}

