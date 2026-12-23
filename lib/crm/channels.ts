/** Komunikačné kanály pri obchodnom prípade (0066). Čisté funkcie a texty, aby sa dali testovať. */
export type Channel = 'manazer' | 'pravnik' | 'uctovnik';

export const CHANNELS: { value: Channel; label: string; hint: string }[] = [
  { value: 'manazer', label: 'Maklér a manažér', hint: 'Správy pre manažéra (zatiaľ admin).' },
  { value: 'pravnik', label: 'Maklér a právnik', hint: 'Správy k zmluve pre právnika, ktorý má k nehnuteľnosti žiadosť.' },
  { value: 'uctovnik', label: 'Maklér a účtovník', hint: 'Správy pre Financie (provízie, faktúry, financovanie).' },
];

export const isChannel = (v: string): v is Channel => CHANNELS.some((c) => c.value === v);

export interface ChannelMessage { id: string; author_name: string; author_role: string; body: string; created_at: string; mine: boolean }

const ROLE_SK: Record<string, string> = { admin: 'admin', broker: 'maklér', lawyer: 'právnik', finance: 'financie' };
export const authorLabel = (m: Pick<ChannelMessage, 'author_name' | 'author_role' | 'mine'>): string =>
  m.mine ? 'Vy' : `${m.author_name}${ROLE_SK[m.author_role] ? ` (${ROLE_SK[m.author_role]})` : ''}`;
