'use client';

import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, type ComponentProps } from 'react';

/**
 * Odkaz v CRM. Next.js predvolene vopred načíta každý odkaz, ktorý je na obrazovke (menu má 40+ položiek, zoznamy desiatky riadkov),
 * a každé také načítanie je volanie servera, ktoré vyžaduje overenie prihlásenia. Tu sa stránka načíta vopred až keď
 * kurzor, prst alebo fokus príde na odkaz (typicky 100–300 ms pred kliknutím), a len raz. Výslovné `prefetch` ostáva v platnosti.
 */
export default function CrmLink({ prefetch, href, onPointerEnter, onTouchStart, onFocus, ...rest }: ComponentProps<typeof NextLink>) {
  const router = useRouter();
  const warmed = useRef(false);
  const warm = () => {
    if (warmed.current || prefetch !== undefined || typeof href !== 'string' || !href.startsWith('/')) return;
    warmed.current = true;
    router.prefetch(href);
  };
  return (
    <NextLink
      href={href}
      prefetch={prefetch === undefined ? false : prefetch}
      onPointerEnter={(e) => { onPointerEnter?.(e); warm(); }}
      onTouchStart={(e) => { onTouchStart?.(e); warm(); }}
      onFocus={(e) => { onFocus?.(e); warm(); }}
      {...rest}
    />
  );
}
