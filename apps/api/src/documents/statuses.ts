/** Accepted by ZATCA: the only invoices a note can correct. */
export const ACCEPTED = ['CLEARED', 'REPORTED'];
/** Notes that count against an invoice: issued (waiting for ZATCA) or accepted. */
export const LIVE = ['ISSUED', 'CLEARED', 'REPORTED'];

/** Valid for the customer to hold: a tax (standard) one once cleared, a simplified one from issue. */
export function isValidDocument(doc: { profile: string; status: string }): boolean {
  if (doc.profile === 'STANDARD') return doc.status === 'CLEARED';
  return doc.status === 'ISSUED' || doc.status === 'REPORTED';
}
