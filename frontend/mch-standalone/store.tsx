/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { initialMachines, initialPlans, ME, newId, type Entry, type Machine, type Plan, type Use } from './model';

type State = { machines: Machine[]; plans: Plan[]; manager: boolean };
const Context = createContext<{ state: State; set: (change: (state: State) => Partial<State>) => void } | null>(null);

export function Store({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ machines: initialMachines, plans: initialPlans, manager: true });
  return <Context value={{ state, set: (change) => setState((now) => ({ ...now, ...change(now) })) }}>{children}</Context>;
}
const log = (kind: Entry['kind'], text: string): Entry => ({ id: newId(), at: 'just now', kind, text, by: ME });
export type Condition = { use: Use; why?: 'broken' | 'maintenance'; note?: string; until?: string };
const conditionText = ({ use, why, note }: Condition) =>
  use === 'yes' ? 'Can be used again' : `${use === 'limits' ? 'With limits' : why === 'maintenance' ? 'Maintenance' : 'Out of order'}${note ? `: ${note}` : ''}`;

export function useStore() {
  const store = useContext(Context);
  if (!store) throw new Error('No store');
  const { state, set } = store;
  const edit = (id: string, change: (machine: Machine) => Partial<Machine>) =>
    set((now) => ({ machines: now.machines.map((m) => (m.id === id ? { ...m, ...change(m) } : m)) }));
  const condition = (value: Condition): Partial<Machine> => ({ why: undefined, note: undefined, until: undefined, ...value, setBy: `${ME}, just now` });
  return {
    ...state,
    set,
    edit,
    /** The status, and the problems that are solved with it */
    setUse: (id: string, value: Condition, solved: string[] = []) =>
      edit(id, (m) => ({ ...condition(value), problems: m.problems.filter((p) => !solved.includes(p.id)), log: [log('status', conditionText(value)), ...m.log] })),
    /** One report: the problem for the group and, when it cannot be used as usual, the status */
    report: (id: string, text: string, use: Use) =>
      edit(id, (m) => ({
        problems: [{ id: newId(), text, by: ME, at: 'just now', use, owner: null, also: 0 }, ...m.problems],
        log: [...(use === 'yes' ? [] : [log('status', conditionText({ use, note: text }))]), log('problem', text), ...m.log],
        ...(use === 'yes' || m.use === 'no' ? {} : condition({ use, why: use === 'no' ? 'broken' : undefined, note: text })),
      })),
    solve: (id: string, problem: string) =>
      edit(id, (m) => ({ problems: m.problems.filter((p) => p.id !== problem), log: [log('problem', `Solved: ${m.problems.find((p) => p.id === problem)?.text}`), ...m.log] })),
    /** Who takes care of a problem; null gives it back to the group */
    take: (id: string, problem: string, owner: string | null) => edit(id, (m) => ({ problems: m.problems.map((p) => (p.id === problem ? { ...p, owner } : p)) })),
    savePlan: (plan: Plan) =>
      set((now) => ({ plans: now.plans.some((p) => p.id === plan.id) ? now.plans.map((p) => (p.id === plan.id ? plan : p)) : [...now.plans, plan] })),
    removePlan: (id: string) => set((now) => ({ plans: now.plans.filter((p) => p.id !== id) })),
    /** Somebody works on it now: the machine is in maintenance when the plan says so */
    begin: (plan: Plan) => edit(plan.machine, () => ({ working: { plan: plan.id, by: ME, blocks: plan.blocks } })),
    stop: (machine: string) => edit(machine, () => ({ working: undefined })),
    finish: (plan: Plan, note: string) =>
      set((now) => ({
        plans: now.plans.map((p) =>
          p.id === plan.id
            ? { ...p, used: {}, done: [{ at: 'Today', by: ME, hours: now.machines.find((m) => m.id === p.machine)?.hours ?? 0, note }, ...p.done] }
            : p,
        ),
        machines: now.machines.map((m) =>
          m.id === plan.machine ? { ...m, working: undefined, log: [log('maintenance', note ? `${plan.task}: ${note}` : plan.task), ...m.log] } : m,
        ),
      })),
    /** The counter of the machine is right: what the runs missed also counts for the maintenance */
    readHours: (id: string, hours: number) =>
      set((now) => {
        const missed = hours - (now.machines.find((m) => m.id === id)?.hours ?? 0);
        return {
          machines: now.machines.map((m) => (m.id === id ? { ...m, hours, read: { at: 'today', hours }, log: [log('maintenance', `Hours read off: ${hours} h`), ...m.log] } : m)),
          plans: now.plans.map((p) => (p.machine === id && p.every.hours ? { ...p, used: { ...p.used, hours: Math.max(0, (p.used.hours ?? 0) + missed) } } : p)),
        };
      }),
    /** Something done that no plan asked for */
    logWork: (machine: string, text: string) => edit(machine, (m) => ({ log: [log('maintenance', text), ...m.log] })),
  };
}
