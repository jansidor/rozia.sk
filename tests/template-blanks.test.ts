import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { DEFAULT_BROKER, fillContractDocx, type ContractData } from '../lib/crm/contract';
import { fillHandoverDocx, fillReservationDocx, type ReservationData } from '../lib/crm/reservation';
import { purchaseBlocks } from '../lib/crm/purchase';
import { leaseBlocks } from '../lib/crm/lease';
import { extraBlocks, type ExtraDoc } from '../lib/crm/extra-docs';
import { fieldsFor, type DocKey } from '../lib/crm/doc-fields';
import { applyProperty, propertyDefs, type PropKind } from '../lib/crm/property-fields';
import type { StoredLv } from '../lib/crm/lv';

/**
 * Kontrola „žiadne neočakávané prázdne miesto“: pri úplných údajoch (LV alebo ručne zadaný popis nehnuteľnosti, všetky polia formulára)
 * nesmie vo vyplnenom dokumente ostať bodkované miesto, okrem tých, ktoré sa podľa zmluvy vypĺňajú až neskôr (podpisové čiary,
 * formulár na odstúpenie od zmluvy, opis bytu „kúpeľňa, pivnica…“). Všetko v tejto skupine je vymyslené.
 */
const S = '/mnt/project-files/rozia/sablony-import/';
const paras = (b: Uint8Array) => [...strFromU8(unzipSync(b)['word/document.xml']!).matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
  .map((m) => [...m[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join('').replace(/&amp;/g, '&'));
const blanks = (b: Uint8Array) => paras(b).filter((t) => /\.{3,}|…/.test(t));
/** Povolené zvyšky: podpisové čiary, formulár na odstúpenie (spotrebiteľ ho vyplní sám), vzor opisu bytu. */
const ALLOWED = [/^\s*[.…]+\s*$/, /^-/, /^\d+ izby?,? ?[.…]+$|^\d+ izieb[^.]*[.…]+$|^3 izby, /];
const unexpected = (b: Uint8Array) => blanks(b).filter((t) => !ALLOWED.some((a) => a.test(t.trim())));

const LV: StoredLv = {
  lvNo: '2471', district: 'Ružomberok', municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok',
  parcels: [{ register: 'C', number: '501/4', areaM2: 612, kind: 'Zastavané plochy a nádvoria' }, { register: 'C', number: '501/5', areaM2: 1200.5, kind: 'Záhrada' }, { register: 'C', number: '501/6', areaM2: 80, kind: 'Orná pôda' }],
  buildings: [{ supisne: '88', parcel: '501/4', description: 'rodinný dom' }], units: [{ entrance: '1', floor: '2', number: '7', commonShare: '5512/100000' }],
  ownerShare: '1/1', ownerCount: 1, encumbrances: [],
};
const BROKER = { ...DEFAULT_BROKER, ico: '12345678', iban: 'SK0000000000000000000000', street: 'Kancelárska 1', zip: '034 01', city: 'Ružomberok', email: 'kancelaria@example.sk', phone: '+421 900 000 000', vatPayer: false };
const seller = { name: 'Mária Vzorová', address: 'Hlavná 1, Ružomberok', phone: '+421 900 111 222', email: 'maria@example.sk', birthDate: '1. 1. 1980' };

/** Všetky polia formulára dokumentu vyplnené (prvá možnosť pri výbere). */
function fullFields(doc: DocKey, kind: string, transaction = 'predaj', over: Record<string, string> = {}): Record<string, string> {
  const o: Record<string, string> = {};
  for (const f of fieldsFor(doc, { kind, sellerCount: 1, transaction })) {
    o[f.key] = f.kind === 'date' ? '1. 1. 2027' : f.kind === 'money' || f.kind === 'number' || f.kind === 'int' ? '1000' : f.kind === 'choice' ? f.options![0]!.v : f.kind === 'time' ? '10:00' : 'Hodnota';
  }
  return { ...o, ...over };
}
/** Popis nehnuteľnosti zadaný ručne (bez LV): obec, okres, parcely, LV, súpisné číslo. */
function manualProperty(kind: PropKind): Record<string, string> {
  const o: Record<string, string> = {};
  const v: Record<string, string> = {
    p_lv: '2471', p_district: 'Ružomberok', p_municipality: 'Ružomberok', p_cadastral: 'Ružomberok', p_street: 'Hlavná', p_number: '5', p_supisne: '88',
    p_unit: '7', p_entrance: '1', p_share: '5512/100000', p_parcel: '501/4', p_parcel2: '501/5', p_area2: '1200,5', p_parcel3: '501/6', p_area3: '80',
    p_area: '612', p_kind: 'zastavané plochy', p_area4: '10', p_parcel4: '501/7', p_kind2: 'záhrada', p_kind3: 'orná pôda', p_kind4: 'trvalý trávny porast',
  };
  for (const d of propertyDefs(kind)) if (d.key !== 'p_city_part' && v[d.key]) o[d.key] = v[d.key]!;
  return o;
}
const empty = { lvNo: null, parcelNo: null, areaM2: null };

describe.skipIf(!existsSync(S))('zmluva o sprostredkovaní: žiadne neočakávané prázdne miesta', () => {
  const D = S + 'zmluvy o sprostredkovaní/';
  const files: [string, 'mimo-priestorov' | 'v-priestoroch', 'predaj' | 'prenajom'][] = [
    ['Dohoda o sprostredkovani predaja - spotrebitel_mimo priestorov_exkluzivna 1.3.docx', 'mimo-priestorov', 'predaj'],
    ['Dohoda o sprostredkovani predaja - spotrebitel_v priestoroch_exkluzivna 1.3.docx', 'v-priestoroch', 'predaj'],
    ['Dohoda o sprostredkovani prenajmu - spotrebitel_mimo priestorov_exkluzivna 1.2.docx', 'mimo-priestorov', 'prenajom'],
    ['Dohoda o sprostredkovani prenajmu - spotrebitel_v priestoroch_exkluzivna 1.2.docx', 'v-priestoroch', 'prenajom'],
  ];
  const run = (f: string, place: 'mimo-priestorov' | 'v-priestoroch', tr: 'predaj' | 'prenajom', kind: PropKind & ('byt' | 'dom' | 'pozemok'), withLv: boolean) => {
    const ws = { street: 'Námestie SNP', number: '5', floor: '2', rooms: '3', area: null } as never;
    const P = manualProperty(kind);
    const eff = withLv ? { lv: LV, ws, mandate: empty, cityPart: null } : applyProperty(kind, { lv: null, ws, mandate: empty }, P);
    const d: ContractData = {
      variant: { transaction: tr, place, exclusive: true }, broker: BROKER, kind, client: { name: 'Eva Vzorová', address: 'Krátka 5, Ružomberok', phone: '0900', email: 'e@example.sk', birthDate: '1. 1. 1980' },
      lv: eff.lv, ws: eff.ws as never, mandate: empty, askingPrice: 125000, commissionPct: tr === 'predaj' ? 3 : null, validUntil: '31. 5. 2027', signPlace: 'Ružomberok', signDate: '15. 12. 2026',
      servicesEur: 80, commissionEur: tr === 'prenajom' ? 500 : null, commissionEurWords: 'päťsto', formDriven: true,
    };
    return fillContractDocx(new Uint8Array(readFileSync(D + f)), d).bytes;
  };
  for (const [f, place, tr] of files) for (const kind of ['byt', 'dom', 'pozemok'] as const) for (const withLv of [true, false]) {
    it(`${tr} ${place} ${kind} ${withLv ? 's LV' : 'bez LV, popis ručne'}`, () => {
      expect(unexpected(run(f, place, tr, kind, withLv))).toEqual([]);
    });
  }
  it('bez LV a bez parcely navyše: nepoužité miesta na parcely a mestská časť (mimo BA/KE) z opisu domu odídu', () => {
    const P = { ...manualProperty('dom') }; delete P.p_parcel2; delete P.p_parcel3; delete P.p_area2; delete P.p_area3;
    const eff = applyProperty('dom', { lv: null, ws: null, mandate: empty }, P);
    const d: ContractData = { variant: { transaction: 'predaj', place: 'mimo-priestorov', exclusive: true }, broker: BROKER, kind: 'dom', client: { name: 'Eva Vzorová', address: 'K 5', phone: null, email: null }, lv: eff.lv, ws: eff.ws as never, mandate: empty, askingPrice: 1, commissionPct: 3, validUntil: null, signPlace: null, signDate: null, formDriven: true };
    const t = paras(fillContractDocx(new Uint8Array(readFileSync(D + files[0]![0])), d).bytes).join('\n');
    expect(t).toContain('rodinného domu');
    expect(t).not.toMatch(/mestskej časti/);
    expect(t).not.toMatch(/a zároveň pozemku s parc\./);
    expect(t).toContain('súpisným č. 88');
  });
});

describe.skipIf(!existsSync(S))('rezervácia a protokol: žiadne neočakávané prázdne miesta', () => {
  const D = S + 'Rezervácia nehnuteľnosti/';
  const files = [
    ['Rezervacna-dohoda-byt-express_v2.3.docx', 'express', 'byt'], ['Rezervacna-dohoda-dom-express_v2.3.docx', 'express', 'dom'], ['Rezervacna-dohoda-pozemok-express_v2.3.docx', 'express', 'pozemok'],
    ['rezervacna_trojdohoda_byt_v2.5.docx', 'trojdohoda', 'byt'], ['rezervacna_trojdohoda_dom_v2.5.docx', 'trojdohoda', 'dom'], ['rezervacna_trojdohoda_pozemok_v2.5.docx', 'trojdohoda', 'pozemok'], ['rezervacna_trojdohoda_stavba_v2.5.docx', 'trojdohoda', 'stavba'],
  ] as const;
  for (const [f, model, kind] of files) for (const withLv of [true, false]) {
    it(`${f} ${withLv ? 's LV' : 'bez LV, popis ručne'}`, () => {
      const base = { lv: withLv ? (kind === 'pozemok' ? { ...LV, buildings: [], units: [] } : LV) : null, ws: { rooms: '3', floor: '2', street: 'Hlavná', number: '5', area: 60 }, mandate: { ...empty, areaM2: 60 } };
      const P = manualProperty(kind === 'stavba' ? 'dom' : kind);
      const eff = withLv ? { lv: base.lv, ws: base.ws, mandate: base.mandate, touched: false } : applyProperty(kind, base, P);
      const d: ReservationData = {
        model, kind, broker: BROKER, brokerRep: 'Peter Maklér', seller, lv: eff.lv, ws: eff.ws as never, mandate: eff.mandate, price: 100000, deposit: 3000, deadline: '31. 5. 2027',
        signPlace: 'Ružomberku', signDate: '1. 1. 2027', fields: { ...fullFields('rezervacia', kind, 'predaj', { model }), ...(withLv ? {} : P) },
      };
      expect(unexpected(fillReservationDocx(new Uint8Array(readFileSync(D + f)), d).bytes)).toEqual([]);
    });
  }
  it('preberací protokol', () => {
    const dir = S + 'Protokolárne odovzdanie po predaji/';
    const out = fillHandoverDocx(new Uint8Array(readFileSync(dir + 'preberaci_protokol_predaj.docx')), {
      seller, lv: LV, kind: 'byt', mandate: empty, address: 'Hlavná 5', signPlace: 'Ružomberku', signDate: '1. 1. 2027', fields: fullFields('protokol', 'byt'),
    } as never);
    expect(unexpected(out.bytes)).toEqual([]);
  });
});

describe('kúpna, nájomná zmluva a ďalšie dokumenty z kódu: nič nezostane ručne pri úplných údajoch', () => {
  const ws = { rooms: '3', floor: '2', street: 'Hlavná', number: '5', area: 60 };
  for (const kind of ['byt', 'dom', 'pozemok', 'stavba'] as const) for (const withLv of [true, false]) {
    const P = manualProperty(kind === 'stavba' ? 'dom' : kind);
    const eff = withLv ? { lv: LV, ws, mandate: { ...empty, areaM2: 60 } } : applyProperty(kind, { lv: null, ws, mandate: { ...empty, areaM2: 60 } }, P);
    const common = { lv: eff.lv, ws, mandate: eff.mandate, broker: BROKER, signPlace: 'Ružomberku', signDate: '1. 1. 2027' };
    const fields = (doc: DocKey, over: Record<string, string> = {}, tr = 'predaj') => ({ ...fullFields(doc, kind, tr, over), ...(withLv ? {} : P) });
    for (const payment of ['uschova', 'ucet', 'uver'] as const) {
      it(`kúpna ${kind} ${payment} ${withLv ? 's LV' : 'bez LV'}`, () => {
        expect(purchaseBlocks({ kind, sellers: [seller], price: 100000, deposit: 3000, payment, fee: 'kupujuci', ...common, fields: fields('kupna', { payment }) } as never).manual).toEqual([]);
      });
    }
    if (kind !== 'pozemok') it(`nájom ${kind} ${withLv ? 's LV' : 'bez LV'}`, () => {
      expect(leaseBlocks({ kind, landlords: [seller], rent: 500, services: 80, deposit: 500, start: '1. 2. 2027', end: null, ...common, fields: fields('najom', {}, 'prenajom') } as never).manual).toEqual([]);
    });
    for (const doc of ['plnomocenstvo-energie', 'plnomocenstvo-prevod', 'upi'] as ExtraDoc[]) {
      it(`${doc} ${kind} ${withLv ? 's LV' : 'bez LV'}`, () => {
        expect(extraBlocks({ doc, kind, seller, coSellers: [], ...common, address: 'Hlavná 5', fields: fields(doc as DocKey) } as never).manual).toEqual([]);
      });
    }
  }
});

describe.skipIf(!existsSync(S))('rezervácia: viac parciel, než má šablóna blokov', () => {
  const D = S + 'Rezervácia nehnuteľnosti/';
  const mk = (n: number, house: boolean): StoredLv => ({
    lvNo: '1', district: 'Ružomberok', municipality: 'RUŽOMBEROK', cadastralArea: 'Ružomberok', ownerShare: '1/1', ownerCount: 1, units: [],
    parcels: Array.from({ length: n }, (_, i) => ({ register: 'C' as const, number: `70${i}/1`, areaM2: 100 * (i + 1), kind: i === 0 && house ? 'Zastavané plochy a nádvoria' : i % 2 ? 'Orná pôda' : 'Záhrada' })),
    buildings: house ? [{ supisne: '8', parcel: '700/1', description: 'dom' }] : [],
  });
  const cases = [
    ['Rezervacna-dohoda-dom-express_v2.3.docx', 'express', 'dom'], ['rezervacna_trojdohoda_dom_v2.5.docx', 'trojdohoda', 'dom'],
    ['Rezervacna-dohoda-pozemok-express_v2.3.docx', 'express', 'pozemok'], ['rezervacna_trojdohoda_pozemok_v2.5.docx', 'trojdohoda', 'pozemok'],
  ] as const;
  for (const [f, model, kind] of cases) for (const n of [3, 5]) {
    it(`${f}: ${n} parcely sa vypíšu všetky`, () => {
      const d = { model, kind, broker: BROKER, seller, lv: mk(n, kind === 'dom'), mandate: empty, price: 1, deposit: 1, deadline: '1. 1. 2027', signPlace: 'Ružomberku', signDate: '1. 1. 2027' } as unknown as ReservationData;
      const r = fillReservationDocx(new Uint8Array(readFileSync(D + f)), d);
      const text = paras(r.bytes).join(' ');
      for (let i = 0; i < n; i++) expect(text, `parcela 70${i}/1`).toContain(`70${i}/1`);
      expect(r.warnings.join(' ')).not.toMatch(/nezmestili|len pre \d/);
    });
  }
});

describe.skipIf(!existsSync(S))('rezervácia: podiel kupujúceho', () => {
  const f = S + 'Rezervácia nehnuteľnosti/rezervacna_trojdohoda_dom_v2.5.docx';
  const run = (share: string | undefined) => {
    const d = { model: 'trojdohoda', kind: 'dom', broker: BROKER, seller, lv: null, mandate: empty, price: 1, deposit: 1, deadline: '1. 1. 2027', signPlace: 'Ružomberku', signDate: '1. 1. 2027', fields: share ? { buyer_share: share } : {} } as unknown as ReservationData;
    return paras(fillReservationDocx(new Uint8Array(readFileSync(f)), d).bytes).join(' ');
  };
  it('1/1 → do svojho vlastníctva', () => { const t = run('1/1'); expect(t).toContain('do svojho vlastníctva. Strany'); });
  it('1/2 → podielové spoluvlastníctvo', () => { expect(run('1/2')).toContain('do podielového spoluvlastníctva, každý v podiele 1/2.'); });
  it('prázdne → voľba ostáva', () => { expect(run(undefined)).toContain('/podielového spoluvlastníctva'); });
});

describe('dvaja kupujúci a čísla meračov', () => {
  const common = { lv: LV, ws: { rooms: '3', floor: '2', street: 'Hlavná', number: '5', area: 60 }, mandate: { ...empty, areaM2: 60 }, broker: BROKER, signPlace: 'Ružomberku', signDate: '1. 1. 2027' };
  const two = { buyer_name: 'Ján Kupujúci', buyer2_name: 'Eva Kupujúcová', buyer_ownership: 'bsm', payment: 'uschova' };
  it('kúpna: množné číslo kupujúcich a BSM', () => {
    const r = purchaseBlocks({ kind: 'dom', sellers: [seller], price: 100000, deposit: 3000, payment: 'uschova', fee: 'kupujuci', ...common, fields: fullFields('kupna', 'dom', 'predaj', two) } as never);
    const t = r.blocks.map((b) => b.text).join('\n');
    expect(t).toContain('Kupujúci 2:');
    expect(t).toContain('(ďalej spoločne len „kupujúci“)');
    expect(t).toContain('kupujúcim do bezpodielového spoluvlastníctva manželov');
    expect(t).toContain('kupujúci vyhlasujú'.replace('kupujúci', 'Kupujúci'));
    expect(t.match(/Kupujúci (vyhlasuje|sa zaväzuje|zaplatí)|kupujúci (zaplatil\b|uloží|zaplatí)|kupujúcemu|kupujúceho/g)).toBeNull();
    expect(r.manual).toEqual([]);
  });
  for (const file of ['rezervacna_trojdohoda_dom_v2.5.docx', 'Rezervacna-dohoda-dom-express_v2.3.docx']) it.skipIf(!existsSync(S))(`rezervácia ${file}: druhý kupujúci má vlastné údaje`, () => {
    const f = S + 'Rezervácia nehnuteľnosti/' + file;
    const d = { kind: 'dom', broker: BROKER, seller, lv: LV, mandate: empty, price: 1, deposit: 1, deadline: '1. 1. 2027', signPlace: 'Ružomberku', signDate: '1. 1. 2027', model: file.startsWith('Rez') ? 'express' : 'trojdohoda', fields: { buyer_name: 'Ján Kupujúci', buyer2_name: 'Eva Kupujúcová', buyer_share: '1/2' } } as unknown as ReservationData;
    const t = paras(fillReservationDocx(new Uint8Array(readFileSync(f)), d).bytes).join('\n');
    expect(t).toContain('Ján Kupujúci');
    expect(t).toContain('Eva Kupujúcová');
    expect(t).toContain('do podielového spoluvlastníctva, každý v podiele 1/2');
  });
  it.skipIf(!existsSync(S))('protokol: číslo merača a poznámka k meraču', () => {
    const f = S + 'Protokolárne odovzdanie po predaji/preberaci_protokol_predaj.docx';
    const out = fillHandoverDocx(new Uint8Array(readFileSync(f)), { seller, lv: LV, kind: 'byt', mandate: empty, address: 'Hlavná 5', signPlace: 'Ružomberku', signDate: '1. 1. 2027', fields: { meter_electricity: '1234', meter_electricity_no: 'SN-77', meter_electricity_note: 'dvojtarif' } } as never);
    const t = paras(out.bytes).join('\n');
    expect(t).toContain('SN-77');
    expect(t).toContain('dvojtarif');
  });
});

describe('firma, jeden kupujúci a vzťah spoluvlastníka v rezervácii', () => {
  const base = { kind: 'dom', broker: BROKER, seller, lv: LV, mandate: empty, price: 1, deposit: 1, deadline: '1. 1. 2027', signPlace: 'Ružomberku', signDate: '1. 1. 2027' };
  for (const file of ['rezervacna_trojdohoda_dom_v2.5.docx', 'Rezervacna-dohoda-dom-express_v2.3.docx']) {
    const model = file.startsWith('Rez') ? 'express' : 'trojdohoda';
    it.skipIf(!existsSync(S))(`${file}: jeden kupujúci = do svojho vlastníctva`, () => {
      const d = { ...base, model, fields: { buyer_name: 'Ján Kupujúci' } } as unknown as ReservationData;
      const t = paras(fillReservationDocx(new Uint8Array(readFileSync(S + 'Rezervácia nehnuteľnosti/' + file)), d).bytes).join('\n');
      expect(t).not.toMatch(/do svojho vlastníctva[ \u00a0]*\/[ \u00a0]*podielového/);
    });
    it.skipIf(!existsSync(S))(`${file}: firma ako kupujúci`, () => {
      const d = { ...base, model, fields: { buyer_company: 'Kupec s.r.o.', buyer_ico: '87654321', buyer_seat: 'Dlhá 2, Žilina' } } as unknown as ReservationData;
      const t = paras(fillReservationDocx(new Uint8Array(readFileSync(S + 'Rezervácia nehnuteľnosti/' + file)), d).bytes).join('\n');
      expect(t).toContain('Kupec s.r.o.');
      expect(t).toContain('87654321');
    });
  }
  it.skipIf(!existsSync(S))('trojdohoda: pri firme sa štátna príslušnosť nepíše, pri osobe ostáva', () => {
    const f = S + 'Rezervácia nehnuteľnosti/rezervacna_trojdohoda_dom_v2.5.docx';
    const run = (fields: Record<string, string>) => paras(fillReservationDocx(new Uint8Array(readFileSync(f)), { ...base, model: 'trojdohoda', fields } as unknown as ReservationData).bytes).filter((x) => /^Štátna príslušnosť/.test(x));
    const person = run({ buyer_name: 'Ján Kupujúci' });
    const firm = run({ buyer_company: 'Kupec s.r.o.', buyer_ico: '87654321' });
    expect(person.length).toBe(firm.length);
    expect(person.filter((x) => /Slovenská republika/.test(x)).length).toBe(firm.filter((x) => /Slovenská republika/.test(x)).length + 1);
    expect(firm.some((x) => /–$/.test(x.trim()))).toBe(true);
  });
  it.skipIf(!existsSync(S))('expres dohoda: vzťah spoluvlastníka sa zaškrtne', () => {
    const f = S + 'Rezervácia nehnuteľnosti/Rezervacna-dohoda-dom-express_v2.3.docx';
    const d = { ...base, model: 'express', coSellers: [seller], fields: { seller2_relation: 'exmanžel/ka' } } as unknown as ReservationData;
    const x = strFromU8(unzipSync(fillReservationDocx(new Uint8Array(readFileSync(f)), d).bytes)['word/document.xml']!);
    expect(x.match(/<w:default w:val="1"\/>/g)?.length).toBe(1);
  });
});
