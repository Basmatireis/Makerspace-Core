export interface SpoolPrefill {
  tagId: string | null;
  articleId: string | null;
  /** "machineId:slotId" the spool is mounted into right away. */
  mountAt: string | null;
}

export type Screen =
  | { kind: 'home' }
  | { kind: 'staff-pin' }
  | { kind: 'staff-who' }
  | { kind: 'staff-menu' }
  | { kind: 'staff-signin' }
  | { kind: 'new-job' }
  | { kind: 'claim-run' }
  | { kind: 'machines' }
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
