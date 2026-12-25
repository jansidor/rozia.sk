/**
 * Názov obce v 6. páde (lokál), napr. „Ružomberok“ → „Ružomberku“, „Liptovská Teplá“ → „Liptovskej Teplej“.
 * Pravidlá pokrývajú bežné slovenské názvy; pri nezvyčajnom tvare (množné číslo, cudzie názvy) vráti null a miesto ostane na ručné doplnenie.
 * Výsledok je návrh a dokument na to upozorní, aby ho maklér skontroloval.
 */
const SOFT = /(?:[cčšžjďťňľ]|dz|dž)$/i;

function word(w: string): string | null {
  const lower = w.toLowerCase();
  // prídavné mená (aj krátke: Nové Mesto → Novom Meste, Malá Lehota → Malej Lehote)
  if (/[^aeiouyáäéíóôúý]á$/.test(lower) && lower.length > 3) return w.slice(0, -1) + 'ej';
  if (/[^aeiouyáäéíóôúý][ýé]$/.test(lower) && lower.length > 3) return w.slice(0, -1) + 'om';
  if (lower === 'ves') return w[0] === 'V' ? 'Vsi' : 'vsi'; // Spišská Nová Ves → Spišskej Novej Vsi
  if (/ie$/.test(lower)) return w.slice(0, -2) + 'í'; // Podhradie → Podhradí
  // podstatné mená
  if (/ice$/.test(lower)) return w.slice(0, -1) + 'iach'; // Košice → Košiciach
  if (/(?:ky|ny|dy|ty|ly|ry)$/.test(lower)) return null; // množné číslo (Vrútky, Kúty) – nechať na makléra
  if (/ok$/.test(lower)) return w.slice(0, -2) + 'ku';
  if (/ec$/.test(lower)) return w.slice(0, -2) + 'ci';
  if (/ica$/.test(lower)) return w.slice(0, -1) + 'i';
  if (/a$/.test(lower)) return SOFT.test(lower.slice(0, -1)) ? w.slice(0, -1) + 'i' : w.slice(0, -1) + 'e';
  if (/o$/.test(lower)) return w.slice(0, -1) + 'e';
  // mäkká spoluhláska na konci: Mikuláš → Mikuláši, Sereď → Seredi; ostatné: Poprad → Poprade
  if (/[čšžjďťňľc]$/.test(lower) && /[aeiouyáäéíóôúýĺŕ]/.test(lower)) {
    const hard: Record<string, string> = { ď: 'd', ť: 't', ň: 'n', ľ: 'l', Ď: 'D', Ť: 'T', Ň: 'N', Ľ: 'L' };
    const last = w.slice(-1);
    return w.slice(0, -1) + (hard[last] ?? last) + 'i'; // pred „i“ sa mäkčeň nepíše: Sereď → Seredi
  }
  if (/[bdfghklmnprstvz]$/.test(lower) && /[aeiouyáäéíóôúýĺŕ]/.test(lower)) return w + 'e';
  return null;
}

export function locativeSk(name: string | null | undefined): string | null {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    // Za predložkou sa názov nemení: Nové Mesto nad Váhom → Novom Meste nad Váhom.
    if (/^(nad|pod|pri|na|v)$/i.test(p) && i > 0) { out.push(p.toLowerCase(), ...parts.slice(i + 1)); break; }
    if (/^\d|[./]/.test(p)) { out.push(p); continue; }
    const l = word(p);
    if (!l) return null;
    out.push(l);
  }
  return out.join(' ');
}

