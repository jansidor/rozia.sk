'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { notifyMatches } from '@/lib/crm/match-notify';
import { requireStaff } from '@/lib/crm/session';
import { friendlyError } from '@/lib/crm/errors';
import { missingCount, missingForNeh, parseNehForm } from '@/lib/crm/nehnutelnosti';
import { NEH_SELECT, locations, toFeedRow, type NehRaw } from '@/lib/crm/nehnutelnosti-feed';
import { AD_FILL } from '@/lib/crm/nehnutelnosti-suggest';
import { AD_COLUMNS, adValues, isAdStatus, isPortal, isPortalAction, parseAdForm, readAdForm, type Ad, type AdFormState } from '@/lib/crm/ads';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
const LIST = '/crm/inzeraty/';
const page = (id: string) => `${LIST}${id}/`;
const go = (path: string, params: Record<string, string>, hash = ''): never => redirect(`${path}?${new URLSearchParams(params).toString()}${hash}`);

/** Oprávnenia vynucujú databázové funkcie (0042); requireStaff je len prvá brána. */
function idOrLeave(data: FormData, key = 'id'): string {
  const id = text(data, key);
  if (!UUID.test(id)) go(LIST, { chyba: friendlyError('') });
  return id;
}

export async function createListing(data: FormData): Promise<void> {
  const mandate = idOrLeave(data, 'mandate');
  const { supa } = await requireStaff('broker', 'admin');
  const { data: id, error } = await supa.rpc('create_listing_from_mandate', { p_mandate: mandate });
  if (error || typeof id !== 'string') go(`/crm/nabory/${mandate}/`, { chyba: friendlyError(error?.message) });
  redirect(page(id as string));
}

export async function saveListing(prev: AdFormState, data: FormData): Promise<AdFormState> {
  const id = idOrLeave(data);
  const values = readAdForm((k) => String(data.get(k) ?? ''));
  const fail = (error: string): AdFormState => ({ error, ok: null, values, seq: prev.seq + 1 });
  const parsed = parseAdForm(values);
  if ('error' in parsed) return fail(parsed.error);
  const { supa } = await requireStaff('broker', 'admin');
  const { error } = await supa.rpc('save_listing', { p_id: id, p_data: parsed.data });
  if (error) return fail(friendlyError(error.message));
  revalidatePath(page(id));
  return { error: null, ok: 'Inzerát je uložený.', values: null, seq: prev.seq + 1 };
}

export async function setListingStatus(data: FormData): Promise<void> {
  const id = idOrLeave(data);
  const status = text(data, 'status');
  if (!isAdStatus(status)) go(page(id), { chyba: friendlyError('') });
  const { supa } = await requireStaff('broker', 'admin');
  const { error } = await supa.rpc('set_listing_status', { p_id: id, p_status: status });
  // Nová zhoda s tým, čo klient hľadá (0054): po aktivovaní inzerátu, po odoslaní odpovede.
  if (!error && status === 'aktivny') after(() => notifyMatches());
  go(page(id), error ? { chyba: friendlyError(error.message) } : { ok: 'Stav inzerátu je zmenený.' });
}

export async function assignListing(data: FormData): Promise<void> {
  const id = idOrLeave(data);
  const broker = text(data, 'broker');
  if (!UUID.test(broker)) go(page(id), { chyba: 'Vyberte makléra' });
  const { supa } = await requireStaff('admin');
  const { error } = await supa.rpc('assign_listing', { p_id: id, p_broker: broker });
  go(page(id), error ? { chyba: friendlyError(error.message) } : { ok: 'Maklér je priradený.' });
}

export async function linkListingToMandate(data: FormData): Promise<void> {
  const id = idOrLeave(data);
  const mandate = text(data, 'mandate');
  if (!UUID.test(mandate)) go(page(id), { chyba: 'Vyberte nábor' });
  const { supa } = await requireStaff('admin');
  const { error } = await supa.rpc('link_listing_to_mandate', { p_id: id, p_mandate: mandate });
  go(page(id), error ? { chyba: friendlyError(error.message) } : { ok: 'Inzerát je prepojený s náborom.' });
}

export async function changeListingPhoto(data: FormData): Promise<void> {
  const id = idOrLeave(data);
  const photo = idOrLeave(data, 'photo');
  const { supa } = await requireStaff('broker', 'admin');
  const { error } = await supa.rpc('change_listing_photo', { p_photo: photo, p_action: text(data, 'action') });
  go(page(id), error ? { chyba: friendlyError(error.message) } : { ok: 'Fotky sú upravené.' }, '#fotky');
}

export async function resolveWebChange(data: FormData): Promise<void> {
  const id = idOrLeave(data);
  const take = text(data, 'take') === '1';
  const { supa } = await requireStaff('broker', 'admin');
  const { error } = await supa.rpc('resolve_web_change', { p_id: id, p_take: take });
  go(page(id), error ? { chyba: friendlyError(error.message) } : { ok: take ? 'Údaje z webu sú prevzaté.' : 'Údaje v Rozii ostávajú.' });
}

