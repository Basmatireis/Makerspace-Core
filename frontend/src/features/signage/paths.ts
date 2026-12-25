export const signagePaths = {
  displays: '/signage',
  announcements: '/announcements',
  display: (id: string) => `/signage/displays/${encodeURIComponent(id)}`,
  group: (id: string) => `/signage/groups/${encodeURIComponent(id)}`,
  /** The separate player app (phase 3); displays open this address to pair. */
  player: '/player/',
  content: '/signage/content',
  scene: (id: string) => `/signage/scenes/${encodeURIComponent(id)}`,
  media: '/signage/media',
} as const;
