import { useState } from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderRoute } from '../../test/render';
import { BatchFilter, type FilterCategory, type FilterValues } from '../BatchFilter';
import { FilterTags } from './FilterTags';
import { periodCategory } from './periodCategory';

const categories: FilterCategory[] = [
  periodCategory(),
  {
    key: 'status',
    label: 'Status',
    options: [
      { id: 'open', label: 'Open', count: 3 },
      { id: 'done', label: 'Done', count: 0 },
    ],
  },
  {
    key: 'owner',
    keys: ['owner', 'ownerName'],
    label: 'Owner',
    render: () => null,
    describe: (values) => values.ownerName?.[0] ?? null,
  },
];

function Harness({ initial = {} }: { initial?: FilterValues }) {
  const [values, setValues] = useState(initial);
  return (
    <>
      <FilterTags categories={categories} values={values} onChange={setValues} />
      <BatchFilter
        id="things"
        label="Things"
        categories={categories}
        applied={values}
        onApply={setValues}
        onReset={() => setValues({})}
      />
      <output>{JSON.stringify(values)}</output>
    </>
  );
}

const tags = () =>
  within(screen.getByRole('group', { name: 'Applied filters' }))
    .getAllByRole('button')
    .map((button) => button.closest('.cds--tag')?.textContent);

describe('FilterTags', () => {
  it('shows nothing without a filter and ignores values no option stands for', () => {
    renderRoute(<Harness initial={{ status: ['gone'] }} />);
    expect(screen.queryByRole('group', { name: 'Applied filters' })).not.toBeInTheDocument();
  });

  it('names every applied filter without its count and removes one with all of its keys', async () => {
    const user = userEvent.setup();
    renderRoute(<Harness initial={{ status: ['open', 'done'], owner: ['1'], ownerName: ['Ada Lovelace'] }} />);
    expect(tags()).toEqual([
      expect.stringMatching(/^Open/),
      expect.stringMatching(/^Done/),
      expect.stringMatching(/^Ada Lovelace/),
    ]);
    expect(screen.getByRole('button', { name: 'Filters (3 applied)' })).toBeInTheDocument();
    const group = within(screen.getByRole('group', { name: 'Applied filters' }));
    await user.click(group.getAllByRole('button')[2]);
    expect(screen.getByRole('status')).toHaveTextContent('"owner":[],"ownerName":[]');
    expect(tags()).toHaveLength(2);
  });

  it('applies a custom range from the panel as one filter named by its days', async () => {
    const user = userEvent.setup();
    renderRoute(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    expect(screen.queryByLabelText('Through')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Custom range' }));
    await user.type(screen.getByLabelText('From'), '01.11.2026');
    await user.type(screen.getByLabelText('Through'), '03.11.2026');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(tags()).toEqual([expect.stringMatching(/^1 – 3 Nov 2026/)]);
    await user.click(screen.getByRole('button', { name: 'Filters (1 applied)' }));
    await user.click(screen.getByRole('radio', { name: 'This month' }));
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(tags()).toEqual([expect.stringMatching(/^This month/)]);
    expect(screen.getByRole('status')).toHaveTextContent('"from":[],"to":[]');
  });
});
