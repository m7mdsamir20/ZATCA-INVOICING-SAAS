import { createHash, X509Certificate } from 'node:crypto';
import { children, readItem } from './der.js';

export interface CertificateInfo {
  /** The certificate as ZATCA returns it and as it goes in ds:X509Certificate: base64 DER, no PEM armour. */
  base64: string;
  /** base64(hex(SHA-256(base64 text))) — xades:CertDigest. */
  digest: string;
  /** Issuer in reverse order joined by ", " — e.g. "CN=PRZEINVOICESCA4-CA, DC=extgazt, DC=gov, DC=local". */
  issuerName: string;
  /** Serial number in decimal. */
  serialNumber: string;
  /** SubjectPublicKeyInfo DER (QR tag 8). */
  publicKey: Buffer;
  /** ZATCA's signature on the certificate, DER (QR tag 9). */
  signature: Buffer;
  validTo: Date;
}

/**
 * ZATCA's `binarySecurityToken` is base64 of the base64 DER certificate. Accepts either form, or PEM.
 */
export function certificateFromToken(token: string): string {
  const trimmed = token.replace(/-----(BEGIN|END) CERTIFICATE-----|\s/g, '');
  const decoded = Buffer.from(trimmed, 'base64').toString('latin1');
  return decoded.startsWith('MII') ? decoded.replace(/\s/g, '') : trimmed;
}

export function readCertificate(tokenOrBase64: string): CertificateInfo {
  const base64 = certificateFromToken(tokenOrBase64);
  const der = Buffer.from(base64, 'base64');
  const cert = new X509Certificate(der);
  // Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue BIT STRING }
  const top = children(der, readItem(der, 0));
  const sig = top[2];
  if (!sig || sig.tag !== 0x03) throw new Error('Unexpected certificate structure');
  return {
    base64,
    digest: Buffer.from(createHash('sha256').update(base64, 'utf8').digest('hex'), 'utf8').toString('base64'),
    issuerName: cert.issuer.split('\n').reverse().join(', '),
    serialNumber: BigInt(`0x${cert.serialNumber}`).toString(10),
    publicKey: cert.publicKey.export({ type: 'spki', format: 'der' }),
    signature: der.subarray(sig.contentStart + 1, sig.end),
    validTo: new Date(cert.validTo),
  };
}
