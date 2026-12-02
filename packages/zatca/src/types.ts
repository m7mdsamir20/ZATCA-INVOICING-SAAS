import type { DecInput } from './money.js';

/** 388 invoice, 381 credit note, 383 debit note. */
export type DocumentKind = 'invoice' | 'credit' | 'debit';
/** standard = tax invoice (B2B, cleared); simplified = B2C (reported). */
export type Profile = 'standard' | 'simplified';

/** VAT category (UNCL5305 subset used in KSA): standard, zero-rated, exempt, out of scope. */
export type VatCategory = 'S' | 'Z' | 'E' | 'O';

export interface Address {
  street: string;
  /** 4 digits (BR-KSA-37). */
  buildingNumber: string;
  /** Additional number of the national address (cbc:PlotIdentification), when known. */
  additionalNumber?: string;
  district: string;
  city: string;
  /** 5 digits for SA. */
  postalCode: string;
  /** ISO 3166-1 alpha-2, e.g. SA. */
  country: string;
}

export interface Seller {
  /** Registration name as printed (Arabic, or "Arabic | English"). */
  name: string;
  /** 15 digits, starts and ends with 3. */
  vatNumber: string;
  /** Other seller ID, usually the commercial registration (scheme CRN). */
  otherId?: { scheme: 'CRN' | 'MOM' | 'MLS' | 'SAG' | 'OTH' | '700'; value: string };
  address: Address;
}

export interface Buyer {
  name?: string;
  vatNumber?: string;
  /** For a buyer without VAT number (e.g. NAT national ID, CRN, TIN...). */
  otherId?: { scheme: 'TIN' | 'CRN' | 'MOM' | 'MLS' | '700' | 'SAG' | 'NAT' | 'GCC' | 'IQA' | 'PAS' | 'OTH'; value: string };
  address?: Address;
}

export interface Line {
  name: string;
  quantity: DecInput;
  /** UN/ECE rec 20 unit code; PCE (piece) when omitted. */
  unitCode?: string;
  /** Unit price before VAT. */
  unitPrice: DecInput;
  /** Line discount amount before VAT (an allowance on the line). */
  discount?: DecInput;
  vatCategory: VatCategory;
  /** VAT rate in percent, e.g. 15. Must be 0 for Z, E and O. */
  vatRate: DecInput;
  /** Required for Z, E and O: VATEX code and text. */
  exemption?: { code: string; reason: string };
}

/** A document-level discount, in one VAT category (BG-20). */
export interface DocumentDiscount {
  amount: DecInput;
  reason: string;
  vatCategory: VatCategory;
  vatRate: DecInput;
  exemption?: { code: string; reason: string };
}

export interface InvoiceInput {
  kind: DocumentKind;
  profile: Profile;
  /** Visible document number (BT-1). */
  number: string;
  uuid: string;
  /** YYYY-MM-DD and HH:mm:ss, KSA local time. */
  issueDate: string;
  issueTime: string;
  /** Supply date (KSA-5), required for standard invoices. */
  supplyDate?: string;
  /** Invoice counter value (KSA-16) of the EGS unit. */
  icv: number | bigint;
  /** Hash of the previous document of the EGS unit (KSA-13). */
  pih: string;
  currency?: 'SAR';
  /** UNCL4461 payment means code, e.g. 10 cash, 30 credit, 42 bank transfer, 48 card, 1 not defined. */
  paymentMeansCode?: string;
  /** Credit/debit notes: number of the original invoice (BT-25) and the reason (KSA-10). */
  billingReference?: string;
  reason?: string;
  note?: string;
  seller: Seller;
  buyer?: Buyer;
  lines: Line[];
  discounts?: DocumentDiscount[];
}
