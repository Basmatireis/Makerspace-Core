import type { ReactNode } from 'react';
import { Button } from '@carbon/react';
import { CheckmarkFilled, CircleDash } from '@carbon/icons-react';
import type { WorkingGroupProject } from '../../api/generated/models';
import { toCents } from '../orders/money';
import { FormExtras } from './FormExtras';
import { formActionLabel, nextForm } from './formModel';
import { advanceWithRequest, boardHint, checklistRows, lastReason, projectSteps, requestForm } from './projectModel';
import type { ProjectActions } from './useProjectActions';
import { Quote, Way } from './Way';

function Todo({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className={done ? 'is-done' : 'is-open'}>
      {done ? <CheckmarkFilled size={16} aria-label="Done" /> : <CircleDash size={16} aria-label="Open" />}
      <span>{children}</span>
    </li>
  );
}

/** The way of a project with what can be done now: the same beside the list and on the project's page. */
export function ProjectWay({ project, actions }: { project: WorkingGroupProject; actions: ProjectActions }) {
  const reason = lastReason(project);
  return (
    <Way steps={projectSteps(project)}>
      {reason && <Quote text={reason.reason} by={reason.by} />}
      <Now project={project} actions={actions} />
    </Way>
  );
}

function Now({ project, actions }: { project: WorkingGroupProject; actions: ProjectActions }) {
  const { run, open, busy } = actions;
  const deleteButton = project.canDelete && (
    <Button kind="danger--ghost" size="md" onClick={() => open('delete')}>
      Delete
    </Button>
  );
  switch (project.status) {
    case 'draft':
    case 'returned':
      return (
        <>
          <ul className="wg-todo-list">
            {checklistRows(project).map((row) => (
              <Todo key={row.key} done={row.done}>
                {row.label}
              </Todo>
            ))}
            {project.awarenessAdvised && (
              <Todo done={project.hasAwarenessConcept}>
                Awareness concept{project.hasAwarenessConcept ? '' : ', can follow later'}
              </Todo>
            )}
          </ul>
          {project.canSubmit && (
            <>
              {!project.checklist.complete && <p>Once this is complete you can hand it in.</p>}
              <div className="wg-panel__actions">
                {project.checklist.complete && (
                  <Button size="md" disabled={busy} onClick={() => run('submit')}>
                    Hand in
                  </Button>
                )}
                {project.advanceRequested && project.canAskAdvance && (
                  <Button size="md" onClick={() => open('advance')}>
                    Fill in the Vorschussantrag
                  </Button>
                )}
                <Button kind={project.checklist.complete ? 'ghost' : 'tertiary'} size="md" onClick={() => open('edit')}>
                  Edit
                </Button>
              </div>
            </>
          )}
        </>
      );
    case 'submitted':
      return project.canDecide ? (
        <div className="wg-panel__actions">
          <Button size="md" disabled={busy} onClick={() => run('approve')}>
            Approve
          </Button>
          <Button kind="tertiary" size="md" onClick={() => open('return')}>
            Ask for changes
          </Button>
          <Button kind="danger--ghost" size="md" onClick={() => open('decline')}>
            Decline
          </Button>
        </div>
      ) : (
        <>
          <p>Management approves it or asks for changes.</p>
          {project.canReopen && (
            <div className="wg-panel__actions">
              <Button kind="tertiary" size="md" disabled={busy} onClick={() => run('reopen')}>
                Take it back
              </Button>
            </div>
          )}
        </>
      );
    case 'wiref':
      return (
        <>
          <RequestStep project={project} actions={actions} />
          {boardHint(project) && <p className="wg-muted">{boardHint(project)}</p>}
        </>
      );
    case 'declined':
      return (
        <div className="wg-panel__actions">
          {project.canReopen && (
            <Button size="md" disabled={busy} onClick={() => run('reopen')}>
              Change and ask again
            </Button>
          )}
          {deleteButton}
        </div>
      );
    case 'running':
      return <Running project={project} actions={actions} />;
    case 'completed':
      return (
        <>
          <p>{project.completionReport || (project.settled ? 'Everything is paid.' : 'The project is closed.')}</p>
          {project.canReopen && (
            <div className="wg-panel__actions">
              <Button kind="ghost" size="md" disabled={busy} onClick={() => run('reopen')}>
                Open it again
              </Button>
            </div>
          )}
        </>
      );
    default:
      return null;
  }
}

/** The Projektantrag: its next step and what else can happen to it. */
function RequestStep({ project, actions }: { project: WorkingGroupProject; actions: ProjectActions }) {
  const form = requestForm(project);
  if (!form) return null;
  const next = nextForm(form);
  const { action } = next;
  const advance = advanceWithRequest(project);
  if (advance?.waitingFor === 'recipient') {
    // Whoever gets the money signs first; then management signs both forms at once.
    const first = nextForm(advance);
    return (
      <>
        <p>
          {first.action
            ? 'The Vorschussantrag needs your signature first.'
            : `The Vorschussantrag needs the signature of ${advance.payeeName || 'the recipient'} first.`}{' '}
          Then management signs both forms.
        </p>
        {first.action && (
          <div className="wg-panel__actions">
            <Button size="md" onClick={() => actions.forms.open([advance], 'sign')}>
              Sign the Vorschussantrag
            </Button>
          </div>
        )}
      </>
    );
  }
  const both = advance && (action === 'sign' || action === 'send');
  return (
    <>
      <p>{both && action === 'sign' ? 'The Projektantrag and the Vorschussantrag need your signature.' : next.text}</p>
      <div className="wg-panel__actions">
        {action && (
          <Button
            size="md"
            onClick={() => (both ? actions.forms.open([form, advance], 'sign') : actions.forms.run(form, action))}
          >
            {both ? (action === 'sign' ? 'Sign both' : 'Send both to HTU') : formActionLabel(form, action)}
          </Button>
        )}
        <FormExtras form={form} actions={actions.forms} />
      </div>
    </>
  );
}

function Running({ project, actions }: { project: WorkingGroupProject; actions: ProjectActions }) {
  const form = requestForm(project);
  const { advance } = project;
  const advanceDone = advance?.status === 'returned' || (advance?.status === 'received' && toCents(advance.open) === 0);
  const untouched = toCents(project.totals.inPurchases) === 0;
  return (
    <>
      {project.requestMissing && (
        <>
          <p>The costs or the budget changed: HTU has to approve this project now.</p>
          {actions.finance && (
            <div className="wg-panel__actions">
              <Button size="md" disabled={actions.busy} onClick={() => actions.run('requestForm')}>
                Fill in the Projektantrag
              </Button>
            </div>
          )}
        </>
      )}
      {form && form.status !== 'done' && <RequestStep project={project} actions={actions} />}
      <ul className="wg-todo-list">
        <Todo done={project.settled && !untouched}>
          {untouched ? 'Nothing bought yet' : project.settled ? 'Everything is paid' : 'Not everything is paid yet'}
        </Todo>
        {advance && <Todo done={advanceDone}>Advance settled</Todo>}
      </ul>
      {project.canComplete && (
        <div className="wg-panel__actions">
          <Button kind="tertiary" size="md" onClick={() => actions.open('close')}>
            Close the project
          </Button>
        </div>
      )}
    </>
  );
}