const PORTAL_OK = { potvrdit: 'Zverejnenie je potvrdené.', zrusit: 'Zverejnenie je zrušené.', zapisat: 'Údaje z portálu sú uložené.', stiahnut: 'Inzerát je označený ako stiahnutý z portálu.' };

export async function setListingPortal(data: FormData): Promise<void> {
  const id = idOrLeave(data);
  const portal = text(data, 'portal');
  const action = text(data, 'action');
  if (!isPortal(portal) || !isPortalAction(action)) return go(page(id), { chyba: friendlyError('') });
  const rawViews = text(data, 'views').replace(/\s/g, '');
  if (rawViews && !/^\d{1,9}$/.test(rawViews)) return go(page(id), { chyba: 'Neplatný počet zobrazení' }, '#portaly');
  const { supa } = await requireStaff('broker', 'admin');
  // Z karty Obchodný prípad nehnuteľnosti (pole mandate) sa vraciame na nehnuteľnosť, z údajov pre portál (pole back) na ne.
  const mandate = text(data, 'mandate');
  const leave = (params: Record<string, string>) =>
    UUID.test(mandate) ? go(`/crm/nabory/${mandate}/`, params) : text(data, 'back') === 'nehnutelnosti' ? go(`${page(id)}nehnutelnosti/`, params) : go(page(id), params, '#portaly');
  // Podmienky portálu kontrolujeme pri potvrdení aj pri každom vytvorení súboru (lib/crm/nehnutelnosti.ts).
  if (portal === 'nehnutelnosti' && action === 'potvrdit') {
    const { data: raw } = await supa.from('crm_listings').select(NEH_SELECT).eq('id', id).maybeSingle();
    if (!raw) return leave({ chyba: friendlyError('') });
    const row = toFeedRow(raw as unknown as NehRaw);
    const m = missingForNeh(row.ad, row.photos.length, row.broker, locations);
    if (missingCount(m) > 0) return leave({ chyba: `Pre Nehnutelnosti.sk ešte doplňte: ${[...m.ad, ...m.form, ...m.broker].join(', ')}.` });
  }
  const { error } = await supa.rpc('set_listing_portal', {
    p_id: id, p_portal: portal, p_action: action, p_url: text(data, 'url') || null, p_views: rawViews ? Number(rawViews) : null,
  });
  leave(error ? { chyba: friendlyError(error.message) } : { ok: PORTAL_OK[action] });
}

export interface NehFormState { error: string | null; ok: string | null }
/** Údaje pre Nehnutelnosti.sk. Uložiť sa dajú aj neúplné, chýbajúce ukáže stránka. */
export async function saveNehnutelnosti(_prev: NehFormState, data: FormData): Promise<NehFormState> {
  const id = idOrLeave(data);
  const parsed = parseNehForm((k) => text(data, k), (k) => data.getAll(k).map(String), locations);
  if ('error' in parsed) return { error: parsed.error, ok: null };
  const { supa } = await requireStaff('broker', 'admin');
  // Čo chýbalo v samotnom inzeráte (plocha, poschodie, stav, energetická trieda), sa doplní doň. Vyplnené údaje sa tu neprepisujú.
  const fill = AD_FILL.flatMap((k) => { const v = text(data, `ad_${k}`); return v ? [[k, v] as const] : []; });
  if (fill.length > 0) {
    const { data: ad } = await supa.from('crm_listings').select(AD_COLUMNS).eq('id', id).maybeSingle();
    if (!ad) return { error: friendlyError(''), ok: null };
    const now = ad as unknown as Ad;
    const add = fill.filter(([k]) => now[k] == null);
    if (add.length > 0) {
      const next = parseAdForm({ ...adValues(now), ...Object.fromEntries(add) });
      if ('error' in next) return { error: next.error, ok: null };
      const { error } = await supa.rpc('save_listing', { p_id: id, p_data: next.data });
      if (error) return { error: friendlyError(error.message), ok: null };
    }
  }
  const { error } = await supa.rpc('save_listing_nehnutelnosti', { p_id: id, p_data: parsed.data });
  if (error) return { error: friendlyError(error.message), ok: null };
  revalidatePath(`${page(id)}nehnutelnosti/`);
  return { error: null, ok: 'Údaje pre Nehnutelnosti.sk sú uložené.' };
}

/** Označenie fotky (AI, vizualizácia), ktoré vyžaduje Nehnutelnosti.sk. */
export async function setPhotoFlags(data: FormData): Promise<void> {
  const id = idOrLeave(data);
  const photo = idOrLeave(data, 'photo');
  const { supa } = await requireStaff('broker', 'admin');
  const { error } = await supa.rpc('set_listing_photo_flags', { p_photo: photo, p_ai: text(data, 'ai') === '1', p_visual: text(data, 'visual') === '1' });
  go(page(id), error ? { chyba: friendlyError(error.message) } : { ok: 'Označenie fotky je uložené.' }, '#fotky');
}
