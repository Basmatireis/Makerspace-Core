import { useRef, useState } from 'react';
import { Button } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import type { WorkingGroupForm, WorkingGroupProject } from '../../api/generated/models';
import {
  deleteWorkingGroupProjectAwarenessConcept,
  downloadWorkingGroupProjectAwarenessConcept,
  getDownloadWorkingGroupProjectAwarenessConceptUrl,
  uploadWorkingGroupProjectAwarenessConcept,
} from '../../api/generated/working-groups/working-groups';
import { StackCard } from '../../app/components/CardList';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { formatMoney } from '../orders/formatting';
import { toCents } from '../orders/money';
import { FilePreview } from './DialogShell';
import { fileHeaders, fileProblem } from './financeModel';
import { financeRulesOptions } from './financeQueries';
import { FormExtras, TextButton } from './FormExtras';
import { FORM_NAME, conceptDue, conceptHint, formActionLabel, formSteps, nextForm } from './formModel';
import { requestForm } from './projectModel';
import { formatDateOnly, personName } from './taskModel';
import { useDialogOpener } from './useDialogOpener';
import type { ProjectActions } from './useProjectActions';
import { saveErrorText, taskErrorText, useWgMutation } from './useWgMutation';
import { WayTrack } from './Way';

/** The awareness concept of a project where people take part: attach, look at or remove it. */
export function ConceptCard({ project }: { project: WorkingGroupProject }) {
  const rules = useQuery(financeRulesOptions);
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const shown = useDialogOpener<'file' | 'remove'>();
  const attach = useWgMutation((file: File) =>
    uploadWorkingGroupProjectAwarenessConcept(project.id, file, { headers: fileHeaders(file) }),
  );
  const remove = useWgMutation(() => deleteWorkingGroupProjectAwarenessConcept(project.id));
  if (project.people === 0 && !project.hasAwarenessConcept) return null;
  const form = requestForm(project);
  const sent = Boolean(form && form.status !== 'sign');
  const hint = conceptHint(project.people, project.alcohol);
  const address = rules.data?.request?.awarenessEmail;
  const receivers = address ? `HTU and ${address}` : 'HTU';
  const error = problem ?? saveErrorText(attach.error);
  const pick = (file: File | undefined) => {
    if (!file) return;
    const refused = file.type !== 'application/pdf' ? 'Only a PDF.' : fileProblem(file);
    setProblem(refused);
    if (!refused) attach.mutate(file);
  };
  return (
    <StackCard title="Awareness concept">
      {project.hasAwarenessConcept ? (
        <>
          <p>
            {sent
              ? `Sent to ${receivers}.`
              : project.wirefNeeded
                ? `Goes to ${receivers} together with the project request.`
                : 'Attached.'}
          </p>
          <div className="wg-panel__actions">
            <Button kind="tertiary" size="md" onClick={() => shown.open('file')}>
              Show it
            </Button>
            {project.canAttachConcept && !sent && (
              <Button kind="danger--ghost" size="md" onClick={() => shown.open('remove')}>
                Remove
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <p>{hint.text}</p>
          {hint.advised && project.startsOn && (
            <p className="wg-muted">HTU wants it by {formatDateOnly(conceptDue(project.startsOn))}.</p>
          )}
        </>
      )}
      {error && <p className="wg-buyrow__error">{error}</p>}
      {!project.hasAwarenessConcept && project.canAttachConcept && (
        <div className="wg-panel__actions">
          <input
            ref={input}
            type="file"
            className="wg-visually-hidden"
            tabIndex={-1}
            accept="application/pdf"
            aria-label="Awareness concept"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              pick(file);
            }}
          />
          <Button kind="tertiary" size="md" disabled={attach.isPending} onClick={() => input.current?.click()}>
            {attach.isPending ? 'Attaching…' : sent ? 'Attach and send' : 'Attach a PDF'}
          </Button>
        </div>
      )}
      {shown.value === 'file' && (
        <FilePreview
          title="Awareness concept"
          cacheKey={`concept-${project.id}-${project.version}`}
          load={(signal) => downloadWorkingGroupProjectAwarenessConcept(project.id, { signal })}
          downloadUrl={getDownloadWorkingGroupProjectAwarenessConceptUrl(project.id)}
          onClose={shown.close}
        />
      )}
      {shown.value === 'remove' && (
        <DestructiveActionDialog
          open
          title="Remove the awareness concept"
          fate="permanent"
          confirmLabel="Remove"
          pending={remove.isPending}
          error={remove.isError ? taskErrorText(remove.error, 'It could not be removed.') : undefined}
          onClose={shown.close}
          onConfirm={() => remove.mutate(undefined, { onSuccess: shown.close })}
        >
          <p>{project.title}</p>
        </DestructiveActionDialog>
      )}
    </StackCard>
  );
}

