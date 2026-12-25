import { parseDue, parseTime } from './tasks';
import { isEventCategory } from './calendar';
import { DEADLINE_KINDS, isDeadlineKind } from './deadlines';
import { redactPersonalNumbers } from './voice';

/**
 * Ďalšie veci, ktoré AI Rozia vie okrem inzerátov: úloha (pridať, splniť), udalosť v kalendári, termín náboru.
 * Rovnako ako pri inzerátoch model len navrhne a zapíše až používateľ tlačidlom (pomoc/zmena). Nič nemaže ani neposiela von.
 * Čisté funkcie: kontrola vstupu a text návrhu. Zápis robia databázové funkcie add_crm_task, set_crm_task_done, save_crm_event, set_mandate_deadline.
 */

export type ProposalKind = 'listing' | 'task_add' | 'task_done' | 'event_add' | 'deadline';
export interface ProposalLine { label: string; from: string; to: string }
/** Návrh pre používateľa: `change` sú texty, ktoré sa po potvrdení znova skontrolujú na serveri. */
export interface Proposal { kind: ProposalKind; id: string; title: string; change: Record<string, string>; lines: ProposalLine[]; hint?: string; href?: string }

export type Built = { error: string } | { change: Record<string, string>; lines: ProposalLine[]; title: string };

const CATEGORY_LABEL: Record<string, string> = { private: 'Súkromné', work: 'Pracovné', vacation: 'Dovolenka', other: 'Nezaradené' };
const str = (v: unknown, max: number): string => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u0008\u000b-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const dayText = (d: string, t: string): string => `${d.slice(8, 10)}. ${d.slice(5, 7)}. ${d.slice(0, 4)}${t ? ` o ${t}` : ''}`;

/** Text z databázy pre model: bez rodných čísel, dlhých čísel, e-mailov a telefónov (rovnako ako otázka používateľa). */
export const redactForModel = (s: string): string =>
  redactPersonalNumbers(s)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail vymazaný]')
    .replace(/(?:\+|00)\d[\d\s/-]{7,}\d|\b0\d{3}[\s/-]?\d{3}[\s/-]?\d{3}\b/g, '[telefón vymazaný]');

export function buildTask(input: Record<string, unknown>): Built {
  const title = str(input.title, 200);
  if (!title) return { error: 'Napíšte, čo je úloha.' };
  const due = parseDue(str(input.due, 10));
  if (due === undefined || due === null) return { error: 'Termín úlohy zadajte ako dátum RRRR-MM-DD.' };
  const time = parseTime(str(input.time, 5));
  if (time === undefined) return { error: 'Čas zadajte ako HH:MM.' };
  const note = str(input.note, 1000);
  const change: Record<string, string> = { title, due, time: time ?? '', note };
  const lines: ProposalLine[] = [{ label: 'Úloha', from: '–', to: title }, { label: 'Termín', from: '–', to: dayText(due, time ?? '') }];
  if (note) lines.push({ label: 'Poznámka', from: '–', to: note.length > 80 ? `${note.slice(0, 80)}…` : note });
  return { change, lines, title: 'Nová úloha' };
}

export function buildTaskDone(task: { title: string; done_at: string | null }, input: Record<string, unknown>): Built {
  const done = input.done !== false && input.done !== 'false' && input.done !== '0';
  if (done === Boolean(task.done_at)) return { error: done ? 'Úloha je už splnená.' : 'Úloha je už otvorená.' };
  return { change: { done: done ? '1' : '0' }, lines: [{ label: 'Úloha', from: done ? 'otvorená' : 'splnená', to: done ? 'splnená' : 'znovu otvorená' }], title: task.title };
}

export function buildEvent(input: Record<string, unknown>): Built {
  const title = str(input.title, 200);
  if (!title) return { error: 'Napíšte názov udalosti.' };
  const start = parseDue(str(input.start, 10));
  if (!start) return { error: 'Dátum udalosti zadajte ako RRRR-MM-DD.' };
  const end = parseDue(str(input.end, 10) || start);
  if (!end || end < start) return { error: 'Koniec udalosti nesmie byť pred začiatkom.' };
  const st = parseTime(str(input.start_time, 5));
  const et = parseTime(str(input.end_time, 5));
  if (st === undefined || et === undefined) return { error: 'Čas zadajte ako HH:MM.' };
  if (et && !st) return { error: 'Udalosť s koncom musí mať aj začiatok.' };
  if (st && et && start === end && et < st) return { error: 'Koniec udalosti je pred jej začiatkom.' };
  const category = str(input.category, 10) || 'work';
  if (!isEventCategory(category)) return { error: 'Neplatný druh udalosti.' };
  const note = str(input.note, 1000);
  const change: Record<string, string> = { title, start, end, start_time: st ?? '', end_time: et ?? '', category, note };
  const when = start === end ? dayText(start, st ?? '') : `${dayText(start, st ?? '')} až ${dayText(end, et ?? '')}`;
  return { change, lines: [{ label: 'Udalosť', from: '–', to: title }, { label: 'Kedy', from: '–', to: when }, { label: 'Druh', from: '–', to: CATEGORY_LABEL[category] ?? category }], title: 'Nová udalosť v kalendári' };
}

