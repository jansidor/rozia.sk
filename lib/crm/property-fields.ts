/**
 * Popis nehnuteľnosti do zmlúv a dokumentov (čl. I zmluvy o sprostredkovaní, rezervácia, kúpna a nájomná zmluva, plnomocenstvá, ÚPI):
 * pole za poľom, každé s pôvodom (LV, pracovný list, karta náboru), upraviteľné vo formulári a doplniteľné z diktovania.
 * Čistý modul (bez siete a databázy). Formulár sa na konci premení na „efektívny LV“, ktorý čítajú všetky generátory, takže
 * žiadny generátor nemusí poznať pole po poli. Nič z toho sa neukladá, LV v databáze ostáva nezmenený.
 *
 * Zásady: nič si nedomýšľame (obec z pracovného listu sa ponúkne len ako návrh, ak LV obec nemá), čo sa nehodí
 * (mestská časť mimo Bratislavy a Košíc, nevyužitá druhá parcela), z dokumentu odíde aj s okolitým textom, čo chýba, ostane bodkované.
 */
import { lvNoFor, type StoredLv } from './lv';
import { hasCityDistricts, titleCase } from './sk-locative';

export type PropKind = 'byt' | 'dom' | 'pozemok' | 'stavba';
export const isPropKind = (v: unknown): v is PropKind => v === 'byt' || v === 'dom' || v === 'pozemok' || v === 'stavba';

/** Čo vieme z pracovného listu (worksheet-facts.ts). */
export interface PropWs {
  street?: string | null; number?: string | null; city?: string | null; parcel?: string | null; lvNo?: string | null; cadastral?: string | null;
  floor?: string | null; area?: number | null; plotArea?: number | null; rooms?: string | null;
}
export interface PropMandate { lvNo: string | null; parcelNo: string | null; areaM2: number | null }

export interface PropField {
  key: string; label: string; kind: 'text'; group: string; voice: true; hint?: string; placeholder?: string;
}
const GROUP = 'Nehnuteľnosť (opis v zmluve)';
const f = (key: string, label: string, o: Partial<PropField> = {}): PropField => ({ key, label, kind: 'text', group: GROUP, voice: true, ...o });

const COMMON: PropField[] = [
  f('p_lv', 'Číslo LV'),
  f('p_district', 'Okres'),
  f('p_municipality', 'Obec / mesto'),
  f('p_cadastral', 'Katastrálne územie'),
  f('p_city_part', 'Mestská časť', { hint: 'Len Bratislava a Košice. Inde sa veta o mestskej časti z dokumentu vynechá.' }),
];
const STREET: PropField[] = [f('p_street', 'Ulica'), f('p_number', 'Číslo domu (orientačné / súpisné podľa adresy)')];
const OWNER: PropField[] = [
  f('p_owner_count', 'Počet vlastníkov', { hint: 'Pri jedinom vlastníkovi 1; pri viacerých je potrebný aj podiel.' }),
  f('p_owner_share', 'Podiel predávajúceho (napr. 1/1 alebo 1/2)'),
];
const parcelSlot = (i: number, withKind: boolean): PropField[] => [
  f(i === 1 ? 'p_parcel' : `p_parcel${i}`, i === 1 ? 'Parcelné číslo' : `Parcela ${i}: číslo`),
  f(i === 1 ? 'p_area' : `p_area${i}`, i === 1 ? 'Výmera parcely (m²)' : `Parcela ${i}: výmera (m²)`),
  ...(withKind ? [f(i === 1 ? 'p_kind' : `p_kind${i}`, i === 1 ? 'Druh pozemku' : `Parcela ${i}: druh pozemku`)] : []),
];

