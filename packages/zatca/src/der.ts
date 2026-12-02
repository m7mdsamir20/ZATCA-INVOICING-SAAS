/** Minimal DER (ASN.1) encoding and reading: enough for a PKCS#10 CSR and an X.509 signature. */

function length(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

export const tlv = (tag: number, ...content: Buffer[]): Buffer => {
  const body = Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
};

export const seq = (...items: Buffer[]) => tlv(0x30, ...items);
export const set = (...items: Buffer[]) => tlv(0x31, ...items);
export const integer = (n: number) => tlv(0x02, Buffer.from([n]));
export const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, 'utf8'));
export const printable = (s: string) => tlv(0x13, Buffer.from(s, 'ascii'));
export const octets = (b: Buffer) => tlv(0x04, b);
export const bitString = (b: Buffer) => tlv(0x03, Buffer.from([0]), b);
/** Context-specific constructed [n]. */
export const ctx = (n: number, ...items: Buffer[]) => tlv(0xa0 | n, ...items);

export function oid(dotted: string): Buffer {
  const parts = dotted.split('.').map(Number);
  const out = [40 * parts[0]! + parts[1]!];
  for (const p of parts.slice(2)) {
    const chunk: number[] = [p & 0x7f];
    for (let v = p >>> 7; v > 0; v >>>= 7) chunk.unshift(0x80 | (v & 0x7f));
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

export interface DerItem {
  tag: number;
  /** Start of the whole item (tag byte) and of its content, inside the parsed buffer. */
  start: number;
  contentStart: number;
  end: number;
}

/** Reads the item at `offset`. */
export function readItem(buf: Buffer, offset: number): DerItem {
  const tag = buf[offset]!;
  let len = buf[offset + 1]!;
  let contentStart = offset + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | buf[offset + 2 + i]!;
    contentStart += n;
  }
  const end = contentStart + len;
  if (end > buf.length) throw new Error('Truncated DER');
  return { tag, start: offset, contentStart, end };
}

/** The direct children of a constructed item. */
export function children(buf: Buffer, item: DerItem): DerItem[] {
  const out: DerItem[] = [];
  for (let at = item.contentStart; at < item.end; ) {
    const child = readItem(buf, at);
    out.push(child);
    at = child.end;
  }
  return out;
}
