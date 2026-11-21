/**
 * Beyond Earth (spec BEY-01 to BEY-04, BEY-06, WEB-12): the Sun, Moon and planets at the shared
 * view time, computed in the browser with astronomy-engine through packages/astro, and the
 * deep-space spacecraft from JPL Horizons, interpolated with cubic Hermite between daily
 * states. True or logarithmic scale; the selected object is the origin (floating origin).
 * Spacecraft paths are solid up to the time Horizons was asked and dashed after it, where they
 * are predictions. The table is the text alternative: distances from the Earth and the Sun,
 * speed and one-way light time.
 */
import {
  geocentricIcrfKm,
  type HeliocentricState,
  heliocentricState,
  type InterpolationError,
  icrfToEcliptic,
  interpolateSamples,
  interpolationError,
  km,
  lightTime,
  SOLAR_BODIES,
  type SolarBody,
  type StateSample,
  utcMs,
  vec3,
} from '@kaksha/astro';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useSpacecraft } from '../app/api.ts';
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { tokenRgb } from '../lib/cssColor.ts';
import { fixed, utc, withError } from '../lib/format.ts';
import { type Scale, toScene } from '../lib/solarScale.ts';
import type { Mode } from '../lib/useMode.ts';
import { type ScenePath, SolarScene } from '../solar/SolarScene.ts';
import { TimeBar, useSimTime } from './TimeBar.tsx';

const AU_KM = 149_597_870.7;
const DAY_MS = 86_400_000;
/** Sidereal orbital periods in days, for drawing one orbit (NASA planetary fact sheets). */
const PERIOD_DAYS: Partial<Record<SolarBody, number>> = {
  Mercury: 87.969,
  Venus: 224.701,
  Earth: 365.256,
  Mars: 686.98,
  Jupiter: 4332.589,
  Saturn: 10_759.22,
  Uranus: 30_685.4,
  Neptune: 60_189,
};
const ORBIT_SAMPLES = 240;
/** Spacecraft paths drawn this far either side of the view time. */
const PATH_DAYS = 60;

type Triple = [number, number, number];
type Row = {
  readonly name: string;
  readonly kind: 'body' | 'spacecraft';
  readonly state: HeliocentricState;
  /** Spacecraft only: the view time is after Horizons was asked, so this is a prediction. */
  readonly predicted: boolean;
  /** Spacecraft only: how far interpolation between daily states may be off at the view time. */
  readonly error?: InterpolationError;
};

function bodyRows(tMs: number): Row[] {
  const t = utcMs(tMs);
  const rows: Row[] = SOLAR_BODIES.filter((b) => b !== 'Moon').map((body) => ({
    name: body,
    kind: 'body',
    state: heliocentricState(body, t),
    predicted: false,
  }));
  const earth = rows.find((r) => r.name === 'Earth')?.state;
  if (earth === undefined) return rows;
  // The Moon: the Earth's heliocentric position plus the Moon's geocentric one.
  const g = geocentricIcrfKm('Moon', t);
  const moon: HeliocentricState = {
    posIcrfKm: vec3(earth.posIcrfKm.x + g.x, earth.posIcrfKm.y + g.y, earth.posIcrfKm.z + g.z),
    velIcrfKmS: earth.velIcrfKmS,
  };
  return [...rows, { name: 'Moon', kind: 'body', state: moon, predicted: false }];
}

const fromSample = (s: StateSample): HeliocentricState => ({
  posIcrfKm: vec3(...s.posKm),
  velIcrfKmS: vec3(...s.velKmS),
});
const eclipticKm = (s: HeliocentricState): Triple => {
  const e = icrfToEcliptic(s.posIcrfKm);
  return [e.x, e.y, e.z];
};
const minus = (a: Triple, b: Triple): Triple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** The API's [x, y, z] arrays as typed triples (the generated client types them as number[]). */
const triple = (a: readonly number[]): Triple => [a[0] ?? Number.NaN, a[1] ?? Number.NaN, a[2] ?? Number.NaN];

