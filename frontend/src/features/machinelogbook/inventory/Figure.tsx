import type { ReactNode } from 'react';
import { WarningAltFilled } from '@carbon/icons-react';
import './lists.scss';

/**
 * A number in a list. The digits before the decimal point end at the same place in every row, so ones stand below ones;
 * a warning hangs in the margin and moves nothing.
 */
export function Figure({
  text,
  digits,
  decimals,
  warning,
  children,
}: {
  text: string;
  /** Room for the characters before the decimal point. */
  digits: number;
  /** Room for the point and the decimals, when rows have a different number of them: what follows stays in line. */
  decimals?: number;
  /** What the warning sign says. */
  warning?: string;
  /** The unit after the number. */
  children?: ReactNode;
}) {
  const point = text.indexOf('.');
  const whole = point < 0 ? text : text.slice(0, point);
  return (
    <span className="inv-figure" title={warning}>
      {warning && <WarningAltFilled aria-label={warning} />}
      <span style={{ minInlineSize: `${digits}ch` }}>{whole}</span>
      <span>
        {decimals ? (
          <span style={{ minInlineSize: `${decimals + 1}ch` }}>{point < 0 ? '' : text.slice(point)}</span>
        ) : (
          point >= 0 && text.slice(point)
        )}
        {children}
      </span>
    </span>
  );
}
