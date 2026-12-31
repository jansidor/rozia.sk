import { handleRetention } from '@/lib/cron';
import { cronReporter } from '@/lib/crm/cron-log';
import { syncAll } from '@/lib/crm/google-sync';

/** Denné dorovnanie Google kalendárov maklérov (Vercel Cron). Rovnaké overenie ako ostatné cron úlohy (CRON_SECRET). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  return handleRetention(request, {
    report: cronReporter('/api/cron/google-calendar'), secret: configured ? (process.env.CRON_SECRET ?? '') : '', failure: 'google_calendar_sync_failed', run: syncAll });
}
