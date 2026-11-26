export interface SpoolPrefill {
  tagId: string | null;
  articleId: string | null;
  /** "machineId:slotId" the spool is mounted into right away. */
  mountAt: string | null;
  /** Material the printer reports for untagged filament, to open the article list on that category. */
  material?: string;
}

export type Screen =
  | { kind: 'home' }
  | { kind: 'staff-pin' }
  | { kind: 'staff-menu' }
  | { kind: 'new-job' }
  | { kind: 'claim-run'; runId: string }
  | { kind: 'machines' }
  | { kind: 'jobs' }
  | { kind: 'job'; jobId: string }
  | { kind: 'new-spool'; prefill?: SpoolPrefill }
  | { kind: 'price' }
  | { kind: 'person'; personId: string }
  | { kind: 'upload'; personId: string }
  | { kind: 'done'; title: string; text: string; primary: DoneAction; secondary?: DoneAction };

export interface DoneAction {
  label: string;
  screen: Screen;
}

export interface Nav {
  go: (screen: Screen) => void;
  home: () => void;
}
