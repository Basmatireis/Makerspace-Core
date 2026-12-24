import './styles.scss';
import { useEffect, useRef, useState } from 'react';
import { Button, CodeSnippet, InlineNotification, TextInput } from '@carbon/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import type { WebsiteConnection } from '../../api/generated/models';
import { createWebsiteKey, deleteWebsiteKey, updateWebsiteConnection } from '../../api/generated/website/website';
import { formatDateTime } from '../../app/dateTime';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { PageShell } from '../../app/PageShell';
import { errorMessage } from './model';
import { Panel, QueryBoundary, SaveError } from './parts';
import { connectionQuery, websiteKeys } from './queries';

/** Where the public website runs and the key its server proves itself with. */
export function ConnectionPage() {
  const query = useQuery(connectionQuery());
  return (
    <PageShell title="Connection" breadcrumbs={[{ label: 'Website' }]}>
      <QueryBoundary query={query} label="connection">
        {query.data && (
          <div className="ws-stack">
            <AddressPanel connection={query.data} />
            <KeyPanel connection={query.data} />
          </div>
        )}
      </QueryBoundary>
    </PageShell>
  );
}

/** Only a website on this very computer may go without TLS. */
const isAddress = (value: string) =>
  value.trim() === '' ||
  /^(https:\/\/[^\s/?#@]+|http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?)\/?$/.test(value.trim()) ||
  'Enter https:// and the host, without a path';

function AddressPanel({ connection }: { connection: WebsiteConnection }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<string | null>();
  const form = useForm({ defaultValues: { address: connection.address ?? '' } });
  const { errors, isDirty } = form.formState;
  const save = useMutation({
    mutationFn: (address: string | null) => updateWebsiteConnection({ address, expectedVersion: connection.version }),
    onSuccess: (updated) => {
      setConfirming(undefined);
      // The server may have written the address a little differently.
      form.reset({ address: updated.address ?? '' });
      queryClient.setQueryData(websiteKeys.connection(), updated);
    },
    onError: () => setConfirming(undefined),
  });
  // Saving disables the button that had the focus.
  const { setFocus } = form;
  useEffect(() => {
    if (save.isSuccess) setFocus('address');
  }, [save.isSuccess, save.submittedAt, setFocus]);
  const submit = form.handleSubmit(({ address }) => {
    const next = address.trim() || null;
    // The first address signs nobody out.
    if (connection.address) setConfirming(next);
    else save.mutate(next);
  });
  return (
    <Panel>
      <h2 className="ws-heading">Address</h2>
      <p>Links in emails to visitors, for example to sign in, lead to this address and nowhere else.</p>
      <form className="ws-stack" noValidate onSubmit={(event) => void submit(event)}>
        <TextInput
          id="website-address"
          type="url"
          labelText="Address of the website"
          helperText="For example https://makerspace.example.org. Leave empty to turn sign-in on the website off."
          maxLength={200}
          invalid={Boolean(errors.address)}
          invalidText={errors.address?.message}
          {...form.register('address', { validate: isAddress })}
        />
        <SaveError
          error={save.error}
          onReload={() => {
            save.reset();
            void queryClient.fetchQuery(connectionQuery()).then(
              (current) => form.reset({ address: current.address ?? '' }),
              () => undefined,
            );
          }}
        />
        <div>
          <Button type="submit" disabled={!isDirty || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
      {confirming !== undefined && (
        <DestructiveActionDialog
          open
          title={confirming ? 'Change address' : 'Remove address'}
          fate="none"
          confirmLabel={confirming ? 'Change' : 'Remove'}
          pending={save.isPending}
          onConfirm={() => save.mutate(confirming)}
          onClose={() => setConfirming(undefined)}
        >
          {confirming ? (
            <p>
              Sign-in links lead to {confirming} from now on, so check it carefully. Visitors are signed out of the
              website and can sign in again there.
            </p>
          ) : (
            <p>Visitors are signed out of the website and cannot sign in there until it has an address again.</p>
          )}
        </DestructiveActionDialog>
      )}
    </Panel>
  );
}

function KeyPanel({ connection }: { connection: WebsiteConnection }) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<'replace' | 'withdraw'>();
  const [key, setKey] = useState<string>();
  const refresh = () => queryClient.invalidateQueries({ queryKey: websiteKeys.connection() });
  const create = useMutation({
    // The key stays out of the mutation's result; it lives only in this component.
    mutationFn: async () => setKey((await createWebsiteKey()).key),
    onSuccess: refresh,
    onSettled: () => setDialog(undefined),
  });
  const withdraw = useMutation({
    mutationFn: () => deleteWebsiteKey(),
    onSuccess: async () => {
      setKey(undefined);
      await refresh();
      setDialog(undefined);
    },
  });
  // The buttons that had the focus are disabled or gone after a change.
  const keyButton = useRef<HTMLButtonElement>(null);
  const hasNewKey = key !== undefined;
  useEffect(() => {
    if (create.isSuccess || withdraw.isSuccess) keyButton.current?.focus();
  }, [create.isSuccess, create.submittedAt, withdraw.isSuccess, withdraw.submittedAt, hasNewKey]);
  return (
    <Panel>
      <h2 className="ws-heading">Key</h2>
      <p>The server of the website proves with this key that it is the real one. It belongs only on that server.</p>
      <p>{connection.keyCreatedAt ? `Made on ${formatDateTime(connection.keyCreatedAt)}.` : 'There is no key yet.'}</p>
      {key && (
        <div className="ws-stack ws-stack--tight">
          <InlineNotification
            kind="warning"
            lowContrast
            hideCloseButton
            title="Copy the key now"
            subtitle="It is not shown again."
          />
          <CodeSnippet type="multi" feedback="Copied" aria-label="Key" copyButtonDescription="Copy key">
            {key}
          </CodeSnippet>
          <div>
            <Button kind="secondary" size="sm" onClick={() => setKey(undefined)}>
              I have stored the key
            </Button>
          </div>
        </div>
      )}
      {create.error && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="No key was made"
          subtitle={errorMessage(create.error)}
        />
      )}
      <div className="ws-inline">
        <Button
          ref={keyButton}
          kind="tertiary"
          disabled={create.isPending}
          onClick={() => (connection.keyCreatedAt ? setDialog('replace') : create.mutate())}
        >
          {connection.keyCreatedAt ? 'Replace key' : 'Create key'}
        </Button>
        {connection.keyCreatedAt && (
          <Button kind="danger--ghost" onClick={() => setDialog('withdraw')}>
            Withdraw key
          </Button>
        )}
      </div>
      {dialog === 'replace' && (
        <DestructiveActionDialog
          open
          title="Replace key"
          fate="none"
          confirmLabel="Replace"
          pending={create.isPending}
          onConfirm={() => create.mutate()}
          onClose={() => setDialog(undefined)}
        >
          <p>
            The current key stops working at once and visitors are signed out. They can sign in again once the server of
            the website has the new key.
          </p>
        </DestructiveActionDialog>
      )}
      {dialog === 'withdraw' && (
        <DestructiveActionDialog
          open
          title="Withdraw key"
          fate="none"
          confirmLabel="Withdraw"
          pending={withdraw.isPending}
          error={withdraw.error ? errorMessage(withdraw.error) : undefined}
          onConfirm={() => withdraw.mutate()}
          onClose={() => {
            withdraw.reset();
            setDialog(undefined);
          }}
        >
          <p>Visitors are signed out of the website and cannot sign in there until it has a new key.</p>
        </DestructiveActionDialog>
      )}
    </Panel>
  );
}
