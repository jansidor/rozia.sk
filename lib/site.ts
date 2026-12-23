/**
 * Jediný zdroj pravdy pre identitu a obchodné parametre Rozie.
 * Hodnota `null` = údaj zatiaľ nemáme → príslušný blok sa na webe NEZOBRAZÍ
 * (žiadne vymyslené čísla v produkcii). Doplňte pred spustením.
 */
export const site = {
  name: 'Rozia',
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://rozia.sk').replace(/\/$/, ''),
  email: 'info@rozia.sk',
  /** Hlavný telefón v tvare „+421 9xx xxx xxx“. */
  phone: '+421 951 161 561' as string | null,
  city: 'Ružomberok',
  /** Provízia v % z predajnej ceny vrátane DPH (blok transparentnosti). Provízia patrí výlučne NajBývaniu; Rozia je systém (značka), nie samostatný subjekt. */
  commissionPercent: null as number | null,
  /** Zákonná identifikácia (§ 4 zák. 22/2004 Z. z.). */
  legal: {
    companyName: 'NajBývanie Ružomberok, s. r. o.' as string | null,
    seat: 'K. Sidora 737/49, 034 01 Ružomberok' as string | null,
    ico: '57 147 507' as string | null,
    /** DIČ zatiaľ nie je pridelené, doplní sa neskôr (kým je null, nezobrazuje sa). */
    dic: null as string | null,
    /** Prevádzkovateľ nie je platiteľ DPH, IČ DPH sa neuvádza (nechať null). */
    icDph: null as string | null,
    register: 'Obchodný register Okresného súdu Žilina, oddiel Sro, vložka č. 88490/L' as string | null,
    supervisor:
      'Slovenská obchodná inšpekcia, Inšpektorát SOI pre Žilinský kraj, Predmestská 71, 011 79 Žilina',
  },
  /** Koľko predajov so súhlasom klienta treba, aby sa ukázal pás dôkazov. */
  minSalesForStats: 5,
  /** Model spolupráce s maklérmi – vstupy kalkulačky príjmu. */
  career: {
    /** Úrovne ako v Rozii (career_levels, 0065 a 0068): podiel makléra podľa počtu uzavretých obchodov. */
    tiers: [
      { name: 'Junior maklér', from: 0, share: 0.4 },
      { name: 'Maklér', from: 3, share: 0.45 },
      { name: 'Senior maklér', from: 7, share: 0.51 },
      { name: 'Výkonný maklér', from: 13, share: 0.58 },
      { name: 'Expert maklér', from: 23, share: 0.65 },
      { name: 'Elitný maklér', from: 33, share: 0.7 },
    ],
    monthlyFee: 49,
    freeMonths: 3,
  },
} as const;

export type Site = typeof site;
export const legalReady = Boolean(site.legal.companyName && site.legal.ico && site.legal.seat);

/**
 * Ktoré právne dokumenty schválil majiteľ (advokát). Neschválený dokument sa ukazuje ako návrh, nie je v sitemape a neindexuje sa,
 * aj keď je identifikácia prevádzkovateľa vyplnená. Zásady ochrany osobných údajov boli schválené 24. 11. 2026.
 */
export const approvedDocuments = { privacy: true, terms: true } as const;
