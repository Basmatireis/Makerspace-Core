/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { initialAreas, initialColorNames, initialDevices, initialNews, initialSections, initialTypes, COMPETENCIES, type Area, type Device, type MaterialType, type News, type Section } from './model';

type State = {
  devices: Device[];
  areas: Area[];
  types: MaterialType[];
  sections: Section[];
  colorNames: Record<string, string>;
  hidden: string[];
  news: News[];
  competencies: string[];
};
const initial = (): State => ({
  devices: initialDevices, areas: initialAreas, types: initialTypes, sections: initialSections,
  colorNames: initialColorNames, hidden: [], news: initialNews, competencies: COMPETENCIES,
});
const Context = createContext<{ state: State; set: (change: (state: State) => Partial<State>) => void } | null>(null);

export function Store({ children }: { children: ReactNode }) {
  const [state, setState] = useState(initial);
  return <Context value={{ state, set: (change) => setState((now) => ({ ...now, ...change(now) })) }}>{children}</Context>;
}
export function useStore() {
  const store = useContext(Context);
  if (!store) throw new Error('No store');
  const { state, set } = store;
  return {
    ...state,
    set,
    saveDevice: (device: Device) =>
      set((now) => ({
        // Shared steps change for every device of the process.
        devices: (now.devices.some((item) => item.id === device.id) ? now.devices : [...now.devices, device]).map((item) =>
          item.id === device.id ? device : !device.ownSteps && !item.ownSteps && item.process === device.process ? { ...item, steps: device.steps } : item,
        ),
      })),
    patchDevice: (id: string, patch: Partial<Device>) =>
      set((now) => ({ devices: now.devices.map((item) => (item.id === id ? { ...item, ...patch } : item)) })),
    saveNews: (entry: News) =>
      set((now) => ({ news: now.news.some((item) => item.id === entry.id) ? now.news.map((item) => (item.id === entry.id ? entry : item)) : [entry, ...now.news] })),
  };
}
