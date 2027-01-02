import { useState } from 'react';
import { Button, InlineNotification, Modal, OverflowMenu, OverflowMenuItem, Stack, TextInput } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Passkey, SecondFactorEnrollmentResult } from '../../api/generated/models';
import {
  getOwnSecondFactors,
  regenerateRecoveryCodes,
  removeOwnTotp,
  removePasskey,
  renamePasskey,
} from '../../api/generated/authentication/authentication';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { ActionRow, ActionRows } from '../../app/components/ActionRows';
import { StackCard } from '../../app/components/CardList';
import { formatDate, formatDateTime } from '../../app/dateTime';
import { ApiError } from '../../api/http-client';
import { PasskeyRegistrationPanel, RecoveryCodesPanel, TotpEnrollmentPanel } from '../auth/mfa/EnrollmentPanels';
import { canUsePasskeys } from '../auth/mfa/webauthn';
import { authQueryKey } from '../auth/auth';

const secondFactorsQueryKey = ['auth', 'second-factors'] as const;

type Dialog =
  | { kind: 'totp' }
  | { kind: 'passkey' }
  | { kind: 'rename'; passkey: Passkey }
  | { kind: 'remove-totp' }
  | { kind: 'remove-passkey'; passkey: Passkey }
  | { kind: 'regenerate' }
  | { kind: 'codes'; codes: readonly string[] }
  | null;

function errorText(error: unknown): string | undefined {
  if (!error) return undefined;
  if (error instanceof ApiError && error.status === 403) return 'You need to confirm your sign-in to do this.';
  return 'Something went wrong. Try again.';
}

