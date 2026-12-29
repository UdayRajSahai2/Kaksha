/**
 * Plain-language meanings of the terms Kaksha uses (spec EXP-02), shown where a term appears.
 * One or two sentences a newcomer can follow, and still true for an engineer.
 */
export const GLOSSARY = {
  'element set':
    'A short published record of one satellite’s orbit: its size, shape, tilt and where the satellite was at one moment. A model turns it into a position at any other time.',
  epoch: 'The moment an element set describes. The further you look from it, the less exact the position.',
  SGP4: 'The standard model that turns an element set into a position. It includes the Earth’s bulge and a simple form of air drag.',
  'screening-grade':
    'Good enough to spot something worth a closer look, not good enough to act on. Typically a kilometre or so off, and more as the data ages.',
  LEO: 'Low Earth orbit: below 2,000 km. One lap takes about 90 minutes to 2 hours. Space stations and most satellites are here.',
  MEO: 'Medium Earth orbit: between the low orbits and the geostationary ring. Navigation satellites such as GPS are here.',
  GEO: 'Geostationary orbit: 35,786 km up, where one lap takes exactly as long as one turn of the Earth, so a satellite seems to hang still.',
  HEO: 'Highly elliptical orbit: a long oval that swings close to the Earth, then far away.',
  perigee: 'The lowest point of an orbit.',
  apogee: 'The highest point of an orbit.',
  inclination:
    'The tilt of the orbit against the equator. 0° stays over the equator; 90° passes over both poles; the ISS is at about 52°.',
  eccentricity: 'How stretched the orbit is. 0 is a circle; close to 1 is a long, thin oval.',
  period: 'The time for one lap around the Earth.',
  RAAN: 'Right ascension of the ascending node: which way the orbit’s plane faces in space. The Earth’s bulge turns it slowly.',
  elevation:
    'The height of something in your sky, as an angle. 0° is the horizon, 90° is straight up. A fist at arm’s length covers about 10°.',
  azimuth: 'A compass direction in degrees: 0° north, 90° east, 180° south, 270° west.',
  'elevation mask':
    'How far above the horizon a satellite must climb to count, so hills and buildings do not hide it.',
  doppler:
    'A radio signal sounds higher as its source approaches and lower as it leaves, like a passing siren. Ground stations retune to follow it.',
  conjunction: 'Two objects in orbit passing close to each other.',
  TCA: 'Time of closest approach: the moment two objects are nearest.',
  RTN: 'Directions seen from the satellite: radial (away from the Earth), transverse (the way it flies) and normal (out of its orbit plane).',
  covariance:
    'A measure of how uncertain a position is, in every direction. Without it, nobody can honestly state a chance of collision.',
  au: 'Astronomical unit: the average distance from the Earth to the Sun, 149.6 million km.',
  'light time': 'How long light, or a radio signal, takes to cross the distance.',
  manoeuvre: 'A satellite firing its thrusters to change its orbit.',
  magnitude:
    'How bright a star looks. Smaller is brighter; about 6 is the faintest an eye can see in a very dark place.',
} as const;

export type GlossaryTerm = keyof typeof GLOSSARY;
