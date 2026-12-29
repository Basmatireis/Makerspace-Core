import type { ReactNode } from 'react';
import { ListWithPanel, useListPanelLayout } from '../../../app/components/ListWithPanel';
import './panel.scss';
import './lists.scss';

/** A list, and on the right what is chosen in it. On narrow screens the choice takes the place of the list. */
export function ListAndSide({
  chosen,
  label,
  side,
  children,
}: {
  chosen: boolean;
  label: string;
  side: ReactNode;
  children: ReactNode;
}) {
  const wide = useListPanelLayout();
  if (!wide && chosen)
    return (
      <section className="inv-alone" aria-label={label}>
        {side}
      </section>
    );
  return (
    <ListWithPanel panelLabel={label} panel={side} className="inv-list">
      {children}
    </ListWithPanel>
  );
}
