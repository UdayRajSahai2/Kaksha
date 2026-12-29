/**
 * The bright stars and constellation figures (spec SKY-02): the Yale Bright Star Catalogue to
 * magnitude 5.5, written by notebooks/bright_stars.py. Loaded on demand, so pages without a sky
 * do not carry it.
 */
export type StarFigure = { readonly name: string; readonly lines: readonly (readonly number[])[] };

export type StarField = {
  readonly count: number;
  /** ICRF unit vectors, x y z per star, brightest first. */
  readonly dirIcrf: Float32Array;
  /** Visual magnitude: smaller is brighter; about 6 is the naked-eye limit under a dark sky. */
  readonly mag: Float32Array;
  /** B-V colour index: about -0.3 for blue-white stars, 1.8 for red ones. */
  readonly bv: Float32Array;
  readonly names: ReadonlyMap<number, string>;
  readonly figures: readonly StarFigure[];
};

/** The Sun's B-V, used where the catalogue gives none, so the star is drawn near white. */
const DEFAULT_BV = 0.65;
const DEG = Math.PI / 180;

type RawStars = {
  readonly stars: readonly (readonly (number | null)[])[];
  readonly names: Readonly<Record<string, string>>;
  readonly figures: readonly StarFigure[];
};

export function starField(raw: RawStars): StarField {
  const count = raw.stars.length;
  const dirIcrf = new Float32Array(count * 3);
  const mag = new Float32Array(count);
  const bv = new Float32Array(count);
  raw.stars.forEach(([raDeg, decDeg, m, colour], i) => {
    const ra = (raDeg ?? Number.NaN) * DEG;
    const dec = (decDeg ?? Number.NaN) * DEG;
    dirIcrf.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], i * 3);
    mag[i] = m ?? Number.NaN;
    bv[i] = colour ?? DEFAULT_BV;
  });
  return {
    count,
    dirIcrf,
    mag,
    bv,
    names: new Map(Object.entries(raw.names).map(([i, name]) => [Number(i), name])),
    figures: raw.figures,
  };
}

let loading: Promise<StarField> | null = null;

export function loadStarField(): Promise<StarField> {
  loading ??= import('./bright-stars.json').then((m) => starField(m.default));
  return loading;
}

/**
 * A star's tint from its B-V index, sRGB 0 to 1: linear between a blue-white, a white and an
 * orange. A drawing aid that keeps the order of real star colours, not a colorimetric result.
 */
export function starRgb(bv: number): readonly [number, number, number] {
  const cool = Math.max(0, Math.min(1, (bv - 0.4) / 1.2));
  const hot = Math.max(0, Math.min(1, (0.4 - bv) / 0.7));
  return [1 - 0.3 * hot, 1 - 0.15 * hot - 0.24 * cool, 1 - 0.48 * cool];
}
