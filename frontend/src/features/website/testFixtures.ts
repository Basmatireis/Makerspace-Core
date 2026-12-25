import { http, HttpResponse } from 'msw';
import type {
  PermissionId,
  WebsiteColor,
  WebsiteConnection,
  WebsiteDevice,
  WebsiteImage,
  WebsiteMachineChoice,
  WebsiteMaterial,
  WebsiteNotice,
  WebsitePost,
} from '../../api/generated/models';
import { currentUserFixture } from '../../test/fixtures';
import { server } from '../../test/server';

export const ids = {
  post: '0192f6f8-743e-7c77-a349-cd07c3e8b111',
  purple: '0192f6f8-743e-7c77-a349-cd07c3e8b121',
  image: '0192f6f8-743e-7c77-a349-cd07c3e8b131',
  notice: '0192f6f8-743e-7c77-a349-cd07c3e8b141',
  group: '0192f6f8-743e-7c77-a349-cd07c3e8b151',
  variant: '0192f6f8-743e-7c77-a349-cd07c3e8b152',
  type: '0192f6f8-743e-7c77-a349-cd07c3e8b161',
  black: '0192f6f8-743e-7c77-a349-cd07c3e8b171',
  red: '0192f6f8-743e-7c77-a349-cd07c3e8b172',
  device: '0192f6f8-743e-7c77-a349-cd07c3e8b181',
  machine: '0192f6f8-743e-7c77-a349-cd07c3e8b191',
};
const stamp = '2026-10-19T08:00:00Z';

export const postFixture = (patch: Partial<WebsitePost> = {}): WebsitePost => ({
  id: ids.post,
  slug: 'neuer-drucker',
  title: { de: 'Neuer Drucker', en: null },
  summary: { de: 'Er ist da.', en: null },
  body: { de: 'Ab **heute** nutzbar.', en: null },
  linkLabel: null,
  linkUrl: null,
  bannerImageId: null,
  coverImageId: null,
  pattern: null,
  colorId: ids.purple,
  publishedAt: null,
  version: 3,
  createdAt: stamp,
  updatedAt: stamp,
  ...patch,
});

export const colorFixture = (patch: Partial<WebsiteColor> = {}): WebsiteColor => ({
  id: ids.purple,
  name: 'Purple',
  hex: '#be95ff',
  defaultImageId: ids.image,
  version: 1,
  ...patch,
});

export const imageFixture = (patch: Partial<WebsiteImage> = {}): WebsiteImage => ({
  id: ids.image,
  name: 'purple.jpg',
  width: 1600,
  height: 1000,
  contentType: 'image/jpeg',
  sizeBytes: 120_000,
  sha256: 'a'.repeat(64),
  alt: null,
  credit: null,
  creditUrl: null,
  license: null,
  licenseUrl: null,
  version: 1,
  createdAt: stamp,
  ...patch,
});

export const noticeFixture = (patch: Partial<WebsiteNotice> = {}): WebsiteNotice => ({
  id: ids.notice,
  title: { de: 'Weihnachtspause', en: null },
  description: { de: 'Wir sind ab 7. Jänner zurück.', en: null },
  linkLabel: null,
  linkUrl: null,
  bannerImageId: null,
  published: true,
  startsAt: '2020-01-01T00:00:00Z',
  endsAt: '2099-01-01T00:00:00Z',
  colorId: ids.purple,
  version: 1,
  ...patch,
});

export const materialFixture = (showAll: boolean): WebsiteMaterial => {
  const article = {
    materialTypeId: ids.type,
    colorHex: null,
    variant: null,
    manufacturer: 'Maker',
    shown: null,
    publicName: null,
    public: showAll,
  };
  return {
    groups: [
      {
        id: ids.group,
        slug: 'filament',
        name: { de: 'Filament', en: null },
        description: null,
        shape: 'spool',
        position: 0,
        version: 1,
      },
    ],
    types: [
      {
        id: ids.type,
        name: 'PLA',
        groupId: ids.group,
        showAll,
        publicName: null,
        variants: [{ id: ids.variant, name: 'Matte', publicName: null }],
      },
    ],
    articles: [
      { ...article, id: ids.black, name: 'PLA Schwarz', colorName: 'Schwarz', available: true },
      { ...article, id: ids.red, name: 'PLA Rot', colorName: 'Rot', available: false },
    ],
  };
};

export const deviceFixture = (patch: Partial<WebsiteDevice> = {}): WebsiteDevice => ({
  id: ids.device,
  slug: 'p1s',
  name: 'Bambu Lab P1S',
  category: { de: '3D-Druck', en: null },
  kind: { de: 'Drucker', en: null },
  summary: { de: 'Druckt.', en: null },
  specs: [],
  ideas: [],
  steps: [],
  imageId: null,
  sceneImageId: null,
  materialGroupId: ids.group,
  machineIds: [ids.machine],
  published: false,
  showLive: false,
  onStartPage: false,
  position: 0,
  version: 2,
  ...patch,
});

export const connectionFixture = (patch: Partial<WebsiteConnection> = {}): WebsiteConnection => ({
  address: 'https://www.example.org',
  keyCreatedAt: stamp,
  version: 2,
  ...patch,
});

export function mockWebsite(
  permissions: PermissionId[],
  content: {
    posts?: WebsitePost[];
    notices?: WebsiteNotice[];
    material?: WebsiteMaterial;
    devices?: WebsiteDevice[];
    machines?: WebsiteMachineChoice[];
  } = {},
) {
  const posts = content.posts ?? [postFixture()];
  server.use(
    http.get('*/api/v1/auth/me', () => HttpResponse.json(currentUserFixture(permissions))),
    http.get('*/api/v1/website/posts', () => HttpResponse.json({ items: posts })),
    http.get('*/api/v1/website/posts/:id', ({ params }) => {
      const post = posts.find((item) => item.id === params.id);
      return post
        ? HttpResponse.json(post)
        : HttpResponse.json({ code: 'not_found', message: 'Not found' }, { status: 404 });
    }),
    http.get('*/api/v1/website/notices', () => HttpResponse.json({ items: content.notices ?? [noticeFixture()] })),
    http.get('*/api/v1/website/colors', () => HttpResponse.json({ items: [colorFixture()] })),
    http.get('*/api/v1/website/images', () => HttpResponse.json({ items: [imageFixture()] })),
    http.get('*/api/v1/website/material', () => HttpResponse.json(content.material ?? materialFixture(true))),
    http.get('*/api/v1/website/devices', () =>
      HttpResponse.json({
        items: content.devices ?? [deviceFixture()],
        machines: content.machines ?? [{ id: ids.machine, name: 'P1S links' }],
      }),
    ),
  );
}
