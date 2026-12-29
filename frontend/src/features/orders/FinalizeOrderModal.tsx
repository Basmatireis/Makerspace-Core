import { Modal, Stack } from '@carbon/react';
import type { Order } from '../../api/generated/models';
import { RichNotification } from '../../app/RichNotification';
import { customerLabel } from './logic';
import { formatCents, toCents } from './money';
import { OrderErrorText } from './OrderErrorText';

/** Freezes the prices of a draft without taking a payment. */
export function FinalizeOrderModal({
  order,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  order: Order;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open
      size="sm"
      modalHeading="Finalize order"
      modalLabel={order.reference}
      primaryButtonText={pending ? 'Finalizing…' : 'Finalize'}
      secondaryButtonText="Cancel"
      preventCloseOnClickOutside
      onRequestClose={onClose}
      primaryButtonDisabled={pending}
      onRequestSubmit={onConfirm}
    >
      <Stack gap={4}>
        <p>
          Prices and items freeze, the jobs on this order are reserved for it, and stock items leave inventory. Total:{' '}
          <strong>{formatCents(toCents(order.totalAmount))}</strong> for {customerLabel(order)}.
        </p>
        <p>No payment is taken now. The full total stays outstanding and can be paid later from the order.</p>
        <p className="sales-secondary">
          Later changes need a correction, which reverses this order and creates a replacement.
        </p>
        {error && (
          <RichNotification kind="error" title="Could not finalize">
            <OrderErrorText error={error} order={order} />
          </RichNotification>
        )}
      </Stack>
    </Modal>
  );
}
