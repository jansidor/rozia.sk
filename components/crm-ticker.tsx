import { CircleCheck, Sparkles } from 'lucide-react';

export interface TickerItem { id: string; kind: 'lead' | 'sold'; text: string; date: string }

const day = (iso: string) => new Intl.DateTimeFormat('sk-SK', { day: 'numeric', month: 'numeric', timeZone: 'Europe/Bratislava' }).format(new Date(iso));

/** Pás poslednej aktivity z reálnych údajov CRM (nové ocenenia, uzavreté obchody). Pri „obmedziť pohyb“ sa nehýbe a dá sa posúvať prstom. */
export function CrmTicker({ items }: { items: TickerItem[] }) {
  if (items.length === 0) return null;
  const row = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="crm-ticker-row flex shrink-0 items-center gap-8 pr-8">
      {items.map((it) => (
        <li key={it.id} className="flex items-center gap-2 whitespace-nowrap">
          {it.kind === 'sold' ? <CircleCheck aria-hidden className="size-4 text-green-400" /> : <Sparkles aria-hidden className="size-4 text-green-400" />}
          <span className="font-semibold text-white">{it.kind === 'sold' ? 'Uzavreté' : 'Nové ocenenie'}</span>
          <span className="text-white/85">{it.text}</span>
          <span className="tabular text-white/60">{day(it.date)}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <section aria-label="Posledná aktivita" className="crm-ticker mb-6 overflow-hidden rounded-xl bg-green-950 py-2.5 text-base">
      <div className="crm-ticker-track flex w-max">
        {row(false)}
        {row(true)}
      </div>
    </section>
  );
}
