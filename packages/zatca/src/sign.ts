import { createHash, createPrivateKey, sign, type KeyObject } from 'node:crypto';
import type { Element } from '@xmldom/xmldom';
import { readCertificate, type CertificateInfo } from './certificate.js';
import { invoiceHash, parseXml } from './hash.js';
import { encodeQr } from './qr.js';
import { escapeXml, NS } from './xml.js';

const DS = 'http://www.w3.org/2000/09/xmldsig#';
const XADES = 'http://uri.etsi.org/01903/v1.3.2#';
const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256';

export interface SignOptions {
  /** The EGS unit's secp256k1 private key (PEM or KeyObject). */
  privateKey: string | KeyObject;
  /** The CSID: ZATCA's binarySecurityToken, or the certificate as base64 / PEM. */
  certificate: string;
  /** Defaults to now. Written in KSA time (UTC+3), as the SDK does. */
  signingTime?: Date;
}

export interface SignedInvoice {
  xml: string;
  /** base64 SHA-256 of the canonical document: the API's invoiceHash and the next PIH. */
  invoiceHash: string;
  /** base64 TLV, also embedded in the document. */
  qr: string;
  signature: string;
}

const hexBase64 = (text: string) => Buffer.from(createHash('sha256').update(text, 'utf8').digest('hex'), 'utf8').toString('base64');

/** KSA local time, yyyy-MM-ddTHH:mm:ss (KSA has no daylight saving). */
export function ksaDateTime(date: Date): string {
  return new Date(date.getTime() + 3 * 3600_000).toISOString().slice(0, 19);
}

/**
 * The xades:SignedProperties text, indented for where it sits in the document. Its digest is taken
 * over this exact text with the namespace declarations dom4j's asXML() adds when it serialises the
 * element alone: xmlns:xades on the element and xmlns:ds on every ds:* element. Verified against
 * SDK 3.4.8 (`-sign` output and `-validate`).
 */
function signedProperties(cert: CertificateInfo, signingTime: string, indent: string, withNs: boolean): string {
  const xa = withNs ? ` xmlns:xades="${XADES}"` : '';
  const ds = withNs ? ` xmlns:ds="${DS}"` : '';
  const i = (n: number) => `\n${indent}${'    '.repeat(n)}`;
  return (
    `<xades:SignedProperties${xa} Id="xadesSignedProperties">` +
    `${i(1)}<xades:SignedSignatureProperties>` +
    `${i(2)}<xades:SigningTime>${signingTime}</xades:SigningTime>` +
    `${i(2)}<xades:SigningCertificate>` +
    `${i(3)}<xades:Cert>` +
    `${i(4)}<xades:CertDigest>` +
    `${i(5)}<ds:DigestMethod${ds} Algorithm="${SHA256}"/>` +
    `${i(5)}<ds:DigestValue${ds}>${cert.digest}</ds:DigestValue>` +
    `${i(4)}</xades:CertDigest>` +
    `${i(4)}<xades:IssuerSerial>` +
    `${i(5)}<ds:X509IssuerName${ds}>${escapeXml(cert.issuerName)}</ds:X509IssuerName>` +
    `${i(5)}<ds:X509SerialNumber${ds}>${cert.serialNumber}</ds:X509SerialNumber>` +
    `${i(4)}</xades:IssuerSerial>` +
    `${i(3)}</xades:Cert>` +
    `${i(2)}</xades:SigningCertificate>` +
    `${i(1)}</xades:SignedSignatureProperties>` +
    `${i(0)}</xades:SignedProperties>`
  );
}

function ublExtensions(hash: string, signatureValue: string, cert: CertificateInfo, signingTime: string): string {
  const p = (n: number) => '    '.repeat(n);
  const spIndent = p(9);
  const sp = signedProperties(cert, signingTime, spIndent, false);
  const spDigest = hexBase64(signedProperties(cert, signingTime, spIndent, true));
  const xpath = (expr: string) =>
    `${p(9)}<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">\n${p(10)}<ds:XPath>${expr}</ds:XPath>\n${p(9)}</ds:Transform>`;
  return [
    `${p(1)}<ext:UBLExtensions>`,
    `${p(2)}<ext:UBLExtension>`,
    `${p(3)}<ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>`,
    `${p(3)}<ext:ExtensionContent>`,
    `${p(4)}<sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2">`,
    `${p(5)}<sac:SignatureInformation>`,
    `${p(6)}<cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>`,
    `${p(6)}<sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>`,
    `${p(6)}<ds:Signature xmlns:ds="${DS}" Id="signature">`,
    `${p(7)}<ds:SignedInfo>`,
    `${p(8)}<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>`,
    `${p(8)}<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>`,
    `${p(8)}<ds:Reference Id="invoiceSignedData" URI="">`,
    `${p(9)}<ds:Transforms>`,
    xpath('not(//ancestor-or-self::ext:UBLExtensions)'),
    xpath('not(//ancestor-or-self::cac:Signature)'),
    xpath("not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])"),
    `${p(9)}<ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>`,
    `${p(9)}</ds:Transforms>`,
    `${p(9)}<ds:DigestMethod Algorithm="${SHA256}"/>`,
    `${p(9)}<ds:DigestValue>${hash}</ds:DigestValue>`,
    `${p(8)}</ds:Reference>`,
    `${p(8)}<ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties">`,
    `${p(9)}<ds:DigestMethod Algorithm="${SHA256}"/>`,
    `${p(9)}<ds:DigestValue>${spDigest}</ds:DigestValue>`,
    `${p(8)}</ds:Reference>`,
    `${p(7)}</ds:SignedInfo>`,
    `${p(7)}<ds:SignatureValue>${signatureValue}</ds:SignatureValue>`,
    `${p(7)}<ds:KeyInfo>`,
    `${p(8)}<ds:X509Data>`,
    `${p(9)}<ds:X509Certificate>${cert.base64}</ds:X509Certificate>`,
    `${p(8)}</ds:X509Data>`,
    `${p(7)}</ds:KeyInfo>`,
    `${p(7)}<ds:Object>`,
    `${p(8)}<xades:QualifyingProperties xmlns:xades="${XADES}" Target="signature">`,
    `${p(9)}${sp}`,
    `${p(8)}</xades:QualifyingProperties>`,
    `${p(7)}</ds:Object>`,
    `${p(6)}</ds:Signature>`,
    `${p(5)}</sac:SignatureInformation>`,
    `${p(4)}</sig:UBLDocumentSignatures>`,
    `${p(3)}</ext:ExtensionContent>`,
    `${p(2)}</ext:UBLExtension>`,
    `${p(1)}</ext:UBLExtensions>`,
  ].join('\n');
}

