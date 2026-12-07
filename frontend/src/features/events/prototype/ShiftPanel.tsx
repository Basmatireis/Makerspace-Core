import { Close, Edit, UserFollow } from '@carbon/icons-react';
import { Button, ComboBox, IconButton, Link as CarbonLink } from '@carbon/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DetailPanel, DetailPanelHead, DetailPanelSection } from '../../../app/components/DetailPanel';
import { dateOf, longDate } from '../../opendays/model/dates';
import {
  ASSIGNABLE,
  conflictOf,
  free,
  initials,
  isOrganizer,
  ME,
  type Helper,
  type Position,
  type ShiftRef,
} from './model';
import { JoinButton, PositionState, shiftTime } from './parts';
import { PolicyEditor, PolicyTag } from './policy';
import { usePrototype } from './store';

/** PROTOTYPE: the shift detail beside the list: who is there, free places with Join, and Assign for organizers. */
export function ShiftPanel({ refOf, onClose }: { refOf: ShiftRef; onClose: () => void }) {
  const { event, shift } = refOf;
  const { events, persona, setPositionPolicy, setEditingShift } = usePrototype();
  const session = event.sessions.find((item) => item.id === shift.sessionId);
  const conflict = conflictOf(events, shift);
  return (
    <DetailPanel className="od-detail">
      <DetailPanelHead
        title={shift.name}
        meta={`${longDate(dateOf(shift.startsAt))} · ${shiftTime(shift)}`}
        secondary={
          <CarbonLink as={Link} to={`/events/prototype/${event.id}`}>
            {event.name}
          </CarbonLink>
        }
        helper={session ? `Session: ${session.name}${session.location ? ` · ${session.location}` : ''}` : undefined}
        actions={
          <>
            {isOrganizer(persona) && (
              <IconButton
                kind="ghost"
                size="sm"
                label="Edit shift"
                onClick={() => {
                  onClose();
                  setEditingShift(shift.id);
                }}
              >
                <Edit />
              </IconButton>
            )}
            <IconButton kind="ghost" size="sm" label="Close" onClick={onClose}>
              <Close />
            </IconButton>
          </>
        }
      />
      {shift.description && <p className="evp-panel-text">{shift.description}</p>}
      {conflict && !shift.positions.some((item) => item.helpers.some((h) => h.id === ME.id)) && (
        <p className="evp-conflict evp-panel-text">
          Overlaps your shift “{conflict.shift.name}” ({conflict.event.name}). You can still join.
        </p>
      )}
      {shift.positions.map((position) => (
        <DetailPanelSection
          key={position.id}
          title={`${position.name} · ${position.helpers.length} of ${position.required}`}
          action={<PositionState event={event} shift={shift} position={position} />}
        >
          <PositionPeople refOf={refOf} position={position} organizer={isOrganizer(persona)} />
          {isOrganizer(persona) ? (
            <PolicyEditor
              id={`policy-${position.id}`}
              variant="compact"
              value={position.policy}
              onChange={(policy) => setPositionPolicy(position.id, policy)}
            />
          ) : (
            <p className="evp-policy-line">
              Who can sign up: <PolicyTag policy={position.policy} />
            </p>
          )}
        </DetailPanelSection>
      ))}
    </DetailPanel>
  );
}

function PositionPeople({ refOf, position, organizer }: { refOf: ShiftRef; position: Position; organizer: boolean }) {
  const { event, shift } = refOf;
  const { assign, leave } = usePrototype();
  const [assigning, setAssigning] = useState(false);
  const candidates = ASSIGNABLE.filter((person) => !position.helpers.some((helper) => helper.id === person.id));
  return (
    <ul className="evp-people">
      {position.helpers.map((helper) => (
        <li key={helper.id}>
          <i className={`od-av${helper.id === ME.id ? ' is-me' : ''}`}>{initials(helper.name)}</i>
          <span>
            {helper.id === ME.id ? 'You' : helper.name}
            {helper.external && (
              <small className="evp-kind">
                {' '}
                · {helper.kind === 'anonymous' ? 'anonymous' : 'no account, e-mail confirmed'}
              </small>
            )}
          </span>
          {helper.id === ME.id ? (
            <JoinButton event={event} shift={shift} position={position} />
          ) : (
            organizer && (
              <IconButton
                kind="ghost"
                size="sm"
                label={`Remove ${helper.name}`}
                onClick={() => leave(position.id, helper.id)}
              >
                <Close />
              </IconButton>
            )
          )}
        </li>
      ))}
      {Array.from({ length: free(position) }, (_, index) => (
        <li key={`free-${index}`} className="evp-people__free">
          <i className="od-av od-av--free is-needed" />
          <span>Free place</span>
          {index === 0 && (
            <span className="evp-people__acts">
              {organizer && !assigning && (
                <Button kind="ghost" size="sm" renderIcon={UserFollow} onClick={() => setAssigning(true)}>
                  Assign
                </Button>
              )}
              <JoinButton event={event} shift={shift} position={position} />
            </span>
          )}
        </li>
      ))}
      {assigning && (
        <li className="evp-people__assign">
          <ComboBox<Helper>
            id={`assign-${position.id}`}
            titleText="Assign someone"
            placeholder="Type a name"
            size="sm"
            items={candidates}
            itemToString={(item) => item?.name ?? ''}
            onChange={({ selectedItem }) => {
              if (selectedItem) assign(position.id, selectedItem);
              setAssigning(false);
            }}
          />
        </li>
      )}
    </ul>
  );
}
