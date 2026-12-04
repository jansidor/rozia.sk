/**
 * Text z PDF v prehliadači (pdf.js cez unpdf, načíta sa až pri prvom PDF). Riadky skladá podľa výšky na stránke
 * a medzi vzdialené kúsky textu vloží 3 medzery, aby ostali stĺpce LV (parcela, výmera, druh) rozlíšiteľné.
 */
interface Item { str: string; transform: number[]; width: number }

export function itemsToLines(items: Item[]): string {
  const rows = new Map<number, Item[]>();
  for (const it of items) {
    if (!it.str) continue;
    const y = Math.round(it.transform[5]! / 2) * 2;
    rows.set(y, [...(rows.get(y) ?? []), it]);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, row]) => {
      row.sort((a, b) => a.transform[4]! - b.transform[4]!);
      let out = '';
      let end = -Infinity;
      for (const it of row) {
        const x = it.transform[4]!;
        const gap = x - end;
        out += out === '' ? '' : gap > 12 ? '   ' : gap > 1.5 ? ' ' : '';
        out += it.str;
        end = x + it.width;
      }
      return out;
    })
    .join('\n');
}

export async function pdfToText(data: ArrayBuffer): Promise<string> {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const pages: string[] = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 30); i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(itemsToLines(content.items as Item[]));
  }
  return pages.join('\n');
}
