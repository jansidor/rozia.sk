import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '../globals.css';

/** Verejná stránka stavu obchodu pre klienta. Vlastný koreňový layout bez hlavičky a päty webu, neindexuje sa. */
export const metadata: Metadata = {
  title: { default: 'Stav obchodu | Rozia', template: '%s | Rozia' },
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};
export const viewport: Viewport = { themeColor: '#16226b', width: 'device-width', initialScale: 1 };

export default function StavRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="sk">
      <body className="min-h-dvh bg-surface text-green-950">{children}</body>
    </html>
  );
}
