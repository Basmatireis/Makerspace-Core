import { createContext, useContext } from 'react';
import { filamentArticles } from './mockData';
import type { DetectedTag, Machine, Person, Run, Spool, UploadedFile } from './mockData';
import type { KioskJob } from './kioskJobs';

export interface ProtoState {
  tapCheckOut: boolean;
  pinFailures: number;
  people: Person[];
  files: Record<string, UploadedFile[]>;
  machines: Machine[];
  spools: Spool[];
  tags: DetectedTag[];
  runs: Run[];
  jobCount: number;
  /** Jobs created on this tablet (the staff area lists the last 12 hours). */
  kioskJobs: KioskJob[];
  spoolCounter: number;
}

export interface ProtoApi extends ProtoState {
  setTapCheckOut: (value: boolean) => void;
  wrongPin: () => void;
  checkOut: (personId: string) => void;
  addFile: (personId: string, file: Omit<UploadedFile, 'id' | 'at'>) => void;
  removeFile: (personId: string, fileId: string) => void;
  mount: (machineId: string, slotId: string, spoolId: string | null) => void;
  /** The printer's report for a slot is wrong (or no longer matters): keep what the system has. */
  dismissReport: (tagId: string) => void;
  mountOwn: (machineId: string, slotId: string, own: { label: string; material: string }) => void;
  createSpool: (input: { articleId: string; netG: number; tagId: string | null; mountAt: string | null }) => string;
  createJob: (runIds: string[]) => void;
  addKioskJob: (job: Omit<KioskJob, 'id' | 'number' | 'createdAt' | 'recordedRuns'>) => string;
  claimRuns: (runIds: string[], recipient: KioskJob['recipient'], operator: KioskJob['operator']) => string;
  /** Prototype only: empties the Jobs list and the unassigned runs. */
  clearJobsAndRuns: () => void;
  updateKioskJob: (id: string, change: Partial<KioskJob>) => void;
}

export const ProtoStateContext = createContext<ProtoApi | null>(null);

export function useProto() {
  const value = useContext(ProtoStateContext);
  if (!value) throw new Error('ProtoProvider is missing');
  return value;
}

export function nowTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function articleOf(articleId: string) {
  return filamentArticles.find((article) => article.id === articleId);
}
