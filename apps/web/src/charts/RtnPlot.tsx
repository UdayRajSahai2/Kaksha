/**
 * Where each secondary sits relative to the primary at TCA, in the primary's RTN frame
 * (spec CONJ-03): transverse (along-track) across, radial up in one panel and normal
 * (cross-track) up in the other. Square axes, so distances read true. Approaches with a
 * matching CDM are drawn as squares, others as circles: status not by colour alone.
 */
import type { Conjunctions } from '@kaksha/shared';
import { fixed } from '../lib/format.ts';
import styles from './RtnPlot.module.css';

type Item = Conjunctions['items'][number];

const SIZE = 220;
const PAD = 28;

function Panel({
  items,
  limitKm,
  vertical,
  label,
}: {
  readonly items: readonly Item[];
  readonly limitKm: number;
  readonly vertical: 'rKm' | 'nKm';
  readonly label: string;
}) {
  const half = (SIZE - 2 * PAD) / 2;
  const c = SIZE / 2;
  const x = (km: number) => c + (km / limitKm) * half;
  const y = (km: number) => c - (km / limitKm) * half;
  return (
    <figure className={styles.figure}>
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className={styles.plot}
        role="img"
        aria-label={`${label} against transverse position of each secondary at TCA, ±${limitKm} km`}
      >
        <rect x={PAD} y={PAD} width={2 * half} height={2 * half} className={styles.frame} />
        <line x1={c} y1={PAD} x2={c} y2={SIZE - PAD} className={styles.axis} />
        <line x1={PAD} y1={c} x2={SIZE - PAD} y2={c} className={styles.axis} />
        <text x={SIZE - PAD} y={SIZE - 8} textAnchor="end" className={styles.label}>
          T, km (±{fixed(limitKm, 0)})
        </text>
        <text x={8} y={PAD - 10} className={styles.label}>
          {label}, km
        </text>
        <circle cx={c} cy={c} r={3} className={styles.primary} />
        {items.map((i) => {
          const px = x(i.rtnKm.tKm);
          const py = y(i.rtnKm[vertical]);
          const key = `${i.secondaryId}-${i.tca}`;
          return i.cdm === null ? (
            <circle key={key} cx={px} cy={py} r={3.5} className={styles.point}>
              <title>{`${i.secondaryName ?? i.secondaryId}: ${fixed(i.missKm, 2)} km`}</title>
            </circle>
          ) : (
            <rect key={key} x={px - 3.5} y={py - 3.5} width={7} height={7} className={styles.cdm}>
              <title>{`${i.secondaryName ?? i.secondaryId}: ${fixed(i.missKm, 2)} km, CDM ${i.cdm.cdmId}`}</title>
            </rect>
          );
        })}
      </svg>
    </figure>
  );
}

export function RtnPlot({ items, limitKm }: { readonly items: readonly Item[]; readonly limitKm: number }) {
  return (
    <div className={styles.pair}>
      <Panel items={items} limitKm={limitKm} vertical="rKm" label="R (radial)" />
      <Panel items={items} limitKm={limitKm} vertical="nKm" label="N (cross-track)" />
    </div>
  );
}
