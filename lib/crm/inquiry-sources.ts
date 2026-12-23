/** Zdroje v zozname Dopyty. Admin vidí aj dopyty z webu; maklér len svoje (CRM a Nacenime). */
export type InquirySource = 'vsetky' | 'crm' | 'web' | 'nacenime';

const ALL: { value: InquirySource; label: string }[] = [
  { value: 'vsetky', label: 'Všetky' },
  { value: 'crm', label: 'Z CRM' },
  { value: 'nacenime', label: 'Z Nacenime' },
  { value: 'web', label: 'Z webu' },
];

export const inquirySources = (isAdmin: boolean) => ALL.filter((s) => isAdmin || s.value !== 'web');

/** Zdroj z odkazu (?zdroj=), neplatný alebo nepovolený sa zmení na „vsetky“. */
export function parseInquirySource(raw: string | undefined, isAdmin: boolean): InquirySource {
  return inquirySources(isAdmin).find((s) => s.value === raw)?.value ?? 'vsetky';
}
