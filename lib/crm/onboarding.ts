/** „Začíname“ na Prehľade makléra: tri kroky k prvému úžitku. Čisté funkcie, aby sa dali testovať; nič sa neukladá okrem skrytia v cookie. */

export const START_HIDDEN_COOKIE = 'rozia_zaciatok_skryty';

export interface StartStep { key: 'klienti' | 'nehnutelnost' | 'uloha'; title: string; hint: string; href: string; cta: string; done: boolean }

export interface StartCounts { clients: number; mandates: number; tasks: number }

export function startSteps(c: StartCounts): StartStep[] {
  return [
    { key: 'klienti', title: 'Pridajte klientov', hint: 'Nahrajte tabuľku (CSV) zo starého systému alebo z Excelu. Duplicity sa skontrolujú.', href: '/crm/klienti/import/', cta: 'Importovať klientov', done: c.clients > 0 },
    { key: 'nehnutelnost', title: 'Založte prvú nehnuteľnosť', hint: 'Najrýchlejšie z listu vlastníctva (LV), alebo ručne.', href: '/crm/nabory/novy/', cta: 'Nová nehnuteľnosť', done: c.mandates > 0 },
    { key: 'uloha', title: 'Zapíšte si prvú úlohu', hint: 'Napríklad zavolať klientovi. Rozia vám ju pripomenie na Prehľade.', href: '/crm/ulohy/', cta: 'Pridať úlohu', done: c.tasks > 0 },
  ];
}

/** Ukáže sa, kým nie je hotové všetko a maklér ho neskryl. */
export function showStart(steps: StartStep[], hidden: boolean): boolean {
  return !hidden && steps.some((s) => !s.done);
}
