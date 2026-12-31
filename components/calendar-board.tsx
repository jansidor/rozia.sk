'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from '@/components/crm-link';
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { deleteEvent, saveEvent } from '@/app/crm/actions';
import { Button } from '@/components/ui/button';
import { inputStyles } from '@/components/ui/field';
import {
  CATEGORY_META, EVENT_CATEGORIES, FILTER_ORDER, dayName, itemsOn, shortDate,
  type CalItem, type CalView, type DayCell, type EventCategory, type ItemCategory,
} from '@/lib/crm/calendar';

const WEEKDAYS = ['po', 'ut', 'st', 'št', 'pi', 'so', 'ne'];
const ACCENT: Record<ItemCategory, string> = {
  work: 'accent-[#2a3fa8]', private: 'accent-[#7c5ce0]', vacation: 'accent-[#2e9d6a]', other: 'accent-[#7a84a0]', viewing: 'accent-[#e8712b]', task: 'accent-[#6fa8ff]', deadline: 'accent-[#f0a020]',
};
const VIEWS: { v: CalView; label: string }[] = [{ v: 'mesiac', label: 'Mesiac' }, { v: 'tyzden', label: 'Týždeň' }, { v: 'zoznam', label: 'Zoznam' }];

export interface MiniDay extends DayCell { href: string }
export interface BoardProps {
  view: CalView;
  items: CalItem[];
  days: DayCell[];
  today: string;
  title: string;
  prevHref: string; nextHref: string; todayHref: string;
  viewHrefs: Record<CalView, string>;
  mini: { label: string; prevHref: string; nextHref: string; days: MiniDay[]; selected: string };
  defaultDate: string;
  back: { v: CalView; m: string; d: string };
  weekPrefix: string;
  preset?: ViewingPreset | null;
}

/** Predvyplnená obhliadka z detailu klienta alebo náboru (?obhliadka=1). */
export interface ViewingPreset { clientId: string | null; clientName: string | null; mandateId: string | null; mandateTitle: string | null }
type FormState = { item: CalItem | null; date: string; preset?: ViewingPreset | null } | null;

