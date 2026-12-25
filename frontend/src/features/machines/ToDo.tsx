import { useState } from 'react';
import { Button, Link as CarbonLink } from '@carbon/react';
import { ConnectionSignalOff, Tools, WarningAltFilled } from '@carbon/icons-react';
import { Link } from 'react-router-dom';
import type { MaintenancePlan, WorkingGroupTicket } from '../../api/generated/models';
import {
  closeWorkingGroupTicket,
  planWorkingGroupTicket,
  updateWorkingGroupTicket,
} from '../../api/generated/working-groups/working-groups';
import { formatDate } from '../../app/dateTime';
import { useNotify } from '../../app/toasts';
import { useCurrentUser } from '../auth/auth';
import { machineLogbookPaths } from '../machinelogbook/shared/paths';
import { personName, TICKET_KIND_LABEL } from '../workinggroups/taskModel';
import { MachineStatusDialog, machineErrorText } from './MachineDialogs';
import { byDue, dueText, isDue, openTicketsOf, printerNotices, type MachineItem } from './machineModel';
import { DueStatus, TwoLines } from './MachineParts';
import { DoMaintenanceDialog } from './MaintenanceDialogs';
import { useMachineMutation, useMachineRights, usePlans, useTickets } from './queries';

/** Takes a ticket (planning it when it is still new) or gives it back. */
function useTakeTicket(ticket: WorkingGroupTicket) {
  const me = useCurrentUser().person.id;
  const notify = useNotify();
  const change = useMachineMutation((mine: boolean) =>
    ticket.status === 'new'
      ? planWorkingGroupTicket(ticket.id, { assigneePersonId: me })
      : updateWorkingGroupTicket(ticket.id, {
          expectedVersion: ticket.version,
          assigneePersonId: mine ? me : null,
        }),
  );
  return {
    pending: change.isPending,
    set: (mine: boolean) =>
      change.mutate(mine, {
        onError: (error) => notify({ kind: 'error', title: 'Not changed', subtitle: machineErrorText(error) }),
      }),
  };
}

/** Who reported a ticket or is on it, and for people inside the group the way to give it back or take it over. */
function TicketOwner({ ticket }: { ticket: WorkingGroupTicket }) {
  const take = useTakeTicket(ticket);
  if (!ticket.assignee) {
    return (
      <>
        reported by {personName(ticket.author)}, {formatDate(ticket.createdAt)}
      </>
    );
  }
  return (
    <>
      {ticket.isMine ? 'you are on it' : `${ticket.assignee.displayName} is on it`}
      {ticket.inside && (
        <button
          type="button"
          className="mc-textlink"
          disabled={take.pending}
          aria-label={`${ticket.isMine ? 'Give back' : 'Take over'}: ${ticket.subject}`}
          onClick={() => take.set(!ticket.isMine)}
        >
          {ticket.isMine ? 'Give back' : 'Take over'}
        </button>
      )}
    </>
  );
}

function TicketAction({ item, ticket }: { item: MachineItem; ticket: WorkingGroupTicket }) {
  const notify = useNotify();
  const take = useTakeTicket(ticket);
  const [freeing, setFreeing] = useState(false);
  const solve = useMachineMutation(() => closeWorkingGroupTicket(ticket.id, { outcome: 'done' }));
  if (!ticket.inside) return null;
  if (!ticket.assignee) {
    return (
      <Button
        kind="ghost"
        size="sm"
        aria-label={`I'll do it: ${ticket.subject}`}
        disabled={take.pending}
        onClick={() => take.set(true)}
      >
        I&apos;ll do it
      </Button>
    );
  }
  // A problem that keeps the machine from being used is solved together with its status.
  const asksForStatus = Boolean(ticket.useStatus) && item.condition.status !== 'ok' && item.canChange;
  return (
    <>
      <Button
        kind="ghost"
        size="sm"
        aria-label={`Solved: ${ticket.subject}`}
        disabled={solve.isPending}
        onClick={() => {
          if (asksForStatus) setFreeing(true);
          else
            solve.mutate(undefined, {
              onSuccess: () => notify({ kind: 'success', title: 'Solved', subtitle: ticket.subject }),
              onError: (error) => notify({ kind: 'error', title: 'Not changed', subtitle: machineErrorText(error) }),
            });
        }}
      >
        Solved
      </Button>
      {freeing && <MachineStatusDialog item={item} initial="ok" onClose={() => setFreeing(false)} />}
    </>
  );
}

/** What has to be done on this machine: open tickets, what the printer needs, maintenance that is due. */
export function MachineToDo({ item }: { item: MachineItem }) {
  const { readGroups } = useMachineRights();
  const tickets = openTicketsOf(useTickets(), item.id);
  const plans = usePlans()
    .filter((plan) => plan.machineId === item.id)
    .sort(byDue);
  const [doing, setDoing] = useState<MaintenancePlan | null>(null);
  const due = plans.filter((plan) => isDue(plan) || plan.working);
  const next = plans.find((plan) => !isDue(plan) && !plan.working);
  const notices = printerNotices(item);
  if (tickets.length + notices.length + due.length === 0) {
    return (
      <p className="mc-quiet">
        Nothing to do.
        {next &&
          ` Next maintenance: ${next.task}, ${dueText(next)
            .replace(/^In/, 'in')
            .replace(/^Later/, 'later')}.`}
      </p>
    );
  }
  return (
    <>
      <ul className="mc-todo">
        {tickets.map((ticket) => (
          <li key={ticket.id}>
            <WarningAltFilled className={`mc-mark mc-mark--${ticket.useStatus ?? 'ok'}`} aria-hidden="true" />
            <TwoLines
              sub={
                <>
                  {TICKET_KIND_LABEL[ticket.kind]},{' '}
                  {ticket.followerCount > 0 && `noticed by ${ticket.followerCount + 1}, `}
                  <TicketOwner ticket={ticket} />
                </>
              }
            >
              {readGroups && ticket.groupId ? (
                <CarbonLink
                  as={Link}
                  to={`/working-groups/tasks?group=${ticket.groupId}&item=${encodeURIComponent(`ticket:${ticket.id}`)}`}
                >
                  {ticket.subject}
                </CarbonLink>
              ) : (
                ticket.subject
              )}
            </TwoLines>
            <TicketAction item={item} ticket={ticket} />
          </li>
        ))}
        {notices.map((notice) => (
          <li key={notice.code}>
            <ConnectionSignalOff className="mc-mark" aria-hidden="true" />
            {notice.code === 'runs_unassigned' ? (
              <CarbonLink as={Link} to={`${machineLogbookPaths.machine(item.id)}?tab=runs&runs.job=no`}>
                {notice.message}
              </CarbonLink>
            ) : (
              <span>{notice.message}</span>
            )}
          </li>
        ))}
        {due.map((plan) => (
          <li key={plan.id}>
            <Tools className="mc-mark" aria-hidden="true" />
            <TwoLines
              sub={plan.working?.person ? `${plan.working.person.displayName} is on it` : <DueStatus plan={plan} />}
            >
              {plan.task}
            </TwoLines>
            {plan.canChange && (
              <Button
                kind="ghost"
                size="sm"
                aria-label={`${plan.working ? 'Continue' : 'Start'}: ${plan.task}`}
                onClick={() => setDoing(plan)}
              >
                {plan.working ? 'Continue' : 'Start'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {doing && <DoMaintenanceDialog plan={doing} onClose={() => setDoing(null)} />}
    </>
  );
}