/** 141 miest Slovenskej republiky (štatút mesta, zoznam podľa Wikipédie, 2025). Ostatné obce sú „obec“. */
const TOWNS = new Set([
  'Bratislava', 'Košice', 'Prešov', 'Žilina', 'Nitra', 'Banská Bystrica', 'Trnava', 'Trenčín', 'Martin', 'Poprad',
  'Prievidza', 'Zvolen', 'Považská Bystrica', 'Nové Zámky', 'Michalovce', 'Spišská Nová Ves', 'Komárno', 'Levice', 'Liptovský Mikuláš', 'Bardejov',
  'Humenné', 'Ružomberok', 'Piešťany', 'Lučenec', 'Pezinok', 'Topoľčany', 'Dunajská Streda', 'Trebišov', 'Čadca', 'Dubnica nad Váhom',
  'Rimavská Sobota', 'Senec', 'Partizánske', 'Vranov nad Topľou', 'Brezno', 'Šaľa', 'Hlohovec', 'Nové Mesto nad Váhom', 'Senica', 'Malacky',
  'Snina', 'Dolný Kubín', 'Rožňava', 'Púchov', 'Žiar nad Hronom', 'Bánovce nad Bebravou', 'Stará Ľubovňa', 'Galanta', 'Skalica', 'Handlová',
  'Kežmarok', 'Sereď', 'Kysucké Nové Mesto', 'Levoča', 'Šamorín', 'Detva', 'Stupava', 'Sabinov', 'Zlaté Moravce', 'Bytča',
  'Revúca', 'Holíč', 'Kolárovo', 'Myjava', 'Moldava nad Bodvou', 'Nová Dubnica', 'Veľký Krtíš', 'Stropkov', 'Fiľakovo', 'Svidník',
  'Štúrovo', 'Banská Štiavnica', 'Modra', 'Šurany', 'Tvrdošín', 'Krompachy', 'Sečovce', 'Veľké Kapušany', 'Vráble', 'Stará Turá',
  'Veľký Meder', 'Svit', 'Krupina', 'Vrútky', 'Námestovo', 'Kráľovský Chlmec', 'Hurbanovo', 'Veľký Šariš', 'Liptovský Hrádok', 'Trstená',
  'Hriňová', 'Šahy', 'Nová Baňa', 'Turzovka', 'Spišská Belá', 'Tornaľa', 'Želiezovce', 'Lipany', 'Krásno nad Kysucou', 'Hnúšťa',
  'Nemšová', 'Svätý Jur', 'Turčianske Teplice', 'Sobrance', 'Gelnica', 'Medzilaborce', 'Rajec', 'Vrbové', 'Žarnovica', 'Ilava',
  'Sládkovičovo', 'Gabčíkovo', 'Dobšiná', 'Poltár', 'Bojnice', 'Nesvady', 'Šaštín-Stráže', 'Sliač', 'Gbely', 'Kremnica',
  'Brezová pod Bradlom', 'Medzev', 'Strážske', 'Nováky', 'Turany', 'Trenčianske Teplice', 'Giraltovce', 'Leopoldov', 'Vysoké Tatry', 'Hanušovce nad Topľou',
  'Spišské Podhradie', 'Tisovec', 'Tlmače', 'Čierna nad Tisou', 'Spišské Vlachy', 'Jelšava', 'Podolínec', 'Rajecké Teplice', 'Spišská Stará Ves', 'Modrý Kameň',
  'Dudince',
].map((t) => t.toLowerCase()));

/** Je obec mestom? Rozhoduje, či zmluva píše „v meste“ alebo „v obci“. Neznámy vstup → null. */
export function isTown(name: string | null | undefined): boolean | null {
  const n = (name ?? '').trim().toLowerCase();
  return n ? TOWNS.has(n) : null;
}

/** Mestské časti majú len Bratislava a Košice (a ich obvody). Inde sa riadok „mestská časť“ vynechá. */
export const hasCityDistricts = (name: string | null | undefined) => /^(bratislava|košice)\b/i.test((name ?? '').trim());

/**
 * Miesto podpisu do vety „V … dňa“. Maklér ho píše v 6. páde („Ružomberku“); ak zadá 1. pád známej obce (mesto SR, obec z LV,
 * sídlo sprostredkovateľa), prevedie sa. Inak sa nechá, ako ho zadal (môže to už byť 6. pád, ktorý nevieme overiť).
 */
export function signPlaceSk(input: string | null | undefined, known: (string | null | undefined)[] = []): string | null {
  const v = (input ?? '').trim();
  if (!v) return null;
  const isNominative = TOWNS.has(v.toLowerCase()) || known.some((k) => k && k.trim().toLowerCase() === v.toLowerCase());
  return isNominative ? locativeSk(v) : v;
}

/** Názov obce z LV (VEĽKÉ PÍSMENÁ) → Liptovský Trnovec. */
export const titleCase = (s: string | null) =>
  s ? s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    // Predložky v názve ostávajú malé: Nové Mesto nad Váhom, Brezová pod Bradlom.
    .replace(/(?<=\S\s)(Nad|Pod|Pri|Na|V)(?=\s)/g, (m) => m.toLowerCase()) : null;