/** The advance: asking for it, its form, and what is left of the money. */
export function AdvanceCard({ project, actions }: { project: WorkingGroupProject; actions: ProjectActions }) {
  const { advance } = project;
  if (!advance) {
    const inPlan = project.status === 'draft' || project.status === 'returned';
    if (!project.canAskAdvance) {
      if (!inPlan || !project.advanceRequested) return null;
      return (
        <StackCard title="Advance">
          <p>HTU gives an advance only for projects it decides on. The planned costs are too low for that so far.</p>
        </StackCard>
      );
    }
    return (
      <StackCard title="Advance">
        <p>
          If nobody can pay up front, HTU transfers all of the costs or a part before.
          {project.status !== 'running' && ' It gets the Vorschussantrag together with the Projektantrag.'}
        </p>
        <div className="wg-panel__actions">
          <Button kind="tertiary" size="md" onClick={() => actions.open('advance')}>
            Ask for an advance
          </Button>
        </div>
      </StackCard>
    );
  }
  const form = project.forms.find((entry) => entry.id === advance.formId);
  if (advance.status === 'asked') {
    const planned =
      form?.withRequest && form.status === 'sign' && ['draft', 'submitted', 'returned'].includes(project.status);
    const next = form && !planned ? nextForm(form) : undefined;
    // While both forms wait for management, the way of the project signs and sends them together.
    const action = form?.withRequest && form.waitingFor === 'management' ? undefined : next?.action;
    return (
      <StackCard title="Advance">
        <p>
          <strong>{formatMoney(advance.amount)}</strong> for {personName(advance.payee)}.{' '}
          {planned ? 'It is signed after the approval and goes to HTU together with the Projektantrag.' : next?.text}
        </p>
        {form && (
          <div className="wg-panel__actions">
            {action && (
              <Button
                kind={next?.mine ? 'primary' : 'tertiary'}
                size="md"
                onClick={() => actions.forms.run(form, action)}
              >
                {formActionLabel(form, action)}
              </Button>
            )}
            <FormExtras form={form} actions={actions.forms} />
          </div>
        )}
      </StackCard>
    );
  }
  const amount = toCents(advance.amount);
  const spent = Math.min(amount, toCents(advance.spent));
  const open = toCents(advance.open);
  return (
    <StackCard title="Advance">
      <div className="wg-pbar wg-pbar--thin" aria-hidden="true">
        <span className="wg-pbar__seg is-spent" style={{ flexGrow: spent }} />
        <span className="wg-pbar__seg is-left" style={{ flexGrow: amount - spent }} />
      </div>
      <p>
        {formatMoney(advance.spent)} of {formatMoney(advance.amount)} covered by invoices.
        {advance.status === 'received' && ` ${personName(advance.payee)} has the money.`}
      </p>
      {advance.status === 'returned' ? (
        <p className="wg-muted">The rest went back to HTU.</p>
      ) : (
        open > 0 &&
        (actions.finance ? (
          <div className="wg-panel__actions">
            <Button kind="tertiary" size="md" disabled={actions.busy} onClick={() => actions.run('advanceBack')}>
              {formatMoney(advance.open)} went back to HTU
            </Button>
          </div>
        ) : (
          <p className="wg-muted">What is left goes back to HTU. Management notes it here.</p>
        ))
      )}
    </StackCard>
  );
}

/** A form of the project: how far it is, and the filled-in PDF. */
export function FormCard({ form, actions }: { form: WorkingGroupForm; actions: ProjectActions }) {
  return (
    <StackCard
      title={FORM_NAME[form.kind].en}
      action={
        form.canDownload && (
          <TextButton onClick={() => actions.forms.open([form], 'show')}>Show the {FORM_NAME[form.kind].de}</TextButton>
        )
      }
    >
      <div className="wg-formline">
        <span>{formatMoney(form.amount)}</span>
        <WayTrack steps={formSteps(form)} />
      </div>
    </StackCard>
  );
}
