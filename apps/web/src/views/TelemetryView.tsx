/**
 * Telemetry for the synthetic spacecraft KAKSHA-SIM-1 (spec TLM-01 to TLM-06, WEB-12): the
 * latest value of each channel with its limit state, one channel's trend with alarms marked,
 * and the alarm history with acknowledgement. Live values arrive over a WebSocket at most
 * once a second. Status is shown by a word and a symbol as well as colour (WEB-09).
 */
import { KAKSHA_SIM_1, limitSeverity, type TelemetryParameter } from '@kaksha/shared/telemetry';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { acknowledgeAlarm, useAlarms, useTelemetrySeries } from '../app/api.ts';
import { TrendChart } from '../charts/TrendChart.tsx';
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { fixed, utc } from '../lib/format.ts';
import { withGaps } from '../lib/series.ts';
import type { Mode } from '../lib/useMode.ts';

const SPACECRAFT = KAKSHA_SIM_1.spacecraft;
const PARAMETERS: readonly TelemetryParameter[] = KAKSHA_SIM_1.packets.flatMap((p) => p.parameters);
const WINDOWS_MIN = [30, 180, 1440] as const;
const STATUS = {
  ok: { label: 'OK', symbol: '●', className: 'chip chip--ok' },
  yellow: { label: 'Caution', symbol: '▲', className: 'chip chip--warn' },
  red: { label: 'Alarm', symbol: '■', className: 'chip chip--bad' },
} as const;
const STALE_AFTER_MS = 5000;

type Frame = { readonly timeMs: number; readonly values: Record<string, number> };

/** The latest frame from the stream; reconnects every few seconds if the socket drops. */
function useLatestFrame(): { frame: Frame | null; connected: boolean } {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const open = () => {
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${scheme}://${window.location.host}/v1/telemetry/${SPACECRAFT}/stream`);
      socket.onopen = () => setConnected(true);
      socket.onmessage = (m) => {
        const event = JSON.parse(String(m.data)) as {
          type: string;
          timeMs?: number;
          values?: Record<string, number>;
        };
        if (event.type === 'frame' && event.timeMs !== undefined && event.values !== undefined) {
          setFrame({ timeMs: event.timeMs, values: event.values });
        }
      };
      socket.onclose = () => {
        setConnected(false);
        if (!closed) retry = setTimeout(open, 3000);
      };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, []);
  return { frame, connected };
}

function display(p: TelemetryParameter, value: number): string {
  if (p.states) return p.states[String(Math.round(value))] ?? String(Math.round(value));
  const digits = p.scale >= 0.01 ? 2 : 3;
  return `${fixed(value, digits)}${p.unit === '' ? '' : ` ${p.unit}`}`;
}

