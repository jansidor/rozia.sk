/** CRM má Referrer-Policy: same-origin (nie no-referrer, ten dáva pri formulári `Origin: null`); pre istotu, ak príde `Origin: null`, rozhodne Sec-Fetch-Site alebo hlavička Referer. Neplatná hodnota nikdy nevyhodí výnimku. */
export function isSameOrigin(request: Request): boolean {
  const host = (v: string | null) => { try { return v ? new URL(v).host : null; } catch { return null; } };
  const mine = host(request.url);
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null') return host(origin) === mine;
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  return host(request.headers.get('referer')) === mine;
}
