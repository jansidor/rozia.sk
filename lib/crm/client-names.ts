/**
 * Mená klientov a AI: skôr než sa text z Rozie (názvy úloh, udalostí, náborov) alebo otázka dostane k poskytovateľovi AI,
 * meno klienta sa v ňom nahradí označením podľa nehnuteľnosti, napr. „[klient: majiteľ, dom Trnava]“. Maklér v Rozii vidí pôvodný text.
 * Čisté funkcie. Filter je pomôcka, nie záruka: nezachytí meno, ktoré v Rozii nie je ako klient, krstné meno samo (bez priezviska),
 * preklepy ani iné ako bežné skloňovanie (priezvisko + najviac 4 písmená koncovky, ženské -á/-ová: „Nováková“ → „Novákovej“, mužské -ý: „Hlavatý“ → „Hlavatému“).
 */
export interface NameClient { full_name: string; label: string }
export interface MaskResult { text: string; hits: number }

const norm = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const MIN_STEM = 4;
const MAX_ENDING = 4;

interface Entry { stem: string; first: string[]; label: string }

const entryOf = (c: NameClient): Entry | null => {
  const words = c.full_name.split(/[\s,]+/).map((w) => w.replace(/[^\p{L}-]/gu, '')).filter((w) => norm(w).length >= 3);
  const last = words.at(-1);
  if (!last) return null;
  const n = norm(last);
  const stem = /[ay]$/.test(n) ? n.slice(0, -1) : n;
  if (stem.length < MIN_STEM) return null;
  return { stem, first: words.slice(0, -1).map(norm), label: c.label };
};

const isSurname = (token: string, e: Entry): boolean => { const t = norm(token); return t.startsWith(e.stem) && t.length <= e.stem.length + MAX_ENDING; };
const isFirst = (token: string, e: Entry): boolean => { const t = norm(token); return e.first.some((f) => t.startsWith(f.slice(0, Math.max(3, f.length - 2))) && t.length <= f.length + MAX_ENDING); };

/** Vytvorí funkciu, ktorá v texte nahradí mená klientov ich označením. */
export function buildNameMasker(clients: NameClient[]): (text: string) => MaskResult {
  const entries = clients.map(entryOf).filter((e): e is Entry => e !== null);
  return (text: string): MaskResult => {
    if (entries.length === 0 || !text) return { text, hits: 0 };
    const tokens = [...text.matchAll(/\p{L}+(?:-\p{L}+)*/gu)];
    const edits: { from: number; to: number; label: string }[] = [];
    let covered = -1;
    for (let i = 0; i < tokens.length; i++) {
      const tk = tokens[i]!;
      if (tk.index! < covered) continue;
      // Pri viacerých zhodách vyhrá dlhší základ (Nováková pred Novák), pri nejednoznačnosti.
      const found = entries.filter((x) => isSurname(tk[0], x)).sort((a, b) => b.stem.length - a.stem.length);
      const e = found[0];
      if (!e) continue;
      // Ak tvar sedí na viac klientov s rôznym označením (Novákovi: Novák alebo Nováková), použije sa neutrálne „[klient]“.
      const label = found.every((x) => x.label === e.label) ? e.label : '[klient]';
      let from = tk.index!;
      let to = from + tk[0].length;
      const prev = tokens[i - 1];
      const next = tokens[i + 1];
      if (prev && text.slice(prev.index! + prev[0].length, from).trim() === '' && isFirst(prev[0], e) && prev.index! >= covered) from = prev.index!;
      else if (next && text.slice(to, next.index!).trim() === '' && isFirst(next[0], e)) to = next.index! + next[0].length;
      edits.push({ from, to, label });
      covered = to;
    }
    if (edits.length === 0) return { text, hits: 0 };
    let out = '';
    let at = 0;
    for (const ed of edits) { out += text.slice(at, ed.from) + ed.label; at = ed.to; }
    return { text: out + text.slice(at), hits: edits.length };
  };
}

/** Označenie klienta podľa nehnuteľnosti: „[klient: majiteľ, dom Trnava]“ alebo „[klient]“. Bez úvodzoviek a zátvoriek, aby nerozbilo JSON ani text. */
export function clientLabel(propertyTitle: string | null): string {
  const t = (propertyTitle ?? '').replace(/["\\\[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return t ? `[klient: majiteľ, ${t}]` : '[klient]';
}

export const NAME_WARNING = 'Zdá sa, že text obsahuje meno klienta. Radšej uveďte nehnuteľnosť (napr. „majiteľ, dom Trnava“). Meno sa k AI neposiela, nahradilo sa označením.';
export const TASK_NAME_WARNING = 'Pozor: v názve úlohy je meno klienta. Radšej uveďte nehnuteľnosť, názvy číta aj AI Rozia.';
