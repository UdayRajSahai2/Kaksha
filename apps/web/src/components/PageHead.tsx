/**
 * The head every view shares (spec EXP-02): its title, one plain sentence saying what question the
 * page answers, and the accuracy notice (spec WEB-11), always in view and never behind a click.
 */
import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';

type Props = {
  readonly title: string;
  readonly lead: ReactNode;
  readonly notice?: ReactNode;
  /** Controls that belong to the whole page, set beside the title. */
  readonly children?: ReactNode;
};

export function PageHead({ title, lead, notice, children }: Props) {
  return (
    <header className="page-head">
      <title>{`${title} · Kaksha`}</title>
      <div className="page-head__row">
        <h1 className="page-title">{title}</h1>
        {children}
      </div>
      <p className="page-head__lead">{lead}</p>
      {notice === undefined ? null : (
        <p className="notice">
          <Icon name="info" />
          <span>{notice}</span>
        </p>
      )}
    </header>
  );
}
