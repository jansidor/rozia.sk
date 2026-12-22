import type { ReactNode } from 'react';
import { Confetti } from './confetti';

/** Spoločné drobnosti obrazoviek CRM. */
export function Flash({ ok, error }: { ok?: string | undefined; error?: string | undefined }) {
  if (!ok && !error) return null;
  const cls = error ? 'border-danger bg-danger-bg text-danger' : 'border-success bg-green-50 text-success';
  return (
    <p role={error ? 'alert' : 'status'} className={`crm-flash mb-4 rounded-xl border px-4 py-3 text-base font-medium ${cls}`}>
      {!error && (
        <svg aria-hidden viewBox="0 0 24 24" className="crm-check mr-2 inline size-5 align-text-bottom"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
      )}
      {error ?? ok}
      {!error && ok?.startsWith('Obchod je uzavretý') && <Confetti id={ok} />}
    </p>
  );
}

export function PageTitle({ children, lead }: { children: ReactNode; lead?: ReactNode }) {
  return (
    <header className="mb-5">
      <h1 className="text-2xl font-semibold sm:text-3xl">{children}</h1>
      {lead && <p className="mt-1 text-muted">{lead}</p>}
    </header>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-control bg-white px-4 py-8 text-center text-muted">{children}</p>;
}

/** mailto: odkaz bez možnosti vložiť ďalšie hlavičky (?bcc=…) z e-mailu zadaného klientom. */
export const mailHref = (email: string) => `mailto:${encodeURIComponent(email).replace(/%40/g, '@')}`;

export const eur = (n: number | null | undefined) => (n == null ? '–' : new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n));
export const dateTime = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '–';

export function range(low: number | null, high: number | null): string {
  if (low == null && high == null) return '–';
  if (low != null && high != null) return `${eur(low)} až ${eur(high)}`;
  return eur(low ?? high);
}

export const STATUS_SK: Record<string, string> = {
  nepridelene: 'Nepridelené', pridelene: 'Pridelené', archiv: 'Archív',
  aktivny: 'Aktívny', predany: 'Predaný', nedohodnuty: 'Nedohodnutý',
};
export const FINANCING_SK: Record<string, string> = {
  nove: 'Nové', priprava: 'Príprava', riesi_sa: 'Rieši sa', vyriesene: 'Vyriešené', neriesi_sa: 'Nerieši sa',
};

/** PostgREST vracia vnorený záznam ako objekt alebo pole podľa vzťahu; vezme prvý. */
export const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export const FIELD_SK: Record<string, string> = {
  city_slug: 'Obec', property_type: 'Typ nehnuteľnosti', area_m2: 'Výmera (m²)', price: 'Cena', address: 'Adresa',
};

const BADGE: Record<string, string> = {
  aktivny: 'bg-green-50 text-success ring-success/30',
  predany: 'bg-green-500 text-green-950 ring-green-700/40',
  nedohodnuty: 'bg-warning-bg text-warning ring-warning/30',
  archiv: 'bg-surface text-muted ring-subtle',
  pridelene: 'bg-info-bg text-info ring-info/30',
  nepridelene: 'bg-warning-bg text-warning ring-warning/30',
};

/** Stavový odznak (Aktívny, Predaný, …). */
export function StatusBadge({ status, className = '' }: { status: string; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset ${BADGE[status] ?? 'bg-surface text-muted ring-subtle'} ${className}`}>
      {STATUS_SK[status] ?? status}
    </span>
  );
}
