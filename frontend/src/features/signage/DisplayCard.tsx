import { useMemo } from 'react';
import { OverflowMenu, OverflowMenuItem, Tag } from '@carbon/react';
import { CheckmarkFilled, ErrorFilled, ScreenOff } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { SignageDisplay } from '../../api/generated/models';
import { useRuleNames } from './displayHooks';
import { DEFAULT_RULE_ID, describeCondition } from './engine/playback';
import { aspectLabel, pluralize, relativeTime } from './helpers';
import { signagePaths } from './paths';
import { useMakerspaceTimeZone } from './preview';
import { resolvePublished, toPlaybackRule } from './publishedView';
import { previewQuery, rulesQuery, scenesQuery } from './queries';
import { SceneRenderer, ScreenFrame } from './render/SceneRenderer';
import { ScreenCard } from './ScreenCard';

/** The published picture on the display: the scene it reported, else the one its publication stands for now. */
function DisplayPicture({ display, now }: { display: SignageDisplay; now: number }) {
  const published = display.status !== 'revoked' && display.publishedRevision !== null;
  const preview = useQuery({ ...previewQuery(display.id, published), refetchInterval: 30_000 });
  const timeZone = useMakerspaceTimeZone();
  const names = useRuleNames();
  const picture = useMemo(() => {
    const view = published && preview.data ? resolvePublished(preview.data, { now, timeZone, names }) : null;
    if (!view) return null;
    const reported = view.manifest.scenes.find((scene) => scene.id === display.currentSceneId);
    return { scene: reported ?? view.scene, data: { ...view.data, still: true } };
  }, [published, preview.data, now, timeZone, names, display.currentSceneId]);
  if (picture?.scene)
    return (
      <div
        className={`sg-display-picture${display.status === 'online' ? '' : ' sg-display-picture--off'}`}
        aria-hidden="true"
        inert
      >
        <ScreenFrame aspectRatio={display.aspectRatio} className="sg-thumb">
          <SceneRenderer scene={picture.scene} data={picture.data} />
        </ScreenFrame>
      </div>
    );
  return (
    <div className="sg-display-picture sg-display-picture--empty" aria-hidden="true">
      {!(published && preview.isPending) && <ScreenOff size={24} />}
    </div>
  );
}

function Status({ display, now }: { display: SignageDisplay; now: number }) {
  if (display.status === 'online')
    return (
      <p className="sg-status-line sg-status-line--online">
        <CheckmarkFilled aria-hidden="true" />
        Online
      </p>
    );
  if (display.status === 'revoked')
    return (
      <p className="sg-status-line">
        <ScreenOff aria-hidden="true" />
        Revoked
      </p>
    );
  return (
    <p className="sg-status-line sg-status-line--offline">
      <ErrorFilled aria-hidden="true" />
      <span>
        Offline
        <span className="sg-secondary">
          {display.lastHeartbeatAt ? ` last seen ${relativeTime(display.lastHeartbeatAt, now)}` : ' never seen'}
        </span>
      </span>
    </p>
  );
}

/** What the display reported it plays (heartbeat), with names; a rule is spelled out from the display's rule list. */
function NowShowing({ display }: { display: SignageDisplay }) {
  const scenes = useQuery(scenesQuery());
  const names = useRuleNames();
  const byRule = display.currentRule !== null && display.currentRule !== DEFAULT_RULE_ID;
  const rules = useQuery(rulesQuery(display.id, byRule));
  if (display.status === 'revoked') return null;
  if (display.currentRule === null && display.currentSceneId === null)
    return <p className="sg-secondary">{display.lastHeartbeatAt ? 'Nothing reported' : 'Waiting for the player'}</p>;
  const scene = scenes.data?.items.find((item) => item.id === display.currentSceneId);
  const index = byRule ? (rules.data?.items.findIndex((item) => item.id === display.currentRule) ?? -1) : -1;
  const rule = index >= 0 ? rules.data?.items[index] : undefined;
  let reason = 'Rule';
  if (!byRule) reason = 'Default scenes';
  else if (rule) reason = `Rule ${index + 1}: ${describeCondition(toPlaybackRule(rule), names)}`;
  let name = '—';
  if (scene) name = scene.name;
  else if (display.currentSceneId && scenes.isSuccess) name = 'Scene removed';
  return (
    <div className="sg-card__showing">
      <p>
        <span className="sg-secondary">{display.status === 'online' ? 'Shows ' : 'Last showed '}</span>
        <span>{name}</span>
      </p>
      <p className="sg-secondary sg-card__reason" title={reason}>
        {reason}
      </p>
    </div>
  );
}

export function DisplayCard({
  display,
  now,
  canManage,
  onRename,
  onDelete,
}: {
  display: SignageDisplay;
  now: number;
  canManage: boolean;
  onRename: () => void;
  onDelete: () => void;
}) {
  const changes = display.pendingChanges.length;
  return (
    <ScreenCard
      name={display.name}
      to={signagePaths.display(display.id)}
      aspectRatio={display.aspectRatio}
      picture={<DisplayPicture display={display} now={now} />}
      menu={
        canManage && (
          <OverflowMenu
            size="sm"
            flipped
            aria-label={`Actions for ${display.name}`}
            iconDescription={`Actions for ${display.name}`}
          >
            <OverflowMenuItem itemText="Rename" onClick={onRename} />
            <OverflowMenuItem itemText="Delete" isDelete hasDivider onClick={onDelete} />
          </OverflowMenu>
        )
      }
    >
      <p className="sg-secondary">{[aspectLabel(display.aspectRatio), display.location].filter(Boolean).join(' · ')}</p>
      <Status display={display} now={now} />
      <NowShowing display={display} />
      {display.status !== 'revoked' && (display.publishedRevision === null || changes > 0) && (
        <Tag type="warm-gray" size="md" className="sg-card__tag">
          {display.publishedRevision === null ? 'Not published' : pluralize(changes, 'unpublished change')}
        </Tag>
      )}
    </ScreenCard>
  );
}
