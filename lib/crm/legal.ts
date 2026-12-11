/**
 * Dokumentácia k náboru a žiadosti o zmluvu pre právnika (migrácia 0029).
 * Súbory ležia v súkromnom bucket-e, cesta je <nábor>/<uuid>.<prípona>. Tu je kontrola súboru (podľa obsahu, nie podľa názvu) a popisy.
 */
export const MANDATE_FILE_BUCKET = 'crm-mandate-files';
/** Vercel pustí telo požiadavky do 4,5 MB, nechávame rezervu na ostatné polia. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

export type FileKind = 'lv' | 'totoznost' | 'podklad' | 'plnomocenstvo' | 'energeticky_certifikat' | 'navrh_zmluvy' | 'podpisana_zmluva' | 'ine';
export const FILE_KIND_LABEL: Record<FileKind, string> = {
  lv: 'List vlastníctva',
  totoznost: 'Doklad totožnosti',
  podklad: 'Podklad k zmluve',
  plnomocenstvo: 'Plnomocenstvo',
  energeticky_certifikat: 'Energetický certifikát',
  navrh_zmluvy: 'Návrh zmluvy (právnik)',
  podpisana_zmluva: 'Podpísaná zmluva',
  ine: 'Iný dokument',
};
/** Druhy, ktoré vyberá maklér; návrh zmluvy nahráva právnik. */
export const BROKER_KINDS: FileKind[] = ['lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'podpisana_zmluva', 'ine'];
export const LAWYER_KINDS: FileKind[] = ['navrh_zmluvy', 'ine'];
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

export const mandateFilePath = (mandateId: string, fileId: string, ext: FileType['ext']): string => `${mandateId}/${fileId}.${ext}`;

export const formatSize = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/** Môže maklér pridať žiadosť? Stav „otvorená“ = čaká, spracúva sa alebo je vrátená. */
export const isOpenRequest = (status: string): boolean => status === 'odoslane' || status === 'prevzate' || status === 'vratene';
