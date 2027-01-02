import { useState } from 'react';
import { Checkbox, FormGroup, InlineNotification, Modal, Stack, TextArea } from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Membership, SupervisorRow } from '../../api/generated/models';
import { changePersonMembership } from '../../api/generated/people/people';
import { setStaffingExcusal } from '../../api/generated/supervisors/supervisors';
import { ApiError } from '../../api/http-client';
import { plural } from '../dashboard/format';
import { PersonLineById } from './PersonLine';
import { isTodo, membershipLabel } from './staffing';
import { staffingKeys } from './staffingQueries';

const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Check the connection and try again.';

/** What a change of the membership system role means for the person, in the dialog's words. */
function membershipConsequence(row: SupervisorRow, target: Membership): string {
  const first = row.name.split(' ')[0];
  if (target === 'visitor')
    return `${first} stops staffing open days: they lose their supervisor or trainee places, their upcoming open-day assignments are removed and they no longer have a minimum. Extra roles stay.`;
  if (target === 'supervisor')
    return `${first} takes supervisor places from now on and the open days already staffed still count towards this semester's minimum. Extra roles stay.`;
  return `${first} takes trainee places from now on. Extra roles stay.`;
}

/** Changing the membership is guarded by the person's version that the overview row carries. */
export function MembershipDialog({
  member,
  target,
  onClose,
  onChanged,
}: {
  member: SupervisorRow | null;
  target: Membership | null;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: (request: { row: SupervisorRow; membership: Membership }) =>
      changePersonMembership(request.row.personId, {
        membership: request.membership,
        expectedVersion: request.row.personVersion,
      }),
    onSuccess: async (_result, request) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: staffingKeys.dashboards }),
        client.invalidateQueries({ queryKey: ['open-days'] }),
        client.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      onChanged(`${request.row.name} is now ${membershipLabel(request.membership).toLowerCase()}`);
      onClose();
    },
  });
  const close = () => {
    change.reset();
    onClose();
  };
  const open = member !== null && target !== null;
  const label = target ? membershipLabel(target) : '';

  return (
    <Modal
      open={open}
      size="sm"
      modalHeading={`Make ${member?.name ?? ''} a ${label.toLowerCase()}?`}
      primaryButtonText={change.isPending ? 'Saving…' : `Make ${label.toLowerCase()}`}
      primaryButtonDisabled={change.isPending}
      danger={target === 'visitor'}
      secondaryButtonText="Cancel"
      onRequestClose={close}
      onRequestSubmit={() => {
        if (member && target) change.mutate({ row: member, membership: target });
      }}
    >
      {member && target && (
        <Stack gap={5}>
          <PersonLineById personId={member.personId} name={member.name} />
          <p>{membershipConsequence(member, target)}</p>
          {change.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Not changed"
              subtitle={errorText(change.error)}
            />
          )}
        </Stack>
      )}
    </Modal>
  );
}

/**
 * Several trainees become supervisors at once. Those who are ready are ticked, anyone else needs a deliberate tick,
 * and selected people who are not trainees stay as they are. Each change is guarded by that person's version; when one
 * fails, the dialog stays open with the people who are left and their reloaded versions.
 */
