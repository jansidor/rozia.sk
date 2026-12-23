/**
 * NB Akadémia je externý projekt (Moodle) na vlastnej adrese. Adresu dáva `ROZIA_ACADEMY_URL` (len server, https),
 * aby sa nehádala v kóde. Rovnaký pôvod povoľuje CSP (frame-src) pre vloženie do okna CRM.
 */
export function academyUrl(raw: string | undefined = process.env.ROZIA_ACADEMY_URL): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}