const SIGNATURE_BLOCK = [
  '    <cac:Signature>',
  '        <cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID>',
  '        <cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod>',
  '    </cac:Signature>',
].join('\n');

const qrBlock = (qr: string) =>
  [
    '    <cac:AdditionalDocumentReference>',
    '        <cbc:ID>QR</cbc:ID>',
    '        <cac:Attachment>',
    `            <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject>`,
    '        </cac:Attachment>',
    '    </cac:AdditionalDocumentReference>',
  ].join('\n');

/** First descendant text by namespace + local name, optionally under a parent with that local name. */
function text(root: Element, ns: string, name: string, parent?: string): string {
  for (const el of Array.from(root.getElementsByTagNameNS(ns, name))) {
    if (!parent || (el.parentNode as Element | null)?.localName === parent) return el.textContent ?? '';
  }
  throw new Error(`Missing ${name}${parent ? ` in ${parent}` : ''}`);
}

function insertAfter(xml: string, marker: RegExp, block: string): string {
  const m = marker.exec(xml);
  if (!m) throw new Error(`Cannot place block: ${marker}`);
  const at = m.index + m[0].length;
  // No whitespace around the block, as the SDK does (`…><ext:UBLExtensions>`): the hash removes the
  // block but keeps the text around it, so added whitespace would change the hash.
  return `${xml.slice(0, at)}${block.trimStart()}${xml.slice(at)}`;
}

/**
 * Signs an unsigned document from `buildInvoiceXml`: hash → ECDSA signature over the hash bytes →
 * XAdES block, QR (tags 1–8, plus 9 for simplified documents) and cac:Signature, like the SDK.
 * The document itself is not changed, so its hash stays the same after signing.
 */
export function signInvoice(unsignedXml: string, options: SignOptions): SignedInvoice {
  const root = parseXml(unsignedXml).documentElement!;
  if (root.getElementsByTagNameNS(NS.ext, 'UBLExtensions').length > 0) throw new Error('Document is already signed');
  const cert = readCertificate(options.certificate);
  const key = typeof options.privateKey === 'string' ? createPrivateKey(options.privateKey) : options.privateKey;

  const hash = invoiceHash(unsignedXml);
  const signatureValue = sign('sha256', Buffer.from(hash, 'base64'), key).toString('base64');

  const simplified = root.getElementsByTagNameNS(NS.cbc, 'InvoiceTypeCode')[0]?.getAttribute('name')?.startsWith('02') ?? false;
  const qr = encodeQr({
    sellerName: text(root, NS.cbc, 'RegistrationName', 'PartyLegalEntity'),
    vatNumber: text(root, NS.cbc, 'CompanyID', 'PartyTaxScheme'),
    timestamp: `${text(root, NS.cbc, 'IssueDate')}T${text(root, NS.cbc, 'IssueTime')}`,
    total: text(root, NS.cbc, 'TaxInclusiveAmount'),
    vatTotal: text(root, NS.cbc, 'TaxAmount', 'TaxTotal'),
    invoiceHash: hash,
    signature: signatureValue,
    publicKey: cert.publicKey,
    ...(simplified ? { certificateSignature: cert.signature } : {}),
  });

  let xml = insertAfter(unsignedXml, /<Invoice\b[^>]*>/, ublExtensions(hash, signatureValue, cert, ksaDateTime(options.signingTime ?? new Date())));
  xml = insertAfter(xml, /<cbc:ID>PIH<\/cbc:ID>[\s\S]*?<\/cac:AdditionalDocumentReference>/, `${qrBlock(qr).trimStart()}${SIGNATURE_BLOCK.trimStart()}`);
  return { xml, invoiceHash: hash, qr, signature: signatureValue };
}
