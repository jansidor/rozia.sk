'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { isNavActive, type NavItem } from '@/lib/crm/nav';

/**
 * Menu CRM. Na mobile jeden riadok, ktorý sa posúva prstom (nezaberá polovicu obrazovky),
 * s jemným prechodom na pravom okraji (naznačuje ďalšie položky); na počítači bežný riadok odkazov. Aktuálna stránka má aria-current a je zvýraznená.
 */
export function CrmNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname() ?? '';
  const ref = useRef<HTMLElement>(null);
  // Aktívna položka mimo obrazovky (napr. Nastavenia na úzkom mobile) sa posunie do zorného poľa.
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);
  return (
    <nav ref={ref} aria-label="Hlavné menu" className="[mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)] lg:[mask-image:none] -mx-4 w-[calc(100%+2rem)] overflow-x-auto overscroll-x-contain scroll-px-10 px-4 [scrollbar-width:none] lg:mx-0 lg:w-auto lg:overflow-visible lg:px-0">
      <ul className="flex w-max gap-1 whitespace-nowrap pr-8 lg:w-auto lg:pr-0 lg:flex-wrap lg:gap-x-2">
        {items.map((i) => {
          const active = isNavActive(pathname, i.href);
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={active ? 'page' : undefined}
                className={
                  'inline-flex min-h-11 items-center rounded-lg px-3 text-base font-medium ' +
                  (active ? 'bg-green-50 text-green-950 underline decoration-2 underline-offset-4' : 'text-green-700 hover:bg-green-50 hover:text-green-950')
                }
              >
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
