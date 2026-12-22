import Link from 'next/link';
import { ViewTransition } from 'react';
import { SubmitButton } from './submit-button';
import { STEP_SLIDE, stepTypes } from '@/lib/crm/motion';
import type { ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleCheckBig, FileText, RotateCcw, Square, SquareCheckBig } from 'lucide-react';
import { DEAL_STEPS, PHASES, STEP_COUNT, STEP_STATE_LABEL, missingChecks, stepProgress, stepStateClosed, type StepState } from '@/lib/crm/deal';
import { closeDeal, reopenDeal, setDealStep, toggleDealCheck } from '@/app/crm/actions';

const skDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Bratislava' }).format(new Date(iso)) : '');

const STATE_BADGE: Record<StepState, string> = {
  vyplnene: 'bg-green-50 text-success ring-success/30',
  na_rade: 'bg-green-500 text-green-950 ring-green-700/40',
  caka: 'bg-surface text-muted ring-subtle',
};
const CIRCLE: Record<StepState, string> = {
  vyplnene: 'bg-green-700 text-white border-green-700',
  na_rade: 'bg-green-950 text-white border-green-950 ring-4 ring-green-400/50',
  caka: 'bg-white text-muted border-control',
};

/**
 * Detail obchodu: horizontálny 7-krokový postup v troch fázach, karta zvoleného kroku (čo sa deje / čo treba doložiť)
 * a tlačidlá Predchádzajúci / Ďalší krok. Funguje bez JavaScriptu (formuláre a odkazy). `view` je krok, ktorý si maklér prezerá.
 */
