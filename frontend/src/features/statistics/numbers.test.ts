import { describe, expect, it } from 'vitest';
import { statisticsActivity, statisticsIds as ids } from '../../test/statisticsActivity';
import { readList, writeList } from '../../app/listParam';
import { compared, failedShare, measure, occupancy, printersAtOnce, slice, stocked } from './compute';
import { makeDataset } from './data';
import { csvOf } from './files';
import { articleTree, incomeOf, ledgerOf, spentOf, spentOn } from './ledger';
import { overOpenDays, runsIn } from './runs';
import { paramsWith, selectionOf } from './store';

const today = '2026-10-31';
const october = { from: '2026-10-01', to: today };
const data = makeDataset(statisticsActivity(), today);
const all = slice(data, october, {});

describe('the numbers of the statistics', () => {
  it('puts 3D printers first and keeps machines of one kind together', () => {
    expect(data.machines.map((machine) => machine.name)).toEqual(['Prusa MK4', 'Laser cutter']);
  });

  it('splits the price of a job into material and machine time, also after a discount', () => {
    const [full, discounted] = data.jobs;
    expect([full.uses[0].charge, full.time]).toEqual([3, 1]);
    expect([discounted.uses[0].charge, discounted.time]).toEqual([1.5, 0.5]);
  });

  it('counts failures among the jobs that came to an end', () => {
    expect(failedShare(all.jobs)).toBe(25);
    expect(failedShare([{ outcome: 'Cancelled' }, { outcome: 'Not recorded' }])).toBe(0);
  });

  it('filters jobs and runs by machine and material, and leaves the open days', () => {
    const laser = slice(data, october, { machine: [ids.laser] });
    expect([laser.jobs.length, laser.runs.length, laser.days.length]).toEqual([1, 1, 3]);
    expect(slice(data, october, { material: [ids.pla] }).jobs).toHaveLength(3);
  });

  it('compares with nothing when the earlier period lies before the first record', () => {
    expect(compared(data, october, {}, 'year')).not.toBeNull();
    expect(compared(data, { from: '2026-09-01', to: today }, {}, 'year')).toBeNull();
    expect(compared(data, october, {}, 'none')).toBeNull();
  });

  it('finds a run past midnight on both days and weighs it against the open days', () => {
    expect(runsIn(data, '2026-10-23', '2026-10-23')).toHaveLength(1);
    const { open, around, closed } = overOpenDays(data, all.runs);
    expect(open + around + closed).toBeCloseTo(measure('hours').value(all));
    expect([open, closed]).toEqual([6.5, 4]);
  });

  it('averages people per hour only over days on which they were counted', () => {
    const first = occupancy(all.days).find((cell) => cell.hour === 14);
    expect(first?.people).toEqual([2, 2]);
    expect(printersAtOnce(all)).toBeDefined();
  });

  it('adds up income and expenses, by category and article', () => {
    const ledger = ledgerOf(data, october, all.jobs, {});
    expect([incomeOf(ledger), spentOf(ledger)]).toEqual([22, 32]);
    expect(spentOn(ledger).map((part) => part.name)).toEqual(['PLA', 'Wood']);
    expect(articleTree(ledger).length).toBeGreaterThan(0);
  });

  it('tells how long the stock lasts', () => {
    expect(stocked(data, { material: [ids.pla] })).toMatchObject([{ name: 'PLA Black', weeks: 8 }]);
  });
});

describe('the address', () => {
  it('keeps names with commas in one value', () => {
    expect(readList(writeList(['External, other', 'Members']))).toEqual(['External, other', 'Members']);
    expect(readList('100%,a')).toEqual(['100%', 'a']);
  });

  it('brings period, comparison and filters back', () => {
    const selection = selectionOf(
      new URLSearchParams({
        from: '2026-10-01',
        to: '2026-10-20',
        compare: 'none',
        group: writeList(['External, other']),
      }),
      today,
    );
    expect(selection).toMatchObject({ period: 'custom', compare: 'none', filter: { group: ['External, other'] } });
    expect(selectionOf(paramsWith(new URLSearchParams(), selection), today)).toEqual(selection);
  });

  it('falls back to this semester for dates that make no sense', () => {
    for (const [from, to] of [
      ['2026-10-20', '2026-10-01'],
      ['2026-13-45', '2026-13-46'],
      ['2026-10-01', '2027-10-01'],
    ])
      expect(selectionOf(new URLSearchParams({ from, to }), today).period).toBe('semester');
  });
});

describe('the CSV file', () => {
  it('cannot start a formula in a spreadsheet and keeps separators inside a cell', async () => {
    const text = await csvOf([
      ['Name', 'Amount'],
      ['=1+1; "x"', -2.5],
    ]).text();
    expect(text).toContain(`"'=1+1; ""x"""`);
    expect(text).toContain('-2,5');
  });
});
