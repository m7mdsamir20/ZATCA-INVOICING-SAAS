import { OWNER_ROLE_KEY } from '@zatca/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader, Sheet, Stamp } from '@/components/ui';
import { SetPasswordForm } from '@/components/set-password-form';
import { apiGet } from '@/lib/api.server';
import { requireCompanyUser } from '@/lib/guards';
import type { UserOptions, UserRow } from '@/lib/types';
import { UserForm } from '../user-form';

type Props = { params: Promise<{ id: string }> };

const load = async (params: Props['params']) => apiGet<UserRow>(`/company/users/${encodeURIComponent((await params).id)}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireCompanyUser('users.manage');
  return { title: (await load(params)).name };
}

export default async function UserPage({ params }: Props) {
  const me = await requireCompanyUser('users.manage');
  const [user, options, t] = await Promise.all([load(params), apiGet<UserOptions>('/company/users/options'), getTranslations()]);
  return (
    <>
      <PageHeader
        level="h2"
        title={user.name}
        back={{ href: '/settings/users', label: t('users.title') }}
        badge={<Stamp tone={user.status === 'ACTIVE' ? 'ok' : 'bad'}>{t(`status.${user.status}`)}</Stamp>}
      />
      {user.manageable ? (
        <div className="space-y-5">
          <UserForm user={user} options={options} isSelf={user.id === me.id} />
          {/* Your own password is changed from "My account", where the current password is checked. */}
          {user.id !== me.id && <SetPasswordForm endpoint={`/company/users/${user.id}/password`} />}
        </div>
      ) : (
        <Sheet>
          <p className="px-5 py-4 text-sm text-muted">
            {t(user.role?.key === OWNER_ROLE_KEY ? 'errors.user.ownerOnly' : 'errors.user.outOfReach')}
          </p>
        </Sheet>
      )}
    </>
  );
}
