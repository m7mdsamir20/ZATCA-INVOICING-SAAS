import { randomUUID, type KeyObject } from 'node:crypto';
import type { DocumentResult, ZatcaClient, ZatcaCredentials } from './api.js';
import { INITIAL_PIH } from './hash.js';
import { ksaDateTime, signInvoice } from './sign.js';
import type { DocumentKind, InvoiceInput, Profile, Seller } from './types.js';
import { buildInvoiceXml } from './xml.js';

export type InvoiceTypeFlags = '1100' | '1000' | '0100';

/** Documents ZATCA expects in the compliance step: invoice, credit and debit note per allowed profile. */
export function complianceDocumentKinds(invoiceType: InvoiceTypeFlags): [Profile, DocumentKind][] {
  const kinds: DocumentKind[] = ['invoice', 'credit', 'debit'];
  const profiles: Profile[] = invoiceType === '1100' ? ['standard', 'simplified'] : invoiceType === '1000' ? ['standard'] : ['simplified'];
  return profiles.flatMap((p) => kinds.map((k): [Profile, DocumentKind] => [p, k]));
}

/**
 * Test documents for the compliance step, from the company's real seller data. The buyer of the
 * standard ones is ZATCA's public test buyer (VAT 399999999800003); nothing here is a real sale.
 */
export function complianceInputs(invoiceType: InvoiceTypeFlags, seller: Seller, now = new Date()): Omit<InvoiceInput, 'icv' | 'pih'>[] {
  const [date, time] = ksaDateTime(now).split('T') as [string, string];
  return complianceDocumentKinds(invoiceType).map(([profile, kind], i) => ({
    kind,
    profile,
    number: `CMP-${i + 1}`,
    uuid: randomUUID(),
    issueDate: date,
    issueTime: time,
    supplyDate: date,
    paymentMeansCode: '10',
    seller,
    ...(profile === 'standard'
      ? {
          buyer: {
            name: 'عميل اختبار التوافق | Compliance Test Buyer',
            vatNumber: '399999999800003',
            address: { street: 'شارع الاختبار', buildingNumber: '1111', district: 'حي الاختبار', city: 'الرياض', postalCode: '12222', country: 'SA' },
          },
        }
      : {}),
    ...(kind === 'invoice' ? {} : { billingReference: 'CMP-1', reason: kind === 'credit' ? 'مرتجع | Returned goods' : 'تعديل سعر | Price adjustment' }),
    lines: [{ name: 'صنف اختبار | Test item', quantity: 1, unitPrice: 100, vatCategory: 'S' as const, vatRate: 15 }],
  }));
}

export interface ComplianceOutcome {
  passed: boolean;
  results: { profile: Profile; kind: DocumentKind; result: DocumentResult }[];
}

/**
 * Signs each compliance document with the compliance CSID (its own ICV/PIH chain from 1, separate
 * from the unit's real chain) and sends it to /compliance/invoices. Stops at the first refusal.
 */
export async function runComplianceChecks(
  client: ZatcaClient,
  credentials: ZatcaCredentials,
  privateKey: KeyObject,
  inputs: Omit<InvoiceInput, 'icv' | 'pih'>[],
): Promise<ComplianceOutcome> {
  const results: ComplianceOutcome['results'] = [];
  let pih = INITIAL_PIH;
  for (const [i, input] of inputs.entries()) {
    const { xml } = buildInvoiceXml({ ...input, icv: i + 1, pih });
    const signed = signInvoice(xml, { privateKey, certificate: credentials.token });
    const result = await client.complianceCheck(credentials, { invoiceHash: signed.invoiceHash, uuid: input.uuid, xml: signed.xml });
    results.push({ profile: input.profile, kind: input.kind, result });
    if (!result.accepted) return { passed: false, results };
    pih = signed.invoiceHash;
  }
  return { passed: true, results };
}
