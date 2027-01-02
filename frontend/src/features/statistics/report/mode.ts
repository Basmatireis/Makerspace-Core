import { createContext, useContext } from 'react';
import type { Data } from '../Board';

/** Set while a picture of the tabs stands on a page of the report: it then shows no controls and speaks the report's language. */
export type Mode = {
  say: (text: string) => string;
  title?: string;
  asTable: boolean;
  limit: number;
  collect?: (title: string, data: Data) => void;
};
export const ReportMode = createContext<Mode | null>(null);
export const useMode = () => useContext(ReportMode);
const same = (text: string) => text;
export const useSay = () => useContext(ReportMode)?.say ?? same;
/** Which picture of the tabs is open, for "Add to report". */
export const Here = createContext('');
