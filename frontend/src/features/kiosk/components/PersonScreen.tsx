import { Button } from '@carbon/react';
import { ArrowLeft, Logout, Upload } from '@carbon/icons-react';
import type { PublicPresence } from '../../../api/generated/models';
import { formatTime, initials } from './format';
import { IdleNotice } from './IdleNotice';
import { useIdleCountdown } from './useIdleCountdown';

/**
 * What a tap on a name in the presence list opens: the person with the time they came in and the actions the tablet
 * offers them. Check out exists only where tapping a name may check out, Upload files only where the tablet takes
 * visitor uploads. It never lists the person's files: anyone can tap a name, so only the upload screen shows the files
 * that arrived through the codes it showed.
 */
export function PersonScreen({
  visit,
  resetSeconds,
  onCheckOut,
  onUpload,
  onBack,
}: {
  visit: PublicPresence;
  resetSeconds?: number;
  /** Set when the tablet checks out by a tap. */
  onCheckOut?: () => void;
  /** Set when the tablet has visitor uploads on. */
  onUpload?: () => void;
  onBack: () => void;
}) {
  const idleLeft = useIdleCountdown(onBack, resetSeconds);
  return (
    <div className="tablet-identify">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={onBack}>
          Back
        </Button>
      </div>
      <div className="tablet-personscreen">
        <span className="tablet-personscreen__avatar" aria-hidden="true">
          {initials(visit.displayName)}
        </span>
        <div>
          <h1 className="tablet-identify__title">{visit.displayName}</h1>
          <p className="tablet-home__lead">Here since {formatTime(visit.checkedInAt)}</p>
        </div>
      </div>
      {(onCheckOut || onUpload) && (
        <div className="tablet-personscreen__actions">
          {onCheckOut && (
            <Button
              className="tablet-action tablet-personscreen__action"
              size="2xl"
              renderIcon={Logout}
              onClick={onCheckOut}
            >
              Check out
            </Button>
          )}
          {onUpload && (
            <Button
              className="tablet-action tablet-personscreen__action"
              kind="secondary"
              size="2xl"
              renderIcon={Upload}
              onClick={onUpload}
            >
              Upload files
            </Button>
          )}
        </div>
      )}
      <IdleNotice left={idleLeft} />
    </div>
  );
}