export function SolarView({ mode }: { readonly mode: Mode }) {
  const tMs = useSimTime();
  const [scale, setScale] = useState<Scale>('log');
  const [origin, setOrigin] = useState('Sun');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SolarScene | null>(null);
  const [failed, setFailed] = useState(false);
  const spacecraft = useSpacecraft(tMs);

  const tracks = useMemo(
    () =>
      (spacecraft.data?.items ?? []).map((c) => ({
        name: c.name,
        fetchedMs: Date.parse(c.fetchedAt),
        samples: c.samples.map(
          (s): StateSample => ({ tMs: Date.parse(s.t), posKm: triple(s.posKm), velKmS: triple(s.velKmS) }),
        ),
      })),
    [spacecraft.data],
  );

  const rows = useMemo(() => {
    const craft: Row[] = [];
    for (const track of tracks) {
      const s = interpolateSamples(track.samples, tMs);
      if (s !== null)
        craft.push({
          name: track.name,
          kind: 'spacecraft',
          state: fromSample(s),
          predicted: tMs > track.fetchedMs,
          error: interpolationError(track.samples, tMs) ?? { posKm: 0, speedKmS: 0 },
        });
    }
    return [...bodyRows(tMs), ...craft];
  }, [tMs, tracks]);
  const earth = rows.find((r) => r.name === 'Earth') as Row;
  const originKm = eclipticKm((rows.find((r) => r.name === origin) ?? earth).state);

  // Orbits: one period of each planet, sampled from the view time; redrawn when a day passes.
  const day = Math.floor(tMs / DAY_MS);
  const orbits = useMemo(() => {
    const out: Triple[][] = [];
    for (const [body, period] of Object.entries(PERIOD_DAYS) as [SolarBody, number][]) {
      const points: Triple[] = [];
      for (let i = 0; i <= ORBIT_SAMPLES; i++) {
        points.push(
          eclipticKm(heliocentricState(body, utcMs(day * DAY_MS + (i / ORBIT_SAMPLES) * period * DAY_MS))),
        );
      }
      out.push(points);
    }
    return out;
  }, [day]);

  // Spacecraft paths, split at the fetch time: before it solid, after it dashed (predicted).
  const craftPaths = useMemo(
    () =>
      tracks.flatMap((track) => {
        const near = track.samples.filter((s) => Math.abs(s.tMs - day * DAY_MS) <= PATH_DAYS * DAY_MS);
        const toKm = (s: StateSample) => eclipticKm(fromSample(s));
        const past = near.filter((s) => s.tMs <= track.fetchedMs).map(toKm);
        const future = near.filter((s) => s.tMs >= track.fetchedMs - DAY_MS).map(toKm);
        return [
          { points: past, dashed: false },
          { points: future, dashed: true },
        ].filter((p) => p.points.length > 1);
      }),
    [tracks, day],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let scene: SolarScene;
    try {
      scene = new SolarScene(canvas);
    } catch {
      setFailed(true);
      return;
    }
    sceneRef.current = scene;
    const resize = new ResizeObserver(([entry]) => {
      if (entry) scene.resize(Math.floor(entry.contentRect.width), Math.floor(entry.contentRect.height));
    });
    resize.observe(canvas);
    let frame = requestAnimationFrame(function loop() {
      scene.renderIfDirty();
      frame = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: mode is not read, but it changes the tokens.
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene === null) return;
    scene.setBackground(tokenRgb('--color-globe-space'));
    const color = (r: Row) =>
      tokenRgb(
        r.kind === 'spacecraft'
          ? '--color-cool'
          : r.name === 'Sun'
            ? '--color-accent'
            : r.name === 'Earth'
              ? '--color-orbit-leo'
              : r.name === 'Moon'
                ? '--color-ink-2'
                : '--color-orbit-geo',
      );
    const markers = rows.map((r) => ({
      position: toScene(minus(eclipticKm(r.state), originKm), scale),
      color: color(r),
    }));
    const place = (points: Triple[]) => points.map((p) => toScene(minus(p, originKm), scale));
    const paths: ScenePath[] = [
      ...orbits.map((points) => ({
        points: place(points),
        color: tokenRgb('--color-rule'),
        dashed: false,
      })),
      ...craftPaths.map((p) => ({
        points: place(p.points),
        color: tokenRgb('--color-cool'),
        dashed: p.dashed,
      })),
    ];
    scene.setScene(markers, paths);
  }, [rows, orbits, craftPaths, originKm, scale, mode]);

  const earthKm = eclipticKm(earth.state);

  return (
    <main className="container main solar-view">
      <header className="page-head">
        <h1 className="page-title">Beyond Earth</h1>
        <p className="notice">
          <Icon name="info" />
          <span>
            The Sun, Moon and planets at the view time, from astronomy-engine (about one arcminute), and
            deep-space spacecraft from JPL Horizons. Markers are not to scale with the bodies; on the
            logarithmic scale distances from the centre are compressed, directions are kept. Spacecraft paths
            are dashed where they are predictions.
          </span>
        </p>
      </header>
      <div className="globe-layout">
        <section className="panel globe-layout__scene solar-stage" aria-label="Solar system">
          <div className="panel__head">
            <h2>
              <HeadIcon name="planet" />
              Centred on {origin}
            </h2>
            <fieldset className="segmented" aria-label="Scale">
              {(['true', 'log'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className="btn"
                  aria-pressed={scale === s}
                  onClick={() => setScale(s)}
                >
                  {s === 'true' ? 'True scale' : 'Logarithmic'}
                </button>
              ))}
            </fieldset>
          </div>
          {failed ? (
            <div className="state">
              <p className="state__title">The 3D view needs WebGL</p>
              <p>The table lists every object with its distances.</p>
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              className="globe-canvas"
              aria-label={`Sun, Moon, planets and spacecraft centred on ${origin}. Drag to rotate, scroll to zoom; the table has the same data.`}
            />
          )}
        </section>
        <section className="panel globe-layout__side" aria-labelledby="bodies-title">
          <div className="panel__head">
            <h2 id="bodies-title">
              <HeadIcon name="table" />
              Objects
            </h2>
            <span className="panel__meta">{utc(tMs)}</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Object</th>
                  <th scope="col" className="num">
                    From Earth, au
                  </th>
                  <th scope="col" className="num">
                    Light time
                  </th>
                  <th scope="col" className="num">
                    From Sun, au
                  </th>
                  <th scope="col" className="num">
                    Speed, km/s
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const pos = eclipticKm(r.state);
                  const fromEarthKm = Math.hypot(...minus(pos, earthKm));
                  const v = r.state.velIcrfKmS;
                  const errAu = (r.error?.posKm ?? 0) / AU_KM;
                  const errSpeed = r.error?.speedKmS ?? 0;
                  const why =
                    r.error !== undefined && (errAu > 0 || errSpeed > 0)
                      ? `Interpolating Horizons' daily states may be off here by up to about ${Math.round(r.error.posKm).toLocaleString('en')} km and ${errSpeed.toFixed(2)} km/s`
                      : undefined;
                  const lightSlow = (r.error?.posKm ?? 0) / 299_792.458 >= 0.5 ? '≈' : '';
                  return (
                    <tr key={r.name}>
                      <th scope="row">
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          aria-pressed={origin === r.name}
                          onClick={() => setOrigin(r.name)}
                        >
                          {r.name}
                        </button>
                        {r.predicted ? <span className="panel__meta"> predicted</span> : null}
                      </th>
                      <td className="num" title={why}>
                        {r.name === 'Earth'
                          ? '—'
                          : withError(fromEarthKm / AU_KM, errAu, r.name === 'Moon' ? 5 : 3)}
                      </td>
                      <td className="num" title={why}>
                        {r.name === 'Earth'
                          ? '—'
                          : `${lightSlow}${formatLightTime(lightTime(km(fromEarthKm)))}`}
                      </td>
                      <td className="num" title={why}>
                        {r.name === 'Sun' ? '—' : withError(Math.hypot(...pos) / AU_KM, errAu, 3)}
                      </td>
                      <td className="num" title={why}>
                        {r.name === 'Sun' || r.name === 'Moon'
                          ? '—'
                          : withError(Math.hypot(v.x, v.y, v.z), errSpeed, 2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="panel__meta">
            Speeds are heliocentric. Light time is one way, from the Earth&rsquo;s centre. Pick an object to
            centre the view on it. A spacecraft value marked &asymp; is rounded to what interpolating
            Horizons&rsquo; daily states supports at this time (a planet orbiter, a flyby or a close pass of
            the Sun); hover it for the size.
            {tracks.length === 0
              ? ' No spacecraft stored yet: the worker fetches them from JPL Horizons weekly (pnpm horizons; it needs KAKSHA_CONTACT).'
              : ''}
          </p>
        </section>
      </div>
      <TimeBar />
      <footer className="footer">
        <div className="footer__inner">
          <p>
            Bodies: astronomy-engine 2.1.19 (VSOP87 planets, a lunar series), checked against JPL DE421 within
            one arcminute. Spacecraft: {spacecraft.data?.citation ?? 'JPL Horizons'}; daily states, cubic
            Hermite in between. Heliocentric, geometric, J2000 ecliptic for drawing. Same view time as the
            globe. <Link to="/limits">Known limits</Link>
          </p>
        </div>
      </footer>
    </main>
  );
}

function formatLightTime(s: number): string {
  if (!Number.isFinite(s)) return '—';
  if (s < 60) return `${fixed(s, 2)} s`;
  if (s < 3600) return `${fixed(s / 60, 1)} min`;
  return `${fixed(s / 3600, 2)} h`;
}
