import type { StatisticsActivity } from '../api/generated/models';

const id = (number: number) => `0192f6f8-743e-7c77-a349-cd07c3e8d${String(number).padStart(3, '0')}`;
export const statisticsIds = {
  printing: id(1),
  cutting: id(2),
  printer: id(11),
  laser: id(12),
  pla: id(21),
  acrylic: id(22),
  black: id(31),
  clear: id(32),
};
const ids = statisticsIds;

/** A few weeks of a small makerspace: an open day a week, a 3D printer and a laser cutter, one failed print. */
export function statisticsActivity(): StatisticsActivity {
  const job = (
    number: number,
    day: string,
    over: Partial<StatisticsActivity['jobs'][number]> = {},
  ): StatisticsActivity['jobs'][number] => ({
    reference: `JOB-2026-${String(number).padStart(6, '0')}`,
    day,
    start: 15,
    hours: 2,
    machineId: ids.printer,
    outcome: 'successful',
    pricingGroup: 'Members',
    customer: 1,
    listPrice: 4,
    charged: 4,
    billing: 'settled',
    materials: [{ articleId: ids.black, quantity: 100, cost: 2, lost: 0, lostCost: 0, charge: 3 }],
    ...over,
  });
  const jobs = [
    job(1, '2026-10-07'),
    job(2, '2026-10-14', { charged: 2 }),
    job(3, '2026-10-21', {
      outcome: 'failed',
      listPrice: 0,
      charged: 0,
      billing: 'nothing_due',
      materials: [{ articleId: ids.black, quantity: 50, cost: 1, lost: 50, lostCost: 1, charge: 0 }],
    }),
    job(4, '2026-10-21', {
      machineId: ids.laser,
      hours: 0.5,
      pricingGroup: 'External, other',
      customer: 2,
      listPrice: 10,
      charged: 10,
      billing: 'unordered',
      materials: [{ articleId: ids.clear, quantity: 2000, cost: 5, lost: 0, lostCost: 0, charge: 6 }],
    }),
  ];
  return {
    firstDay: '2025-10-01',
    machines: [
      {
        id: ids.laser,
        name: 'Laser cutter',
        processId: ids.cutting,
        processName: 'Laser cutting',
        printer: false,
        retired: false,
        since: '2025-10-01',
      },
      {
        id: ids.printer,
        name: 'Prusa MK4',
        processId: ids.printing,
        processName: 'FDM printing',
        printer: true,
        retired: false,
        since: '2025-10-01',
      },
    ],
    materialTypes: [
      { id: ids.pla, name: 'PLA', unit: 'g' },
      { id: ids.acrylic, name: 'Acrylic', unit: 'cm2' },
    ],
    articles: [
      {
        id: ids.black,
        typeId: ids.pla,
        variant: null,
        name: 'PLA Black',
        stock: 800,
        minimum: 500,
        usedPerWeek: 100,
        unitCost: 0.02,
        active: true,
      },
      {
        id: ids.clear,
        typeId: ids.acrylic,
        variant: '3 mm',
        name: 'Acrylic clear',
        stock: 6000,
        minimum: null,
        usedPerWeek: 500,
        unitCost: 0.0025,
        active: true,
      },
    ],
    jobs,
    runs: [
      ...jobs.map(({ machineId, day, start, hours, outcome }, index) => ({
        job: index,
        machineId,
        day,
        start,
        hours,
        outcome,
      })),
      // Recorded by the printer, without a job, and running past midnight.
      { job: null, machineId: ids.printer, day: '2026-10-22', start: 22, hours: 4, outcome: 'successful' as const },
    ],
    openDays: ['2026-10-07', '2026-10-14', '2026-10-21'].map((day, index) => ({
      day,
      from: 14,
      to: 18,
      staff: 2,
      visits: 10 + index * 5,
      people: index ? [2, 4, 6, 1] : null,
    })),
    sales: [{ day: '2026-10-14', articleId: ids.black, quantity: 200, charged: 6, cost: 4 }],
    purchases: [
      { day: '2026-10-08', kind: 'inventory', articleId: ids.black, what: null, from: 'Supplier', amount: 20 },
      {
        day: '2026-10-15',
        kind: 'working_group_purchase',
        articleId: null,
        what: 'Drill bits',
        from: 'Wood',
        amount: 12,
      },
    ],
    outages: [{ machineId: ids.laser, from: '2026-10-08', to: '2026-10-10', maintenance: true, note: 'New tube' }],
    breaks: [{ from: '2026-10-26', to: '2026-10-28', name: 'Autumn break' }],
    events: [{ day: '2026-10-14', name: 'Workshop for beginners' }],
  };
}
