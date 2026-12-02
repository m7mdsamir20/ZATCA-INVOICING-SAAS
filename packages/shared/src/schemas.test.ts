import { describe, expect, it } from 'vitest';
import { bankAccountSchema, changePasswordSchema, taxRateSchema, createCompanySchema, createUserSchema, updateUserSchema, vatNumberSchema } from './schemas.js';

const company = {
  nameAr: 'شركة',
  nameEn: 'Co',
  vatNumber: '300000000000003',
  crNumber: '1010101010',
  subscriptionStart: '2026-01-01',
  subscriptionEnd: '2027-01-01',
  manager: { name: 'مدير', username: 'mgr.one', password: 'long-enough-1' },
};

describe('accounts without email', () => {
  it('creates a company manager with a password and no email', () => {
    const parsed = createCompanySchema.parse({ ...company, manager: { ...company.manager, email: '' } });
    expect(parsed.manager.email).toBeUndefined();
    expect(parsed.manager.password).toBe('long-enough-1');
  });

  it('rejects a short starting password', () => {
    const result = createCompanySchema.safeParse({ ...company, manager: { ...company.manager, password: 'short' } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('password.tooShort');
  });

  it('requires a password when creating a user, but never on update', () => {
    const user = { name: 'موظف', username: 'emp.one', roleId: 'r1', branchIds: ['b1'] };
    expect(createUserSchema.safeParse(user).success).toBe(false);
    expect(createUserSchema.safeParse({ ...user, password: 'long-enough-1' }).success).toBe(true);
    const update = updateUserSchema.parse({ ...user, password: 'ignored-value', status: 'ACTIVE' });
    expect('password' in update).toBe(false);
  });

  it('checks the new password policy when a user changes their own', () => {
    expect(changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'short' }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'long-enough-1' }).success).toBe(true);
  });
});

describe('VAT number', () => {
  it('is 15 digits starting and ending with 3', () => {
    expect(vatNumberSchema.safeParse('300000000000003').success).toBe(true);
    expect(vatNumberSchema.safeParse('123').success).toBe(false);
  });
});

describe('bank account', () => {
  // A structurally valid test IBAN (checksum computed for "SA" + 22 digits); not a real account.
  const valid = 'SA0380000000608010167519';

  it('normalises spaces and case and checks the IBAN checksum', () => {
    const parsed = bankAccountSchema.parse({ bankName: 'بنك', accountName: 'الشركة', iban: 'sa03 8000 0000 6080 1016 7519' });
    expect(parsed.iban).toBe(valid);
    expect(parsed.isActive).toBe(true);
    expect(bankAccountSchema.safeParse({ bankName: 'بنك', accountName: 'الشركة', iban: 'SA0480000000608010167519' }).success).toBe(false);
    expect(bankAccountSchema.safeParse({ bankName: 'بنك', accountName: 'الشركة', iban: 'GB0380000000608010167519' }).success).toBe(false);
  });
});

describe('VAT rate', () => {
  it('accepts 0–100 with up to two decimals', () => {
    expect(taxRateSchema.safeParse({ ratePercent: '15', effectiveFrom: '2020-07-01' }).success).toBe(true);
    expect(taxRateSchema.safeParse({ ratePercent: '12.5', effectiveFrom: '2020-07-01' }).success).toBe(true);
    expect(taxRateSchema.safeParse({ ratePercent: '101', effectiveFrom: '2020-07-01' }).success).toBe(false);
    expect(taxRateSchema.safeParse({ ratePercent: '15.123', effectiveFrom: '2020-07-01' }).success).toBe(false);
    expect(taxRateSchema.safeParse({ ratePercent: '-1', effectiveFrom: '2020-07-01' }).success).toBe(false);
  });
});
