#!/usr/bin/env node
// Správa kľúča na šifrovanie dokumentov (ROZIA_FILE_KEY). Kľúč sa nikdy nevypisuje do konzoly ani logov okrem príkazu generate.
//   node scripts/file-key.mjs generate [id]      vygeneruje nový kľúč (uložte ho do správcu hesiel) a jeho odtlačok
//   node scripts/file-key.mjs verify             vypýta kľúč (skryté), vypíše odtlačok a overí šifrovanie/dešifrovanie: skúška zálohy
//   node scripts/file-key.mjs rewrap [--apply --yes-staging | --apply --yes-production <ref>]   prebalenie kľúčov súborov na nový kľúč (rotácia)
// Pre rewrap: ROZIA_FILE_KEY (nový), ROZIA_FILE_KEY_OLD (staré), NEXT_PUBLIC_SUPABASE_URL a SUPABASE_SERVICE_ROLE_KEY v prostredí. Predvolene dry-run.
import { createClient } from '@supabase/supabase-js';
import { generateKey, keyFingerprint, keyRing, rewrapMeta, selfTest } from '../lib/crm/file-crypto.ts';

const [cmd, ...rest] = process.argv.slice(2);
const fail = (m) => { console.error(m); process.exit(2); };

function readHidden(prompt) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) { let d = ''; process.stdin.on('data', (c) => (d += c)); process.stdin.on('end', () => resolve(d.trim())); return; }
    process.stdout.write(prompt);
    process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
    let buf = '';
    process.stdin.on('data', (c) => {
      for (const ch of c) {
        if (ch === '\r' || ch === '\n') { process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n'); return resolve(buf.trim()); }
        if (ch === '\u0003') process.exit(130);
        if (ch === '\u007f') buf = buf.slice(0, -1); else buf += ch;
      }
    });
  });
}

if (cmd === 'generate') {
  const key = generateKey(rest[0] || 'k1');
  console.log('Kľúč (uložte ho TERAZ do správcu hesiel a offline kópiu, potom ho nastavte vo Verceli ako ROZIA_FILE_KEY, typ Sensitive):\n');
  console.log(`  ${key}\n`);
  console.log(`Odtlačok: ${keyFingerprint(key)}  (zapíšte si ho; slúži na skúšku zálohy, nie je to tajomstvo)`);
} else if (cmd === 'verify') {
  const key = await readHidden('Vložte kľúč zo zálohy (nezobrazí sa): ');
  let ring;
  try { ring = keyRing({ ROZIA_FILE_KEY: key }); } catch (e) { fail(`Kľúč má zlý tvar: ${e.message}`); }
  if (!ring.current) fail('Prázdny kľúč.');
  console.log(`Odtlačok: ${keyFingerprint(key)}`);
  try { selfTest(ring); console.log('Skúška šifrovania a dešifrovania: OK. Ak sa odtlačok zhoduje s tým pri generovaní, záloha je správna.'); } catch { fail('Skúška zlyhala.'); }
} else if (cmd === 'rewrap') {
  const apply = rest.includes('--apply');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const svc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !svc) fail('Chýba NEXT_PUBLIC_SUPABASE_URL alebo SUPABASE_SERVICE_ROLE_KEY.');
  const ring = keyRing(process.env);
  if (!ring.current) fail('Chýba ROZIA_FILE_KEY (nový kľúč).');
  if (apply) {
    const prod = rest.indexOf('--yes-production');
    const ref = prod >= 0 ? rest[prod + 1] : '';
    if (!rest.includes('--yes-staging') && !(ref && url.includes(ref))) fail('Zápis vyžaduje --yes-staging alebo --yes-production <ref projektu zhodný s URL>.');
    if (rest.includes('--yes-staging') && !url.includes('txvngxoxmouficfdsnku')) fail('--yes-staging sedí len na staging projekt.');
  }
  const db = createClient(url, svc, { auth: { persistSession: false } });
  const { data, error } = await db.from('mandate_files').select('id, storage_path, enc_key_id, enc_wrapped_dek, enc_iv').not('enc_key_id', 'is', null).neq('enc_key_id', ring.current.id);
  if (error) fail('Čítanie zlyhalo.');
  console.log(`${data.length} súborov má starší kľúč${apply ? '' : ' (dry-run, nič sa nezapíše)'}.`);
  let ok = 0;
  for (const r of data) {
    const next = rewrapMeta({ keyId: r.enc_key_id, wrappedDek: r.enc_wrapped_dek, iv: r.enc_iv }, r.storage_path, ring);
    if (!apply) continue;
    const { error: e } = await db.rpc('rewrap_mandate_file', { p_id: r.id, p_old_key: r.enc_key_id, p_key_id: next.keyId, p_wrapped: next.wrappedDek });
    if (e) console.error(`zlyhalo ${r.id}`); else ok++;
  }
  if (apply) console.log(`Prebalených: ${ok}/${data.length}.`);
} else fail('Použitie: generate [id] | verify | rewrap [--apply ...]');
