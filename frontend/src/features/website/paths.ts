export const websitePaths = {
  posts: '/website/posts',
  newPost: '/website/posts/new',
  post: (id: string) => `/website/posts/${encodeURIComponent(id)}`,
  notices: '/website/notices',
  material: '/website/material',
  devices: '/website/devices',
  newDevice: '/website/devices/new',
  device: (id: string) => `/website/devices/${encodeURIComponent(id)}`,
  images: '/website/images',
  connection: '/website/connection',
} as const;
