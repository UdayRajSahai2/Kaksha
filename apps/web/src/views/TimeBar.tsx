/**
 * Time control shared by every view (spec WEB-01, WEB-09). Keyboard: Space plays or pauses,
 * arrows step a minute (Shift: an hour), [ and ] change speed, N jumps to now and plays.
 */
import { type CSSProperties, useEffect, useState } from 'react';
import { Icon } from '../components/Icon.tsx';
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

  const minMin = -SLIDER_BACK_MS / MINUTE_MS;
  const maxMin = SLIDER_AHEAD_MS / MINUTE_MS;
  const offsetMin = Math.max(minMin, Math.min(maxMin, Math.round((t - origin) / MINUTE_MS)));
  const progress = `${(((offsetMin - minMin) / (maxMin - minMin)) * 100).toFixed(2)}%`;
  return (
    <section className="timebar" aria-label="Time control">
      <div className="timebar__now">
        <span className="measured timebar__clock" aria-live="off">
          {utc(t)}
        </span>
        <span className="timebar__state" data-playing={playing}>
          {playing ? `playing at ${rate}×` : 'paused'}
        </span>
      </div>
      <div className="timebar__controls">
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => stepTime(-HOUR_MS)}
          aria-label="Back one hour"
        >
          <Icon name="back" />1 h
        </button>
        <button
          type="button"
          className="btn btn--primary timebar__play"
          onClick={togglePlay}
          aria-pressed={playing}
        >
          <Icon name={playing ? 'pause' : 'play'} />
          {playing ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => stepTime(HOUR_MS)}
          aria-label="Forward one hour"
        >
          1 h<Icon name="forward" />
        </button>
        <span className="timebar__divider" aria-hidden="true" />
        <label className="timebar__rate">
          Speed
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
          <Icon name="now" />
          Now
        </button>
      </div>
      <div className="timebar__scrub">
        <input
          className="timebar__slider"
          type="range"
          min={minMin}
          max={maxMin}
          step={1}
          value={offsetMin}
          style={{ '--progress': progress } as CSSProperties}
          onChange={(e) => setTime(origin + Number(e.target.value) * MINUTE_MS)}
          aria-label="Simulation time, minutes from when the page opened"
          aria-valuetext={utc(t)}
        />
        <div className="timebar__range" aria-hidden="true">
          <span>3 days back</span>
          <span>7 days ahead</span>
        </div>
      </div>
      <ul className="timebar__keys" aria-label="Keyboard shortcuts">
        <li>
          <kbd>Space</kbd> play or pause
        </li>
        <li>
          <kbd>←</kbd> <kbd>→</kbd> one minute, with <kbd>Shift</kbd> one hour
        </li>
        <li>
          <kbd>[</kbd> <kbd>]</kbd> slower or faster
        </li>
        <li>
          <kbd>N</kbd> now
        </li>
      </ul>
    </section>
  );
}
