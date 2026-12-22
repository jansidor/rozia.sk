import { Clock } from 'lucide-react';
import { waitInfo } from '@/lib/crm/waiting';

const CLS = { ok: 'bg-surface text-muted', warn: 'bg-warning-bg text-warning', late: 'bg-danger-bg text-danger font-semibold' } as const;

/** Značka „čaká N min / h“ pri dopyte, ktorý ešte nemá makléra. Farba rastie s časom. */
export function WaitBadge({ since }: { since: string | null | undefined }) {
  const w = waitInfo(since, new Date());
  if (!w) return null;
  return (
    <span className={`tabular inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-base ${CLS[w.level]}`}>
      <Clock aria-hidden className="size-4" />{w.label}
    </span>
  );
}
