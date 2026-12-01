import { queryOptions } from '@tanstack/react-query';
import {
  getTerminalStaffJob,
  listTerminalStaffJobs,
  listTerminalStaffMachines,
  listTerminalStaffMaterials,
  listTerminalStaffFilamentArticles,
  listTerminalStaffPeople,
  listTerminalStaffPrinters,
  listTerminalStaffSlotSpools,
} from '../../../api/generated/kiosk-staff/kiosk-staff';
import type { TerminalStaffPersonPurpose } from '../../../api/generated/models';

// Everything the staff area reads is private and short-lived: it is dropped as soon as no screen shows it.
const gcTime = 0;

export const kioskStaffKeys = {
  all: ['kiosk', 'staff-jobs'] as const,
  jobs: () => [...kioskStaffKeys.all, 'jobs'] as const,
  job: (jobId: string) => [...kioskStaffKeys.all, 'job', jobId] as const,
  people: (purpose: TerminalStaffPersonPurpose, search: string) =>
    [...kioskStaffKeys.all, 'people', purpose, search] as const,
  machines: () => [...kioskStaffKeys.all, 'machines'] as const,
  materials: (machineId: string) => [...kioskStaffKeys.all, 'materials', machineId] as const,
  printers: () => [...kioskStaffKeys.all, 'printers'] as const,
  slotSpools: (slotId: string) => [...kioskStaffKeys.all, 'slot-spools', slotId] as const,
  filamentArticles: () => [...kioskStaffKeys.all, 'filament-articles'] as const,
};

export const kioskJobsQuery = () =>
  queryOptions({ queryKey: kioskStaffKeys.jobs(), queryFn: ({ signal }) => listTerminalStaffJobs({ signal }), gcTime });

export const kioskJobQuery = (jobId: string) =>
  queryOptions({
    queryKey: kioskStaffKeys.job(jobId),
    queryFn: ({ signal }) => getTerminalStaffJob(jobId, { signal }),
    gcTime,
  });

/** Without a search of three letters the server lists only the people checked in. */
export const kioskPeopleQuery = (purpose: TerminalStaffPersonPurpose, search: string) =>
  queryOptions({
    queryKey: kioskStaffKeys.people(purpose, search),
    queryFn: ({ signal }) => listTerminalStaffPeople({ purpose, ...(search ? { search } : {}) }, { signal }),
    gcTime,
  });

export const kioskMachinesQuery = () =>
  queryOptions({
    queryKey: kioskStaffKeys.machines(),
    queryFn: ({ signal }) => listTerminalStaffMachines({ signal }),
    gcTime,
  });

export const kioskMaterialsQuery = (machineId: string) =>
  queryOptions({
    queryKey: kioskStaffKeys.materials(machineId),
    queryFn: ({ signal }) => listTerminalStaffMaterials(machineId, { signal }),
    gcTime,
  });

// What the printers report changes while staff stand at the tablet; the list follows it.
const printersRefetchMs = 15_000;

export const kioskPrintersQuery = () =>
  queryOptions({
    queryKey: kioskStaffKeys.printers(),
    queryFn: ({ signal }) => listTerminalStaffPrinters({ signal }),
    refetchInterval: printersRefetchMs,
    gcTime,
  });

export const kioskSlotSpoolsQuery = (slotId: string) =>
  queryOptions({
    queryKey: kioskStaffKeys.slotSpools(slotId),
    queryFn: ({ signal }) => listTerminalStaffSlotSpools(slotId, { signal }),
    gcTime,
  });

export const kioskFilamentArticlesQuery = () =>
  queryOptions({
    queryKey: kioskStaffKeys.filamentArticles(),
    queryFn: ({ signal }) => listTerminalStaffFilamentArticles({ signal }),
    gcTime,
  });
