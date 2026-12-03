/** Typy nehnuteľnosti a transakcie pri novom nábore. Hodnoty sedia s norm_property_type a manual_property_type v databáze (migrácie 0012 a 0013). */
export const PROPERTY_TYPES = [
  { value: 'byty', label: 'Byt', hint: 'Pracovný list bytu, plnomocenstvo a prepisy energií a vody.' },
  { value: 'domy', label: 'Dom, vila, chata', hint: 'Pracovný list domu, plnomocenstvo na prevod domu a prepisy energií a vody.' },
  { value: 'pozemky', label: 'Pozemok', hint: 'Pracovný list pozemku.' },
  { value: 'komercnepriestory', label: 'Komerčný priestor', hint: 'Kancelária, predajňa, sklad, výroba. Pracovný list priestoru.' },
  { value: 'stavby', label: 'Stavba', hint: 'Areál, hotel, historický či iný objekt. Pracovný list stavby.' },
] as const;

export const TRANSACTIONS = [
  { value: 'predaj', label: 'Predaj' },
  { value: 'prenajom', label: 'Prenájom' },
] as const;

export type PropertyType = (typeof PROPERTY_TYPES)[number]['value'];
export type Transaction = (typeof TRANSACTIONS)[number]['value'];

export const isPropertyType = (v: unknown): v is PropertyType => PROPERTY_TYPES.some((t) => t.value === v);
export const isTransaction = (v: unknown): v is Transaction => TRANSACTIONS.some((t) => t.value === v);

/** Popis typu pre zobrazenie; staršie nábory môžu mať aj iný typ (napr. z ocenenia), ten sa ukáže tak, ako je. */
export function propertyTypeLabel(v: string | null | undefined): string {
  if (!v) return 'neuvedený';
  return PROPERTY_TYPES.find((t) => t.value === v)?.label ?? v;
}
export const transactionLabel = (v: string | null | undefined) => TRANSACTIONS.find((t) => t.value === v)?.label ?? (v || 'neuvedená');

export interface NewMandateInput { propertyType: PropertyType; transaction: Transaction; fullName: string; phone: string; email: string; address: string }

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Kontrola formulára „Nový nábor“ pred volaním databázy (databáza kontroluje to isté znova). Vráti chybu po slovensky alebo údaje. */
export function parseNewMandate(get: (key: string) => string): { error: string } | { input: NewMandateInput } {
  const propertyType = get('property_type');
  const transaction = get('transaction') || 'predaj';
  const fullName = get('full_name');
  const phone = get('phone');
  const email = get('email').toLowerCase();
  const address = get('address');
  if (!isPropertyType(propertyType)) return { error: 'Vyberte typ nehnuteľnosti' };
  if (!isTransaction(transaction)) return { error: 'Vyberte predaj alebo prenájom' };
  if (!fullName || fullName.length > 120) return { error: 'Uveďte meno a priezvisko' };
  if (phone.length > 40 || email.length > 200 || (email && !EMAIL.test(email)) || address.length > 300) {
    return { error: 'Skontrolujte telefón, e-mail a adresu' };
  }
  return { input: { propertyType, transaction, fullName, phone, email, address } };
}
