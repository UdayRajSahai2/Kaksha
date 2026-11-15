/**
 * The selected object's orbit for the globe (spec WEB-06): one period of TEME positions
 * from `t`, each rotated into the Earth-fixed frame by the GMST of `t` itself. That draws
 * the orbit as it lies in space at this instant (a closed ellipse through the satellite),
 * rather than the path over the rotating Earth, which the 2D map's ground track shows.
 */
import { gmstRad, propagateTeme, type Sgp4Satellite, utcMs } from '@kaksha/astro';

export function orbitLineEcefKm(
  satellite: Sgp4Satellite,
  tUtcMs: number,
  samples: number,
): Float32Array | null {
  const theta = gmstRad(utcMs(tUtcMs));
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const periodMs = satellite.periodMin * 60_000;
  const out = new Float32Array((samples + 1) * 3);
  for (let k = 0; k <= samples; k++) {
    const r = propagateTeme(satellite, utcMs(tUtcMs + (periodMs * k) / samples));
    if (!r.ok) return null;
    const p = r.state.posTemeKm;
    out[k * 3] = cos * p.x + sin * p.y;
    out[k * 3 + 1] = -sin * p.x + cos * p.y;
    out[k * 3 + 2] = p.z;
  }
  return out;
}