/** Polia popisu nehnuteľnosti podľa druhu. Bez druhu (alebo pri inom druhu) sa nezobrazujú žiadne. */
export function propertyDefs(kind: string | null | undefined): PropField[] {
  switch (kind) {
    case 'byt': return [
      f('p_unit', 'Číslo bytu'), f('p_entrance', 'Vchod'), f('p_supisne', 'Súpisné číslo bytového domu'), ...STREET,
      f('p_parcel', 'Parcela pod bytovým domom'), f('p_share', 'Spoluvlastnícky podiel na spoločných častiach (napr. 5512/100000)'), ...COMMON,
    ];
    case 'dom': case 'stavba': return [
      f('p_supisne', 'Súpisné číslo stavby'), ...STREET, f('p_parcel', 'Parcela pod stavbou'), f('p_area', 'Výmera parcely pod stavbou (m²)'),
      ...[2, 3].flatMap((i) => parcelSlot(i, false)), ...OWNER, ...COMMON,
    ];
    case 'pozemok': return [...[1, 2, 3, 4].flatMap((i) => parcelSlot(i, true)), ...STREET, ...OWNER, ...COMMON];
    default: return [];
  }
}
/** Všetky možné kľúče (na čítanie odoslaného formulára, kde druh nehnuteľnosti ešte nepoznáme). */
export const ALL_PROPERTY_DEFS: PropField[] = [...new Map([...propertyDefs('byt'), ...propertyDefs('dom'), ...propertyDefs('pozemok')].map((d) => [d.key, d])).values()];

