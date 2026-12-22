/**
 * Dokumentácia k náboru a žiadosti o zmluvu pre právnika (migrácia 0029).
 * Súbory ležia v súkromnom bucket-e, cesta je <nábor>/<uuid>.<prípona>. Tu je kontrola súboru (podľa obsahu, nie podľa názvu) a popisy.
 */
export const MANDATE_FILE_BUCKET = 'crm-mandate-files';
/** Najväčší súbor v Dokumentácii (0060). Ide priamo do úložiska, preto ho Vercel (telo požiadavky do 4,5 MB) neobmedzuje. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Súbor poslaný cez formulár (návrh zmluvy od právnika): Vercel pustí telo požiadavky do 4,5 MB, nechávame rezervu na ostatné polia. */
export const MAX_FORM_FILE_BYTES = 4 * 1024 * 1024;

export type FileKind = 'lv' | 'totoznost' | 'podklad' | 'plnomocenstvo' | 'energeticky_certifikat' | 'navrh_zmluvy' | 'podpisana_zmluva' | 'obchod' | 'odmena' | 'ine';
export const FILE_KIND_LABEL: Record<FileKind, string> = {
  lv: 'List vlastníctva',
  totoznost: 'Doklad totožnosti',
  podklad: 'Podklad k zmluve',
  plnomocenstvo: 'Plnomocenstvo',
  energeticky_certifikat: 'Energetický certifikát',
  navrh_zmluvy: 'Návrh zmluvy (právnik)',
  podpisana_zmluva: 'Podpísaná zmluva',
  obchod: 'Podklad k obchodu',
  odmena: 'Podklad k vyplateniu odmeny',
  ine: 'Iný dokument',
};
/** Druhy, ktoré vyberá maklér; návrh zmluvy nahráva právnik. */
export const BROKER_KINDS: FileKind[] = ['lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'podpisana_zmluva', 'obchod', 'odmena', 'ine'];
export const LAWYER_KINDS: FileKind[] = ['navrh_zmluvy', 'ine'];

/**
 * Štyri bloky Dokumentácie ako v pôvodnom CRM. Každý druh súboru patrí do práve jedného bloku, takže už nahrané súbory sa len zaradia.
 * Info text pri blokoch je návrh Rozie (v pôvodnom CRM ho nemáme). Blok „odmena“ právnik nevidí (RLS, 0060).
 */
export type BlockId = 'pravna_poziadavka' | 'vypracovana' | 'obchod' | 'odmena';
export interface DocBlock { id: BlockId; title: string; info: string | null; kinds: FileKind[]; defaultKind: FileKind; upload: boolean }
export const DOC_BLOCKS: DocBlock[] = [
  { id: 'pravna_poziadavka', title: 'Podklady k právnej požiadavke', defaultKind: 'lv', upload: true,
    info: 'Dokumenty, z ktorých právnik vypracuje zmluvu: list vlastníctva, doklad totožnosti, plnomocenstvo, energetický certifikát a iné podklady.',
    kinds: ['lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'ine'] },
  { id: 'vypracovana', title: 'Vypracovaná právna požiadavka', defaultKind: 'navrh_zmluvy', upload: false, info: null, kinds: ['navrh_zmluvy'] },
  { id: 'obchod', title: 'Podklady k uplatneniu realitného obchodu', defaultKind: 'obchod', upload: true,
    info: 'Podpísané zmluvy a ďalšie dokumenty k uzavretiu obchodu (rezervačná, kúpna alebo nájomná zmluva, protokol o odovzdaní).',
    kinds: ['podpisana_zmluva', 'obchod'] },
  { id: 'odmena', title: 'Podklady k vyplateniu odmeny', defaultKind: 'odmena', upload: true,
    info: 'Dokumenty potrebné na vyplatenie odmeny (napr. faktúra, potvrdenie o úhrade). Vidí ich len maklér náboru a admin, právnik nie.',
    kinds: ['odmena'] },
];
export const blockOfKind = (kind: string): BlockId => DOC_BLOCKS.find((b) => (b.kinds as string[]).includes(kind))?.id ?? 'pravna_poziadavka';

export const isFileKind = (v: unknown): v is FileKind => typeof v === 'string' && v in FILE_KIND_LABEL;

export type ContractKind = 'kupna' | 'sprostredkovatelska' | 'najomna' | 'rezervacna' | 'ine';
export const CONTRACT_KIND_LABEL: Record<ContractKind, string> = {
  kupna: 'Kúpna zmluva',
  sprostredkovatelska: 'Zmluva o sprostredkovaní',
  najomna: 'Nájomná zmluva',
  rezervacna: 'Rezervačná zmluva',
  ine: 'Iná zmluva',
};
export const isContractKind = (v: unknown): v is ContractKind => typeof v === 'string' && v in CONTRACT_KIND_LABEL;

export type LegalStatus = 'odoslane' | 'prevzate' | 'vratene' | 'vypracovane' | 'zrusene';
export const LEGAL_STATUS_LABEL: Record<LegalStatus, string> = {
  odoslane: 'Čaká na právnika',
  prevzate: 'Právnik spracúva',
  vratene: 'Vrátené na doplnenie',
  vypracovane: 'Vypracované',
  zrusene: 'Zrušené',
};

export interface FileType { mime: string; ext: 'pdf' | 'docx' | 'jpg' | 'png' }

const startsWith = (b: Uint8Array, sig: number[]) => b.length > sig.length && sig.every((v, i) => b[i] === v);

/**
 * Typ súboru zistený z obsahu (typ od prehliadača sa nedá veriť): PDF, JPEG, PNG a DOCX (zip s word/document.xml).
 * Staré .doc, makrá (.docm) a iné archívy sa odmietnu.
 */
export function detectFileType(bytes: Uint8Array): FileType | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: 'pdf' };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png' };
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    // Zip: DOCX má „[Content_Types].xml“ a záznamy „word/“; makrá (vbaProject.bin) odmietame.
    const head = new TextDecoder('latin1').decode(bytes);
    if (head.includes('word/') && head.includes('[Content_Types].xml') && !head.includes('vbaProject')) {
      return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' };
    }
  }
  return null;
}

/** Prípona z názvu súboru (pdf, docx, jpg, png) alebo null. Slúži len na tvar cesty v úložisku; typ sa vždy overí podľa obsahu. */
export function fileExtFromName(name: string): FileType['ext'] | null {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(name.trim());
  const e = m?.[1]?.toLowerCase();
  if (e === 'jpeg') return 'jpg';
  return e === 'pdf' || e === 'docx' || e === 'jpg' || e === 'png' ? e : null;
}

export const mandateFilePath = (mandateId: string, fileId: string, ext: FileType['ext']): string => `${mandateId}/${fileId}.${ext}`;

export const formatSize = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/** Môže maklér pridať žiadosť? Stav „otvorená“ = čaká, spracúva sa alebo je vrátená. */
export const isOpenRequest = (status: string): boolean => status === 'odoslane' || status === 'prevzate' || status === 'vratene';
