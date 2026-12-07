# Podklady: právo a lokálne SEO (návrh, nie právna rada)

Stručný pracovný podklad k redizajnu ROZIA (december 2026). Nie je to hĺbkový prieskum ani stanovisko advokáta.
Každý bod označený **overiť** treba pred ostrým použitím potvrdiť u advokáta alebo v aktuálnom znení predpisu (slov-lex.sk).

## 1. List vlastníctva (LV) a jeho čítanie v CRM

- Čo CRM robí (etapa 2): maklér nahrá výpis LV (PDF s textom alebo HTML), prehliadač z neho vytiahne číslo LV, okres, obec,
  katastrálne územie, parcely registra C/E, stavby, byty, vlastníkov s podielmi a ťarchy. Súbor sa nikam neposiela, na server
  ide len formulár, ktorý maklér skontroloval, a k náboru sa uložia údaje o nehnuteľnosti bez vlastníkov (0015). Rodné čísla sa vždy zahodia (`lib/crm/lv.ts`).
- Výpis z LV na katasterportal.sk je informatívny; na právne úkony (zmluva, vklad) sa používa aktuálny výpis. Pred podpisom
  zmluvy a pred kúpnou zmluvou vždy znovu skontrolovať ťarchy (časť C) a plomby (prebiehajúce konanie). **overiť**, či na
  kúpnu zmluvu stačí elektronický výpis s autorizáciou.
- Parser je overený len na vzorových textoch v `tests/fixtures/` (vymyslené údaje). Prvých 10 skutočných LV z praxe
  (Ružomberok, Liptovský Mikuláš, aj HTML aj PDF) treba prejsť ručne a nájdené rozdiely doplniť do testov.
- Skenované LV (obrázok) text nemajú; OCR je samostatná úloha (napr. Tesseract so slovenčinou alebo platená služba). Pozor na GDPR
  pri posielaní LV tretej strane (vlastníci sú osobné údaje, treba zmluvu so sprostredkovateľom).

## 2. Online potvrdenie zmluvy o sprostredkovaní

- Zmluva o sprostredkovaní so spotrebiteľom uzavretá **mimo prevádzkových priestorov** alebo **na diaľku** spadá pod
  zákon č. 108/2024 Z. z. o ochrane spotrebiteľa (predtým 102/2014): informačné povinnosti pred uzavretím, poučenie o práve
  na odstúpenie (14 dní), súhlas so začatím poskytovania služby pred uplynutím lehoty. **overiť** aktuálne číslo a znenie.
  Šablóny „mimo priestorov“ už v knižnici sú.
- Na zmluvu o sprostredkovaní sa nevyžaduje úradne overený podpis; písomná forma sa dá splniť elektronicky
  (§ 40 ods. 4 Občianskeho zákonníka: podpis elektronickými prostriedkami, ak sa dá určiť obsah a osoba). **overiť**
  pre exkluzívne zmluvy a zmluvné pokuty.
- Rozumné minimum pre „potvrdenie bez cestovania“ (jednoduchý elektronický podpis podľa eIDAS):
  odkaz s jednorazovým tokenom na e-mail, overovací kód cez SMS, zobrazenie celej zmluvy (PDF) s hashom SHA-256,
  zaškrtnutie poučení, záznam auditnej stopy (čas, IP, user-agent, telefón, e-mail, hash dokumentu), potvrdenie
  e-mailom s PDF a auditným listom. Kvalifikovaný podpis (eID, QES) je silnejší, ale pre klientov ťažší.
- V CRM je to zatiaľ len plán (krok „Vygenerovať / poslať na potvrdenie“ je označený Čoskoro).

## 3. AML / KYC

- Realitný maklér je povinná osoba podľa zákona č. 297/2008 Z. z. (AML). Identifikácia a overenie klienta, zistenie
  konečného užívateľa výhod, politicky exponované osoby, uchovávanie 5 rokov, vlastný program činnosti. Krok 1 a 2 v CRM
  preto majú doklad „AML / KYC všetkých predávajúcich / kupujúcich“. AML dotazník je v knižnici šablón.
- Modul AML / KYC v menu je zatiaľ Čoskoro.

## 4. Povinné časti webu (už riešené alebo na kontrolu)

- Zásady ochrany osobných údajov (schválené, `app/[locale]/ochrana-osobnych-udajov`), cookies a lišta súhlasu, obchodné podmienky,
  vyhlásenie o prístupnosti, identifikácia firmy v pätičke (`lib/site.ts`; IČO, sídlo a register sú vyplnené, chýba DIČ a IČ DPH).
- Doplniť: reklamačný poriadok k sprostredkovaniu, informácia o alternatívnom riešení sporov (SOI), cenník služieb. **overiť**.

## 5. Lokálne SEO pre Liptov

Web už má štruktúru `/predaj/[typ]/[lokalita]`, `/prenajom/...`, `/lokality/[mesto]/[cast]`, `/sprievodca`, `/kariera` a JSON-LD
(`lib/jsonld.ts`). Návrh doplnení:

| Zámer | Hlavné výrazy | Kam |
|---|---|---|
| kupujúci | byty Ružomberok, domy Liptovský Mikuláš, pozemky Liptov, chaty Liptov, apartmán Jasná | `/predaj/byty/ruzomberok` a pod. (existuje) |
| predávajúci | predaj bytu Ružomberok, ocenenie nehnuteľnosti Liptov, realitná kancelária Liptovský Mikuláš | `/predat-nehnutelnost`, `/lokality/[mesto]` |
| makléri | maklér Ružomberok práca, realitný maklér Liptov provízia | `/kariera`, `/kariera/kalkulacka-prijmu` |

- Krátke adresy z promptu (`/reality-ruzomberok`, `/chaty-liptov`, `/makler-ruzomberok`) netvoriť ako duplikáty; ak treba,
  len 301 presmerovanie na existujúce stránky.
- Schema.org: `RealEstateAgent` + `LocalBusiness` pre pobočky (Ružomberok, Liptovský Mikuláš) s adresou a otváracími
  hodinami, `RealEstateListing` / `Offer` na detaile nehnuteľnosti, `FAQPage` len kde je FAQ viditeľné na stránke,
  `BreadcrumbList` všade. Overiť v Rich Results Test.
- Google Business Profile pre každú pobočku, rovnaké NAP (meno, adresa, telefón) ako na webe.
- Obsah: sprievodca obcami (Ružomberok, Liptovský Mikuláš, Liptovský Hrádok, Liptovská Mara, Jasná), ceny za m² z vlastných
  predajov (cenová mapa už je), „čo zistiť pred kúpou chaty v rekreačnej oblasti“.
- Rýchlosť na slabom signáli: obrázky AVIF/WebP (už), mapa až na klik (už), sledovať Core Web Vitals vo Vercel Analytics.
