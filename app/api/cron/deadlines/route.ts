import { handleRetention } from '@/lib/cron';
import { sendDeadlineDigests } from '@/lib/crm/deadline-mail';
import { todayBratislava } from '@/lib/crm/tasks';

/** Denné upozornenie maklérov na lehoty náborov (Vercel Cron, vercel.json). Rovnaké overenie ako denná údržba (CRON_SECRET). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  return handleRetention(request, {
    secret: configured ? (process.env.CRON_SECRET ?? '') : '',
    failure: 'deadline_digest_failed',
    run: async () => sendDeadlineDigests(todayBratislava()),
  });
}
