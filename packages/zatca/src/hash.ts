import { createHash } from 'node:crypto';
import { DOMParser, type Document, type Element } from '@xmldom/xmldom';
import { C14nCanonicalization } from 'xml-crypto';
import { NS } from './xml.js';

/** PIH of the first document of every EGS unit: base64 of the hex SHA-256 of "0" (SDK Data/PIH/pih.txt). */
export const INITIAL_PIH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';

export function parseXml(xml: string): Document {
  const errors: string[] = [];
  const doc = new DOMParser({
    onError: (level, message) => {
      if (level !== 'warning') errors.push(message);
    },
  }).parseFromString(xml, 'text/xml');
  if (errors.length > 0 || !doc.documentElement) throw new Error(`Invalid XML: ${errors.join('; ')}`);
  return doc;
}

const isQrReference = (el: Element) =>
  el.localName === 'AdditionalDocumentReference' &&
  Array.from(el.childNodes).some(
    (c) => c.nodeType === 1 && (c as Element).localName === 'ID' && (c as Element).namespaceURI === NS.cbc && c.textContent?.trim() === 'QR',
  );

/**
 * The document as ZATCA hashes it: without ext:UBLExtensions, cac:Signature and the QR reference
 * (the whitespace around them stays), canonicalised with C14N 1.1. For documents without xml:*
 * attributes C14N 1.0 and 1.1 give the same bytes. Matches the SDK's invoice.xsl + Canonicalizer.
 */
export function canonicalForHash(xml: string): string {
  const doc = parseXml(xml);
  const root = doc.documentElement!;
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    const drop =
      (el.localName === 'UBLExtensions' && el.namespaceURI === NS.ext) ||
      (el.localName === 'Signature' && el.namespaceURI === NS.cac) ||
      (el.namespaceURI === NS.cac && isQrReference(el));
    if (drop) root.removeChild(el);
  }
  return String(new C14nCanonicalization().process(root as unknown as Parameters<C14nCanonicalization['process']>[0], {}));
}

/** Invoice hash: base64 of the SHA-256 bytes (44 chars). Also the next document's PIH. */
export function invoiceHash(xml: string): string {
  return createHash('sha256').update(canonicalForHash(xml), 'utf8').digest('base64');
}
