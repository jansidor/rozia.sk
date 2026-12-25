import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ASSISTANT_SYSTEM, sanitizeAnswer, type Turn } from './assistant';
import { AD_COLUMNS, type Ad } from './ads';
import { adSummary, buildChange, canEditListings, isUuid, LISTING_TOOLS, listingScope, type MandateRef, sanitizeChange, searchFilters } from './assistant-listings';
import { ACTION_TOOLS, NAMEDAY_TOOL, GAP_LABEL, mandateGaps, type GapKind, buildDeadline, buildEvent, buildTask, buildTaskDone, redactForModel, type Built, type Proposal } from './assistant-actions';
import { findNameday, namedaysOn } from './meniny';
import { loadOpenDeadlines } from './deadline-load';
import { addDaysIso, todayBratislava } from './tasks';
import { cleanSearch } from './listing';
import type { StaffRole } from './nav';
import { anthropicHeaders, EXTRACT_MODEL, type Fetch } from './voice-api';

/** Kontext prihláseného používateľa: databázový klient s jeho právami (RLS) a jeho id. */
export interface AssistantCtx { supa: SupabaseClient; userId: string; isAdmin: boolean; firstName: string; /** Nahradí mená klientov označením, skôr než text pôjde k AI. */ mask: (text: string) => { text: string; hits: number } }
export interface AssistantReply { text: string; proposals: Proposal[] }

type Block = { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> };
type Msg = { role: 'user' | 'assistant'; content: string | unknown[] };

const MAX_ROUNDS = 5;

/** Vykoná nástroj modelu. Čítanie ide cez klienta používateľa, takže model vidí len inzeráty, ktoré smie vidieť on. */
async function runTool(b: Block, ctx: AssistantCtx, proposals: Proposal[]): Promise<{ content: string; is_error?: boolean }> {
  const input = b.input ?? {};
  if (b.name === 'get_nameday') {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name) {
      const days = findNameday(name);
      return { content: days.length ? JSON.stringify({ meno: name, meniny: days.map((d) => (d.main ? d.day : `${d.day} (v kalendári medzi ďalšími menami)`)) }) : 'Také meno som v slovenskom kalendári nenašiel.' };
    }
    const iso = typeof input.date === 'string' && input.date ? input.date : todayBratislava();
    const nd = namedaysOn(iso);
    if (!nd) return toolError('Neplatný dátum, použi RRRR-MM-DD.');
    return { content: JSON.stringify({ datum: iso, meniny: nd.main.length ? nd.main : 'v tento deň nie je v kalendári meno (sviatok)', dalsie_mena_v_kalendari: nd.other }) };
  }
  if (b.name === 'find_listings') {
    let q = ctx.supa.from('crm_listings').select(AD_COLUMNS).neq('status', 'stiahnuty');
    const filters = searchFilters(input.query);
    if (filters.length === 0) return { content: 'Zadaj aspoň jedno slovo z názvu, obce alebo ulice.', is_error: true };
    for (const f of filters) q = q.or(f);
    const { data, error } = await q.order('updated_at', { ascending: false }).limit(6);
    if (error) return { content: 'Hľadanie sa nepodarilo.', is_error: true };
    const rows = (data ?? []) as unknown as Ad[];
    if (rows.length === 0) return { content: 'Nenašiel sa žiadny inzerát. Skús iné slovo, alebo povedz používateľovi, že inzerát nevidíš.' };
    return { content: JSON.stringify(rows.map((a) => adSummary(a, ctx.isAdmin || a.broker_id === ctx.userId))) };
  }
  if (b.name === 'propose_listing_change') {
    if (!isUuid(input.listing_id)) return { content: 'Neplatné id inzerátu.', is_error: true };
    const change = sanitizeChange(input);
    if (!change) return { content: 'Chýba zmena.', is_error: true };
    const { data } = await ctx.supa.from('crm_listings').select(AD_COLUMNS).eq('id', input.listing_id).maybeSingle();
    const ad = data as unknown as Ad | null;
    if (!ad) return { content: 'Inzerát neexistuje alebo ho používateľ nevidí.', is_error: true };
    if (!ctx.isAdmin && ad.broker_id !== ctx.userId) return { content: 'Tento inzerát používateľ nemôže meniť, patrí inému maklérovi. Povedz mu to.', is_error: true };
    const built = buildChange(ad, change);
    if ('error' in built) return { content: built.error, is_error: true };
    if (proposals.some((p) => p.id === ad.id)) proposals.splice(proposals.findIndex((p) => p.id === ad.id), 1);
    let mandate: MandateRef = null;
    if (ad.mandate_id) mandate = ((await ctx.supa.from('mandates').select('asking_price, status, anonymized_at').eq('id', ad.mandate_id).maybeSingle()).data as MandateRef) ?? null;
    const scope = listingScope(ad, built.status ?? ad.status, built.data, mandate);
    proposals.push({ kind: 'listing', id: ad.id, title: ad.title, change, lines: [...built.lines, ...scope.lines], hint: scope.hint, href: `/crm/inzeraty/${ad.id}/` });
    return { content: 'Návrh sa zobrazil používateľovi s tlačidlom na potvrdenie. Zatiaľ nie je uložený. Stručne povedz, čo sa zmení, a že to treba potvrdiť tlačidlom.' };
  }

  return runActionTool(b, ctx, proposals);
}

