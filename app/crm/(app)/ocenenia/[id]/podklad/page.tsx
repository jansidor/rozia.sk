import type { Metadata } from 'next';
import { BackLink } from '@/components/back-link';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle, one } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { PrintButton } from '@/components/print-button';
import { PitchDocument } from '@/components/pitch-document';
import { PITCH_LOGOS, PITCH_INTRO_MAX, PITCH_LINE_MAX, buildPitch, parsePitchOptions } from '@/lib/crm/pitch';
import { propertyTypeLabel } from '@/lib/crm/mandate';
import { localityName } from '@/lib/localities';
import { signedUrls } from '@/lib/crm/service';
import { STAFF_PHOTO_BUCKET } from '@/lib/crm/profile';

export const metadata: Metadata = { title: 'Podklad na získanie náboru' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const input = 'w-full rounded-xl border border-subtle bg-white px-3 py-2 text-base';

export default async function PitchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const q = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker');

  const [{ data }, { data: profile }] = await Promise.all([
    supa.from('valuations').select('id, property_type, city_slug, area_m2, estimate_low, estimate_high, payload').eq('id', id).eq('assigned_to', me.id).maybeSingle(),
    supa.from('staff_profiles').select('phone, photo_path').eq('staff_id', me.id).maybeSingle(),
  ]);
  if (!data) notFound();
  const v = data as { property_type: string | null; city_slug: string | null; area_m2: number | null; estimate_low: number | null; estimate_high: number | null; payload: Record<string, unknown> | null };
  const p = v.payload ?? {};
  const prof = one(profile as { phone: string | null; photo_path: string | null } | null);
  const photoUrl = prof?.photo_path ? (await signedUrls(STAFF_PHOTO_BUCKET, [prof.photo_path])).get(prof.photo_path) ?? null : null;
  const options = parsePitchOptions(q);
  const address = typeof p.adresa === 'string' && p.adresa.trim() ? p.adresa.trim() : null;
  const doc = buildPitch({
    propertyLabel: propertyTypeLabel(v.property_type),
    locality: v.city_slug ? localityName(v.city_slug) : null,
    address,
    areaM2: v.area_m2 == null ? null : Number(v.area_m2),
    estimateLow: v.estimate_low == null ? null : Number(v.estimate_low),
    estimateHigh: v.estimate_high == null ? null : Number(v.estimate_high),
    broker: { name: me.fullName, phone: prof?.phone ?? null, email: me.email, photoUrl },
    options,
    date: new Date(),
  });

  return (
    <>
      <BackLink href={`/crm/ocenenia/${id}/`} className="no-print">Ocenenie</BackLink>
      <div className="no-print">
        <PageTitle lead="PDF pre majiteľa s odhadom ceny, postupom predaja a vaším predstavením. Doplňte len to, čo chcete uviesť.">Podklad na získanie náboru</PageTitle>
        <form method="get" className="mb-6 grid gap-4 rounded-2xl border border-subtle bg-white p-4 shadow-card">
          <div>
            <label htmlFor="predstavenie" className="mb-1.5 block text-base font-medium">O vás (voliteľné)</label>
            <textarea id="predstavenie" name="predstavenie" rows={4} maxLength={PITCH_INTRO_MAX} defaultValue={options.intro} className={input} placeholder="Napíšte vlastnými slovami, čo ponúkate majiteľom." />
          </div>
          <div>
            <label htmlFor="prax" className="mb-1.5 block text-base font-medium">Prax alebo oblasť (voliteľné)</label>
            <input id="prax" name="prax" maxLength={PITCH_LINE_MAX} defaultValue={options.experience} className={input} />
          </div>
          <div>
            <label htmlFor="podmienky" className="mb-1.5 block text-base font-medium">Podmienky spolupráce (voliteľné)</label>
            <input id="podmienky" name="podmienky" maxLength={PITCH_LINE_MAX} defaultValue={options.terms} className={input} />
          </div>
          <div>
            <label htmlFor="logo" className="mb-1.5 block text-base font-medium">Logo</label>
            <select id="logo" name="logo" defaultValue={options.logo} className={input}>
              {Object.entries(PITCH_LOGOS).map(([k, l]) => <option key={k} value={k}>{l.label}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="secondary">Obnoviť náhľad</Button>
            <PrintButton>Stiahnuť PDF</PrintButton>
          </div>
        </form>
      </div>
      <PitchDocument doc={doc} />
    </>
  );
}
