import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { webLeads, type WebLead, type WebLeadKind } from '@/lib/crm/service';
import { Empty, PageTitle, dateTime, mailHref } from '@/components/crm-ui';

export const metadata: Metadata = { title: 'Dopyty z webu' };
export const dynamic = 'force-dynamic';

const KIND_SK: Record<WebLeadKind, string> = { kariera: 'Kariéra', kontakt: 'Kontakt', dopyt: 'Dopyt k inzerátu', ocenenie: 'Ocenenie' };
const isKind = (v: unknown): v is WebLeadKind => typeof v === 'string' && Object.hasOwn(KIND_SK, v);

function detail(l: WebLead): string | null {
  const p = l.payload ?? {};
  if (typeof p.context === 'string' && p.context) return p.context;
  if (l.kind === 'ocenenie') {
    const parts = [p.address, p.locality, p.areaM2 ? `${p.areaM2} m²` : null, p.estimate ? `odhad ${p.estimate}` : null].filter((x) => typeof x === 'string' || typeof x === 'number');
    return parts.length ? parts.join(' · ') : null;
  }
  return null;
}

export default async function WebLeads({ searchParams }: { searchParams: Promise<{ typ?: string }> }) {
  const { typ } = await searchParams;
  await requireStaff('admin');
  const kind = isKind(typ) ? typ : null;
  const rows = await webLeads(kind);
  const tab = (active: boolean) =>
    `min-h-11 content-center rounded-xl border px-4 text-base font-medium ${active ? 'border-green-950 bg-green-950 text-white' : 'border-control bg-white'}`;

  return (
    <>
      <PageTitle lead="Správy z formulárov na webe rozia.sk (kariéra, kontakt, dopyt k inzerátu, ocenenie). Najnovšie hore, mažú sa po lehote z Nastavení.">Dopyty z webu</PageTitle>
      <nav aria-label="Filter typu" className="mb-4 flex flex-wrap gap-2">
        <Link href="/crm/dopyty/" className={tab(!kind)}>Všetky</Link>
        {Object.entries(KIND_SK).map(([key, label]) => (
          <Link key={key} href={`/crm/dopyty/?typ=${key}`} className={tab(kind === key)}>{label}</Link>
        ))}
      </nav>
      {rows === null ? (
        <p role="alert" className="mb-4 text-danger">Dopyty sa nepodarilo načítať. Skontrolujte, či má server nastavený servisný kľúč Supabase.</p>
      ) : rows.length === 0 ? (
        <Empty>Zatiaľ žiadne dopyty.</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((l) => {
            const d = detail(l);
            return (
              <li key={l.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
                <span className="block text-lg font-semibold">{l.name}</span>
                <span className="block text-muted">{KIND_SK[l.kind] ?? l.kind} · {dateTime(l.created_at)}</span>
                <span className="mt-1 block">
                  {l.phone && <a className="text-green-700 underline" href={`tel:${l.phone.replace(/\s/g, '')}`}>{l.phone}</a>}
                  {l.phone && l.email && ' · '}
                  {l.email && <a className="text-green-700 underline" href={mailHref(l.email)}>{l.email}</a>}
                </span>
                {(l.phone || l.email) && (
                  <span className="mt-2 flex flex-wrap gap-2">
                    {l.phone && <a className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 px-4 font-semibold hover:bg-green-50" href={`tel:${l.phone.replace(/\s/g, '')}`}>Zavolať</a>}
                    {l.email && <a className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 px-4 font-semibold hover:bg-green-50" href={mailHref(l.email)}>Odpísať</a>}
                  </span>
                )}
                {d && <span className="mt-1 block text-muted">{d}</span>}
                {l.message && <p className="mt-2 whitespace-pre-line">{l.message}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
