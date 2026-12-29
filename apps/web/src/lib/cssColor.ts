/**
 * Reads a colour token as sRGB 0-1 for WebGL and canvas code, so three.js uses the same
 * tokens as CSS (docs/CRAFT_REVIEW.md). Any CSS colour syntax works (oklch included):
 * the browser paints one pixel and the value is read back.
 */
import type { Rgb } from '../globe/GlobeScene.ts';

let probe: CanvasRenderingContext2D | null = null;

/** `scope` is the element whose tokens to read: a stage kept dark has its own values. */
export function tokenRgb(name: string, scope: Element = document.documentElement): Rgb {
  const css = getComputedStyle(scope).getPropertyValue(name).trim();
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (probe === null || css === '') return [0.5, 0.5, 0.5];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r = 128, g = 128, b = 128] = probe.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

export function tokenCss(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
