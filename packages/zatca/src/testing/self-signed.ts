import { createPublicKey, sign, type KeyObject } from 'node:crypto';
import { bitString, ctx, oid, printable, seq, set, tlv, utf8 } from '../der.js';

const utcTime = (d: Date) => tlv(0x17, Buffer.from(`${d.toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`, 'ascii'));
const name = (cn: string) =>
  seq(
    set(seq(oid('0.9.2342.19200300.100.1.25'), tlv(0x16, Buffer.from('local')))),
    set(seq(oid('0.9.2342.19200300.100.1.25'), tlv(0x16, Buffer.from('test')))),
    set(seq(oid('2.5.4.3'), printable(cn))),
  );

/**
 * A self-signed secp256k1 certificate shaped like a ZATCA CSID (DC=local, DC=test, CN=…), for tests
 * only: lets signing run without ZATCA and without the SDK's dummy certificate. Never used in the app.
 */
export function selfSignedCertificate(privateKey: KeyObject, serial = 0x1122334455667788n): string {
  const spki = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  const serialBytes = Buffer.from(serial.toString(16).padStart(16, '0'), 'hex');
  const alg = seq(oid('1.2.840.10045.4.3.2'));
  const tbs = seq(
    ctx(0, tlv(0x02, Buffer.from([2]))),
    tlv(0x02, serialBytes),
    alg,
    name('TEST-ZATCA-CA'),
    seq(utcTime(new Date('2025-01-01T00:00:00Z')), utcTime(new Date('2035-01-01T00:00:00Z'))),
    seq(set(seq(oid('2.5.4.6'), printable('SA'))), set(seq(oid('2.5.4.3'), utf8('TST-EGS-UNIT')))),
    spki,
  );
  return seq(tbs, alg, bitString(sign('sha256', tbs, privateKey))).toString('base64');
}
