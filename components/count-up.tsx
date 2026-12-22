'use client';
import { useEffect, useRef, useState } from 'react';

/** Číslo, ktoré sa po načítaní plynule dorovná na hodnotu (~700 ms). Bez JavaScriptu alebo pri „obmedziť pohyb“ ukáže hneď konečnú hodnotu. */
export function CountUp({ value }: { value: number }) {
  const [n, setN] = useState(value);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || value === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    done.current = true;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 700);
      setN(Math.round(value * (1 - Math.pow(1 - p, 4))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setN(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular">{n}</span>;
}
