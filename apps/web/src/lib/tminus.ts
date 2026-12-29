/**
 * What to show for a launch's NET (spec MAP-03): a T-minus only as fine as LL2's NET precision
 * allows, never finer. For coarse precisions LL2's NET is a placeholder date (on 21 Nov 2026,
 * month and year NETs sat on the period's last day at 00:00 UTC, and one Q1 NET on 31 January),
 * so those show only the period, taken from the precision and the NET's UTC year or month.
 */
import { NET_PRECISIONS, type NetUnit } from '@kaksha/shared';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(n).padStart(2, '0');

export type NetDisplay = {
  /** T-minus or T-plus, or null when the precision is too coarse for a countdown. */
  readonly countdown: string | null;
  /** When, in words, as precise as the NET is: a UTC time, a date or a period. */
  readonly when: string;
  readonly unit: NetUnit | 'unknown';
};

function utcDate(d: Date): string {
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "T−2 d 03:04:05", "T+00:12", "~T−5 h": sign, then days, then the unit's resolution. */
function countdown(deltaMs: number, unit: 'second' | 'minute' | 'hour'): string {
  const sign = deltaMs >= 0 ? 'T−' : 'T+';
  const ms = Math.abs(deltaMs);
  if (unit === 'hour') {
    const hours = Math.round(ms / 3_600_000);
    return hours < 48 ? `~${sign}${hours} h` : `~${sign}${Math.round(hours / 24)} d`;
  }
  // Floor, so the countdown never shows less time left than there is.
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86_400);
  const hh = pad2(Math.floor((s % 86_400) / 3600));
  const mm = pad2(Math.floor((s % 3600) / 60));
  const clock = unit === 'second' ? `${hh}:${mm}:${pad2(s % 60)}` : `${hh}:${mm}`;
  return `${sign}${days > 0 ? `${days} d ` : ''}${clock}`;
}

export function netDisplay(netIso: string, precisionAbbrev: string | null, nowMs: number): NetDisplay {
  const net = new Date(netIso);
  const unit = precisionAbbrev === null ? undefined : NET_PRECISIONS[precisionAbbrev]?.unit;
  const year = net.getUTCFullYear();
  const time = `${pad2(net.getUTCHours())}:${pad2(net.getUTCMinutes())}`;
  switch (unit) {
    case 'second':
    case 'minute':
      return {
        countdown: countdown(net.getTime() - nowMs, unit),
        when: `${utcDate(net)}, ${time} UTC`,
        unit,
      };
    case 'hour':
      return {
        countdown: countdown(net.getTime() - nowMs, unit),
        when: `${utcDate(net)}, about ${time} UTC`,
        unit,
      };
    case 'day': {
      const part =
        precisionAbbrev === 'AM'
          ? ', morning (local)'
          : precisionAbbrev === 'PM'
            ? ', afternoon (local)'
            : '';
      return { countdown: null, when: `${utcDate(net)}${part}`, unit };
    }
    case 'week':
      return { countdown: null, when: `Week of ${utcDate(net)}`, unit };
    case 'month':
      return { countdown: null, when: `${MONTHS[net.getUTCMonth()]} ${year}`, unit };
    case 'period':
      if (precisionAbbrev === 'Y') return { countdown: null, when: String(year), unit };
      if (precisionAbbrev === 'FY') return { countdown: null, when: `Fiscal year ${year}`, unit };
      if (precisionAbbrev === 'DEC') return { countdown: null, when: `${Math.floor(year / 10) * 10}s`, unit };
      return { countdown: null, when: `${precisionAbbrev} ${year}`, unit };
    default:
      // No precision, or one LL2 added after 21 Nov 2026: claim only the date.
      return { countdown: null, when: `${utcDate(net)} (precision not given)`, unit: 'unknown' };
  }
}

/**
 * Whether a launch's time is behind `atMs`: its NET when that is good to the day or better, the end
 * of its UTC month when only the month is given. A coarser NET says nothing, so it never counts.
 */
export function netHasPassed(netIso: string, precisionAbbrev: string | null, atMs: number): boolean {
  const unit = precisionAbbrev === null ? undefined : NET_PRECISIONS[precisionAbbrev]?.unit;
  const net = new Date(netIso);
  if (unit === 'month') return Date.UTC(net.getUTCFullYear(), net.getUTCMonth() + 1) <= atMs;
  const precise = unit === 'second' || unit === 'minute' || unit === 'hour' || unit === 'day';
  return precise && net.getTime() < atMs;
}
