/**
 * Faktúry makléra voči Rozii (migrácia 0023): maklér nahrá vlastnú PDF faktúru k obchodu so zaúčtovanou províziou.
 * Súbor leží v súkromnom bucket-e, cesta začína ID makléra (kontroluje ju aj databáza). Tu je kontrola súboru a formulára.
 */
import { parseAmount } from './commission';

export const BROKER_INVOICE_BUCKET = 'crm-broker-invoices';
/** Vercel pustí telo požiadavky do 4,5 MB, nechávame rezervu na ostatné polia. */
export const MAX_PDF_BYTES = 4 * 1024 * 1024;

export type BrokerInvoiceStatus = 'nahrata' | 'prijata' | 'vratena';
export const BROKER_INVOICE_STATUS_LABEL: Record<BrokerInvoiceStatus, string> = { nahrata: 'Čaká na kontrolu', prijata: 'Prijatá', vratena: 'Vrátená' };

export interface BrokerInvoiceRow {
  id: string; mandate_id: string; broker_id: string; number: string; issue_date: string; amount: number;
  original_name: string | null; status: BrokerInvoiceStatus; note: string | null; reviewed_at: string | null; created_at: string;
}

/** Súbor je PDF, ak začína „%PDF-“ (typ súboru od prehliadača sa nedá veriť). */
export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length > 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

export const storagePath = (brokerId: string, mandateId: string, fileId: string): string => `${brokerId}/${mandateId}/${fileId}.pdf`;

export type UploadForm =
  | { ok: true; number: string; issueDate: string; amount: number; note: string | null }
  | { ok: false; error: string };

/** Kontrola polí formulára nahratia (tie isté pravidlá vynucuje register_broker_invoice). */
export function parseUploadForm(get: (key: string) => string, today: string): UploadForm {
  const number = get('number').trim();
  if (!number || number.length > 40) return { ok: false, error: 'Uveďte číslo faktúry' };
  const issueDate = get('issue_date').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate) || Number.isNaN(Date.parse(issueDate)) || issueDate > today) return { ok: false, error: 'Skontrolujte dátum faktúry' };
  const amount = parseAmount(get('amount'));
  if (amount == null || Number.isNaN(amount) || amount <= 0 || amount > 10_000_000) return { ok: false, error: 'Skontrolujte sumu faktúry' };
  const note = get('note').trim() || null;
  if (note && note.length > 500) return { ok: false, error: 'Poznámka je príliš dlhá' };
  return { ok: true, number, issueDate, amount, note };
}

/** Názov súboru na zobrazenie: len posledná časť cesty, bez riadiacich znakov, najviac 200 znakov. */
export const cleanFileName = (name: string): string => name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
