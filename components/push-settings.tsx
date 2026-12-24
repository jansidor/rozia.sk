'use client';

import { useEffect, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { removePushSubscription, savePushSubscription, sendTestPush, setPushKinds } from '@/app/crm/actions';

export interface PushSub { endpoint: string; on_lead: boolean; on_match: boolean; on_morning: boolean; on_dm: boolean; on_announce: boolean; on_chat: boolean }

/** VAPID verejný kľúč (base64url) → bajty pre pushManager.subscribe. */
function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type Support = 'checking' | 'ok' | 'no' | 'ios-install';

/**
 * Upozornenia do telefónu: zapnutie na tomto zariadení, výber druhov, skúška, vypnutie.
 * Service worker (/rozia-push-sw.js) len zobrazí upozornenie, nič neukladá do cache.
 */
export function PushSettings({ publicKey, subs }: { publicKey: string | null; subs: PushSub[] }) {
  const [support, setSupport] = useState<Support>('checking');
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [lead, setLead] = useState(true);
  const [match, setMatch] = useState(true);
  const [morning, setMorning] = useState(true);
  const [dm, setDm] = useState(true);
  const [announce, setAnnounce] = useState(true);
  const [chat, setChat] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      setSupport(ios && !standalone ? 'ios-install' : 'no');
      return;
    }
    setSupport('ok');
    navigator.serviceWorker.getRegistration('/crm/').then(async (reg) => {
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) return;
      setEndpoint(sub.endpoint);
      const mine = subs.find((s) => s.endpoint === sub.endpoint);
      if (mine) { setLead(mine.on_lead); setMatch(mine.on_match); setMorning(mine.on_morning); setDm(mine.on_dm); setAnnounce(mine.on_announce); setChat(mine.on_chat); }
    }).catch(() => undefined);
  }, [subs]);

  const say = (ok: boolean, text: string) => setMsg({ ok, text });

  const enable = () => start(async () => {
    try {
      if (!publicKey) return say(false, 'Upozornenia ešte nie sú na serveri nastavené.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return say(false, 'Upozornenia sú v prehliadači zakázané. Povoľte ich v nastaveniach prehliadača alebo telefónu.');
      const reg = await navigator.serviceWorker.register('/rozia-push-sw.js', { scope: '/crm/' });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const res = await savePushSubscription(sub.toJSON());
      if (!res.ok) { await sub.unsubscribe(); return say(false, res.error); }
      setEndpoint(sub.endpoint);
      say(true, 'Upozornenia sú zapnuté na tomto zariadení.');
    } catch {
      say(false, 'Upozornenia sa nepodarilo zapnúť. Skúste to znova.');
    }
  });

  const disable = () => start(async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/crm/');
      const sub = await reg?.pushManager.getSubscription();
      const ep = sub?.endpoint ?? endpoint;
      if (ep) await removePushSubscription(ep);
      await sub?.unsubscribe();
      setEndpoint(null);
      say(true, 'Upozornenia sú na tomto zariadení vypnuté.');
    } catch {
      say(false, 'Upozornenia sa nepodarilo vypnúť. Skúste to znova.');
    }
  });

  const kinds = (n: { lead?: boolean; match?: boolean; morning?: boolean; dm?: boolean; announce?: boolean; chat?: boolean }) => start(async () => {
    if (!endpoint) return;
    const v = { lead, match, morning, dm, announce, chat, ...n };
    setLead(v.lead); setMatch(v.match); setMorning(v.morning); setDm(v.dm); setAnnounce(v.announce); setChat(v.chat);
    const res = await setPushKinds(endpoint, v.lead, v.match, v.morning, v.dm, v.announce, v.chat);
    if (!res.ok) say(false, res.error);
  });

  const test = () => start(async () => {
    const res = await sendTestPush();
    say(res.ok, res.ok ? 'Skúšobné upozornenie je na ceste.' : res.error);
  });

  return (
    <section className="rounded-2xl border border-subtle bg-white p-5 shadow-card md:col-span-2" aria-labelledby="push">
      <h2 id="push" className="text-xl font-semibold">Upozornenia do telefónu</h2>
      <p className="mt-1 text-muted">
        Nový dopyt z webu, nová ponuka, ktorá sa hodí vášmu klientovi, ráno jeden prehľad dňa (len keď niečo máte), súkromné správy a oznamy vám prídu ako upozornenie. Upozornenie neobsahuje meno ani kontakt klienta ani text správy,
        len druh udalosti a počty. Zapínate si ich sami, na každom zariadení zvlášť, a môžete ich kedykoľvek vypnúť.
      </p>
      {!publicKey ? (
        <p className="mt-3 text-muted">Upozornenia ešte nie sú na serveri zapnuté. Zapne ich správca systému.</p>
      ) : support === 'ios-install' ? (
        <p className="mt-3">Na iPhone fungujú upozornenia len v aplikácii pridanej na plochu: v Safari zvoľte Zdieľať, potom Pridať na plochu, a túto stránku otvorte odtiaľ.</p>
      ) : support === 'no' ? (
        <p className="mt-3 text-muted">Tento prehliadač upozornenia nepodporuje. Skúste Chrome, Edge, Firefox alebo Safari na iPhone (aplikácia na ploche).</p>
      ) : support === 'ok' && (
        <div className="mt-4 space-y-4">
          {endpoint ? (
            <>
              <fieldset className="space-y-2">
                <legend className="mb-1.5 text-base font-medium">Čo chcem dostávať na tomto zariadení</legend>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={lead} disabled={pending} onChange={(e) => kinds({ lead: e.target.checked })} className="size-5 shrink-0" />
                  Nový dopyt z webu (len správcovia)
                </label>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={match} disabled={pending} onChange={(e) => kinds({ match: e.target.checked })} className="size-5 shrink-0" />
                  Nová ponuka, ktorá sa hodí môjmu klientovi
                </label>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={morning} disabled={pending} onChange={(e) => kinds({ morning: e.target.checked })} className="size-5 shrink-0" />
                  Ranný prehľad: úlohy, lehoty a dopyty na dnes (len ak niečo máte)
                </label>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={dm} disabled={pending} onChange={(e) => kinds({ dm: e.target.checked })} className="size-5 shrink-0" />
                  Súkromná správa od kolegu (bez textu správy)
                </label>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={announce} disabled={pending} onChange={(e) => kinds({ announce: e.target.checked })} className="size-5 shrink-0" />
                  Nový oznam od manažéra
                </label>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={chat} disabled={pending} onChange={(e) => kinds({ chat: e.target.checked })} className="size-5 shrink-0" />
                  Nové správy v spoločnom chate (môže byť časté)
                </label>
              </fieldset>
              <div className="flex flex-wrap gap-3">
                <Button type="button" variant="secondary" disabled={pending} onClick={test}>Poslať skúšobné upozornenie</Button>
                <Button type="button" variant="quiet" disabled={pending} onClick={disable}>Vypnúť na tomto zariadení</Button>
              </div>
            </>
          ) : (
            <Button type="button" disabled={pending} onClick={enable}>Zapnúť upozornenia na tomto zariadení</Button>
          )}
          {subs.length > 0 && <p className="text-base text-muted">Zariadení s upozorneniami: {subs.length}.</p>}
        </div>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-3 ${msg.ok ? 'text-green-700' : 'text-danger'}`}>{msg.text}</p>}
    </section>
  );
}
