import { describe, expect, it } from 'vitest';
import { createCsr, generateEgsKeyPair, type ZatcaEnv } from './csr.js';
import { INITIAL_PIH } from './hash.js';
import { signInvoice } from './sign.js';
import { sampleInput } from './testing/fixtures.js';
import { hashWithSdk, runSdk, sdkAvailable, sdkTestCredentials, validateWithSdk } from './testing/sdk.js';
import { selfSignedCertificate } from './testing/self-signed.js';
import type { DocumentKind, Profile } from './types.js';
import { buildInvoiceXml } from './xml.js';

/**
 * Golden tests: the official ZATCA SDK (docker/zatca-sdk) is the judge. Skipped when the image is
 * not built, so CI without the SDK still runs the unit tests.
 */
const available = sdkAvailable();
if (!available) console.warn('ZATCA SDK image not found: SDK tests skipped (see docker/zatca-sdk/README.md)');

const keys = generateEgsKeyPair();
// The SDK validator compares the issuer and serial with its own dummy certificate, so sign with it.
const sdkCredentials = available ? sdkTestCredentials() : { certificate: selfSignedCertificate(keys.privateKey), privateKey: keys.privateKeyPem };
const sign = (xml: string) => signInvoice(xml, sdkCredentials);

const cases: [Profile, DocumentKind][] = [
  ['standard', 'invoice'],
  ['standard', 'credit'],
  ['standard', 'debit'],
  ['simplified', 'invoice'],
  ['simplified', 'credit'],
  ['simplified', 'debit'],
];

describe.skipIf(!available)('against the ZATCA SDK', { timeout: 60_000 }, () => {
  it.each(cases)('%s %s passes every SDK check and has the SDK hash', (profile, kind) => {
    const signed = sign(buildInvoiceXml(sampleInput(profile, kind)).xml);
    const report = validateWithSdk(signed.xml);
    // The SDK checks QR and signature on simplified documents only: ZATCA stamps standard ones at clearance.
    const stamped = profile === 'simplified' ? { QR: 'PASSED', SIGNATURE: 'PASSED' } : {};
    expect(report.stages, report.output).toEqual({ XSD: 'PASSED', EN: 'PASSED', KSA: 'PASSED', PIH: 'PASSED', ...stamped });
    expect(report.passed).toBe(true);
    // Only the "submit within 24 hours" warning (fixture dates are in the past) is allowed.
    expect(report.messages.filter((m) => /CODE :/.test(m) && !/BR-KSA-98/.test(m)), report.output).toEqual([]);
    expect(hashWithSdk(signed.xml)).toBe(signed.invoiceHash);
  });

  it('handles discounts, exempt and zero-rated lines', () => {
    const input = sampleInput('standard', 'invoice', {
      lines: [
        { name: 'خدمة', quantity: 1, unitPrice: '0.10', vatCategory: 'S', vatRate: 15 },
        { name: 'خدمة', quantity: 1, unitPrice: '0.10', vatCategory: 'S', vatRate: 15 },
        { name: 'خدمة', quantity: 1, unitPrice: '0.10', vatCategory: 'S', vatRate: 15 },
        { name: 'تصدير', quantity: 2, unitPrice: 50, vatCategory: 'Z', vatRate: 0, exemption: { code: 'VATEX-SA-32', reason: 'Export of goods' } },
        { name: 'خدمة مالية', quantity: 1, unitPrice: 80, discount: '5.50', vatCategory: 'E', vatRate: 0, exemption: { code: 'VATEX-SA-29', reason: 'Financial services mentioned in Article 29 of the VAT Regulations' } },
      ],
      discounts: [{ amount: 20, reason: 'خصم عام', vatCategory: 'Z', vatRate: 0, exemption: { code: 'VATEX-SA-32', reason: 'Export of goods' } }],
    });
    const signed = sign(buildInvoiceXml(input).xml);
    const report = validateWithSdk(signed.xml);
    expect(report.passed, report.output).toBe(true);
    expect(report.messages.filter((m) => /CODE :/.test(m) && !/BR-KSA-98/.test(m)), report.output).toEqual([]);
  });

  it('chains documents: the next PIH is the previous invoice hash', () => {
    const first = sign(buildInvoiceXml(sampleInput('simplified', 'invoice', { icv: 1, pih: INITIAL_PIH })).xml);
    const second = sign(
      buildInvoiceXml(sampleInput('simplified', 'invoice', { icv: 2, pih: first.invoiceHash, number: 'T-2', uuid: '7a4c8b1e-2f0d-4e51-9b3a-1c2d3e4f5a6b' })).xml,
    );
    expect(second.xml).toContain(first.invoiceHash);
    expect(validateWithSdk(second.xml, first.invoiceHash).passed).toBe(true);
    // The same document claiming another predecessor fails the chain check.
    expect(validateWithSdk(second.xml).stages.PIH).toBe('FAILED');
  });

  it.each<ZatcaEnv>(['sandbox', 'simulation', 'production'])('makes a %s CSR with the same fields as the SDK', (env) => {
    const { pem } = createCsr(
      {
        env,
        commonName: 'TST-886431145-399999999900003',
        serialNumber: '1-TST|2-TST|3-ed22f1d8-e6a2-1118-9b58-d9a8f11e445f',
        vatNumber: '399999999900003',
        organizationUnit: 'Riyadh Branch',
        organizationName: 'Maximum Speed Tech Supply LTD',
        invoiceType: '1100',
        location: 'RRRD2929',
        industry: 'Supply activities',
      },
      keys.privateKey,
    );
    const run = runSdk({ 'csr.pem': pem }, ['req', '-in', '/work/csr.pem', '-noout', '-verify', '-text'], { entrypoint: 'openssl' });
    run.cleanup();
    expect(run.output).toMatch(/verify OK/i);
    expect(run.output).toContain('Subject: C = SA, OU = Riyadh Branch, O = Maximum Speed Tech Supply LTD, CN = TST-886431145-399999999900003');
    expect(run.output).toContain(
      'DirName:/SN=1-TST|2-TST|3-ed22f1d8-e6a2-1118-9b58-d9a8f11e445f/UID=399999999900003/title=1100/registeredAddress=RRRD2929/businessCategory=Supply activities',
    );
    expect(run.output).toContain('ASN1 OID: secp256k1');
    expect(run.output).toContain('ecdsa-with-SHA256');
    const template = { sandbox: '..TSTZATCA-Code-Signing', simulation: '..PREZATCA-Code-Signing', production: '..ZATCA-Code-Signing' }[env];
    expect(run.output).toContain(`1.3.6.1.4.1.311.20.2: \n                    ${template}`);
  });
});