export function PromoteDialog({
  members,
  readyAfter,
  onClose,
  onPromoted,
}: {
  members: SupervisorRow[];
  readyAfter: number;
  onClose: () => void;
  onPromoted: (message: string) => void;
}) {
  const client = useQueryClient();
  const trainees = members
    .filter((row) => row.membership === 'trainee')
    .sort((a, b) => Number(isTodo(b, 'ready')) - Number(isTodo(a, 'ready')) || a.name.localeCompare(b.name));
  // Whoever is promoted here is no trainee afterwards, so the note keeps the count from the start.
  const [others] = useState(members.length - trainees.length);
  const [ticked, setTicked] = useState(() => trainees.filter((row) => isTodo(row, 'ready')).map((row) => row.personId));
  const chosen = trainees.filter((row) => ticked.includes(row.personId));
  const promote = useMutation({
    mutationFn: async (rows: SupervisorRow[]) => {
      const failed: Array<{ row: SupervisorRow; error: unknown }> = [];
      for (const row of rows) {
        try {
          await changePersonMembership(row.personId, { membership: 'supervisor', expectedVersion: row.personVersion });
        } catch (error) {
          failed.push({ row, error });
        }
      }
      return failed;
    },
    onSuccess: async (failed, rows) => {
      const changed = rows.filter((row) => !failed.some((item) => item.row === row));
      await Promise.all([
        client.invalidateQueries({ queryKey: staffingKeys.dashboards }),
        client.invalidateQueries({ queryKey: ['open-days'] }),
        client.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      if (changed.length > 0)
        onPromoted(
          changed.length === 1
            ? `${changed[0].name} is now supervisor`
            : `${changed.length} trainees are now supervisors`,
        );
      if (failed.length === 0) onClose();
    },
  });
  const failed = promote.data ?? [];

  return (
    <Modal
      open
      size="sm"
      modalHeading="Make trainees supervisors"
      primaryButtonText={
        promote.isPending ? 'Saving…' : chosen.length === 1 ? 'Make 1 supervisor' : `Make ${chosen.length} supervisors`
      }
      primaryButtonDisabled={promote.isPending || chosen.length === 0}
      secondaryButtonText="Cancel"
      onRequestClose={() => {
        // Closing would hide who could not be changed.
        if (!promote.isPending) onClose();
      }}
      onRequestSubmit={() => {
        if (chosen.length > 0 && !promote.isPending) promote.mutate(chosen);
      }}
    >
      <div className="st-promote">
        <p>They take supervisor places from now on. Open days already staffed still count. Extra roles stay.</p>
        <FormGroup legendText="Trainees">
          {trainees.map((row) => (
            <Checkbox
              key={row.personId}
              id={`staffing-promote-${row.personId}`}
              labelText={row.name}
              helperText={`${isTodo(row, 'ready') ? 'Ready' : 'Not ready yet'}, ${row.staffedAsTrainee} of ${plural(readyAfter, 'open day')} as trainee`}
              checked={ticked.includes(row.personId)}
              onChange={(_event, { checked }) =>
                setTicked((current) =>
                  checked ? [...current, row.personId] : current.filter((id) => id !== row.personId),
                )
              }
            />
          ))}
        </FormGroup>
        {others > 0 && (
          <p className="st-secondary">
            {others === 1
              ? '1 selected person is not a trainee and stays as they are.'
              : `${others} selected people are not trainees and stay as they are.`}
          </p>
        )}
        {failed.length > 0 && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title={`Not changed: ${failed.map((item) => item.row.name).join(', ')}`}
            subtitle={errorText(failed[0].error)}
          />
        )}
      </div>
    </Modal>
  );
}

const REASON_LIMIT = 500;

/** Excusing a person sets their minimum for this semester to zero; the reason is for the Leitung only. */
export function ExcuseDialog({
  member,
  periodId,
  periodName,
  onClose,
  onExcused,
}: {
  member: SupervisorRow | null;
  periodId: string | null;
  periodName: string;
  onClose: () => void;
  onExcused: (message: string) => void;
}) {
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const excuse = useMutation({
    mutationFn: (request: { row: SupervisorRow; periodId: string; reason: string }) =>
      setStaffingExcusal(request.periodId, request.row.personId, { reason: request.reason }),
    onSuccess: async (_result, request) => {
      await client.invalidateQueries({ queryKey: staffingKeys.dashboards });
      onExcused(`${request.row.name} is excused for ${periodName}`);
      close();
    },
  });
  function close() {
    excuse.reset();
    setReason('');
    onClose();
  }
  const tooLong = reason.length > REASON_LIMIT;

  return (
    <Modal
      open={member !== null && periodId !== null}
      size="sm"
      modalHeading={`Excuse ${member?.name ?? ''} for ${periodName}?`}
      primaryButtonText={excuse.isPending ? 'Saving…' : 'Excuse'}
      primaryButtonDisabled={excuse.isPending || tooLong}
      secondaryButtonText="Cancel"
      onRequestClose={close}
      onRequestSubmit={() => {
        if (member && periodId && !tooLong) excuse.mutate({ row: member, periodId, reason: reason.trim() });
      }}
    >
      <Stack gap={5}>
        {member && <PersonLineById personId={member.personId} name={member.name} />}
        <p>
          An excused person has no open-day minimum for this semester and never counts as below it. Open days they staff
          still count.
        </p>
        <TextArea
          id="staffing-excuse-reason"
          labelText="Reason (optional)"
          helperText="Only people who see the staffing overview can read it. Do not enter health or medical details."
          rows={3}
          value={reason}
          invalid={tooLong}
          invalidText={`Use at most ${REASON_LIMIT} characters.`}
          onChange={(event) => setReason(event.target.value)}
        />
        {excuse.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Not excused"
            subtitle={errorText(excuse.error)}
          />
        )}
      </Stack>
    </Modal>
  );
}
