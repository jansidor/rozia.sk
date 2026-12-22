import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  awaitingInvoice, chargesVat, creditedNet, currentEntities, currentEntity, dateLabel, entityGaps, formatIban, money, parseEntityForm,
} from '../lib/crm/invoice';
import { navFor, sidebarFor } from '../lib/crm/nav';

const form = (o: Record<string, string>) => (k: string) => o[k] ?? '';
const ok = { name: 'Ján Test', ico: '12345678', street: 'Ulica 1', city: 'Ružomberok', zip: '034 01', valid_from: '2026-12-01', legal_form: 'fo', payouts_issuer: '1' };

describe('parseEntityForm', () => {
  it('prijme IČO bez DIČ a IBAN (doplnia sa neskôr)', () => {
    const r = parseEntityForm(form(ok));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toMatchObject({ ico: '12345678', dic: null, icDph: null, iban: null, payoutsIssuer: true, legalForm: 'fo' });
  });
  it('IBAN a IČ DPH sa zjednotia (medzery, veľké písmená)', () => {
    const r = parseEntityForm(form({ ...ok, dic: '2012345678', ic_dph: 'sk 2012345678', iban: 'sk31 1200 0000 1987 4263 7541' }));
    expect(r.ok && r.value.icDph).toBe('SK2012345678');
    expect(r.ok && r.value.iban).toBe('SK3112000000198742637541');
  });
  it.each([
    [{ ico: '123' }, 'Neplatné IČO'],
    [{ dic: '12' }, 'Neplatné DIČ'],
    [{ ic_dph: 'SK2012345678' }, 'Neplatný IČ DPH'],
    [{ dic: '2012345678', ic_dph: 'SK2012345679' }, 'Neplatný IČ DPH'],
    [{ iban: 'SK00' }, 'Neplatný IBAN'],
    [{ name: ' ' }, 'Uveďte názov vystavovateľa'],
    [{ valid_from: '' }, 'Neplatné údaje vystavovateľa'],
    [{ valid_to: '2026-01-01' }, 'Neplatné údaje vystavovateľa'],
    [{ street: '' }, 'Neplatné údaje vystavovateľa'],
  ])('odmietne %j', (patch, error) => {
    const r = parseEntityForm(form({ ...ok, ...patch }));
    expect(r).toEqual({ ok: false, error });
  });
});

describe('vystavovateľ', () => {
  const list = [
    { valid_from: '2026-01-01', valid_to: '2026-12-31', name: 'FO' },
    { valid_from: '2027-01-01', valid_to: null, name: 'sro' },
  ];
  it('platný je záznam podľa dňa, novší začiatok vyhráva', () => {
    expect(currentEntity(list, '2026-12-08')?.name).toBe('FO');
    expect(currentEntity(list, '2027-03-01')?.name).toBe('sro');
    expect(currentEntity(list, '2025-01-01')).toBeNull();
  });
  it('viac vystavovateľov môže platiť naraz, každý s vlastným IČO', () => {
    const many = [
      { valid_from: '2026-01-01', valid_to: null, name: 'NajBývanie s. r. o.' },
      { valid_from: '2026-01-01', valid_to: null, name: 'NajBývanie Ružomberok s. r. o.' },
      { valid_from: '2026-12-11', valid_to: null, name: 'Ján Sidor' },
      { valid_from: '2025-01-01', valid_to: '2025-12-31', name: 'Starý' },
      { valid_from: '2026-01-01', valid_to: null, name: 'Vypnutý', active: false },
    ];
    expect(currentEntities(many, '2026-12-20').map((e) => e.name)).toEqual(['Ján Sidor', 'NajBývanie Ružomberok s. r. o.', 'NajBývanie s. r. o.']);
    expect(currentEntities(many, '2026-06-01')).toHaveLength(2);
  });
  it('chýbajúce DIČ a IBAN blokujú vystavenie', () => {
    expect(entityGaps(null)).toEqual(['Nie je nastavený vystavovateľ']);
    expect(entityGaps({ dic: null, iban: null })).toEqual(['DIČ', 'IBAN']);
    expect(entityGaps({ dic: '2012345678', iban: 'SK31' })).toEqual([]);
  });
  it('DPH sa účtuje len s IČ DPH a od dátumu platiteľa', () => {
    expect(chargesVat({ ic_dph: null, vat_payer_from: '2026-01-01' }, '2026-12-08')).toBe(false);
    expect(chargesVat({ ic_dph: 'SK2012345678', vat_payer_from: null }, '2026-12-08')).toBe(false);
    expect(chargesVat({ ic_dph: 'SK2012345678', vat_payer_from: '2027-01-01' }, '2026-12-31')).toBe(false);
    expect(chargesVat({ ic_dph: 'SK2012345678', vat_payer_from: '2027-01-01' }, '2027-01-01')).toBe(true);
  });
});

