/**
 * The 3D globe in plain three.js (ADR-0007). Everything is drawn in the Earth-fixed frame
 * the workers produce (pseudo Earth-fixed: GMST rotation only), so the globe and the 2D map
 * show the same positions at the same time (spec WEB-07) and the Earth itself never rotates.
 *
 * - One THREE.Points object holds every satellite (spec WEB-03); positions, colours and a
 *   visibility flag are typed-array attributes updated in place.
 * - Picking projects positions on the CPU and takes the nearest on screen (spec WEB-05).
 * - The orbit line is drawn only for the selected object (spec WEB-06).
 * - The selected object carries a translucent sphere whose radius is the measured 95th
 *   percentile position error at its element age (spec HIST-05); below a few km it is
 *   smaller than a pixel at globe scale, and the selection panel gives the numbers.
 *
 * Scene units are 1,000 km. ECEF (z to the north pole) maps to three.js (y up) as
 * (x, y, z) -> (x, z, -y), a proper rotation.
 */
import { WGS84_A_KM, WGS84_F } from '@kaksha/astro';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hiddenBySphere, pickNearest } from '../lib/picking.ts';

const KM_PER_UNIT = 1000;
const EARTH_RADIUS_UNITS = WGS84_A_KM / KM_PER_UNIT;
const POINT_SIZE_PX = 2.5;
const SELECTED_SIZE_PX = 14;
const PICK_RADIUS_PX = 10;

export type Rgb = readonly [number, number, number];

export type GlobeColors = {
  readonly space: Rgb;
  readonly earth: Rgb;
  readonly coast: Rgb;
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
    gl_PointSize = pointSize * visible;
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
    gl_FragColor = vec4(vColor * dim, 1.0);
  }
`;
const DIMMED = 0.38;

// The selection marker is a ring, so selection is not shown by colour alone (spec WEB-09).
const RING_FRAGMENT = /* glsl */ `
  uniform vec3 ringColor;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5 || r < 0.32) discard;
    gl_FragColor = vec4(ringColor, 1.0);
  }
`;

// The Earth is shaded by the angle to the viewer only, darker toward the limb, so it reads as
// a sphere without implying a sunlit side the scene does not compute.
const EARTH_VERTEX = /* glsl */ `
  varying float vFacing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFacing = max(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)), 0.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const EARTH_FRAGMENT = /* glsl */ `
  uniform vec3 earthColor;
  varying float vFacing;
  void main() {
    gl_FragColor = vec4(earthColor * mix(0.55, 1.0, pow(vFacing, 0.6)), 1.0);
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
    uniforms: { earthColor: { value: new THREE.Vector3() } },
  });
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
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
    this.camera.position.set(0, 12, 32);
    this.controls = new OrbitControls(this.camera, canvas);
    // Damped camera motion eases a drag to a stop; off when the visitor asks for less motion.
    this.controls.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.8;
    this.controls.minDistance = EARTH_RADIUS_UNITS * 1.3;
    this.controls.maxDistance = 400;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
    });

    // WGS-84 ellipsoid: the polar axis (scene y) is shorter by the flattening.
    const earth = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS_UNITS, 96, 64), this.earthMaterial);
    earth.scale.set(1, 1 - WGS84_F, 1);
    this.scene.add(earth);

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
    this.scene.add(new THREE.LineSegments(coastGeometry, this.coastMaterial));

    this.pointsMaterial = new THREE.ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: POINTS_FRAGMENT,
      uniforms: {
        pointSize: { value: POINT_SIZE_PX * this.renderer.getPixelRatio() },
        dim: { value: 1 },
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
    this.scene.add(this.marker);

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
    const earthColor = this.earthMaterial.uniforms.earthColor;
    if (earthColor) (earthColor.value as THREE.Vector3).set(...colors.earth);
    this.coastMaterial.color = srgb(colors.coast);
    this.gridMaterial.color = srgb(colors.grid);
    this.orbitMaterial.color = srgb(colors.selected);
    this.haloMaterial.color = srgb(colors.selected);
    // Custom shaders write their colour straight out, so these stay sRGB.
    const ring = this.ringMaterial.uniforms.ringColor;
    if (ring) (ring.value as THREE.Vector3).set(...colors.selected);
    this.classColors = colors.classes;
    this.applyClassColors();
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
    if (dim) dim.value = index === null ? 1 : DIMMED;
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

  resize(widthPx: number, heightPx: number): void {
    this.renderer.setSize(widthPx, heightPx, false);
    this.camera.aspect = widthPx / Math.max(1, heightPx);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Renders if anything changed since the last frame; returns whether it rendered. */
  renderIfDirty(): boolean {
    // With damping, the controls keep moving for a moment after a drag and mark the scene dirty.
    this.controls.update();
    if (!this.dirty) return false;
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
    this.controls.dispose();
    this.points?.geometry.dispose();
    this.marker.geometry.dispose();
    this.orbitLine.geometry.dispose();
    this.halo.geometry.dispose();
    this.haloMaterial.dispose();
    this.renderer.dispose();
  }
}
