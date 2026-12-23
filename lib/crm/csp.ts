/**
 * Content-Security-Policy pre CRM (/crm/…). Skripty len z vlastnej domény s jednorazovým nonce (Next.js ho dá svojim skriptom,
 * keď ho nájde v hlavičke požiadavky; proxy.ts), takže vložený cudzí skript (XSS) sa nespustí. Štýly inline povolené (Next/Tailwind).
 * 'wasm-unsafe-eval': čítanie LV (pdf.js cez unpdf) môže použiť WebAssembly. Supabase sa volá zo servera; prehliadač ho potrebuje len na obrázky z verejného úložiska
 * a na priame nahratie dokumentov do súkromného úložiska (connect-src, odkaz vydáva server).
 */
export function crmCsp(nonce: string, opts: { supabaseUrl?: string | undefined; academyUrl?: string | undefined; dev?: boolean } = {}): string {
  const supa = opts.supabaseUrl ? safeOrigin(opts.supabaseUrl) : null;
  const academy = opts.academyUrl ? safeOrigin(opts.academyUrl) : null;
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'wasm-unsafe-eval'", ...(opts.dev ? ["'unsafe-eval'"] : [])]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:', ...(supa ? [supa] : [])]],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', ["'self'", ...(supa ? [supa] : []), ...(opts.dev ? ['ws:'] : [])]],
    ['frame-src', academy ? [academy] : ["'none'"]],
    ['worker-src', ["'self'", 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(' ')}`).join('; ') + (opts.dev ? '' : '; upgrade-insecure-requests');
}

function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** Náhodný nonce (base64, 128 bitov) pre každú požiadavku. */
export function makeNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
