import { z } from 'zod';
import type { StoredLv, StoredOwner } from './lv';

// Overenie uložených údajov LV je len na serveri. Je oddelené od lv.ts, aby zod (~30 kB gz) nešiel do prehliadača s čítaním LV.
const s60 = z.string().max(120).nullable();
const storedLvSchema = z.object({
  lvNo: s60, district: s60, municipality: s60, cadastralArea: s60,
  parcels: z.array(z.object({ register: z.enum(['C', 'E', '?']), number: z.string().max(40), areaM2: z.number().nonnegative().max(1e8).nullable(), kind: z.string().max(120) })).max(40),
  buildings: z.array(z.object({ supisne: z.string().max(40), parcel: z.string().max(40), description: z.string().max(200) })).max(20),
  units: z.array(z.object({ entrance: z.string().max(40).nullable(), floor: z.string().max(40).nullable(), number: z.string().max(40), commonShare: z.string().max(60).nullable() })).max(40),
  ownerShare: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable().optional(),
  ownerCount: z.number().int().min(0).max(99).nullable().optional(),
  landLvNo: s60.optional(), buildingLvNo: s60.optional(),
  landShare: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable().optional(),
  buildingShare: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable().optional(),
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  asOfByLv: z.array(z.object({ lvNo: z.string().max(40), asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }).strict()).max(6).optional(),
  encumbrances: z.array(z.string().max(400)).max(12).optional(),
}).strict();

/** Overí JSON z formulára alebo z databázy. Neplatné alebo cudzie polia (napr. vlastníci) → null. */
export function parseStoredLv(input: unknown): StoredLv | null {
  let v = input;
  if (typeof v === 'string') {
    if (v.length > 16_000) return null;
    try { v = JSON.parse(v); } catch { return null; }
  }
  const r = storedLvSchema.safeParse(v);
  return r.success ? r.data : null;
}

const storedOwnerSchema = z.array(z.object({
  name: z.string().min(1).max(160),
  address: z.string().max(300).nullable(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  share: z.string().regex(/^\d{1,9}\/\d{1,9}$/).nullable(),
  isClient: z.boolean(),
}).strict()).min(1).max(12);

/** Overí JSON vlastníkov z formulára. Neplatný tvar, cudzie polia alebo text podobný rodnému číslu → null. */
export function parseStoredOwners(input: unknown): StoredOwner[] | null {
  let v = input;
  if (typeof v === 'string') {
    if (v.length > 20_000) return null;
    try { v = JSON.parse(v); } catch { return null; }
  }
  const r = storedOwnerSchema.safeParse(v);
  if (!r.success) return null;
  if (r.data.filter((o) => o.isClient).length > 1) return null;
  const birthNo = /\d{6}\s*\/\s*\d{3,4}|(^|\D)\d{9,10}(\D|$)/;
  if (r.data.some((o) => birthNo.test(o.name) || birthNo.test(o.address ?? ''))) return null;
  return r.data;
}
