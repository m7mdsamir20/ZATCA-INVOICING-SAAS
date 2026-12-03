import { createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { bitString, ctx, integer, octets, oid, printable, seq, set, utf8 } from './der.js';

export type ZatcaEnv = 'sandbox' | 'simulation' | 'production';

/** Certificate template per environment (OID 1.3.6.1.4.1.311.20.2), as the SDK writes with -nonprod / -sim / none. */
export const CERTIFICATE_TEMPLATE: Record<ZatcaEnv, string> = {
  sandbox: 'TSTZATCA-Code-Signing',
  simulation: 'PREZATCA-Code-Signing',
  production: 'ZATCA-Code-Signing',
};

export interface CsrInput {
  env: ZatcaEnv;
  /** CN: a unique name for the EGS unit. */
  commonName: string;
  /** SN in the SAN: "1-<solution>|2-<version>|3-<unit uuid>". */
  serialNumber: string;
  /** 15-digit VAT number (UID). */
  vatNumber: string;
  /** OU: the unit's location (we use the company's city), or the 10-digit TIN of a VAT-group member. */
  organizationUnit: string;
  /** O: the taxpayer's name. */
  organizationName: string;
  /** title: 1100 both, 1000 standard only, 0100 simplified only. */
  invoiceType: '1100' | '1000' | '0100';
  /** registeredAddress: the company's address (short). */
  location: string;
  /** businessCategory: the taxpayer's industry. */
  industry: string;
}

/** A new secp256k1 key pair for one EGS unit (ZATCA requires this curve). */
export function generateEgsKeyPair(): { privateKey: KeyObject; publicKey: KeyObject; privateKeyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  return { privateKey, publicKey, privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}

const rdn = (type: string, value: Buffer) => set(seq(oid(type), value));

function validate(input: CsrInput): void {
  if (!/^3\d{13}3$/.test(input.vatNumber)) throw new Error('VAT number must be 15 digits starting and ending with 3');
  if (!/^1-[^|]+\|2-[^|]+\|3-[^|]+$/.test(input.serialNumber)) throw new Error('Serial number must be 1-<solution>|2-<version>|3-<id>');
  for (const [k, v] of Object.entries(input)) {
    if (typeof v !== 'string' || v.trim() === '') throw new Error(`CSR field ${k} is empty`);
  }
}

/**
 * A PKCS#10 CSR in the same shape as the SDK's `fatoora -csr` (checked with openssl against it):
 * subject C, OU, O, CN; SAN directoryName SN, UID, title, registeredAddress, businessCategory;
 * the certificate-template extension; ecdsa-with-SHA256.
 * Returns the PEM and `base64(PEM)`, which is what POST /compliance takes as `csr`.
 */
export function createCsr(input: CsrInput, privateKey: KeyObject): { pem: string; base64: string } {
  validate(input);
  const spki = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  const subject = seq(
    rdn('2.5.4.6', printable('SA')),
    rdn('2.5.4.11', utf8(input.organizationUnit)),
    rdn('2.5.4.10', utf8(input.organizationName)),
    rdn('2.5.4.3', utf8(input.commonName)),
  );
  const dirName = seq(
    rdn('2.5.4.4', utf8(input.serialNumber)),
    rdn('0.9.2342.19200300.100.1.1', utf8(input.vatNumber)),
    rdn('2.5.4.12', utf8(input.invoiceType)),
    rdn('2.5.4.26', utf8(input.location)),
    rdn('2.5.4.15', utf8(input.industry)),
  );
  const extensions = seq(
    seq(oid('1.3.6.1.4.1.311.20.2'), octets(utf8(CERTIFICATE_TEMPLATE[input.env]))),
    seq(oid('2.5.29.17'), octets(seq(ctx(4, dirName)))),
  );
  const info = seq(integer(0), subject, spki, ctx(0, seq(oid('1.2.840.113549.1.9.14'), set(extensions))));
  const signature = sign('sha256', info, privateKey);
  const der = seq(info, seq(oid('1.2.840.10045.4.3.2')), bitString(signature));
  const body = der.toString('base64').replace(/(.{64})/g, '$1\n').trim();
  const pem = `-----BEGIN CERTIFICATE REQUEST-----\n${body}\n-----END CERTIFICATE REQUEST-----\n`;
  return { pem, base64: Buffer.from(pem, 'utf8').toString('base64') };
}
