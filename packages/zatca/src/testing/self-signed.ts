import { createPublicKey, sign, type KeyObject } from 'node:crypto';
import { bitString, ctx, oid, printable, seq, set, tlv, utf8 } from '../der.js';

const utcTime = (d: Date) => tlv(0x17, Buffer.from(`${d.toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`, 'ascii'));
const name = (cn: string) =>
  seq(
    set(seq(oid('0.9.2342.19200300.100.1.25'), tlv(0x16, Buffer.from('local')))),
    set(seq(oid('0.9.2342.19200300.100.1.25'), tlv(0x16, Buffer.from('test')))),
    set(seq(oid('2.5.4.3'), printable(cn))),
  );

export interface IssueOptions {
  /** The key that signs the certificate (the "CA"). */
  issuerKey: KeyObject;
  /** SubjectPublicKeyInfo DER of the certified key; defaults to the issuer's own (self-signed). */
  subjectPublicKey?: Buffer;
  serial?: bigint;
  notAfter?: Date;
}

/**
 * A secp256k1 certificate shaped like a ZATCA CSID (issuer DC=local, DC=test, CN=…), for tests
 * only: lets signing and onboarding run without ZATCA. Never used by the app.
 */
export function issueTestCertificate(options: IssueOptions): string {
  const spki = options.subjectPublicKey ?? createPublicKey(options.issuerKey).export({ type: 'spki', format: 'der' });
  const serial = options.serial ?? 0x1122334455667788n;
  // Minimal DER INTEGER: no leading zero bytes, one 0x00 if the high bit is set.
  let hex = serial.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const serialBytes = Buffer.from(Number.parseInt(hex.slice(0, 2), 16) & 0x80 ? `00${hex}` : hex, 'hex');
  const alg = seq(oid('1.2.840.10045.4.3.2'));
  const tbs = seq(
    ctx(0, tlv(0x02, Buffer.from([2]))),
    tlv(0x02, serialBytes),
    alg,
    name('TEST-ZATCA-CA'),
    seq(utcTime(new Date('2025-01-01T00:00:00Z')), utcTime(options.notAfter ?? new Date('2035-01-01T00:00:00Z'))),
    seq(set(seq(oid('2.5.4.6'), printable('SA'))), set(seq(oid('2.5.4.3'), utf8('TST-EGS-UNIT')))),
    spki,
  );
  return seq(tbs, alg, bitString(sign('sha256', tbs, options.issuerKey))).toString('base64');
}

/** A self-signed test certificate for `privateKey`. */
export function selfSignedCertificate(privateKey: KeyObject, serial?: bigint): string {
  return issueTestCertificate({ issuerKey: privateKey, ...(serial ? { serial } : {}) });
}
