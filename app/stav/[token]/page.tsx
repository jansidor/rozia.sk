import { Check } from 'lucide-react';
import { loadPublicStatus } from '@/lib/crm/share-fetch';
import { CLIENT_STEP_TEXT } from '@/lib/crm/share';
import { DEAL_STEPS, stepStateClosed } from '@/lib/crm/deal';

export const dynamic = 'force-dynamic';

const skDay = (iso: string) => new Intl.DateTimeFormat('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Bratislava' }).format(new Date(`${iso}T12:00:00Z`));

export default async function DealStatusPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const status = await loadPublicStatus(token);
  if (!status) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <h1 className="text-2xl font-semibold">Odkaz už neplatí</h1>
        <p className="mt-3 text-lg">Tento odkaz nie je platný alebo ho maklér zrušil. Požiadajte svojho makléra o nový.</p>
      </main>
    );
  }
  const n = status.step.n;
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <p className="text-base font-medium text-muted">Rozia · stav vášho obchodu</p>
      <h1 className="mt-1 text-2xl font-semibold">{status.closed ? 'Obchod je uzavretý' : status.step.title}</h1>
      <p className="mt-2 text-lg">{status.closed ? 'Všetky kroky sú hotové. Ďakujeme za dôveru.' : CLIENT_STEP_TEXT[n]}</p>
      {!status.closed && status.next && (
        <p className="mt-3 rounded-xl border border-subtle bg-white px-4 py-3 text-lg"><strong>Čo nasleduje:</strong> {status.next.title}</p>
      )}
      <p className="mt-4 text-base text-muted">Krok {status.closed ? status.total : n} z {status.total}{status.since ? ` · od ${skDay(status.since)}` : ''}</p>
      <ol className="mt-5 space-y-2" aria-label="Priebeh obchodu">
        {DEAL_STEPS.map((s) => {
          const st = stepStateClosed(s.n, n, status.closed);
          return (
            <li key={s.n} className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-lg ${st === 'na_rade' ? 'border-green-950 bg-white font-semibold' : 'border-subtle bg-white'} ${st === 'caka' ? 'text-muted' : ''}`} aria-current={st === 'na_rade' ? 'step' : undefined}>
              <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full border text-base ${st === 'vyplnene' ? 'border-green-700 bg-green-700 text-white' : st === 'na_rade' ? 'border-green-950 bg-green-950 text-white' : 'border-control'}`}>
                {st === 'vyplnene' ? <Check className="size-4" /> : s.n}
              </span>
              <span>{s.title}<span className="sr-only"> ({st === 'vyplnene' ? 'hotové' : st === 'na_rade' ? 'práve prebieha' : 'čaká'})</span></span>
            </li>
          );
        })}
      </ol>
      <p className="mt-6 text-base text-muted">Máte otázku? Obráťte sa na svojho makléra.</p>
    </main>
  );
}
