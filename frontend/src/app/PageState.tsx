import type { ReactNode } from 'react';
import { Button, InlineNotification, Loading, Stack } from '@carbon/react';
import { Renew } from '@carbon/icons-react';

/**
 * For pages without the frame of the staff application: sign-in, kiosk and public pages. Everything inside the
 * application shows a `LoadingSkeleton` or the `PagePlaceholder`.
 */
export function FullPageLoading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="page-state" aria-live="polite" data-page-loading>
      <Loading withOverlay={false} description={label} />
      <span className="page-state__label">{label}</span>
    </div>
  );
}

type ErrorStateProps = {
  title?: string;
  message: string;
  onRetry?: () => void;
};

export function ErrorState({ title = 'Something went wrong', message, onRetry }: ErrorStateProps) {
  return (
    <Stack gap={5} className="page-state page-state--error">
      <InlineNotification kind="error" lowContrast hideCloseButton title={title} subtitle={message} />
      {onRetry && (
        <Button kind="tertiary" renderIcon={Renew} onClick={onRetry}>
          Try again
        </Button>
      )}
    </Stack>
  );
}

export type EmptyStateProps = {
  title: string;
  description?: string;
  action?: ReactNode;
};

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <Stack gap={4} className="empty-state">
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {action && <div className="empty-state__action">{action}</div>}
    </Stack>
  );
}
