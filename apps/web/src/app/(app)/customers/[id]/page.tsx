import { Pencil } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { Detail, LinkButton, PageHeader, Sheet, Stamp, Table, Td, Th } from '@/components/ui';
import { apiGet } from '@/lib/api.server';
import { formatDate, localName } from '@/lib/format';
import { requireCompanyUser } from '@/lib/guards';
import type { Customer } from '@/lib/types';

type Props = { params: Promise<{ id: string }> };

const load = async (params: Props['params']) => apiGet<Customer>(`/customers/${encodeURIComponent((await params).id)}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireCompanyUser('masterdata.manage');
  return { title: localName(await load(params), await getLocale()) };
}

export default async function CustomerPage({ params }: Props) {
  await requireCompanyUser('masterdata.manage');
  const [c, t, locale] = await Promise.all([load(params), getTranslations(), getLocale()]);
  const dash = (v: string | null) => v ?? '—';
  const address = [c.buildingNumber, c.street, c.district, c.city, c.postalCode].filter(Boolean).join('، ');
  const hasEnglish = Boolean(c.streetEn || c.cityEn || c.regionEn);
  const addressEn = [c.buildingNumber, c.streetEn, c.regionEn, c.cityEn, c.postalCode].filter(Boolean).join(', ');

  return (
    <>
      <PageHeader
        title={localName(c, locale)}
        back={{ href: '/customers', label: t('customers.title') }}
        badge={<Stamp tone="info">{t(`customers.types.${c.type}`)}</Stamp>}
        actions={
          <LinkButton href={`/customers/${c.id}/edit`} variant="secondary">
            <Pencil className="size-4" aria-hidden />
            {t('common.edit')}
          </LinkButton>
        }
      />
      <Sheet>
        <div className="border-b border-rule px-5 py-3">
          <h2 className="text-base font-semibold">{t('customers.details')}</h2>
        </div>
        <dl className="grid gap-x-5 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <Detail label={t('customers.nameAr')}>{c.nameAr}</Detail>
          <Detail label={t('customers.nameEn')}>
            <span dir="ltr">{c.nameEn}</span>
          </Detail>
          <Detail label={t('customers.vatNumber')}>
            <span className="num">{dash(c.vatNumber)}</span>
          </Detail>
          <Detail label={t('customers.crNumber')}>
            <span className="num">{dash(c.crNumber)}</span>
          </Detail>
          <Detail label={t('customers.otherId')}>{dash(c.otherId)}</Detail>
          <Detail label={t('customers.phone')}>
            <span dir="ltr" className="num">
              {dash(c.phone)}
            </span>
          </Detail>
          <Detail label={t('customers.email')}>
            <span dir="ltr">{dash(c.email)}</span>
          </Detail>
          <Detail label={t('customers.website')}>
            <span dir="ltr">{dash(c.website)}</span>
          </Detail>
          <div className="sm:col-span-2">
            <Detail label={t('customers.address')}>{address || '—'}</Detail>
          </div>
          {hasEnglish && (
            <div className="sm:col-span-2">
              <Detail label={`${t('customers.address')} (${t('common.english')})`}>
                <span dir="ltr">{addressEn}</span>
              </Detail>
            </div>
          )}
          <Detail label={t('customers.createdAt')}>{formatDate(c.createdAt, locale)}</Detail>
          {c.notes && (
            <div className="col-span-full">
              <Detail label={t('customers.notes')}>
                <span className="whitespace-pre-line font-normal">{c.notes}</span>
              </Detail>
            </div>
          )}
        </dl>
      </Sheet>

      <Sheet className="mt-5">
        <div className="border-b border-rule px-5 py-3">
          <h2 className="text-base font-semibold">{t('customers.projects')}</h2>
        </div>
        {c.projects.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">{t('customers.noProjects')}</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t('projects.name')}</Th>
                <Th num>{t('projects.purchaseOrders')}</Th>
              </tr>
            </thead>
            <tbody>
              {c.projects.map((p) => (
                <tr key={p.id} className="hover:bg-paper/70">
                  <Td>{p.name}</Td>
                  <Td num>
                    <Link href={`/purchase-orders?projectId=${p.id}`} className="hover:text-ledger hover:underline">
                      {p._count.purchaseOrders}
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="border-t border-rule px-5 py-3 text-xs text-muted">{t('customers.later')}</p>
      </Sheet>
    </>
  );
}
