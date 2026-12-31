'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { buildDraft, draftKey, DRAFT_PREFIX, isDraftKeyOf, isSettled, isStorable, markLost, parseDraft, shouldOffer, type Draft, type PageState, type DraftValues } from '@/lib/crm/form-draft';
import { announceSubmitCancelled } from '@/components/double-submit-guard';

const OFFLINE = 'Bez pripojenia sa formulár neuloží. Údaje ostali vo formulári, skúste to znova, keď sa pripojíte.';

const pageState = (): PageState => {
  const q = new URLSearchParams(location.search);
  return { path: location.pathname, failed: q.has('chyba'), ok: q.has('ok') };
};

function collect(form: HTMLFormElement): DraftValues {
  const out: DraftValues = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue;
    if (!isStorable(el.name, el.type, el.dataset.noDraft !== undefined)) continue;
    const checkable = el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox');
    if (checkable && !el.checked) continue;
    (out[el.name] ??= []).push(el.value);
  }
  return out;
}

function apply(form: HTMLFormElement, values: DraftValues) {
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue;
    if (!isStorable(el.name, el.type, el.dataset.noDraft !== undefined)) continue;
    const v = values[el.name];
    if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
      el.checked = v?.includes(el.value) ?? false;
    } else {
      const idx = Array.from(form.elements).filter((x) => (x as HTMLInputElement).name === el.name).indexOf(el);
      el.value = v?.[idx] ?? v?.[0] ?? '';
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/**
 * Vložte dovnútra `<form>`: priebežne ukladá rozpísané údaje (bez citlivých polí) do prehliadača tohto používateľa,
 * po obnovení stránky alebo návrate ponúkne obnovenie, pri výpadku siete formulár neodošle a údaje nechá na mieste.
 * Po úspešnom uložení koncept zmizne (po odoslaní bez chyby sa pri ďalšom otvorení zahodí).
 */
export function FormDraft({ userId, formId }: { userId: string; formId: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [offer, setOffer] = useState<Draft | null>(null);
  const [notice, setNotice] = useState('');
  const key = draftKey(userId, formId);

  useEffect(() => {
    const form = marker.current?.closest('form');
    if (!form) return;
    const now = Date.now();
    let dirty = false;
    let submitting = false;

    // Zmaž prošlé koncepty a koncepty iných používateľov (spoločný počítač).
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(DRAFT_PREFIX)) continue;
      if (!isDraftKeyOf(k, userId) || !parseDraft(localStorage.getItem(k), now)) localStorage.removeItem(k);
    }

    const stored = parseDraft(localStorage.getItem(key), now);
    if (stored) {
      if (shouldOffer(stored, pageState())) setOffer(stored);
      else localStorage.removeItem(key);
    }

    const save = () => {
      dirty = true;
      const d = buildDraft(collect(form), Date.now());
      try {
        if (d) localStorage.setItem(key, JSON.stringify(d));
        else localStorage.removeItem(key);
      } catch { /* plné úložisko alebo súkromný režim: formulár funguje aj bez konceptu */ }
    };
    const onSubmit = (e: Event) => {
      if (!navigator.onLine) {
        e.preventDefault();
        e.stopPropagation();
        announceSubmitCancelled(form);
        setNotice(OFFLINE);
        return;
      }
      submitting = true;
      const d = buildDraft(collect(form), Date.now(), Date.now(), location.pathname);
      try { if (d) localStorage.setItem(key, JSON.stringify(d)); } catch { /* bez konceptu */ }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty && !submitting) { e.preventDefault(); e.returnValue = ''; }
    };
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) submitting = false; };
    const onOnline = () => setNotice('');

    form.addEventListener('input', save);
    form.addEventListener('change', save);
    form.addEventListener('submit', onSubmit, true);
    window.addEventListener('beforeunload', onLeave);
    window.addEventListener('pageshow', onShow);
    window.addEventListener('online', onOnline);
    return () => {
      form.removeEventListener('input', save);
      form.removeEventListener('change', save);
      form.removeEventListener('submit', onSubmit, true);
      window.removeEventListener('beforeunload', onLeave);
      window.removeEventListener('pageshow', onShow);
      window.removeEventListener('online', onOnline);
    };
  }, [key, userId]);

  const restore = () => {
    const form = marker.current?.closest('form');
    if (form && offer) apply(form, offer.values);
    if (offer) localStorage.setItem(key, JSON.stringify({ ...offer, at: Date.now(), submittedAt: undefined }));
    setOffer(null);
  };
  const discard = () => { localStorage.removeItem(key); setOffer(null); };

  return (
    <span ref={marker} className="contents">
      {offer && (
        <div role="region" aria-label="Rozpísané údaje" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-info-bg p-3 text-info">
          <span className="min-w-0 flex-1">
            {offer.submittedAt ? 'Uloženie sa nepodarilo. ' : ''}Máte rozpísané údaje z {new Date(offer.at).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}. Citlivé údaje (doklady, rodné číslo) sa neukladajú.
          </span>
          <button type="button" onClick={restore} className="min-h-11 rounded-lg bg-green-950 px-4 font-semibold text-white">Obnoviť</button>
          <button type="button" onClick={discard} className="min-h-11 rounded-lg border border-subtle bg-white px-4 font-medium text-green-950">Zahodiť</button>
        </div>
      )}
      {notice && <p role="alert" className="mb-4 rounded-xl border border-danger bg-danger-bg px-4 py-3 text-base font-medium text-danger">{notice}</p>}
    </span>
  );
}

/** Do layoutu CRM: po úspešnom uložení (stránka bez chyby) zmaže odoslané koncepty. */
export function DraftSweeper() {
  const pathname = usePathname();
  useEffect(() => {
    const now = Date.now();
    const page = pageState();
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(DRAFT_PREFIX)) continue;
      const d = parseDraft(localStorage.getItem(k), now);
      if (!d || isSettled(d, page)) localStorage.removeItem(k);
    }
  }, [pathname]);
  return null;
}

/** Na prihlasovaciu stránku: koncepty odoslané tesne pred vypršaním relácie sa po prihlásení ponúknu na obnovu. */
export function DraftLostMarker() {
  useEffect(() => {
    const now = Date.now();
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(DRAFT_PREFIX)) continue;
      const m = markLost(localStorage.getItem(k), now);
      if (m) localStorage.setItem(k, m);
    }
  }, []);
  return null;
}

/** Zmaže všetky koncepty tohto prehliadača. Volá sa pri odhlásení. */
export function clearAllDrafts() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(DRAFT_PREFIX)) localStorage.removeItem(k);
}
