import type { NextConfig } from 'next';

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : null;

const config: NextConfig = {
  trailingSlash: true,
  poweredByHeader: false,
  // CRM sa nesmie vkladať do cudzích stránok (clickjacking na tlačidlá „Vziať si“, „Prideliť“) a neposiela adresu ďalej
  async headers() {
    return [{
      // Celý web: prehliadač nehádá typ súboru a cudzím webom posiela len doménu, nie celú adresu (napr. s filtrami).
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      ],
    }, {
      // Neskoršie pravidlo prepíše rovnakú hlavičku (Referrer-Policy pre CRM ostáva no-referrer).
      source: '/crm/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ],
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
