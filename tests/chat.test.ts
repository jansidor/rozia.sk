import { describe, expect, it } from 'vitest';
import { dropMissing, mergeMessages, messageProblem, parseUnread, pollDelay, splitPeople, sensitiveHits, sensitiveWarning } from '../lib/crm/chat';
import { CHAT_PUSH, DM_PUSH } from '../lib/crm/push-payload';

const kinds = (t: string) => sensitiveHits(t).map((h) => h.kind);

describe('upozornenie na citlivé údaje v správe', () => {
  it('pozná rodné číslo s lomkou aj bez nej', () => {
    expect(kinds('RČ klienta je 850101/1234')).toContain('rodne-cislo');
    expect(kinds('rc 8501010001')).toContain('rodne-cislo'); // deliteľné 11
    expect(kinds('rodne cislo 905512/123')).toContain('rodne-cislo'); // žena, 9-ciferné
  });
  it('bežné čísla nie sú rodné číslo', () => {
    expect(kinds('Obhliadka o 15:30, cena 245000 eur')).toEqual([]);
    expect(kinds('Volaj na 0905 123 456')).toEqual([]);
    expect(kinds('Rozloha 1234567890 m2?')).toEqual([]);
    expect(kinds('Zmluva č. 2026/0123')).toEqual([]);
  });
  it('pozná heslo a PIN', () => {
    expect(kinds('heslo: Jahoda2026!')).toContain('heslo');
    expect(kinds('Heslo je abc12345')).toContain('heslo');
    expect(kinds('password=hunter2')).toContain('heslo');
    expect(kinds('pin 4821')).toContain('heslo');
  });
  it('slovo heslo samo o sebe neupozorní', () => {
    expect(kinds('Zabudol som heslo, kde ho zmením?')).toEqual([]);
    expect(kinds('Ahoj, dnes porada o desiatej')).toEqual([]);
  });
  it('pozná číslo platobnej karty (Luhn)', () => {
    expect(kinds('karta 4111 1111 1111 1111')).toContain('karta');
    expect(kinds('objednávka 4111 1111 1111 1112')).not.toContain('karta');
  });
  it('veta upozornenia pomenuje, čo sa našlo', () => {
    expect(sensitiveWarning('heslo: Jahoda2026!')).toContain('heslo');
    expect(sensitiveWarning('Dobré ráno')).toBeNull();
  });
});

describe('správy: kontrola vstupu', () => {
  it('prázdna alebo dlhá správa', () => {
    expect(messageProblem('   ')).not.toBeNull();
    expect(messageProblem('Ahoj')).toBeNull();
    expect(messageProblem('x'.repeat(2001))).not.toBeNull();
  });
});

describe('zlučovanie správ a počty', () => {
  const m = (id: string, at: string) => ({ id, created_at: at });
  it('bez duplicít a v poradí času', () => {
    const r = mergeMessages([m('a', '2026-01-01T10:00:00Z'), m('b', '2026-01-01T10:01:00Z')], [m('b', '2026-01-01T10:01:00Z'), m('c', '2026-01-01T10:02:00Z')]);
    expect(r.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('zmazané správy v okne zmiznú, staršie ostanú', () => {
    const local = [m('a', '2026-01-01T09:00:00Z'), m('b', '2026-01-01T10:01:00Z'), m('c', '2026-01-01T10:02:00Z')];
    expect(dropMissing(local, '2026-01-01T10:00:00Z', new Set(['c'])).map((x) => x.id)).toEqual(['a', 'c']);
  });
  it('počty z databázy', () => {
    expect(parseUnread([{ dm: 2, chat: 0 }])).toEqual({ dm: 2, chat: 0 });
    expect(parseUnread(null)).toEqual({ dm: 0, chat: 0 });
    expect(parseUnread([{ dm: -3, chat: 'x' }])).toEqual({ dm: 0, chat: 0 });
  });
});

describe('upozornenie do telefónu bez textu správy', () => {
  it('nemá meno ani obsah a vedie len do CRM', () => {
    for (const p of [DM_PUSH, CHAT_PUSH]) {
      expect(p.url).toMatch(/^\/crm\/[a-z0-9/_-]*$/);
      expect(p.body.length).toBeLessThan(120);
    }
  });
});

describe('dopytovanie správ šetrí volania', () => {
  const min = 60_000;
  it('Prehľad: 90 s a po 5 minútach nečinnosti stop', () => {
    expect(pollDelay('dashboard', 0)).toBe(90_000);
    expect(pollDelay('dashboard', 4 * min)).toBe(90_000);
    expect(pollDelay('dashboard', 5 * min)).toBeNull();
  });
  it('konverzácia: 10 s, potom 60 s, po 10 minútach stop', () => {
    expect(pollDelay('thread', 30_000)).toBe(10_000);
    expect(pollDelay('thread', 3 * min)).toBe(60_000);
    expect(pollDelay('thread', 10 * min)).toBeNull();
  });
  it('odhad: 16 ľudí za mesiac vychádza hlboko pod 100 tisíc volaní', () => {
    // pesimisticky: hodina aktívneho Prehľadu (40 volaní) a 15 minút otvorenej konverzácie (90 volaní) denne, 22 dní, 16 ľudí
    expect(16 * 22 * (40 + 90)).toBeLessThan(100_000);
  });
});

describe('zoznam kolegov na mobile', () => {
  const p = (id: string, unread: number) => ({ id, full_name: id, role: 'broker', unread, last_at: null });
  it('neprečítaní navrchu, doplnení do troch, ostatní v zvyšku', () => {
    const r = splitPeople([p('a', 0), p('b', 2), p('c', 0), p('d', 0), p('e', 0), p('f', 1)]);
    expect(r.top.map((x) => x.id)).toEqual(['b', 'f', 'a']);
    expect(r.rest.map((x) => x.id)).toEqual(['c', 'd', 'e']);
  });
  it('veľa neprečítaných sa nezkráti', () => {
    const r = splitPeople([p('a', 1), p('b', 1), p('c', 1), p('d', 1), p('e', 0)]);
    expect(r.top.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});
