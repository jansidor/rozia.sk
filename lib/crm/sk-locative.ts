/**
 * Názov obce v 6. páde (lokál), napr. „Ružomberok“ → „Ružomberku“, „Liptovská Teplá“ → „Liptovskej Teplej“.
 * Pravidlá pokrývajú bežné slovenské názvy; pri nezvyčajnom tvare (množné číslo, cudzie názvy) vráti null a miesto ostane na ručné doplnenie.
 * Výsledok je návrh a dokument na to upozorní, aby ho maklér skontroloval.
 */
const SOFT = /(?:[cčšžjďťňľ]|dz|dž)$/i;

function word(w: string): string | null {
  const lower = w.toLowerCase();
  // prídavné mená
  if (/(?:ská|cká|zká|ná|vá|tá|lá|rá|dá|bá|há|chá|ká)$/.test(lower) && lower.length > 4) return w.slice(0, -1) + 'ej';
  if (/(?:ský|cký|zký|ný|vý|tý|lý|rý|ký)$/.test(lower) && lower.length > 4) return w.slice(0, -1) + 'om';
  if (/(?:ské|cké|zké|né|vé|té|lé|ré|ké)$/.test(lower) && lower.length > 4) return w.slice(0, -1) + 'om';
  // podstatné mená
  if (/ice$/.test(lower)) return w.slice(0, -1) + 'iach'; // Košice → Košiciach
  if (/(?:ky|ny|dy|ty|ly|ry)$/.test(lower)) return null; // množné číslo (Vrútky, Kúty) – nechať na makléra
  if (/ok$/.test(lower)) return w.slice(0, -2) + 'ku';
  if (/ec$/.test(lower)) return w.slice(0, -2) + 'ci';
  if (/ica$/.test(lower)) return w.slice(0, -1) + 'i';
  if (/a$/.test(lower)) return SOFT.test(lower.slice(0, -1)) ? w.slice(0, -1) + 'i' : w.slice(0, -1) + 'e';
  if (/o$/.test(lower)) return w.slice(0, -1) + 'e';
  if (/[bcčdďfghjklľmnňprsštťvzž]$/.test(lower) && /[aeiouyáäéíóôúýĺŕ]/.test(lower)) return w + 'e';
  return null;
}

export function locativeSk(name: string | null | undefined): string | null {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const out: string[] = [];
  for (const p of parts) {
    if (/^(nad|pod|pri|na|v)$/i.test(p)) { out.push(p.toLowerCase() === 'nad' || p.toLowerCase() === 'pod' ? p.toLowerCase() : p); continue; }
    if (/^\d|[./]/.test(p)) { out.push(p); continue; }
    const l = word(p);
    if (!l) return null;
    out.push(l);
  }
  return out.join(' ');
}
