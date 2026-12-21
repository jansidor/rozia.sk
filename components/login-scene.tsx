'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import off from '@/public/img/street-off.webp';
import on from '@/public/img/street-on.webp';
import grump from '@/public/img/hundros.webp';

export const LOGIN_OK_EVENT = 'rozia-login-ok';
export const LOGIN_FAIL_EVENT = 'rozia-login-fail';

/**
 * Pozadie prihlásenia: zasnežená ulica so zhasnutými lampami. Po úspešnom prihlásení (LOGIN_OK_EVENT) sa plynulo
 * prekryje rozsvietenou verziou. Pri zlom hesle (LOGIN_FAIL_EVENT) vyskočí zelený hundroš s tabuľkou „Zlé heslo“.
 * Pri „obmedziť pohyb“ sa len prepína bez prechodov.
 */
export function LoginScene() {
  const [lit, setLit] = useState(false);
  const [grumpy, setGrumpy] = useState(0);
  useEffect(() => {
    const ok = () => setLit(true);
    const fail = () => setGrumpy((n) => n + 1);
    window.addEventListener(LOGIN_OK_EVENT, ok);
    window.addEventListener(LOGIN_FAIL_EVENT, fail);
    return () => {
      window.removeEventListener(LOGIN_OK_EVENT, ok);
      window.removeEventListener(LOGIN_FAIL_EVENT, fail);
    };
  }, []);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!grumpy) return;
    setShown(true);
    const t = setTimeout(() => setShown(false), 4200);
    return () => clearTimeout(t);
  }, [grumpy]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <Image src={off} alt="" priority placeholder="blur" sizes="(min-width: 1024px) 55vw, 100vw" className="absolute inset-0 size-full object-cover" />
      <Image src={on} alt="" sizes="(min-width: 1024px) 55vw, 100vw" className={`absolute inset-0 size-full object-cover transition-opacity duration-[1600ms] ease-in-out motion-reduce:transition-none ${lit ? 'opacity-100' : 'opacity-0'}`} />
      <div className="absolute inset-x-0 top-0 h-2/5 bg-gradient-to-b from-green-950/70 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-green-950/60 to-transparent" />
      <div className={`absolute inset-x-0 bottom-0 flex justify-center lg:justify-end lg:pr-6 transition-transform duration-500 ease-[cubic-bezier(.2,1.2,.3,1)] motion-reduce:transition-none ${shown ? 'translate-y-0' : 'translate-y-full'}`}>
        <div className="relative w-[38%] min-w-36 max-w-64">
          <Image src={grump} alt="" sizes="260px" className="h-auto w-full drop-shadow-[0_8px_16px_rgba(0,0,0,.45)]" />
          <p className="absolute left-1/2 top-[52%] w-[118%] -translate-x-1/2 -rotate-3 rounded-lg border-4 border-[#6b4423] bg-[#c8913f] px-3 py-2 text-center font-display text-2xl font-extrabold leading-tight text-[#3b1f0a] shadow-xl">
            Zlé heslo!
          </p>
        </div>
      </div>
    </div>
  );
}
