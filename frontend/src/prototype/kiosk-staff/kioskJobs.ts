// Jobs created on the tablet, for the staff area's Jobs list (mock data).
import type { ManualRun } from './manualRun';
import { catalog, type Run } from './mockData';

export interface KioskJob {
  id: string;
  number: string;
  title: string;
  notes: string;
  recipient: { id: string; name: string };
  operator: { id: string; name: string };
  /** "Process · Machine". */
  process: string;
  runs: ManualRun[];
  /** Runs the connector recorded and that were claimed into this job. */
  recordedRuns: Run[];
  createdAt: Date;
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

function stock(id: string) {
  const item = catalog.find((entry) => entry.id === id);
  if (!item) throw new Error(`Unknown catalog item ${id}`);
  return { kind: 'stock' as const, item };
}

export function initialKioskJobs(): KioskJob[] {
  return [
    {
      id: 'kj-1',
      number: 'J-0416',
      title: 'Phone stand, 2 pieces',
      notes: '',
      recipient: { id: 'p1', name: 'Lena Gruber' },
      operator: { id: 'p4', name: 'Alex Steiner' },
      process: '3D printing · Bambu H2D',
      runs: [
        {
          id: 'm-1',
          when: 'past',
          startsAt: hoursAgo(3),
          minutes: 95,
          outcome: 'succeeded',
          material: stock('a1'),
          quantity: 64,
          spoolId: 'S-0135',
        },
      ],
      recordedRuns: [],
      createdAt: hoursAgo(1.2),
    },
    {
      id: 'kj-2',
      number: 'J-0414',
      title: 'Acrylic sign',
      notes: 'Engraving on the back',
      recipient: { id: 'p2', name: 'Jonas Mayer' },
      operator: { id: 'p5', name: 'Jana Wolf' },
      process: 'Laser cutting · Trotec Speedy 300',
      runs: [
        {
          id: 'm-2',
          when: 'past',
          startsAt: hoursAgo(5),
          minutes: 25,
          outcome: 'succeeded',
          material: stock('l2'),
          quantity: 0.12,
          spoolId: null,
        },
      ],
      recordedRuns: [],
      createdAt: hoursAgo(4.5),
    },
    {
      // Older than 12 hours: not listed on the tablet.
      id: 'kj-3',
      number: 'J-0409',
      title: 'Cable clips',
      notes: '',
      recipient: { id: 'd3', name: 'Clara Lechner' },
      operator: { id: 'd2', name: 'Benedikt Fuchs' },
      process: '3D printing · Prusa CORE One',
      runs: [],
      recordedRuns: [],
      createdAt: hoursAgo(20),
    },
  ];
}
