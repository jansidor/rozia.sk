/**
 * Pracovné listy k nehnuteľnosti (interaktívna verzia šablón NajBývania: byt, rodinný dom / vila / chata, komerčný priestor, stavba).
 * Pozemok zatiaľ nemá šablónu, jeho list je NÁVRH (provisional), kým nepríde pôvodný dokument.
 * Hodnoty sa ukladajú ako jeden JSON objekt k náboru (tabuľka mandate_worksheets, migrácia 0013). Kľúče sú stabilné, popisy sa môžu meniť.
 */

export type WorksheetKind = 'byty' | 'domy' | 'pozemky' | 'komercnepriestory' | 'stavby';

type Base = { k: string; label: string; wide?: boolean; short?: boolean };
export type Field =
  | (Base & { type: 'text' | 'textarea'; placeholder?: string })
  | (Base & { type: 'number'; unit?: string; integer?: boolean })
  | (Base & { type: 'one' | 'many'; options: readonly string[]; other?: boolean })
  | (Base & { type: 'areas'; items: readonly { k: string; label: string }[] });

export interface Section { title: string; fields: Field[] }
export interface Worksheet { kind: WorksheetKind; title: string; provisional?: boolean; sections: Section[] }

export type WorksheetData = Record<string, string | string[]>;

const PARKOVANIE = ['garáž', 'garážové státie', 'parkovisko'] as const;
const STAV = ['pôvodný', 'čiastočne zrekonštruovaný', 'kompletne zrekonštruovaný', 'novostavba (max. 5 rokov)'] as const;
const VLASTNICTVO = ['výlučné', 'podielové spoluvlastníctvo', 'BSM', '„družstevné“'] as const;
const DVERE = ['pôvodné', 'bezpečnostné'] as const;

const end = (podmienka: string): Section => ({
  title: 'Popis a podmienky',
  fields: [
    { k: 'popis', label: 'Ďalší popis nehnuteľnosti (zariadenie a pod.)', type: 'textarea', wide: true },
    { k: 'prevod_podmieneny', label: 'Prevod je podmienený', type: 'textarea', wide: true, placeholder: `napr. ${podmienka}` },
    { k: 'prenajom_podmieneny', label: 'Prenájom je podmienený', type: 'textarea', wide: true, placeholder: 'napr. nasťahovanie/vysťahovanie, kaucia' },
  ],
});
const signature: Section = {
  title: 'Záznam',
  fields: [
    { k: 'datum', label: 'Dátum', type: 'text' },
    { k: 'makler', label: 'Meno zodpovedného makléra', type: 'text' },
  ],
};
const DLH = 'úhrada dlhu zabezpečeného záložným právom, nasťahovanie/vysťahovanie, predaj podmienený kúpou inej nehnuteľnosti';

