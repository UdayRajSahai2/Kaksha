/**
 * Display scale for the solar-system view (spec BEY-04). True scale keeps distances
 * proportional; logarithmic scale compresses the outer planets so the inner ones stay
 * visible. Both keep every direction exactly. Scene units: 1 = 1 au at true scale; the
 * logarithmic scale is pinned so that 30 au (Neptune) also lands at 30 units.
 */
const AU_KM = 149_597_870.7;
/** Distances below this stay nearly linear on the logarithmic scale. */
const LOG_KNEE_AU = 0.1;
const PIN_AU = 30;
const LOG_PIN = Math.log10(1 + PIN_AU / LOG_KNEE_AU);

export type Scale = 'true' | 'log';

/** Distance from the view origin, in au, to scene units. */
export function scaledRadius(rAu: number, scale: Scale): number {
  if (scale === 'true') return rAu;
  return (PIN_AU * Math.log10(1 + rAu / LOG_KNEE_AU)) / LOG_PIN;
}

/** A position in km relative to the view origin, to scene units along the same direction. */
export function toScene(relKm: readonly [number, number, number], scale: Scale): [number, number, number] {
  const r = Math.hypot(relKm[0], relKm[1], relKm[2]);
  if (r === 0) return [0, 0, 0];
  const k = scaledRadius(r / AU_KM, scale) / r;
  return [relKm[0] * k, relKm[1] * k, relKm[2] * k];
}
