import { ActionableNotification, Button, Link, Modal } from '@carbon/react';
import { useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import type { NotificationAlert } from '../../api/generated/models';
import { useNow } from '../../app/useNow';
import { InvitationAnswer } from '../events/components/InvitationAnswer';
import type { OwnInvitation } from '../events/invitation';
import { useInvitationAnswer, useLinkedInvitation } from '../events/useInvitationAnswer';
import { InvitationActions } from './InvitationActions';

type Props = {
  alert: NotificationAlert;
  eventId: string;
  attendanceId: string;
  /** Closes it without an answer, which the bell and the event page still offer. */
  onClose: () => void;
  onAnswered: (accepted: boolean) => void;
  onLater: () => void;
};

function EventLink({ alert, onOpen }: { alert: NotificationAlert; onOpen: () => void }) {
  return (
    <Link as={RouterLink} to={alert.link ?? ''} className="notification-invitation__title" onClick={onOpen}>
      {alert.title}
    </Link>
  );
}

/**
 * The pop-up or banner of an event invitation: its title opens the event, Accept and Decline take the place of the
 * rule's own button, and it can always be closed to answer later.
 */
export function InvitationNotice({
  alert,
  eventId,
  attendanceId,
  inline = false,
  onClose,
  onAnswered,
  onLater,
  onHold,
}: Props & {
  inline?: boolean;
  /** Somebody is about to use it: a pop-up must not time out under their hands. */
  onHold?: () => void;
}) {
  const now = useNow();
  return (
    <ActionableNotification
      className="notification-invitation"
      kind={alert.level}
      lowContrast
      inline={inline}
      hasFocus={false}
      role={alert.level === 'error' || alert.level === 'warning' ? 'alert' : 'status'}
      subtitle={
        <>
          <EventLink alert={alert} onOpen={onClose} />
          <span className="notification-invitation__body">{alert.body}</span>
        </>
      }
      onPointerEnter={onHold}
      onFocus={onHold}
      onClose={() => {
        onClose();
        return false;
      }}
    >
      <div className="notification-invitation__actions">
        <InvitationActions eventId={eventId} attendanceId={attendanceId} now={now} onAnswered={onAnswered} />
        {alert.allowLater && (
          <Button kind="ghost" size="sm" onClick={onLater}>
            Remind me later
          </Button>
        )}
      </div>
    </ActionableNotification>
  );
}

/** The dialog of an event invitation, answered with its two buttons. It appears once it is known what can be answered. */
export function InvitationDialog(props: Props) {
  // Taken once: the dialog must not change under the hands of whoever reads it.
  const [now] = useState(() => Date.now());
  const { invitation, canSignup, loading } = useLinkedInvitation(props.eventId, props.attendanceId, now);
  if (loading) return null;
  if (!invitation) return <PlainDialog {...props} />;
  return <AnswerDialog {...props} invitation={invitation} canSignup={canSignup} />;
}

function AnswerDialog({
  invitation,
  canSignup,
  ...props
}: Props & {
  invitation: OwnInvitation;
  canSignup: boolean;
}) {
  const { alert, eventId, onClose, onAnswered, onLater } = props;
  const { declined, canAccept, pending, error, answer } = useInvitationAnswer({
    eventId,
    invitation,
    canSignup,
    onAnswered,
  });
  // Answered elsewhere, full or over: what is left to do fits below the text.
  if (!canAccept || declined) {
    return (
      <PlainDialog {...props} error={error}>
        <InvitationAnswer eventId={eventId} invitation={invitation} canSignup={canSignup} onAnswered={onAnswered} />
      </PlainDialog>
    );
  }
  const decline = () => {
    if (!pending) answer(false);
  };
  return (
    <Modal
      open
      size="sm"
      className="notification-dialog"
      modalLabel="Event"
      modalHeading={<EventLink alert={alert} onOpen={onClose} />}
      primaryButtonText="Accept"
      primaryButtonDisabled={pending}
      secondaryButtonText="Decline"
      onRequestClose={onClose}
      onRequestSubmit={() => answer(true)}
      onSecondarySubmit={decline}
    >
      <DialogText alert={alert} error={error} onLater={onLater} />
    </Modal>
  );
}

function PlainDialog({
  alert,
  error = null,
  onClose,
  onLater,
  children,
}: Props & { error?: string | null; children?: ReactNode }) {
  return (
    <Modal
      open
      passiveModal
      size="sm"
      className="notification-dialog"
      modalLabel="Event"
      modalHeading={<EventLink alert={alert} onOpen={onClose} />}
      onRequestClose={onClose}
    >
      <DialogText alert={alert} error={error} onLater={onLater} />
      {children}
    </Modal>
  );
}

/** The text takes the focus: on Accept, a key pressed while the dialog appears would answer the invitation. */
function DialogText({
  alert,
  error,
  onLater,
}: {
  alert: NotificationAlert;
  error: string | null;
  onLater: () => void;
}) {
  return (
    <>
      <p className="notification-dialog__body notification-invitation__text" tabIndex={-1} data-modal-primary-focus>
        {alert.body}
      </p>
      {alert.allowLater && (
        <Button kind="ghost" size="sm" className="notification-invitation__later" onClick={onLater}>
          Remind me later
        </Button>
      )}
      {error && (
        <p className="notification-invitation__error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
