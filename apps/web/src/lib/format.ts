/** Display formatting. A true minus sign and a non-breaking space before every unit. */
const NBSP = ' ';
const MINUS = '−';

export function fixed(value: number, digits: number): string {
  const text = Math.abs(value).toFixed(digits);
  return value < 0 && Number(text) !== 0 ? `${MINUS}${text}` : text;
}

export function withUnit(value: number, digits: number, unit: string): string {
  return `${fixed(value, digits)}${NBSP}${unit}`;
}

export function latitude(deg: number): string {
  return `${Math.abs(deg).toFixed(3)}°${NBSP}${deg >= 0 ? 'N' : 'S'}`;
}

export function longitude(deg: number): string {
  return `${Math.abs(deg).toFixed(3)}°${NBSP}${deg >= 0 ? 'E' : 'W'}`;
}

/** 2026-11-11 06:12:34 UTC */
export function utc(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')}${NBSP}UTC`;
}

/**
 * The same instant on this device's clock, "18:12 GMT+5:30", always beside a UTC time and never
 * instead of one: UTC is what every calculation and table uses (spec CORE-02, EXP-02).
 */
export function localClock(ms: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  }).format(ms);
}

/** Whole-second ISO form, the value the time field accepts. */
export function isoUtc(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

/** Signed span such as "2 d 03 h 14 min after epoch". */
export function age(ms: number): string {
  const totalMin = Math.round(Math.abs(ms) / 60_000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  const span =
    d > 0
      ? `${d}${NBSP}d ${String(h).padStart(2, '0')}${NBSP}h`
      : `${h}${NBSP}h ${String(m).padStart(2, '0')}${NBSP}min`;
  if (totalMin === 0) return 'at epoch';
  return `${span} ${ms >= 0 ? 'after' : 'before'} epoch`;
}

/** A distance in km to two significant figures, grouped: "0.62 km", "58 km", "6,000 km". */
export function km2(km: number): string {
  const rounded = Number(km.toPrecision(2));
  const digits = rounded >= 10 ? 0 : Math.max(0, 1 - Math.floor(Math.log10(Math.abs(rounded) || 1)));
  return `${rounded.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${NBSP}km`;
}

/** Two significant figures in millimetres, for verification errors given in km. */
export function mm(km: number): string {
  return km === 0 ? `0${NBSP}mm` : `${(km * 1e6).toPrecision(2)}${NBSP}mm`;
}

/**
 * A value only as precise as its error allows: a decimal place is shown only while the error is
 * under half a unit in that place, and the text is marked ≈ when any place was dropped.
 */
export function withError(value: number, error: number, maxDigits: number): string {
  let digits = maxDigits;
  while (digits > 0 && 2 * error > 10 ** -digits) digits--;
  const text = fixed(value, digits);
  return 2 * error > 10 ** -maxDigits ? `≈${text}` : text;
}
