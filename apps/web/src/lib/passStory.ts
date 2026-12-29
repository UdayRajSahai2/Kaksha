/** Why a pass can or cannot be seen by eye, and the pass as a sentence (spec EXP-02). */
import {
  CIVIL_TWILIGHT_RAD,
  compassPoint,
  type Pass,
  radToDeg,
  type Station,
  sunElevationRad,
} from '@kaksha/astro';
import { fixed } from './format.ts';
import { heightText } from './story.ts';

export type PassLight = 'visible' | 'daylight' | 'shadow';

/**
 * `visible` is the pass's own rule (spec PASS-03). For the rest, the light at the highest point
 * says why not: the station's sky is too bright, or it is dark and the satellite is unlit.
 */
export function passLight(pass: Pass, site: Station): PassLight {
  if (pass.visible) return 'visible';
  return sunElevationRad(site, pass.culmination.t) > CIVIL_TWILIGHT_RAD ? 'daylight' : 'shadow';
}

export const LIGHT_LABEL: Record<PassLight, string> = {
  visible: 'Yes',
  daylight: 'No, sky too bright',
  shadow: 'No, satellite in shadow',
};

const LIGHT_SENTENCE: Record<PassLight, string> = {
  visible: 'Sunlit against a dark sky, so you may see it by eye if it is bright enough and the sky is clear.',
  daylight: 'Your sky is too bright to see it by eye, but a radio can hear it.',
  shadow: 'It is in the Earth’s shadow, so there is nothing to see by eye, but a radio can hear it.',
};

export function passSentence(pass: Pass, light: PassLight): string {
  const el = radToDeg(pass.culmination.elevationRad);
  const minutes = Math.max(1, Math.round(pass.durationS / 60));
  return `It crosses from ${compassPoint(pass.rise.azimuthRad)} to ${compassPoint(pass.set.azimuthRad)} in ${minutes} minute${minutes === 1 ? '' : 's'}, ${heightText(el)} at its highest (${fixed(el, 0)}°). ${LIGHT_SENTENCE[light]}`;
}
