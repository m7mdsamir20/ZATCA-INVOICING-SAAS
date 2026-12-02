'use client';

import { OWNER_ROLE_KEY } from '@zatca/shared';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CheckboxGroup, Form, PasswordField, SelectField, TextField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import { localName } from '@/lib/format';
import type { UserOptions, UserRow } from '@/lib/types';

/**
 * Create (no user) or edit a company user. A new user gets the starting password the manager
 * types here; later password changes go through SetPasswordForm or the user's own account page.
 */
export function UserForm({ user, options, isSelf }: { user?: UserRow; options: UserOptions; isSelf?: boolean }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [roleId, setRoleId] = useState(user?.role?.id ?? options.roles.find((r) => r.key !== OWNER_ROLE_KEY)?.id ?? '');
  const isOwnerRole = options.roles.find((r) => r.id === roleId)?.key === OWNER_ROLE_KEY;

  async function save(data: FormData) {
    const common = {
      name: String(data.get('name') ?? ''),
      email: String(data.get('email') ?? ''),
      phone: String(data.get('phone') ?? ''),
      roleId: String(data.get('roleId') ?? ''),
      branchIds: data.getAll('branchIds').map(String),
    };
    if (user) {
      await api('PUT', `/company/users/${user.id}`, { ...common, status: String(data.get('status') ?? user.status) });
      router.refresh();
    } else {
      await api('POST', '/company/users', { ...common, username: String(data.get('username') ?? ''), password: String(data.get('password') ?? '') });
      router.push('/settings/users');
      router.refresh();
    }
  }

  const statusLocked = !!isSelf;

  return (
    <Sheet>
      <Form action={save} submitLabel={user ? t('common.save') : t('users.create')} success={user ? t('common.saved') : undefined}>
        <Section title={t('users.account')} hint={user ? undefined : t('users.passwordHint')}>
          <TextField name="name" label={t('users.name')} required defaultValue={user?.name ?? ''} />
          <TextField name="phone" label={t('users.phone')} optional type="tel" dir="ltr" placeholder="05XXXXXXXX" defaultValue={user?.phone ?? ''} />
          <TextField
            name="username"
            label={t('users.username')}
            required={!user}
            disabled={!!user}
            dir="ltr"
            autoComplete="off"
            defaultValue={user?.username ?? ''}
            hint={t('users.usernameFixed')}
          />
          {!user && <PasswordField name="password" label={t('password.label')} required minLength={10} />}
          <TextField name="email" label={t('users.email')} type="email" optional dir="ltr" autoComplete="off" defaultValue={user?.email ?? ''} />
          {user && (
            <SelectField
              name="status"
              label={t('users.status')}
              defaultValue={user.status}
              disabled={statusLocked}
              options={[
                { value: 'ACTIVE', label: t('users.statusActive') },
                { value: 'DISABLED', label: t('users.statusDisabled') },
              ]}
            />
          )}
        </Section>
        <Section title={t('users.access')}>
          <SelectField
            name="roleId"
            label={t('users.role')}
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            disabled={isSelf}
            options={options.roles.map((r) => ({ value: r.id, label: localName(r, locale) }))}
          />
          {isSelf && <input type="hidden" name="roleId" value={roleId} />}
          {isOwnerRole ? (
            <p className="self-end pb-2 text-xs text-muted sm:col-span-2">{t('users.allBranchesOwner')}</p>
          ) : options.branches.length === 0 ? (
            <p className="self-end pb-2 text-xs text-st-pending sm:col-span-2">{t('users.noBranches')}</p>
          ) : (
            <CheckboxGroup
              name="branchIds"
              legend={t('users.branches')}
              options={options.branches.map((b) => ({ value: b.id, label: localName(b, locale) }))}
              defaultValue={user?.branches.map((b) => b.id) ?? (options.branches.length === 1 ? [options.branches[0]!.id] : [])}
            />
          )}
        </Section>
        {/* Disabled selects aren't submitted; send the unchanged status explicitly. */}
        {user && statusLocked && <input type="hidden" name="status" value={user.status} />}
      </Form>
    </Sheet>
  );
}
