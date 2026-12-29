import { useState } from 'react';
import { InlineNotification, Modal, Stack, TextArea } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { setMachineJobPriceAdjustment } from '../../../api/generated/machine-jobs/machine-jobs';
import type { MachineJob } from '../../../api/generated/models';
import { DecimalField } from '../../../app/DecimalField';
import { decimalValidator, parseDecimalText } from '../../../app/decimalInput';
import { machineLogbookKeys } from '../queries';
import { useNotify } from '../shared/toasts';
import { formatMoney } from '../shared/format';
import { useCan } from '../shared/useCan';
import { jobOrderQuery, saveError } from './jobFormHelpers';

const priceIsValid = (text: string) => decimalValidator({ places: 4 })(text) === true;

/**
 * The two prices a job itself can be given by hand: nothing, or a price while its rates are incomplete. Discounts and
 * other price changes belong to the order.
 */
function JobPriceForm({ job, onClose }: { job: MachineJob; onClose: () => void }) {
  const client = useQueryClient();
  const notify = useNotify();
  const can = useCan();
  const association = useQuery({ ...jobOrderQuery(job.id), enabled: can('orders.read') });
  const incomplete = job.pricingStatus === 'incomplete';
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const badPrice = incomplete && !priceIsValid(price);
  const badReason = !reason.trim();
  const mutation = useMutation({
    mutationFn: () =>
      setMachineJobPriceAdjustment(job.id, {
        kind: 'fixed',
        value: incomplete ? (parseDecimalText(price, { places: 4 }) ?? price) : '0',
        reason: reason.trim(),
        expectedVersion: job.version,
      }),
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: machineLogbookKeys.all });
      notify({
        kind: 'success',
        title: incomplete ? 'Price set' : 'Nothing is charged',
        subtitle: `${job.displayId} costs ${formatMoney(saved.effectivePrice)}.`,
      });
      onClose();
    },
  });
  const submit = () => {
    setChecked(true);
    if (!badPrice && !badReason) mutation.mutate();
  };
  return (
    <Modal
      open
      size="sm"
      modalHeading={incomplete ? 'Set price' : 'Charge nothing'}
      modalLabel={job.displayId}
      aria-label={`${incomplete ? 'Set price' : 'Charge nothing'} ${job.displayId}`}
      primaryButtonText={mutation.isPending ? 'Saving…' : incomplete ? 'Set price' : 'Charge nothing'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={mutation.isPending}
      preventCloseOnClickOutside
      selectorPrimaryFocus={incomplete ? '#job-price' : '#job-price-reason'}
      onRequestClose={() => {
        if (!mutation.isPending) onClose();
      }}
      onRequestSubmit={submit}
    >
      <Stack gap={6}>
        <p>
          {incomplete
            ? 'Rates are missing for this job, so it needs a price by hand. Discounts are given on the order.'
            : `The job costs nothing instead of ${formatMoney(job.calculatedPrice)} and needs no order. For a discount, change the price on the order.`}
        </p>
        {association.data?.orderId && (
          <InlineNotification
            kind="warning"
            lowContrast
            hideCloseButton
            title={`On ${association.data.orderReference}`}
            subtitle="The order is not updated automatically."
          />
        )}
        {mutation.error && (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Price not saved"
            subtitle={saveError(mutation.error, 'The price could not be saved.').message}
          />
        )}
        {incomplete && (
          <DecimalField
            id="job-price"
            labelText="Price (EUR)"
            value={price}
            invalid={checked && badPrice}
            invalidText="Enter a price of zero or more."
            onChange={setPrice}
          />
        )}
        <TextArea
          id="job-price-reason"
          labelText="Reason"
          rows={3}
          helperText="Shown to everyone who can see this job."
          value={reason}
          invalid={checked && badReason}
          invalidText="Give a reason."
          onChange={(event) => setReason(event.target.value)}
        />
      </Stack>
    </Modal>
  );
}

export function JobPriceModal({ open, onClose, job }: { open: boolean; onClose: () => void; job: MachineJob }) {
  return open ? <JobPriceForm onClose={onClose} job={job} /> : null;
}