export function DealTimeline({ id, current, view, done, editable, mandatePath, firstStepExtra, stepExtras, closedAt = null, canReopen = false }: {
  id: string; current: number; view: number; done: ReadonlySet<string>; editable: boolean; mandatePath: string;
  /** Doplnok do karty 1. kroku (zmluva o sprostredkovaní). */
  firstStepExtra?: ReactNode;
  /** Doplnky do kariet ďalších krokov (2: rezervačná dohoda, 6: preberací protokol), kľúč je číslo kroku. */
  stepExtras?: Partial<Record<number, ReactNode>>;
  /** Dátum potvrdenia uzavretia (0016); vtedy sú všetky kroky vyplnené. */
  closedAt?: string | null;
  /** Admin smie omylom uzavretý obchod vrátiť do aktívnych. */
  canReopen?: boolean;
}) {
  const closed = closedAt != null;
  const stateOf = (n: number) => stepStateClosed(n, current, closed);
  const missing = missingChecks(done);
  const missingCount = missing.reduce((a, m) => a + m.missing.length, 0);
  const step = DEAL_STEPS[view - 1]!;
  const prog = stepProgress(step, done);
  const isCurrent = view === current;
  const href = (n: number) => (n === current ? `${mandatePath}#obchod` : `${mandatePath}?krok=${n}#obchod`);
  const types = (n: number) => stepTypes(n, view);

  return (
    <section id="obchod" className="mb-6 scroll-mt-24 rounded-2xl border border-subtle bg-white shadow-card" aria-labelledby="obchod-nadpis">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle px-4 py-3 sm:px-5">
        <div>
          <h2 id="obchod-nadpis" className="text-lg font-semibold">Postup obchodu</h2>
          {closed
            ? <p className="flex items-center gap-1.5 font-semibold text-success"><CircleCheckBig aria-hidden className="size-5" /> Obchod uzavretý {skDay(closedAt)}</p>
            : <p className="text-muted">Krok {current} zo {STEP_COUNT}: {DEAL_STEPS[current - 1]!.title}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <a href={`${mandatePath}kupna-zmluva/`} title="Stiahne zmluvu s predvolenými voľbami (úschova, poplatok kupujúci, cena z náboru). Iné voľby nastavíte v kroku 4." className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-green-950 px-4 font-semibold hover:bg-green-50">
              <FileText aria-hidden className="size-4" /> Vygenerovať kúpnu zmluvu
            </a>
          )}
          <Link href="/crm/sablony/" className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-950 px-4 font-semibold hover:bg-green-50">Šablóny zmlúv</Link>
          {editable && <a href="#nedohodli" className="inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-green-700 hover:bg-green-50">Zmeniť status</a>}
        </div>
      </div>

      {/* Mobil: zvislý zoznam krokov */}
      <ol className="space-y-1 px-4 pt-3 sm:hidden">
        {DEAL_STEPS.map((s) => {
          const st = stateOf(s.n);
          const selected = s.n === view;
          return (
            <li key={s.n}>
              <Link href={href(s.n)} transitionTypes={types(s.n)} aria-current={selected ? 'step' : undefined} className={`flex min-h-11 items-center gap-3 rounded-xl px-2 ${selected ? 'bg-green-50' : ''}`}>
                <span className={`grid size-8 shrink-0 place-items-center rounded-full border-2 text-base font-bold ${CIRCLE[st]}`}>{st === 'vyplnene' ? <Check aria-hidden className="size-4" /> : s.n}</span>
                <span className={`flex-1 ${selected ? 'font-semibold' : ''}`}>{s.title}</span>
                <span className={`rounded-full px-2 py-0.5 text-base font-semibold ring-1 ring-inset ${STATE_BADGE[st]}`}>{STEP_STATE_LABEL[st]}</span>
              </Link>
            </li>
          );
        })}
      </ol>

      {/* Tablet a počítač: horizontálna časová os v troch fázach */}
      <div className="hidden overflow-x-auto px-4 pb-2 pt-4 [scrollbar-width:thin] sm:block sm:px-5">
        <ol className="grid min-w-[760px] grid-cols-7">
          {PHASES.map((p) => {
            const steps = DEAL_STEPS.filter((s) => s.phase === p.key);
            return (
              <li key={p.key} style={{ gridColumn: `span ${steps.length} / span ${steps.length}` }} className="px-1">
                <p className="mb-3 border-b-2 border-green-500 pb-1 text-base font-semibold uppercase tracking-[0.08em] text-green-700">{p.label}</p>
                <ol className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
                  {steps.map((s) => {
                    const st = stateOf(s.n);
                    const selected = s.n === view;
                    return (
                      <li key={s.n} className="relative flex flex-col items-center text-center">
                        {s.n < STEP_COUNT && <span aria-hidden className={`absolute left-1/2 top-5 h-0.5 w-full ${closed || s.n < current ? 'bg-green-700' : 'bg-subtle'}`} />}
                        <Link
                          href={href(s.n)}
                          transitionTypes={types(s.n)}
                          aria-current={selected ? 'step' : undefined}
                          className={`relative z-10 grid size-10 place-items-center rounded-full border-2 text-base font-bold ${CIRCLE[st]} ${selected ? 'outline outline-2 outline-offset-4 outline-green-950' : ''}`}
                        >
                          {st === 'vyplnene' ? <Check aria-hidden className="size-5" /> : s.n}
                          <span className="sr-only">Krok {s.n}: {s.title}, {STEP_STATE_LABEL[st]}</span>
                        </Link>
                        <Link href={href(s.n)} transitionTypes={types(s.n)} className={`mt-2 min-h-11 px-1 text-base leading-tight hover:underline ${selected ? 'font-semibold' : ''}`} aria-hidden tabIndex={-1}>
                          {s.title}
                        </Link>
                        <span className={`mt-1 rounded-full px-2 py-0.5 text-base font-semibold ring-1 ring-inset ${STATE_BADGE[st]}`}>{STEP_STATE_LABEL[st]}</span>
                      </li>
                    );
                  })}
                </ol>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Karta kroku: pri zmene kroku (key) stará odíde a nová vojde zo strany podľa smeru. */}
      <ViewTransition key={view} {...STEP_SLIDE}>
      <div className="m-4 mt-3 rounded-2xl bg-surface p-4 sm:m-5 sm:mt-3 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xl font-semibold">Krok {step.n} – {step.title}</h3>
          <span className={`rounded-full px-2.5 py-0.5 text-base font-semibold ring-1 ring-inset ${STATE_BADGE[stateOf(step.n)]}`}>{STEP_STATE_LABEL[stateOf(step.n)]}</span>
        </div>
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <div>
            <h4 className="mb-2 font-semibold">Čo sa v kroku odohráva</h4>
            <ul className="list-disc space-y-1.5 pl-5">{step.what.map((w) => <li key={w}>{w}</li>)}</ul>
            {step.templatesHint && (
              <p className="mt-3 text-muted">Šablóny: {step.templatesHint}. <Link href="/crm/sablony/" className="text-green-700 underline">Otvoriť knižnicu</Link></p>
            )}
          </div>
          <div>
            <h4 className="mb-2 flex items-baseline justify-between gap-2 font-semibold">
              Čo treba mať doložené <span className="tabular font-sans text-base font-medium text-muted">{`${prog.done} z ${prog.total}`}</span>
            </h4>
            <ul className="space-y-1.5">
              {step.checks.map((c) => {
                const ok = done.has(c.key);
                const Icon = ok ? SquareCheckBig : Square;
                return (
                  <li key={c.key}>
                    {editable ? (
                      <form action={toggleDealCheck}>
                        <input type="hidden" name="id" value={id} />
                        <input type="hidden" name="item" value={c.key} />
                        <input type="hidden" name="done" value={ok ? '0' : '1'} />
                        <input type="hidden" name="view" value={view} />
                        <button type="submit" aria-pressed={ok} className="flex min-h-11 w-full items-center gap-3 rounded-xl bg-white px-3 text-left ring-1 ring-subtle hover:ring-green-700">
                          <Icon aria-hidden className={`size-5 shrink-0 ${ok ? 'text-success' : 'text-control'}`} />
                          <span className={ok ? 'text-muted line-through decoration-1' : ''}>{c.label}</span>
                        </button>
                      </form>
                    ) : (
                      <span className="flex min-h-11 items-center gap-3 rounded-xl bg-white px-3 ring-1 ring-subtle">
                        <Icon aria-hidden className={`size-5 shrink-0 ${ok ? 'text-success' : 'text-control'}`} />{c.label}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {view === 1 && firstStepExtra}
        {stepExtras?.[view]}

        {view === STEP_COUNT && (closed ? (
          <div className="mt-5 flex flex-wrap items-center gap-4 rounded-2xl bg-green-50 p-4 ring-1 ring-success/30">
            <span className="grid size-16 shrink-0 place-items-center rounded-full bg-green-500 text-green-950 shadow-card"><Check aria-hidden className="size-9" strokeWidth={3} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold text-success">Obchod je uzavretý</p>
              <p className="text-muted">Potvrdené {skDay(closedAt)}. V zozname nehnuteľností je označený zelenou fajkou.</p>
            </div>
            {canReopen && (
              <form action={reopenDeal}>
                <input type="hidden" name="id" value={id} />
                <button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold text-green-700 hover:bg-white"><RotateCcw aria-hidden className="size-4" /> Vrátiť medzi aktívne</button>
              </form>
            )}
          </div>
        ) : editable && current === STEP_COUNT && (
          <div className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-subtle">
            <h4 className="font-semibold">Potvrdenie uzavretia</h4>
            {missingCount > 0 ? (
              <>
                <p className="mt-1 text-warning">Pred uzavretím odškrtnite všetky doklady. Chýba {missingCount}:</p>
                <ul className="mt-2 space-y-1 text-muted">
                  {missing.map((m) => (
                    <li key={m.n}><Link className="text-green-700 underline" href={href(m.n)}>Krok {m.n}</Link>: {m.missing.join(', ')}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-1 text-muted">Všetky doklady sú odškrtnuté. Po potvrdení sa nehnuteľnosť označí ako uzavretá a zmeniť ju vie už len admin.</p>
            )}
            <form action={closeDeal} className="mt-3">
              <input type="hidden" name="id" value={id} />
              <button type="submit" disabled={missingCount > 0} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-green-500 px-5 text-lg font-semibold text-green-950 hover:bg-green-400 disabled:cursor-not-allowed disabled:bg-surface disabled:text-disabled">
                <CircleCheckBig aria-hidden className="size-6" /> Potvrdiť uzavretie obchodu
              </button>
            </form>
          </div>
        ))}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-subtle pt-4">
          {editable && isCurrent ? (
            <>
              <form action={setDealStep}>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="step" value={current - 1} />
                <SubmitButton variant="secondary" disabled={current <= 1} className="gap-1 px-4" pendingLabel="Ukladám…">
                  <ChevronLeft aria-hidden className="size-5" /> Predchádzajúci
                </SubmitButton>
              </form>
              {current < STEP_COUNT && (
                <form action={setDealStep} className="flex flex-wrap items-center justify-end gap-3">
                  {prog.done < prog.total && <span className="text-warning">Chýba {prog.total - prog.done} z {prog.total} dokladov.</span>}
                  <input type="hidden" name="id" value={id} />
                  <input type="hidden" name="step" value={current + 1} />
                  <SubmitButton className="gap-1" pendingLabel="Ukladám…">
                    Ďalší krok <ChevronRight aria-hidden className="size-5" />
                  </SubmitButton>
                </form>
              )}
            </>
          ) : (
            <p className="text-muted">
              {closed ? 'Uzavretý obchod sa už nemení.' : isCurrent ? 'Krok mení len maklér náboru alebo admin pri aktívnom nábore.' : <>Prezeráte krok {view}. <Link className="text-green-700 underline" href={href(current)}>Späť na aktuálny krok {current}</Link></>}
            </p>
          )}
        </div>
      </div>
      </ViewTransition>
    </section>
  );
}
