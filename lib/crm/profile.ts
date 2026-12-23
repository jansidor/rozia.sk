/** Karta používateľa (osobné a fakturačné údaje, hierarchia). Čistá logika, aby sa dala testovať. */

export interface ProfileInput {
  full_name: string; phone: string; birth: string; billing_name: string; ico: string; dic: string; ic_dph: string;
  address: string; zip: string; city: string; past: number;
}
export interface AdminProfileInput extends ProfileInput { position: string; supervisor: string | null; pct: number | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const clean = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v.trim() : '');
const digits = (v: string) => v.replace(/\s+/g, '');

/** Prečíta a skontroluje osobné a fakturačné údaje. Vráti hodnoty alebo text chyby. */
export function parseProfile(data: FormData): { ok: true; value: ProfileInput } | { ok: false; error: string } {
  const v: ProfileInput = {
    full_name: clean(data.get('full_name')), phone: clean(data.get('phone')), birth: clean(data.get('birth')),
    billing_name: clean(data.get('billing_name')), ico: digits(clean(data.get('ico'))), dic: digits(clean(data.get('dic'))),
    ic_dph: digits(clean(data.get('ic_dph'))).toUpperCase(), address: clean(data.get('address')), zip: clean(data.get('zip')),
    city: clean(data.get('city')), past: 0,
  };
  const pastRaw = clean(data.get('past'));
  if (pastRaw) {
    const n = pastRaw.replace(',', '.');
    if (!/^\d{1,6}(\.[05])?$/.test(n)) return { ok: false, error: 'Počet uzavretých prípadov musí byť číslo, polovičný predaj je 0,5 (napr. 2,5).' };
    v.past = Number(n);
  }
  if (!v.full_name || v.full_name.length > 120) return { ok: false, error: 'Zadajte meno a priezvisko (najviac 120 znakov).' };
  if (v.phone.length > 40) return { ok: false, error: 'Telefónne číslo je príliš dlhé.' };
  if (v.birth && (!DATE.test(v.birth) || Number.isNaN(Date.parse(v.birth)) || v.birth > new Date().toISOString().slice(0, 10))) return { ok: false, error: 'Skontrolujte dátum narodenia.' };
  if (v.ico && !/^\d{6,10}$/.test(v.ico)) return { ok: false, error: 'IČO má mať 6 až 10 číslic.' };
  if (v.dic && !/^\d{8,12}$/.test(v.dic)) return { ok: false, error: 'DIČ má mať 8 až 12 číslic.' };
  if (v.ic_dph && !/^[A-Z]{2}[0-9A-Z]{2,12}$/.test(v.ic_dph)) return { ok: false, error: 'IČ DPH musí začínať kódom krajiny, napr. SK2020123456.' };
  if (v.billing_name.length > 160 || v.address.length > 200 || v.zip.length > 12 || v.city.length > 100) return { ok: false, error: 'Niektorý údaj je príliš dlhý.' };
  return { ok: true, value: v };
}

/** Pozícia, nadriadený a percento (len admin). Percento prijme aj čiarku (60,5), platí 1 až 70 % ako najvyšší podiel makléra v provízii. */
export function parseHierarchy(data: FormData): { ok: true; value: { position: string; supervisor: string | null; pct: number | null } } | { ok: false; error: string } {
  const position = clean(data.get('position'));
  const sup = clean(data.get('supervisor'));
  const pctRaw = clean(data.get('pct')).replace(',', '.');
  if (position.length > 80) return { ok: false, error: 'Pozícia je príliš dlhá (najviac 80 znakov).' };
  if (sup && !UUID.test(sup)) return { ok: false, error: 'Neplatný nadriadený.' };
  let pct: number | null = null;
  if (pctRaw) {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(pctRaw) || Number(pctRaw) > 70 || Number(pctRaw) < 1) return { ok: false, error: 'Percento musí byť od 1 do 70 (najvyšší podiel makléra v provízii).' };
    pct = Number(pctRaw);
  }
  return { ok: true, value: { position, supervisor: sup || null, pct } };
}

/** Nadriadení, ktorých si možno pre používateľa vybrať: nie on sám ani nikto z jeho podriadených (kruh). */
export function supervisorChoices<T extends { id: string }>(all: T[], supervisorOf: Map<string, string | null>, userId: string): T[] {
  const below = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, sup] of supervisorOf) {
      if (sup && (sup === userId || below.has(sup)) && !below.has(id)) { below.add(id); grew = true; }
    }
  }
  return all.filter((s) => s.id !== userId && !below.has(s.id));
}

/** Hĺbka v hierarchii (0 = bez nadriadeného), s poistkou proti kruhu. */
export function hierarchyDepth(id: string, supervisorOf: Map<string, string | null>): number {
  let depth = 0;
  let cur = supervisorOf.get(id) ?? null;
  while (cur && depth < 50) { depth += 1; cur = supervisorOf.get(cur) ?? null; }
  return depth;
}

export const STAFF_PHOTO_BUCKET = 'crm-staff-photos';
export const STAFF_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
