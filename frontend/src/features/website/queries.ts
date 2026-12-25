import { queryOptions } from '@tanstack/react-query';
import {
  getWebsiteConnection,
  getWebsiteMachines,
  getWebsiteMaterial,
  getWebsitePost,
  listWebsiteColors,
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
  machines: () => [...websiteKeys.all, 'machines'] as const,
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
/** The devices of the website and the machines whose state they show. */
export const machinesQuery = () =>
  queryOptions({ queryKey: websiteKeys.machines(), queryFn: ({ signal }) => getWebsiteMachines({ signal }) });
export const imagesQuery = () =>
  queryOptions({ queryKey: websiteKeys.images(), queryFn: ({ signal }) => listWebsiteImages({ signal }) });
export const colorsQuery = () =>
  queryOptions({ queryKey: websiteKeys.colors(), queryFn: ({ signal }) => listWebsiteColors({ signal }) });
export const connectionQuery = () =>
  queryOptions({ queryKey: websiteKeys.connection(), queryFn: ({ signal }) => getWebsiteConnection({ signal }) });
