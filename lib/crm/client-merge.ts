/**
 * Súčasná úprava klienta z dvoch okien: formulár si pamätá, čo načítal (orig_*). Pri uložení sa pole, ktoré maklér
 * nezmenil, vezme z aktuálneho záznamu (zmenu z druhého okna nepremaže); pole zmenené na oboch miestach na rôzne hodnoty je konflikt.
 */
export const CLIENT_EDIT_FIELDS = ['full_name', 'phone', 'email', 'address', 'company_name', 'is_company', 'birth_date'] as const;
export type ClientEditField = (typeof CLIENT_EDIT_FIELDS)[number];
export type ClientEditValues = Record<ClientEditField, string>;

export const CLIENT_FIELD_LABEL: Record<ClientEditField, string> = {
  full_name: 'meno', phone: 'telefón', email: 'e-mail', address: 'adresa', company_name: 'názov firmy', is_company: 'klient je firma', birth_date: 'dátum narodenia',
};

const norm = (v: string | null | undefined) => (v ?? '').trim();

/** Zlúči odoslané hodnoty s aktuálnym záznamom podľa toho, čo formulár načítal. */
export function mergeClientEdit(orig: ClientEditValues, current: ClientEditValues, submitted: ClientEditValues): { values: ClientEditValues; conflicts: ClientEditField[] } {
  const values = { ...submitted };
  const conflicts: ClientEditField[] = [];
  for (const f of CLIENT_EDIT_FIELDS) {
    const o = norm(orig[f]); const c = norm(current[f]); const s = norm(submitted[f]);
    if (s === o) values[f] = c;
    else if (c === o || c === s) values[f] = s;
    else conflicts.push(f);
  }
  return { values, conflicts };
}
