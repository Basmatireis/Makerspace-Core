import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ListPagination } from './ListPagination';

function renderPages(totalItems: number, page = 1) {
  render(<ListPagination page={page} pageSize={25} totalItems={totalItems} onChange={vi.fn()} />);
}

const pageSize = () => screen.queryByRole('combobox', { name: /items per page/i });

describe('ListPagination', () => {
  it('stays away while the smallest page holds every entry', () => {
    renderPages(25);
    expect(pageSize()).not.toBeInTheDocument();
  });

  it('shows the common page sizes from the first entry that does not fit', () => {
    renderPages(26);
    expect(pageSize()).toHaveValue('25');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(
      expect.arrayContaining(['25', '50', '100']),
    );
  });

  it('keeps the way back when an address names a page that no longer exists', () => {
    renderPages(3, 2);
    expect(pageSize()).toBeInTheDocument();
  });
});
