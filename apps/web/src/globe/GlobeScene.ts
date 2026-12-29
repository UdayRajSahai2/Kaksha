/**
 * The 3D globe in plain three.js (ADR-0007). Everything is drawn in the Earth-fixed frame
 * the workers produce (pseudo Earth-fixed: GMST rotation only), so the globe and the 2D map
 * show the same positions at the same time (spec WEB-07) and the Earth itself never rotates.
 *
 * - One THREE.Points object holds every satellite (spec WEB-03); positions, colours and a
 *   visibility flag are typed-array attributes updated in place.
 * - Picking projects positions on the CPU and takes the nearest on screen (spec WEB-05).
 * - Sunlight, stars and the Moon are computed, not decoration (spec EXP-01): the Sun's direction
 *   sets which half of the Earth is lit, catalogue stars turn with sidereal time behind it, and
 *   the Moon is a sphere of its true size at its true distance.
 * - The orbit line is drawn only for the selected object (spec WEB-06).
 * - The selected object carries a translucent sphere whose radius is the measured 95th
 *   percentile position error at its element age (spec HIST-05); below a few km it is
 *   smaller than a pixel at globe scale, and the selection panel gives the numbers.
 *
 * Scene units are 1,000 km. ECEF (z to the north pole) maps to three.js (y up) as
 * (x, y, z) -> (x, z, -y), a proper rotation.
 */
import {
  geocentricIcrfKm,
  icrfToEcefRotation,
  type Rotation,
  sunPositionTemeKm,
  temeToEcef,
  utcMs,
  vec3,
  WGS84_A_KM,
  WGS84_F,
} from '@kaksha/astro';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hiddenBySphere, pickNearest } from '../lib/picking.ts';
import { type StarPoints, starPoints } from '../sky/starPoints.ts';
import type { StarField } from '../sky/stars.ts';

const KM_PER_UNIT = 1000;
const EARTH_RADIUS_UNITS = WGS84_A_KM / KM_PER_UNIT;
/** Mean radius of the Moon, km. IAU WGCCRE 2015 report (Archinal et al. 2018), table 4. */
const MOON_RADIUS_KM = 1737.4;
/** Points grow from the first size (camera far away) to the second (close in). */
const POINT_SIZE_PX = { far: 1.5, near: 3.5 } as const;
const POINT_NEAR_UNITS = 10;
const POINT_FAR_UNITS = 30;
/** Stars sit on a sphere around the camera, behind everything else in the scene. */
const STAR_SPHERE_UNITS = 1500;
/** The camera's default distance: the whole Earth and the low-orbit shell. */
export const HOME_DISTANCE_UNITS = 22;
/** Far enough out to hold the Moon, 356 to 407 units away, and the Earth together. */
const MAX_DISTANCE_UNITS = 1800;
const SELECTED_SIZE_PX = 14;
const PICK_RADIUS_PX = 10;

export type Rgb = readonly [number, number, number];

export type GlobeColors = {
  readonly space: Rgb;
  readonly earth: Rgb;
  readonly coast: Rgb;
  readonly air: Rgb;
  readonly moon: Rgb;
  /** The visitor's ground station. */
  readonly station: Rgb;
  /** The 30° latitude and longitude graticule. */
  readonly grid: Rgb;
  readonly selected: Rgb;
  /** One per orbit class, in ORBIT_CLASSES order. */
  readonly classes: readonly Rgb[];
};

const POINTS_VERTEX = /* glsl */ `
  attribute vec3 color;
  attribute float visible;
  uniform float pointSize;
  varying vec3 vColor;
  void main() {
    vColor = color;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = pointSize;
    // A hidden point leaves the clip volume: a size of 0 is drawn as one pixel by some GPUs.
    if (visible < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

// While an object is selected the rest of the catalogue is dimmed, so the selection's ring and
// orbit line read against the dense LEO shell; the class colours keep their hue.
const POINTS_FRAGMENT = /* glsl */ `
  uniform float dim;
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (dot(c, c) > 0.25) discard;
    gl_FragColor = vec4(vColor, dim);
  }
`;
const OPACITY = 0.8;
const OPACITY_WHILE_SELECTED = 0.28;

// The selection marker is a ring, so selection is not shown by colour alone (spec WEB-09).
const RING_FRAGMENT = /* glsl */ `
  uniform vec3 ringColor;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5 || r < 0.32) discard;
    gl_FragColor = vec4(ringColor, 1.0);
  }
