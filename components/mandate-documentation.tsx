import { Button } from '@/components/ui/button';
import { DocDropzone } from '@/components/doc-dropzone';
import { Info } from 'lucide-react';
import { inputStyles } from '@/components/ui/field';
import { dateTime } from '@/components/crm-ui';
import { deleteMandateFile, legalStep, sendToLegal } from '@/app/crm/actions';
import {
  CONTRACT_KIND_LABEL, DOC_BLOCKS, FILE_KIND_LABEL, LEGAL_STATUS_LABEL, LAWYER_KINDS, BROKER_KINDS, MAX_FORM_FILE_BYTES, blockOfKind, formatSize, isOpenRequest,
  type ContractKind, type DocBlock, type FileKind, type LegalStatus,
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
      <div className="sm:col-span-2"><Button type="submit" variant="secondary">Nahrať dokument</Button></div>
    </form>
  );
}

/** Tabuľka súborov jedného bloku: Typ, Názov dokumentu, Veľkosť, Nahraté, Akcie (ako v pôvodnom CRM). */
function BlockTable({ files, names, me, backTo, canDelete }: { files: FileRow[]; names: Map<string, string>; me: string; backTo: string; canDelete: (f: FileRow) => boolean }) {
  const th = 'px-3 py-2 text-left text-base font-medium uppercase tracking-normal text-muted';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] border-collapse">
        <thead className="border-y border-subtle"><tr>
          <th scope="col" className={th}>Typ</th><th scope="col" className={th}>Názov dokumentu</th><th scope="col" className={th}>Veľkosť</th>
          <th scope="col" className={th}>Nahraté</th><th scope="col" className={th}>Akcie</th>
        </tr></thead>
        <tbody>
          {files.length === 0 && <tr><td colSpan={5} className="border-b border-subtle px-3 py-4 text-center text-muted">Nie sú k dispozícii žiadne dáta.</td></tr>}
          {files.map((f) => (
            <tr key={f.id} className="border-b border-subtle align-top">
              <td className="px-3 py-3">{FILE_KIND_LABEL[f.kind] ?? f.kind}</td>
              <td className="px-3 py-3 break-words">
                <a href={`/crm/dokumentacia/${f.id}/`} className="font-medium text-green-700 underline hover:text-green-950">{f.original_name}</a>
                {f.note && <span className="block text-base text-muted">{f.note}</span>}
              </td>
              <td className="px-3 py-3 whitespace-nowrap">{formatSize(f.size_bytes)}</td>
              <td className="px-3 py-3">{dateTime(f.created_at)}
                <span className="block text-base text-muted">{f.uploaded_by === me ? 'vy' : names.get(f.uploaded_by) ?? (f.kind === 'navrh_zmluvy' ? 'právnik' : 'iný používateľ')}</span></td>
              <td className="px-3 py-3">
                <div className="flex flex-wrap gap-2">
                  <a href={`/crm/dokumentacia/${f.id}/`} className="font-medium text-green-700 underline hover:text-green-950">Stiahnuť</a>
                  {canDelete(f) && (
                    <form action={deleteMandateFile}>
                      <input type="hidden" name="id" value={f.id} /><input type="hidden" name="back" value={backTo} />
                      <Button type="submit" variant="secondary" size="sm">Zmazať</Button>
                    </form>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BlockCard({ block, children, side }: { block: DocBlock; children: React.ReactNode; side: React.ReactNode }) {
  return (
    <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card sm:p-5" aria-labelledby={`blok-${block.id}`}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0">
          <h2 id={`blok-${block.id}`} className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {block.title}
            {block.info && (
              <details className="group relative inline-block font-normal">
                <summary className="flex cursor-pointer list-none items-center rounded-full text-info focus-visible:outline focus-visible:outline-2" aria-label={`Čo patrí do bloku ${block.title}`}>
                  <Info aria-hidden className="size-6" />
                </summary>
                <p className="mt-2 max-w-md rounded-xl bg-info-bg px-3 py-2 text-base">{block.info}</p>
              </details>
            )}
          </h2>
          <div className="mt-3">{children}</div>
        </div>
        <div>{side}</div>
      </div>
    </section>
  );
}

/**
 * Záložka Dokumentácia v detaile náboru: štyri bloky ako v pôvodnom CRM (podklady k právnej požiadavke, vypracovaná právna požiadavka,
 * podklady k uplatneniu obchodu, podklady k vyplateniu odmeny). Každý druh súboru patrí do jedného bloku, takže už nahrané súbory ostali
 * a len sa zaradili. Pri vypracovanej požiadavke je vpravo stav žiadosti právnikovi, v ostatných plocha na nahratie súboru (do 20 MB).
 */
export function MandateDocumentation({ mandateId, files, requests, names, me, canEdit }: {
  mandateId: string; files: FileRow[]; requests: RequestRow[]; names: Map<string, string>; me: string; canEdit: boolean;
}) {
  const backTo = `/crm/nabory/${mandateId}/?zalozka=dokumentacia`;
  const open = requests.filter((r) => isOpenRequest(r.status));
  const taken = open.some((r) => r.status === 'prevzate');
  const hasBase = files.some((f) => blockOfKind(f.kind) === 'pravna_poziadavka');
  return (
    <div id="dokumentacia" className="scroll-mt-20">
      {DOC_BLOCKS.map((block) => {
        const rows = files.filter((f) => blockOfKind(f.kind) === block.id);
        const table = (
          <BlockTable files={rows} names={names} me={me} backTo={backTo}
            canDelete={(f) => canEdit && f.kind !== 'navrh_zmluvy' && !taken && f.uploaded_by === me} />
        );
        if (block.upload) {
          return (
            <BlockCard key={block.id} block={block} side={
              <DocDropzone id={block.id} mandateId={mandateId} backTo={backTo} kinds={block.kinds} defaultKind={block.defaultKind}
                withLv={block.id === 'pravna_poziadavka'} disabledReason={canEdit ? undefined : 'Nahrávať sa dá len pri aktívnom náboru.'} />
            }>{table}</BlockCard>
          );
        }
        return (
          <BlockCard key={block.id} block={block} side={<LegalRequests mandateId={mandateId} requests={requests} backTo={backTo} canEdit={canEdit} hasBase={hasBase} />}>
            {table}
          </BlockCard>
        );
      })}
    </div>
  );
}

/** Pravá strana bloku „Vypracovaná právna požiadavka“: žiadosti o zmluvu a odoslanie právnikovi. */
function LegalRequests({ mandateId, requests, backTo, canEdit, hasBase }: { mandateId: string; requests: RequestRow[]; backTo: string; canEdit: boolean; hasBase: boolean }) {
  return (
    <div className="space-y-3 rounded-2xl border border-subtle p-4">
      <h3 className="font-semibold">Zmluva od právnika</h3>
      {requests.length === 0 && <p className="text-muted">Zatiaľ ste právnikovi nič neodoslali.</p>}
      <ul className="space-y-3">
        {requests.map((r) => (
          <li key={r.id} className="rounded-xl border border-subtle p-3">
            <p><strong>{CONTRACT_KIND_LABEL[r.contract_kind] ?? r.contract_kind}</strong> · <span className={r.status === 'vratene' ? 'font-semibold text-danger' : r.status === 'vypracovane' ? 'font-semibold text-green-700' : ''}>{LEGAL_STATUS_LABEL[r.status]}</span>
              <span className="text-base text-muted"> · {dateTime(r.updated_at)}</span></p>
            {r.instructions && <p className="mt-1 whitespace-pre-wrap text-base text-muted">Pokyny: {r.instructions}</p>}
            {r.lawyer_note && <p className="mt-1 whitespace-pre-wrap rounded-lg bg-info-bg px-3 py-2 text-base">Právnik: {r.lawyer_note}</p>}
            {canEdit && r.status === 'vratene' && (
              <form action={legalStep} className="mt-3 grid gap-3">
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
        <form action={sendToLegal} className="grid gap-3">
          <input type="hidden" name="id" value={mandateId} />
          <div>
            <label htmlFor="legal-kind" className="mb-1.5 block text-base font-medium">Druh zmluvy</label>
            <select id="legal-kind" name="kind" required defaultValue="kupna" className={inputStyles}>
              {(Object.keys(CONTRACT_KIND_LABEL) as ContractKind[]).map((k) => <option key={k} value={k}>{CONTRACT_KIND_LABEL[k]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="legal-instr" className="mb-1.5 block text-base font-medium">Pokyny na vypracovanie (strany, cena, podmienky; bez rodných čísel)</label>
            <textarea id="legal-instr" name="instructions" rows={3} maxLength={2000} className={inputStyles} />
          </div>
          <Button type="submit" disabled={!hasBase}>Odoslať právnikovi</Button>
          {!hasBase && <p className="text-base text-muted">Najprv nahrajte aspoň jeden podklad k právnej požiadavke.</p>}
        </form>
      )}
    </div>
  );
}
