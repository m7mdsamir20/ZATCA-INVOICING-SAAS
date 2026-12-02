import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Stamp } from '@/components/ui';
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
  const tone = user.status === 'ACTIVE' ? 'ok' : user.status === 'INVITED' ? 'pending' : 'bad';
  return (
    <>
      <div className="mb-4">
        <Link href="/settings/users" className="text-xs text-muted hover:text-ledger">
          {t('users.title')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">{user.name}</h2>
          <Stamp tone={tone}>{t(`status.${user.status}`)}</Stamp>
        </div>
      </div>
      <UserForm user={user} options={options} isSelf={user.id === me.id} />
    </>
  );
}
