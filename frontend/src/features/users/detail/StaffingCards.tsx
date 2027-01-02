import { useRef } from 'react';
import { Button } from '@carbon/react';
import { CalendarAdd, CheckmarkFilled, ErrorFilled, Locked, Unlocked } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { PersonMakerspaceStatus, SupervisorRow } from '../../../api/generated/models';
import { ActionRow, ActionRows } from '../../../app/components/ActionRows';
import { StackCard } from '../../../app/components/CardList';
import { formatDate, formatTime } from '../../../app/dateTime';
import { useNow } from '../../../app/useNow';
import { useCurrentUser } from '../../auth/auth';
import { hasPermission, PermissionId } from '../../auth/permissions';
import { dayLabel } from '../../dashboard/format';
import { accessConditions, accessState, accessVerdict, membershipLabel } from '../staffing';
import { focusIfLost, useRoomAccess } from '../useRoomAccess';

const SHOWN_DAYS = 4;

function openDaysText(row: SupervisorRow): string {
  const counts = `${row.staffed} staffed, ${row.booked} signed up`;
  if (row.excused) return `${counts}. Excused this semester.`;
  if (row.minimum === 0) return `${counts} this semester.`;
  return `${counts}${row.missing > 0 ? `, ${row.missing} missing` : ''}. The minimum is ${row.minimum} this semester.`;
}

/** The open days of the semester against the minimum, and the next ones the person is signed up for. */
export function OpenDaysCard({
  personId,
  status,
  own,
}: {
  personId: string;
  status: PersonMakerspaceStatus;
  own: boolean;
}) {
  const user = useCurrentUser();
  const now = useNow();
  const { staffing } = status;
  const upcoming = status.upcomingOpenDayAssignments ?? [];
  const canAssign =
    hasPermission(user, PermissionId.open_daysassign) && hasPermission(user, PermissionId.supervisor_dashboardread);
  const segments = staffing ? Math.max(staffing.minimum, staffing.staffed + staffing.booked) : 0;
  return (
    <StackCard
      title={own ? 'Your open days' : 'Open days'}
      action={
        own ? (
          <Button as={Link} to="/profile?calendar=subscription" kind="ghost" size="md" renderIcon={CalendarAdd}>
            Add to calendar
          </Button>
        ) : (
          canAssign && (
            <Button as={Link} to={`/people/staffing?person=${personId}`} kind="ghost" size="md">
              Assign
            </Button>
          )
        )
      }
    >
      {staffing && (
        <p className="person-count">
          <span className="person-pips" aria-hidden="true">
            {Array.from({ length: segments }, (_, index) => (
              <i
                key={index}
                className={
                  index < staffing.staffed
                    ? 'is-staffed'
                    : index < staffing.staffed + staffing.booked
                      ? 'is-booked'
                      : undefined
                }
              />
            ))}
          </span>
          {openDaysText(staffing)}
        </p>
      )}
      {(upcoming.length > 0 || staffing?.lastOpenDayAt) && (
        <ActionRows label="Open days">
          {upcoming.slice(0, SHOWN_DAYS).map((assignment) => (
            <ActionRow
              key={assignment.assignmentId}
              title={`${dayLabel(assignment.startsAt, now)}, ${formatTime(assignment.startsAt)}–${formatTime(assignment.endsAt)}`}
              text={membershipLabel(assignment.role)}
            >
              Signed up
            </ActionRow>
          ))}
          {staffing?.lastOpenDayAt && (
            <ActionRow title={<span className="person-quiet">{formatDate(staffing.lastOpenDayAt)}</span>}>
              <span className="person-quiet">Last staffed</span>
            </ActionRow>
          )}
        </ActionRows>
      )}
      {!staffing && upcoming.length === 0 && (
        <p className="person-quiet">
          You are not signed up for an open day. The calendar also shows your event shifts and the events you attend.
        </p>
      )}
      {upcoming.length > SHOWN_DAYS && (
        <p className="person-quiet">And {upcoming.length - SHOWN_DAYS} more after that.</p>
      )}
    </StackCard>
  );
}

/** Whether the person has room access, what they need for it, and for the team the button that records a change. */
export function RoomAccessCard({ row, own }: { row: SupervisorRow; own: boolean }) {
  const user = useCurrentUser();
  const record = useRoomAccess();
  const card = useRef<HTMLDivElement>(null);
  const canRecord = !own && hasPermission(user, PermissionId.open_daysmanage);
  const state = accessState(row);
  const { since, todo } = row.roomAccess;
  const save = (hasAccess: boolean) =>
    record.mutate({ rows: [row], hasAccess }, { onSuccess: () => focusIfLost(card.current) });
  const button = (hasAccess: boolean, label: string) => (
    <Button
      kind="ghost"
      size="md"
      renderIcon={hasAccess ? Unlocked : Locked}
      disabled={record.isPending}
      onClick={() => save(hasAccess)}
    >
      {label}
    </Button>
  );
  const sinceText = since ? ` since ${formatDate(since)}` : '';
  return (
    <div ref={card} tabIndex={-1}>
      <StackCard
        title="Room access"
        // Access that was earned and not given yet has its button on the "Missing" card.
        action={
          canRecord &&
          (state === 'yes'
            ? button(false, 'Mark as taken away')
            : state === 'no' && todo !== 'give' && button(true, 'Mark as given'))
        }
      >
        <p className="person-count">
          {state === 'yes' ? (
            <>
              <Unlocked className="person-icon--ok" aria-hidden="true" />
              Has access{sinceText}
            </>
          ) : (
            <>
              <Locked aria-hidden="true" />
              {state === 'no' ? `No access${sinceText}` : 'Not recorded yet'}
            </>
          )}
        </p>
        {state !== 'unknown' && <p className="person-quiet">{accessVerdict(row)}</p>}
        <ActionRows label="Conditions for room access">
          {accessConditions(row).map((condition) => (
            <ActionRow
              key={condition.id}
              icon={
                condition.met ? (
                  <CheckmarkFilled className="person-icon--ok" aria-label="Met" />
                ) : (
                  <ErrorFilled className="person-icon--bad" aria-label="Not met" />
                )
              }
              title={condition.label}
            >
              {condition.detail}
            </ActionRow>
          ))}
        </ActionRows>
        {canRecord && state === 'unknown' && (
          <div className="person-details__buttons">
            {button(true, 'Has access')}
            {button(false, 'No access')}
          </div>
        )}
      </StackCard>
    </div>
  );
}
