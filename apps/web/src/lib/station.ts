/** The store's ground station (degrees, km) as the astro package's Station. */
import { deg, degToRad, km, station } from '@kaksha/astro';
import type { Station } from '../state/store.ts';

export function siteOf(s: Station) {
  return station({ latRad: degToRad(deg(s.latDeg)), lonRad: degToRad(deg(s.lonDeg)), altKm: km(s.heightKm) });
}
