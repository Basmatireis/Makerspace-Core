import { useState, type ReactNode } from 'react';
import { ProtoStateContext, nowTime, type ProtoApi, type ProtoState } from './protoState';
import { initialKioskJobs } from './kioskJobs';
import { initialFiles, initialMachines, initialPeople, initialRuns, initialSpools, initialTags } from './mockData';

// One shared mock state, so a file uploaded on the kiosk shows up on the attendance page and a spool mounted in the
// slot dialog shows up on the machine tile.

function initialState(): ProtoState {
  return {
    tapCheckOut: true,
    pinFailures: 0,
    people: initialPeople,
    files: initialFiles,
    machines: initialMachines,
    spools: initialSpools,
    tags: initialTags,
    runs: initialRuns,
    jobCount: 0,
    kioskJobs: initialKioskJobs(),
    spoolCounter: 142,
  };
}

export function ProtoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ProtoState>(() => initialState());
  const patch = (change: (current: ProtoState) => Partial<ProtoState>) =>
    setState((current) => ({ ...current, ...change(current) }));

  const api: ProtoApi = {
    ...state,
    setTapCheckOut: (value) => patch(() => ({ tapCheckOut: value })),
    wrongPin: () => patch((s) => ({ pinFailures: s.pinFailures + 1 })),
    checkOut: (personId) =>
      patch((s) => ({
        people: s.people.filter((person) => person.id !== personId),
        files: Object.fromEntries(Object.entries(s.files).filter(([id]) => id !== personId)),
      })),
    addFile: (personId, file) =>
      patch((s) => ({
        files: {
          ...s.files,
          [personId]: [...(s.files[personId] ?? []), { ...file, id: `f${Date.now()}${Math.random()}`, at: nowTime() }],
        },
      })),
    removeFile: (personId, fileId) =>
      patch((s) => ({ files: { ...s.files, [personId]: (s.files[personId] ?? []).filter((f) => f.id !== fileId) } })),
    mount: (machineId, slotId, spoolId) =>
      patch((s) => ({
        machines: s.machines.map((machine) =>
          machine.id === machineId
            ? {
                ...machine,
                slots: machine.slots.map((slot) => (slot.id === slotId ? { ...slot, spoolId, own: null } : slot)),
              }
            : machine,
        ),
        // The printer's report for that slot is dealt with once something is mounted or the slot is emptied.
        tags: s.tags.filter((tag) => !(tag.tag === null && tag.machineId === machineId && tag.slotId === slotId)),
      })),
    dismissReport: (tagId) => patch((s) => ({ tags: s.tags.filter((tag) => tag.id !== tagId) })),
    mountOwn: (machineId, slotId, own) =>
      patch((s) => ({
        machines: s.machines.map((machine) =>
          machine.id === machineId
            ? {
                ...machine,
                slots: machine.slots.map((slot) => (slot.id === slotId ? { ...slot, spoolId: null, own } : slot)),
              }
            : machine,
        ),
        tags: s.tags.filter((tag) => !(tag.machineId === machineId && tag.slotId === slotId)),
      })),
    createSpool: ({ articleId, netG, tagId, mountAt }) => {
      const id = `S-${String(state.spoolCounter).padStart(4, '0')}`;
      patch((s) => {
        const [machineId, slotId] = mountAt?.split(':') ?? [];
        return {
          spoolCounter: s.spoolCounter + 1,
          spools: [...s.spools, { id, articleId, remainingG: netG }],
          tags: s.tags.filter((tag) => tag.id !== tagId),
          machines: mountAt
            ? s.machines.map((machine) =>
                machine.id === machineId
                  ? {
                      ...machine,
                      slots: machine.slots.map((slot) => (slot.id === slotId ? { ...slot, spoolId: id } : slot)),
                    }
                  : machine,
              )
            : s.machines,
        };
      });
      return id;
    },
    addKioskJob: (job) => {
      const id = `kj-${Date.now()}`;
      patch((s) => ({
        kioskJobs: [
          {
            ...job,
            id,
            number: `J-${String(418 + s.kioskJobs.length).padStart(4, '0')}`,
            recordedRuns: [],
            createdAt: new Date(),
          },
          ...s.kioskJobs,
        ],
      }));
      return id;
    },
    claimRuns: (runIds, recipient, operator) => {
      const id = `kj-${Date.now()}`;
      patch((s) => {
        const claimed = s.runs.filter((run) => runIds.includes(run.id));
        const first = claimed[0];
        const job = {
          id,
          number: `J-${String(418 + s.kioskJobs.length).padStart(4, '0')}`,
          title: first ? first.file.replace(/\.[^.]+$/, '') : 'Claimed runs',
          notes: '',
          recipient,
          operator,
          process: `3D printing · ${first?.machine ?? ''}`,
          runs: [],
          recordedRuns: claimed,
          createdAt: new Date(),
        };
        return { kioskJobs: [job, ...s.kioskJobs], runs: s.runs.filter((run) => !runIds.includes(run.id)) };
      });
      return id;
    },
    clearJobsAndRuns: () => patch(() => ({ kioskJobs: [], runs: [] })),
    updateKioskJob: (id, change) =>
      patch((s) => ({ kioskJobs: s.kioskJobs.map((job) => (job.id === id ? { ...job, ...change } : job)) })),
    createJob: (runIds) =>
      patch((s) => ({ jobCount: s.jobCount + 1, runs: s.runs.filter((run) => !runIds.includes(run.id)) })),
  };
  return <ProtoStateContext.Provider value={api}>{children}</ProtoStateContext.Provider>;
}
