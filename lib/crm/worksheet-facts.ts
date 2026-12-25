import type { requireStaff } from '@/lib/crm/session';

type Supa = Awaited<ReturnType<typeof requireStaff>>['supa'];

/** Údaje z pracovného listu náboru, ktoré sa dopĺňajú do zmlúv (nie sú na LV). */
export interface WorksheetFacts {
  street: string | null; number: string | null; rooms: string | null; floor: string | null; area: number | null;
  /** Mesto / mestská časť, parcela, LV, katastrálne územie a výmera pozemku (pracovný list pozemku a domu). */
  city: string | null; parcel: string | null; lvNo: string | null; cadastral: string | null; plotArea: number | null;
  /** Čo má byt navyše (balkón, loggia, terasa, pivnica, komora) s výmerou, ak ju list uvádza; napr. „balkón (5 m²), pivnica (4 m²)“. */
  extras: string | null;
}

const clean = (v: unknown, max = 80): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  return s || null;
};

/** Z JSON-u pracovných listov vyberie prvú neprázdnu hodnotu (ulica, číslo, izby, poschodie). */
export function worksheetFacts(rows: { data?: unknown }[]): WorksheetFacts {
  const pick = (k: string, max?: number) => {
    for (const r of rows) {
      const d = r.data;
      if (d && typeof d === 'object') { const v = clean((d as Record<string, unknown>)[k], max); if (v) return v; }
    }
    return null;
  };
  const digits = (v: string | null) => (v && /^\d{1,3}$/.test(v) ? v : null);
  const areaRaw = pick('plocha', 12)?.replace(/\s/g, '').replace(',', '.');
  const areaNum = areaRaw && /^\d{1,5}(\.\d{1,2})?$/.test(areaRaw) ? Number(areaRaw) : null;
  const numOf = (v: string | null) => { const x = v?.replace(/\s/g, '').replace(',', '.'); return x && /^\d{1,8}(\.\d{1,2})?$/.test(x) && Number(x) > 0 ? Number(x) : null; };
  const extraParts: string[] = [];
  const EXT: [string, string][] = [['loggia', 'loggia'], ['balkon', 'balkón'], ['terasa', 'terasa'], ['pivnica', 'pivnica']];
  for (const [k, label] of EXT) {
    for (const r of rows) {
      const d = r.data;
      if (!d || typeof d !== 'object') continue;
      const raw = (d as Record<string, unknown>)[`exterier__${k}`];
      if (raw === undefined || raw === null || raw === '') continue;
      const n = numOf(clean(raw, 14));
      if (n == null && String(raw).trim() === '') continue;
      extraParts.push(n != null ? `${label} (${String(n).replace('.', ',')} m²)` : label);
      break;
    }
  }
  // Rodinný dom: garáž a súčasti domu (bazén, krb, sauna, studňa, klimatizácia, pivnica) z pracovného listu.
  const garaz = pick('garaz', 40);
  if (garaz && !/nenach/i.test(garaz)) extraParts.push(`garáž (${garaz})`);
  const HOUSE_PARTS = ['bazén', 'krb', 'sauna', 'pivnica', 'klimatizácia', 'studňa'];
  for (const r of rows) {
    const v = r.data && typeof r.data === 'object' ? (r.data as Record<string, unknown>).sucast : null;
    if (Array.isArray(v)) for (const x of v) if (typeof x === 'string' && HOUSE_PARTS.includes(x) && !extraParts.some((e) => e.startsWith(x))) extraParts.push(x);
  }
  const komora = rows.some((r) => { const v = r.data && typeof r.data === 'object' ? (r.data as Record<string, unknown>).sucast : null; return Array.isArray(v) && v.includes('komora'); });
  if (komora) extraParts.push('komora');
  return {
    extras: extraParts.length ? extraParts.join(', ') : null,
    street: pick('ulica'), number: pick('cislo', 20), rooms: digits(pick('izby', 5)), floor: digits(pick('poschodie', 5)), area: areaNum && areaNum > 0 ? areaNum : null,
    city: pick('mesto'), parcel: pick('parcela', 60), lvNo: pick('lv', 40), cadastral: pick('kat_uzemie'), plotArea: numOf(pick('plocha_pozemku', 14) ?? pick('vymera', 14)),
  };
}

export async function loadWorksheetFacts(supa: Supa, mandateId: string): Promise<WorksheetFacts> {
  const { data } = await supa.from('mandate_worksheets').select('data').eq('mandate_id', mandateId);
  return worksheetFacts((data ?? []) as { data?: unknown }[]);
}
