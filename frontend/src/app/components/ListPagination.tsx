import type { ComponentProps } from 'react';
import { Pagination } from '@carbon/react';
import { LIST_PAGE_SIZES } from './listPageSizes';

type Props = Omit<ComponentProps<typeof Pagination>, 'pageSizes' | 'totalItems' | 'page'> & {
  page: number;
  totalItems: number;
  pageSizes?: number[];
};

/** Carbon's `Pagination` below a list, shown only when the smallest page does not hold every entry. */
export function ListPagination({ pageSizes = LIST_PAGE_SIZES, page, totalItems, ...props }: Props) {
  // An address can name a page that no longer exists; the way back must then stay in reach.
  if (totalItems <= Math.min(...pageSizes) && page <= 1) return null;
  return <Pagination {...props} page={page} totalItems={totalItems} pageSizes={pageSizes} />;
}
