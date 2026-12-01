import { Button, InlineNotification, TextArea, TextInput } from '@carbon/react';
import { ArrowLeft, Checkmark } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { updateTerminalStaffJob } from '../../../api/generated/kiosk-staff/kiosk-staff';
import type { TerminalStaffJob, TerminalStaffPersonRef } from '../../../api/generated/models';
import { kioskErrorText } from './errors';
import { PersonTable } from './PersonTable';
import { kioskStaffKeys } from './queries';

type Role = 'recipient' | 'operator';

/** Edit job: title, notes, recipient and operator; machine, runs and everything else stay. */
export function EditJob({ job, onDone }: { job: TerminalStaffJob; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(job.title ?? '');
  const [notes, setNotes] = useState(job.notes ?? '');
  const [recipient, setRecipient] = useState<TerminalStaffPersonRef | null>(job.recipient);
  const [operator, setOperator] = useState<TerminalStaffPersonRef | null>(job.operator);
  const [picking, setPicking] = useState<Role | null>(null);
  const save = useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: () => {
      if (!recipient || !operator) throw new Error('Pick the recipient and the operator.');
      return updateTerminalStaffJob(job.id, {
        expectedVersion: job.version,
        title: title.trim(),
        notes: notes.trim() || null,
        recipientPersonId: recipient.personId,
        operatorPersonId: operator.personId,
      });
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(kioskStaffKeys.job(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: kioskStaffKeys.jobs() });
      onDone();
    },
  });

  if (picking) {
    const current = picking === 'recipient' ? recipient : operator;
    return (
      <div className="kiosk-staff-page kiosk-staff-wizard">
        <h1 className="tablet-identify__title">{picking === 'recipient' ? 'Who is it for?' : 'Who runs it?'}</h1>
        <PersonTable
          id={`kiosk-job-edit-${picking}`}
          title={picking === 'recipient' ? 'Recipient' : 'Operator'}
          purpose={picking}
          selectedId={current?.personId ?? null}
          onSelect={(person) => {
            if (picking === 'recipient') setRecipient(person);
            else setOperator(person);
            setPicking(null);
          }}
        />
        <div className="kiosk-staff-wizard__nav">
          <Button kind="secondary" size="xl" renderIcon={ArrowLeft} onClick={() => setPicking(null)}>
            Back
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="kiosk-staff-page kiosk-staff-wizard">
      <h1 className="tablet-identify__title">Edit job</h1>
      {save.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="The job was not saved"
          subtitle={kioskErrorText(save.error)}
        />
      )}
      <div className="kiosk-staff-form">
        <TextInput
          id="kiosk-job-edit-title"
          size="lg"
          labelText="Title"
          autoComplete="off"
          maxLength={200}
          invalid={title.trim().length === 0}
          invalidText="A job needs a title."
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <TextArea
          id="kiosk-job-edit-notes"
          labelText="Notes (optional)"
          rows={3}
          maxLength={2000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
        <dl className="kiosk-staff-summary kiosk-staff-summary--people">
          <dt>Recipient</dt>
          <dd>
            {recipient?.displayName ?? '—'}
            <Button kind="ghost" size="md" onClick={() => setPicking('recipient')}>
              Change
            </Button>
          </dd>
          <dt>Operator</dt>
          <dd>
            {operator?.displayName ?? '—'}
            <Button kind="ghost" size="md" onClick={() => setPicking('operator')}>
              Change
            </Button>
          </dd>
        </dl>
      </div>
      <div className="kiosk-staff-wizard__nav">
        <Button kind="secondary" size="xl" renderIcon={ArrowLeft} disabled={save.isPending} onClick={onDone}>
          Cancel
        </Button>
        <Button
          size="xl"
          renderIcon={Checkmark}
          disabled={!title.trim() || !recipient || !operator || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
}
