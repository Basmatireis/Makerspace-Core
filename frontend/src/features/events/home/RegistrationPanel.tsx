import { Close } from '@carbon/icons-react';
import { IconButton } from '@carbon/react';
import type { ReactNode } from 'react';
import type { EventAttendance } from '../../../api/generated/models';
import { DetailPanel, DetailPanelHead } from '../../../app/components/DetailPanel';
import { AttendeeSection } from '../components/AttendeeList';
import { RegistrationSettings } from '../components/RegistrationForm';
import type { RegistrationTarget } from '../components/useRegistrationForm';

/**
 * A registration beside a list (the whole event, or a programme item in the upcoming list): who is coming, Register
 * for the signed-in member and, for organizers, the settings to change in place.
 */
export function RegistrationPanel({
  eventId,
  title,
  meta,
  secondary,
  target,
  attendance,
  canSignup,
  closed,
  editRegistration = false,
  onAttendees,
  inviteLabel,
  onClose,
}: {
  eventId: string;
  title: string;
  meta?: string;
  secondary?: ReactNode;
  target: RegistrationTarget;
  attendance?: EventAttendance;
  canSignup: boolean;
  closed: boolean;
  editRegistration?: boolean;
  onAttendees?: () => void;
  /** What people are invited to; absent where the viewer may not invite. */
  inviteLabel?: string;
  onClose: () => void;
}) {
  return (
    <DetailPanel className="od-detail">
      <DetailPanelHead
        title={title}
        meta={meta}
        secondary={secondary}
        actions={
          <IconButton kind="ghost" size="sm" label="Close" onClick={onClose}>
            <Close />
          </IconButton>
        }
      />
      {editRegistration && <RegistrationSettings eventId={eventId} target={target} attendance={attendance} />}
      {attendance && (
        <AttendeeSection
          eventId={eventId}
          attendance={attendance}
          canSignup={canSignup}
          closed={closed}
          onManage={onAttendees}
          inviteLabel={inviteLabel}
        />
      )}
    </DetailPanel>
  );
}