const DAY_NAMES = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
const dayName = (iso: string): string => DAY_NAMES[new Date(`${iso}T12:00:00Z`).getUTCDay()] ?? '';
const hm = (t: string | null): string => (t ? t.slice(0, 5) : '');
const clip = (s: string): string => redactForModel(s).slice(0, 200);
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
const toolError = (content: string) => ({ content, is_error: true as const });

/** Návrh pre používateľa: model dostane krátku odpoveď, že návrh čaká na potvrdenie. */
function propose(proposals: Proposal[], kind: Proposal['kind'], id: string, built: Built): { content: string; is_error?: boolean } {
  if ('error' in built) return toolError(built.error);
  const at = id ? proposals.findIndex((p) => p.kind === kind && p.id === id && p.change.kind === built.change.kind) : -1;
  const entry: Proposal = { kind, id, title: built.title, change: built.change, lines: built.lines };
  if (at >= 0) proposals[at] = entry; else if (proposals.length < 5) proposals.push(entry);
  return { content: 'Návrh sa zobrazil používateľovi s tlačidlom na potvrdenie. Zatiaľ nie je uložený. Stručne povedz, čo sa zmení, a že to treba potvrdiť tlačidlom.' };
}

/** Úlohy, kalendár, termíny náborov a prehľady. Všetko len vlastné veci používateľa (RLS + filter na majiteľa). */
async function runActionTool(b: Block, ctx: AssistantCtx, proposals: Proposal[]): Promise<{ content: string; is_error?: boolean }> {
  const input = b.input ?? {};
  const today = todayBratislava();
  if (b.name === 'get_my_day') {
    const [tasks, events, deadlines] = await Promise.all([
      ctx.supa.from('crm_tasks').select('title, due_date, due_time').eq('owner_id', ctx.userId).is('done_at', null).lte('due_date', addDaysIso(today, 7)).order('due_date').limit(30),
      ctx.supa.rpc('crm_events_between', { p_from: today, p_to: addDaysIso(today, 8) }),
      loadOpenDeadlines(ctx.supa, ctx.userId, addDaysIso(today, 15)),
    ]);
    const ev = ((events.data ?? []) as { mine: boolean; title: string; category: string; start_date: string; start_time: string | null }[]).filter((e) => e.mine && e.category !== 'private').slice(0, 20);
    return { content: JSON.stringify({
      dnes: `${today} (${dayName(today)})`,
      ulohy: ((tasks.data ?? []) as { title: string; due_date: string; due_time: string | null }[]).map((t) => ({ nazov: clip(t.title), termin: t.due_date, cas: hm(t.due_time), po_termine: t.due_date < today })),
      udalosti_v_kalendari: ev.map((e) => ({ nazov: clip(e.title), den: e.start_date, cas: hm(e.start_time) })),
      terminy_naborov: deadlines.slice(0, 20).map((d) => ({ nabor: clip(d.mandateTitle), druh: d.kind, popis: d.label ? clip(d.label) : '', termin: d.due_date })),
      poznamka: 'Súkromné udalosti sa neuvádzajú.',
    }) };
  }
  if (b.name === 'find_tasks') {
    let q = ctx.supa.from('crm_tasks').select('id, title, due_date, due_time').eq('owner_id', ctx.userId).is('done_at', null);
    const w = cleanSearch(typeof input.query === 'string' ? input.query : '').split(' ').filter((x) => x.length >= 2).slice(0, 4);
    if (w.length === 0) return toolError('Zadaj aspoň jedno slovo z názvu úlohy.');
    for (const x of w) q = q.ilike('title', `%${x}%`);
    const { data, error } = await q.order('due_date', { nullsFirst: false }).limit(6);
    if (error) return toolError('Hľadanie sa nepodarilo.');
    const rows = (data ?? []) as { id: string; title: string; due_date: string | null; due_time: string | null }[];
    return { content: rows.length ? JSON.stringify(rows.map((t) => ({ id: t.id, nazov: clip(t.title), termin: t.due_date, cas: hm(t.due_time) }))) : 'Nenašla sa žiadna otvorená úloha.' };
  }
  if (b.name === 'find_mandates') {
    let q = ctx.supa.from('mandates').select('id, title, status, mandate_deadlines(kind, due_date, label)').eq('broker_id', ctx.userId).eq('status', 'aktivny').is('anonymized_at', null);
    const w = cleanSearch(typeof input.query === 'string' ? input.query : '').split(' ').filter((x) => x.length >= 2).slice(0, 4);
    if (w.length === 0) return toolError('Zadaj aspoň jedno slovo z názvu náboru.');
    for (const x of w) q = q.ilike('title', `%${x}%`);
    const { data, error } = await q.limit(6);
    if (error) return toolError('Hľadanie sa nepodarilo.');
    const rows = (data ?? []) as unknown as { id: string; title: string; mandate_deadlines: { kind: string; due_date: string; label: string | null }[] | null }[];
    return { content: rows.length ? JSON.stringify(rows.map((m) => ({ id: m.id, nabor: clip(m.title), terminy: (m.mandate_deadlines ?? []).map((d) => ({ druh: d.kind, termin: d.due_date, popis: d.label ? clip(d.label) : '' })) }))) : 'Nenašiel sa žiadny váš aktívny nábor.' };
  }
  if (b.name === 'mandate_gaps') {
    let q = ctx.supa.from('mandates').select('id, title, client:clients(is_placeholder), lv:mandate_lv(mandate_id), ws:mandate_worksheets(mandate_id)')
      .eq('status', 'aktivny').is('anonymized_at', null);
    if (!ctx.isAdmin) q = q.eq('broker_id', ctx.userId);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(300);
    if (error) return toolError('Načítanie sa nepodarilo.');
    const want = typeof input.what === 'string' && input.what in GAP_LABEL ? (input.what as GapKind) : null;
    const rows = ((data ?? []) as unknown as { id: string; title: string; client: never; lv: unknown; ws: unknown }[])
      .map((m) => ({ nabor: clip(m.title), odkaz: `/crm/nabory/${m.id}/`, chyba: mandateGaps(m).map((g) => GAP_LABEL[g]), gaps: mandateGaps(m) }))
      .filter((m) => (want ? m.gaps.includes(want) : m.gaps.length > 0));
    const counts = { bez_lv: 0, bez_pracovneho_listu: 0, bez_klienta: 0 };
    for (const m of rows) { if (m.gaps.includes('lv')) counts.bez_lv++; if (m.gaps.includes('pracovny_list')) counts.bez_pracovneho_listu++; if (m.gaps.includes('klient')) counts.bez_klienta++; }
    return { content: JSON.stringify({ spolu_naborov_s_medzerou: rows.length, ...counts, nabory: rows.slice(0, 25).map(({ nabor, odkaz, chyba }) => ({ nabor, odkaz, chyba })), poznamka: rows.length > 25 ? 'Zobrazených je prvých 25.' : '' }) };
  }
  if (b.name === 'listings_without_mandate') {
    let q = ctx.supa.from('crm_listings').select(AD_COLUMNS).is('mandate_id', null).in('status', ['aktivny', 'rezervovany', 'rozpracovany']);
    if (!ctx.isAdmin) q = q.eq('broker_id', ctx.userId);
    const { data, error } = await q.order('updated_at', { ascending: false }).limit(15);
    if (error) return toolError('Načítanie sa nepodarilo.');
    const rows = (data ?? []) as unknown as Ad[];
    return { content: rows.length ? JSON.stringify(rows.map((a) => adSummary(a, true))) : 'Všetky inzeráty sú prepojené s náborom.' };
  }
  if (b.name === 'propose_task') return propose(proposals, 'task_add', '', buildTask(input));
  if (b.name === 'propose_event') return propose(proposals, 'event_add', '', buildEvent(input));
  if (b.name === 'propose_task_done') {
    if (!isUuid(input.task_id)) return toolError('Neplatné id úlohy.');
    const { data } = await ctx.supa.from('crm_tasks').select('id, title, done_at, owner_id').eq('id', input.task_id).eq('owner_id', ctx.userId).maybeSingle();
    const t = data as { id: string; title: string; done_at: string | null } | null;
    if (!t) return toolError('Úloha neexistuje alebo nie je vaša.');
    return propose(proposals, 'task_done', t.id, buildTaskDone(t, input));
  }
  if (b.name === 'propose_deadline') {
    if (!isUuid(input.mandate_id)) return toolError('Neplatné id náboru.');
    const { data } = await ctx.supa.from('mandates').select('id, title, broker_id, mandate_deadlines(kind, due_date)').eq('id', input.mandate_id).eq('broker_id', ctx.userId).maybeSingle();
    const m = data as unknown as { id: string; title: string; mandate_deadlines: { kind: string; due_date: string }[] | null } | null;
    if (!m) return toolError('Nábor neexistuje alebo nie je váš.');
    const kind = typeof input.kind === 'string' ? input.kind : '';
    const cur = kind === 'ine' ? null : ((m.mandate_deadlines ?? []).find((d) => d.kind === kind)?.due_date ?? null);
    const built = buildDeadline(m.title, cur, input);
    return propose(proposals, 'deadline', m.id, built);
  }
  return toolError('Neznámy nástroj.');
}

