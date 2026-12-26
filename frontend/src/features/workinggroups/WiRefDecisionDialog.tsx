import { InlineNotification, Modal, Select, SelectItem, TextInput } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import type { WorkingGroupProject } from '../../api/generated/models';
import { recordWorkingGroupProjectWiRefDecision } from '../../api/generated/working-groups/working-groups';
import { formatMoney } from '../orders/formatting';
import { Shell } from './DialogShell';
import { projectOptions } from './projectQueries';
import { taskErrorText, useWgMutation } from './useWgMutation';

/** "HTU approved it": the project number and, where there were several offers, the one HTU picked. */
export function WiRefDecisionDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const project = useQuery(projectOptions(projectId));
  if (project.data) return <Decision project={project.data} onClose={onClose} />;
  return (
    <Modal open passiveModal size="sm" modalHeading="HTU approved it" onRequestClose={onClose}>
      {project.isError ? (
        <InlineNotification kind="error" lowContrast hideCloseButton title="The project could not be loaded" />
      ) : (
        <p className="wg-muted">Loading…</p>
      )}
    </Modal>
  );
}

function Decision({ project, onClose }: { project: WorkingGroupProject; onClose: () => void }) {
  const items = project.items.filter((item) => item.offers.length > 0);
  const { register, handleSubmit, formState } = useForm<{ number: string; offers: string[] }>({
    defaultValues: {
      number: project.wirefNumber ?? '',
      offers: items.map((item) => item.chosenOfferId ?? (item.offers.length === 1 ? item.offers[0].id : '')),
    },
  });
  const save = useWgMutation((values: { number: string; offers: string[] }) =>
    recordWorkingGroupProjectWiRefDecision(project.id, {
      expectedVersion: project.version,
      number: values.number.trim(),
      chosenOffers: items.map((item, index) => ({ itemId: item.id, offerId: values.offers[index] })),
    }),
  );
  const submit = handleSubmit((values) => save.mutate(values, { onSuccess: onClose }));
  return (
    <Shell
      heading="HTU approved it"
      label={project.title}
      primary="Save"
      pending={save.isPending}
      error={save.isError ? taskErrorText(save.error, 'It could not be saved. Check the fields.') : undefined}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <TextInput
        id="wg-wiref-number"
        labelText="Project number"
        helperText="The app puts it on every form of this project."
        placeholder="PA 1201"
        invalid={Boolean(formState.errors.number)}
        invalidText={formState.errors.number?.message}
        {...register('number', { validate: (value) => value.trim() !== '' || 'Enter the number.' })}
      />
      {items.map((item, index) => (
        <Select
          key={item.id}
          id={`wg-wiref-offer-${item.id}`}
          labelText={`Offer for ${item.text}`}
          invalid={Boolean(formState.errors.offers?.[index])}
          invalidText="Choose the offer HTU picked."
          {...register(`offers.${index}`, { required: true })}
        >
          <SelectItem value="" text="Choose the offer HTU picked" />
          {item.offers.map((offer) => (
            <SelectItem key={offer.id} value={offer.id} text={`${offer.shop}, ${formatMoney(offer.price)}`} />
          ))}
        </Select>
      ))}
    </Shell>
  );
}
