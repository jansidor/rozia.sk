import { describe, expect, it } from 'vitest';
import { normalizeDriveFolderUrl } from '@/lib/crm/drive';

describe('odkaz na priečinok Google Disku', () => {
  it('prijme bežné tvary a zjednotí ich', () => {
    const out = 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn';
    expect(normalizeDriveFolderUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn?usp=sharing')).toBe(out);
    expect(normalizeDriveFolderUrl(' https://drive.google.com/drive/u/1/folders/1AbCdEfGhIjKlMn ')).toBe(out);
    expect(normalizeDriveFolderUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMn')).toBe(out);
  });
  it('zamietne cudzie adresy a nesprávny tvar', () => {
    expect(normalizeDriveFolderUrl('https://evil.example/drive/folders/1AbCdEfGhIjKlMn')).toBeNull();
    expect(normalizeDriveFolderUrl('http://drive.google.com/drive/folders/1AbCdEfGhIjKlMn')).toBeNull();
    expect(normalizeDriveFolderUrl('https://drive.google.com.evil.sk/drive/folders/1AbCdEfGhIjKlMn')).toBeNull();
    expect(normalizeDriveFolderUrl('javascript:alert(1)')).toBeNull();
  });
});
