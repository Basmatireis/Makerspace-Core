import { useEffect, useRef, type ComponentProps } from 'react';
import { Table } from '@carbon/react';
import './stickyHeadTable.scss';

/**
 * Carbon's `Table` for long lists: on wide windows its head stays below the shell header while the page scrolls.
 * Carbon's own `stickyHeader` needs a scroll area of fixed height instead. A table wider than its column scrolls
 * sideways, and a head cannot stick to the page from inside a scroll area, so then the head scrolls along.
 */
export function StickyHeadTable(props: ComponentProps<typeof Table>) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const table = root.current?.querySelector('table');
    const box = table?.parentElement;
    if (!table || !box) return;
    const observer = new ResizeObserver(() => {
      root.current?.toggleAttribute('data-sticky-head', table.offsetWidth <= box.clientWidth);
    });
    observer.observe(table);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={root} className="sticky-head-table">
      <Table {...props} />
    </div>
  );
}
