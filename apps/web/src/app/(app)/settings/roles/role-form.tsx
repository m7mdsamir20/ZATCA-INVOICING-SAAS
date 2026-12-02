'use client';

import { PERMISSIONS, type Permission } from '@zatca/shared';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ActionButton } from '@/components/action-button';
import { CheckboxGroup, Form, TextField } from '@/components/form';
import { Section, Sheet } from '@/components/ui';
import { api } from '@/lib/api.client';
import type { RoleRow } from '@/lib/types';

/**
 * Create (no role) or edit a custom role. The company-manager role is fixed and never reaches here.
 * Only the permissions the signed-in user holds are offered (the API enforces the same rule).
 */
export function RoleForm({ role, held }: { role?: RoleRow; held: readonly Permission[] }) {
  const t = useTranslations();
  const router = useRouter();

  async function save(data: FormData) {
    const body = {
      nameAr: String(data.get('nameAr') ?? ''),
      nameEn: String(data.get('nameEn') ?? ''),
      permissions: data.getAll('permissions').map(String),
    };
    if (role) {
      await api('PUT', `/company/roles/${role.id}`, body);
      router.refresh();
    } else {
      await api('POST', '/company/roles', body);
      router.push('/settings/roles');
      router.refresh();
    }
  }

  return (
    <Sheet>
      <Form action={save} submitLabel={role ? t('common.save') : t('roles.create')} success={role ? t('common.saved') : undefined}>
        <Section title={t('roles.name')}>
          <TextField name="nameAr" label={t('roles.nameAr')} required defaultValue={role?.nameAr ?? ''} />
          <TextField name="nameEn" label={t('roles.nameEn')} required dir="ltr" defaultValue={role?.nameEn ?? ''} />
        </Section>
        <Section title={t('roles.permissions')}>
          <CheckboxGroup
            name="permissions"
            legend={t('roles.permissions')}
            options={PERMISSIONS.filter((p) => held.includes(p)).map((p) => ({ value: p, label: t(`permissions.${p}`) }))}
            defaultValue={role?.permissions ?? []}
          />
        </Section>
      </Form>
      {role && (
        <div className="border-t border-rule px-5 py-4">
          <ActionButton
            variant="danger"
            label={t('common.delete')}
            done={t('roles.deleted')}
            confirm={t('roles.deleteConfirm')}
            runAction={async () => {
              await api('DELETE', `/company/roles/${role.id}`);
              router.push('/settings/roles');
              router.refresh();
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
