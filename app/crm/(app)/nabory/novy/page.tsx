import type { Metadata } from 'next';
import Link from '@/components/crm-link';
import { FileText, Mic, PencilLine } from 'lucide-react';
import { requireStaff } from '@/lib/crm/session';
import { Flash, PageTitle } from '@/components/crm-ui';
import { Button } from '@/components/ui/button';
import { MandateFields } from '@/components/mandate-fields';
import { LvIntake } from '@/components/lv-intake';
import { VoiceIntake } from '@/components/voice-intake';
import { isPropertyType, isTransaction } from '@/lib/crm/mandate';
import { FormDraft } from '@/components/form-draft';
import { GuardedForm } from '@/components/guarded-form';

export const metadata: Metadata = { title: 'Nábor nehnuteľnosti' };

const MODES = [
  { value: 'lv', label: 'Z listu vlastníctva', hint: 'Nahrajte LV, údaje sa načítajú na kontrolu.', Icon: FileText },
  { value: 'hlas', label: 'Z hlasu', hint: 'Nahovorte údaje, Rozia ich prepíše a navrhne formulár.', Icon: Mic },
  { value: 'rucne', label: 'Ručne', hint: 'Novostavba alebo LV zatiaľ nemáte.', Icon: PencilLine },
] as const;

export default async function NewMandate({ searchParams }: { searchParams: Promise<{ chyba?: string; typ?: string; transakcia?: string; rezim?: string }> }) {
  const { chyba, typ, transakcia, rezim } = await searchParams;
  const { me } = await requireStaff('broker', 'admin');
  const type = isPropertyType(typ) ? typ : undefined;
  const transaction = isTransaction(transakcia) ? transakcia : 'predaj';
  const mode = rezim === 'rucne' ? 'rucne' : rezim === 'hlas' ? 'hlas' : 'lv';
  const qs = (m: string) => `/crm/nabory/novy/?${new URLSearchParams({ rezim: m, ...(type ? { typ: type } : {}), transakcia: transaction }).toString()}`;

  return (
    <>
      <p className="mb-2"><Link href="/crm/nabory/" className="text-green-700 underline">← Nehnuteľnosti</Link></p>
      <PageTitle lead="Z listu vlastníctva sa načíta kataster aj vlastníci. Potom sa priradia dokumenty podľa typu a otvorí sa pracovný list.">Nábor nehnuteľnosti</PageTitle>
      <Flash error={chyba} />

      <nav aria-label="Spôsob náboru" className="mb-6 grid gap-2 rounded-2xl bg-white p-1.5 shadow-card ring-1 ring-subtle sm:inline-grid sm:grid-cols-3">
        {MODES.map(({ value, label, hint, Icon }) => {
          const active = mode === value;
          return (
            <Link
              key={value}
              href={qs(value)}
              aria-current={active ? 'page' : undefined}
              className={'flex min-h-11 items-center gap-3 rounded-xl px-4 py-2.5 ' + (active ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-50')}
            >
              <Icon aria-hidden className={'size-5 shrink-0 ' + (active ? 'text-green-400' : 'text-green-700')} />
              <span>
                <span className="block font-semibold">{label}</span>
                <span className={'block text-base ' + (active ? 'text-white/75' : 'text-muted')}>{hint}</span>
              </span>
            </Link>
          );
        })}
      </nav>

      {mode === 'lv' ? (
        <LvIntake type={type} transaction={transaction} />
      ) : mode === 'hlas' ? (
        <VoiceIntake type={type} transaction={transaction} />
      ) : (
        <GuardedForm action="/crm/nabory/novy/vytvorit/" pendingLabel="Vytváram nábor a pripravujem pracovný list. Počkajte, nekliknite znova." className="space-y-6">
          <FormDraft userId={me.id} formId="nabor-novy" />
          <MandateFields d={{ type, transaction }} />
          <Button type="submit" size="lg">Vytvoriť nábor a otvoriť pracovný list</Button>
        </GuardedForm>
      )}
    </>
  );
}
