import { HONEYPOT_FIELD } from '@/lib/schemas';

/** Pasca na roboty: pole je mimo obrazovky, skryté pre čítačky aj klávesnicu. Človek ho nechá prázdne. */
export function Honeypot() {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
      <label>
        Nevypĺňajte
        <input type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" defaultValue="" />
      </label>
    </div>
  );
}