describe('dobropisy a obchody na vystavenie', () => {
  const inv = (id: string, mandate: string, net: number) => ({ id, kind: 'faktura' as const, mandate_id: mandate, credited_invoice_id: null, net });
  const credit = (of: string, net: number) => ({ id: `c-${of}-${net}`, kind: 'dobropis' as const, mandate_id: 'x', credited_invoice_id: of, net });
  it('sčíta dobropisy podľa faktúry', () => {
    expect(creditedNet([credit('a', 10.1), credit('a', 0.2), credit('b', 5)]).get('a')).toBe(10.3);
  });
  it('obchod s faktúrou nečaká, s plne vrátenou faktúrou znova čaká', () => {
    const c = [{ mandate_id: 'm1' }, { mandate_id: 'm2' }, { mandate_id: 'm3' }];
    const rows = [inv('a', 'm1', 100), inv('b', 'm2', 100), credit('b', 100), inv('c', 'm3', 100), credit('c', 40)];
    expect(awaitingInvoice(c, rows).map((x) => x.mandate_id)).toEqual(['m2']);
  });
});

describe('formátovanie', () => {
  it('dátum, IBAN a suma', () => {
    expect(dateLabel('2026-12-08')).toBe('8. 12. 2026');
    expect(dateLabel(null)).toBe('–');
    expect(formatIban('SK3112000000198742637541')).toBe('SK31 1200 0000 1987 4263 7541');
    expect(money(1230)).toMatch(/1\s?230,00/);
  });
});

describe('menu Faktúry', () => {
  it('majú ho maklér, admin aj Financie a v bočnom menu je odomknuté', () => {
    for (const role of ['broker', 'admin', 'finance'] as const) {
      expect(navFor(role).some((i) => i.href === '/crm/faktury/')).toBe(true);
      const items = sidebarFor(role).flatMap((g) => g.items);
      expect(items.find((i) => i.label === 'Faktúry')?.href).toBe('/crm/faktury/');
    }
  });
});

describe('migrácia 0022', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0022_invoices.sql', import.meta.url), 'utf8');
  it('nenesie údaje vystavovateľa (repo je verejné)', () => {
    expect(sql).not.toMatch(/SK\d{22}/);
    expect(sql).not.toMatch(/\b\d{8}\b.*IČO|IČO.*\b\d{8}\b/);
  });
  it('každá tabuľka má zapnuté RLS', () => {
    const tables = [...sql.matchAll(/create table if not exists (\w+)/g)].map((m) => m[1]);
    expect(tables.length).toBe(6);
    for (const t of tables) expect(sql).toContain(`'${t}'`);
  });
});

import { cleanFileName, isPdf, parseUploadForm, storagePath, MAX_PDF_BYTES } from '../lib/crm/broker-invoice';

describe('faktúra makléra', () => {
  const f = (o: Record<string, string>) => (k: string) => o[k] ?? '';
  const good = { number: 'F-1', issue_date: '2026-12-01', amount: '3 600,50' };
  it('PDF sa pozná podľa obsahu, nie podľa typu od prehliadača', () => {
    expect(isPdf(new TextEncoder().encode('%PDF-1.7\n...'))).toBe(true);
    expect(isPdf(new TextEncoder().encode('<html>%PDF-'))).toBe(false);
    expect(isPdf(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe(false);
    expect(MAX_PDF_BYTES).toBeLessThan(4.5 * 1024 * 1024);
  });
  it('cesta súboru začína ID makléra a súhlasí s tvarom v databáze', () => {
    const p = storagePath('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003');
    expect(p).toMatch(/^00000000-0000-0000-0000-000000000001\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/);
  });
  it('formulár: platné hodnoty a chyby', () => {
    expect(parseUploadForm(f(good), '2026-12-08')).toEqual({ ok: true, number: 'F-1', issueDate: '2026-12-01', amount: 3600.5, note: null });
    expect(parseUploadForm(f({ ...good, number: ' ' }), '2026-12-08')).toEqual({ ok: false, error: 'Uveďte číslo faktúry' });
    expect(parseUploadForm(f({ ...good, issue_date: '2026-12-09' }), '2026-12-08')).toEqual({ ok: false, error: 'Skontrolujte dátum faktúry' });
    expect(parseUploadForm(f({ ...good, amount: '0' }), '2026-12-08')).toEqual({ ok: false, error: 'Skontrolujte sumu faktúry' });
    expect(parseUploadForm(f({ ...good, amount: 'abc' }), '2026-12-08')).toEqual({ ok: false, error: 'Skontrolujte sumu faktúry' });
    expect(parseUploadForm(f({ ...good, note: 'x'.repeat(501) }), '2026-12-08')).toEqual({ ok: false, error: 'Poznámka je príliš dlhá' });
  });
  it('názov súboru sa očistí od cesty a riadiacich znakov', () => {
    expect(cleanFileName('C:\\Users\\a\\faktura.pdf')).toBe('faktura.pdf');
    expect(cleanFileName('../../x\u0000y.pdf')).toBe('xy.pdf');
  });
});
