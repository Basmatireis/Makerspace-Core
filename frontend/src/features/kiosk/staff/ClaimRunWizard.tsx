import { Button, InlineNotification, ProgressIndicator, ProgressStep } from '@carbon/react';
import { ArrowLeft, ArrowRight, Checkmark } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { claimTerminalStaffRun } from '../../../api/generated/kiosk-staff/kiosk-staff';
import type {
  TerminalStaffClaimableRun,
  TerminalStaffJob,
  TerminalStaffPersonRef,
} from '../../../api/generated/models';
import { kioskErrorText } from './errors';
import { clockTime, runtime } from './format';
import { RunStatusTag } from './JobTags';
import { PersonTable } from './PersonTable';
import { kioskStaffKeys } from './queries';

const steps = ['recipient', 'operator'] as const;
type Step = (typeof steps)[number];
const stepLabels: Record<Step, string> = { recipient: 'Recipient', operator: 'Operator' };
const stepTitles: Record<Step, string> = { recipient: 'Who is it for?', operator: 'Who ran it?' };

/**
 * Claiming a recorded run from its row on the Jobs page: recipient, then operator, like in New job. The run becomes a
 * new job of this tablet, which opens directly.
 */
export function ClaimRunWizard({
  run,
  onCancel,
  onClaimed,
}: {
  run: TerminalStaffClaimableRun;
  onCancel: () => void;
  onClaimed: (job: TerminalStaffJob) => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>('recipient');
  const [recipient, setRecipient] = useState<TerminalStaffPersonRef | null>(null);
  const [operator, setOperator] = useState<TerminalStaffPersonRef | null>(null);
  const claim = useMutation({
    mutationKey: kioskStaffKeys.all,
    mutationFn: () => {
      if (!recipient || !operator) throw new Error('Pick the recipient and the operator.');
      return claimTerminalStaffRun(run.id, {
        recipientPersonId: recipient.personId,
        operatorPersonId: operator.personId,
      });
    },
    onSuccess: (job) => {
      queryClient.setQueryData(kioskStaffKeys.job(job.id), job);
      void queryClient.invalidateQueries({ queryKey: kioskStaffKeys.jobs() });
      onClaimed(job);
    },
  });
  const index = steps.indexOf(step);
  const ended = run.endedAt ? new Date(run.endedAt).getTime() : Date.now();
  const seconds = Math.max(0, (ended - new Date(run.startedAt).getTime()) / 1000);

  return (
    <div className="kiosk-staff-page kiosk-staff-wizard">
      <ProgressIndicator currentIndex={index} spaceEqually aria-label="Claim run progress">
        {steps.map((key) => (
          <ProgressStep key={key} label={stepLabels[key]} />
        ))}
      </ProgressIndicator>
      <h1 className="tablet-identify__title">{stepTitles[step]}</h1>

      <div className="kiosk-staff-item">
        <span className="kiosk-staff-item__text">
          <span className="kiosk-staff-item__title">{run.fileName ?? run.displayId}</span>
          <span className="kiosk-staff-item__meta">
            {run.machineName} · started {clockTime(run.startedAt)} · {runtime(seconds)}
          </span>
        </span>
        <RunStatusTag state={run.state} outcome={null} />
      </div>

      {claim.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="The run was not claimed"
          subtitle={kioskErrorText(claim.error)}
        />
      )}

      {step === 'recipient' && (
        <PersonTable
          id="kiosk-claim-recipient"
          title="Recipient"
          purpose="recipient"
          selectedId={recipient?.personId ?? null}
          onSelect={setRecipient}
        />
      )}
      {step === 'operator' && (
        <PersonTable
          id="kiosk-claim-operator"
          title="Operator"
          purpose="operator"
          selectedId={operator?.personId ?? null}
          onSelect={setOperator}
        />
      )}

      <div className="kiosk-staff-wizard__nav">
        <Button
          kind="secondary"
          size="xl"
          renderIcon={ArrowLeft}
          disabled={claim.isPending}
          onClick={() => (index === 0 ? onCancel() : setStep('recipient'))}
        >
          {index === 0 ? 'Cancel' : 'Back'}
        </Button>
        {step === 'operator' ? (
          <Button
            size="xl"
            renderIcon={Checkmark}
            disabled={operator === null || claim.isPending}
            onClick={() => claim.mutate()}
          >
            {claim.isPending ? 'Claiming…' : 'Claim run'}
          </Button>
        ) : (
          <Button size="xl" renderIcon={ArrowRight} disabled={recipient === null} onClick={() => setStep('operator')}>
            Next
          </Button>
        )}
      </div>
    </div>
  );
}
