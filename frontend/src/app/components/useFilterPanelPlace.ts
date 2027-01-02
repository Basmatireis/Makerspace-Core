import { useLayoutEffect, type RefObject } from 'react';

const LIST = '.cds--data-table-container, .list-table, .list-panel__list, .page-shell';

/**
 * Keeps an open filter panel inside the list it belongs to: at most as wide as the list, hanging off the trigger's end
 * and moved sideways where it would reach past an edge. Measured, because the side navigation and a detail panel
 * beside the list leave it less room than the window.
 */
export function useFilterPanelPlace(
  wrapper: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  open: boolean,
) {
  useLayoutEffect(() => {
    const trigger = wrapper.current;
    const box = panel.current?.closest<HTMLElement>('.cds--popover-content');
    const list = trigger?.closest<HTMLElement>(LIST);
    if (!open || !trigger || !box || !list) return undefined;
    const place = () => {
      const room = list.getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      box.style.maxInlineSize = `${room.width}px`;
      const width = box.getBoundingClientRect().width;
      // Carbon puts the panel's end at the trigger's end; `translate` adds to the transform it does that with.
      const start = anchor.right - width;
      const wanted = Math.max(room.left, Math.min(start, room.right - width));
      box.style.translate = `${wanted - start}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(list);
    observer.observe(trigger);
    return () => observer.disconnect();
  }, [wrapper, panel, open]);
}
