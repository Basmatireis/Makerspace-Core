import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useUrlFilters } from './useUrlFilters';

const KEYS = ['process', 'group'];

function Page() {
  const [filters, setFilters] = useUrlFilters(KEYS);
  return (
    <>
      <output>{JSON.stringify(filters)}</output>
      <button type="button" onClick={() => setFilters({ process: ['Cutting, laser', '50%2C'], group: [] })}>
        Apply
      </button>
      <button type="button" onClick={() => setFilters({}, { item: null, tab: 'b' })}>
        Clear
      </button>
    </>
  );
}

describe('filters in the address', () => {
  it('keeps them for a reload, with commas in an id, and leaves other parameters alone', async () => {
    const user = userEvent.setup();
    const routes = [{ path: '/', element: <Page /> }];
    const router = createMemoryRouter(routes, { initialEntries: ['/?tab=a&item=1'] });
    const first = render(<RouterProvider router={router} />);
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    const { search } = router.state.location;
    first.unmount();

    const reloaded = createMemoryRouter(routes, { initialEntries: [`/${search}`] });
    render(<RouterProvider router={reloaded} />);
    expect(JSON.parse(screen.getByRole('status').textContent)).toEqual({ process: ['Cutting, laser', '50%2C'] });
    expect(search).toContain('tab=a&item=1');

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(reloaded.state.location.search).toBe('?tab=b');
  });
});
