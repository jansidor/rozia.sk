import type { NextConfig } from 'next';

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : null;

const config: NextConfig = {
  trailingSlash: true,
  // Odhad ceny robí nacenime.sk; Rozia nemá vlastný odhad.
  async redirects() {
    return [{ source: '/predat-nehnutelnost/ocenenie/', destination: 'https://nacenime.sk/', permanent: true }];
  },
  poweredByHeader: false,
  // CRM sa nesmie vkladať do cudzích stránok (clickjacking na tlačidlá „Vziať si“, „Prideliť“) a neposiela adresu ďalej
  async headers() {
    return [{
      // Celý web: prehliadač nehádá typ súboru a cudzím webom posiela len doménu, nie celú adresu (napr. s filtrami).
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        // Web nepotrebuje kameru, mikrofón, polohu ani platby; vložené skripty tretích strán ich tak nedostanú.
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
        // Základná CSP bez obmedzenia skriptov (tie zatiaľ nechávame, web má inline skript súhlasu a JSON-LD):
        // žiadne <base> na cudziu doménu, žiadne pluginy, formuláre len na vlastnú doménu, vkladanie len do vlastných stránok.
        { key: 'Content-Security-Policy', value: "base-uri 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'self'" },
      ],
    }, {
      // Neskoršie pravidlo prepíše rovnakú hlavičku. CRM posiela adresu ďalej len sebe (same-origin): pri no-referrer prehliadač pri klasickom
      // odoslaní formulára (pred načítaním skriptov) posiela `Origin: null` a Next také server akcie odmietne („Invalid Server Actions request“).
      source: '/crm/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Content-Security-Policy', value: "base-uri 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'none'" },
      ],
    }, {
      // Mikrofón len na pracovnom liste (hlasový záznam náboru); inde ostáva zakázaný.
      source: '/crm/nabory/:id/pracovny-list/',
      headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()' }],
    }, {
      // Nový nábor z hlasu.
      source: '/crm/nabory/novy/',
      headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()' }],
    }];
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: supabaseHost
      ? [{ protocol: 'https', hostname: supabaseHost, pathname: '/storage/v1/object/public/**' }]
      : [],
  },
};

export default config;
