import type { WebsiteImage } from '../../api/generated/models';
import {
  deleteWebsiteImage,
  getDownloadWebsiteImageUrl,
  getUploadWebsiteImageUrl,
} from '../../api/generated/website/website';
import { apiFetch } from '../../api/http-client';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_LIMIT = 20 << 20;

/** Preview address for signed-in staff. The bytes behind an id never change. */
export const imageUrl = (id: string) => getDownloadWebsiteImageUrl(id);

/** Why a file cannot be uploaded, or null. Mirrors the server's limits. */
export function validateImage(file: Pick<File, 'type' | 'size'>): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return 'Use a JPG, PNG or WebP image.';
  return file.size > IMAGE_LIMIT ? 'Images are limited to 20 MB.' : null;
}

/** Sends the raw bytes with the name and type as headers, which the generated client cannot set per file. */
export function uploadImageFile(file: File): Promise<WebsiteImage> {
  const problem = validateImage(file);
  if (problem) return Promise.reject(new Error(problem));
  // Header values are ASCII only, so the name travels percent-encoded.
  const name = Array.from(file.name.replace(/\p{Cc}/gu, ''))
    .slice(0, 150)
    .join('');
  return apiFetch<WebsiteImage>(getUploadWebsiteImageUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(name || 'image'),
      'X-File-Content-Type': file.type,
    },
    body: file,
  });
}

/** Deletes pictures nothing shows any more. The server keeps those that something else still uses. */
export const discardImages = (ids: readonly string[]) =>
  Promise.allSettled([...new Set(ids)].map((id) => deleteWebsiteImage(id)));
