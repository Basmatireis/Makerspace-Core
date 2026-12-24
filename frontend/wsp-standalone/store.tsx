/* eslint-disable react-refresh/only-export-components -- PROTOTYPE */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { initialColorNames, initialMachines, initialNews, initialTypes, type Machine, type MaterialType, type News } from './model';

type State = {
  machines: Machine[];
  types: MaterialType[];
  colorNames: Record<string, string>;
  news: News[];
  /** Whether breaks and events become banners by themselves */
  banners: { breaks: boolean; events: boolean };
};
const initial = (): State => ({
  machines: initialMachines, types: initialTypes,
  colorNames: initialColorNames, news: initialNews, banners: { breaks: true, events: true },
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
    saveNews: (entry: News) =>
      set((now) => ({ news: now.news.some((item) => item.id === entry.id) ? now.news.map((item) => (item.id === entry.id ? entry : item)) : [entry, ...now.news] })),
  };
}
