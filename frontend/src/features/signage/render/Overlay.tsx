import type { SignagePlayerRuleNotice } from '../../../api/generated/models';
import { AnnouncementBox } from './SceneRenderer';
import type { RenderAnnouncement } from './types';

const unit = (units: number) => `calc(var(--u) * ${units})`;

/**
 * What lies over the scene: notices a notification rule put on this display, then the announcements the scene has no
 * place for (overlay.ts). Both show until they end. A rule notice is plain text and never carries media or job data.
 */
export function Overlay({
  notices = [],
  announcements,
}: {
  notices?: readonly SignagePlayerRuleNotice[];
  announcements: readonly RenderAnnouncement[];
}) {
  const by = (style: RenderAnnouncement['showAs']) => announcements.filter((item) => item.showAs === style);
  const [full, banners, cards] = [by('full'), by('banner'), by('card')];
  return (
    <>
      {full.map((item) => (
        <div key={item.id} className="sg-over sg-over--full">
          <AnnouncementBox item={item} style="full" titleSize={unit(7)} bodySize={unit(3.6)} fade />
        </div>
      ))}
      {notices.length + banners.length > 0 && (
        <div className="sg-over sg-over--top" role="status" aria-live="polite">
          {[...notices.map((notice) => ({ ...notice, templateId: null, startsAt: 0 })), ...banners].map((item) => (
            <AnnouncementBox key={item.id} item={item} style="banner" titleSize={unit(3.4)} bodySize={unit(2.6)} />
          ))}
        </div>
      )}
      {cards.length > 0 && (
        <div className="sg-over sg-over--cards">
          {cards.map((item) => (
            <AnnouncementBox key={item.id} item={item} style="card" titleSize={unit(4)} bodySize={unit(2.8)} />
          ))}
        </div>
      )}
    </>
  );
}
