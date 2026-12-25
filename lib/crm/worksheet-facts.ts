import type { requireStaff } from '@/lib/crm/session';

type Supa = Awaited<ReturnType<typeof requireStaff>>['supa'];

/** Údaje z pracovného listu náboru, ktoré sa dopĺňajú do zmlúv (nie sú na LV). */
export interface WorksheetFacts {
  street: string | null; number: string | null; rooms: string | null; floor: string | null; area: number | null;
  /** Mesto / mestská časť, parcela, LV, katastrálne územie a výmera pozemku (pracovný list pozemku a domu). */
  city: string | null; parcel: string | null; lvNo: string | null; cadastral: string | null; plotArea: number | null;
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
  return {
    street: pick('ulica'), number: pick('cislo', 20), rooms: digits(pick('izby', 5)), floor: digits(pick('poschodie', 5)), area: areaNum && areaNum > 0 ? areaNum : null,
    city: pick('mesto'), parcel: pick('parcela', 60), lvNo: pick('lv', 40), cadastral: pick('kat_uzemie'), plotArea: numOf(pick('plocha_pozemku', 14) ?? pick('vymera', 14)),
  };
}

export async function loadWorksheetFacts(supa: Supa, mandateId: string): Promise<WorksheetFacts> {
  const { data } = await supa.from('mandate_worksheets').select('data').eq('mandate_id', mandateId);
  return worksheetFacts((data ?? []) as { data?: unknown }[]);
}
