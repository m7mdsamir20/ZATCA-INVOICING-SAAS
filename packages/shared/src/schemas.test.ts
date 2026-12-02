import { describe, expect, it } from 'vitest';
import { changePasswordSchema, createCompanySchema, createUserSchema, updateUserSchema, vatNumberSchema } from './schemas.js';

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
