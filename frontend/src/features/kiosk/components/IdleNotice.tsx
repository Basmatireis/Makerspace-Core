/** How long before the end the countdown shows; earlier the line is empty or shows `children`. */
const warnSeconds = 15;

/**
 * The line at the bottom of a kiosk screen that says when the tablet goes back to the start screen by itself, so the
 * next person never finds what the previous one left open.
 */
export function IdleNotice({
  left,
  target = 'the start screen',
  children,
}: {
  left: number;
  /** Where the tablet goes. */
  target?: string;
  /** Shown until the countdown starts. */
  children?: string;
}) {
  return (
    <p className="tablet-identify__idle">
      {left <= warnSeconds ? `No activity — returning to ${target} in ${left} s.` : children}
    </p>
  );
}
