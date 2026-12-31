import { useState } from 'react';
import { Button, InlineNotification, Select, SelectItem } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Event, EventMoney, SetEventMoneyRequest, WorkingGroupProject } from '../../../api/generated/models';
import {
  getEventMoney,
  setEventMoney,
  setWorkingGroupProjectEvent,
} from '../../../api/generated/working-groups/working-groups';
import { LoadingSkeleton } from '../../../app/LoadingSkeleton';
import { StackCard } from '../../../app/components/CardList';
import { dateInAppTimeZone } from '../../../app/dateTime';
import { ErrorState } from '../../../app/PageState';
import { useCurrentUser } from '../../auth/auth';
import { hasPermission, PermissionId } from '../../auth/permissions';
import { formatMoney } from '../../orders/formatting';
import { budgetChoice, budgetValue } from '../../workinggroups/budgetModel';
import { BudgetSelect } from '../../workinggroups/BudgetSelect';
import { financeRulesOptions, purchasesOptions } from '../../workinggroups/financeQueries';
import { ProjectDialog } from '../../workinggroups/ProjectDialogs';
import { budgetLabel, projectSteps } from '../../workinggroups/projectModel';
import { projectsOptions } from '../../workinggroups/projectQueries';
import { PurchaseSubRow } from '../../workinggroups/PurchaseList';
import {
  canManageWorkingGroups,
  orderGroups,
  workingGroupKeys,
  workingGroupsOptions,
} from '../../workinggroups/queries';
import { usePurchaseActions } from '../../workinggroups/usePurchaseActions';
import { saveErrorText, useWgMutation } from '../../workinggroups/useWgMutation';
import { WayTrack } from '../../workinggroups/Way';
import '../../workinggroups/workinggroups.scss';

/** What an event costs: its group and budget, the project request for HTU and what was bought. */
export function MoneyTab({ event }: { event: Event }) {
  const query = useQuery({
    queryKey: [...workingGroupKeys.all, 'event-money', event.id],
    queryFn: ({ signal }) => getEventMoney(event.id, { signal }),
  });
  if (query.isPending) return <LoadingSkeleton label="Loading" />;
  if (query.isError) {
    return (
      <ErrorState
        title="Unable to load the money of this event"
        message="Check your connection and try again."
        onRetry={() => void query.refetch()}
      />
    );
  }
  const { project } = query.data;
  return (
    <div className="wg-pj-grid">
      <div className="wg-pj-side">
        <GroupAndBudget eventId={event.id} money={query.data} />
      </div>
      <div className="wg-pj-main">
        <ProjectRequest event={event} money={query.data} />
        {project && <Purchases project={project} />}
      </div>
    </div>
  );
}

const useSetMoney = (eventId: string, money: EventMoney) =>
  useWgMutation((change: Partial<SetEventMoneyRequest>) =>
    setEventMoney(eventId, {
      workingGroupId: money.workingGroupId ?? null,
      budget: budgetChoice(budgetValue(money.budgetSource, money.budgetGroupId)),
      projectRequestNeeded: money.projectRequestNeeded,
      ...change,
    }),
  );

