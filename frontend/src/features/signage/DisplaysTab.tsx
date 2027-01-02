import { useState, type ReactNode } from 'react';
import { Link as CarbonLink, Tag } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { SignageDisplay } from '../../api/generated/models';
import { EmptyState } from '../../app/PageState';
import { PlayerAddress, QueryBoundary } from './components';
import { DisplayCard } from './DisplayCard';
import { DeleteDisplayDialog, RenameDisplayModal } from './DisplayDialogs';
import { aspectLabel, pluralize } from './helpers';
import { signagePaths } from './paths';
import { useNow } from './preview';
import { displaysQuery, groupsQuery } from './queries';
import { CardGrid, CardSection } from './ScreenCard';

/** The displays as pictures of what they show: the members of each group together, then the others. */
export function DisplaysTab({ canManage, pairButton }: { canManage: boolean; pairButton: ReactNode }) {
  const [dialog, setDialog] = useState<{ kind: 'rename' | 'delete'; display: SignageDisplay } | null>(null);
  const now = useNow(30_000);
  const displaysResult = useQuery(displaysQuery());
  const groupsResult = useQuery(groupsQuery());
  const displays = displaysResult.data?.items ?? [];
  const groups = groupsResult.data?.items ?? [];
  const single = displays.filter((display) => !groups.some((group) => group.id === display.groupId));

  const cards = (items: SignageDisplay[], label: string) => (
    <CardGrid label={label} ratios={items.map((display) => display.aspectRatio)}>
      {items.map((display) => (
        <DisplayCard
          key={display.id}
          display={display}
          now={now}
          canManage={canManage}
          onRename={() => setDialog({ kind: 'rename', display })}
          onDelete={() => setDialog({ kind: 'delete', display })}
        />
      ))}
    </CardGrid>
  );

  return (
    <>
      <QueryBoundary query={displaysResult} label="displays" kind="cards">
        <QueryBoundary query={groupsResult} label="groups" kind="cards">
          <div className="sg-card-sections">
            {displays.length === 0 && (
              <EmptyState
                title="No displays yet"
                description="On the screen, open this address in the kiosk browser. It shows a 6-character code that you enter here."
                action={
                  <div className="sg-stack">
                    <PlayerAddress />
                    {pairButton}
                  </div>
                }
              />
            )}
            {groups.map((group) => {
              const members = displays.filter((display) => display.groupId === group.id);
              return (
                <CardSection
                  key={group.id}
                  id={`signage-group-${group.id}`}
                  title={
                    <CarbonLink as={Link} to={signagePaths.group(group.id)}>
                      {group.name}
                    </CarbonLink>
                  }
                  facts={
                    <>
                      <span className="sg-secondary">
                        Group · {aspectLabel(group.aspectRatio)} · {pluralize(members.length, 'display')}
                      </span>
                      {group.pendingChanges.length > 0 && (
                        <Tag type="warm-gray" size="md">
                          {pluralize(group.pendingChanges.length, 'unpublished change')}
                        </Tag>
                      )}
                    </>
                  }
                >
                  {members.length > 0 ? (
                    cards(members, group.name)
                  ) : (
                    <p className="sg-secondary">No displays yet. Open the group to add some.</p>
                  )}
                </CardSection>
              );
            })}
            {single.length > 0 &&
              (groups.length > 0 ? (
                <CardSection id="signage-single-displays" title="Not in a group">
                  {cards(single, 'Not in a group')}
                </CardSection>
              ) : (
                cards(single, 'Displays')
              ))}
          </div>
        </QueryBoundary>
      </QueryBoundary>
      {dialog?.kind === 'rename' && <RenameDisplayModal display={dialog.display} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && <DeleteDisplayDialog display={dialog.display} onClose={() => setDialog(null)} />}
    </>
  );
}
