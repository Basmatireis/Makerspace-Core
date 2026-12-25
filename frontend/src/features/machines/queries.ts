import { useRef } from 'react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MaintenancePlan, WorkingGroupTicket } from '../../api/generated/models';
import { getMachineHistory, getMachineHours, listMaintenancePlans } from '../../api/generated/machines/machines';
import {
  machineActivityQuery,
  machineLogbookKeys,
  machineQuery,
  machinesQuery,
  printerQuery,
  workItemsQuery,
} from '../machinelogbook/queries';
import { useCan } from '../machinelogbook/shared/useCan';
import { useNow } from '../machinelogbook/shared/useNow';
import {
  workingGroupKeys,
  workingGroupOptions,
  workingGroupStatusOptions,
  workingGroupTicketsOptions,
} from '../workinggroups/queries';
import { machineItem, placeItem, type MachineItem } from './machineModel';

// What a machine does changes without anybody touching the page.
const ACTIVITY_REFRESH_MS = 10_000;
const SLOTS_REFRESH_MS = 5000;

const machineKeys = {
  // Under the Workshop's key, so that everything that changes a machine or a run also reads these again.
  plans: (machineId?: string) => [...machineLogbookKeys.all, 'maintenance-plans', machineId ?? 'all'] as const,
  hours: (machineId: string) => [...machineLogbookKeys.all, 'machine-hours', machineId] as const,
  history: (machineId: string) => [...machineLogbookKeys.all, 'machine-history', machineId] as const,
};

export const maintenancePlansOptions = (machineId?: string) =>
  queryOptions({
    queryKey: machineKeys.plans(machineId),
    queryFn: ({ signal }) => listMaintenancePlans(machineId ? { machineId } : undefined, { signal }),
  });

/** The slots of a printer; read again now and then, because the connector mounts known spools by itself. */
export const slotsOptions = (machineId: string) =>
  queryOptions({
    ...printerQuery(machineId),
    retry: false,
    refetchInterval: (query) => (query.state.data ? SLOTS_REFRESH_MS : false),
  });

export const machineHoursOptions = (machineId: string) =>
  queryOptions({
    queryKey: machineKeys.hours(machineId),
    queryFn: ({ signal }) => getMachineHours(machineId, { signal }),
  });

export const machineHistoryOptions = (machineId: string) =>
  queryOptions({
    queryKey: machineKeys.history(machineId),
    queryFn: ({ signal }) => getMachineHistory(machineId, { signal }),
  });

/**
 * A change to a machine, its maintenance or its tickets. Workshop, the working groups and the dashboard show the same
 * facts, so all of them are read again, also after a failure (somebody else may have been faster).
 */
export function useMachineMutation<Variables = void, Result = unknown>(run: (variables: Variables) => Promise<Result>) {
  const client = useQueryClient();
  // A form validates before it sends, so a double click gets here twice before `isPending` disables the button.
  const running = useRef(false);
  const mutation = useMutation({
    mutationFn: run,
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: machineLogbookKeys.all }),
        client.invalidateQueries({ queryKey: workingGroupKeys.all }),
      ]);
      running.current = false;
    },
  });
  const mutate: typeof mutation.mutate = (...args) => {
    if (running.current) return;
    running.current = true;
    mutation.mutate(...args);
  };
  return { ...mutation, mutate };
}

/** What the caller may do with machines as a whole; for one machine its `canChange` decides. */
export function useMachineRights() {
  const can = useCan();
  return {
    /** Add, set up and retire machines. */
    manageMachines: can('machines.manage'),
    /** Add and remove places, and choose the group of a machine. */
    manageGroups: can('working_groups.manage'),
    /** See tickets and who did what, and write tickets. */
    readGroups: can('working_groups.read'),
  };
}

/** What is known beside the machine records: activity, who may change what, and how far the running jobs are. */
function useAround(now: number) {
  const can = useCan();
  const { manageMachines, manageGroups, readGroups } = useMachineRights();
  const activity = useQuery({
    ...machineActivityQuery(),
    enabled: can('machines.read'),
    refetchInterval: ACTIVITY_REFRESH_MS,
  });
  const status = useQuery({ ...workingGroupStatusOptions, enabled: readGroups });
  const work = useQuery({
    ...workItemsQuery({ status: ['running', 'running_unassigned'], pageSize: 100 }),
    enabled: can('machine_jobs.read') && Boolean(activity.data?.items.some((item) => item.current)),
    refetchInterval: ACTIVITY_REFRESH_MS,
  });
  const about = (machineId: string) => {
    const active = activity.data?.items.find((item) => item.machineId === machineId);
    return {
      activity: active,
      status: status.data?.items.find((item) => item.id === machineId),
      work: active?.current ? work.data?.items.find((item) => item.id === active.current?.id) : undefined,
      manages: manageMachines || manageGroups,
      now,
    };
  };
  return { activity, status, about, readGroups };
}

/** Every machine and place; without `machines.read` a machine is known by its status alone, like a place. */
export function useMachineItems() {
  const now = useNow();
  const seesMachines = useCan()('machines.read');
  const machines = useQuery({ ...machinesQuery({ pageSize: 100 }), enabled: seesMachines });
  const { activity, status, about, readGroups } = useAround(now);
  const items: MachineItem[] = [
    ...(machines.data?.items ?? []).map((machine) => machineItem(machine, about(machine.id))),
    ...(status.data?.items ?? []).filter((item) => !seesMachines || item.kind === 'place').map(placeItem),
  ].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const failed = machines.isError || activity.isError || status.isError;
  const pending = (seesMachines && (machines.isPending || activity.isPending)) || (readGroups && status.isPending);
  return {
    now,
    items,
    status: failed ? ('error' as const) : pending ? ('pending' as const) : ('success' as const),
    refetch: () => Promise.all([machines.refetch(), activity.refetch(), ...(readGroups ? [status.refetch()] : [])]),
  };
}

export function useMachineItem(machineId: string) {
  const now = useNow();
  const machine = useQuery(machineQuery(machineId));
  const { activity, about } = useAround(now);
  return {
    now,
    machine,
    item: machine.data && activity.isFetched ? machineItem(machine.data, about(machineId)) : undefined,
  };
}

/** The open tickets the caller may see; none without `working_groups.read`. */
export function useTickets(): WorkingGroupTicket[] {
  const { readGroups } = useMachineRights();
  const tickets = useQuery({ ...workingGroupTicketsOptions, enabled: readGroups });
  return tickets.data?.items ?? [];
}

const NO_PLANS: MaintenancePlan[] = [];
export function usePlans(): MaintenancePlan[] {
  return useQuery(maintenancePlansOptions()).data?.items ?? NO_PLANS;
}

/** The members of the group that looks after a machine: the people a maintenance can be given to. */
export function useGroupMembers(groupId: string | undefined) {
  const { readGroups } = useMachineRights();
  const group = useQuery({ ...workingGroupOptions(groupId ?? ''), enabled: readGroups && Boolean(groupId) });
  return group.data?.members ?? [];
}