`;

// The Earth: NASA's day image where the Sun is up, its night-lights image where it is down, blended
// over twilight (Sun 6 deg below to 6 deg above the horizon). The night image's faint blue land
// is dropped so only the lights show. Until the images arrive the Earth is a plain sunlit sphere.
const EARTH_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalFixed;
  varying float vFacing;
  void main() {
    vUv = uv;
    vNormalFixed = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFacing = max(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)), 0.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const EARTH_FRAGMENT = /* glsl */ `
  uniform vec3 earthColor;
  uniform vec3 airColor;
  uniform vec3 sunDir;
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform float hasMaps;
  varying vec2 vUv;
  varying vec3 vNormalFixed;
  varying float vFacing;
  void main() {
    float sinSunElevation = dot(normalize(vNormalFixed), sunDir);
    float day = smoothstep(-0.105, 0.105, sinSunElevation);
    vec3 ground = mix(earthColor, texture2D(dayMap, vUv).rgb * 1.25, hasMaps);
    vec3 lights = texture2D(nightMap, vUv).rgb;
    lights = max(lights - vec3(0.2, 0.2, 0.34), 0.0) * vec3(1.7, 1.45, 1.1) * hasMaps;
    vec3 lit = ground * (0.35 + 0.75 * sqrt(max(sinSunElevation, 0.0)));
    vec3 dark = ground * 0.045 + lights;
    float limb = pow(1.0 - vFacing, 3.0);
    vec3 color = mix(dark, lit, day) + airColor * limb * (0.08 + 0.55 * day);
    gl_FragColor = vec4(color, 1.0);
  }
`;

// The air as a thin rim outside the limb, bright only where the Sun lights it.
const AIR_SCALE = 1.025;
const AIR_VERTEX = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vToCamera;
  varying vec3 vNormalFixed;
  void main() {
    vNormalFixed = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vToCamera = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const AIR_FRAGMENT = /* glsl */ `
  uniform vec3 airColor;
  uniform vec3 sunDir;
  varying vec3 vNormalView;
  varying vec3 vToCamera;
  varying vec3 vNormalFixed;
  void main() {
    // Back faces: 0 at the rim's outer edge, growing toward the Earth's limb.
    float depth = clamp(-dot(vNormalView, vToCamera) / 0.22, 0.0, 1.0);
    float day = smoothstep(-0.2, 0.3, dot(vNormalFixed, sunDir));
    gl_FragColor = vec4(airColor, depth * depth * (0.05 + 0.6 * day));
  }
`;

const MOON_VERTEX = /* glsl */ `
  varying vec3 vNormalFixed;
  void main() {
    vNormalFixed = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const MOON_FRAGMENT = /* glsl */ `
  uniform vec3 moonColor;
  uniform vec3 sunDir;
  varying vec3 vNormalFixed;
  void main() {
    gl_FragColor = vec4(moonColor * (0.06 + 0.9 * max(dot(normalize(vNormalFixed), sunDir), 0.0)), 1.0);
  }
`;

// The visitor's station: a solid dot in an open ring, so it differs from a satellite by shape.
const STATION_SIZE_PX = 15;
const STATION_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5 || (r > 0.2 && r < 0.38)) discard;
    gl_FragColor = vec4(vColor, 1.0);
  }
