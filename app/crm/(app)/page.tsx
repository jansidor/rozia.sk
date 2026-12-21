import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { CountUp } from '@/components/count-up';
import { CrmTicker, type TickerItem } from '@/components/crm-ticker';
import { QuickActions, type QuickAction } from '@/components/crm-quick-actions';
import { propertyTypeLabel } from '@/lib/crm/mandate';
import { ArrowUpRight, Building2, ClipboardList, Users } from 'lucide-react';

export const metadata: Metadata = { title: 'Prehľad' };

async function count(q: PromiseLike<{ count: number | null }>): Promise<number> {
  return (await q).count ?? 0;
}

export default async function CrmHome() {
  const { supa, me } = await requireStaff();
  if (me.role === 'lawyer') redirect('/crm/pravnik/');
  const head = { count: 'exact' as const, head: true };
  const defs: { label: string; q: PromiseLike<{ count: number | null }>; href: string }[] =
    me.role === 'broker'
      ? [
          { label: 'Moje ocenenia', q: supa.from('valuations').select('id', head).eq('assigned_to', me.id).eq('status', 'pridelene'), href: '/crm/ocenenia/' },
          { label: 'Nepridelené, ktoré si môžete vziať', q: supa.from('valuations').select('id', head).eq('status', 'nepridelene'), href: '/crm/nepridelene/' },
          { label: 'Moje aktívne nábory', q: supa.from('mandates').select('id', head).eq('status', 'aktivny'), href: '/crm/nabory/' },
        ]
      : me.role === 'admin'
        ? [
            { label: 'Na pridelenie', q: supa.from('valuations').select('id', head).eq('status', 'nepridelene'), href: '/crm/pridelenie/' },
            { label: 'Aktívne nábory', q: supa.from('mandates').select('id', head).eq('status', 'aktivny'), href: '/crm/nabory/' },
            { label: 'Financovanie sa rieši', q: supa.from('mandates').select('id', head).eq('financing_status', 'riesi_sa'), href: '/crm/financovanie/?stav=riesi_sa' },
          ]
        : [
            { label: 'Chcú financovanie cez nás', q: supa.from('mandates').select('id', head).eq('financing_wanted', true).eq('status', 'aktivny'), href: '/crm/financovanie/?cez=nas' },
            { label: 'Nové nábory na posúdenie', q: supa.from('mandates').select('id', head).eq('financing_status', 'nove'), href: '/crm/financovanie/?stav=nove' },
            { label: 'Rieši sa', q: supa.from('mandates').select('id', head).eq('financing_status', 'riesi_sa'), href: '/crm/financovanie/?stav=riesi_sa' },
          ];
  // Tri počty naraz (predtým po jednom za sebou).
  const values = await Promise.all(defs.map((d) => count(d.q)));
  const cards = defs.map((d, i) => ({ label: d.label, value: values[i]!, href: d.href }));

  // Pás aktivity z reálnych údajov; RLS ukáže každej role len to, čo jej patrí.
  const [vals, sold] = await Promise.all([
    supa.from('valuations').select('id, property_type, city_slug, area_m2, created_at').order('created_at', { ascending: false }).limit(4),
    supa.from('mandates').select('id, title, closed_at').eq('status', 'predany').not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(3),
  ]);
  const ticker: TickerItem[] = [
    ...((vals.data ?? []) as { id: string; property_type: string | null; city_slug: string | null; area_m2: number | null; created_at: string }[]).map((v): TickerItem => ({
      id: `v${v.id}`, kind: 'lead', date: v.created_at,
      text: [propertyTypeLabel(v.property_type), v.city_slug, v.area_m2 ? `${v.area_m2} m²` : null].filter(Boolean).join(', '),
    })),
    ...((sold.data ?? []) as { id: string; title: string; closed_at: string }[]).map((m): TickerItem => ({ id: `m${m.id}`, kind: 'sold', date: m.closed_at, text: m.title })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const actions: QuickAction[] = [];
  if (me.role === 'broker' || me.role === 'admin') actions.push({ href: '/crm/nabory/', label: 'Nehnuteľnosti', icon: <Building2 className="size-5" /> });
  actions.push({ href: '/crm/klienti/', label: 'Klienti', icon: <Users className="size-5" /> });
  if (me.role === 'broker') actions.push({ href: '/crm/ocenenia/', label: 'Moje ocenenia', icon: <ClipboardList className="size-5" /> });
  if (me.role === 'admin') actions.push({ href: '/crm/pridelenie/', label: 'Na pridelenie', icon: <ClipboardList className="size-5" /> });

  return (
    <>
      <CrmTicker items={ticker} />
      <PageTitle lead={`Prihlásený: ${me.fullName}`}>Prehľad</PageTitle>
      <ul className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <li key={c.label}>
            <Link href={c.href} className="crm-kpi lift group relative block overflow-hidden rounded-2xl border border-subtle bg-white p-5 shadow-card hover:border-green-700 hover:shadow-lift">
              <ArrowUpRight aria-hidden className="absolute right-4 top-4 size-5 text-green-500 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              <span className="block text-4xl font-semibold"><CountUp value={c.value} /></span>
              <span className="mt-1 block text-muted">{c.label}</span>
            </Link>
          </li>
        ))}
      </ul>
      <QuickActions actions={actions} />
    </>
  );
}
