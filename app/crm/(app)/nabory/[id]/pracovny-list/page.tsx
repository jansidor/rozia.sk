import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { PrintButton } from '@/components/print-button';
import { WorksheetFields } from '@/components/worksheet-form';
import { WORKSHEETS, isWorksheetKind, progress, type WorksheetData } from '@/lib/crm/worksheets';
import { saveWorksheet } from '../../../../actions';

export const metadata: Metadata = { title: 'Pracovný list' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Mandate { id: string; title: string; status: string; property_type: string | null; address: string | null; parcel_no: string | null; lv_no: string | null; area_m2: number | null }

export default async function WorksheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');

  const { data } = await supa.from('mandates').select('id, title, status, property_type, address, parcel_no, lv_no, area_m2').eq('id', id).maybeSingle();
  if (!data) notFound();
  const m = data as Mandate;
  const back = <p className="mb-2 no-print"><Link href={`/crm/nabory/${id}/`} className="text-green-700 underline">← {m.title}</Link></p>;
  const kind = m.property_type === 'chaty' ? 'domy' : m.property_type;

  if (!isWorksheetKind(kind)) {
    return (
      <>
        {back}
        <PageTitle>Pracovný list</PageTitle>
        <p>Nábor nemá typ nehnuteľnosti, ku ktorému existuje pracovný list. Typ nastavíte v detaile náboru v časti Dokumenty.</p>
      </>
    );
  }

  const sheet = WORKSHEETS[kind];
  const { data: saved } = await supa.from('mandate_worksheets').select('data, updated_at').eq('mandate_id', id).eq('kind', kind).maybeSingle();
  const row = saved as { data: WorksheetData; updated_at: string } | null;
  // Prvé otvorenie: predvyplní sa z náboru, čo je známe (adresa, parcela, výmera, maklér, dnešný dátum).
  const values: WorksheetData = row?.data ?? Object.fromEntries(Object.entries({
    ulica: kind === 'pozemky' ? undefined : m.address ?? undefined,
    lokalita: kind === 'pozemky' ? m.address ?? undefined : undefined,
    parcela: m.parcel_no ?? undefined,
    lv: m.lv_no ?? undefined,
    vymera: kind === 'pozemky' && m.area_m2 != null ? String(m.area_m2) : undefined,
    makler: me.fullName ?? undefined,
    datum: new Intl.DateTimeFormat('sk-SK', { timeZone: 'Europe/Bratislava' }).format(new Date()),
  }).filter(([, v]) => v !== undefined)) as WorksheetData;
  const { filled, total } = progress(kind, row?.data);
  const editable = m.status === 'aktivny';

  return (
    <>
      {back}
      <PageTitle lead={row ? `Vyplnené ${filled} z ${total} polí · uložené ${dateTime(row.updated_at)}` : 'Zatiaľ neuložené. Vyplňte, čo viete, zvyšok doplníte neskôr.'}>{sheet.title}</PageTitle>
      {sheet.provisional && (
        <p className="mb-4 rounded-xl border-2 border-warning bg-warning-bg px-4 py-3">Návrh listu: pôvodná šablóna pracovného listu pre pozemok ešte nie je v knižnici. Polia sa po jej dodaní upravia.</p>
      )}
      <Flash ok={ok} error={chyba} />
      {!editable && <p className="mb-4 text-muted">Nábor nie je aktívny, pracovný list sa dá len prezerať.</p>}

      <form action={saveWorksheet} className="pb-28">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="kind" value={kind} />
        <fieldset disabled={!editable} className="contents">
          <WorksheetFields sheet={sheet} data={values} />
        </fieldset>
        {editable && (
          <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-subtle bg-white/95 px-4 py-3 shadow-card backdrop-blur">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-end gap-2">
              <PrintButton>Tlačiť</PrintButton>
              <Button type="submit" name="po" value="ostat" variant="secondary">Uložiť rozpracované</Button>
              <Button type="submit" name="po" value="detail">Uložiť a späť</Button>
            </div>
          </div>
        )}
      </form>
    </>
  );
}