export const WORKSHEETS: Record<WorksheetKind, Worksheet> = {
  byty: {
    kind: 'byty',
    title: 'Pracovný list – byt',
    sections: [
      { title: 'Adresa a dispozícia', fields: [
        { k: 'mesto', label: 'Mesto / mestská časť (štvrť)', type: 'text', wide: true },
        { k: 'ulica', label: 'Adresa (ulica)', type: 'text' },
        { k: 'cislo', label: 'Číslo', type: 'text', short: true },
        { k: 'izby', label: 'Počet obytných izieb', type: 'number', integer: true },
        { k: 'poschodie', label: 'Poschodie', type: 'number', integer: true },
        { k: 'poschodi', label: 'Z poschodí', type: 'number', integer: true },
        { k: 'vytah', label: 'Výťah', type: 'one', options: ['áno', 'nie'] },
      ] },
      { title: 'Základné údaje', fields: [
        { k: 'vek', label: 'Vek (rok kolaudácie)', type: 'number', integer: true },
        { k: 'plocha', label: 'Obytná plocha', type: 'number', unit: 'm²' },
        { k: 'orientacia', label: 'Orientácia bytu (svetové strany)', type: 'text' },
        { k: 'material', label: 'Materiál', type: 'one', options: ['panel', 'tehla', 'železobetón'], other: true },
        { k: 'stav', label: 'Byt je', type: 'one', options: STAV },
        { k: 'exterier', label: 'Exteriér', type: 'areas', items: [{ k: 'balkon', label: 'Balkón' }, { k: 'terasa', label: 'Terasa' }, { k: 'pivnica', label: 'Pivnica' }] },
      ] },
      { title: 'Vybavenie', fields: [
        { k: 'vstup', label: 'Vstup do domu', type: 'many', options: ['voľný', 'zámok', 'el. vrátnik', 'vrátnik'] },
        { k: 'parkovanie', label: 'Parkovanie', type: 'many', options: PARKOVANIE, other: true },
        { k: 'kurenie', label: 'Kúrenie', type: 'many', options: ['ústredné', 'lokálne', 'el. energia', 'tuhé palivá', 'plyn'] },
        { k: 'okna', label: 'Okná', type: 'text', placeholder: 'napr. plastové, pôvodné drevené' },
        { k: 'dvere', label: 'Vchodové dvere', type: 'one', options: DVERE },
        { k: 'sucast', label: 'Súčasťou je', type: 'many', options: ['káblová televízia', 'pevná tel. linka', 'internet', 'komora'], other: true },
      ] },
      { title: 'Vlastníctvo a financovanie', fields: [
        { k: 'vlastnictvo', label: 'Vlastníctvo', type: 'one', options: VLASTNICTVO },
        { k: 'financovanie', label: 'Financovanie', type: 'many', options: ['hotovosť', 'aj HÚ', 'STSP'] },
      ] },
      end(DLH),
      signature,
    ],
  },
  domy: {
    kind: 'domy',
    title: 'Pracovný list – rodinný dom, vila, chata',
    sections: [
      { title: 'Adresa a dispozícia', fields: [
        { k: 'mesto', label: 'Mesto / mestská časť (štvrť)', type: 'text', wide: true },
        { k: 'ulica', label: 'Adresa (ulica)', type: 'text' },
        { k: 'cislo', label: 'Číslo', type: 'text', short: true },
        { k: 'izby', label: 'Počet obytných izieb', type: 'number', integer: true },
        { k: 'podlazia', label: 'Počet podlaží', type: 'number', integer: true },
      ] },
      { title: 'Základné údaje', fields: [
        { k: 'vek', label: 'Vek (rok kolaudácie)', type: 'number', integer: true },
        { k: 'orientacia', label: 'Orientácia (svetové strany)', type: 'text' },
        { k: 'plocha_podlahova', label: 'Podlahová plocha', type: 'number', unit: 'm²' },
        { k: 'plocha_zastavana', label: 'Zastavaná plocha', type: 'number', unit: 'm²' },
        { k: 'plocha_pozemku', label: 'Celková plocha pozemku', type: 'number', unit: 'm²' },
        { k: 'material', label: 'Materiál', type: 'one', options: ['panel', 'tehla', 'železobetón', 'drevo'], other: true },
        { k: 'strecha', label: 'Strecha', type: 'one', options: ['plochá', 'sedlová', 'pultová'] },
        { k: 'stav', label: 'Stav', type: 'one', options: STAV },
        { k: 'exterier', label: 'Exteriér', type: 'areas', items: [{ k: 'loggia', label: 'Loggia' }, { k: 'balkon', label: 'Balkón' }, { k: 'terasa', label: 'Terasa' }, { k: 'pivnica', label: 'Pivnica' }] },
      ] },
      { title: 'Vybavenie', fields: [
        { k: 'garaz', label: 'Parkovanie – garáž', type: 'one', options: ['vstavaná', 'voľne stojaca', 'nenachádza sa'], other: true },
        { k: 'okna', label: 'Okná', type: 'text', placeholder: 'napr. plastové, drevené euro' },
        { k: 'dvere', label: 'Vchodové dvere', type: 'one', options: DVERE },
        { k: 'kurenie', label: 'Kúrenie', type: 'many', options: ['el. energia', 'tuhé palivá', 'zemný plyn'] },
        { k: 'sucast', label: 'Súčasťou domu je', type: 'many', options: ['pevná tel. linka', 'internet', 'káblová televízia', 'satelit', 'videovrátnik', 'bazén', 'krb', 'sauna', 'pivnica', 'klimatizácia', 'studňa'], other: true },
        { k: 'umiestnenie', label: 'Umiestnenie domu', type: 'one', options: ['radová zástavba', 'samostatne stojaci'] },
        { k: 'kanalizacia', label: 'Kanalizácia', type: 'one', options: ['verejná kanalizácia', 'septik', 'vlastná čistička'] },
      ] },
      { title: 'Vlastníctvo a financovanie', fields: [
        { k: 'vlastnictvo', label: 'Vlastníctvo', type: 'one', options: VLASTNICTVO },
        { k: 'financovanie', label: 'Financovanie', type: 'many', options: ['hotovosť', 'aj HÚ a STSP'] },
      ] },
      end(DLH),
      signature,
    ],
  },
  komercnepriestory: {
    kind: 'komercnepriestory',
    title: 'Pracovný list – komerčný priestor',
    sections: [
      { title: 'Adresa a druh', fields: [
        { k: 'mesto', label: 'Mesto / mestská časť (štvrť)', type: 'text', wide: true },
        { k: 'ulica', label: 'Adresa (ulica)', type: 'text' },
        { k: 'cislo', label: 'Číslo', type: 'text', short: true },
        { k: 'poschodie', label: 'Poschodie', type: 'number', integer: true },
        { k: 'poschodi', label: 'Z poschodí', type: 'number', integer: true },
        { k: 'miestnosti', label: 'Počet miestností', type: 'number', integer: true },
        { k: 'druh', label: 'Druh nehnuteľnosti', type: 'one', options: ['kancelária', 'predajňa', 'výrobný priestor', 'sklad'], other: true, wide: true },
      ] },
      { title: 'Základné údaje', fields: [
        { k: 'vek', label: 'Vek (rok kolaudácie)', type: 'number', integer: true },
        { k: 'plocha', label: 'Celková úžitková plocha', type: 'number', unit: 'm²' },
        { k: 'orientacia', label: 'Orientácia objektu (svetové strany)', type: 'text' },
        { k: 'umiestnenie', label: 'Priestor sa nachádza', type: 'one', options: ['v administratívnej budove', 'v polyfunkčnom dome', 'v rodinnom dome', 'v obytnom dome', 'samostatne'] },
        { k: 'socialne', label: 'Sociálne zariadenia', type: 'one', options: ['spoločné (na chodbe)', 'samostatné (v priestore)'] },
        { k: 'stav', label: 'Stav', type: 'one', options: STAV },
        { k: 'exterier', label: 'Exteriér', type: 'areas', items: [{ k: 'loggia', label: 'Loggia' }, { k: 'balkon', label: 'Balkón' }, { k: 'terasa', label: 'Terasa' }] },
      ] },
      { title: 'Vybavenie', fields: [
        { k: 'parkovanie', label: 'Parkovanie', type: 'many', options: PARKOVANIE, other: true },
        { k: 'vstup', label: 'Vstup do priestoru', type: 'many', options: ['voľný', 'zámok', 'elektrický vrátnik', 'vrátnik (recepcia)'] },
        { k: 'dvere', label: 'Vchodové dvere', type: 'one', options: DVERE },
        { k: 'okna', label: 'Okná', type: 'text' },
        { k: 'kurenie', label: 'Kúrenie', type: 'one', options: ['centrálne', 'lokálne'] },
        { k: 'sucast', label: 'Súčasťou je', type: 'many', options: ['klimatizácia', 'strážna služba', 'vrátnica', 'samostatné merače', 'kuchynka', 'nákladný výťah', 'pevná tel. linka', 'internet', 'káblová televízia'], other: true },
        { k: 'okolie', label: 'V blízkosti sa nachádza (významnejšie objekty)', type: 'textarea', wide: true },
      ] },
      end(DLH),
      signature,
    ],
  },
  stavby: {
    kind: 'stavby',
    title: 'Pracovný list – stavba',
    sections: [
      { title: 'Adresa a druh', fields: [
        { k: 'mesto', label: 'Mesto / mestská časť (štvrť)', type: 'text', wide: true },
        { k: 'ulica', label: 'Adresa (ulica)', type: 'text' },
        { k: 'cislo', label: 'Číslo', type: 'text', short: true },
        { k: 'poschodie', label: 'Poschodie', type: 'number', integer: true },
        { k: 'poschodi', label: 'Z poschodí', type: 'number', integer: true },
        { k: 'pozemok', label: 'Pozemok', type: 'number', unit: 'm²' },
        { k: 'druh', label: 'Druh nehnuteľnosti', type: 'one', options: ['areál', 'historický objekt', 'hotel', 'motel'], other: true, wide: true },
      ] },
      { title: 'Základné údaje', fields: [
        { k: 'vek', label: 'Vek (rok kolaudácie)', type: 'number', integer: true },
        { k: 'plocha', label: 'Celková úžitková plocha', type: 'number', unit: 'm²' },
        { k: 'orientacia', label: 'Orientácia objektu (svetové strany)', type: 'text' },
      ] },
      end(DLH),
      signature,
    ],
  },
  pozemky: {
    kind: 'pozemky',
    title: 'Pracovný list – pozemok',
    provisional: true,
    sections: [
      { title: 'Poloha', fields: [
        { k: 'mesto', label: 'Obec / katastrálne územie', type: 'text', wide: true },
        { k: 'lokalita', label: 'Lokalita (ulica, časť obce)', type: 'text', wide: true },
        { k: 'parcela', label: 'Číslo parcely', type: 'text', short: true },
        { k: 'lv', label: 'List vlastníctva', type: 'text', short: true },
        { k: 'vymera', label: 'Výmera', type: 'number', unit: 'm²' },
        { k: 'sirka', label: 'Šírka pozemku', type: 'number', unit: 'm' },
      ] },
      { title: 'Druh a využitie', fields: [
        { k: 'druh', label: 'Druh pozemku', type: 'one', options: ['stavebný', 'záhrada', 'orná pôda', 'trvalý trávny porast', 'lesný', 'rekreačný', 'komerčný'], other: true, wide: true },
        { k: 'povolenie', label: 'Územné rozhodnutie / stavebné povolenie', type: 'one', options: ['áno', 'nie', 'v konaní'] },
        { k: 'svah', label: 'Terén', type: 'one', options: ['rovinatý', 'mierny svah', 'prudký svah'] },
      ] },
      { title: 'Siete a prístup', fields: [
        { k: 'siete', label: 'Inžinierske siete na pozemku', type: 'many', options: ['elektrina', 'voda', 'plyn', 'kanalizácia'] },
        { k: 'siete_blizko', label: 'Siete pri pozemku', type: 'many', options: ['elektrina', 'voda', 'plyn', 'kanalizácia'] },
        { k: 'pristup', label: 'Prístup', type: 'one', options: ['asfaltová cesta', 'spevnená cesta', 'nespevnená cesta', 'bez prístupovej cesty'] },
      ] },
      { title: 'Vlastníctvo a financovanie', fields: [
        { k: 'vlastnictvo', label: 'Vlastníctvo', type: 'one', options: ['výlučné', 'podielové spoluvlastníctvo', 'BSM'] },
        { k: 'financovanie', label: 'Financovanie', type: 'many', options: ['hotovosť', 'aj HÚ', 'STSP'] },
      ] },
      end('úhrada dlhu zabezpečeného záložným právom, vecné bremeno, predaj podmienený kúpou inej nehnuteľnosti'),
      signature,
    ],
  },
};

