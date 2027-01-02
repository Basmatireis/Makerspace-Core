import { useEffect, useRef, type ComponentProps } from 'react';
import { Table } from '@carbon/react';
import './stickyHeadTable.scss';

/**
 * Carbon's `Table` for long lists: on wide windows its head stays below the shell header while the page scrolls.
 * Carbon's own `stickyHeader` needs a scroll area of fixed height instead. A table wider than its column scrolls
 * sideways, and a head cannot stick to the page from inside a scroll area, so then the head scrolls along.
 * While rows are selected, the batch actions of a toolbar beside the table stay above the head, at every width.
 */
export function StickyHeadTable(props: ComponentProps<typeof Table>) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const table = root.current?.querySelector('table');
    const box = table?.parentElement;
    if (!table || !box) return;
    const toolbar = root.current?.parentElement?.querySelector<HTMLElement>(':scope > .cds--table-toolbar');
    const observer = new ResizeObserver(() => {
      root.current?.toggleAttribute('data-sticky-head', table.offsetWidth <= box.clientWidth);
      const bar = toolbar?.querySelector<HTMLElement>(':scope > .cds--batch-actions');
      if (toolbar && bar)
        toolbar.style.setProperty('--toolbar-rows-above', `${toolbar.offsetHeight - bar.offsetHeight}px`);
    });
    observer.observe(table);
    observer.observe(box);
    if (toolbar) observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={root} className="sticky-head-table">
      <Table {...props} />
    </div>
  );
}
