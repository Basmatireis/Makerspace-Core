import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatTime } from '../../app/dateTime';
import { dayLabel } from './format';

type Props = {
  of: { startsAt: string; endsAt: string };
  now: number;
  /** What it is: the open day or the event. */
  title: string;
  /** Below the title: the shift and position, or the place on an open day. */
  detail?: string;
  /** Where the whole row leads to. */
  to?: string | null;
  /** Its button at the end. */
  children?: ReactNode;
};

/** One commitment or free place in two short lines: date and time, title and detail. */
export function Row({ of, now, title, detail, to, children }: Props) {
  return (
    <li className="db-then__row">
      <span>
        <strong>{dayLabel(of.startsAt, now)}</strong>
        <span className="db-then__detail db-nowrap">
          {formatTime(of.startsAt)}–{formatTime(of.endsAt)}
        </span>
      </span>
      <span>
        <strong>{to ? <Link to={to}>{title}</Link> : title}</strong>
        {detail && <span className="db-then__detail">{detail}</span>}
      </span>
      {children || <span />}
    </li>
  );
}
