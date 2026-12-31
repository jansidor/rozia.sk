import next from 'eslint-config-next';

export default [
  ...next,
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts', 'scripts/**', 'tests/**'] },
  {
    rules: {
      // Pravidlá Reactu 19 o čistote a setState v efekte: stránky CRM sú serverové (Date.now je tam v poriadku) a komponenty
      // čítajú localStorage/matchMedia až po načítaní v prehliadači (inak by sa rozišlo vykresľovanie na serveri a v prehliadači).
      'react-hooks/purity': 'off',
      'react-hooks/set-state-in-effect': 'off',
      // Odkazy na /api/… a presmerovania s lomkou na konci (trailingSlash) majú byť obyčajné <a>, nie klientska navigácia.
      '@next/next/no-html-link-for-pages': 'off',
    },
  },
];