export function CalendarBoard(p: BoardProps) {
  const [hidden, setHidden] = useState<Set<ItemCategory>>(new Set());
  const [form, setForm] = useState<FormState>(p.preset ? { item: null, date: p.defaultDate, preset: p.preset } : null);
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (form && dlg.current && !dlg.current.open) dlg.current.showModal(); }, [form]);

  const shown = p.items.filter((i) => !hidden.has(i.cat));
  const allOn = hidden.size === 0;
  const toggle = (c: ItemCategory) => setHidden((h) => { const n = new Set(h); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const openNew = (date: string) => setForm({ item: null, date });
  const openEdit = (item: CalItem) => setForm({ item, date: item.start });

  const filters = (
    <fieldset>
      <legend className="mb-2 font-semibold">Filter udalostí</legend>
      <div className="space-y-1">
        <FilterRow label="Zobraziť všetko" checked={allOn} onChange={() => setHidden(allOn ? new Set(FILTER_ORDER) : new Set())} accent="accent-[#16226b]" />
        {FILTER_ORDER.map((c) => <FilterRow key={c} label={CATEGORY_META[c].label} checked={!hidden.has(c)} onChange={() => toggle(c)} accent={ACCENT[c]} />)}
      </div>
    </fieldset>
  );

  const chip = (i: CalItem, wrap = false) => {
    const meta = CATEGORY_META[i.cat];
    const cls = `block w-full ${wrap ? 'break-words' : 'truncate'} rounded-md px-1.5 py-0.5 text-left font-medium ${i.overdue ? 'bg-danger-bg text-danger' : meta.chip} ${i.done ? 'line-through opacity-70' : ''}`;
    const label = `${i.time ? `${i.time} ` : ''}${i.title}${i.owner ? ` (${i.owner})` : ''}`;
    const tip = `${meta.label}: ${i.title}${i.owner ? `, ${i.owner}` : ''}`;
    if (i.eventId) return <button type="button" onClick={() => openEdit(i)} className={`${cls} hover:brightness-95`} title={tip}>{label}</button>;
    if (i.href) return <Link href={i.href} className={`${cls} hover:brightness-95`} title={tip}>{label}</Link>;
    return <span className={cls} title={tip}>{label}</span>;
  };

  const dayList = (days: DayCell[], showEmpty: boolean): ReactNode => {
    const rows = days.filter((d) => d.inMonth && (showEmpty || itemsOn(shown, d.date).length > 0));
    if (rows.length === 0) return <p className="rounded-2xl border border-subtle bg-white p-4 text-muted shadow-card">V tomto období nemáte žiadne udalosti.</p>;
    return (
      <ul className="space-y-2">
        {rows.map((d) => {
          const list = itemsOn(shown, d.date);
          return (
            <li key={d.date} className={`rounded-2xl border p-3 shadow-card ${d.isToday ? 'border-green-500 bg-green-50' : 'border-subtle bg-white'}`}>
              <p className="flex items-center justify-between font-semibold">
                <span>{dayName(d.date)} {shortDate(d.date)}{d.isToday ? ' · dnes' : ''}</span>
                <button type="button" onClick={() => openNew(d.date)} className="inline-flex size-11 items-center justify-center rounded-xl text-green-700 hover:bg-green-50" aria-label={`Pridať udalosť na ${shortDate(d.date)}`}><Plus aria-hidden className="size-5" /></button>
              </p>
              {list.length > 0 ? <ul className="mt-1 space-y-1">{list.map((i) => <li key={i.key}>{chip(i)}</li>)}</ul> : <p className="text-muted">Nič naplánované</p>}
            </li>
          );
        })}
      </ul>
    );
  };

  const cell = (d: DayCell, max: number, wrap = false) => {
    const list = itemsOn(shown, d.date);
    return (
      <div key={d.date} className={`group relative min-h-32 p-1.5 ${d.isToday ? 'bg-green-50' : d.inMonth ? 'bg-white' : 'bg-surface'}`}>
        <div className="flex items-center justify-between">
          <span className={`tabular inline-flex size-7 items-center justify-center rounded-full font-medium ${d.isToday ? 'bg-green-950 text-white' : d.inMonth ? '' : 'text-muted'}`}>{Number(d.date.slice(8))}</span>
          <button type="button" onClick={() => openNew(d.date)} className="inline-flex size-7 items-center justify-center rounded-full text-green-700 opacity-0 hover:bg-green-50 focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Pridať udalosť na ${shortDate(d.date)}`}><Plus aria-hidden className="size-4" /></button>
        </div>
        <ul className="mt-1 space-y-1">
          {list.slice(0, max).map((i) => <li key={i.key}>{chip(i, wrap)}</li>)}
          {list.length > max && <li><Link href={`${p.weekPrefix}${d.date}`} className="block px-1.5 font-medium text-green-700 hover:underline">+ {list.length - max} ďalších</Link></li>}
        </ul>
      </div>
    );
  };

  const weekdayHead = (
    <div className="grid grid-cols-7 border-b border-subtle bg-white">
      {WEEKDAYS.map((w) => <div key={w} className="px-2 py-2 text-center font-medium text-muted">{w}</div>)}
    </div>
  );

  let body: ReactNode;
  if (p.view === 'mesiac') {
    body = (
      <>
        <div className="hidden overflow-hidden rounded-2xl bg-white shadow-card ring-1 ring-subtle md:block">
          {weekdayHead}
          <div className="grid grid-cols-7 gap-px bg-subtle">{p.days.map((d) => cell(d, 3))}</div>
        </div>
        <div className="md:hidden">{dayList(p.days, false)}</div>
      </>
    );
  } else if (p.view === 'tyzden') {
    body = (
      <>
        <div className="hidden overflow-hidden rounded-2xl bg-white shadow-card ring-1 ring-subtle md:block">
          {weekdayHead}
          <div className="grid grid-cols-7 gap-px bg-subtle">{p.days.map((d) => cell(d, 12, true))}</div>
        </div>
        <div className="md:hidden">{dayList(p.days, true)}</div>
      </>
    );
  } else {
    body = dayList(p.days, false);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-6">
      <aside className="space-y-4">
        <Button type="button" full onClick={() => openNew(p.defaultDate)}><Plus aria-hidden className="size-5" /> Pridať udalosť</Button>
        <div className="hidden rounded-2xl border border-subtle bg-white p-3 shadow-card lg:block">
          <div className="mb-2 flex items-center justify-between">
            <Link href={p.mini.prevHref} className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-green-50" aria-label="Predošlý mesiac"><ChevronLeft aria-hidden className="size-4" /></Link>
            <span className="font-medium capitalize">{p.mini.label}</span>
            <Link href={p.mini.nextHref} className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-green-50" aria-label="Nasledujúci mesiac"><ChevronRight aria-hidden className="size-4" /></Link>
          </div>
          <div className="grid grid-cols-7 text-center">
            {WEEKDAYS.map((w) => <span key={w} className="py-1 font-medium text-muted">{w}</span>)}
            {p.mini.days.map((d) => (
              <Link key={d.date} href={d.href} aria-label={`${dayName(d.date)} ${shortDate(d.date)}`} aria-current={d.isToday ? 'date' : undefined}
                className={`tabular mx-auto my-0.5 inline-flex size-9 items-center justify-center rounded-full ${d.isToday ? 'bg-green-950 font-semibold text-white' : d.date === p.mini.selected ? 'bg-green-50 font-semibold text-green-950 ring-1 ring-green-500' : d.inMonth ? 'hover:bg-green-50' : 'text-muted hover:bg-green-50'}`}>
                {Number(d.date.slice(8))}
              </Link>
            ))}
          </div>
        </div>
        <div className="hidden lg:block">{filters}</div>
        <details className="rounded-2xl border border-subtle bg-white p-3 shadow-card lg:hidden">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">Filter udalostí{allOn ? '' : ' (zapnutý)'}</summary>
          <div className="pt-2">{filters}</div>
        </details>
      </aside>

      <section aria-label="Kalendár" className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <Link href={p.prevHref} className="inline-flex size-11 items-center justify-center rounded-xl hover:bg-green-50" aria-label="Predošlé obdobie"><ChevronLeft aria-hidden className="size-5" /></Link>
            <Link href={p.nextHref} className="inline-flex size-11 items-center justify-center rounded-xl hover:bg-green-50" aria-label="Nasledujúce obdobie"><ChevronRight aria-hidden className="size-5" /></Link>
            <h2 className="ml-1 text-xl font-semibold capitalize">{p.title}</h2>
            <Link href={p.todayHref} className="ml-2 inline-flex min-h-11 items-center rounded-xl px-3 font-medium text-green-700 hover:bg-green-50">Dnes</Link>
          </div>
          <nav aria-label="Pohľad kalendára" className="inline-flex overflow-hidden rounded-xl bg-green-50 ring-1 ring-subtle">
            {VIEWS.map(({ v, label }) => (
              <Link key={v} href={p.viewHrefs[v]} aria-current={p.view === v ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center px-4 font-semibold ${p.view === v ? 'bg-green-950 text-white' : 'text-green-950 hover:bg-green-300/40'}`}>{label}</Link>
            ))}
          </nav>
        </div>
        {body}
      </section>

      <dialog ref={dlg} onClose={() => setForm(null)} onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}
        className="m-auto w-[min(32rem,calc(100vw-1.5rem))] rounded-2xl p-0 shadow-lift backdrop:bg-green-950/40" aria-labelledby="event-h">
        {form && <EventForm key={form.item?.key ?? `new-${form.date}`} form={form} back={p.back} onClose={() => dlg.current?.close()} />}
      </dialog>
    </div>
  );
}

function FilterRow({ label, checked, onChange, accent }: { label: string; checked: boolean; onChange: () => void; accent: string }) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5">
      <input type="checkbox" checked={checked} onChange={onChange} className={`size-5 ${accent}`} />
      <span>{label}</span>
    </label>
  );
}

function EventForm({ form, back, onClose }: { form: NonNullable<FormState>; back: BoardProps['back']; onClose: () => void }) {
  const it = form.item;
  const preset = form.preset ?? null;
  const cat: EventCategory = it && it.cat !== 'task' && it.cat !== 'deadline' ? it.cat : preset ? 'viewing' : 'work';
  // Väzba na klienta a nábor sa pri úprave zachová (skrytými poľami), inak by ju uloženie zrušilo.
  const link = it ? { clientId: it.clientId ?? null, clientName: it.clientName ?? null, mandateId: it.mandateId ?? null, mandateTitle: it.mandateTitle ?? null } : preset;
  const hid = <>
    <input type="hidden" name="v" value={back.v} /><input type="hidden" name="m" value={back.m} /><input type="hidden" name="d" value={back.d} />
  </>;
  const lbl = 'mb-1 block font-medium';
  return (
    <div className="p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2 id="event-h" className="text-xl font-semibold">{it ? 'Upraviť udalosť' : 'Pridať udalosť'}</h2>
        <button type="button" onClick={onClose} className="-mr-2 -mt-2 inline-flex size-11 items-center justify-center rounded-xl hover:bg-green-50" aria-label="Zavrieť"><X aria-hidden className="size-5" /></button>
      </div>
      <form action={saveEvent} className="space-y-3">
        {hid}
        {it?.eventId && <input type="hidden" name="id" value={it.eventId} />}
        <label className="block"><span className={lbl}>Názov</span><input name="title" required maxLength={200} defaultValue={it?.title ?? (preset ? 'Obhliadka' : '')} className={inputStyles} autoFocus /></label>
        <label className="block"><span className={lbl}>Druh</span>
          <select name="category" defaultValue={cat} className={inputStyles}>{EVENT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_META[c].label}</option>)}</select>
          <span className="mt-1 block text-muted">Súkromné udalosti uvidíte len vy. Ostatné vidia aj kolegovia.</span>
        </label>
        {link && (link.clientId || link.mandateId) && (
          <div className="rounded-xl bg-green-50 p-3">
            {link.clientId && <input type="hidden" name="client" value={link.clientId} />}
            {link.mandateId && <input type="hidden" name="mandate" value={link.mandateId} />}
            {link.clientId && <p>Klient: <Link href={`/crm/klienti/${link.clientId}/`} className="font-medium text-green-700 underline">{link.clientName ?? 'otvoriť'}</Link></p>}
            {link.mandateId && <p>Nábor: <Link href={`/crm/nabory/${link.mandateId}/`} className="font-medium text-green-700 underline">{link.mandateTitle ?? 'otvoriť'}</Link></p>}
            <p className="mt-1 text-muted">Viditeľné len vám. Názov udalosti, ktorý uvidia kolegovia a ktorý ide do kalendára vo vašom telefóne, nemá obsahovať meno klienta.</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={lbl}>Od</span><input type="date" name="start" required defaultValue={it?.start ?? form.date} className={inputStyles} /></label>
          <label className="block"><span className={lbl}>Do</span><input type="date" name="end" defaultValue={it?.end ?? form.date} className={inputStyles} /></label>
          <label className="block"><span className={lbl}>Čas od <span className="font-normal text-muted">(nepovinné)</span></span><input type="time" name="start_time" defaultValue={it?.time ?? ''} className={inputStyles} /></label>
          <label className="block"><span className={lbl}>Čas do <span className="font-normal text-muted">(nepovinné)</span></span><input type="time" name="end_time" defaultValue={it?.endTime ?? ''} className={inputStyles} /></label>
        </div>
        <label className="block"><span className={lbl}>Poznámka <span className="font-normal text-muted">(nepovinné)</span></span><textarea name="note" rows={3} maxLength={1000} defaultValue={it?.note ?? ''} className={inputStyles} /></label>
        <p className="text-muted">Nezadávajte rodné číslo ani číslo dokladu.</p>
        <div className="flex flex-wrap justify-end gap-3 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>Zrušiť</Button>
          <Button type="submit">Uložiť</Button>
        </div>
      </form>
      {it?.eventId && (
        <form action={deleteEvent} className="mt-3 border-t border-subtle pt-3">
          {hid}<input type="hidden" name="id" value={it.eventId} />
          <Button type="submit" variant="quiet" className="text-danger hover:text-danger"><Trash2 aria-hidden className="size-4" /> Zmazať udalosť</Button>
        </form>
      )}
    </div>
  );
}
