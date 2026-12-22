/**
 * Návrh popisu inzerátu z údajov formulára (čisté funkcie; volanie Claude je v ad-text-api.ts).
 * Do modelu idú len údaje o nehnuteľnosti zo formulára inzerátu: bez ulice, mien, telefónov a údajov vlastníkov.
 * Výsledok je len návrh. Maklér ho skontroluje a uloží sám.
 */
import { redactPersonalNumbers } from './voice';

export const AD_TEXT_SYSTEM = [
  'Píšeš popis inzerátu nehnuteľnosti v slovenčine pre realitný portál.',
  'Používaj výhradne uvedené údaje. Nič si nevymýšľaj: ak údaj chýba, nespomínaj ho (nehádaj okolie, vybavenie, orientáciu ani stav).',
  'Rozsah asi 600 až 1 200 znakov, 2 až 4 krátke odseky, vecný a priateľský štýl. Bez emoji, bez veľkých písmen na zdôraznenie, bez superlatívov a nepreukázateľných tvrdení („najlepšia“, „jedinečná“).',
  'Neuvádzaj telefón, e-mail, mená ani presnú adresu. Nepíš nič, čo by mohlo diskriminovať záujemcov.',
  'Vráť len text popisu, bez nadpisu a bez markdownu.',
].join('\n');

export interface AdFacts {
  title: string; transaction: string; property_type: string; locality: string; price: string; price_on_request: boolean;
  area_m2: string; land_area_m2: string; rooms: string; floor: string; condition: string; energy_class: string;
}

const clean = (s: unknown, max: number): string => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Zoznam „štítok: hodnota“ z neprázdnych údajov. */
export function adFactsList(f: AdFacts): string {
  const rows: [string, string][] = [
    ['Názov', clean(f.title, 200)],
    ['Transakcia', f.transaction === 'prenajom' ? 'prenájom' : 'predaj'],
    ['Typ', clean(f.property_type, 40)],
    ['Obec', clean(f.locality, 120)],
    ['Cena', f.price_on_request ? 'dohodou' : clean(f.price, 20) ? `${clean(f.price, 20)} €` : ''],
    ['Úžitková plocha', clean(f.area_m2, 12) ? `${clean(f.area_m2, 12)} m²` : ''],
    ['Pozemok', clean(f.land_area_m2, 12) ? `${clean(f.land_area_m2, 12)} m²` : ''],
    ['Počet izieb', clean(f.rooms, 8)],
    ['Poschodie', clean(f.floor, 20)],
    ['Stav', clean(f.condition, 40)],
    ['Energetická trieda', clean(f.energy_class, 3)],
  ];
  return rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
}

export const adTextPrompt = (f: AdFacts): string => `Údaje o nehnuteľnosti:\n${adFactsList(f)}\n\nNapíš popis inzerátu.`;

/** Očistí odpoveď modelu: bez markdownu, e-mailov, telefónov a dlhých čísel, najviac 4 000 znakov. */
export function sanitizeAdText(raw: unknown): string {
  const s = String(raw ?? '')
    .replace(/[#*_`>]+/g, '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '')
    .replace(/(?:\+|00)\d[\d\s/-]{7,}\d/g, '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return redactPersonalNumbers(s).slice(0, 4000);
}
