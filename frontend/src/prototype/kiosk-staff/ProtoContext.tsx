import { useState, type ReactNode } from 'react';
import { ProtoStateContext, nowTime, type ProtoApi, type ProtoState } from './protoState';
import { initialFiles, initialMachines, initialPeople, initialRuns, initialSpools, initialTags } from './mockData';

// One shared mock state, so a file uploaded on the kiosk shows up on the attendance page and a spool mounted in the
// slot dialog shows up on the machine tile.

function initialState(): ProtoState {
  return {
    tapCheckOut: true,
    tabletUpload: true,
    pinFailures: 0,
    people: initialPeople,
    files: initialFiles,
    machines: initialMachines,
    spools: initialSpools,
    tags: initialTags,
    runs: initialRuns,
    jobCount: 0,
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
    setTabletUpload: (value) => patch(() => ({ tabletUpload: value })),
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
            ? { ...machine, slots: machine.slots.map((slot) => (slot.id === slotId ? { ...slot, spoolId } : slot)) }
            : machine,
        ),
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
    createJob: (runIds) =>
      patch((s) => ({ jobCount: s.jobCount + 1, runs: s.runs.filter((run) => !runIds.includes(run.id)) })),
  };
  return <ProtoStateContext.Provider value={api}>{children}</ProtoStateContext.Provider>;
}
