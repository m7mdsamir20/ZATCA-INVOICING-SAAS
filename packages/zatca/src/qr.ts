export interface QrFields {
  sellerName: string;
  vatNumber: string;
  /** IssueDate + "T" + IssueTime, e.g. 2022-08-17T17:41:08. */
  timestamp: string;
  total: string;
  vatTotal: string;
  invoiceHash: string;
  signature: string;
  publicKey: Buffer;
  /** ZATCA's signature on the certificate: simplified documents only. */
  certificateSignature?: Buffer;
}

function field(tag: number, value: Buffer): Buffer {
  if (value.length > 255) throw new Error(`QR tag ${tag} is longer than 255 bytes`);
  return Buffer.concat([Buffer.from([tag, value.length]), value]);
}

/** TLV (tag byte, length byte, value) then base64 — Security Features standard §4. */
export function encodeQr(f: QrFields): string {
  const parts = [
    field(1, Buffer.from(f.sellerName, 'utf8')),
    field(2, Buffer.from(f.vatNumber, 'utf8')),
    field(3, Buffer.from(f.timestamp, 'utf8')),
    field(4, Buffer.from(f.total, 'utf8')),
    field(5, Buffer.from(f.vatTotal, 'utf8')),
    field(6, Buffer.from(f.invoiceHash, 'utf8')),
    field(7, Buffer.from(f.signature, 'utf8')),
    field(8, f.publicKey),
  ];
  if (f.certificateSignature) parts.push(field(9, f.certificateSignature));
  return Buffer.concat(parts).toString('base64');
}

export function decodeQr(base64: string): Map<number, Buffer> {
  const bytes = Buffer.from(base64, 'base64');
  const out = new Map<number, Buffer>();
  for (let i = 0; i < bytes.length; ) {
    const tag = bytes[i]!;
    const len = bytes[i + 1]!;
    out.set(tag, bytes.subarray(i + 2, i + 2 + len));
    i += 2 + len;
  }
  return out;
}
