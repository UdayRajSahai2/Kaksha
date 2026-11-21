/**
 * Preset ground stations for the station picker. Approximate city-centre or site
 * coordinates, rounded to 0.01° (about 1 km) with a rough ground height: close enough for
 * pass times to within a few seconds. For a real antenna, choose Custom and enter its own
 * WGS-84 position.
 */
export type PresetStation = {
  readonly name: string;
  readonly region: 'India' | 'World' | 'Launch and ground-station sites';
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly heightKm: number;
};

export const PRESET_STATIONS: readonly PresetStation[] = [
  { name: 'Bengaluru', region: 'India', latDeg: 12.97, lonDeg: 77.59, heightKm: 0.92 },
  { name: 'Mumbai', region: 'India', latDeg: 19.08, lonDeg: 72.88, heightKm: 0.01 },
  { name: 'Delhi', region: 'India', latDeg: 28.61, lonDeg: 77.21, heightKm: 0.22 },
  { name: 'Chennai', region: 'India', latDeg: 13.08, lonDeg: 80.27, heightKm: 0.01 },
  { name: 'Kolkata', region: 'India', latDeg: 22.57, lonDeg: 88.36, heightKm: 0.01 },
  { name: 'Hyderabad', region: 'India', latDeg: 17.39, lonDeg: 78.49, heightKm: 0.54 },
  { name: 'Pune', region: 'India', latDeg: 18.52, lonDeg: 73.86, heightKm: 0.56 },
  { name: 'Ahmedabad', region: 'India', latDeg: 23.02, lonDeg: 72.57, heightKm: 0.05 },
  { name: 'Thiruvananthapuram', region: 'India', latDeg: 8.52, lonDeg: 76.94, heightKm: 0.01 },
  { name: 'London', region: 'World', latDeg: 51.51, lonDeg: -0.13, heightKm: 0.01 },
  { name: 'Paris', region: 'World', latDeg: 48.86, lonDeg: 2.35, heightKm: 0.04 },
  { name: 'Berlin', region: 'World', latDeg: 52.52, lonDeg: 13.4, heightKm: 0.03 },
  { name: 'Moscow', region: 'World', latDeg: 55.76, lonDeg: 37.62, heightKm: 0.15 },
  { name: 'New York', region: 'World', latDeg: 40.71, lonDeg: -74.01, heightKm: 0.01 },
  { name: 'Washington, DC', region: 'World', latDeg: 38.91, lonDeg: -77.04, heightKm: 0.02 },
  { name: 'Houston', region: 'World', latDeg: 29.76, lonDeg: -95.37, heightKm: 0.01 },
  { name: 'Los Angeles', region: 'World', latDeg: 34.05, lonDeg: -118.24, heightKm: 0.09 },
  { name: 'Tokyo', region: 'World', latDeg: 35.68, lonDeg: 139.69, heightKm: 0.04 },
  { name: 'Beijing', region: 'World', latDeg: 39.9, lonDeg: 116.41, heightKm: 0.04 },
  { name: 'Singapore', region: 'World', latDeg: 1.35, lonDeg: 103.82, heightKm: 0.02 },
  { name: 'Sydney', region: 'World', latDeg: -33.87, lonDeg: 151.21, heightKm: 0.02 },
  { name: 'Cape Town', region: 'World', latDeg: -33.92, lonDeg: 18.42, heightKm: 0.01 },
  { name: 'Santiago', region: 'World', latDeg: -33.45, lonDeg: -70.67, heightKm: 0.57 },
  {
    name: 'Sriharikota',
    region: 'Launch and ground-station sites',
    latDeg: 13.72,
    lonDeg: 80.23,
    heightKm: 0.01,
  },
  { name: 'Kourou', region: 'Launch and ground-station sites', latDeg: 5.16, lonDeg: -52.65, heightKm: 0.01 },
  { name: 'Kiruna', region: 'Launch and ground-station sites', latDeg: 67.86, lonDeg: 20.96, heightKm: 0.4 },
  {
    name: 'Svalbard (Longyearbyen)',
    region: 'Launch and ground-station sites',
    latDeg: 78.22,
    lonDeg: 15.65,
    heightKm: 0.01,
  },
];

export const REGIONS = ['India', 'World', 'Launch and ground-station sites'] as const;

/** The preset a station came from, when its name and position match; otherwise undefined (custom). */
export function presetFor(station: {
  name: string;
  latDeg: number;
  lonDeg: number;
}): PresetStation | undefined {
  return PRESET_STATIONS.find(
    (p) =>
      p.name === station.name &&
      Math.abs(p.latDeg - station.latDeg) < 0.01 &&
      Math.abs(p.lonDeg - station.lonDeg) < 0.01,
  );
}
