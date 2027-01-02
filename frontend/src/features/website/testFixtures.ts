import { http, HttpResponse } from 'msw';
import type {
  PermissionId,
  WebsiteColor,
  WebsiteConnection,
  MediaItem,
  WebsiteMachines,
  WebsitePost,
} from '../../api/generated/models';
import { currentUserFixture } from '../../test/fixtures';
import { server } from '../../test/server';

export const ids = {
  post: '0192f6f8-743e-7c77-a349-cd07c3e8b111',
  purple: '0192f6f8-743e-7c77-a349-cd07c3e8b121',
  image: '0192f6f8-743e-7c77-a349-cd07c3e8b131',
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

export const imageFixture = (patch: Partial<MediaItem> = {}): MediaItem => ({
  id: ids.image,
  folderId: null,
  kind: 'image',
  name: 'purple.jpg',
  width: 1600,
  height: 1000,
  contentType: 'image/jpeg',
  sizeBytes: 120_000,
  sha256: 'a'.repeat(64),
  caption: { de: '', en: '' },
  alt: null,
  credit: null,
  creditUrl: null,
  license: null,
  licenseUrl: null,
  version: 1,
  durationMs: null,
  createdByName: null,
  uses: [],
  createdAt: stamp,
  ...patch,
});

export const machinesFixture = (patch: Partial<WebsiteMachines> = {}): WebsiteMachines => ({
  devices: [
    { slug: 'p1s', name: { de: 'Bambu Lab P1S', en: null } },
    { slug: 'drehbank', name: { de: 'Drehbank', en: 'Lathe' } },
  ],
  machines: [],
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
    images?: MediaItem[];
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
    http.get('*/api/v1/website/colors', () => HttpResponse.json({ items: [colorFixture()] })),
    http.get('*/api/v1/media', () => HttpResponse.json({ items: content.images ?? [imageFixture()], folders: [] })),
  );
}
