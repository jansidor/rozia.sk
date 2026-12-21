'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import off from '@/public/img/street-off.webp';
import on from '@/public/img/street-on.webp';

export const LOGIN_OK_EVENT = 'rozia-login-ok';

/**
 * Pozadie prihlásenia: zasnežená ulica so zhasnutými lampami. Po úspešnom prihlásení (udalosť LOGIN_OK_EVENT)
 * sa plynulo prekryje rozsvietenou verziou. Pri „obmedziť pohyb“ sa len prepne bez prechodu.
 */
export function LoginScene() {
  const [lit, setLit] = useState(false);
  useEffect(() => {
    const h = () => setLit(true);
    window.addEventListener(LOGIN_OK_EVENT, h);
    return () => window.removeEventListener(LOGIN_OK_EVENT, h);
  }, []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <Image src={off} alt="" priority placeholder="blur" sizes="(min-width: 1024px) 55vw, 100vw" className="absolute inset-0 size-full object-cover" />
      <Image src={on} alt="" sizes="(min-width: 1024px) 55vw, 100vw" className={`absolute inset-0 size-full object-cover transition-opacity duration-[1600ms] ease-in-out motion-reduce:transition-none ${lit ? 'opacity-100' : 'opacity-0'}`} />
      <div className={`absolute inset-0 bg-gradient-to-b from-green-950/80 via-green-950/45 to-green-950/70 transition-opacity duration-[1600ms] motion-reduce:transition-none ${lit ? 'opacity-60' : 'opacity-100'}`} />
    </div>
  );
}
