import type { DocumentKind, InvoiceInput, Profile } from '../types.js';

/**
 * Fake data only. 399999999900003 / 399999999800003 are ZATCA's own public test VAT numbers
 * (used in the SDK samples); names and addresses are invented.
 */
export const seller: InvoiceInput['seller'] = {
  name: 'شركة تجربة الفواتير المحدودة | Invoice Test Co',
  vatNumber: '399999999900003',
  otherId: { scheme: 'CRN', value: '1010010000' },
  address: { street: 'شارع التجربة', buildingNumber: '1234', additionalNumber: '5678', district: 'حي النموذج', city: 'الرياض', postalCode: '12345', country: 'SA' },
};

export const buyer: InvoiceInput['buyer'] = {
  name: 'مؤسسة العميل التجريبي | Sample Customer Est',
  vatNumber: '399999999800003',
  address: { street: 'شارع العميل', buildingNumber: '4321', district: 'حي العميل', city: 'جدة', postalCode: '23456', country: 'SA' },
};

export function sampleInput(profile: Profile, kind: DocumentKind, overrides: Partial<InvoiceInput> = {}): InvoiceInput {
  return {
    kind,
    profile,
    number: `T-${profile[0]}-${kind}-1`,
    uuid: '3cf5ee18-ee25-44ea-a444-2c37ba7f28be',
    issueDate: '2026-12-01',
    issueTime: '10:15:30',
    supplyDate: '2026-12-01',
    icv: 1,
    pih: 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==',
    paymentMeansCode: '10',
    seller,
    ...(profile === 'standard' ? { buyer } : {}),
    ...(kind === 'invoice' ? {} : { billingReference: 'T-INV-0001', reason: kind === 'credit' ? 'مرتجع بضاعة' : 'تصحيح سعر' }),
    lines: [
      { name: 'خدمة صيانة & تركيب <A>', quantity: 3, unitPrice: '33.335', vatCategory: 'S', vatRate: 15 },
      { name: 'قطعة غيار', quantity: '2.5', unitPrice: 40, discount: 5, vatCategory: 'S', vatRate: 15 },
    ],
    ...overrides,
  };
}
