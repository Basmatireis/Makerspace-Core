import type { ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@carbon/react';

/** Carbon's modal in the body: opened from the sticky side panel it would otherwise lie below the table toolbar. */
export const Dialog = (props: ComponentProps<typeof Modal>) => createPortal(<Modal {...props} />, document.body);
