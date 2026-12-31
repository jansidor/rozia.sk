import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('migrácia 0093: odovzdanie predaného náboru', () => {
  const sql = readFileSync('supabase/migrations/0093_handoff_not_sold.sql', 'utf8');
  it('maklér nemôže odovzdať predaný nábor', () => {
    expect(sql).toMatch(/app_role\(\) = 'broker' and m\.status = 'predany'/);
  });
  it('ostatné kontroly z 0004 ostali', () => {
    expect(sql).toContain('Odovzdať môžete len svoj nábor');
    expect(sql).toContain('handoff_target_ok(p_to)');
    expect(sql).toContain("perform audit('mandate.handoff'");
  });
});
