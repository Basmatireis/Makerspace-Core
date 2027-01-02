import { useState } from 'react';
import { Button, IconButton, OverflowMenu, OverflowMenuItem } from '@carbon/react';
import { Close, Download, Login, Logout } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getDownloadVisitFileUrl } from '../../../api/generated/attendance/attendance';
import type { PersonalBalance, VisitFile } from '../../../api/generated/models';
import { ActionRow, ActionRows } from '../../../app/components/ActionRows';
import { WarningNote } from '../../../app/components/WarningNote';
import { DetailPanel, DetailPanelSection } from '../../../app/components/DetailPanel';
import { formatDate, formatTime } from '../../../app/dateTime';
import { formatFileSize } from '../../../app/fileSize';
import { useCurrentUser } from '../../auth/auth';
import { hasPermission, PermissionId } from '../../auth/permissions';
import { formatMoney } from '../../orders/formatting';
import { toCents } from '../../orders/money';
import { canReadTrainingRecords, trainingRecordsOptions, trainingStatusLabels } from '../../trainings/queries';
import { addressLine, namedPerson } from '../../users/personAddress';
import { personOptions, personStatusOptions } from '../../users/queries';
import { checkInMethodLabel, stayLabel } from '../presentation';
import { isTeam, roleText, type Attendee } from '../today';
import { AttendeeAvatar } from './AttendeeAvatar';

const SHORT_LIST = 4;

type Props = {
  person: Attendee;
  now: number;
  /** Undefined while the files cannot be seen or are not loaded. */
  files?: VisitFile[];
  filesFailed: boolean;
  balance?: PersonalBalance;
  canAssist: boolean;
  canCorrect: boolean;
  pending: boolean;
  onCheckIn: () => void;
  onCheckOut: () => void;
  onVoid: () => void;
  /** Only the sheet of small screens can be closed; beside the list the panel is always there. */
  onClose?: () => void;
};

/** What the team needs to know about one person: their visit, files, open payments and trainings. */
export function AttendeePanel({
  person,
  now,
  files,
  filesFailed,
  balance,
  canAssist,
  canCorrect,
  pending,
  onCheckIn,
  onCheckOut,
  onVoid,
  onClose,
}: Props) {
  const user = useCurrentUser();
  const { visit } = person;
  const canOpenPerson = hasPermission(user, PermissionId.peoplereadall);
  const open = [
    ...(balance?.unbilledJobs ?? []).map((job) => ({
      id: job.id,
      title: job.title,
      text: `${job.machineName}, ${formatDate(job.startedAt)}`,
      amount: job.price,
    })),
    // Without the right to read jobs only their sum arrives.
    ...(balance && balance.unbilledJobs.length === 0 && toCents(balance.unbilledJobsTotal) > 0
      ? [{ id: 'jobs', title: 'Machine jobs', text: 'Not on an order yet', amount: balance.unbilledJobsTotal }]
      : []),
    ...(balance?.unpaidOrders ?? []).map((order) => ({
      id: order.id,
      title: order.itemSummary,
      text: `Order ${order.reference}`,
      amount: order.outstandingAmount,
    })),
  ];
  return (
    <DetailPanel className="attendance-panel">
      <header className="attendance-panel__head">
        <AttendeeAvatar person={person} size="md" />
        <div>
          <h2>{person.name}</h2>
          <p>{roleText(person)}</p>
          <Address personId={person.personId} canRead={canOpenPerson} />
        </div>
        <div className="attendance-panel__tools">
          {visit && canCorrect && (
            <OverflowMenu size="md" flipped iconDescription={`More for ${person.name}`}>
              <OverflowMenuItem itemText="Remove check-in" onClick={onVoid} />
            </OverflowMenu>
          )}
          {onClose && (
            <IconButton label="Close" kind="ghost" size="md" align="left" onClick={onClose}>
              <Close />
            </IconButton>
          )}
        </div>
      </header>
      <PresenceText person={person} now={now} canReadStatus={canOpenPerson} />
      <div className="attendance-panel__buttons">
        {canAssist && visit && (
          <Button size="md" kind="tertiary" renderIcon={Logout} disabled={pending} onClick={onCheckOut}>
            Check out
          </Button>
        )}
        {canAssist && !visit && !isTeam(person) && (
          <Button size="md" renderIcon={Login} disabled={pending} onClick={onCheckIn}>
            Check in
          </Button>
        )}
        {canOpenPerson && (
          <Button size="md" kind="ghost" as={Link} to={`/people/${person.personId}`}>
            Open profile
          </Button>
        )}
      </div>
      {visit?.labRulesOpen && (
        <DetailPanelSection title="Lab Rules">
          <p>Not confirmed yet. They can do it at the kiosk or in the app.</p>
        </DetailPanelSection>
      )}
      {visit && filesFailed && (
        <DetailPanelSection title="Files">
          <p>The uploaded files could not be loaded.</p>
        </DetailPanelSection>
      )}
      {visit && files && files.length > 0 && (
        <DetailPanelSection title="Files">
          <ActionRows label={`Files of ${person.name}`}>
            {files.map((file) => (
              <ActionRow
                key={file.id}
                title={file.fileName}
                text={`${formatFileSize(file.sizeBytes)}, ${formatTime(file.uploadedAt)}`}
              >
                <Button
                  kind="ghost"
                  size="md"
                  hasIconOnly
                  renderIcon={Download}
                  iconDescription={`Download ${file.fileName}`}
                  tooltipPosition="left"
                  href={getDownloadVisitFileUrl(file.id)}
                />
              </ActionRow>
            ))}
          </ActionRows>
          <p className="attendance-quiet">Deleted at check-out.</p>
        </DetailPanelSection>
      )}
      {open.length > 0 && (
        <DetailPanelSection title="Not paid yet">
          <ActionRows>
            {open.map((item) => (
              <ActionRow key={item.id} title={item.title} text={item.text}>
                <WarningNote>{formatMoney(item.amount)}</WarningNote>
              </ActionRow>
            ))}
          </ActionRows>
        </DetailPanelSection>
      )}
      {canReadTrainingRecords(user, person.personId) && <Trainings personId={person.personId} />}
    </DetailPanel>
  );
}