function GroupAndBudget({ eventId, money }: { eventId: string; money: EventMoney }) {
  const groups = useQuery(workingGroupsOptions);
  const save = useSetMoney(eventId, money);
  const list = orderGroups(groups.data?.items ?? []);
  const error = saveErrorText(save.error);
  const readOnly = !money.canManage;
  return (
    <StackCard title="Group and budget">
      <div className="wg-formstack">
        <Select
          id="ev-money-group"
          labelText="Working group"
          disabled={readOnly || save.isPending}
          value={money.workingGroupId ?? ''}
          onChange={(change) => save.mutate({ workingGroupId: change.target.value || null })}
        >
          <SelectItem value="" text="No working group" />
          {list.map((group) => (
            <SelectItem key={group.id} value={group.id} text={group.name} />
          ))}
        </Select>
        {money.hasProject ? (
          <dl className="wg-facts">
            <div>
              <dt>Budget</dt>
              <dd>
                {budgetLabel(money)}
                <p className="wg-helper">Comes from the project request.</p>
              </dd>
            </div>
          </dl>
        ) : (
          <BudgetSelect
            id="ev-money-budget"
            helperText="Does not have to be the budget of the group."
            groups={list}
            disabled={readOnly || save.isPending}
            value={budgetValue(money.budgetSource, money.budgetGroupId)}
            onChange={(value) => save.mutate({ budget: budgetChoice(value) })}
          />
        )}
        {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
      </div>
    </StackCard>
  );
}

function ProjectRequest({ event, money }: { event: Event; money: EventMoney }) {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const groups = useQuery(workingGroupsOptions);
  const rules = useQuery(financeRulesOptions);
  const save = useSetMoney(event.id, money);
  const [linking, setLinking] = useState(false);
  const link = useWgMutation(({ project, eventId }: { project: WorkingGroupProject; eventId: string | null }) =>
    setWorkingGroupProjectEvent(project.id, { expectedVersion: project.version, eventId }),
  );
  const { project } = money;
  const undecided = !money.hasProject && money.projectRequestNeeded;
  const projects = useQuery({ ...projectsOptions({}), enabled: undecided && money.canManage });
  const free = (projects.data?.items ?? []).filter(
    (entry) => !entry.eventId && !['completed', 'stopped', 'declined'].includes(entry.status),
  );
  const error = saveErrorText(save.error ?? link.error);

  // "Start a project request" when the event was created leads here with the dialog open.
  const starting = params.get('request') === 'new' && !money.hasProject;
  const setStarting = (open: boolean) =>
    setParams(
      (previous) => {
        const updated = new URLSearchParams(previous);
        if (open) updated.set('request', 'new');
        else updated.delete('request');
        return updated;
      },
      { replace: true },
    );
  const manage = canManageWorkingGroups(me);
  const startGroups = orderGroups(groups.data?.items ?? []).filter((group) => manage || group.isMember || group.isLead);
  const groupId = startGroups.some((group) => group.id === money.workingGroupId) ? money.workingGroupId : null;
  const today = dateInAppTimeZone(new Date());
  const startsOn = event.rangeStartsAt ? dateInAppTimeZone(event.rangeStartsAt) : today;

  return (
    <StackCard title="Project request">
      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
      {project ? (
        <>
          <ul className="wg-llist">
            <li>
              <button
                type="button"
                className="wg-lrow wg-prow"
                onClick={() => void navigate(`/working-groups/projects/${project.id}`)}
              >
                <span className="wg-pamount">
                  <strong>{formatMoney(project.totals.planned)}</strong>
                  <small>planned</small>
                </span>
                <span className="wg-lwhat">
                  <span className="wg-lwhat__title">{project.title}</span>
                  <small>{project.wirefNumber || 'No project number yet'}</small>
                </span>
                <WayTrack steps={projectSteps(project)} />
              </button>
            </li>
          </ul>
          {money.canManage && (
            <div className="wg-panel__actions">
              <Button
                kind="ghost"
                size="md"
                disabled={link.isPending}
                onClick={() => link.mutate({ project, eventId: null })}
              >
                Unlink
              </Button>
            </div>
          )}
        </>
      ) : money.hasProject ? (
        <p>There is one, but only its working group and management can open it.</p>
      ) : !money.projectRequestNeeded ? (
        <>
          <p>This event needs no project request.</p>
          <p className="wg-muted">
            Fine as long as you spend less than {rules.data ? formatMoney(rules.data.projectThreshold) : '€100'} in
            total.
          </p>
          {money.canManage && (
            <div className="wg-panel__actions">
              <Button
                kind="tertiary"
                size="md"
                disabled={save.isPending}
                onClick={() => save.mutate({ projectRequestNeeded: true })}
              >
                It needs one after all
              </Button>
            </div>
          )}
        </>
      ) : linking ? (
        <div className="wg-formstack">
          <Select
            id="ev-money-link"
            labelText="Project"
            value=""
            disabled={link.isPending}
            onChange={(change) => {
              const chosen = free.find((entry) => entry.id === change.target.value);
              if (chosen) link.mutate({ project: chosen, eventId: event.id }, { onSuccess: () => setLinking(false) });
            }}
          >
            <SelectItem value="" text="Choose a project" />
            {free.map((entry) => (
              <SelectItem
                key={entry.id}
                value={entry.id}
                text={`${entry.title}, ${formatMoney(entry.totals.planned)}`}
              />
            ))}
          </Select>
          <div>
            <Button kind="ghost" size="md" onClick={() => setLinking(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p>
            Most events need one, as soon as they cost {rules.data ? formatMoney(rules.data.projectThreshold) : '€100'}{' '}
            or more.
          </p>
          {money.canManage && (
            <div className="wg-panel__actions">
              <Button size="md" onClick={() => setStarting(true)}>
                Start a project request
              </Button>
              {free.length > 0 && (
                <Button kind="tertiary" size="md" onClick={() => setLinking(true)}>
                  Link an existing one
                </Button>
              )}
              <Button
                kind="ghost"
                size="md"
                disabled={save.isPending}
                onClick={() => save.mutate({ projectRequestNeeded: false })}
              >
                Not needed
              </Button>
            </div>
          )}
        </>
      )}
      {starting && groups.isSuccess && (
        <ProjectDialog
          groups={startGroups}
          initialGroupId={groupId ?? ''}
          event={{
            id: event.id,
            name: event.name,
            startsOn,
            endsOn: event.rangeEndsAt ? dateInAppTimeZone(event.rangeEndsAt) : startsOn,
            groupId,
            budget: { source: money.budgetSource, groupId: money.budgetGroupId },
          }}
          onClose={() => setStarting(false)}
          onSaved={(created) => void navigate(`/working-groups/projects/${created.id}`)}
        />
      )}
    </StackCard>
  );
}

function Purchases({ project }: { project: WorkingGroupProject }) {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const query = useQuery(purchasesOptions(project.groupId ? { groupId: project.groupId } : {}));
  const all = query.data?.items ?? [];
  const list = all.filter((purchase) => purchase.projectId === project.id);
  const viewer = {
    personId: me.person.id,
    finance: hasPermission(me, PermissionId.working_group_financesmanage),
  };
  const actions = usePurchaseActions({ all, viewer });
  if (list.length === 0) return null;
  return (
    <StackCard title="Purchases" count={list.length}>
      {actions.error && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={actions.error} />
      )}
      <ul className="wg-llist">
        {list.map((purchase) => (
          <PurchaseSubRow
            key={purchase.id}
            purchase={purchase}
            viewer={viewer}
            actions={actions}
            selected={false}
            onSelect={() => void navigate(`/working-groups/projects/${project.id}`)}
          />
        ))}
      </ul>
      {actions.dialogs}
    </StackCard>
  );
}
