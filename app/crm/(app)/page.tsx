import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';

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

  return (
    <>
      <PageTitle lead={`Prihlásený: ${me.fullName}`}>Prehľad</PageTitle>
      <ul className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <li key={c.label}>
            <Link href={c.href} className="block rounded-2xl border border-subtle bg-white p-5 shadow-card hover:border-green-700">
              <span className="tabular block text-4xl font-semibold">{c.value}</span>
              <span className="mt-1 block text-muted">{c.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