/** Self-service second factors: authenticator app, passkeys and recovery codes. */
export function SecondStepCard() {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [passkeyName, setPasskeyName] = useState('');
  const factors = useQuery({
    queryKey: secondFactorsQueryKey,
    queryFn: ({ signal }) => getOwnSecondFactors({ signal }),
  });

  // Enrollment and removal change what /auth/me reports (mfaEnrolled, methods), so both caches are refreshed.
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: secondFactorsQueryKey }),
      queryClient.invalidateQueries({ queryKey: authQueryKey }),
    ]);
  };
  const close = () => setDialog(null);
  const mutation = useMutation({
    mutationFn: async (action: NonNullable<Dialog>) => {
      if (action.kind === 'remove-totp') await removeOwnTotp();
      else if (action.kind === 'remove-passkey') await removePasskey(action.passkey.id);
      else if (action.kind === 'rename') await renamePasskey(action.passkey.id, { name: passkeyName.trim() });
      else if (action.kind === 'regenerate') return (await regenerateRecoveryCodes()).recoveryCodes;
      return null;
    },
    onSuccess: async (codes) => {
      await refresh();
      setDialog(codes ? { kind: 'codes', codes } : null);
    },
  });
  const enrolled = async (result: SecondFactorEnrollmentResult) => {
    await refresh();
    setDialog(result.recoveryCodes?.length ? { kind: 'codes', codes: result.recoveryCodes } : null);
  };
  const open = (next: Dialog) => {
    mutation.reset();
    if (next?.kind === 'rename') setPasskeyName(next.passkey.name);
    setDialog(next);
  };

  const summary = factors.data;
  return (
    <StackCard title="Second step">
      <p className="person-quiet">Asked for after your password, so that a stolen password is not enough.</p>
      {factors.isError && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Unable to load your second step"
          subtitle="Reload the page to try again."
        />
      )}
      {summary && (
        <ActionRows label="Second step">
          <ActionRow
            title="Authenticator app"
            text={
              summary.totp
                ? `On since ${formatDate(summary.totp.confirmedAt)}${
                    summary.totp.lastUsedAt ? `, last used ${formatDateTime(summary.totp.lastUsedAt)}` : ''
                  }`
                : 'Not set up'
            }
          >
            {summary.totp ? (
              <Button
                kind="danger--ghost"
                size="md"
                aria-label="Remove authenticator app"
                onClick={() => open({ kind: 'remove-totp' })}
              >
                Remove
              </Button>
            ) : (
              <Button
                kind="ghost"
                size="md"
                aria-label="Set up authenticator app"
                onClick={() => open({ kind: 'totp' })}
              >
                Set up
              </Button>
            )}
          </ActionRow>
          <ActionRow
            title="Passkeys"
            text={
              summary.passkeys.length > 0
                ? `${summary.passkeys.length} registered`
                : 'None. Confirm with your fingerprint, face or a security key'
            }
          >
            {canUsePasskeys() && (
              <Button kind="ghost" size="md" onClick={() => open({ kind: 'passkey' })}>
                Add passkey
              </Button>
            )}
          </ActionRow>
          {summary.passkeys.map((passkey) => (
            <ActionRow
              key={passkey.id}
              title={passkey.name}
              text={`Passkey added ${formatDate(passkey.createdAt)}, ${
                passkey.lastUsedAt ? `last used ${formatDateTime(passkey.lastUsedAt)}` : 'never used'
              }`}
            >
              <OverflowMenu size="md" flipped iconDescription={`More for ${passkey.name}`}>
                <OverflowMenuItem itemText="Rename" onClick={() => open({ kind: 'rename', passkey })} />
                <OverflowMenuItem
                  isDelete
                  hasDivider
                  itemText="Remove"
                  onClick={() => open({ kind: 'remove-passkey', passkey })}
                />
              </OverflowMenu>
            </ActionRow>
          ))}
          {summary.enrolled && (
            <ActionRow
              title="Recovery codes"
              text={
                summary.recoveryCodesRemaining > 0
                  ? `${summary.recoveryCodesRemaining} left, for when you lose your second step`
                  : 'None left. Create new ones, or you may lock yourself out'
              }
            >
              <Button kind="ghost" size="md" onClick={() => open({ kind: 'regenerate' })}>
                New codes
              </Button>
            </ActionRow>
          )}
        </ActionRows>
      )}

      {(dialog?.kind === 'totp' || dialog?.kind === 'passkey') && (
        <Modal
          open
          passiveModal
          size="sm"
          modalHeading={dialog?.kind === 'passkey' ? 'Add a passkey' : 'Set up authenticator app'}
          onRequestClose={close}
        >
          <Stack gap={5}>
            {dialog?.kind === 'totp' && <TotpEnrollmentPanel onEnrolled={(result) => void enrolled(result)} />}
            {dialog?.kind === 'passkey' && <PasskeyRegistrationPanel onEnrolled={(result) => void enrolled(result)} />}
          </Stack>
        </Modal>
      )}
      {dialog?.kind === 'codes' && (
        <Modal
          open
          passiveModal
          size="sm"
          preventCloseOnClickOutside
          modalHeading="Recovery codes"
          onRequestClose={close}
        >
          {dialog?.kind === 'codes' && <RecoveryCodesPanel codes={dialog.codes} onDone={close} doneLabel="Done" />}
        </Modal>
      )}
      {dialog?.kind === 'rename' && (
        <Modal
          open
          size="sm"
          modalHeading="Rename passkey"
          primaryButtonText={mutation.isPending ? 'Saving…' : 'Save'}
          secondaryButtonText="Cancel"
          primaryButtonDisabled={mutation.isPending || !passkeyName.trim()}
          onRequestClose={close}
          onRequestSubmit={() => dialog && mutation.mutate(dialog)}
        >
          <Stack gap={5}>
            {mutation.isError && (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title="Unable to rename"
                subtitle={errorText(mutation.error)}
              />
            )}
            <TextInput
              id="rename-passkey"
              labelText="Passkey name"
              value={passkeyName}
              maxLength={100}
              onChange={(event) => setPasskeyName(event.target.value)}
            />
          </Stack>
        </Modal>
      )}
      <DestructiveActionDialog
        open={dialog?.kind === 'remove-totp' || dialog?.kind === 'remove-passkey' || dialog?.kind === 'regenerate'}
        title={
          dialog?.kind === 'regenerate'
            ? 'Regenerate recovery codes'
            : dialog?.kind === 'remove-passkey'
              ? 'Remove passkey'
              : 'Remove authenticator app'
        }
        fate={dialog?.kind === 'regenerate' ? 'none' : 'permanent'}
        confirmLabel={dialog?.kind === 'regenerate' ? 'Regenerate' : 'Remove'}
        pending={mutation.isPending}
        error={errorText(mutation.error)}
        onConfirm={() => dialog && mutation.mutate(dialog)}
        onClose={close}
      >
        <p>
          {dialog?.kind === 'regenerate'
            ? 'Your current recovery codes stop working. New codes are shown once.'
            : 'Your other sessions are signed out. If this is your last second factor, your recovery codes are deleted and some roles may require you to set one up again.'}
        </p>
      </DestructiveActionDialog>
    </StackCard>
  );
}
