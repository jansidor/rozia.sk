import Image from 'next/image';
import type { ReactNode } from 'react';
import mark from '@/public/logo-mark.png';

/** Hory Liptova ako v hero verejného webu, tu na tmavom paneli. Len dekorácia. */
function Ridges() {
  return (
    <svg aria-hidden viewBox="0 0 1200 200" preserveAspectRatio="none" className="crm-login-ridge pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full lg:h-44">
      <path fill="#5BA829" fillOpacity=".35" d="M0 120 150 60l120 50 160-90 140 80 120-40 160 90 150-110 200 90v170H0Z" />
      <path fill="#113322" d="M0 170 200 120l180 40 220-60 200 50 240-70 160 60v140H0Z" />
    </svg>
  );
}

/**
 * Rozloženie obrazoviek bez prihlásenia (prihlásenie, zabudnuté heslo). Na počítači tmavý panel značky vľavo a formulár vpravo,
 * na mobile tmavý pás s logom nad formulárom. Pohyb: app/crm/motion.css (crm-login-in, crm-login-ridge).
 */
export function CrmAuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="on-dark relative flex flex-col justify-between gap-6 overflow-hidden bg-green-950 px-5 pb-16 pt-5 text-white sm:px-8 lg:px-14 lg:pb-52 lg:pt-12" aria-label="Rozia CRM">
        <p className="relative flex items-center gap-2.5">
          <span className="grid size-11 place-items-center rounded-xl bg-white p-1">
            <Image src={mark} alt="" width={40} height={36} priority className="h-7 w-auto" />
          </span>
          <span className="font-display text-xl font-extrabold tracking-[0.06em]">ROZIA</span>
        </p>
        <div className="relative hidden lg:block">
          <p className="max-w-[16ch] font-display text-4xl font-bold leading-tight">Nábory, obchody a provízie na jednom mieste.</p>
          <p className="mt-3 max-w-[38ch] text-lg text-white/80">Interný systém kancelárie Rozia pre maklérov a administrátorov.</p>
        </div>
        <Ridges />
      </section>
      <main className="crm-login-in flex flex-col justify-center px-4 py-10 sm:px-8">
        <div className="mx-auto w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
