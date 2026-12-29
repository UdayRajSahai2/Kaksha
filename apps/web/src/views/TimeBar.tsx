/**
 * Time control shared by every view (spec WEB-01, WEB-09). Keyboard: Space plays or pauses,
 * arrows step a minute (Shift: an hour), [ and ] change speed, N jumps to now and plays.
 */
import { type CSSProperties, useEffect, useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import { localClock, utc } from '../lib/format.ts';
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
      if (e.key === ' ') {
        // Space on a focused button or link belongs to that control.
        if (e.target instanceof HTMLElement && e.target.closest('button, a, summary')) return;
        s.togglePlay();
      } else if (e.key === 'ArrowRight') s.stepTime(e.shiftKey ? HOUR_MS : MINUTE_MS);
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
      <button
        type="button"
        className="btn btn--primary btn--icon timebar__play"
        onClick={togglePlay}
        aria-label={playing ? 'Pause time' : 'Play time'}
        title={playing ? 'Pause (Space)' : 'Play (Space)'}
      >
        <Icon name={playing ? 'pause' : 'play'} size={18} />
      </button>
      <div className="timebar__now">
        <span className="measured timebar__clock" aria-live="off">
          {utc(t)}
        </span>
        <span className="timebar__state" data-playing={playing}>
          {localClock(t)}, {playing ? `running at ${rate}×` : 'paused'}
        </span>
      </div>
      <div className="timebar__controls">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => stepTime(-HOUR_MS)}
          aria-label="Back one hour"
        >
          <Icon name="back" />1 h
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => stepTime(HOUR_MS)}
          aria-label="Forward one hour"
        >
          1 h<Icon name="forward" />
        </button>
        <label className="timebar__rate">
          <span className="visually-hidden">Speed</span>
          <select
            className="input"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value) as (typeof RATES)[number])}
          >
            {RATES.map((r) => (
              <option key={r} value={r}>
                {r}× speed
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="timebar__scrub">
        <span aria-hidden="true">−3 days</span>
        <input
          className="timebar__slider"
          type="range"
          min={minMin}
          max={maxMin}
          step={1}
          value={offsetMin}
          style={{ '--progress': progress } as CSSProperties}
          onChange={(e) => setTime(origin + Number(e.target.value) * MINUTE_MS)}
          aria-label="View time, minutes from when the page opened"
          aria-valuetext={utc(t)}
        />
        <span aria-hidden="true">+7 days</span>
      </div>
      <button type="button" className="btn btn--sm" onClick={goLive} title="Now, in real time (N)">
        <Icon name="now" />
        Now
      </button>
      <button
        type="button"
        className="btn btn--ghost btn--icon timebar__help"
        popoverTarget="time-keys"
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
      >
        <Icon name="keyboard" />
      </button>
      <ul id="time-keys" popover="auto" className="timebar__keys">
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
