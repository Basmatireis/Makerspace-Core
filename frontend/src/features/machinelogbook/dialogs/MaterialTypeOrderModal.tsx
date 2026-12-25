import { useState } from 'react';
import { IconButton, InlineNotification, Modal, Stack } from '@carbon/react';
import { ArrowDown, ArrowUp } from '@carbon/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { setMaterialTypeOrder } from '../../../api/generated/inventory/inventory';
import type { MaterialType } from '../../../api/generated/models';
import { machineLogbookKeys } from '../queries';
import { useNotify } from '../shared/toasts';

/** Sets the one order in which the inventory, the price list and the website list the types and categories. */
export function MaterialTypeOrderModal({ types, onClose }: { types: MaterialType[]; onClose: () => void }) {
  const client = useQueryClient();
  const notify = useNotify();
  const [order, setOrder] = useState(types);
  const move = (from: number, to: number) =>
    setOrder((current) => {
      const next = [...current];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  const save = useMutation({
    mutationFn: () => setMaterialTypeOrder({ materialTypeIds: order.map((type) => type.id) }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: machineLogbookKeys.all });
      notify({ kind: 'success', title: 'Order saved' });
      onClose();
    },
  });
  return (
    <Modal
      open
      size="sm"
      modalHeading="Order of types and categories"
      primaryButtonText={save.isPending ? 'Saving…' : 'Save order'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      preventCloseOnClickOutside
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => save.mutate()}
    >
      <Stack gap={5}>
        <p className="mj-secondary">The inventory, the price list and the website use this order.</p>
        <ol className="inv-type-order" aria-label="Order of types and categories">
          {order.map((type, index) => (
            <li key={type.id}>
              <span>
                {type.name}
                {!type.active && <span className="mj-secondary"> · inactive</span>}
              </span>
              <IconButton
                kind="ghost"
                size="sm"
                label={`Move ${type.name} up`}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                kind="ghost"
                size="sm"
                label={`Move ${type.name} down`}
                align="left"
                disabled={index === order.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDown />
              </IconButton>
            </li>
          ))}
        </ol>
        {save.isError && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Order not saved"
            subtitle={save.error.message}
          />
        )}
      </Stack>
    </Modal>
  );
}
