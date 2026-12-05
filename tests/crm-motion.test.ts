import { describe, expect, it } from 'vitest';
import { FILTER_ITEM, NAV_SLIDE, STEP_SLIDE, stepTypes } from '@/lib/crm/motion';

describe('pohyb v CRM', () => {
  it('smer kroku obchodu', () => {
    expect(stepTypes(4, 3)).toEqual(['step-forward']);
    expect(stepTypes(2, 3)).toEqual(['step-back']);
    expect(stepTypes(3, 3)).toEqual([]);
  });
  it('bez typu prechodu sa stránka ani karta v zozname nehýbe', () => {
    expect(NAV_SLIDE.enter.default).toBe('none');
    expect(NAV_SLIDE.exit.default).toBe('none');
    expect(FILTER_ITEM.update.default).toBe('none');
    expect(STEP_SLIDE.default).toBe('none');
  });
});