/** Odpoveď pomocníka cez Claude (ANTHROPIC_API_KEY je len na serveri). Makléri a admin môžu cez nástroje hľadať a navrhovať zmeny inzerátov. */
export async function askAssistant(role: StaffRole, turns: Turn[], key: string, ctx?: AssistantCtx, doFetch: Fetch = fetch): Promise<AssistantReply> {
  const tools = ctx ? [NAMEDAY_TOOL, ...(canEditListings(role) ? [...LISTING_TOOLS, ...ACTION_TOOLS] : [])] : undefined;
  const messages: Msg[] = [...turns];
  const proposals: Proposal[] = [];
  let text = '';
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await doFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: anthropicHeaders(key),
      body: JSON.stringify({
        model: EXTRACT_MODEL(), max_tokens: 1000,
        system: [{ type: 'text', text: ASSISTANT_SYSTEM(role), cache_control: { type: 'ephemeral' } }, { type: 'text', text: `Dnes je ${todayBratislava()} (${dayName(todayBratislava())}). Dátumy píš ako RRRR-MM-DD.${ctx?.firstName ? ` Používateľ sa volá ${ctx.firstName}, oslovuj ho krstným menom a tykaj mu.` : ''}` }],
        messages,
        ...(tools ? { tools } : {}),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`assistant ${res.status}`);
    const json = (await res.json()) as { content?: Block[]; stop_reason?: string };
    const content = json.content ?? [];
    text = content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
    const uses = content.filter((c) => c.type === 'tool_use');
    if (json.stop_reason !== 'tool_use' || uses.length === 0 || !ctx) break;
    const results = [];
    for (const u of uses) {
      const r = await runTool(u, ctx, proposals);
      results.push({ type: 'tool_result', tool_use_id: u.id, ...r, content: ctx.mask(r.content).text });
    }
    messages.push({ role: 'assistant', content }, { role: 'user', content: results });
  }
  return { text: sanitizeAnswer(text), proposals };
}