export function buildDeadline(mandateTitle: string, current: string | null, input: Record<string, unknown>): Built {
  const kind = str(input.kind, 20);
  if (!isDeadlineKind(kind)) return { error: 'Neplatný druh termínu.' };
  const date = parseDue(str(input.date, 10));
  if (!date) return { error: 'Dátum termínu zadajte ako RRRR-MM-DD.' };
  const label = str(input.label, 100);
  if (kind === 'ine' && !label) return { error: 'Pri inom termíne napíšte jeho popis.' };
  if (current === date) return { error: 'Termín už má tento dátum.' };
  const kindLabel = DEADLINE_KINDS.find((k) => k.value === kind)?.label ?? kind;
  return {
    change: { kind, date, label },
    lines: [{ label: kindLabel, from: current ? dayText(current, '') : '–', to: dayText(date, '') }],
    title: mandateTitle,
  };
}

export type GapKind = 'lv' | 'pracovny_list' | 'klient';
export const GAP_LABEL: Record<GapKind, string> = { lv: 'chýba LV', pracovny_list: 'chýba pracovný list (údaje z hlasu alebo ručne)', klient: 'majiteľ nie je určený, treba ho spárovať so skutočným klientom' };

interface GapRow { client: { is_placeholder: boolean } | { is_placeholder: boolean }[] | null; lv: unknown; ws: unknown }
const present = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : Boolean(v));

/** Čo nábor ešte nemá: LV, pracovný list a skutočného majiteľa (zástupný klient z importu). Len príznaky, žiadne údaje klienta. */
export function mandateGaps(r: GapRow): GapKind[] {
  const c = Array.isArray(r.client) ? r.client[0] : r.client;
  const out: GapKind[] = [];
  if (!present(r.lv)) out.push('lv');
  if (!present(r.ws)) out.push('pracovny_list');
  if (!c || c.is_placeholder) out.push('klient');
  return out;
}

export const NAMEDAY_TOOL = {
  name: 'get_nameday',
  description: 'Slovenský kalendár mien. S date (RRRR-MM-DD) vráti, kto má v ten deň meniny; s name vráti, kedy má meniny dané meno. Bez parametrov vráti dnešné meniny. Mená nikdy neuvádzaj z pamäte, len z výsledku tohto nástroja.',
  input_schema: { type: 'object', properties: { date: { type: 'string', description: 'RRRR-MM-DD' }, name: { type: 'string', description: 'krstné meno' } } },
};

export const ACTION_TOOLS = [
  {
    name: 'mandate_gaps',
    description: 'Vypíše aktívne nábory používateľa (admin všetky), ktorým niečo chýba: LV, pracovný list (hlasový záznam sa neukladá, jeho výsledkom je pracovný list) alebo určený majiteľ (klient). Voliteľne len jedno z toho. Len čítanie, bez údajov klientov.',
    input_schema: { type: 'object', properties: { what: { type: 'string', enum: ['lv', 'pracovny_list', 'klient'], description: 'Nepovinné: len nábory, ktorým chýba toto.' } } },
  },
  {
    name: 'get_my_day',
    description: 'Vráti používateľove otvorené úlohy do 7 dní (aj po termíne), jeho udalosti v kalendári a termíny náborov do 14 dní. Použi na otázky ako „čo mám dnes“, „čo ma čaká“. Vidí len jeho vlastné veci.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'find_tasks',
    description: 'Nájde používateľove otvorené úlohy podľa slova v názve (najviac 6). Použi pred označením úlohy za splnenú.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'find_mandates',
    description: 'Nájde nábory (nehnuteľnosti) používateľa podľa názvu (najviac 6) a ich aktuálne termíny. Použi pred zmenou termínu náboru.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'listings_without_mandate',
    description: 'Vráti inzeráty používateľa (admin všetky), ktoré nie sú prepojené s náborom (najviac 15). Použi na otázky „ktoré inzeráty sú bez náboru“.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'propose_task',
    description: 'Navrhne novú úlohu pre používateľa. Nič nezapíše: používateľ ju potvrdí tlačidlom. Dátum vždy ako RRRR-MM-DD (dnešný dátum je v otázke).',
    input_schema: {
      type: 'object',
      properties: { title: { type: 'string' }, due: { type: 'string', description: 'RRRR-MM-DD' }, time: { type: 'string', description: 'HH:MM, nepovinné' }, note: { type: 'string' } },
      required: ['title', 'due'],
    },
  },
  {
    name: 'propose_task_done',
    description: 'Navrhne označiť úlohu z find_tasks za splnenú (alebo ju znovu otvoriť, done=false). Nič nezapíše.',
    input_schema: { type: 'object', properties: { task_id: { type: 'string' }, done: { type: 'boolean' } }, required: ['task_id'] },
  },
  {
    name: 'propose_event',
    description: 'Navrhne udalosť v kalendári používateľa (obhliadka, stretnutie, dovolenka). Nič nezapíše. Obhliadku daj ako druh work.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' }, start: { type: 'string', description: 'RRRR-MM-DD' }, end: { type: 'string', description: 'RRRR-MM-DD, nepovinné' },
        start_time: { type: 'string', description: 'HH:MM' }, end_time: { type: 'string', description: 'HH:MM' },
        category: { type: 'string', enum: ['private', 'work', 'vacation', 'other'] }, note: { type: 'string' },
      },
      required: ['title', 'start'],
    },
  },
  {
    name: 'propose_deadline',
    description: 'Navrhne nastaviť alebo zmeniť termín náboru z find_mandates (koniec rezervácie, koniec zmluvy o sprostredkovaní, kúpna zmluva, iný). Nič nezapíše.',
    input_schema: {
      type: 'object',
      properties: {
        mandate_id: { type: 'string' }, kind: { type: 'string', enum: ['rezervacia', 'sprostredkovanie', 'kupna', 'ine'] },
        date: { type: 'string', description: 'RRRR-MM-DD' }, label: { type: 'string', description: 'popis, povinný pri kind=ine' },
      },
      required: ['mandate_id', 'kind', 'date'],
    },
  },
];
