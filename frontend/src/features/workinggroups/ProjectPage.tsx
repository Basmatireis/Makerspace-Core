import { useMemo } from 'react';
import { InlineNotification, OverflowMenu, OverflowMenuItem, Tag } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import type { WorkingGroupProject } from '../../api/generated/models';
import { StackCard } from '../../app/components/CardList';
import { formatDate } from '../../app/dateTime';
import { PageShell } from '../../app/PageShell';
import { ErrorState, InlineLoadingState } from '../../app/PageState';
import { useCurrentUser } from '../auth/auth';
import { mayChangeThings } from '../auth/permissions';
import { purchasesOptions } from './financeQueries';
import { LinkedTasks } from './LinkParts';
import { AdvanceCard, ConceptCard, FormCard } from './ProjectCards';
import { PROJECT_STATUS_LABEL } from './projectModel';
import { ProjectPlan } from './ProjectPlan';
import { projectOptions } from './projectQueries';
import { ProjectWay } from './ProjectWay';
import { canManageWorkingGroups, workingGroupsOptions } from './queries';
import { useProjectActions } from './useProjectActions';
import { usePurchaseActions } from './usePurchaseActions';
import './workinggroups.scss';

const CRUMBS = [
  { label: 'Working groups', to: '/working-groups' },
  { label: 'Projects', to: '/working-groups/projects' },
];

const HISTORY_LABEL: Record<string, string> = {
  draft: 'Started',
  submitted: 'Handed in',
  returned: 'Management asked for changes',
  wiref: 'Approved by management',
  running: 'Approved by management',
  completed: 'Closed',
  budget_changed: 'Budget changed',
  htu_request_sent: 'Project request sent to HTU',
  htu_returned: 'HTU asked for changes',
  htu_declined: 'Declined by HTU',
  htu_approved: 'HTU approved it',
  advance_asked: 'Advance asked for',
  advance_received: 'Advance arrived',
  advance_returned: 'Rest of the advance sent back',
  reopened: 'Opened again',
  paid_from: 'Budget changed',
  wiref_request_sent: 'Project request sent to HTU',
  offers_waived: 'Exception to three offers',
  offers_required: 'Three offers required again',
};

export function ProjectPage() {
  const { projectId = '' } = useParams();
  const query = useQuery(projectOptions(projectId));
  if (query.isPending) {
    return (
      <PageShell title="Project" breadcrumbs={CRUMBS}>
        <InlineLoadingState label="Loading the project" />
      </PageShell>
    );
  }
  if (query.isError) {
    return (
      <PageShell title="Project" breadcrumbs={CRUMBS}>
        <ErrorState title="Project unavailable" message="It does not exist or you may not see it." />
      </PageShell>
    );
  }
  return <ProjectView project={query.data} />;
}

function ProjectView({ project }: { project: WorkingGroupProject }) {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const groups = useQuery(workingGroupsOptions);
  const purchasesQuery = useQuery(purchasesOptions(project.groupId ? { groupId: project.groupId } : {}));
  const group = groups.data?.items.find((entry) => entry.id === project.groupId);
  const purchases = useMemo(
    () => (purchasesQuery.data?.items ?? []).filter((purchase) => purchase.projectId === project.id),
    [purchasesQuery.data, project.id],
  );
  const actions = useProjectActions(project, () => void navigate('/working-groups/projects', { replace: true }));
  const { finance } = actions;
  const viewer = useMemo(() => ({ personId: me.person.id, finance }), [me.person.id, finance]);
  const purchaseActions = usePurchaseActions({ all: purchasesQuery.data?.items ?? [], viewer });
  const canBuy =
    canManageWorkingGroups(me) ||
    (mayChangeThings(me) &&
      (project.groupId ? Boolean(group?.isMember) : project.requester?.personId === me.person.id));
  const hasMenu = project.canSubmit || finance || project.canStop || project.canDelete;

  return (
    <PageShell
      title={project.title}
      width="wide"
      breadcrumbs={CRUMBS}
      titleAdornment={
        project.wirefNumber ? (
          <Tag size="md" type="gray">
            {project.wirefNumber}
          </Tag>
        ) : undefined
      }
      actions={
        hasMenu && (
          <OverflowMenu aria-label="More actions" iconDescription="More actions" flipped size="lg">
            {project.canSubmit && <OverflowMenuItem itemText="Edit" onClick={() => actions.open('edit')} />}
            {finance && <OverflowMenuItem itemText="Change the budget" onClick={() => actions.open('budget')} />}
            {project.canStop && (
              <OverflowMenuItem itemText="Stop the project" isDelete onClick={() => actions.open('stop')} />
            )}
            {project.canDelete && (
              <OverflowMenuItem itemText="Delete" isDelete onClick={() => actions.open('delete')} />
            )}
          </OverflowMenu>
        )
      }
    >
      {actions.error && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={actions.error} />
      )}
      {purchasesQuery.isError && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="The purchases could not be loaded" />
      )}
      <div className="wg-pj-grid">
        <div className="wg-pj-side">
          <StackCard title="Where it stands">
            <ProjectWay project={project} actions={actions} />
          </StackCard>
          <ConceptCard project={project} />
          <AdvanceCard project={project} actions={actions} />
          {project.groupId && <LinkedTasks groupId={project.groupId} tasks={project.linkedTasks} />}
        </div>
        <div className="wg-pj-main">
          <ProjectPlan
            project={project}
            purchases={purchases}
            canBuy={canBuy}
            viewer={viewer}
            actions={purchaseActions}
          />
          {project.forms
            .filter((form) => form.kind !== 'incoming_invoice')
            .map((form) => (
              <FormCard key={form.id} form={form} actions={actions} />
            ))}
          <details className="wg-log">
            <summary>History</summary>
            <ol>
              {[...project.history].reverse().map((entry) => (
                <li key={`${entry.status}-${entry.at}`}>
                  <span>
                    {HISTORY_LABEL[entry.status] ??
                      PROJECT_STATUS_LABEL[entry.status as WorkingGroupProject['status']] ??
                      entry.status}
                    {entry.reason && <small>{entry.reason}</small>}
                  </span>
                  <span>
                    {entry.actor?.displayName ?? 'Former member'}, {formatDate(entry.at)}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </div>
      </div>
      {actions.dialogs}
      {purchaseActions.dialogs}
    </PageShell>
  );
}
