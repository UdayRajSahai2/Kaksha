/**
 * Synthetic OMM records shaped like CelesTrak's GP JSON (field names and types checked
 * against a live GROUP=stations response on 12 November 2026). Values are hand-written
 * near-ISS elements, not copied from a source, so no third-party data sits in the repo.
 */
export type OmmFixture = Record<string, unknown>;

export function omm(overrides: OmmFixture = {}): OmmFixture {
  return {
    OBJECT_NAME: 'TEST LEO',
    OBJECT_ID: '1998-067A',
    EPOCH: '2026-11-12T04:11:25.732896',
    MEAN_MOTION: 15.5,
    ECCENTRICITY: 0.0007,
    INCLINATION: 51.6,
    RA_OF_ASC_NODE: 287.8,
    ARG_OF_PERICENTER: 16.4,
    MEAN_ANOMALY: 343.7,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: 'U',
    NORAD_CAT_ID: 90001,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 59469,
    BSTAR: 0.00015,
    MEAN_MOTION_DOT: 0.00008,
    MEAN_MOTION_DDOT: 0,
    ...overrides,
  };
}

/** The download time used with these fixtures: a few hours after their epoch. */
export const FETCHED_AT_MS = Date.parse('2026-11-12T08:00:00Z');
