/**
 * The catalogue stars as three.js points (spec EXP-01), shared by the globe and the solar-system
 * scene. Positions are ICRF directions on a sphere of `radius`; the caller turns them into its
 * own axes through the object's matrix and keeps the sphere centred on its camera.
 */
import * as THREE from 'three';
import { type StarField, starRgb } from './stars.ts';

const VERTEX = /* glsl */ `
  attribute vec3 color;
  attribute float mag;
  uniform float pixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = color;
    // Each magnitude is a factor of 2.512 in light; shown as size, then as opacity.
    vAlpha = clamp(1.05 - 0.16 * mag, 0.18, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(3.6 - 0.5 * mag, 1.0, 4.4) * pixelRatio;
  }
`;
const FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    gl_FragColor = vec4(vColor, vAlpha * (1.0 - r * r * 0.7));
  }
`;

export type StarPoints = THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

export function starPoints(stars: StarField, radius: number, pixelRatio: number): StarPoints {
  const color = new Float32Array(stars.count * 3);
  for (let i = 0; i < stars.count; i++) color.set(starRgb(stars.bv[i] ?? 0), i * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      stars.dirIcrf.map((v) => v * radius),
      3,
    ),
  );
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('mag', new THREE.BufferAttribute(stars.mag, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: { pixelRatio: { value: pixelRatio } },
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -1;
  points.matrixAutoUpdate = false;
  return points;
}
