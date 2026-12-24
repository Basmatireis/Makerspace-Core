import { queryOptions } from '@tanstack/react-query';
import {
  getWebsiteConnection,
  getWebsiteMaterial,
  getWebsitePost,
  listWebsiteColors,
  listWebsiteDevices,
  listWebsiteImages,
  listWebsiteNotices,
  listWebsitePosts,
} from '../../api/generated/website/website';

export const websiteKeys = {
  all: ['website'] as const,
  posts: () => [...websiteKeys.all, 'posts'] as const,
  post: (id: string) => [...websiteKeys.all, 'post', id] as const,
  notices: () => [...websiteKeys.all, 'notices'] as const,
  material: () => [...websiteKeys.all, 'material'] as const,
  devices: () => [...websiteKeys.all, 'devices'] as const,
  images: () => [...websiteKeys.all, 'images'] as const,
  colors: () => [...websiteKeys.all, 'colors'] as const,
  connection: () => [...websiteKeys.all, 'connection'] as const,
};

export const postsQuery = () =>
  queryOptions({ queryKey: websiteKeys.posts(), queryFn: ({ signal }) => listWebsitePosts({ signal }) });
export const postQuery = (id: string) =>
  queryOptions({ queryKey: websiteKeys.post(id), queryFn: ({ signal }) => getWebsitePost(id, { signal }) });
export const noticesQuery = () =>
  queryOptions({ queryKey: websiteKeys.notices(), queryFn: ({ signal }) => listWebsiteNotices({ signal }) });
export const materialQuery = () =>
  queryOptions({ queryKey: websiteKeys.material(), queryFn: ({ signal }) => getWebsiteMaterial({ signal }) });
/** Every device description and the machines they may link. */
export const devicesQuery = () =>
  queryOptions({ queryKey: websiteKeys.devices(), queryFn: ({ signal }) => listWebsiteDevices({ signal }) });
export const imagesQuery = () =>
  queryOptions({ queryKey: websiteKeys.images(), queryFn: ({ signal }) => listWebsiteImages({ signal }) });
export const colorsQuery = () =>
  queryOptions({ queryKey: websiteKeys.colors(), queryFn: ({ signal }) => listWebsiteColors({ signal }) });
export const connectionQuery = () =>
  queryOptions({ queryKey: websiteKeys.connection(), queryFn: ({ signal }) => getWebsiteConnection({ signal }) });
