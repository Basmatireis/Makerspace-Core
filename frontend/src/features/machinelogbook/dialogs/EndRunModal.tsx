import { useRef, useState } from 'react';
import { Button, ComposedModal, InlineNotification, ModalBody, ModalFooter, ModalHeader, Stack } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import {
  endMachineRun,
  replaceMachineRunUsages,
  updateMachineRun,
} from '../../../api/generated/machine-runs/machine-runs';
import type { MachineRun, MachineRunOutcome, PrintArtifactFilament } from '../../../api/generated/models';
import { FuzzySelectField } from '../../../app/components/FuzzyComboBox';
import { UnsavedChangesDialog } from '../../../app/UnsavedChangesDialog';
import { useUnsavedChanges } from '../../../app/useUnsavedChanges';
import { machineLogbookKeys, machineQuery } from '../queries';
import { formatQuantity } from '../shared/format';
import { useCan } from '../shared/useCan';
import { useNotify } from '../shared/toasts';
import { blankUsage, hasMaterial, saveError, toUsageInputs, type UsagesValues } from './jobFormHelpers';
import { runOutcomeChoices } from './runFormHelpers';
import { UsageRowsEditor } from './UsageFormModal';

type Values = UsagesValues & { outcome: MachineRunOutcome | '' };

/** The planned weight is what a whole print uses; one that did not finish used less. */
const usesPlan = (outcome: MachineRunOutcome | '') => outcome === '' || outcome === 'successful';

/**
 * Ends a run its printer no longer reports and records in the same step what the printer could not: how it went and
 * which material it used. Both may stay open. The print file suggests the quantity; the material is chosen here,
 * because nobody knows any more which spool was mounted.
 */
export function EndRunModal({
  run,
  planned,
  onClose,
}: {
  run: MachineRun;
  planned: PrintArtifactFilament[];
  onClose: () => void;
}) {
  const can = useCan();
  const client = useQueryClient();
  const notify = useNotify();
  const machine = useQuery({ ...machineQuery(run.machineId), enabled: can('machines.read') });
  const grams = planned.map((filament) => formatQuantity(filament.plannedWeightGrams ?? '0'));
  const form = useForm<Values>({
    defaultValues: {
      outcome: '',
      usages: (grams.length ? grams : ['']).map((quantity) => ({ ...blankUsage(), quantity })),
    },
  });
  const guard = useUnsavedChanges({ isDirty: form.formState.isDirty });
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The steps already saved: a second try goes on from there.
  const saved = useRef({ run, outcome: false });

  const chooseOutcome = (outcome: MachineRunOutcome | '') => {
    const before = form.getValues('outcome');
    form.setValue('outcome', outcome, { shouldDirty: true });
    if (usesPlan(before) === usesPlan(outcome)) return;
    // A quantity somebody typed stays; only the suggestion comes and goes.
    grams.forEach((quantity, index) => {
      const row = form.getValues(`usages.${index}`);
      if (row && row.quantity === (usesPlan(before) ? quantity : ''))
        form.setValue(`usages.${index}.quantity`, usesPlan(outcome) ? quantity : '');
    });
  };

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const step = saved.current;
      if (step.run.state === 'running') step.run = await endMachineRun(run.id, { expectedVersion: step.run.version });
      if (values.outcome && !step.outcome) {
        const result = await updateMachineRun(run.id, {
          outcome: values.outcome,
          expectedVersion: step.run.version,
        });
        step.run = result.run;
        step.outcome = true;
      }
      const usages = toUsageInputs(values.usages.filter(hasMaterial));
      if (usages.length > 0) await replaceMachineRunUsages(run.id, { usages, expectedVersion: step.run.version });
      return { outcome: Boolean(values.outcome), material: usages.length > 0 };
    },
    onSuccess: async (done) => {
      await client.invalidateQueries({ queryKey: machineLogbookKeys.all });
      const open = [!done.outcome && 'outcome', !done.material && 'material'].filter(Boolean).join(' and ');
      notify({
        kind: 'success',
        title: 'Run ended',
        subtitle: open ? `The ${open} can be added later.` : `${run.displayId} saved.`,
      });
      guard.bypassAfterSubmit(onClose);
    },
    onError: (cause) => {
      setError(saveError(cause, 'The run could not be ended.').message);
      // An earlier step may be saved already, so the page behind must not keep showing a running print.
      void client.invalidateQueries({ queryKey: machineLogbookKeys.all });
    },
  });
  const pending = mutation.isPending;
  const submitChecked = form.handleSubmit(
    (values) => {
      setError(null);
      mutation.mutate(values);
    },
    () => setError('Check the highlighted fields.'),
  );
  const submit = () => {
    const values = form.getValues();
    // No material chosen at all: the suggested quantities alone book nothing, the material stays open.
    if (values.usages.some(hasMaterial)) return submitChecked();
    setError(null);
    mutation.mutate(values);
  };
  const outcome = form.watch('outcome');

  return (
    <>
      <ComposedModal
        open={!guard.dialogOpen && !picking}
        size="md"
        preventCloseOnClickOutside
        aria-label="End run"
        onClose={() => {
          if (!pending) guard.requestDiscard(onClose);
          return false;
        }}
      >
        <ModalHeader title="End run" label={run.displayId} />
        <ModalBody hasForm>
          <FormProvider {...form}>
            <Stack gap={6}>
              <p>
                The printer did not report how this print ended or what it used. Record it here, or leave it open and
                add it later.
              </p>
              {error && (
                <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />
              )}
              <Controller
                control={form.control}
                name="outcome"
                render={({ field }) => (
                  <FuzzySelectField
                    id="end-run-outcome"
                    titleText="Outcome"
                    placeholder="Not recorded yet"
                    options={runOutcomeChoices}
                    value={field.value || null}
                    onChange={(id) => chooseOutcome((id as MachineRunOutcome | null) ?? '')}
                  />
                )}
              />
              <div>
                <h3 className="mj-section-title">Material usage</h3>
                {planned.length > 0 && (
                  <p className="mj-secondary">
                    Planned in the print file:{' '}
                    {planned.map((filament, index) => (
                      <span key={filament.filamentKey}>
                        {index > 0 && ', '}
                        {filament.color && (
                          <span
                            className="mj-swatch"
                            style={{
                              backgroundColor: filament.color,
                              marginInlineEnd: '0.25rem',
                              verticalAlign: 'middle',
                            }}
                            aria-hidden="true"
                          />
                        )}
                        {filament.filamentType ?? 'Filament'} {grams[index]} g
                      </span>
                    ))}
                    . {usesPlan(outcome) ? '' : 'The print did not finish, so enter what it really used.'}
                  </p>
                )}
              </div>
              <UsageRowsEditor idPrefix="end-run" process={machine.data?.process} onPickingChange={setPicking} />
            </Stack>
          </FormProvider>
        </ModalBody>
        <ModalFooter>
          <Button kind="secondary" disabled={pending} onClick={() => guard.requestDiscard(onClose)}>
            Cancel
          </Button>
          <Button kind="primary" disabled={pending} onClick={() => void submit()}>
            {pending ? 'Saving…' : 'End run'}
          </Button>
        </ModalFooter>
      </ComposedModal>
      <UnsavedChangesDialog guard={guard} />
    </>
  );
}
