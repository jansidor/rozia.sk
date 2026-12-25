import { NextResponse } from 'next/server';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { generate } from '@/lib/crm/doc-route';
import { generateContract } from '@/lib/crm/contract-route';
import { isDocKey, readFormFields, storableFields } from '@/lib/crm/doc-fields';
import { requireStaff } from '@/lib/crm/session';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Vytvorenie kúpnej/nájomnej zmluvy a ďalších dokumentov z jedného formulára (hodnoty so zdrojmi, ktoré maklér skontroloval).
 * Len POST: hodnoty (aj rodné čísla, ktoré sa len vložia do Wordu) nesmú ísť v adrese ani do logov. Z formulára sa ukladajú len nesenzitívne údaje (pozri remember).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const back = (msg: string) => NextResponse.redirect(new URL(`/crm/nabory/${UUID.test(id) ? id : ''}${UUID.test(id) ? '/zmluvy/' : ''}?chyba=${encodeURIComponent(msg)}`, request.url), 303);
  if (!isSameOrigin(request) || !UUID.test(id)) return back('Neplatná požiadavka.');
  const form = await request.formData().catch(() => null);
  if (!form) return back('Formulár sa nepodarilo prečítať.');
  const doc = String(form.get('doc') ?? '');
  if (!isDocKey(doc)) return back('Neznámy dokument.');
  const sellerCount = Math.min(6, Math.max(1, Number(form.get('sellers')) || 1));
  const fields = readFormFields(doc, (n) => { const v = form.get(n); return typeof v === 'string' ? v : null; }, { sellerCount });
  // Dátum do Kalendára (ISO) zo surových polí; do Wordu idú dátumy už ako „d. m. rrrr“.
  const iso = (n: string) => { const v = String(form.get(`f_${n}`) ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };
  // Po úspešnom vytvorení sa nesenzitívne údaje uložia k náboru (migrácia 0084), aby sa ponúkli v ďalších dokumentoch aj o týždne.
  // Rodné čísla, doklady a IBAN sa neukladajú. Zlyhanie uloženia nikdy nezablokuje stiahnutie Wordu.
  const remember = async (res: Response): Promise<Response> => {
    if (res.status !== 200) return res;
    try {
      const { supa } = await requireStaff('broker', 'admin');
      const data = storableFields(doc, (n) => { const v = form.get(n); return typeof v === 'string' ? v : null; }, { sellerCount });
      if (Object.keys(data).length) {
        const { error } = await supa.rpc('save_mandate_doc_data', { p_mandate: id, p_data: data });
        if (error) console.error('doc data save failed:', error.message);
      }
    } catch (e) { console.error('doc data save failed:', e instanceof Error ? e.message : 'unknown'); }
    return res;
  };
  if (doc === 'zmluva') {
    const vu = iso('valid_until');
    return remember(await generateContract(request, id, { ...fields, ...(vu ? { valid_until_iso: vu } : {}) }));
  }
  if (doc === 'rezervacia') { const dl = iso('deadline'); if (dl) fields.deadline_iso = dl; }
  const mode = doc === 'kupna' ? 'kupna' : doc === 'najom' ? 'najom' : doc === 'rezervacia' ? 'rezervacia' : doc === 'protokol' ? 'protokol' : 'extra';
  return remember(await generate(request, id, mode, { fields, dok: mode === 'extra' ? doc : undefined }));
}