/** The photo may be missing and the name shared; the address is what always tells people apart. */
function Address({ personId, canRead }: { personId: string; canRead: boolean }) {
  const person = useQuery({ ...personOptions(personId), enabled: canRead });
  return person.data?.email ? <p>{addressLine(namedPerson(person.data))}</p> : null;
}

function PresenceText({ person, now, canReadStatus }: { person: Attendee; now: number; canReadStatus: boolean }) {
  const { visit } = person;
  const away = !visit && !isTeam(person);
  const status = useQuery({ ...personStatusOptions(person.personId), enabled: away && canReadStatus });
  if (visit)
    return (
      <p>
        Here since <strong>{formatTime(visit.checkedInAt)}</strong> ({stayLabel(visit.checkedInAt, now)}).{' '}
        {checkInMethodLabel(visit.checkInMethod)}.
      </p>
    );
  if (person.duty)
    return (
      <p>
        Signed up for today, <strong>{person.duty}</strong>.
      </p>
    );
  if (!away) return <p>Not signed up for today.</p>;
  const lastVisit = status.data?.lastVisitOn;
  return (
    <p>
      Not here.
      {lastVisit && ` Last visit ${formatDate(lastVisit)}.`}
      {lastVisit === null && ' No visit so far.'}
    </p>
  );
}

function Trainings({ personId }: { personId: string }) {
  const [all, setAll] = useState(false);
  const records = useQuery(trainingRecordsOptions(personId));
  if (!records.data) return null;
  const trained = records.data.items.filter((record) => record.status !== 'not_trained');
  const shown = all ? trained : trained.slice(0, SHORT_LIST);
  return (
    <DetailPanelSection title="Trainings">
      {trained.length === 0 ? (
        <p className="attendance-quiet">Nothing yet.</p>
      ) : (
        <ul className="attendance-panel__trainings">
          {shown.map((record) => (
            <li key={record.trainingId}>
              {record.trainingName}
              <small>{trainingStatusLabels[record.status]}</small>
            </li>
          ))}
        </ul>
      )}
      {trained.length > SHORT_LIST && (
        <Button kind="ghost" size="sm" className="attendance-panel__more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${trained.length}`}
        </Button>
      )}
    </DetailPanelSection>
  );
}
