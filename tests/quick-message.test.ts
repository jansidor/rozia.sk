import { describe, expect, it } from 'vitest';
import { buildQuickMessage, defaultKind, intlPhoneDigits, smsHref, whatsappHref, whenLabel } from '@/lib/crm/quick-message';

describe('intlPhoneDigits', () => {
  it.each([
    ['0911 222 333', '421911222333'],
    ['+421 911 222 333', '421911222333'],
    ['00421911222333', '421911222333'],
    ['+421 (0)911 222 333', '421911222333'],
    ['+421 0911 222 333', '421911222333'],
    ['911222333', null],
    ['421911222333', '421911222333'],
    ['+420 777 123 456', '420777123456'],
    ['0043 664 1234567', '436641234567'],
    ['02/1234 5678', '421212345678'],
    ['abc', null],
    ['', null],
    ['+421 91', null],
  ])('%s', (input, out) => expect(intlPhoneDigits(input)).toBe(out));
  it('null a undefined', () => { expect(intlPhoneDigits(null)).toBeNull(); expect(intlPhoneDigits(undefined)).toBeNull(); });
});

describe('odkazy', () => {
  it('WhatsApp bez plusu, text zakódovaný', () => {
    expect(whatsappHref('0911 222 333', 'Dobrý deň & ahoj')).toBe('https://wa.me/421911222333?text=Dobr%C3%BD%20de%C5%88%20%26%20ahoj');
  });
  it('SMS s plusom', () => {
    expect(smsHref('0911222333', 'a b')).toBe('sms:+421911222333?&body=a%20b');
  });
  it('bez telefónu nie je odkaz', () => {
    expect(whatsappHref(null, 'x')).toBeNull();
    expect(smsHref('', 'x')).toBeNull();
    expect(smsHref('nezmysel', 'x')).toBeNull();
  });
});

describe('whenLabel', () => {
  it('dnes, zajtra, deň v týždni', () => {
    expect(whenLabel('2026-12-24', '2026-12-24')).toBe('dnes');
    expect(whenLabel('2026-12-25', '2026-12-24')).toBe('zajtra');
    expect(whenLabel('2026-12-28', '2026-12-24')).toBe('v pondelok 28. 12.');
    expect(whenLabel('2026-12-30', '2026-12-24')).toBe('v stredu 30. 12.');
    expect(whenLabel('2026-12-31', '2026-12-24')).toBe('vo štvrtok 31. 12.');
    expect(whenLabel('zle', '2026-12-24')).toBe('');
  });
});

describe('buildQuickMessage', () => {
  const base = { today: '2026-12-24', clientName: 'Ján Novák', brokerName: 'Eva Maklérová', address: 'Hlavná 5, Košice' };
  it('potvrdenie s časom a adresou', () => {
    const t = buildQuickMessage({ ...base, kind: 'potvrdenie', date: '2026-12-28', time: '14:30:00' });
    expect(t).toContain('Dobrý deň, Ján Novák,');
    expect(t).toContain('potvrdzujem obhliadku v pondelok 28. 12. o 14:30 na adrese Hlavná 5, Košice.');
    expect(t).toContain('Eva Maklérová');
  });
  it('pripomienka zajtra', () => {
    expect(buildQuickMessage({ ...base, kind: 'pripomienka', date: '2026-12-25', time: '09:00' })).toContain('pripomínam Vám obhliadku zajtra o 09:00 na adrese');
  });
  it('poďakovanie', () => {
    expect(buildQuickMessage({ ...base, kind: 'podakovanie' })).toContain('ďakujem, že ste si na obhliadku na adrese Hlavná 5, Košice našli čas');
  });
  it('bez mena, času, adresy a makléra', () => {
    const t = buildQuickMessage({ kind: 'potvrdenie', today: '2026-12-24', date: '2026-12-25' });
    expect(t).toBe('Dobrý deň, potvrdzujem obhliadku zajtra. Ak Vám termín nevyhovuje, dajte mi prosím vedieť a dohodneme iný.\nS pozdravom');
  });
  it('nespomína systém a čistí riadiace znaky', () => {
    const t = buildQuickMessage({ ...base, kind: 'potvrdenie', date: '2026-12-25', clientName: 'A<b>\nB' });
    expect(t).not.toMatch(/Rozia|NajBývanie|[<>]/);
  });
});

describe('defaultKind', () => {
  it('podľa termínu', () => {
    expect(defaultKind(null, '2026-12-24')).toBe('potvrdenie');
    expect(defaultKind('2026-12-23', '2026-12-24')).toBe('podakovanie');
    expect(defaultKind('2026-12-25', '2026-12-24')).toBe('pripomienka');
    expect(defaultKind('2026-12-29', '2026-12-24')).toBe('potvrdenie');
  });
});