export const isWorksheetKind = (v: unknown): v is WorksheetKind => typeof v === 'string' && v in WORKSHEETS;

const LIMIT = { text: 200, textarea: 2000 } as const;
const otherKey = (k: string) => `${k}__ine`;
const areaKey = (k: string, item: string) => `${k}__${item}`;
export const fieldKeys = { other: otherKey, area: areaKey };

function num(raw: string, integer?: boolean): string | null | 'bad' {
  const s = raw.replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 99_999_999 || (integer && !Number.isInteger(n))) return 'bad';
  return String(n);
}

/**
 * Z formulára (alebo z uloženého JSON) poskladá čisté dáta listu: len známe kľúče, len povolené možnosti, obmedzené dĺžky.
 * Prázdne hodnoty sa vynechajú. Chyba = popis poľa, ktoré treba opraviť.
 */
export function parseWorksheet(kind: WorksheetKind, getAll: (key: string) => string[]): { data: WorksheetData } | { error: string } {
  const out: WorksheetData = {};
  const first = (k: string) => (getAll(k)[0] ?? '').trim();
  for (const section of WORKSHEETS[kind].sections) {
    for (const f of section.fields) {
      switch (f.type) {
        case 'text':
        case 'textarea': {
          const v = first(f.k);
          if (v.length > LIMIT[f.type]) return { error: `Príliš dlhý text: ${f.label}` };
          if (v) out[f.k] = v;
          break;
        }
        case 'number': {
          const v = num(first(f.k), f.integer);
          if (v === 'bad') return { error: `Zadajte číslo: ${f.label}` };
          if (v !== null) out[f.k] = v;
          break;
        }
        case 'one':
        case 'many': {
          const picked = [...new Set(getAll(f.k).map((x) => x.trim()))].filter((x) => (f.options as readonly string[]).includes(x));
          if (f.type === 'one' && picked.length > 0) out[f.k] = picked[0]!;
          if (f.type === 'many' && picked.length > 0) out[f.k] = f.options.filter((o) => picked.includes(o));
          if (f.other) {
            const o = first(otherKey(f.k));
            if (o.length > LIMIT.text) return { error: `Príliš dlhý text: ${f.label}` };
            if (o) out[otherKey(f.k)] = o;
          }
          break;
        }
        case 'areas':
          for (const it of f.items) {
            const v = num(first(areaKey(f.k, it.k)));
            if (v === 'bad') return { error: `Zadajte číslo: ${f.label} – ${it.label}` };
            if (v !== null) out[areaKey(f.k, it.k)] = v;
          }
          break;
      }
    }
  }
  return { data: out };
}

/** Koľko polí je vyplnených (pre ukazovateľ v detaile náboru). Pole „iné“ a plochy sa rátajú k svojmu poľu. */
export function progress(kind: WorksheetKind, data: WorksheetData | null | undefined): { filled: number; total: number } {
  const fields = WORKSHEETS[kind].sections.flatMap((s) => s.fields);
  const d = data ?? {};
  const has = (f: Field) => {
    if (f.type === 'areas') return f.items.some((it) => d[areaKey(f.k, it.k)] !== undefined);
    const v = d[f.k];
    const main = Array.isArray(v) ? v.length > 0 : v !== undefined && v !== '';
    return main || ('other' in f && f.other === true && Boolean(d[otherKey(f.k)]));
  };
  return { filled: fields.filter(has).length, total: fields.length };
}

/** Uložené dáta prevedie späť na tvar formulára (getAll), aby sa dali znova skontrolovať tým istým parserom. */
export function dataGetter(data: WorksheetData): (key: string) => string[] {
  return (key) => {
    const v = data[key];
    return v === undefined ? [] : Array.isArray(v) ? v.map(String) : [String(v)];
  };
}
