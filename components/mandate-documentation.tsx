import { Button } from '@/components/ui/button';
import { LvAutoRead } from '@/components/lv-autoread';
import { inputStyles } from '@/components/ui/field';
import { dateTime } from '@/components/crm-ui';
import { deleteMandateFile, legalStep, sendToLegal } from '@/app/crm/actions';
import {
  CONTRACT_KIND_LABEL, FILE_KIND_LABEL, LEGAL_STATUS_LABEL, LAWYER_KINDS, BROKER_KINDS, formatSize, isOpenRequest,
  type ContractKind, type FileKind, type LegalStatus,
} from '@/lib/crm/legal';

export interface FileRow { id: string; kind: FileKind; original_name: string; size_bytes: number; note: string | null; uploaded_by: string; created_at: string }
export interface RequestRow {
  id: string; contract_kind: ContractKind; status: LegalStatus; instructions: string | null; lawyer_note: string | null; created_at: string; updated_at: string;
}

export function FileList({ files, names, backTo, canDelete, me }: { files: FileRow[]; names: Map<string, string>; backTo: string; canDelete: (f: FileRow) => boolean; me: string }) {
  if (files.length === 0) return <p className="mt-3 text-muted">Zatiaľ nie je nahraný žiadny dokument.</p>;
  return (
    <ul className="mt-3 divide-y divide-subtle rounded-xl border border-subtle">
      {files.map((f) => (
        <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="min-w-0">
            <a href={`/crm/dokumentacia/${f.id}/`} className="font-medium text-green-700 underline hover:text-green-950">{f.original_name}</a>
            <span className="block text-base text-muted">
              {FILE_KIND_LABEL[f.kind] ?? f.kind} · {formatSize(f.size_bytes)} · {dateTime(f.created_at)} · {f.uploaded_by === me ? 'vy' : names.get(f.uploaded_by) ?? (f.kind === 'navrh_zmluvy' ? 'právnik' : 'iný používateľ')}
              {f.note ? ` · ${f.note}` : ''}
            </span>
          </div>
          {canDelete(f) && (
            <form action={deleteMandateFile}>
              <input type="hidden" name="id" value={f.id} />
              <input type="hidden" name="back" value={backTo} />
              <Button type="submit" variant="secondary" size="sm">Zmazať</Button>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}

export function UploadForm({ mandateId, backTo, lawyer }: { mandateId: string; backTo: string; lawyer?: boolean }) {
  const kinds = lawyer ? LAWYER_KINDS : BROKER_KINDS;
  return (
    <form id={`upload-${lawyer ? 'l' : 'b'}`} method="post" action="/crm/dokumentacia/nahrat/" encType="multipart/form-data" className="mt-4 grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="mandate" value={mandateId} />
      <input type="hidden" name="back" value={backTo} />
      <div>
        <label htmlFor={`kind-${lawyer ? 'l' : 'b'}`} className="mb-1.5 block text-base font-medium">Druh dokumentu</label>
        <select id={`kind-${lawyer ? 'l' : 'b'}`} name="kind" required defaultValue={kinds[0]} className={inputStyles}>
          {kinds.map((k) => <option key={k} value={k}>{FILE_KIND_LABEL[k]}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`file-${lawyer ? 'l' : 'b'}`} className="mb-1.5 block text-base font-medium">Súbor (PDF, Word, JPG, PNG, do 4 MB)</label>
        <input id={`file-${lawyer ? 'l' : 'b'}`} name="file" type="file" required accept=".pdf,.docx,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className={inputStyles} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`note-${lawyer ? 'l' : 'b'}`} className="mb-1.5 block text-base font-medium">Poznámka (nepovinné, bez rodných čísel)</label>
        <input id={`note-${lawyer ? 'l' : 'b'}`} name="note" maxLength={300} className={inputStyles} />
      </div>
      {!lawyer && <LvAutoRead formId="upload-b" />}
      <div className="sm:col-span-2"><Button type="submit" variant="secondary">Nahrať dokument</Button></div>
    </form>
  );
}

/** Sekcia Dokumentácia v detaile náboru: dokumenty, podklady a žiadosť o vypracovanie zmluvy pre právnika. */
export function MandateDocumentation({ mandateId, files, requests, names, me, canEdit }: {
  mandateId: string; files: FileRow[]; requests: RequestRow[]; names: Map<string, string>; me: string; canEdit: boolean;
}) {
  const backTo = `/crm/nabory/${mandateId}/`;
  const open = requests.filter((r) => isOpenRequest(r.status));
  const taken = open.some((r) => r.status === 'prevzate');
  const hasBase = files.some((f) => f.kind !== 'navrh_zmluvy');
  return (
    <section id="dokumentacia" className="mb-6 scroll-mt-20 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby="dokumentacia-h">
      <h2 id="dokumentacia-h" className="text-lg font-semibold">Dokumentácia</h2>
      <p className="mt-1 text-muted">Nahrajte dokumenty a podklady k náboru (LV, totožnosť, plnomocenstvo). Potom ich odošlite právnikovi na vypracovanie zmluvy.</p>

      <FileList files={files} names={names} backTo={backTo} me={me}
        canDelete={(f) => canEdit && f.kind !== 'navrh_zmluvy' && !taken && f.uploaded_by === me} />
      {canEdit && <UploadForm mandateId={mandateId} backTo={backTo} />}

      <h3 className="mt-6 font-semibold">Zmluva od právnika</h3>
      {requests.length === 0 && <p className="mt-1 text-muted">Zatiaľ ste právnikovi nič neodoslali.</p>}
      <ul className="mt-2 space-y-3">
        {requests.map((r) => (
          <li key={r.id} className="rounded-xl border border-subtle p-3">
            <p><strong>{CONTRACT_KIND_LABEL[r.contract_kind] ?? r.contract_kind}</strong> · <span className={r.status === 'vratene' ? 'font-semibold text-danger' : r.status === 'vypracovane' ? 'font-semibold text-green-700' : ''}>{LEGAL_STATUS_LABEL[r.status]}</span>
              <span className="text-base text-muted"> · {dateTime(r.updated_at)}</span></p>
            {r.instructions && <p className="mt-1 whitespace-pre-wrap text-base text-muted">Pokyny: {r.instructions}</p>}
            {r.lawyer_note && <p className="mt-1 whitespace-pre-wrap rounded-lg bg-info-bg px-3 py-2 text-base">Právnik: {r.lawyer_note}</p>}
            {canEdit && r.status === 'vratene' && (
              <form action={legalStep} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="resubmit" /><input type="hidden" name="back" value={backTo} />
                <div><label htmlFor={`re-${r.id}`} className="mb-1.5 block text-base font-medium">Doplnenie pre právnika (nepovinné)</label><input id={`re-${r.id}`} name="note" maxLength={2000} className={inputStyles} /></div>
                <Button type="submit">Odoslať znova</Button>
              </form>
            )}
            {canEdit && (r.status === 'odoslane' || r.status === 'vratene') && (
              <form action={legalStep} className="mt-2">
                <input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="cancel" /><input type="hidden" name="back" value={backTo} />
                <Button type="submit" variant="secondary" size="sm">Zrušiť žiadosť</Button>
              </form>
            )}
          </li>
        ))}
      </ul>

      {canEdit && (
        <form action={sendToLegal} className="mt-4 grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
          <input type="hidden" name="id" value={mandateId} />
          <div>
            <label htmlFor="legal-kind" className="mb-1.5 block text-base font-medium">Druh zmluvy</label>
            <select id="legal-kind" name="kind" required defaultValue="kupna" className={inputStyles}>
              {(Object.keys(CONTRACT_KIND_LABEL) as ContractKind[]).map((k) => <option key={k} value={k}>{CONTRACT_KIND_LABEL[k]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="legal-instr" className="mb-1.5 block text-base font-medium">Pokyny na vypracovanie (strany, cena, podmienky; bez rodných čísel)</label>
            <textarea id="legal-instr" name="instructions" rows={2} maxLength={2000} className={inputStyles} />
          </div>
          <Button type="submit" disabled={!hasBase}>Odoslať právnikovi</Button>
          {!hasBase && <p className="text-base text-muted sm:col-span-3">Najprv nahrajte aspoň jeden podklad.</p>}
        </form>
      )}
    </section>
  );
}
