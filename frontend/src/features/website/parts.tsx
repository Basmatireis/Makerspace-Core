import type { ReactNode } from 'react';
import {
  Button,
  InlineNotification,
  Layer,
  Link as CarbonLink,
  ListItem,
  Modal,
  Tag,
  Tile,
  UnorderedList,
} from '@carbon/react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { LoadingSkeleton } from '../../app/LoadingSkeleton';
import { DestructiveActionDialog } from '../../app/DestructiveActionDialog';
import { ErrorState } from '../../app/PageState';
import { errorMessage, inUseReferences, isStaleWrite, referenceOf, type Status } from './model';

/** Loading and error states of one query; renders its children once data exists. */
export function QueryBoundary({
  query,
  label,
  children,
}: {
  query: Pick<UseQueryResult, 'data' | 'isPending' | 'error' | 'refetch'>;
  label: string;
  children: ReactNode;
}) {
  if (query.isPending) return <LoadingSkeleton kind="table" label={`Loading ${label}`} />;
  // A failed refetch keeps showing what is there; replacing an open form by an error would lose the edits.
  if (query.data === undefined)
    return (
      <ErrorState
        message={errorMessage(query.error, `The ${label} could not be loaded.`)}
        onRetry={() => void query.refetch()}
      />
    );
  return <>{children}</>;
}

/** A block of an editor page. The layer gives its fields a colour that stands out from the tile. */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <Tile>
      <Layer className="ws-stack">{children}</Layer>
    </Tile>
  );
}

export function StatusTag({ status }: { status: Status }) {
  return (
    <span className="ws-inline">
      <Tag type={status.type} size="sm">
        {status.label}
      </Tag>
      {status.detail && <span className="ws-secondary">{status.detail}</span>}
    </span>
  );
}

/** Says why the entry on screen cannot be edited. */
export function PublishRightNote() {
  return (
    <InlineNotification
      kind="info"
      lowContrast
      hideCloseButton
      title="Read only"
      subtitle="This is public on the website. Changing it needs the permission to publish on the website."
    />
  );
}

/** The error of a save. An outdated version offers to load the current one, which drops the edits on screen. */
export function SaveError({ error, onReload }: { error: unknown; onReload?: () => void }) {
  if (!error) return null;
  const stale = isStaleWrite(error);
  return (
    <div className="ws-stack ws-stack--tight">
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title="Not saved"
        subtitle={
          stale ? 'Somebody else changed this in the meantime. Load the current version first.' : errorMessage(error)
        }
      />
      {stale && onReload && (
        <Button kind="tertiary" size="sm" onClick={onReload}>
          Load current version
        </Button>
      )}
    </div>
  );
}

/** A colour sample. The colour is data, so it is set inline. */
export function Swatch({ hex }: { hex: string }) {
  return <span className="ws-swatch" style={{ background: hex }} aria-hidden="true" />;
}

/** Deletes one entry. When something still uses it, the dialog lists what instead. */
export function DeleteDialog({
  title,
  children,
  mutation,
  onClose,
}: {
  title: string;
  children: ReactNode;
  mutation: { isPending: boolean; error: unknown; mutate: () => void };
  onClose: () => void;
}) {
  const references = inUseReferences(mutation.error);
  if (references)
    return (
      <Modal open passiveModal modalHeading="Still in use" onRequestClose={onClose}>
        <p className="ws-paragraph">Choose something else there first, then delete it here.</p>
        <UnorderedList>
          {references.map((reference) => (
            <ListItem key={`${reference.kind}-${reference.id}`}>
              <CarbonLink as={Link} to={referenceOf(reference).href(reference.id)} onClick={onClose}>
                {reference.name}
              </CarbonLink>
              <span className="ws-secondary"> · {referenceOf(reference).label}</span>
            </ListItem>
          ))}
        </UnorderedList>
      </Modal>
    );
  return (
    <DestructiveActionDialog
      open
      title={title}
      fate="permanent"
      confirmLabel="Delete"
      pending={mutation.isPending}
      error={mutation.error ? errorMessage(mutation.error) : undefined}
      onConfirm={() => mutation.mutate()}
      onClose={onClose}
    >
      {children}
    </DestructiveActionDialog>
  );
}