const fmt = (n: number | null | undefined): string | null => (n == null || !Number.isFinite(n) ? null : String(Math.round(n * 100) / 100).replace('.', ','));
const parseNum = (v: string | undefined): number | null => {
  const x = Number((v ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.'));
  return Number.isFinite(x) && x > 0 && x < 1e9 ? x : null;
};
const norm = (s: string | null | undefined) => (s ?? '').replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase();
const sameStr = (a: string | null | undefined, b: string | null | undefined) => norm(a) === norm(b);

export type PropSource = 'lv' | 'pracovny-list' | 'nabor';
export interface PropCand { value: string; source: PropSource }

/** Kandidáti na hodnoty polí popisu nehnuteľnosti z LV, pracovného listu a karty náboru. */
export function propertyCands(kind: string | null | undefined, lv: StoredLv | null, ws: PropWs | null | undefined, mandate: PropMandate | null | undefined): Record<string, PropCand[]> {
  const out: Record<string, PropCand[]> = {};
  const put = (k: string, v: string | null | undefined, s: PropSource) => {
    const x = (v ?? '').trim();
    if (!x) return;
    const list = (out[k] ??= []);
    if (!list.some((c) => sameStr(c.value, x))) list.push({ value: x, source: s });
  };
  put('p_lv', lvNoFor(lv, kind), 'lv'); put('p_lv', mandate?.lvNo, 'nabor'); put('p_lv', ws?.lvNo, 'pracovny-list');
  put('p_district', lv?.district, 'lv');
  put('p_municipality', lv?.municipality ? titleCase(lv.municipality) : null, 'lv');
  if (!lv?.municipality) put('p_municipality', ws?.city, 'pracovny-list');
  put('p_cadastral', lv?.cadastralArea, 'lv'); if (!lv?.cadastralArea) put('p_cadastral', ws?.cadastral, 'pracovny-list');
  put('p_street', ws?.street, 'pracovny-list'); put('p_number', ws?.number, 'pracovny-list');
  if (kind && kind !== 'byt') { put('p_owner_count', lv?.ownerCount != null ? String(lv.ownerCount) : null, 'lv'); put('p_owner_share', lv?.ownerShare, 'lv'); }
  const bld = lv?.buildings[0];
  if (kind === 'byt') {
    const u = lv?.units[0];
    put('p_unit', u?.number, 'lv'); put('p_entrance', u?.entrance, 'lv'); put('p_share', u?.commonShare, 'lv');
    put('p_supisne', bld?.supisne, 'lv');
    put('p_parcel', bld?.parcel, 'lv'); put('p_parcel', mandate?.parcelNo, 'nabor'); put('p_parcel', ws?.parcel, 'pracovny-list');
  } else if (kind === 'dom' || kind === 'stavba') {
    put('p_supisne', bld?.supisne, 'lv');
    const under = bld?.parcel ?? null;
    put('p_parcel', under, 'lv'); put('p_parcel', mandate?.parcelNo, 'nabor'); put('p_parcel', ws?.parcel, 'pracovny-list');
    put('p_area', fmt((lv?.parcels ?? []).find((p) => p.number === under)?.areaM2), 'lv');
    const others = (lv?.parcels ?? []).filter((p) => p.number !== under);
    [others[0], others[1]].forEach((p, i) => { put(`p_parcel${i + 2}`, p?.number, 'lv'); put(`p_area${i + 2}`, fmt(p?.areaM2), 'lv'); });
  } else if (kind === 'pozemok') {
    const ps = lv?.parcels ?? [];
    for (let i = 0; i < 4; i++) {
      const sfx = i === 0 ? '' : String(i + 1);
      put(`p_parcel${sfx}`, ps[i]?.number, 'lv'); put(`p_area${sfx}`, fmt(ps[i]?.areaM2), 'lv'); put(`p_kind${sfx}`, ps[i]?.kind ? ps[i]!.kind.toLowerCase() : null, 'lv');
    }
    if (!ps.length) {
      put('p_parcel', mandate?.parcelNo, 'nabor'); put('p_parcel', ws?.parcel, 'pracovny-list');
      put('p_area', fmt(mandate?.areaM2), 'nabor'); put('p_area', fmt(ws?.plotArea), 'pracovny-list');
    }
  }
  return out;
}

export interface PropApplied { lv: StoredLv | null; ws: PropWs | null; mandate: PropMandate; cityPart: string | null; touched: boolean }

/**
 * Hodnoty z formulára (len tie, čo sa líšia od toho, čo Rozia sama vie) → efektívny LV, pracovný list a karta náboru pre generátory.
 * Nezmenené polia nechajú pôvodné údaje (napr. dom na dvoch LV ostane s oboma číslami). Prázdna parcela vo formulári sa z opisu vynechá.
 */
export function applyProperty(kind: string | null | undefined, base: { lv: StoredLv | null; ws: PropWs | null; mandate: PropMandate }, P: Record<string, string | undefined>): PropApplied {
  const cands = propertyCands(kind, base.lv, base.ws, base.mandate);
  const dflt = (k: string) => cands[k]?.[0]?.value ?? null;
  const val = (k: string) => (P[k] ?? '').trim();
  /** Pole sa použije, ak ho maklér vyplnil inak než Rozia vie. */
  const changed = (k: string) => { const v = val(k); return !!v && !sameStr(v, dflt(k)); };

  let touched = false;
  const L: StoredLv = base.lv ? structuredClone(base.lv) : { lvNo: null, district: null, municipality: null, cadastralArea: null, parcels: [], buildings: [], units: [] };
  const mandate = { ...base.mandate };
  const ws: PropWs | null = base.ws ? { ...base.ws } : null;
  const touch = () => { touched = true; };

  if (changed('p_lv')) { L.lvNo = val('p_lv'); L.landLvNo = null; L.buildingLvNo = null; touch(); }
  if (changed('p_owner_count')) { const n = parseInt(val('p_owner_count'), 10); if (n > 0) { L.ownerCount = n; touch(); } }
  if (changed('p_owner_share')) { L.ownerShare = val('p_owner_share'); touch(); }
  if (changed('p_district')) { L.district = val('p_district'); touch(); }
  if (changed('p_municipality')) { L.municipality = val('p_municipality'); touch(); }
  if (changed('p_cadastral')) { L.cadastralArea = val('p_cadastral'); touch(); }
  let w = ws;
  if (changed('p_street') || changed('p_number')) {
    w = ws ?? {};
    if (changed('p_street')) w.street = val('p_street');
    if (changed('p_number')) w.number = val('p_number');
    touch();
  }
  return finish(kind, L, mandate, w, P, base, touched, changed, val);
}

function finish(
  kind: string | null | undefined, L: StoredLv, mandate: PropMandate, ws: PropWs | null, P: Record<string, string | undefined>,
  base: { lv: StoredLv | null; ws: PropWs | null; mandate: PropMandate }, touched: boolean, changed: (k: string) => boolean, val: (k: string) => string,
): PropApplied {
  const parcelOf = (n: string, area: number | null, k = ''): StoredLv['parcels'][number] => {
    const old = L.parcels.find((p) => sameStr(p.number, n));
    return { register: old?.register ?? 'C', number: n, areaM2: area ?? (old && area == null ? old.areaM2 : null), kind: k || old?.kind || '' };
  };
  if (kind === 'byt') {
    const anyUnit = changed('p_unit') || changed('p_entrance') || changed('p_share');
    if (anyUnit) {
      const u = L.units[0] ?? { entrance: null, floor: null, number: '', commonShare: null };
      if (changed('p_unit')) u.number = val('p_unit');
      if (changed('p_entrance')) u.entrance = val('p_entrance');
      if (changed('p_share')) u.commonShare = val('p_share');
      L.units[0] = u; touched = true;
    }
    if (changed('p_supisne') || changed('p_parcel')) {
      const b = L.buildings[0] ?? { supisne: '', parcel: '', description: '' };
      if (changed('p_supisne')) b.supisne = val('p_supisne');
      if (changed('p_parcel')) { b.parcel = val('p_parcel'); if (!L.parcels.some((p) => sameStr(p.number, b.parcel))) L.parcels.push(parcelOf(b.parcel, null)); }
      L.buildings[0] = b; touched = true;
    }
  } else if (kind === 'dom' || kind === 'stavba') {
    const b0 = L.buildings[0];
    const under = changed('p_parcel') ? val('p_parcel') : (b0?.parcel ?? (val('p_parcel') || null));
    if (changed('p_supisne') || changed('p_parcel')) {
      const b = b0 ?? { supisne: '', parcel: '', description: '' };
      if (changed('p_supisne')) b.supisne = val('p_supisne');
      if (changed('p_parcel')) b.parcel = val('p_parcel');
      L.buildings[0] = b; touched = true;
    }
    const slotChanged = [2, 3].some((i) => changed(`p_parcel${i}`) || changed(`p_area${i}`) || (!val(`p_parcel${i}`) && !!base.lv?.parcels.filter((p) => p.number !== (base.lv?.buildings[0]?.parcel ?? null))[i - 2]));
    if (slotChanged || changed('p_parcel') || changed('p_area')) {
      const underArea = changed('p_area') ? parseNum(val('p_area')) : (L.parcels.find((p) => p.number === under)?.areaM2 ?? null);
      const keepUnder = under ? [parcelOf(under, underArea, L.parcels.find((p) => p.number === under)?.kind || 'Zastavané plochy a nádvoria')] : [];
      const slots = [2, 3].flatMap((i) => { const n = val(`p_parcel${i}`); return n ? [parcelOf(n, parseNum(val(`p_area${i}`)))] : []; });
      const lvOthers = L.parcels.filter((p) => p.number !== (base.lv?.buildings[0]?.parcel ?? under)).slice(2);
      L.parcels = [...keepUnder, ...slots, ...lvOthers]; touched = true;
    }
  } else if (kind === 'pozemok') {
    const slotKey = (i: number, k: string) => (i === 1 ? k : `${k}${i}`);
    const any = [1, 2, 3, 4].some((i) => changed(slotKey(i, 'p_parcel')) || changed(slotKey(i, 'p_area')) || changed(slotKey(i, 'p_kind')) || (!val(slotKey(i, 'p_parcel')) && !!base.lv?.parcels[i - 1]));
    if (any) {
      const slots = [1, 2, 3, 4].flatMap((i) => {
        const n = val(slotKey(i, 'p_parcel'));
        return n ? [parcelOf(n, parseNum(val(slotKey(i, 'p_area'))), val(slotKey(i, 'p_kind')))] : [];
      });
      L.parcels = [...slots, ...(base.lv?.parcels ?? []).slice(4)]; touched = true;
    }
  }
  const hasData = !!(base.lv || touched);
  return { lv: hasData ? L : null, ws, mandate, cityPart: val('p_city_part') || null, touched };
}

/** Mestskú časť má zmysel pýtať len pri Bratislave a Košiciach. */
export const wantsCityPart = (municipality: string | null | undefined) => hasCityDistricts(municipality);
