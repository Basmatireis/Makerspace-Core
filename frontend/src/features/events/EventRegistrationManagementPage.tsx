import './public.scss';
import { Button, InlineNotification, Stack, Tile } from '@carbon/react';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { cancelCurrentEventRegistration } from '../../api/generated/public-events/public-events';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { PageHeader } from '../../app/PageHeader';
import { ErrorState } from '../../app/PageState';
import { useBranding, usePageTitle } from '../branding/branding';

/** Private link from an attendee registration without an account: `/events/registration/manage#token=…`. */
export function EventRegistrationManagementPage() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  const [confirming, setConfirming] = useState(false);
  const branding = useBranding();
  usePageTitle('Cancel event registration');
  useEffect(() => {
    // Keep the token out of the address bar and the browser history.
    if (token) history.replaceState(null, '', `${location.pathname}${location.search}`);
  }, [token]);
  const cancel = useMutation({
    mutationFn: () => cancelCurrentEventRegistration({ headers: { 'X-Event-Signup-Token': token } }),
    onSuccess: () => setConfirming(false),
  });

  return (
    <main className="public-page">
      <Stack gap={7}>
        <div className="public-event-brand">
          {branding.assets.compactLogoUrl && <img src={branding.assets.compactLogoUrl} alt="" />}
          <span>{branding.identity.applicationName}</span>
        </div>
        <PageHeader title="Cancel event registration" />
        {!token ? (
          <ErrorState
            title="Link incomplete"
            message="Open the full link you received when you registered. It cannot be recovered."
          />
        ) : cancel.isSuccess ? (
          <InlineNotification
            kind="success"
            lowContrast
            hideCloseButton
            title="Registration cancelled"
            subtitle="Your place is free again. This link no longer works."
          />
        ) : (
          <Tile>
            <Stack gap={5}>
              <p>If you can no longer come, cancel your registration so someone else can take the place.</p>
              <div>
                <Button kind="danger--tertiary" onClick={() => setConfirming(true)}>
                  Cancel registration
                </Button>
              </div>
            </Stack>
          </Tile>
        )}
      </Stack>
      <DestructiveActionDialog
        open={confirming}
        title="Cancel your registration?"
        fate="none"
        confirmLabel="Cancel registration"
        pending={cancel.isPending}
        error={cancel.isError ? 'This link is invalid, was already used, or the registration has expired.' : undefined}
        onClose={() => setConfirming(false)}
        onConfirm={() => cancel.mutate()}
      >
        <p>Your place becomes available to someone else.</p>
      </DestructiveActionDialog>
    </main>
  );
}
