import { useState } from 'react';
import { InlineNotification, Modal, Stack } from '@carbon/react';
import { createOrder, updateOrder } from '../../api/generated/orders/orders';
import type { BillingParty, Order } from '../../api/generated/models';
import { useNotify } from '../machinelogbook/shared/toasts';
import { billingPartySource } from '../machinelogbook/queries';
import { PersonPicker } from '../users/PersonPicker';
import { useFinanceMutation } from './queries';

/** Creates a draft (order = null) or edits the customer of an existing draft. */
export function EditOrderModal({
  order,
  onClose,
  onSaved,
}: {
  order: Order | null;
  onClose: () => void;
  onSaved: (orderId: string) => void;
}) {
  const notify = useNotify();
  const [customer, setCustomer] = useState<BillingParty | null>(() =>
    order?.customer
      ? {
          kind: order.customer.kind,
          id: order.customer.id,
          displayName: order.customerName ?? 'Current customer',
          pricingGroupAssignmentVersion: 0,
        }
      : null,
  );
  const mutation = useFinanceMutation(
    async () => {
      const target = customer ? { kind: customer.kind, id: customer.id } : null;
      if (order) {
        await updateOrder(order.id, { customer: target, expectedVersion: order.version });
        return order.id;
      }
      return (await createOrder({ customer: target })).id;
    },
    (id) => {
      if (order)
        notify({
          kind: 'success',
          title: 'Order updated',
          subtitle: `${order.reference} is billed to ${customer?.displayName}.`,
        });
      onSaved(id);
      onClose();
    },
  );
  return (
    <Modal
      open
      size="sm"
      modalHeading={order ? 'Edit order' : 'New order'}
      modalLabel={order?.reference}
      primaryButtonText={mutation.isPending ? 'Saving…' : order ? 'Save' : 'Create draft'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={mutation.isPending || !customer}
      preventCloseOnClickOutside
      onRequestClose={() => {
        if (!mutation.isPending) onClose();
      }}
      onRequestSubmit={() => mutation.mutate()}
    >
      <Stack gap={6}>
        <PersonPicker<BillingParty>
          id="order-customer"
          titleText="Customer"
          placeholder="Search people or organizations"
          source={billingPartySource}
          value={customer}
          helperText="Every customer has an account or is an organization; there are no anonymous sales."
          onChange={setCustomer}
        />
        {mutation.error && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Could not save"
            subtitle={mutation.error.message}
          />
        )}
      </Stack>
    </Modal>
  );
}
