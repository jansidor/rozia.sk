'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Building2, ClipboardList, Flag, Plus, Sparkles, Users, X } from 'lucide-react';
import { AssistantChat, ASSISTANT_NOTE } from '@/components/help-assistant';
import { REPORT_ISSUE_EVENT } from '@/components/report-issue';
import type { StaffRole } from '@/lib/crm/nav';

interface Action { href: string; label: string; icon: ReactNode }

const actionsFor = (role: StaffRole): Action[] => {
  const a: Action[] = [];
  if (role === 'broker' || role === 'admin') a.push({ href: '/crm/nabory/', label: 'Nehnuteľnosti', icon: <Building2 className="size-5" /> });
  if (role === 'broker' || role === 'admin') a.push({ href: '/crm/klienti/', label: 'Klienti', icon: <Users className="size-5" /> });
  if (role === 'broker') a.push({ href: '/crm/ocenenia/', label: 'Moje ocenenia', icon: <ClipboardList className="size-5" /> });
  if (role === 'admin') a.push({ href: '/crm/pridelenie/', label: 'Na pridelenie', icon: <ClipboardList className="size-5" /> });
  return a;
};

const itemStyles = 'flex min-h-11 items-center gap-2 rounded-full bg-white px-4 font-semibold text-green-950 shadow-lift ring-1 ring-subtle hover:bg-green-50';

/**
 * Jedno plávajúce tlačidlo + na každej stránke CRM: AI Rozia (otázky počas práce), rýchle akcie a Nahlásiť problém.
 * Zatvára sa Esc, klikom mimo a po výbere.
 */
export function CrmFab({ role }: { role: StaffRole }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState(false);
  const actions = actionsFor(role);
  useEffect(() => {
    if (!open && !chat) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setChat(false); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, chat]);
  // Pracovný list má vlastnú pevnú spodnú lištu, tlačidlo je nad ňou.
  const lift = pathname.includes('/pracovny-list/') ? 'bottom-24' : 'bottom-5';
  return (
    <div className="no-print">
      {open && <button type="button" aria-label="Zavrieť ponuku" onClick={() => setOpen(false)} className="crm-scrim fixed inset-0 z-30 cursor-default bg-green-950/30" />}
      {chat && (
        <section role="dialog" aria-labelledby="ai-nadpis" className={`fixed right-5 z-50 flex max-h-[75dvh] w-[min(28rem,calc(100vw-2.5rem))] flex-col overflow-y-auto rounded-2xl border border-subtle bg-white p-4 shadow-lift ${lift === 'bottom-24' ? 'bottom-44' : 'bottom-24'}`}>
          <div className="flex items-start justify-between gap-3">
            <h2 id="ai-nadpis" className="m-0">
              <Image src="/rozia-ai-logo.png" alt="Rozia AI, inteligentná asistentka pre maklérov" width={480} height={480} className="h-28 w-28 object-contain" />
            </h2>
            <button type="button" onClick={() => setChat(false)} aria-label="Zavrieť AI Rozia" className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-green-50"><X aria-hidden className="size-5" /></button>
          </div>
          <p className="text-muted">{ASSISTANT_NOTE}</p>
          <AssistantChat autoFocus />
        </section>
      )}
      <div className={`fixed right-5 z-40 flex flex-col items-end gap-3 pb-[env(safe-area-inset-bottom)] ${lift}`}>
        {open && (
          <ul id="crm-quick" className="flex flex-col items-end gap-2">
            <li className="crm-fab-item" style={{ ['--i' as string]: actions.length + 2 }}>
              <button type="button" onClick={() => { setOpen(false); setChat(true); }} className="flex min-h-11 items-center gap-2 rounded-full bg-green-950 px-4 font-semibold text-white shadow-lift hover:bg-green-900">
                <Sparkles aria-hidden className="size-5" /> AI Rozia
              </button>
            </li>
            {actions.map((a, i) => (
              <li key={a.href} className="crm-fab-item" style={{ ['--i' as string]: actions.length + 1 - i }}>
                <Link href={a.href} onClick={() => setOpen(false)} className={itemStyles}>
                  <span aria-hidden className="text-green-700">{a.icon}</span>
                  {a.label}
                </Link>
              </li>
            ))}
            <li className="crm-fab-item" style={{ ['--i' as string]: 1 }}>
              <button type="button" onClick={() => { setOpen(false); window.dispatchEvent(new Event(REPORT_ISSUE_EVENT)); }} className={itemStyles}>
                <Flag aria-hidden className="size-5 text-green-700" /> Nahlásiť problém
              </button>
            </li>
          </ul>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="crm-quick"
          aria-label={open ? 'Zavrieť ponuku' : 'Ponuka: AI Rozia, rýchle akcie, nahlásiť problém'}
          onClick={() => { setChat(false); setOpen((o) => !o); }}
          className="btn-press crm-fab grid size-14 place-items-center rounded-full bg-green-950 text-white shadow-lift hover:bg-green-900"
          data-open={open || undefined}
        >
          <Plus aria-hidden className="size-7" />
        </button>
      </div>
    </div>
  );
}
