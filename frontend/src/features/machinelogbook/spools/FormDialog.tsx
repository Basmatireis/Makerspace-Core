import type { ReactNode } from 'react';
import { Modal } from '@carbon/react';
import '../inventory/panel.scss';

/** A form that brings its own buttons, on top of a page instead of in a panel. */
export function FormDialog({
  heading,
  label,
  onClose,
  children,
}: {
  heading: string;
  label?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      open
      passiveModal
      size="sm"
      className="inv-over"
      modalHeading={heading}
      modalLabel={label}
      preventCloseOnClickOutside
      onRequestClose={onClose}
      selectorPrimaryFocus=".cds--modal-content :is(input, select, textarea, button)"
    >
      {children}
    </Modal>
  );
}

/** The buttons at the end of such a form. */
export function FormButtons({ children }: { children: ReactNode }) {
  return <div className="inv-book__two inv-book__end">{children}</div>;
}
