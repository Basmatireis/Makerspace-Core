import {
  Button,
  ComposedModal,
  InlineNotification,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Stack,
  TextArea,
} from '@carbon/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { voidVisit } from '../../../api/generated/attendance/attendance';
import type { Visit } from '../../../api/generated/models';
import { useLatestCallback } from '../../../app/useLatestCallback';
import { PersonLineById } from '../../users/PersonLine';
import { attendanceKeys } from '../queries';

export function VoidVisitDialog({ visit, onClose }: { visit: Visit | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const voidMutation = useMutation({
    mutationFn: ({ target, text }: { target: Visit; text: string }) =>
      voidVisit(target.id, { expectedVersion: target.version, reason: text }),
    onSuccess: async () => {
      finish();
      await queryClient.invalidateQueries({ queryKey: attendanceKeys.all });
    },
  });
  function finish() {
    setReason('');
    voidMutation.reset();
    onClose();
  }
  const close = useLatestCallback(() => {
    if (!voidMutation.isPending) finish();
    return false;
  });

  return (
    <ComposedModal
      open={Boolean(visit)}
      danger
      size="sm"
      selectorPrimaryFocus=".cds--btn--secondary"
      aria-label={`Remove the check-in of ${visit?.displayName ?? ''}?`}
      preventCloseOnClickOutside
      onClose={close}
    >
      <ModalHeader title={`Remove the check-in of ${visit?.displayName ?? ''}?`} />
      <ModalBody>
        <Stack gap={5}>
          {visit && <PersonLineById personId={visit.personId} name={visit.displayName} />}
          <p>
            The visit and its files are deleted and it does not count in the statistics. The audit log records that you
            removed a check-in, but not whose.
          </p>
          <TextArea
            id="void-visit-reason"
            labelText="Reason"
            helperText="Confirms the correction; it is not stored."
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {voidMutation.isError && (
            <InlineNotification
              kind="error"
              lowContrast
              hideCloseButton
              title="Check-in not removed"
              subtitle={voidMutation.error.message}
            />
          )}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button kind="secondary" disabled={voidMutation.isPending} onClick={close}>
          Cancel
        </Button>
        <Button
          kind="danger"
          disabled={!reason.trim() || voidMutation.isPending}
          onClick={() => visit && voidMutation.mutate({ target: visit, text: reason.trim() })}
        >
          {voidMutation.isPending ? 'Removing…' : 'Remove check-in'}
        </Button>
      </ModalFooter>
    </ComposedModal>
  );
}
