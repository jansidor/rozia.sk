import Link from 'next/link';
import { ViewTransition } from 'react';
import { Building, Building2, Check, Home, MapPin, Store, Trees, UserRound } from 'lucide-react';
import { StatusBadge, eur } from '@/components/crm-ui';
import { propertyTypeLabel, transactionLabel } from '@/lib/crm/mandate';

export interface PropertyCardData {
  id: string; title: string; status: string; property_type: string | null; transaction: string;
  address: string | null; asking_price: number | null; area_m2: number | null; lv_no: string | null; clientName: string | null;
}

/** Horný banner podľa typu nehnuteľnosti. Fotky zatiaľ CRM nemá, preto banner nesie len typ a farbu značky. */
const BANNER: Record<string, { Icon: typeof Home; cls: string }> = {
  byty: { Icon: Building2, cls: 'from-green-950 to-green-700' },
  domy: { Icon: Home, cls: 'from-green-900 to-green-600' },
  chaty: { Icon: Home, cls: 'from-green-900 to-green-600' },
  pozemky: { Icon: Trees, cls: 'from-green-700 to-green-500' },
  komercnepriestory: { Icon: Store, cls: 'from-green-950 to-green-900' },
  stavby: { Icon: Building, cls: 'from-green-950 to-green-600' },
};

export function PropertyCard({ p }: { p: PropertyCardData }) {
  const b = BANNER[p.property_type ?? ''] ?? { Icon: Building2, cls: 'from-green-950 to-green-700' };
  // Uzavretý obchod (7. krok potvrdený, stav Predaný): veľká zelená fajka namiesto ikony typu.
  const closed = p.status === 'predany';
  return (
    <article className="lift group relative flex flex-col overflow-hidden rounded-2xl border border-subtle bg-white shadow-card transition-shadow hover:shadow-lift">
      <div className={`relative flex h-28 items-end justify-between bg-gradient-to-br p-3 ${b.cls}`}>
        {closed ? (
          <span className="absolute left-1/2 top-3 grid size-16 -translate-x-1/2 place-items-center rounded-full bg-white text-green-700 shadow-lift ring-4 ring-green-500" title="Obchod uzavretý">
            <Check aria-hidden className="size-11" strokeWidth={3.5} />
            <span className="sr-only">Obchod uzavretý</span>
          </span>
        ) : (
          <b.Icon aria-hidden className="absolute right-3 top-3 size-14 text-white/15" strokeWidth={1.25} />
        )}
        <StatusBadge status={p.status} className="ring-0" />
        <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-base font-medium text-white">{transactionLabel(p.transaction)}</span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <p className="text-base font-medium uppercase tracking-[0.06em] text-green-700">{propertyTypeLabel(p.property_type)}</p>
        <ViewTransition name={`nabor-${p.id}`} share="crm-morph" default="none">
          <h2 className="text-lg font-semibold leading-snug">
            <Link href={`/crm/nabory/${p.id}/`} transitionTypes={['nav-forward']} className="card-link hover:underline">{p.title}</Link>
          </h2>
        </ViewTransition>
        <p className="flex items-start gap-1.5 text-muted">
          <MapPin aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{p.address || 'Adresa zatiaľ nevyplnená'}</span>
        </p>
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-subtle pt-3">
          <span className="tabular text-xl font-bold">{p.asking_price != null ? eur(p.asking_price) : <span className="text-base font-medium text-muted">Cena nezadaná</span>}</span>
          <span className="tabular text-base text-muted">{p.area_m2 != null ? `${new Intl.NumberFormat('sk-SK').format(p.area_m2)} m²` : ''}{p.lv_no ? `${p.area_m2 != null ? ' · ' : ''}LV ${p.lv_no}` : ''}</span>
        </div>
        {p.clientName && (
          <p className="flex items-center gap-1.5 text-base text-muted"><UserRound aria-hidden className="size-4" /> {p.clientName}</p>
        )}
      </div>
    </article>
  );
}
