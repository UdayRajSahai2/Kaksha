/** Converts an API element set into the OMM record packages/astro loads into SGP4 (web and API). */
import type { Omm } from '@kaksha/astro';
import type { ElementSet } from './api.ts';

export function ommFromElementSet(e: ElementSet): Omm {
  return {
    OBJECT_NAME: e.objectName ?? '',
    OBJECT_ID: e.objectId ?? '',
    EPOCH: e.epoch,
    MEAN_MOTION: e.meanMotionRevDay,
    ECCENTRICITY: e.eccentricity,
    INCLINATION: e.inclinationDeg,
    RA_OF_ASC_NODE: e.raanDeg,
    ARG_OF_PERICENTER: e.argPerigeeDeg,
    MEAN_ANOMALY: e.meanAnomalyDeg,
    NORAD_CAT_ID: e.noradId,
    ELEMENT_SET_NO: e.elementSetNo ?? 0,
    REV_AT_EPOCH: e.revAtEpoch ?? 0,
    BSTAR: e.bstarPerEarthRadii,
    MEAN_MOTION_DOT: e.meanMotionDotRevDay2,
    MEAN_MOTION_DDOT: e.meanMotionDdotRevDay3,
  };
}
