import { useState } from 'react';
import { Button } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountSummary, SecondFactorSummary } from '../../../api/generated/models';
import { getAccount, resetAccountSecondFactors } from '../../../api/generated/accounts/accounts';
import { ActionRow } from '../../../app/components/ActionRows';
import { formatDate } from '../../../app/dateTime';
import { DestructiveActionDialog } from '../../../app/DestructiveActionDialog';
import { peopleKeys } from '../queries';

function factorsText(factors: SecondFactorSummary): string {
  if (!factors.enrolled) return 'None';
  const used = [factors.totp?.lastUsedAt, ...factors.passkeys.map((passkey) => passkey.lastUsedAt)]
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);
  return [
    factors.totp && 'Authenticator app',
    factors.passkeys.length > 0 &&
      `${factors.passkeys.length} ${factors.passkeys.length === 1 ? 'passkey' : 'passkeys'}`,
    `${factors.recoveryCodesRemaining} recovery codes left`,
    used && `last used ${formatDate(used)}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** An account's second factors for people with `accounts.read`, and the reset for people with `accounts.mfa.reset`. */
export function SecondStepRow({ account, canReset }: { account: AccountSummary; canReset: boolean }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const detail = useQuery({
    queryKey: ['accounts', 'detail', account.id, account.version],
    queryFn: ({ signal }) => getAccount(account.id, { signal }),
  });
  const reset = useMutation({
    mutationFn: () => resetAccountSecondFactors(account.id, { expectedVersion: account.version }),
    onSuccess: async () => {
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: ['accounts', 'detail', account.id] });
      await queryClient.invalidateQueries({ queryKey: peopleKeys.all });
    },
  });
  const factors = detail.data?.secondFactors;
  return (
    <>
      <ActionRow
        title="Second step"
        text={factors ? factorsText(factors) : detail.isError ? 'Could not be loaded. Reload the page.' : 'Loading…'}
      >
        {canReset && factors?.enrolled && (
          <Button size="md" kind="danger--ghost" onClick={() => setConfirming(true)}>
            Reset second step
          </Button>
        )}
      </ActionRow>
      <DestructiveActionDialog
        open={confirming}
        title="Reset the second step?"
        fate="permanent"
        confirmLabel="Reset second step"
        pending={reset.isPending}
        error={
          reset.isError ? 'The account may have changed, or you need to confirm your sign-in. Try again.' : undefined
        }
        onClose={() => {
          setConfirming(false);
          reset.reset();
        }}
        onConfirm={() => reset.mutate()}
      >
        <p>
          The authenticator app, passkeys and recovery codes of this account are deleted and its sessions are signed
          out. The person can sign in with their password and set up a second step again.
        </p>
      </DestructiveActionDialog>
    </>
  );
}