export function TelemetryView({ mode }: { readonly mode: Mode }) {
  const { frame, connected } = useLatestFrame();
  const [channel, setChannel] = useState('BATT_VOLTAGE_V');
  const [minutes, setMinutes] = useState<(typeof WINDOWS_MIN)[number]>(30);
  const series = useTelemetrySeries(SPACECRAFT, channel, minutes);
  const alarms = useAlarms(SPACECRAFT);
  const queryClient = useQueryClient();
  const ack = useMutation({
    mutationFn: acknowledgeAlarm,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['alarms', SPACECRAFT] }),
  });
  const [nowMs, setNowMs] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const stale = frame === null || nowMs - frame.timeMs > STALE_AFTER_MS;
  const selected = PARAMETERS.find((p) => p.name === channel);

  const columns = useMemo(() => {
    const points = series.data?.points ?? [];
    return withGaps(
      points.map((p) => Date.parse(p.time)),
      [points.map((p) => p.value)],
    );
  }, [series.data]);
  const markers = useMemo(
    () =>
      (alarms.data?.items ?? [])
        .filter((a) => a.channel === channel)
        .map((a) => ({ tS: Date.parse(a.raisedAt) / 1000, label: `${a.rule} (${a.severity})` })),
    [alarms.data, channel],
  );

  return (
    <main id="main" className="container main telemetry-view">
      <PageHead
        title={`Telemetry: ${SPACECRAFT}`}
        lead="What a control room watches: a spacecraft’s vital signs, and an alarm when one goes wrong."
        notice={
          <>
            <strong>Synthetic spacecraft.</strong> {KAKSHA_SIM_1.description} Its power follows Kaksha&rsquo;s
            own eclipse model; faults are injected on a schedule to exercise the alarms.
          </>
        }
      />

      <section className="panel" aria-labelledby="now-title">
        <div className="panel__head">
          <h2 id="now-title">
            <HeadIcon name="telemetry" />
            Now
          </h2>
          <span
            className="live"
            role="status"
            data-state={frame === null ? (connected ? 'waiting' : 'off') : stale ? 'stale' : 'live'}
          >
            <span className="live__dot" aria-hidden="true" />
            {frame === null
              ? connected
                ? 'Connected; waiting for telemetry (is pnpm sim running?)'
                : 'Not connected to the telemetry stream'
              : `${stale ? 'Stale: last frame' : 'Frame'} ${utc(frame.timeMs)}`}
          </span>
        </div>
        <ul className="channel-grid">
          {PARAMETERS.map((p) => {
            const value = frame?.values[p.name];
            const state = STATUS[value === undefined ? 'ok' : limitSeverity(p, value)];
            return (
              <li key={p.name}>
                <button
                  type="button"
                  className="channel"
                  aria-pressed={p.name === channel}
                  onClick={() => setChannel(p.name)}
                >
                  <span className="channel__name">{p.description}</span>
                  <span className="channel__value measured">
                    {value === undefined ? '—' : display(p, value)}
                  </span>
                  {value === undefined ? null : (
                    <span className={state.className}>
                      <span aria-hidden="true">{state.symbol}</span> {state.label}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="panel" aria-labelledby="trend-title">
        <div className="panel__head">
          <h2 id="trend-title">
            <HeadIcon name="trend" />
            {selected?.description ?? channel}
          </h2>
          <fieldset className="segmented" aria-label="Time window">
            {WINDOWS_MIN.map((m) => (
              <button
                key={m}
                type="button"
                className="btn"
                aria-pressed={m === minutes}
                onClick={() => setMinutes(m)}
              >
                {m < 60 ? `${m} min` : `${m / 60} h`}
              </button>
            ))}
          </fieldset>
        </div>
        <div className="panel__body">
          {series.isError ? (
            <div className="state" role="alert">
              <p className="state__title">The trend could not be loaded</p>
              <p className="field__error">{series.error.message}</p>
            </div>
          ) : (series.data?.points.length ?? 0) < 2 ? (
            <div className="state">
              <p className="state__title">Not enough data in this window yet.</p>
            </div>
          ) : (
            <>
              <TrendChart
                title={`${channel} (${series.data?.resolution === '1 min' ? '1-minute means' : 'every sample'})`}
                unit={selected?.unit ?? ''}
                digits={2}
                columns={columns}
                series={[{ label: channel, colorToken: '--color-cool' }]}
                events={markers}
                mode={mode}
              />
              {selected?.limits.yellow || selected?.limits.red ? (
                <p className="panel__meta">
                  Limits: caution outside {selected.limits.yellow?.join(' to ') ?? '—'}, alarm outside{' '}
                  {selected.limits.red?.join(' to ') ?? '—'} {selected.unit}. Dashed lines mark alarms on this
                  channel.
                </p>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="alarms-title">
        <div className="panel__head">
          <h2 id="alarms-title">
            <HeadIcon name="alarm" />
            Alarms
          </h2>
          <span className="panel__meta">Newest first, last 50</span>
        </div>
        {(alarms.data?.items.length ?? 0) === 0 ? (
          <div className="state">
            <span className="state__icon" aria-hidden="true">
              <Icon name="check" size={22} />
            </span>
            <p className="state__title">No alarms</p>
            <p>Rules: static limits, rate of change, rolling z-score, sequence gaps and one combined rule.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Raised (UTC)</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Channel and rule</th>
                  <th scope="col">What</th>
                  <th scope="col">Cleared</th>
                  <th scope="col">Acknowledged</th>
                </tr>
              </thead>
              <tbody>
                {alarms.data?.items.map((a) => (
                  <tr key={a.id}>
                    <th scope="row" className="measured">
                      {utc(Date.parse(a.raisedAt))}
                    </th>
                    <td>
                      <span className={STATUS[a.severity].className}>
                        <span aria-hidden="true">{STATUS[a.severity].symbol}</span> {STATUS[a.severity].label}
                      </span>
                    </td>
                    <td>
                      <span className="measured">{a.channel}</span> / {a.rule}
                    </td>
                    <td>{a.message}</td>
                    <td className="measured">
                      {a.clearedAt === null ? 'open' : utc(Date.parse(a.clearedAt))}
                    </td>
                    <td>
                      {a.ackedAt === null ? (
                        <button
                          type="button"
                          className="btn btn--sm"
                          disabled={ack.isPending}
                          onClick={() => ack.mutate(a.id)}
                        >
                          Acknowledge
                        </button>
                      ) : (
                        <span className="measured">{utc(Date.parse(a.ackedAt))}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <footer className="footer">
        <div className="footer__inner">
          <p>
            Synthetic data from Kaksha&rsquo;s simulator, sent as CCSDS Space Packets and decoded with the
            telemetry dictionary. Stored in TimescaleDB: raw samples for 14 days, 1-minute means beyond an
            hour&rsquo;s view.
          </p>
        </div>
      </footer>
    </main>
  );
}
