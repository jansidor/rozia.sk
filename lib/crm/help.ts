import type { StaffRole } from './nav';
import { DEAL_STEPS } from './deal';

/**
 * Stránka Pomoc v CRM (/crm/pomoc/): postupy po rolách. Obsah je len text v kóde, nič sa nenačítava z databázy.
 * `roles` obmedzuje, komu sa oddiel ukáže (bez nej všetkým). Pri novom module pridajte oddiel sem a test (tests/help.test.ts)
 * skontroluje, že každý odkaz v texte vedie na existujúcu stránku menu.
 */
export interface HelpSection {
  id: string;
  title: string;
  roles?: StaffRole[];
  /** Odseky textu. */
  body?: string[];
  /** Číslovaný postup. */
  steps?: string[];
  /** Odkaz na stránku v CRM. */
  link?: { href: string; label: string };
  /** Súbor na stiahnutie z /public (napr. PDF návod). */
  download?: { href: string; label: string };
}

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: 'zaciatok', title: 'Prihlásenie a môj účet',
    body: [
      'Prihlasujete sa e-mailom a heslom. Heslo si nastavíte z pozvánky, alebo cez „Zabudnuté heslo“ na prihlasovacej stránke.',
      'Môj účet nájdete dole v bočnom paneli (vaše meno). Tam zmeníte heslo a ako maklér aj svoju dostupnosť: kým ste neprítomný, nové ocenenia z vašej pobočky idú kolegom.',
      'Menu je rovnaké ako v starom CRM: Dashboard, Transakcie, Nehnuteľnosti, Dopyty, Klienti, Kalendár, potom skupina Dokumenty (Používatelia, Pobočky, NB Akadémia, Nastavenia; môže byť zložená, rozbalíte ju kliknutím) a skupina Práca v Rozii (Úlohy, Termíny a lehoty, AML, doklady, notifikácie, pomoc).',
    ],
    link: { href: '/crm/ucet/', label: 'Môj účet' },
  },
  {
    id: 'prvy-den', title: 'Prvý deň v Rozii', roles: ['broker', 'admin'],
    steps: [
      'Prihlásenie: e-mail a heslo z pozvánky. Ak heslo nemáte, na prihlasovacej stránke kliknite na Zabudnuté heslo.',
      'Na plochu telefónu: iPhone (Safari) Zdieľať a Pridať na plochu, Android (Chrome) menu prehliadača a Pridať na plochu.',
      'Upozornenia do telefónu: Môj účet, Upozornenia do telefónu, Zapnúť upozornenia na tomto zariadení. Na iPhone najprv pridajte Roziu na plochu a otvorte ju odtiaľ.',
      'Staré CRM poznáte podľa menu: Dashboard, Transakcie, Nehnuteľnosti, Dopyty, Klienti, Kalendár, Dokumenty a NB Akadémia sú v Rozii pod rovnakými názvami.',
      'Prvý nábor: tlačidlo Nový nábor nehnuteľnosti hore (na telefóne Nábor), potom Z listu vlastníctva (nahráte PDF z katastra), Z hlasu alebo Ručne.',
      'Chat na Prehľade: spoločný chat vidia všetci kolegovia (je aj nástenkou), súkromné správy vidia len dvaja. Údaje klientov, heslá ani rodné čísla do chatu nepíšte.',
      'Kalendár: tlačidlom Pridať udalosť zapíšete vlastnú udalosť, filter ukáže len vybrané druhy. Súkromnú udalosť vidíte len vy.',
      'Tlačidlo + vpravo dole na každej stránke: AI Rozia (poradí, kde čo nájdete), rýchle akcie a Nahlásiť problém.',
      'AI Rozia vie aj pracovať s vašimi inzerátmi, úlohami, kalendárom a termínmi náborov (napr. „čo mám dnes“, „dom v Trnave je predaný“). Zmenu vždy najprv ukáže a zapíše sa až po tlačidle Potvrdiť zmenu.',
      'Do názvov úloh a do AI nepíšte mená klientov, uveďte radšej nehnuteľnosť (napr. „majiteľ, dom Trnava“). Rozia mená klientov pred odoslaním k AI nahradí takýmto označením, ale nezachytí každé meno (napr. také, ktoré v Rozii nie je ako klient). Vy v Rozii vidíte pôvodný text.',
    ],
    download: { href: '/navod/Prvy-den-v-Rozii.pdf', label: 'Stiahnuť návod Prvý deň v Rozii (PDF, 2 strany)' },
  },
  {
    id: 'inzeraty', title: 'Inzeráty a portály', roles: ['broker', 'admin'],
    steps: [
      'Inzerát vytvoríte v detaile náboru tlačidlom Vytvoriť inzerát. Názov, typ, cena a plocha sa prevezmú z náboru.',
      'Popis vám pomôže napísať tlačidlo Navrhnúť popis (AI): z údajov vo formulári napíše návrh. Skontrolujte ho a použite alebo zahoďte, nič sa neukladá samo.',
      'Doplňte obec, popis a parametre, nahrajte fotky a zmeňte stav na Aktívny. Prvá fotka je hlavná.',
      'Nehnutelnosti.sk vyžaduje údaje navyše (druh, obec z ich zoznamu, rok výstavby, siete). Doplníte ich v inzeráte cez Údaje pre portál. Čo Rozia nájde v pracovnom liste, liste vlastníctva, nábore alebo v texte inzerátu, predvyplní a pri poli ukáže zdroj. Skontrolujte to a uložte. Čo nie je jednoznačné, ostane prázdne. Čo ktorému inzerátu chýba, ukáže Inzeráty → Nehnutelnosti.sk: čo treba doplniť.',
      'Fotku upravenú AI alebo vizualizáciu označte pod fotkou (Označiť fotku). Portál to vyžaduje a za označenie zodpovedá inzerent.',
      'Pri portáli kliknite na Potvrdiť zverejnenie. Kým portál nie je napojený, stiahnite balík inzerátu (text a fotky), vložte ho na portál ručne a zapíšte odkaz a počet zobrazení.',
      'Keď obchod uzavriete alebo sa s klientom nedohodnete, inzerát v Rozii sa označí sám. Na portáli ho treba stiahnuť.',
      'Rozia každé ráno skontroluje realitynb.sk. Keď sa tam zmení cena alebo stav, inzerát sa označí a v jeho detaile zmenu prevezmete, alebo ponecháte údaje v Rozii.',
    ],
    link: { href: '/crm/inzeraty/', label: 'Inzeráty' },
  },
  {
    id: 'dokumentacia', title: 'Dokumentácia a zmluvy od právnika', roles: ['broker', 'admin'],
    steps: [
      'V detaile náboru otvorte záložku Dokumentácia. Má štyri bloky: Podklady k právnej požiadavke, Vypracovaná právna požiadavka, Podklady k uplatneniu realitného obchodu a Podklady k vyplateniu odmeny. Súbor presuňte na plochu vpravo alebo naň kliknite, nahrá sa hneď: PDF, Word, JPG alebo PNG do 20 MB.',
      'Vyberte druh zmluvy, napíšte pokyny (strany, cena, podmienky) a kliknite na Odoslať právnikovi. Rodné čísla do pokynov nezadávajte.',
      'Právnik žiadosť prevezme a nahrá návrh zmluvy, ktorý uvidíte v bloku Vypracovaná právna požiadavka. Ak mu niečo chýba, vráti ju s dôvodom: doplňte podklady a odošlite znova.',
      'Počas spracovania právnikom dokumenty zmazať nemôžete. Pri uzavretí náboru ako nedohodnutého sa dokumenty zmažú.',
    ],
  },
  {
    id: 'hlas', title: 'Hlasový záznam náboru', roles: ['broker', 'admin'],
    steps: [
      'Pri novom nábore zvoľte Z hlasu, na pracovnom liste je hlasový záznam hore. Potvrďte, že klient so záznamom súhlasil, a nahrajte hlas (alebo súbor, alebo vložte text).',
      'Rozia záznam prepíše a navrhne vyplnenie polí. Návrh vložíte do listu tlačidlom, polia sú označené zelene.',
      'Skontrolujte ich a list uložte. Nahrávka sa neukladá, rodné čísla sa z prepisu vymažú.',
    ],
  },
  {
    id: 'pravnik', title: 'Žiadosti o zmluvy', roles: ['lawyer', 'admin'],
    steps: [
      'V zozname Žiadosti o zmluvy sú nábory, ktoré vám maklér odoslal. Otvorte žiadosť, pozrite údaje a dokumenty a kliknite na Prevziať.',
      'Nahrajte návrh zmluvy a označte žiadosť ako vypracovanú. Ak niečo chýba, vráťte ju makléra s dôvodom.',
      'Vidíte len žiadosti, ktoré vám boli odoslané, nič iné z CRM.',
    ],
    link: { href: '/crm/pravnik/', label: 'Žiadosti o zmluvy' },
  },
  {
    id: 'ocenenia', title: 'Ocenenia a nepridelené', roles: ['broker'],
    steps: [
      'Ocenenia z nacenime.sk, ktoré vám pridelil admin, nájdete v Moje ocenenia. Ozvite sa klientovi.',
      'Nepridelené ocenenia si môže vziať ten, kto klikne prvý. Limit je jedno prevzatie za 24 hodín, dohodnite sa s kolegami.',
      'Z ocenenia vytvoríte nábor tlačidlom na jeho detaile.',
    ],
    link: { href: '/crm/ocenenia/', label: 'Moje ocenenia' },
  },
  {
    id: 'pridelenie', title: 'Prideľovanie ocenení a dopyty z webu', roles: ['admin'],
    steps: [
      'Nové ocenenia čakajú v Na pridelenie. Systém navrhne pobočku podľa obce, vyberiete makléra a potvrdíte.',
      'Správy z formulárov webu (kontakt, kariéra, dopyt k inzerátu) sú v Dopyty z webu. Mažú sa po lehote z Nastavení.',
    ],
    link: { href: '/crm/pridelenie/', label: 'Na pridelenie' },
  },
  {
    id: 'nabor', title: 'Nový nábor nehnuteľnosti', roles: ['broker', 'admin'],
    steps: [
      'Kliknite na „Nový nábor nehnuteľnosti“ (tlačidlo hore, na telefóne Nábor).',
      'Z listu vlastníctva: nahrajte PDF, údaje sa načítajú priamo vo vašom prehliadači, súbor ani rodné čísla sa neukladajú. Údaje z LV sú návrh, porovnajte ich s výpisom.',
      'Ručne: pre novostavbu alebo keď LV ešte nemáte.',
      'Vyberte typ nehnuteľnosti a predaj alebo prenájom. CRM navrhne potrebné dokumenty a otvorí pracovný list.',
    ],
    link: { href: '/crm/nabory/', label: 'Nehnuteľnosti' },
  },
  {
    id: 'kroky', title: `Postup obchodu v ${DEAL_STEPS.length} krokoch`, roles: ['broker', 'admin'],
    body: ['Detail každého náboru ukazuje časovú os obchodu. Krok posúvate o jeden dopredu alebo späť, pri každom sú doklady na odškrtnutie. Admin môže nastaviť ľubovoľný krok.'],
    steps: DEAL_STEPS.map((s) => `${s.title}.`),
  },
  {
    id: 'uzavretie', title: 'Uzavretie obchodu', roles: ['broker', 'admin'],
    body: [
      'V poslednom kroku potvrdíte uzavretie, nábor sa potom zamkne (len na čítanie). Znovu otvoriť ho môže len admin a len keď provízia ešte nie je vyplatená.',
    ],
  },
  {
    id: 'doklady', title: 'Kontrola dokladov', roles: ['broker', 'admin'],
    steps: [
      'Pri každom nábore CRM podľa typu nehnuteľnosti a transakcie vie, ktoré doklady sú povinné a ktoré odporúčané (pravidlá riadi admin).',
      'Doklad, ktorý máte podpísaný, označíte ako Prijatý. Ak ho klient nepotrebuje, označíte ho ako Nepotrebný a napíšete prečo.',
      'Admin prijatý doklad skontroluje. Skontrolovaný doklad už maklér nemení.',
      'Prehľad ukazuje nábory s chýbajúcimi povinnými dokladmi. CRM eviduje len stav dokladu, nie jeho obsah.',
    ],
    link: { href: '/crm/doklady/', label: 'Kontrola dokladov' },
  },
  {
    id: 'klienti', title: 'Klienti', roles: ['broker', 'admin'],
    steps: [
      'Zoznam ukazuje vašich klientov (admin všetkých). Hľadáte podľa mena, telefónu alebo e-mailu.',
      'V detaile klienta je kontakt, jeho nábory a poznámky z komunikácie. Do poznámok nepíšte rodné čísla ani čísla dokladov.',
      'V detaile klienta zapíšte v bloku Čo hľadá kritériá (typ, obce, cena, plocha, izby). Rozia pod nimi ukáže aktívne inzeráty, ktoré im zodpovedajú.',
      'Po telefonáte použite v detaile klienta Záznam z hovoru: nahovoríte alebo vložíte poznámky a Rozia urobí zhrnutie a navrhne ďalší krok. Po kontrole sa uloží ako poznámka a úloha. Nahráva sa len vaša diktovaná poznámka, nie samotný hovor.',
      'Klientov z importu bez makléra vidí admin v zobrazení Nepridelení a v detaile im pridelí makléra.',
    ],
    link: { href: '/crm/klienti/', label: 'Klienti' },
  },
  {
    id: 'ulohy', title: 'Úlohy a pipeline', roles: ['broker', 'admin'],
    steps: [
      'V Úlohách si zapíšete, čo treba spraviť a dokedy. Zoznam je zoradený: po termíne, dnes, najbližších 7 dní, neskôr. Fajkou úlohu splníte, košom zmažete.',
      'Admin môže úlohu zadať konkrétnemu maklérovi a prepnúť zobrazenie na všetky úlohy. Do úloh nepíšte rodné čísla ani čísla dokladov.',
      'V detaile náboru je Záznam z obhliadky: nahovoríte alebo vložíte poznámky a Rozia urobí zhrnutie a navrhne ďalší krok. Po kontrole sa uloží ako poznámka a úloha.',
      'Pipeline obchodov ukazuje vaše aktívne obchody podľa 7 krokov. Červený počet dní znamená, že obchod stojí v kroku viac ako 14 dní. Očakávaná provízia je len odhad (cena × %), skutočná je v Provízie.',
      'Vo Výkone si nastavíte cieľ na štvrťrok: výplatu v eurách, počet obchodov alebo oboje. Pruh ukazuje plnenie zo zaúčtovaných provízií a uzavretých obchodov a či pri terajšom tempe cieľ vyjde.',
      'Termíny a lehoty ukazujú rezervácie a zmluvy vašich aktívnych náborov od najbližšej lehoty: po termíne, dnes, najbližšie 3 dni, do 7 dní a neskôr. V menu je pri nich počet tých, ktoré sú po termíne alebo do 3 dní. Každé ráno vám príde aj e-mail s lehotami po termíne a do 3 dní.',
      'Kalendár ukazuje termíny vašich úloh po mesiacoch, aj obhliadky zo záznamu, a termíny aktívnych náborov: lehotu z rezervačnej dohody a koniec zmluvy o sprostredkovaní (zapíšu sa sami pri vygenerovaní dokumentu) a termíny, ktoré pridáte v detaile náboru v bloku Termíny a lehoty. Úlohe môžete dať čas (napr. obhliadka o 14:30), v kalendári aj v súbore .ics sa potom zobrazí ako hodinová udalosť. Tlačidlom Prepojiť s mojím kalendárom (Môj účet) zapnete súkromnú adresu, ktorú si pridáte do Google, Apple alebo Outlook kalendára a termíny sa tam potom aktualizujú sami (len na čítanie, názov a dátum bez poznámok; adresu môžete kedykoľvek vymeniť alebo vypnúť). Stiahnuť .ics je jednorazový súbor, neaktualizuje sa sám.',
      'Rozia sa dá pridať na plochu telefónu: v Chrome (Android) zvoľte Pridať na plochu, v Safari (iPhone) Zdieľať a Pridať na plochu. Otvorí sa na celú obrazovku a pri ikone sú skratky Nový nábor, Úlohy a Klienti. Údaje sa neukladajú offline, treba pripojenie.',
    ],
    link: { href: '/crm/ulohy/', label: 'Úlohy' },
  },
  {
    id: 'aml', title: 'AML / KYC', roles: ['broker', 'admin'],
    steps: [
      'Pri každom nábore zapíšte predávajúceho (a kupujúceho, keď je známy): kto je označený (napr. „Predávajúci 1“), či máte AML dotazník a či ste overili totožnosť.',
      'Uveďte spôsob overenia (osobne, videohovor, cez overovateľa) a riziko. Pri vysokom riziku admin pri schválení napíše dôvod.',
      'Admin záznam schváli alebo zamietne. Schválený záznam už maklér nemení.',
      'CRM neukladá rodné čísla, čísla dokladov ani kópie dokladov, do poznámky ich nepíšte.',
    ],
    link: { href: '/crm/aml/', label: 'AML / KYC' },
  },
  {
    id: 'notifikacie', title: 'Notifikácie', roles: ['broker', 'admin', 'finance'],
    steps: [
      'V menu pri položke Notifikácie vidíte počet neprečítaných upozornení.',
      'Upozornenie príde pri novom dopyte z webu (admin), zmene kroku obchodu, zaúčtovanej alebo vyplatenej provízii, žiadosti o dobropis a nahratej faktúre makléra.',
      'Upozornenie nedostanete na zmenu, ktorú ste urobili sami. Prečítané upozornenia sa po 90 dňoch zmažú.',
    ],
    link: { href: '/crm/notifikacie/', label: 'Notifikácie' },
  },
  {
    id: 'provizie', title: 'Provízie, výpis a denník', roles: ['broker', 'admin'],
    body: [
      'Po uzavretí obchodu admin zaúčtuje províziu podľa faktúry. Váš podiel určuje vaša kariérna úroveň, teda počet uzavretých obchodov pred týmto obchodom (predaj od 4 000 € hrubej odmeny je celý obchod, od 2 000 € pol obchodu, menej sa nepočíta): od 40 % pre Juniora až po 70 % pre Elitného makléra. Viac ako 70 % nie je.',
      'Výpis provízií je výpis za mesiac alebo rok, dá sa vytlačiť alebo uložiť ako PDF. Denník pohybov ukazuje každú zmenu provízie (zaúčtovanie, opravu, výplatu).',
    ],
    link: { href: '/crm/provizie/', label: 'Provízie' },
  },
  {
    id: 'faktury', title: 'Faktúry a dobropisy', roles: ['broker', 'admin', 'finance'],
    body: [
      'Faktúry za provízie z uzavretých obchodov sa vystavujú z modulu Faktúry, PDF získate tlačou stránky faktúry.',
      'O dobropis žiadate na detaile faktúry. Admin žiadosť schváli alebo zamietne, po schválení sa vystaví dobropis k pôvodnej faktúre.',
    ],
    link: { href: '/crm/faktury/', label: 'Faktúry' },
  },
  {
    id: 'financovanie', title: 'Financovanie', roles: ['finance', 'admin'],
    body: [
      'V Financovaní sú všetky začaté nábory zo všetkých pobočiek. Zelené sú tie, kde klient chce financovanie cez nás. Na detaile uvidíte kontakt klienta (každé zobrazenie sa zapíše do auditu) a nastavíte stav financovania.',
    ],
    link: { href: '/crm/financovanie/', label: 'Financovanie' },
  },
  {
    id: 'tim', title: 'Tím a nastavenia', roles: ['admin'],
    body: [
      'V Tíme pozývate ľudí, nastavujete roly, pobočky a dostupnosť. Zoznam pobočiek s adresou, telefónom a e-mailom je v Pobočkách; tam ich admin pridáva a upravuje. Pobočku, v ktorej sú ľudia alebo záznamy, nemažeme, len ju vypneme. Každá zmena ide do auditu. Nastavenia riadia prideľovanie ocenení a lehoty uchovávania údajov.',
    ],
    link: { href: '/crm/tim/', label: 'Používatelia' },
  },
  {
    id: 'dennik-prace', title: 'Prehľad, hľadanie a Transakcie', roles: ['broker', 'admin'],
    body: [
      'Prehľad (Dashboard) je úvodná stránka: úlohy a termíny na dnes, novinky a rýchle akcie.',
      'Hľadanie je v hornej lište na každej stránke. Nájde klientov a nehnuteľnosti podľa mena, telefónu, e-mailu, názvu, adresy alebo čísla LV.',
      'Transakcie sú uzavreté obchody a ich provízia. Maklér vidí vlastné obchody, manažér a admin všetky. Sumy zapisuje admin v Províziách, tu sa len zobrazujú.',
    ],
    link: { href: '/crm/transakcie/', label: 'Transakcie' },
  },
  {
    id: 'dopyty', title: 'Dopyty', roles: ['broker', 'admin'],
    body: [
      'Dopyty ukazujú, čo klienti hľadajú: dopyty zapísané v Rozii, správy z formulárov na webe rozia.sk aj ocenenia z nacenime.sk, všetko v jednom zozname.',
    ],
    link: { href: '/crm/dopyty/', label: 'Dopyty' },
  },
  {
    id: 'kalendar', title: 'Kalendár a termíny', roles: ['broker', 'admin'],
    steps: [
      'Kalendár ukazuje termíny vašich úloh a náborov: lehotu rezervácie, koniec zmluvy o sprostredkovaní a ďalšie. Úlohu pridáte v Úlohách, termín náboru v detaile náboru alebo vygenerovaním zmluvy.',
      'Termíny a lehoty zobrazia lehoty rezervácií a zmlúv vašich aktívnych náborov od najbližšej. Každé ráno vám príde aj e-mail s lehotami do 3 dní.',
      'Kalendár si môžete odoberať vo vlastnom Google, Apple alebo Outlook kalendári cez súkromnú adresu v Kalendári. Prenáša sa len názov a dátum, kalendár slúži len na čítanie a zmeny sa objavia do niekoľkých hodín.',
    ],
    link: { href: '/crm/kalendar/', label: 'Kalendár' },
  },
  {
    id: 'vykon', title: 'Výkon', roles: ['broker', 'admin'],
    body: [
      'Výkon ukazuje ocenenia, nábory, obchody a provízie za zvolené obdobie (30 dní, 90 dní, 12 mesiacov, rok alebo vlastný rozsah) a porovnanie s predošlým obdobím. Maklér vidí svoj výkon, admin výkon maklérov.',
    ],
    link: { href: '/crm/vykon/', label: 'Výkon' },
  },
  {
    id: 'dokumenty-firmy', title: 'Vzory dokumentov, Google Disk a Akadémia', roles: ['broker', 'admin'],
    body: [
      'Zmluvy a dokumenty: v menu vyberiete nábor a pri každej zmluve (sprostredkovanie, rezervácia, kúpna, nájomná, plnomocenstvá, protokol) kliknete na Vytvoriť. Rozia ju vyplní z klienta, náboru a LV a stiahnete ju vo Worde. Čo nevie, ostane bodkované.',
      'Vzory dokumentov (Šablóny) sú prázdne vzory z firemnej knižnice na stiahnutie. Stiahnutím sa nič nevypĺňa ani neukladá ku klientovi.',
      'Google Disk je váš priečinok vo firemnom Google Disku NajBývania. Nahrávajte doň fotky a videá z nehnuteľností alebo na propagáciu. Firma vám tam necháva podklady a hotové videá a fotografie.',
      'NB Akadémia je vzdelávanie maklérov NajBývania.',
    ],
    link: { href: '/crm/sablony/', label: 'Vzory dokumentov' },
  },
  {
    id: 'udaje', title: 'Ochrana osobných údajov',
    body: [
      'Rodné čísla a čísla dokladov do CRM nezadávajte, CRM ich neukladá ani nepotrebuje. Dopíšte ich ručne do dokumentu.',
      'Maklér vidí len svoje nábory a svoje provízie. Financie vidia len financovanie a faktúry. Archivované nábory sa po 24 mesiacoch anonymizujú.',
    ],
  },
  {
    id: 'podpora', title: 'Niečo nefunguje?',
    body: [
      `Kliknite na tlačidlo + vpravo dole na ľubovoľnej stránke a vyberte „Nahlásiť problém“ a napíšte, čo nefunguje. Stránku, na ktorej ste, pošleme spolu s hlásením. Heslá, rodné čísla ani údaje klientov do hlásenia nepíšte.`,
      'V hlásení uveďte, čo ste klikli a čo sa stalo, pomôže to nájsť chybu.',
    ],
  },
];

export const helpFor = (role: StaffRole): HelpSection[] => HELP_SECTIONS.filter((s) => !s.roles || s.roles.includes(role));
