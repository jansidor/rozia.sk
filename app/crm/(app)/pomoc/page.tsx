import type { Metadata } from 'next';
import Link from 'next/link';
import { requireStaff } from '@/lib/crm/session';
import { PageTitle } from '@/components/crm-ui';
import { HelpAssistant } from '@/components/help-assistant';
import { SUPPORT_EMAIL, helpFor } from '@/lib/crm/help';

export const metadata: Metadata = { title: 'Pomoc' };
export const dynamic = 'force-dynamic';

export default async function Help() {
  const { me } = await requireStaff();
  const sections = helpFor(me.role);
  return (
    <>
      <PageTitle lead="Postupy pre vašu rolu. Nenašli ste odpoveď? Napíšte nám.">Pomoc</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Obsah pomoci" className="lg:sticky lg:top-20 lg:self-start">
          <ul className="space-y-1">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block min-h-11 rounded-lg px-3 py-2 text-green-700 underline-offset-4 hover:bg-white hover:underline">{s.title}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-5">
          <HelpAssistant />
          {sections.map((s) => (
            <section key={s.id} id={s.id} aria-labelledby={`h-${s.id}`} className="scroll-mt-20 rounded-2xl border border-subtle bg-white p-5 shadow-card">
              <h2 id={`h-${s.id}`} className="text-xl font-semibold">{s.title}</h2>
              {s.body?.map((p) => <p key={p} className="mt-2">{p}</p>)}
              {s.steps && (
                <ol className="mt-2 list-decimal space-y-1 pl-6">
                  {s.steps.map((t) => <li key={t}>{t}</li>)}
                </ol>
              )}
              {s.download && (
                <p className="mt-3"><a href={s.download.href} download className="font-semibold text-green-700 underline-offset-4 hover:underline">{s.download.label} ↓</a></p>
              )}
              {s.link && (
                <p className="mt-3"><Link href={s.link.href} className="font-semibold text-green-700 underline-offset-4 hover:underline">{s.link.label} →</Link></p>
              )}
            </section>
          ))}
          <p className="text-muted">Podpora: <a className="text-green-700 underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
        </div>
      </div>
    </>
  );
}
