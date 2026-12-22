/**
 * Osobný priečinok makléra vo firemnom Google Disku. Rozia ukladá len odkaz, súbory ostávajú na Disku
 * (Supabase na Free tarife na videá nestačí). Prístup k priečinku vynucuje zdieľanie na Disku.
 */
const FOLDER = /^https:\/\/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/|folderview\?id=|open\?id=)([A-Za-z0-9_-]{10,})/;

/** Z vloženého odkazu spraví jednotný tvar, ktorý prijme databáza; iné adresy (aj cudzie domény) zamietne. */
export function normalizeDriveFolderUrl(input: string): string | null {
  const m = FOLDER.exec(input.trim());
  return m ? `https://drive.google.com/drive/folders/${m[1]}` : null;
}
