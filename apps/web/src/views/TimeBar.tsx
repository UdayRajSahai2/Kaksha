/**
 * Time control shared by every view (spec WEB-01, WEB-09). Keyboard: Space plays or pauses,
 * arrows step a minute (Shift: an hour), [ and ] change speed, N jumps to now and plays.
 */
import { useEffect, useState } from 'react';
import { utc } from '../lib/format.ts';
import { RATES, simTimeMs, useKaksha } from '../state/store.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** The slider spans 3 days back to 7 days ahead of the moment the page opened. */
const SLIDER_BACK_MS = 3 * DAY_MS;
const SLIDER_AHEAD_MS = 7 * DAY_MS;
const REFRESH_MS = 250;

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))
  );
}

export function useSimTime(): number {
  const [now, setNow] = useState(() => simTimeMs(useKaksha.getState(), Date.now()));
  useEffect(() => {
    const id = window.setInterval(() => setNow(simTimeMs(useKaksha.getState(), Date.now())), REFRESH_MS);
    const unsubscribe = useKaksha.subscribe((s) => setNow(simTimeMs(s, Date.now())));
    return () => {
      window.clearInterval(id);
      unsubscribe();
    };
  }, []);
  return now;
}

export function TimeBar() {
  const t = useSimTime();
  const { playing, rate, togglePlay, setRate, stepTime, setTime, goLive } = useKaksha();
  const [origin] = useState(() => Date.now());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useKaksha.getState();
      const i = RATES.indexOf(s.rate);
      if (e.key === ' ') s.togglePlay();
      else if (e.key === 'ArrowRight') s.stepTime(e.shiftKey ? HOUR_MS : MINUTE_MS);
      else if (e.key === 'ArrowLeft') s.stepTime(e.shiftKey ? -HOUR_MS : -MINUTE_MS);
      else if (e.key === ']') s.setRate(RATES[Math.min(RATES.length - 1, i + 1)] ?? s.rate);
      else if (e.key === '[') s.setRate(RATES[Math.max(0, i - 1)] ?? s.rate);
      else if (e.key === 'n' || e.key === 'N') s.goLive();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const offsetMin = Math.round((t - origin) / MINUTE_MS);
  return (
    <section className="timebar" aria-label="Time control">
      <div className="timebar__now">
        <span className="measured" aria-live="off">
          {utc(t)}
        </span>
        <span className="panel__meta">{playing ? `playing at ${rate}×` : 'paused'}</span>
      </div>
      <div className="button-row">
        <button type="button" className="btn" onClick={() => stepTime(-HOUR_MS)} aria-label="Back one hour">
          −1 h
        </button>
        <button type="button" className="btn" onClick={togglePlay} aria-pressed={playing}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="btn" onClick={() => stepTime(HOUR_MS)} aria-label="Forward one hour">
          +1 h
        </button>
        <label className="timebar__rate">
          <span className="panel__meta">Speed</span>
          <select
            className="input"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value) as (typeof RATES)[number])}
          >
            {RATES.map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={goLive}>
          Now
        </button>
      </div>
      <input
        className="timebar__slider"
        type="range"
        min={-SLIDER_BACK_MS / MINUTE_MS}
        max={SLIDER_AHEAD_MS / MINUTE_MS}
        step={1}
        value={Math.max(-SLIDER_BACK_MS / MINUTE_MS, Math.min(SLIDER_AHEAD_MS / MINUTE_MS, offsetMin))}
        onChange={(e) => setTime(origin + Number(e.target.value) * MINUTE_MS)}
        aria-label="Simulation time, minutes from when the page opened"
        aria-valuetext={utc(t)}
      />
      <p className="timebar__keys panel__meta">
        Keys: Space play or pause · ← → one minute (Shift: one hour) · [ ] speed · N now
      </p>
    </section>
  );
}
