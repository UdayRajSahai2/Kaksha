/** Natural Earth land (1:110m, via world-atlas, public domain) as GeoJSON, decoded once. */
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import landTopology from 'world-atlas/land-110m.json';

const topology = landTopology as unknown as Topology<{ land: GeometryCollection }>;
export const land = feature(topology, topology.objects.land);
