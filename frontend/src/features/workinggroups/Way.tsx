import type { ReactNode } from 'react';
import { CheckmarkFilled, CircleDash, CircleFilled, ErrorFilled, WarningFilled } from '@carbon/icons-react';
import { currentStep, type WayStep } from './wayModel';

const ICON = {
  done: CheckmarkFilled,
  now: CircleFilled,
  todo: CircleDash,
  bad: ErrorFilled,
  ask: WarningFilled,
};

/** The way from top to bottom. The step where it stands carries `children`: the text and the buttons. */
export function Way({ steps, children }: { steps: readonly WayStep[]; children?: ReactNode }) {
  const now = currentStep(steps);
  return (
    <ol className="wg-way">
      {steps.map((step) => {
        const Icon = ICON[step.state];
        return (
          <li key={step.label} className={`is-${step.state}`} aria-current={step === now ? 'step' : undefined}>
            <Icon size={20} aria-hidden="true" />
            <div>
              <p className="wg-way__head">
                <strong>{step.label}</strong>
                {step.meta && <span>{step.meta}</span>}
              </p>
              {step === now && children && <div className="wg-way__body">{children}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const TRACK_CLASS = { done: ' is-done', now: '', todo: '', bad: ' is-bad', ask: ' is-ask' };

/** The same way as one bar with a word, for a row. */
export function WayTrack({ steps, label }: { steps: readonly WayStep[]; label?: string }) {
  const now = currentStep(steps);
  const index = steps.indexOf(now);
  const text = label ?? now.label;
  return (
    <span
      className={`wg-track${TRACK_CLASS[now.state]}`}
      role="img"
      aria-label={`Stage: ${text}, step ${index + 1} of ${steps.length}`}
    >
      <span className="wg-track__bar" aria-hidden="true">
        {steps.map((step, at) => (
          <i key={step.label} className={at < index ? 'is-past' : at === index ? 'is-now' : ''} />
        ))}
      </span>
      <span className="wg-track__l" aria-hidden="true">
        {text}
      </span>
    </span>
  );
}

/** What somebody wrote when they sent it back or declined it. */
export function Quote({ text, by }: { text: string; by?: string }) {
  return (
    <blockquote className="wg-reason">
      <p>{text}</p>
      {by && <small>{by}</small>}
    </blockquote>
  );
}
