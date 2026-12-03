import type { Buyer, Seller } from '@zatca/zatca';
import { badRequest } from '../common/errors.js';

const ADDRESS_FIELDS = ['street', 'buildingNumber', 'district', 'city', 'postalCode'] as const;

interface AddressRecord {
  street: string | null;
  buildingNumber: string | null;
  district: string | null;
  city: string | null;
  postalCode: string | null;
}

/** Fields of a national address that ZATCA requires and that are empty. */
function missingAddress(record: AddressRecord): Record<string, string> {
  const missing: Record<string, string> = {};
  for (const field of ADDRESS_FIELDS) if (!record[field]) missing[field] = 'required';
  return missing;
}

const addressOf = (record: AddressRecord) => ({
  street: record.street!,
  buildingNumber: record.buildingNumber!,
  district: record.district!,
  city: record.city!,
  postalCode: record.postalCode!,
  country: 'SA',
});

/**
 * The seller as ZATCA sees it: the company's registration name, VAT number, CR number and national
 * address. ZATCA requires street, building number, district, city and postal code.
 */
export function sellerOf(company: AddressRecord & { nameAr: string; vatNumber: string; crNumber: string }): Seller {
  const missing = missingAddress(company);
  if (Object.keys(missing).length > 0) throw badRequest('zatca.addressIncomplete', missing);
  return {
    name: company.nameAr,
    vatNumber: company.vatNumber,
    ...(company.crNumber ? { otherId: { scheme: 'CRN' as const, value: company.crNumber } } : {}),
    address: addressOf(company),
  };
}

export interface CustomerRecord extends AddressRecord {
  nameAr: string;
  vatNumber: string | null;
  crNumber: string | null;
  otherId: string | null;
}

/**
 * The buyer of a document. A tax invoice (standard) needs the buyer's name, full national address
 * and VAT number — or, without one, another identifier (BR-KSA-14, BR-KSA-63). A simplified one
 * carries whatever is known about the customer, if any.
 */
export function buyerOf(customer: CustomerRecord | null, standard: boolean): Buyer | undefined {
  if (!customer) {
    if (standard) throw badRequest('validation', { customerId: 'customer.required' });
    return undefined;
  }
  const missing = missingAddress(customer);
  const complete = Object.keys(missing).length === 0;
  if (standard && !complete) throw badRequest('customer.addressIncomplete', missing);
  const otherId = customer.vatNumber
    ? undefined
    : customer.crNumber
      ? { scheme: 'CRN' as const, value: customer.crNumber }
      : customer.otherId
        ? { scheme: 'OTH' as const, value: customer.otherId }
        : undefined;
  if (standard && !customer.vatNumber && !otherId) throw badRequest('customer.idMissing');
  return {
    name: customer.nameAr,
    ...(customer.vatNumber ? { vatNumber: customer.vatNumber } : {}),
    ...(otherId ? { otherId } : {}),
    ...(complete ? { address: addressOf(customer) } : {}),
  };
}
