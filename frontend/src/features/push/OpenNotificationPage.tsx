import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { markNotificationRead } from '../../api/generated/notifications/notifications';
import { FullPageLoading } from '../../app/PageState';

const uuidPattern = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Only paths of this application: the address arrives from outside, so it must not lead anywhere else. */
function appPath(target: string | null): string {
  if (!target?.startsWith('/')) return '/dashboard';
  const url = new URL(target, window.location.origin);
  return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : '/dashboard';
}

/** Where a tapped push notification arrives: marks it read in the application, then opens its page. */
export function OpenNotificationPage() {
  const [parameters] = useSearchParams();
  // It becomes part of an API path, so nothing but an identifier may pass.
  const id = uuidPattern.exec(parameters.get('id') ?? '')?.[0];
  const [marked, setMarked] = useState(!id);
  useEffect(() => {
    if (!id) return;
    // It may be gone or somebody else's; the page opens all the same.
    void markNotificationRead(id)
      .catch(() => undefined)
      .finally(() => setMarked(true));
  }, [id]);
  return marked ? <Navigate to={appPath(parameters.get('to'))} replace /> : <FullPageLoading label="Opening" />;
}
