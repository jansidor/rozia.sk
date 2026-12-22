/**
 * Záznam z hovoru s klientom: z poznámok makléra (nadiktovaných alebo vložených) vznikne zhrnutie a návrh ďalšieho kroku.
 * Nenahráva sa samotný hovor, len poznámky makléra po hovore. Výsledok je návrh, maklér ho upraví a uloží ako poznámku ku klientovi
 * a voliteľne ako úlohu. Tvar odpovede je rovnaký ako pri obhliadke (VisitDraft), preto sa zdieľa čistenie a výpočet termínu.
 */
export const CALL_SYSTEM = [
  'Spracúvaš poznámky makléra po telefonáte s klientom v slovenčine.',
  'Urob vecné zhrnutie (2 až 5 viet): o čo klient prejavil záujem, čo hľadá alebo ponúka, jeho otázky, námietky a dohodnuté kroky.',
  'Používaj len to, čo je v poznámkach. Nič si nevymýšľaj. Nepíš telefónne čísla, e-maily, rodné čísla ani čísla dokladov.',
  'Navrhni jeden konkrétny ďalší krok makléra a o koľko dní ho treba urobiť, ak to z poznámok vyplýva (inak 0).',
  'Odpovedz výhradne volaním nástroja call_note.',
].join('\n');

export const CALL_TOOL = {
  name: 'call_note',
  description: 'Zhrnutie hovoru s klientom a návrh ďalšieho kroku.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Zhrnutie hovoru, 2 až 5 viet.' },
      next_step: { type: 'string', description: 'Jeden konkrétny ďalší krok makléra, alebo prázdny text.' },
      next_days: { type: 'integer', description: 'Za koľko dní urobiť ďalší krok (0 = bez termínu).' },
    },
    required: ['summary', 'next_step', 'next_days'],
  },
} as const;
