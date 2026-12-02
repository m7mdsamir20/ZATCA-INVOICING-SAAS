import { createHash, createPrivateKey, verify, X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readCertificate } from './certificate.js';
import { createCsr, generateEgsKeyPair } from './csr.js';
import { INITIAL_PIH, invoiceHash } from './hash.js';
import { decodeQr } from './qr.js';
import { ksaDateTime, signInvoice } from './sign.js';
import { sampleInput } from './testing/fixtures.js';
import { selfSignedCertificate } from './testing/self-signed.js';
import { buildInvoiceXml } from './xml.js';

const keys = generateEgsKeyPair();
const certificate = selfSignedCertificate(keys.privateKey);
const signingTime = new Date('2026-12-01T07:15:31Z');

describe('hash', () => {
  it('starts every chain from the SDK value base64(hex(sha256("0")))', () => {
    const hex = createHash('sha256').update('0').digest('hex');
    expect(INITIAL_PIH).toBe(Buffer.from(hex).toString('base64'));
  });

  it('is stable for the same input and changes with any business field', () => {
    const a = buildInvoiceXml(sampleInput('simplified', 'invoice')).xml;
    const b = buildInvoiceXml(sampleInput('simplified', 'invoice')).xml;
    const c = buildInvoiceXml(sampleInput('simplified', 'invoice', { icv: 2 })).xml;
    expect(invoiceHash(a)).toBe(invoiceHash(b));
    expect(invoiceHash(a)).not.toBe(invoiceHash(c));
  });

  it('escapes text so the document stays well-formed', () => {
    const { xml } = buildInvoiceXml(sampleInput('simplified', 'invoice'));
    expect(xml).toContain('خدمة صيانة &amp; تركيب &lt;A&gt;');
  });
});

describe('signInvoice', () => {
  const unsigned = buildInvoiceXml(sampleInput('simplified', 'invoice')).xml;
  const signed = signInvoice(unsigned, { privateKey: keys.privateKeyPem, certificate, signingTime });

  it('keeps the document hash: the signature parts are outside it', () => {
    expect(signed.invoiceHash).toBe(invoiceHash(unsigned));
    expect(invoiceHash(signed.xml)).toBe(signed.invoiceHash);
    expect(() => signInvoice(signed.xml, { privateKey: keys.privateKeyPem, certificate })).toThrow(/already signed/);
  });

  it('signs the hash bytes with the EGS key (ECDSA secp256k1 / SHA-256)', () => {
    const pub = new X509Certificate(Buffer.from(certificate, 'base64')).publicKey;
    expect(verify('sha256', Buffer.from(signed.invoiceHash, 'base64'), pub, Buffer.from(signed.signature, 'base64'))).toBe(true);
    expect(signed.xml).toContain(`<ds:SignatureValue>${signed.signature}</ds:SignatureValue>`);
    expect(signed.xml).toContain(`<xades:SigningTime>${ksaDateTime(signingTime)}</xades:SigningTime>`);
    expect(ksaDateTime(signingTime)).toBe('2026-12-01T10:15:31');
  });

  it('builds the QR from the document (tags 1–9 for simplified)', () => {
    const qr = decodeQr(signed.qr);
    const text = (t: number) => qr.get(t)!.toString('utf8');
    expect(text(1)).toBe('شركة تجربة الفواتير المحدودة | Invoice Test Co');
    expect(text(2)).toBe('399999999900003');
    expect(text(3)).toBe('2026-12-01T10:15:30');
    expect(text(4)).toBe('224.26');
    expect(text(5)).toBe('29.25');
    expect(text(6)).toBe(signed.invoiceHash);
    expect(text(7)).toBe(signed.signature);
    const info = readCertificate(certificate);
    expect(qr.get(8)!.equals(info.publicKey)).toBe(true);
    expect(qr.get(9)!.equals(info.signature)).toBe(true);
    expect(signed.xml).toContain(signed.qr);
  });

  it('leaves tag 9 out of standard documents', () => {
    const std = signInvoice(buildInvoiceXml(sampleInput('standard', 'invoice')).xml, { privateKey: keys.privateKey, certificate, signingTime });
    expect(decodeQr(std.qr).has(9)).toBe(false);
  });
});

describe('certificate', () => {
  it('reads a CSID token the way ZATCA sends it (base64 of the base64 certificate)', () => {
    const token = Buffer.from(certificate).toString('base64');
    const a = readCertificate(token);
    const b = readCertificate(certificate);
    expect(a.base64).toBe(certificate);
    expect(a.digest).toBe(b.digest);
    expect(a.issuerName).toBe('CN=TEST-ZATCA-CA, DC=test, DC=local');
    expect(a.serialNumber).toBe(BigInt('0x1122334455667788').toString());
    expect(a.digest).toBe(Buffer.from(createHash('sha256').update(certificate).digest('hex')).toString('base64'));
  });
});

describe('createCsr', () => {
  it('signs a PKCS#10 request with the EGS key and returns base64(PEM) for the API', () => {
    const { pem, base64 } = createCsr(
      {
        env: 'sandbox',
        commonName: 'TST-EGS-1',
        serialNumber: '1-Invoicing|2-1.0|3-6f4d20e0-6bfe-4a80-9389-7dabe6620f12',
        vatNumber: '399999999900003',
        organizationUnit: 'الفرع الرئيسي',
        organizationName: 'شركة تجربة الفواتير',
        invoiceType: '1100',
        location: 'RRRD2929',
        industry: 'Services',
      },
      createPrivateKey(keys.privateKeyPem),
    );
    expect(pem).toMatch(/^-----BEGIN CERTIFICATE REQUEST-----\n/);
    expect(Buffer.from(base64, 'base64').toString('utf8')).toBe(pem);
    expect(Buffer.from(pem.replace(/-----[A-Z ]+-----|\s/g, ''), 'base64').includes(Buffer.from('TSTZATCA-Code-Signing'))).toBe(true);
    expect(() => createCsr({ env: 'sandbox', vatNumber: '123' } as never, keys.privateKey)).toThrow();
  });
});
