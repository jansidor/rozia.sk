import { handleRetention } from '@/lib/cron';
import { cronReporter } from '@/lib/crm/cron-log';
import { sendDeadlineDigests } from '@/lib/crm/deadline-mail';
import { sendMorningDiscord } from '@/lib/crm/discord-morning';
import { sendMorningPushes } from '@/lib/crm/morning';
import { todayBratislava } from '@/lib/crm/tasks';

/** Ranný prehľad do telefónu a denné upozornenie maklérov na lehoty náborov (Vercel Cron, vercel.json). Rovnaké overenie ako denná údržba (CRON_SECRET). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  return handleRetention(request, {
    report: cronReporter('/api/cron/deadlines'),
    secret: configured ? (process.env.CRON_SECRET ?? '') : '',
    failure: 'deadline_digest_failed',
    run: async () => {
      const today = todayBratislava();
      // Najprv ranný push do telefónu; kto ho dostal, e-mail s lehotami už nedostane (nie dvakrát to isté). Chyba pushu e-mail nezastaví.
      const push = await sendMorningPushes(today).catch(() => ({ brokers: 0, sent: 0, notified: new Set<string>() }));
      const mail = await sendDeadlineDigests(today, push.notified);
      const discord = await sendMorningDiscord(today).catch(() => ({ posted: false }));
      return { ...mail, discord_posted: discord.posted, push_brokers: push.brokers, push_sent: push.sent };
    },
  });
}
