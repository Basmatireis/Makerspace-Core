import './styles.scss';
import { useState } from 'react';
import { Button, ClickableTile, OverflowMenu, OverflowMenuItem, Search, Tag } from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { SignageScene } from '../../api/generated/models';
import { deleteSignageScene, duplicateSignageScene } from '../../api/generated/signage/signage';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { useCurrentUser } from '../auth/auth';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useDuplicate } from './duplicate';
import { DeleteDialog, QueryBoundary, SceneThumbnail } from './components';
import { shapeName } from './aspectFields';
import { aspectLabel, orientationOf } from './helpers';
import { NewSceneModal } from './NewContentModals';
import { signagePaths } from './paths';
import { scenesQuery } from './queries';

export function ContentPage() {
  const canEdit = hasPermission(useCurrentUser(), PermissionId.signagecontentmanage);
  const navigate = useNavigate();
  const [creating, setCreating] = useState<'scene' | null>(null);
  const [search, setSearch] = useState('');
  const [deletingScene, setDeletingScene] = useState<SignageScene | null>(null);
  const duplicateScene = useDuplicate(duplicateSignageScene, (copy) => void navigate(signagePaths.scene(copy.id)));
  const scenes = useQuery(scenesQuery());

  const newScreen = canEdit ? (
    <Button renderIcon={Add} onClick={() => setCreating('scene')}>
      New screen
    </Button>
  ) : undefined;
  const needle = search.trim().toLowerCase();
  const shownScenes = (scenes.data?.items ?? []).filter((scene) =>
    needle
      .split(/\s+/)
      .every((word) =>
        `${scene.name} ${aspectLabel(scene.aspectRatio)} ${shapeName(scene.aspectRatio)}`.toLowerCase().includes(word),
      ),
  );
  const open = (event: { preventDefault: () => void }, to: string) => {
    event.preventDefault();
    void navigate(to);
  };

  return (
    <PageShell title="Screens" width="wide" breadcrumbs={[{ label: 'Communication' }]}>
      <div className="sg-stack">
        {duplicateScene.error}
        <div className="sg-screens-toolbar">
          <Search
            size="lg"
            labelText="Search screens"
            placeholder="Search screens"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {newScreen}
        </div>
        <QueryBoundary query={scenes} label="screens">
          {scenes.data?.items.length === 0 ? (
            <EmptyState
              title="No screens yet"
              description="A screen fills a display with blocks: text, images, video, live data and more."
              action={newScreen}
            />
          ) : shownScenes.length === 0 ? (
            <EmptyState title="No screens match" description="Try another name or shape." />
          ) : (
            <div className="sg-tile-grid">
              {shownScenes.map((scene) => (
                <div key={scene.id} className="sg-scene-card">
                  <ClickableTile
                    className="sg-scene-tile"
                    href={signagePaths.scene(scene.id)}
                    aria-label={`Screen ${scene.name}`}
                    onClick={(event: { preventDefault: () => void }) => open(event, signagePaths.scene(scene.id))}
                  >
                    <div className={`sg-scene-tile__thumb sg-scene-tile__thumb--${orientationOf(scene.aspectRatio)}`}>
                      <SceneThumbnail scene={scene} />
                    </div>
                    <div className="sg-scene-tile__text">
                      <strong>{scene.name}</strong>
                      <div className="sg-inline">
                        <Tag size="sm" type="cool-gray">
                          {shapeName(scene.aspectRatio)} {aspectLabel(scene.aspectRatio)}
                        </Tag>
                      </div>
                    </div>
                  </ClickableTile>
                  {canEdit && (
                    <div className="sg-scene-card__menu">
                      <OverflowMenu
                        size="md"
                        flipped
                        aria-label={`Actions for ${scene.name}`}
                        iconDescription={`Actions for ${scene.name}`}
                      >
                        <OverflowMenuItem
                          itemText="Duplicate"
                          disabled={duplicateScene.pending}
                          onClick={() => duplicateScene.duplicate(scene.id)}
                        />
                        <OverflowMenuItem
                          itemText="Delete"
                          isDelete
                          hasDivider
                          onClick={() => setDeletingScene(scene)}
                        />
                      </OverflowMenu>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </QueryBoundary>
      </div>
      {creating === 'scene' && <NewSceneModal onClose={() => setCreating(null)} />}
      {deletingScene && (
        <DeleteDialog
          title={`Delete “${deletingScene.name}”?`}
          noun="Screen"
          confirmLabel="Delete screen"
          remove={() => deleteSignageScene(deletingScene.id, { expectedVersion: deletingScene.version })}
          onDeleted={() => setDeletingScene(null)}
          onClose={() => setDeletingScene(null)}
        >
          <p>
            The screen is removed for good. A screen that a display's default screens or rules still use cannot be
            deleted.
          </p>
        </DeleteDialog>
      )}
    </PageShell>
  );
}
