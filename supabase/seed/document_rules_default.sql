-- Východiskové pravidlá návrhu dokumentov podľa knižnice šablón NajBývania (docs/crm2-import.md, kapitola pravidlá).
-- Spúšťa sa RUČNE na stagingu po migrácii 0011 a po nahraní šablón (scripts/seed-templates.mjs). Nie je súčasťou migrácií ani CI,
-- lebo pravidlá sú PREDPOKLAD, ktorý potvrdí Radovan (a advokát pri AML). Admin ich potom upravuje v CRM bez programovania.
-- Idempotentné: riadok sa nepridá, ak už existuje rovnaký kód, podmienka a fáza.
-- Kódy sú kódy RODÍN šablón (family) alebo samostatných šablón; musia sedieť s `scripts/lib/templates.mjs`.

insert into document_rules (template_code, requirement, when_cond, position, stage)
select v.code, v.req, v.cond::jsonb, v.pos, v.stage
  from (values
    -- každý nábor
    ('aml-dotaznik-makler',                   'povinna',    '{}',                                                  1, 'nabor'),
    ('zaznam-o-obhliadke',                    'odporucana', '{}',                                                 30, 'nabor'),
    ('pnz-poziadavka-na-zmluvu',              'odporucana', '{}',                                                 31, 'nabor'),
    -- zmluva o sprostredkovaní podľa transakcie (rodiny; maklér vyberie variant)
    ('zmluva-o-sprostredkovani-predaja',      'povinna',    '{"transaction":"predaj"}',                            0, 'nabor'),
    ('zmluva-o-sprostredkovani-prenajmu',     'povinna',    '{"transaction":"prenajom"}',                          0, 'nabor'),
    -- pracovné listy podľa typu
    ('pracovny-list-byt',                     'odporucana', '{"property_type":"byty"}',                           20, 'nabor'),
    ('pracovny-list-dom',                     'odporucana', '{"property_type":["domy","chaty"]}',                 20, 'nabor'),
    ('pracovny-list-pozemok',                 'odporucana', '{"property_type":"pozemky"}',                        20, 'nabor'),
    ('pracovny-list-stavba',                  'odporucana', '{"property_type":["stavba","stavby"]}',                         20, 'nabor'),
    ('pracovny-list-komercny-priestor',       'odporucana', '{"property_type":["komercnypriestor","komercnepriestory"]}',               20, 'nabor'),
    -- byt, predaj: energie a voda
    ('plnomocenstvo-prehlasenie-energii-byt', 'odporucana', '{"property_type":"byty","transaction":"predaj"}',   10, 'nabor'),
    ('prepis-elektriny',                      'odporucana', '{"property_type":"byty","transaction":"predaj"}',   11, 'nabor'),
    ('prepis-plynu',                          'odporucana', '{"property_type":"byty","transaction":"predaj"}',   12, 'nabor'),
    ('prepis-vody',                           'odporucana', '{"property_type":"byty","transaction":"predaj"}',   13, 'nabor'),
    -- dom, predaj
    ('plnomocenstvo-prehlasenie-energii-dom', 'odporucana', '{"property_type":["domy","chaty"],"transaction":"predaj"}', 10, 'nabor'),
    ('plnomocenstvo-prevod-domu',             'odporucana', '{"property_type":"domy","transaction":"predaj"}',   14, 'nabor'),
    ('prepis-elektriny',                      'odporucana', '{"property_type":["domy","chaty"],"transaction":"predaj"}', 11, 'nabor'),
    ('prepis-plynu',                          'odporucana', '{"property_type":["domy","chaty"],"transaction":"predaj"}', 12, 'nabor'),
    ('prepis-vody',                           'odporucana', '{"property_type":["domy","chaty"],"transaction":"predaj"}', 13, 'nabor'),
    -- prenájom (Nájom plus)
    ('informacny-list-zaujemca',              'odporucana', '{"transaction":"prenajom"}',                         21, 'nabor'),
    ('n-plus-checklist',                      'odporucana', '{"transaction":"prenajom"}',                         22, 'nabor'),
    ('cennik-doplnkovych-sluzieb',            'odporucana', '{"transaction":"prenajom"}',                         23, 'nabor'),
    -- rezervácia kupujúceho (zatiaľ len v knižnici, pripravené pre budúcu obrazovku)
    ('trojdohoda',                            'odporucana', '{"transaction":"predaj"}',                           40, 'rezervacia'),
    ('express-dohoda',                        'odporucana', '{"transaction":"predaj"}',                           41, 'rezervacia'),
    -- po predaji
    ('preberaci-protokol-predaj',             'odporucana', '{"transaction":"predaj"}',                           50, 'po_predaji')
  ) as v(code, req, cond, pos, stage)
 where not exists (
   select 1 from document_rules r where r.template_code = v.code and r.when_cond = v.cond::jsonb and r.stage = v.stage
 );

-- Východiskové pravidlo z 0005 (zmluva o sprostredkovaní PREDAJA pri každom nábore) by ponúklo predajnú zmluvu aj pri prenájme.
-- Nahrádzajú ho pravidlá podľa transakcie vyššie, preto sa vypne (nemaže sa, admin ho môže znova zapnúť).
update document_rules set active = false
 where template_code = 'zmluva-o-sprostredkovani-predaja' and when_cond = '{}'::jsonb and stage = 'nabor';
