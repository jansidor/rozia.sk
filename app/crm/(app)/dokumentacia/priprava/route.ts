import { requireStaff } from '@/lib/crm/session';
import { isSameOrigin } from '@/lib/crm/same-origin';
import { signedUploadUrl } from '@/lib/crm/service';
import { keyRing } from '@/lib/crm/file-crypto';
import { BROKER_KINDS, MANDATE_FILE_BUCKET, MAX_FILE_BYTES, fileExtFromName, isFileKind, mandateFilePath } from '@/lib/crm/legal';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Krok 1 nahrania do 20 MB: po kontrole roly, náboru, druhu a veľkosti vráti jednorazový odkaz, ktorým prehliadač nahrá súbor priamo do
 * súkromného úložiska (cez Vercel by prešlo len 4,5 MB). Súbor sa do dokumentácie zaradí až v kroku 2 (/nahrat/), ktorý ho znovu skontroluje
 * podľa obsahu a zapíše cez register_mandate_file.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ chyba: 'Neplatná požiadavka.' }, 403);
  const { supa } = await requireStaff('broker', 'admin');
  const body = (await request.json().catch(() => null)) as { mandate?: unknown; kind?: unknown; name?: unknown; size?: unknown } | null;
  const mandate = typeof body?.mandate === 'string' ? body.mandate : '';
  const kind = body?.kind;
  const name = typeof body?.name === 'string' ? body.name : '';
  const size = typeof body?.size === 'number' ? body.size : 0;
  if (!UUID.test(mandate) || !isFileKind(kind) || !BROKER_KINDS.includes(kind)) return json({ chyba: 'Neplatný druh dokumentu.' }, 400);
  if (!Number.isFinite(size) || size < 1) return json({ chyba: 'Vyberte súbor.' }, 400);
  if (size > MAX_FILE_BYTES) return json({ chyba: 'Súbor je väčší ako 20 MB.' }, 413);
  const ext = fileExtFromName(name);
  if (!ext) return json({ chyba: 'Nahrať sa dá len PDF, Word (.docx), JPG alebo PNG.' }, 415);
  // Nábor musí maklér vidieť (RLS) a musí byť otvorený; konečnú kontrolu robí register_mandate_file.
  const { data: m } = await supa.from('mandates').select('id, status, anonymized_at').eq('id', mandate).maybeSingle();
  if (!m || m.anonymized_at) return json({ chyba: 'Nábor neexistuje.' }, 404);
  if (m.status !== 'aktivny' && m.status !== 'predany') return json({ chyba: 'Nábor nie je aktívny.' }, 409);
  // Zapnuté šifrovanie: súbor sa najprv nahrá do tmp/, server ho v kroku 2 zašifruje pod konečnú cestu a tmp/ zmaže. Chybný kľúč = chyba, nie ticho bez šifrovania.
  let encrypt: boolean;
  try { encrypt = keyRing().current !== null; } catch { return json({ chyba: 'Šifrovanie dokumentov je nesprávne nastavené. Kontaktujte správcu.' }, 500); }
  const path = `${encrypt ? 'tmp/' : ''}${mandateFilePath(mandate, crypto.randomUUID(), ext)}`;
  const url = await signedUploadUrl(MANDATE_FILE_BUCKET, path);
  if (!url) return json({ chyba: 'Úložisko nie je dostupné. Skúste to neskôr.' }, 502);
  return json({ path, url });
}
