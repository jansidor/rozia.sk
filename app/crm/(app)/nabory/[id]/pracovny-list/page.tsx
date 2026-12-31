import type { Metadata } from 'next';
import { BackLink } from '@/components/back-link';
import Link from '@/components/crm-link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle, dateTime } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { PrintButton } from '@/components/print-button';
import { VoiceCapture } from '@/components/voice-capture';
import { FormDraft } from '@/components/form-draft';
import { WorksheetFields } from '@/components/worksheet-form';
import { WORKSHEETS, isWorksheetKind, progress, splitAddress, type WorksheetData } from '@/lib/crm/worksheets';

export const metadata: Metadata = { title: 'Pracovný list' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Mandate { id: string; title: string; status: string; property_type: string | null; address: string | null; parcel_no: string | null; lv_no: string | null; area_m2: number | null }

export default async function WorksheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; chyba?: string }> }) {
  const { id } = await params;
  const { ok, chyba } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supa, me } = await requireStaff('broker', 'admin');

  // Dotazy na nábor a uložený list sú nezávislé, bežia naraz (druhý potrebuje druh listu, ten sa dá určiť z typu náboru až po prvom, preto ho filtrujeme v pamäti).
  const [{ data }, { data: savedRows }] = await Promise.all([
    supa.from('mandates').select('id, title, status, property_type, address, parcel_no, lv_no, area_m2').eq('id', id).maybeSingle(),
    supa.from('mandate_worksheets').select('kind, data, updated_at').eq('mandate_id', id),
  ]);
  if (!data) notFound();
  const m = data as Mandate;
  const back = <BackLink href={`/crm/nabory/${id}/`} className="no-print">{m.title}</BackLink>;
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
  const row = ((savedRows ?? []) as { kind: string; data: WorksheetData; updated_at: string }[]).find((r) => r.kind === kind) ?? null;
  // Prvé otvorenie: predvyplní sa z náboru, čo je známe (adresa, parcela, výmera, maklér, dnešný dátum).
  const values: WorksheetData = row?.data ?? Object.fromEntries(Object.entries({
    ...(kind === 'pozemky' ? {} : Object.fromEntries(Object.entries(splitAddress(m.address)).filter(([k]) => sheet.sections.some((sec) => sec.fields.some((f) => f.k === k))))),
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
      <Flash ok={ok} error={chyba} />
      {!editable && <p className="mb-4 text-muted">Nábor nie je aktívny, pracovný list sa dá len prezerať.</p>}

      {editable && <VoiceCapture mandateId={id} formId="ws-form" />}

      <form id="ws-form" method="post" action={`/crm/nabory/${id}/pracovny-list/ulozit/`} className="pb-28">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="kind" value={kind} />
        {/* Čo list obsahoval pri načítaní: pri uložení sa tým rozozná, čo medzitým zmenil niekto iný (druhé okno). */}
        <input type="hidden" name="orig" value={JSON.stringify(row?.data ?? {})} />
        {editable && <FormDraft userId={me.id} formId={`pracovny-list-${id}-${kind}`} />}
        <fieldset disabled={!editable} className="contents">
          <WorksheetFields sheet={sheet} data={values} />
        </fieldset>
        {editable && (
          <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-subtle bg-white/95 px-4 py-3 shadow-card backdrop-blur">
            {/* Presne dve tlačidlá: stiahnuť list do zariadenia (tlač do PDF) a uložiť hodnoty do listu s návratom na nábor. */}
            <div className="mx-auto flex max-w-5xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              <PrintButton>Stiahnuť do zariadenia</PrintButton>
              <Button type="submit" name="po" value="detail">Uložiť do pracovného listu a späť na nábor</Button>
            </div>
          </div>
        )}
      </form>
    </>
  );
}
