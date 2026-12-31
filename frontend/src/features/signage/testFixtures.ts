import { http, HttpResponse } from 'msw';
import type {
  PermissionId,
  SignageAnnouncement,
  SignageAnnouncementTemplate,
  MediaFolder,
  MediaItem,
  SignageCalendar,
  SignageDisplay,
  SignageDisplayGroup,
  SignageDisplayPreview,
  SignageMachine,
  SignageNoticeSelection,
  SignageNotificationRule,
  SignageBlock,
  SignageBlockStyle,
  SignageRule,
  SignageScene,
  SignageWidget,
} from '../../api/generated/models';
import { currentUserFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { defaultBlockStyle } from './widgets';

export const ids = {
  scene: '0192f6f8-743e-7c77-a349-cd07c3e8a111',
  scene2: '0192f6f8-743e-7c77-a349-cd07c3e8a112',
  template: '0192f6f8-743e-7c77-a349-cd07c3e8a131',
  folder: '0192f6f8-743e-7c77-a349-cd07c3e8a1f0',
  asset: '0192f6f8-743e-7c77-a349-cd07c3e8a141',
  video: '0192f6f8-743e-7c77-a349-cd07c3e8a142',
  display: '0192f6f8-743e-7c77-a349-cd07c3e8a151',
  announcement: '0192f6f8-743e-7c77-a349-cd07c3e8a161',
  group: '0192f6f8-743e-7c77-a349-cd07c3e8a1b1',
  rule: '0192f6f8-743e-7c77-a349-cd07c3e8a171',
  rule2: '0192f6f8-743e-7c77-a349-cd07c3e8a172',
  machine: '0192f6f8-743e-7c77-a349-cd07c3e8a181',
};
const stamp = '2026-10-19T08:00:00Z';

/** A visible, unlocked block with the default style of its widget (patched by `style`). */
export const blockFixture = (
  id: string,
  rect: Pick<SignageBlock, 'x' | 'y' | 'w' | 'h'>,
  widget: SignageWidget,
  style: Partial<SignageBlockStyle> = {},
): SignageBlock => ({
  id,
  name: id,
  ...rect,
  hidden: false,
  locked: false,
  widget,
  style: { ...defaultBlockStyle(widget.type), ...style },
});

export const sceneFixture = (overrides: Partial<SignageScene> = {}): SignageScene => ({
  id: ids.scene,
  name: 'Open days poster',
  aspectRatio: { width: 9, height: 16 },
  backgroundColor: '#161616',
  backgroundAssetId: null,
  backgroundFit: 'cover',
  backgroundDim: 30,
  fontFamily: 'sans',
  fontAssetId: null,
  theme: 'dark',
  blocks: [
    blockFixture(
      'header',
      { x: 0, y: 0, w: 1080, h: 384 },
      { type: 'text', text: 'Welcome', fit: false },
      {
        textSize: 76,
        align: 'center',
      },
    ),
    blockFixture(
      'main',
      { x: 0, y: 384, w: 1080, h: 1152 },
      { type: 'image', mediaId: ids.asset, fit: 'cover', dim: 0 },
    ),
    blockFixture('footer', { x: 0, y: 1536, w: 1080, h: 384 }, { type: 'empty' }),
  ],
  version: 3,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});

export const templateFixture = (overrides: Partial<SignageAnnouncementTemplate> = {}): SignageAnnouncementTemplate => ({
  id: ids.template,
  name: 'Closed',
  tone: 'warning',
  title: 'Closed today – {reason}',
  body: 'We are back {ends}.',
  bodyFormat: 'plain',
  bodyCss: '',
  color: null,
  imageAssetId: null,
  fields: [
    {
      key: 'reason',
      label: 'Reason',
      type: 'choice',
      required: true,
      defaultValue: '',
      helperText: '',
      options: ['Holiday', 'Maintenance'],
    },
  ],
  version: 4,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});

export const assetFixture = (overrides: Partial<MediaItem> = {}): MediaItem => ({
  id: ids.asset,
  folderId: null,
  kind: 'image',
  name: 'poster.png',
  width: 1080,
  height: 1920,
  durationMs: null,
  contentType: 'image/png',
  sizeBytes: 2_097_152,
  sha256: 'a'.repeat(64),
  caption: { de: '', en: '' },
  alt: null,
  credit: null,
  creditUrl: null,
  license: null,
  licenseUrl: null,
  version: 1,
  uses: [],
  createdByName: 'Ada Lovelace',
  createdAt: stamp,
  ...overrides,
});

export const folderFixture = (overrides: Partial<MediaFolder> = {}): MediaFolder => ({
  id: ids.folder,
  name: 'Open lab',
  parentId: null,
  uses: [],
  ...overrides,
});

export const announcementFixture = (overrides: Partial<SignageAnnouncement> = {}): SignageAnnouncement => ({
  id: ids.announcement,
  templateId: ids.template,
  values: { reason: 'Holiday' },
  allDisplays: true,
  displayIds: [],
  groupIds: [],
  startsAt: stamp,
  endsAt: null,
  status: 'active',
  ownLook: false,
  color: null,
  imageAssetId: null,
  rendered: {
    title: 'Closed today – Holiday',
    body: '',
    bodyFormat: 'plain',
    bodyCss: '',
    tone: 'warning',
    color: null,
    textColor: null,
    image: null,
  },
  version: 1,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});

export const displayFixture = (overrides: Partial<SignageDisplay> = {}): SignageDisplay => ({
  id: ids.display,
  managedDeviceId: '0192f6f8-743e-7c77-a349-cd07c3e8a191',
  groupId: null,
  name: 'Entrance window',
  location: 'Ground floor',
  aspectRatio: { width: 9, height: 16 },
  visibleFromOutside: true,
  allowCameraOutside: false,
  defaultScenes: [{ sceneId: ids.scene, seconds: 20, transition: 'fade' }],
  status: 'online',
  revokedAt: null,
  lastHeartbeatAt: new Date().toISOString(),
  publishedRevision: 2,
  publishedAt: stamp,
  pendingChanges: [],
  reportedRevision: 2,
  currentRule: 'default',
  currentSceneId: ids.scene,
  playerVersion: '1.0.0',
  cacheUsedBytes: 1_073_741_824,
  cacheQuotaBytes: 8_589_934_592,
  errors: [],
  version: 5,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});

export const groupFixture = (overrides: Partial<SignageDisplayGroup> = {}): SignageDisplayGroup => ({
  id: ids.group,
  name: 'Hallway screens',
  aspectRatio: { width: 9, height: 16 },
  defaultScenes: [{ sceneId: ids.scene, seconds: 20, transition: 'fade' }],
  displayIds: [],
  pendingChanges: [],
  version: 4,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});

export const ruleFixture = (overrides: Partial<SignageRule> = {}): SignageRule => ({
  id: ids.rule,
  position: 0,
  enabled: true,
  conditionKind: 'time_window',
  weekdays: [1, 2, 3, 4, 5],
  timeFrom: '08:00',
  timeTo: '10:00',
  machineIds: [],
  machineMatch: null,
  announcementTemplateIds: [],
  scenes: [{ sceneId: ids.scene, seconds: 10, transition: 'cut' }],
  minSeconds: 20,
  multiMode: 'split',
  alternateSeconds: 10,
  ...overrides,
});

/** A preview whose publication plays the default scenes (one scene) unless a rule matches. */
export const previewFixture = (overrides: Partial<SignageDisplayPreview> = {}): SignageDisplayPreview => ({
  manifest: {
    revision: 2,
    display: { aspectRatio: { width: 9, height: 16 }, visibleFromOutside: true },
    rules: [],
    manifestVersion: 4,
    defaultScenes: [{ sceneId: ids.scene, seconds: 20, transition: 'fade' }],
    scenes: [{ ...sceneFixture(), version: 3 }],
    assets: [],
  },
  live: {
    serverTime: stamp,
    revision: 2,
    machines: [],
    announcements: [],
    openDays: [],
    events: [],
    calendar: null,
    timelapses: null,
    streams: [],
  },
  ...overrides,
});

type Content = {
  groups?: SignageDisplayGroup[];
  groupRules?: SignageRule[];
  displays?: SignageDisplay[];
  rules?: SignageRule[];
  preview?: SignageDisplayPreview;
  scenes?: SignageScene[];
  templates?: SignageAnnouncementTemplate[];
  assets?: MediaItem[];
  folders?: MediaFolder[];
  announcements?: SignageAnnouncement[];
  machines?: SignageMachine[];
  calendar?: SignageCalendar;
  /** Rules a display or group can choose to show, and the choice per display or group id (nothing by default). */
  noticeRules?: SignageNotificationRule[];
  notices?: Record<string, SignageNoticeSelection>;
};

/** Signed-in user plus read endpoints for the content screens. Individual tests add writes with `server.use`. */
export function mockSignage(permissions: PermissionId[], content: Content = {}) {
  const {
    scenes = [sceneFixture()],
    templates = [templateFixture()],
    assets = [assetFixture()],
    folders = [],
    announcements = [],
    machines = [],
    displays = [],
    groups = [],
    rules = [],
    groupRules = [],
    preview = previewFixture(),
    calendar = { openDays: [], events: [], calendar: null },
    noticeRules = [],
    notices = {},
  } = content;
  const noticesOf = ({ params }: { params: Record<string, unknown> }) =>
    HttpResponse.json(notices[String(params.id)] ?? { allRules: false, ruleIds: [] });
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/signage/scenes', () => HttpResponse.json({ items: scenes })),
    http.get('*/api/v1/signage/scenes/:id', ({ params }) => {
      const scene = scenes.find((item) => item.id === params.id);
      return scene
        ? HttpResponse.json(scene)
        : HttpResponse.json({ code: 'not_found', message: 'Not found' }, { status: 404 });
    }),
    http.get('*/api/v1/signage/announcement-templates', () => HttpResponse.json({ items: templates })),
    http.get('*/api/v1/signage/announcements', () => HttpResponse.json({ items: announcements })),
    http.get('*/api/v1/signage/machines', () => HttpResponse.json({ items: machines })),
    http.get('*/api/v1/signage/calendar', () => HttpResponse.json(calendar)),
    http.get('*/api/v1/signage/displays', () => HttpResponse.json({ items: displays })),
    http.get('*/api/v1/signage/displays/:id', ({ params }) => {
      const display = displays.find((item) => item.id === params.id);
      return display
        ? HttpResponse.json(display)
        : HttpResponse.json({ code: 'not_found', message: 'Not found' }, { status: 404 });
    }),
    http.get('*/api/v1/signage/displays/:id/rules', () =>
      HttpResponse.json({ items: rules, ownerVersion: displays[0]?.version ?? 1 }),
    ),
    http.get('*/api/v1/signage/groups', () => HttpResponse.json({ items: groups })),
    http.get('*/api/v1/signage/groups/:id', ({ params }) => {
      const group = groups.find((item) => item.id === params.id);
      return group
        ? HttpResponse.json(group)
        : HttpResponse.json({ code: 'not_found', message: 'Not found' }, { status: 404 });
    }),
    http.get('*/api/v1/signage/groups/:id/rules', ({ params }) =>
      HttpResponse.json({
        items: groupRules,
        ownerVersion: groups.find((item) => item.id === params.id)?.version ?? 1,
      }),
    ),
    http.get('*/api/v1/signage/notification-rules', () => HttpResponse.json({ items: noticeRules })),
    http.get('*/api/v1/signage/displays/:id/notices', noticesOf),
    http.get('*/api/v1/signage/groups/:id/notices', noticesOf),
    http.get('*/api/v1/signage/groups/:id/preview', () => HttpResponse.json(preview)),
    http.get('*/api/v1/signage/displays/:id/preview', () => HttpResponse.json(preview)),
    http.get('*/api/v1/media', () => HttpResponse.json({ items: assets, folders })),
    http.get('*/api/v1/media/:id/content', () => new HttpResponse(null, { status: 404 })),
  );
}