`;

const GRATICULE_STEP_DEG = 30;
const GRATICULE_SEGMENTS = 120;

/** Parallels and meridians every 30°, as line-segment pairs on a unit sphere (scene axes). */
function graticule(): Float32Array {
  const out: number[] = [];
  const push = (latDeg: number, lonDeg: number) => {
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180;
    // ECEF unit vector, then to scene axes (x, z, -y).
    out.push(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
  };
  for (let lat = -90 + GRATICULE_STEP_DEG; lat < 90; lat += GRATICULE_STEP_DEG) {
    for (let i = 0; i < GRATICULE_SEGMENTS; i++) {
      push(lat, (i / GRATICULE_SEGMENTS) * 360);
      push(lat, ((i + 1) / GRATICULE_SEGMENTS) * 360);
    }
  }
  for (let lon = 0; lon < 360; lon += GRATICULE_STEP_DEG) {
    for (let i = 0; i < GRATICULE_SEGMENTS / 2; i++) {
      push(-90 + (i / (GRATICULE_SEGMENTS / 2)) * 180, lon);
      push(-90 + ((i + 1) / (GRATICULE_SEGMENTS / 2)) * 180, lon);
    }
  }
  return new Float32Array(out);
}

function setVector(material: THREE.ShaderMaterial, uniform: string, value: Rgb): void {
  (material.uniforms[uniform]?.value as THREE.Vector3 | undefined)?.set(...value);
}

/** ECEF km to scene units, written at `offset`. */
function toScene(x: number, y: number, z: number, out: Float32Array, offset: number): void {
  out[offset] = x / KM_PER_UNIT;
  out[offset + 1] = z / KM_PER_UNIT;
  out[offset + 2] = -y / KM_PER_UNIT;
}

export class GlobeScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly earthMaterial = new THREE.ShaderMaterial({
    vertexShader: EARTH_VERTEX,
    fragmentShader: EARTH_FRAGMENT,
    uniforms: {
      earthColor: { value: new THREE.Vector3() },
      airColor: { value: new THREE.Vector3() },
      sunDir: { value: new THREE.Vector3(1, 0, 0) },
      dayMap: { value: null },
      nightMap: { value: null },
      hasMaps: { value: 0 },
    },
  });
  private readonly airMaterial = new THREE.ShaderMaterial({
    vertexShader: AIR_VERTEX,
    fragmentShader: AIR_FRAGMENT,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    uniforms: { airColor: { value: new THREE.Vector3() }, sunDir: { value: new THREE.Vector3(1, 0, 0) } },
  });
  private readonly moonMaterial = new THREE.ShaderMaterial({
    vertexShader: MOON_VERTEX,
    fragmentShader: MOON_FRAGMENT,
    uniforms: { moonColor: { value: new THREE.Vector3() }, sunDir: { value: new THREE.Vector3(1, 0, 0) } },
  });
  private readonly moon: THREE.Mesh;
  private readonly coastLines: THREE.LineSegments;
  private readonly station: THREE.Points;
  private readonly stationMaterial: THREE.ShaderMaterial;
  private stars: StarPoints | null = null;
  private readonly textures: THREE.Texture[] = [];
  /** ICRF axes to scene axes at the view time. */
  private readonly starRotation = new THREE.Matrix4();
  private flight: {
    readonly from: THREE.Spherical;
    readonly to: THREE.Spherical;
    readonly startMs: number;
    readonly durationMs: number;
  } | null = null;
  private disposed = false;
  private readonly coastMaterial = new THREE.LineBasicMaterial();
  private readonly gridMaterial = new THREE.LineBasicMaterial();
  private readonly pointsMaterial: THREE.ShaderMaterial;
  private readonly ringMaterial: THREE.ShaderMaterial;
  private readonly orbitMaterial = new THREE.LineBasicMaterial();
  private points: THREE.Points | null = null;
  private positions = new Float32Array(0);
  private visible = new Float32Array(0);
  private classVisible: Uint8Array = new Uint8Array(0);
  private classes: Uint8Array = new Uint8Array(0);
  private classColors: readonly Rgb[] = [];
  private readonly marker: THREE.Points;
  private readonly halo: THREE.Mesh;
  private readonly haloMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  private haloKm: number | null = null;
  private readonly orbitLine: THREE.Line;
  private selected: number | null = null;
  private dirty = true;

  constructor(canvas: HTMLCanvasElement, coastlineEcefKm: Float32Array) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 3000);
    this.camera.position.set(0, 6, HOME_DISTANCE_UNITS);
    this.controls = new OrbitControls(this.camera, canvas);
    // Damped camera motion eases a drag to a stop; off when the visitor asks for less motion.
    this.controls.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.8;
    this.controls.minDistance = EARTH_RADIUS_UNITS * 1.3;
    this.controls.maxDistance = MAX_DISTANCE_UNITS;
    this.controls.enablePan = false;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
    });
    // A drag or a scroll always wins over a camera flight in progress.
    this.controls.addEventListener('start', () => {
      this.flight = null;
    });

    // WGS-84 ellipsoid: the polar axis (scene y) is shorter by the flattening.
    const earth = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS_UNITS, 96, 64), this.earthMaterial);
    earth.scale.set(1, 1 - WGS84_F, 1);
    this.scene.add(earth);
    const air = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS_UNITS * AIR_SCALE, 96, 64),
      this.airMaterial,
    );
    air.scale.copy(earth.scale);
    this.scene.add(air);
    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(MOON_RADIUS_KM / KM_PER_UNIT, 48, 32),
      this.moonMaterial,
    );
    this.scene.add(this.moon);

    // Just above the surface, so the graticule is not z-fought by the Earth mesh.
    const gridGeometry = new THREE.BufferGeometry();
    gridGeometry.setAttribute('position', new THREE.BufferAttribute(graticule(), 3));
    const grid = new THREE.LineSegments(gridGeometry, this.gridMaterial);
    grid.scale.set(
      EARTH_RADIUS_UNITS * 1.001,
      EARTH_RADIUS_UNITS * 1.001 * (1 - WGS84_F),
      EARTH_RADIUS_UNITS * 1.001,
    );
    this.scene.add(grid);

    const coast = new Float32Array(coastlineEcefKm.length);
    for (let i = 0; i < coast.length; i += 3) {
      toScene(
        coastlineEcefKm[i] ?? Number.NaN,
        coastlineEcefKm[i + 1] ?? Number.NaN,
        coastlineEcefKm[i + 2] ?? Number.NaN,
        coast,
        i,
      );
    }
    const coastGeometry = new THREE.BufferGeometry();
    coastGeometry.setAttribute('position', new THREE.BufferAttribute(coast, 3));
    this.coastLines = new THREE.LineSegments(coastGeometry, this.coastMaterial);
    this.scene.add(this.coastLines);
    this.gridMaterial.transparent = true;
    this.gridMaterial.opacity = 0.35;

    this.pointsMaterial = new THREE.ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: POINTS_FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        pointSize: { value: POINT_SIZE_PX.far * this.renderer.getPixelRatio() },
        dim: { value: OPACITY },
      },
    });
    this.ringMaterial = new THREE.ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: RING_FRAGMENT,
      uniforms: {
        pointSize: { value: SELECTED_SIZE_PX * this.renderer.getPixelRatio() },
        ringColor: { value: new THREE.Vector3() },
      },
      depthTest: false,
    });
    const markerGeometry = new THREE.BufferGeometry();
    markerGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    markerGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3));
    markerGeometry.setAttribute('visible', new THREE.BufferAttribute(new Float32Array([0]), 1));
    this.marker = new THREE.Points(markerGeometry, this.ringMaterial);
    this.marker.renderOrder = 2;
    this.marker.frustumCulled = false;
    this.scene.add(this.marker);

    this.stationMaterial = new THREE.ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: STATION_FRAGMENT,
      uniforms: { pointSize: { value: STATION_SIZE_PX * this.renderer.getPixelRatio() } },
    });
    const stationGeometry = new THREE.BufferGeometry();
    stationGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    stationGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3));
    stationGeometry.setAttribute('visible', new THREE.BufferAttribute(new Float32Array([0]), 1));
    this.station = new THREE.Points(stationGeometry, this.stationMaterial);
    this.station.frustumCulled = false;
    this.scene.add(this.station);

    this.halo = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.haloMaterial);
    this.halo.visible = false;
    this.halo.renderOrder = 1;
    this.scene.add(this.halo);

    this.orbitLine = new THREE.Line(new THREE.BufferGeometry(), this.orbitMaterial);
    this.orbitLine.visible = false;
    this.scene.add(this.orbitLine);
  }

  setColors(colors: GlobeColors): void {
    const srgb = (c: Rgb) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
    this.scene.background = srgb(colors.space);
    setVector(this.earthMaterial, 'earthColor', colors.earth);
    setVector(this.earthMaterial, 'airColor', colors.air);
    setVector(this.airMaterial, 'airColor', colors.air);
    setVector(this.moonMaterial, 'moonColor', colors.moon);
    const stationColor = this.station.geometry.getAttribute('color');
    (stationColor.array as Float32Array).set(colors.station);
    stationColor.needsUpdate = true;
    this.coastMaterial.color = srgb(colors.coast);
    this.gridMaterial.color = srgb(colors.grid);
    this.orbitMaterial.color = srgb(colors.selected);
    this.haloMaterial.color = srgb(colors.selected);
    // Custom shaders write their colour straight out, so these stay sRGB.
    setVector(this.ringMaterial, 'ringColor', colors.selected);
    this.classColors = colors.classes;
    this.applyClassColors();
    this.dirty = true;
  }

  /** Loads the Earth's day and night images; the plain Earth and its coastlines stay if either fails. */
  async loadImagery(dayUrl: string, nightUrl: string): Promise<void> {
    const loader = new THREE.TextureLoader();
    const [day, night] = await Promise.all([loader.loadAsync(dayUrl), loader.loadAsync(nightUrl)]);
    if (this.disposed) {
      day.dispose();
      night.dispose();
      return;
    }
    for (const texture of [day, night]) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.textures.push(texture);
    }
    const { dayMap, nightMap, hasMaps } = this.earthMaterial.uniforms;
    if (dayMap && nightMap && hasMaps) {
      dayMap.value = day;
      nightMap.value = night;
      hasMaps.value = 1;
    }
    this.coastLines.visible = false;
    this.dirty = true;
  }

  setStars(stars: StarField): void {
    if (this.stars !== null || this.disposed) return;
    // Left in ICRF axes here; setTime sets the rotation into the Earth-fixed frame.
    this.stars = starPoints(stars, STAR_SPHERE_UNITS, this.renderer.getPixelRatio());
    this.scene.add(this.stars);
    this.dirty = true;
  }

  /** Places the Sun's light, the Moon and the stars for a view time. */
  setTime(tUtcMs: number): void {
    const t = utcMs(tUtcMs);
    const sun = temeToEcef(sunPositionTemeKm(t), vec3(0, 0, 0), t).posEcefKm;
    const sunDir = new THREE.Vector3(sun.x, sun.z, -sun.y).normalize();
    for (const m of [this.earthMaterial, this.airMaterial, this.moonMaterial])
      setVector(m, 'sunDir', [sunDir.x, sunDir.y, sunDir.z]);

    const r: Rotation = icrfToEcefRotation(t);
    const moon = geocentricIcrfKm('Moon', t);
    const [mx = 0, my = 0, mz = 0] = r.map((row) => row[0] * moon.x + row[1] * moon.y + row[2] * moon.z);
    this.moon.position.set(mx / KM_PER_UNIT, mz / KM_PER_UNIT, -my / KM_PER_UNIT);
    this.starRotation.set(
      ...([...r[0], 0, ...r[2], 0, -r[1][0], -r[1][1], -r[1][2], 0, 0, 0, 0, 1] as Parameters<
        THREE.Matrix4['set']
      >),
    );
    this.dirty = true;
  }

  /** The visitor's station, Earth-fixed km, drawn just above the ground. */
  setStation(ecefKm: Rgb): void {
    const position = this.station.geometry.getAttribute('position');
    toScene(ecefKm[0], ecefKm[1], ecefKm[2], position.array as Float32Array, 0);
    for (let k = 0; k < 3; k++) (position.array as Float32Array)[k] = (position.array[k] ?? 0) * 1.003;
    position.needsUpdate = true;
    const visible = this.station.geometry.getAttribute('visible');
    (visible.array as Float32Array)[0] = 1;
    visible.needsUpdate = true;
    this.dirty = true;
  }

  /**
   * Turns the camera to look down on an Earth-fixed direction from `distanceUnits` (thousand km),
   * over `durationMs`; 0 jumps there, for visitors who ask for less motion. `halfWidthUnits` moves
   * the camera back as far as a narrow canvas needs to show that much either side of the Earth.
   */
  flyTo(ecef: Rgb, distanceUnits: number, durationMs: number, halfWidthUnits = 0): void {
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const distance = Math.min(
      MAX_DISTANCE_UNITS,
      Math.max(distanceUnits, halfWidthUnits / (Math.tan(halfFov) * this.camera.aspect)),
    );
    const from = new THREE.Spherical().setFromVector3(this.camera.position);
    const to = new THREE.Spherical().setFromVector3(
      new THREE.Vector3(ecef[0], ecef[2], -ecef[1]).setLength(distance),
    );
    to.makeSafe();
    // The short way round.
    const turn = 2 * Math.PI;
    to.theta = from.theta + ((((to.theta - from.theta + Math.PI) % turn) + turn) % turn) - Math.PI;
    this.flight = { from, to, startMs: performance.now(), durationMs };
    this.dirty = true;
  }

  private advanceFlight(): void {
    const f = this.flight;
    if (f === null) return;
    const u = f.durationMs === 0 ? 1 : Math.min(1, (performance.now() - f.startMs) / f.durationMs);
    const e = u * u * (3 - 2 * u);
    const mix = (a: number, b: number) => a + (b - a) * e;
    this.camera.position.setFromSphericalCoords(
      // Distance eases in proportion, so a zoom from 20 to 500 units feels even.
      f.from.radius * (f.to.radius / f.from.radius) ** e,
      mix(f.from.phi, f.to.phi),
      mix(f.from.theta, f.to.theta),
    );
    this.camera.lookAt(0, 0, 0);
    if (u === 1) this.flight = null;
    this.dirty = true;
  }

  /** Allocates the points for a catalogue; `classes` holds each object's orbit class index. */
  setCatalogue(classes: Uint8Array): void {
    if (this.points !== null) {
      this.scene.remove(this.points);
      this.points.geometry.dispose();
    }
    const n = classes.length;
    this.classes = classes;
    this.positions = new Float32Array(n * 3);
    this.visible = new Float32Array(n);
    this.classVisible = new Uint8Array(n).fill(1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geometry.setAttribute(
      'visible',
      new THREE.BufferAttribute(this.visible, 1).setUsage(THREE.DynamicDrawUsage),
    );
    // Positions change every frame; skip three.js's bounding-sphere culling.
    this.points = new THREE.Points(geometry, this.pointsMaterial);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
    this.applyClassColors();
    this.dirty = true;
  }

  private applyClassColors(): void {
    const attribute = this.points?.geometry.getAttribute('color');
    if (!attribute) return;
    const array = attribute.array as Float32Array;
    this.classes.forEach((c, i) => {
      const rgb = this.classColors[c] ?? [0.5, 0.5, 0.5];
      array.set(rgb, i * 3);
    });
    attribute.needsUpdate = true;
  }

  /** 1 where the object's orbit class is shown by the filters (spec WEB-01 filters). */
  setClassVisibility(mask: Uint8Array): void {
    this.classVisible = mask;
    this.dirty = true;
  }

  setSelected(index: number | null): void {
    this.selected = index;
    const dim = this.pointsMaterial.uniforms.dim;
    if (dim) dim.value = index === null ? OPACITY : OPACITY_WHILE_SELECTED;
    this.dirty = true;
  }

  /** Radius of the selected object's uncertainty sphere, km; null hides it. */
  setUncertaintyKm(radiusKm: number | null): void {
    this.haloKm = radiusKm;
    if (radiusKm !== null) this.halo.scale.setScalar(radiusKm / KM_PER_UNIT);
    this.halo.visible = radiusKm !== null && this.marker.geometry.getAttribute('visible').array[0] === 1;
    this.dirty = true;
  }

  /** Earth-fixed path to draw for the selected object, km, x y z per vertex; null hides it. */
  setOrbitLine(ecefKm: Float32Array | null): void {
    this.orbitLine.visible = ecefKm !== null;
    if (ecefKm !== null) {
      const scene = new Float32Array(ecefKm.length);
      for (let i = 0; i < scene.length; i += 3)
        toScene(ecefKm[i] ?? Number.NaN, ecefKm[i + 1] ?? Number.NaN, ecefKm[i + 2] ?? Number.NaN, scene, i);
      this.orbitLine.geometry.dispose();
      this.orbitLine.geometry = new THREE.BufferGeometry();
      this.orbitLine.geometry.setAttribute('position', new THREE.BufferAttribute(scene, 3));
    }
    this.dirty = true;
  }

  /** Positions for this frame, km, Earth-fixed, x y z per object; NaN means not drawn. */
  setPositions(ecefKm: Float32Array): void {
    const points = this.points;
    if (points === null || ecefKm.length !== this.positions.length) return;
    for (let i = 0; i < this.visible.length; i++) {
      const x = ecefKm[i * 3] ?? Number.NaN;
      const finite = !Number.isNaN(x);
      this.visible[i] = finite && this.classVisible[i] === 1 ? 1 : 0;
      if (finite)
        toScene(x, ecefKm[i * 3 + 1] ?? Number.NaN, ecefKm[i * 3 + 2] ?? Number.NaN, this.positions, i * 3);
    }
    points.geometry.getAttribute('position').needsUpdate = true;
    points.geometry.getAttribute('visible').needsUpdate = true;

    const markerVisible = this.marker.geometry.getAttribute('visible');
    const s = this.selected;
    const shown = s !== null && this.visible[s] === 1;
    (markerVisible.array as Float32Array)[0] = shown ? 1 : 0;
    markerVisible.needsUpdate = true;
    if (shown) {
      const position = this.marker.geometry.getAttribute('position');
      (position.array as Float32Array).set(this.positions.subarray(s * 3, s * 3 + 3));
      position.needsUpdate = true;
      this.halo.position.set(
        this.positions[s * 3] ?? 0,
        this.positions[s * 3 + 1] ?? 0,
        this.positions[s * 3 + 2] ?? 0,
      );
    }
    this.halo.visible = shown && this.haloKm !== null;
    this.dirty = true;
  }

  /** Where the Moon is on the canvas, 0 to 1 across and down; null when hidden or out of view. */
  moonOnCanvas(): { readonly x: number; readonly y: number } | null {
    const p = this.moon.position;
    const c = this.camera.position;
    if (hiddenBySphere([c.x, c.y, c.z], [p.x, p.y, p.z], EARTH_RADIUS_UNITS)) return null;
    const v = p.clone().project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return null;
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  resize(widthPx: number, heightPx: number): void {
    this.renderer.setSize(widthPx, heightPx, false);
    this.camera.aspect = widthPx / Math.max(1, heightPx);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Renders if anything changed since the last frame; returns whether it rendered. */
  renderIfDirty(): boolean {
    // With damping, the controls keep moving for a moment after a drag and mark the scene dirty.
    this.advanceFlight();
    this.controls.update();
    if (!this.dirty) return false;
    if (this.stars !== null) {
      // The star sphere travels with the camera: stars have no parallax at this scale.
      this.stars.matrix.copy(this.starRotation).setPosition(this.camera.position);
      this.stars.matrixWorldNeedsUpdate = true;
    }
    const size = this.pointsMaterial.uniforms.pointSize;
    const closeness = THREE.MathUtils.clamp(
      (POINT_FAR_UNITS - this.camera.position.length()) / (POINT_FAR_UNITS - POINT_NEAR_UNITS),
      0,
      1,
    );
    if (size)
      size.value =
        (POINT_SIZE_PX.far + (POINT_SIZE_PX.near - POINT_SIZE_PX.far) * closeness) *
        this.renderer.getPixelRatio();
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
    return true;
  }

  /** The object index drawn nearest to a point on the canvas (CSS pixels), if any. */
  pick(xPx: number, yPx: number, widthPx: number, heightPx: number): number | null {
    const n = this.visible.length;
    const xy = new Float32Array(n * 2).fill(Number.NaN);
    const v = new THREE.Vector3();
    const cam = this.camera.position;
    const camera: [number, number, number] = [cam.x, cam.y, cam.z];
    for (let i = 0; i < n; i++) {
      if (this.visible[i] !== 1) continue;
      const p: [number, number, number] = [
        this.positions[i * 3] ?? Number.NaN,
        this.positions[i * 3 + 1] ?? Number.NaN,
        this.positions[i * 3 + 2] ?? Number.NaN,
      ];
      if (hiddenBySphere(camera, p, EARTH_RADIUS_UNITS)) continue;
      v.set(p[0], p[1], p[2]).project(this.camera);
      xy[i * 2] = ((v.x + 1) / 2) * widthPx;
      xy[i * 2 + 1] = ((1 - v.y) / 2) * heightPx;
    }
    return pickNearest({ xy }, xPx, yPx, PICK_RADIUS_PX);
  }

  dispose(): void {
    this.disposed = true;
    this.controls.dispose();
    for (const texture of this.textures) texture.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line)
        o.geometry.dispose();
    });
    this.stars?.material.dispose();
    for (const material of [
      this.earthMaterial,
      this.airMaterial,
      this.moonMaterial,
      this.stationMaterial,
      this.pointsMaterial,
      this.ringMaterial,
      this.haloMaterial,
      this.coastMaterial,
      this.gridMaterial,
      this.orbitMaterial,
    ])
      material.dispose();
    this.renderer.dispose();
  }
}
