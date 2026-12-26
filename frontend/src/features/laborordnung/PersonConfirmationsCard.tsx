import { Link as CarbonLink } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ListLaborordnungConfirmationsSort } from '../../api/generated/models';
import { ActionRow, ActionRows } from '../../app/components/ActionRows';
import { StackCard } from '../../app/components/CardList';
import { formatDateTime } from '../../app/dateTime';
import { InlineLoadingState } from '../../app/PageState';
import { confirmationMethodLabels, confirmationsQuery } from './queries';

const shown = 5;

/** The most recent Lab Rules confirmations of one person. Render only for people with `laborordnung.confirmations.read`. */
export function PersonConfirmationsCard({ personId }: { personId: string }) {
  const query = useQuery(
    confirmationsQuery({ personId, sort: ListLaborordnungConfirmationsSort.confirmedAt, page: 1, pageSize: shown }),
  );
  return (
    <StackCard title="Lab Rules confirmations">
      {query.isPending && <InlineLoadingState label="Loading confirmations" />}
      {query.isError && <p>The confirmations could not be loaded. Reload the page to try again.</p>}
      {query.data && query.data.items.length === 0 && <p>No Lab Rules have been confirmed yet.</p>}
      {query.data && query.data.items.length > 0 && (
        <ActionRows label="Lab Rules confirmations">
          {query.data.items.map((confirmation) => (
            <ActionRow
              key={confirmation.id}
              title={`Revision ${confirmation.humanRevision}`}
              text={[
                confirmationMethodLabels[confirmation.method],
                confirmation.physicalDocumentReference && `Document ${confirmation.physicalDocumentReference}`,
              ]
                .filter(Boolean)
                .join(', ')}
            >
              {formatDateTime(confirmation.confirmedAt)}
            </ActionRow>
          ))}
        </ActionRows>
      )}
      {query.data && query.data.total > shown && (
        <p>
          Showing the latest {shown} of {query.data.total}.{' '}
          <CarbonLink as={Link} to="/settings/laborordnung?tab=confirmations">
            All confirmations
          </CarbonLink>
        </p>
      )}
    </StackCard>
  );
}
