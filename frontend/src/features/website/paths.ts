export const websitePaths = {
  posts: '/website/posts',
  newPost: '/website/posts/new',
  post: (id: string) => `/website/posts/${encodeURIComponent(id)}`,
} as const;
