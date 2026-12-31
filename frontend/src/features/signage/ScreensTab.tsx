import { useState, type ReactNode } from 'react';
import { OverflowMenu, OverflowMenuItem, Search } from '@carbon/react';
import { CheckmarkFilled } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { SignageScene } from '../../api/generated/models';
import { deleteSignageScene, duplicateSignageScene } from '../../api/generated/signage/signage';
import { EmptyState } from '../../app/PageState';
import { shapeName } from './aspectFields';
import { DeleteDialog, QueryBoundary, SceneThumbnail } from './components';
import { useDuplicate } from './duplicate';
import { aspectLabel, sameRatio } from './helpers';
import { signagePaths } from './paths';
import { displaysQuery, scenesQuery } from './queries';
import { CardGrid, CardSection, ScreenCard } from './ScreenCard';

const SHAPES = ['Portrait', 'Landscape', 'Square'] as const;
const ratioOf = ({ aspectRatio }: SignageScene) => aspectRatio.width / aspectRatio.height;

/** What displays can show, sorted by shape: a screen fits the displays of its aspect ratio. */
export function ScreensTab({ canEdit, newButton }: { canEdit: boolean; newButton: ReactNode }) {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<SignageScene | null>(null);
  const duplicate = useDuplicate(duplicateSignageScene, (copy) => void navigate(signagePaths.scene(copy.id)));
  const scenes = useQuery(scenesQuery());
  const displays = (useQuery(displaysQuery()).data?.items ?? []).filter((display) => display.status !== 'revoked');

  const words = search.trim().toLowerCase().split(/\s+/);
  const shown = (scenes.data?.items ?? []).filter((scene) =>
    words.every((word) =>
      `${scene.name} ${shapeName(scene.aspectRatio)} ${aspectLabel(scene.aspectRatio)}`.toLowerCase().includes(word),
    ),
  );
  // The same ratios stand next to each other, the flattest last.
  const shapes = SHAPES.map((label) => ({
    label,
    items: shown.filter((scene) => shapeName(scene.aspectRatio) === label).sort((a, b) => ratioOf(a) - ratioOf(b)),
  })).filter(({ items }) => items.length > 0);

  return (
    <div className="sg-stack">
      {duplicate.error}
      <Search
        className="sg-screens-search"
        size="lg"
        labelText="Search screens"
        placeholder="Search screens"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <QueryBoundary query={scenes} label="screens" kind="cards">
        {scenes.data?.items.length === 0 ? (
          <EmptyState
            title="No screens yet"
            description="A screen fills a display with blocks: text, images, video, live data and more."
            action={newButton}
          />
        ) : shown.length === 0 ? (
          <EmptyState title="No screens match" description="Try another name or shape." />
        ) : (
          <div className="sg-card-sections">
            {shapes.map(({ label, items }) => (
              <CardSection key={label} id={`signage-shape-${label}`} title={label}>
                <CardGrid label={label} ratios={items.map((scene) => scene.aspectRatio)}>
                  {items.map((scene) => {
                    const fitting = displays.filter((display) => sameRatio(display.aspectRatio, scene.aspectRatio));
                    const on = fitting.filter(
                      (display) => display.status === 'online' && display.currentSceneId === scene.id,
                    );
                    return (
                      <ScreenCard
                        key={scene.id}
                        name={scene.name}
                        to={signagePaths.scene(scene.id)}
                        aspectRatio={scene.aspectRatio}
                        picture={
                          <div aria-hidden="true" inert>
                            <SceneThumbnail scene={scene} />
                          </div>
                        }
                        menu={
                          canEdit && (
                            <OverflowMenu
                              size="sm"
                              flipped
                              aria-label={`Actions for ${scene.name}`}
                              iconDescription={`Actions for ${scene.name}`}
                            >
                              <OverflowMenuItem
                                itemText="Duplicate"
                                disabled={duplicate.pending}
                                onClick={() => duplicate.duplicate(scene.id)}
                              />
                              <OverflowMenuItem
                                itemText="Delete"
                                isDelete
                                hasDivider
                                onClick={() => setDeleting(scene)}
                              />
                            </OverflowMenu>
                          )
                        }
                      >
                        <p className="sg-secondary">
                          {aspectLabel(scene.aspectRatio)} ·{' '}
                          {fitting.length > 0
                            ? `for ${fitting.map((display) => display.name).join(', ')}`
                            : 'no display has this shape'}
                        </p>
                        {on.length > 0 && (
                          <p className="sg-status-line sg-status-line--online">
                            <CheckmarkFilled aria-hidden="true" />
                            <span>Now on {on.map((display) => display.name).join(', ')}</span>
                          </p>
                        )}
                      </ScreenCard>
                    );
                  })}
                </CardGrid>
              </CardSection>
            ))}
          </div>
        )}
      </QueryBoundary>
      {deleting && (
        <DeleteDialog
          title={`Delete “${deleting.name}”?`}
          noun="Screen"
          confirmLabel="Delete screen"
          remove={() => deleteSignageScene(deleting.id, { expectedVersion: deleting.version })}
          onDeleted={() => setDeleting(null)}
          onClose={() => setDeleting(null)}
        >
          <p>
            The screen is removed for good. A screen that a display's default screens or rules still use cannot be
            deleted.
          </p>
        </DeleteDialog>
      )}
    </div>
  );
}
