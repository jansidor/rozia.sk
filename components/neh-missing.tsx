import Link from '@/components/crm-link';
import { missingCount, type Missing } from '@/lib/crm/nehnutelnosti';

/** Čo portálu chýba, s odkazom na miesto, kde sa to dopĺňa. */
export function NehMissing({ id, m, isAdmin, inForm = false }: { id: string; m: Missing; isAdmin: boolean; inForm?: boolean }) {
  if (missingCount(m) === 0) return null;
  const link = 'font-semibold underline';
  return (
    <ul className="space-y-1">
      {m.ad.length > 0 && <li><Link href={`/crm/inzeraty/${id}/`} className={link}>Inzerát</Link>: {m.ad.join(', ')}</li>}
      {m.form.length > 0 && <li>{inForm ? <strong>Údaje nižšie</strong> : <Link href={`/crm/inzeraty/${id}/nehnutelnosti/`} className={link}>Údaje pre portál</Link>}: {m.form.join(', ')}</li>}
      {m.broker.length > 0 && <li>{isAdmin ? <><Link href="/crm/tim/" className={link}>Používatelia</Link> alebo <Link href="/crm/pobocky/" className={link}>Pobočky</Link></> : <><Link href="/crm/ucet/" className={link}>Môj účet</Link> (pobočku dopĺňa admin)</>}: {m.broker.join(', ')}</li>}
    </ul>
  );
}
