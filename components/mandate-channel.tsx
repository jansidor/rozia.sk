import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import { dateTime } from '@/components/crm-ui';
import { postMandateMessage } from '@/app/crm/actions';
import { authorLabel, type Channel, type ChannelMessage } from '@/lib/crm/channels';

/** Jedno vlákno správ pri obchodnom prípade. Správy sú interné; druhá strana dostane upozornenie v Notifikáciách. */
export function MandateChannel({ mandateId, channel, title, hint, messages, back }: {
  mandateId: string; channel: Channel; title: string; hint: string; messages: ChannelMessage[]; back: string;
}) {
  const id = `ch-${channel}`;
  return (
    <section className="mb-6 rounded-2xl border border-subtle bg-white p-4 shadow-card" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="text-lg font-semibold">{title}</h2>
      <p className="text-base text-muted">{hint}</p>
      <form action={postMandateMessage} className="mt-3 space-y-3">
        <input type="hidden" name="id" value={mandateId} />
        <input type="hidden" name="channel" value={channel} />
        <input type="hidden" name="back" value={back} />
        <label htmlFor={`${id}-body`} className="block text-base font-medium">Nová správa</label>
        <textarea id={`${id}-body`} name="body" rows={3} required maxLength={2000} className={inputStyles} />
        <Button type="submit" variant="secondary">Odoslať</Button>
      </form>
      {messages.length === 0 ? <p className="mt-4 text-muted">Zatiaľ žiadne správy.</p> : (
        <ul className="mt-4 space-y-2">
          {messages.map((m) => (
            <li key={m.id} className={'rounded-xl px-3 py-2 ' + (m.mine ? 'bg-surface' : 'bg-info-bg')}>
              <span className="block text-base text-muted">{authorLabel(m)} · {dateTime(m.created_at)}</span>
              <span className="whitespace-pre-wrap">{m.body}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
