import Link from '@/components/crm-link';
import { LEGACY_KIND_LABEL, type LegacyDeal } from '@/lib/crm/legacy-deals';

const eur = (n: number) => new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n).replace(/[\u00a0\u202f]/g, '\u00a0');
const dateSk = (iso: string) => new Intl.DateTimeFormat('sk-SK', { dateStyle: 'medium', timeZone: 'Europe/Bratislava' }).format(new Date(`${iso}T12:00:00Z`));

/** História ukončených obchodov zo starého CRM. Starý CRM nemá údaj o vyplatení, preto sa nezobrazuje, či je obchod vyplatený. */
export function LegacyDeals({ deals, who }: { deals: LegacyDeal[]; who: 'me' | 'other' }) {
  if (deals.length === 0) return null;
  const sales = deals.filter((d) => d.kind === 'provizia').reduce((a, d) => a + d.sale_count, 0);
  const total = deals.reduce((a, d) => a + d.amount, 0);
  return (
    <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card md:col-span-2" aria-labelledby="stary-crm">
      <h2 id="stary-crm" className="text-xl font-semibold">Obchody zo starého CRM</h2>
      <p className="mt-1 text-muted">
        {who === 'me' ? 'Vaše' : 'Jeho'} ukončené obchody prenesené zo starého CRM: {deals.length} riadkov, súčet {eur(total)}, počet predajov {String(sales).replace('.', ',')}.
        {' '}Dátum je ukončenie predaja. Starý CRM nevedie, či je provízia vyplatená, preto to tu nie je uvedené. Obchody sa nepočítajú do kariérnej úrovne ani do výplat v Rozii.
      </p>
      <ul className="mt-4 divide-y divide-subtle">
        {deals.map((d) => (
          <li key={d.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
            <div className="min-w-0">
              <p className="font-medium text-green-950">
                {d.mandate_id ? <Link href={`/crm/nabory/${d.mandate_id}/`} className="underline">{d.title ?? 'Nehnuteľnosť'}</Link> : (d.title ?? 'Nehnuteľnosť')}
              </p>
              <p className="text-base text-muted">
                {LEGACY_KIND_LABEL[d.kind]} · ukončené {dateSk(d.closed_at)}
                {d.share != null ? ` · podiel ${String(Math.round(d.share * 10000) / 100).replace('.', ',')} %` : ''}
                {d.kind === 'provizia' ? ` · predaj ${String(d.sale_count).replace('.', ',')}` : ''}
              </p>
            </div>
            <p className="text-lg font-semibold text-green-950">{eur(d.amount)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
