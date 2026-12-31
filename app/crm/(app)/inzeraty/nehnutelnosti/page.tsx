import type { Metadata } from 'next';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Empty, Flash, PageTitle } from '@/components/crm-ui';
import { buttonStyles } from '@/components/ui/button';
import { portalStateLabel } from '@/components/ad-status';
import { NehMissing } from '@/components/neh-missing';
import { portalConnected, type PortalState } from '@/lib/crm/ads';
import { missingCount, missingForNeh } from '@/lib/crm/nehnutelnosti';
import { loadNehRows, locations, nehPortal, toFeedRow, type NehRaw } from '@/lib/crm/nehnutelnosti-feed';

export const metadata: Metadata = { title: 'Nehnutelnosti.sk' };
export const dynamic = 'force-dynamic';

/** Pripravenosť ponuky na export: maklér vidí svoje inzeráty, admin všetky. */
export default async function Nehnutelnosti() {
  const { supa, me } = await requireStaff('broker', 'admin');
  const isAdmin = me.role === 'admin';
  let raws: NehRaw[] | null = null;
  try { raws = (await loadNehRows(supa)).filter((r) => isAdmin || r.broker_id === me.id); } catch { /* hlásenie nižšie */ }
  const rows = (raws ?? []).map((raw) => {
    const r = toFeedRow(raw);
    const m = missingForNeh(r.ad, r.photos.length, r.broker, locations);
    return { raw, broker: r.broker, m, n: missingCount(m), p: nehPortal(raw) };
  }).sort((a, b) => a.n - b.n);
  const ready = rows.filter((r) => r.n === 0).length;
  const confirmed = rows.filter((r) => r.p?.state === 'caka' || r.p?.state === 'zverejneny').length;

  return (
    <div>
      <p className="mb-2"><Link href="/crm/inzeraty/" className="text-green-700 underline">← Inzeráty</Link></p>
      <PageTitle lead={portalConnected('nehnutelnosti') ? 'Portál si ponuku preberá sám, dvakrát denne.' : 'Automatické odosielanie je zatiaľ vypnuté. Údaje sa dajú pripraviť vopred.'}>Nehnutelnosti.sk</PageTitle>
      <Flash error={raws ? undefined : 'Inzeráty sa nepodarilo načítať.'} />
      <p className="mb-5 text-lg">V ponuke <strong>{rows.length}</strong> · úplné <strong>{ready}</strong> · potvrdené <strong>{confirmed}</strong></p>
      {rows.length === 0 ? <Empty>Žiadny váš inzerát nie je v ponuke.</Empty> : (
        <ul className="space-y-3">
          {rows.map(({ raw, broker, m, n, p }) => (
            <li key={raw.id} className="rounded-2xl border border-subtle bg-white p-4 shadow-card">
              <h2 className="text-lg font-semibold"><Link href={`/crm/inzeraty/${raw.id}/nehnutelnosti/`} className="hover:underline">{raw.title}</Link></h2>
              <p className="text-muted">{broker?.full_name ?? 'Bez makléra'} · {portalStateLabel('nehnutelnosti', p?.state as PortalState | undefined, p?.exported_at)}</p>
              {n === 0 ? <p className="text-success">Údaje sú úplné.</p> : <div className="mt-2 text-warning"><NehMissing id={raw.id} m={m} isAdmin={isAdmin} /></div>}
            </li>
          ))}
        </ul>
      )}
      {isAdmin && ready > 0 && <p className="mt-6"><a href="/crm/inzeraty/nehnutelnosti/vzorka/" download className={buttonStyles({ variant: 'secondary' })}><Download aria-hidden className="size-5" /> Stiahnuť vzorku súboru pre portál</a></p>}
    </div>
  );
}
