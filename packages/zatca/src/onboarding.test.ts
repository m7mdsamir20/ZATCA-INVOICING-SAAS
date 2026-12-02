import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZatcaClient, ZatcaError } from './api.js';
import { createCsr, generateEgsKeyPair } from './csr.js';
import { complianceDocumentKinds, complianceInputs, runComplianceChecks } from './onboarding.js';
import { seller } from './testing/fixtures.js';
import { MockZatca } from './testing/mock-zatca.js';

const mock = new MockZatca();
let client: ZatcaClient;
const keys = generateEgsKeyPair();
const csr = createCsr(
  {
    env: 'sandbox',
    commonName: 'EGS-1',
    serialNumber: '1-EInvoice|2-1.0|3-6f4d20e0-6bfe-4a80-9389-7dabe6620f12',
    vatNumber: '399999999900003',
    organizationUnit: 'الفرع الرئيسي',
    organizationName: 'شركة تجربة',
    invoiceType: '1100',
    location: 'الرياض',
    industry: 'General',
  },
  keys.privateKey,
);

beforeAll(async () => {
  client = new ZatcaClient({ env: 'sandbox', baseUrl: await mock.start() });
});
afterAll(() => mock.stop());

describe('ZatcaClient + onboarding', () => {
  it('lists the compliance documents per invoice type', () => {
    expect(complianceDocumentKinds('1100')).toHaveLength(6);
    expect(complianceDocumentKinds('1000').every(([p]) => p === 'standard')).toBe(true);
    expect(complianceDocumentKinds('0100').map(([, k]) => k)).toEqual(['invoice', 'credit', 'debit']);
  });

  it('runs CSID → compliance checks → production CSID', async () => {
    const compliance = await client.complianceCsid(csr.base64, '123345');
    expect(compliance.requestId).toMatch(/^\d+$/);
    await expect(client.productionCsid(compliance, compliance.requestId)).rejects.toMatchObject({ status: 400, errors: [{ code: 'Missing-ComplianceSteps' }] });

    const outcome = await runComplianceChecks(client, compliance, keys.privateKey, complianceInputs('1100', seller));
    expect(outcome.passed).toBe(true);
    expect(outcome.results).toHaveLength(6);

    const production = await client.productionCsid(compliance, compliance.requestId);
    expect(production.token).not.toBe(compliance.token);
    expect(mock.calls.every((c) => c.acceptVersion === 'V2')).toBe(true);
    expect(mock.calls.filter((c) => c.hasOtp).map((c) => c.path)).toEqual(['/compliance']);
  });

  it('reports ZATCA refusals with their messages, and marks what may be retried', async () => {
    const wrong = await client.complianceCsid(csr.base64, '000000').catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(ZatcaError);
    expect(wrong).toMatchObject({ status: 400, retry: false, errors: [{ code: 'Invalid-OTP' }] });

    mock.failNext('/compliance', 500, 'Invalid-Request', 'System failed to process your request');
    await expect(client.complianceCsid(csr.base64, '123345')).rejects.toMatchObject({ status: 500, retry: true });

    const dead = new ZatcaClient({ env: 'sandbox', baseUrl: 'http://127.0.0.1:9', timeoutMs: 2000 });
    await expect(dead.complianceCsid(csr.base64, '123345')).rejects.toMatchObject({ status: 0, retry: true });
  });

  it('stops at the first refused compliance document', async () => {
    const compliance = await client.complianceCsid(csr.base64, '123345');
    const other = generateEgsKeyPair(); // signs with a key that does not match the certificate
    const outcome = await runComplianceChecks(client, compliance, other.privateKey, complianceInputs('1100', seller));
    expect(outcome.passed).toBe(false);
    expect(outcome.results).toHaveLength(1);
    expect(outcome.results[0]!.result.errors[0]!.code).toBe('signature');
  });
});
