/**
 * The solar-system scene (spec BEY-04) in plain three.js (ADR-0007). Bodies are markers of a
 * fixed pixel size, not spheres at true size, which would be invisible at this scale. Paths are
 * lines. Floating origin: the view calls `setScene` with positions already made relative to the
 * selected body in float64, then scaled, so the float32 GPU buffers never hold large numbers
 * and the selected body sits at the origin, where the camera looks.
 *
 * Axes: the J2000 ecliptic, x to the equinox, z to the ecliptic north pole, drawn as three.js
 * y up: (x, y, z) -> (x, z, -y).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export type Rgb = readonly [number, number, number];

export type SceneMarker = { readonly position: readonly [number, number, number]; readonly color: Rgb };
export type ScenePath = {
  readonly points: readonly (readonly [number, number, number])[];
  readonly color: Rgb;
  /** Dashed for predicted (future) paths, solid for past ones (spec BEY-06). */
  readonly dashed: boolean;
};

const MARKER_PX = 7;

const MARKER_VERTEX = /* glsl */ `
  attribute vec3 color;
  uniform float size;
  varying vec3 vColor;
  void main() {
    vColor = color;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size;
  }
`;
const MARKER_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (dot(c, c) > 0.25) discard;
    gl_FragColor = vec4(vColor, 1.0);
  }
`;

const toThree = (p: readonly [number, number, number]) => [p[0], p[2], -p[1]] as const;

export class SolarScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly markers: THREE.Points;
  private readonly markerMaterial: THREE.ShaderMaterial;
  private paths: THREE.Line[] = [];
  private dirty = true;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.001, 5000);
    this.camera.position.set(0, 40, 45);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.minDistance = 0.05;
    this.controls.maxDistance = 1500;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
    });
    this.markerMaterial = new THREE.ShaderMaterial({
      vertexShader: MARKER_VERTEX,
      fragmentShader: MARKER_FRAGMENT,
      uniforms: { size: { value: MARKER_PX * this.renderer.getPixelRatio() } },
      depthTest: false,
    });
    this.markers = new THREE.Points(new THREE.BufferGeometry(), this.markerMaterial);
    this.markers.renderOrder = 2;
    this.scene.add(this.markers);
  }

  setBackground(color: Rgb): void {
    this.scene.background = new THREE.Color().setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace);
    this.dirty = true;
  }

  setScene(markers: readonly SceneMarker[], paths: readonly ScenePath[]): void {
    const position = new Float32Array(markers.length * 3);
    const color = new Float32Array(markers.length * 3);
    markers.forEach((m, i) => {
      position.set(toThree(m.position), i * 3);
      color.set(m.color, i * 3);
    });
    this.markers.geometry.dispose();
    this.markers.geometry = new THREE.BufferGeometry();
    this.markers.geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    this.markers.geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));

    for (const line of this.paths) {
      this.scene.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.paths = paths.map((p) => {
      const geometry = new THREE.BufferGeometry().setFromPoints(
        p.points.map((q) => new THREE.Vector3(...toThree(q))),
      );
      const c = new THREE.Color().setRGB(p.color[0], p.color[1], p.color[2], THREE.SRGBColorSpace);
      const material = p.dashed
        ? new THREE.LineDashedMaterial({ color: c, dashSize: 0.15, gapSize: 0.12 })
        : new THREE.LineBasicMaterial({ color: c });
      const line = new THREE.Line(geometry, material);
      if (p.dashed) line.computeLineDistances();
      this.scene.add(line);
      return line;
    });
    this.dirty = true;
  }

  resize(widthPx: number, heightPx: number): void {
    this.renderer.setSize(widthPx, heightPx, false);
    this.camera.aspect = widthPx / Math.max(1, heightPx);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  renderIfDirty(): void {
    if (!this.dirty) return;
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }

  dispose(): void {
    this.controls.dispose();
    this.markers.geometry.dispose();
    this.markerMaterial.dispose();
    for (const line of this.paths) {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.renderer.dispose();
  }
}
