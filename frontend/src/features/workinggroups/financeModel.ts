import type {
  WorkingGroupBooking,
  WorkingGroupBudgetPeriod,
  WorkingGroupPurchase,
  WorkingGroupPurchaseStatus,
} from '../../api/generated/models';
import { toCents } from '../orders/money';

export type PurchaseBucket = 'back' | 'wanted' | 'approved' | 'running' | 'finished';

export const PURCHASE_BUCKETS: { key: PurchaseBucket; label: string }[] = [
  { key: 'back', label: 'Declined or sent back' },
  { key: 'wanted', label: 'Waiting for approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'running', label: 'Ordered or bought' },
  { key: 'finished', label: 'Finished' },
];

export function bucketOf(purchase: WorkingGroupPurchase): PurchaseBucket {
  if (purchase.form?.status === 'returned' || purchase.form?.status === 'declined') return 'back';
  if (purchase.form && purchase.form.status !== 'done') return 'running';
  switch (purchase.status) {
    case 'returned':
    case 'declined':
      return 'back';
    case 'wanted':
    case 'planned':
      return 'wanted';
    case 'approved':
      return 'approved';
    case 'ordered':
    case 'bought':
      return 'running';
    case 'received':
      return purchase.form || purchase.periodClosed ? 'finished' : 'running';
    default:
      return 'finished';
  }
}

export const PURCHASE_STATUS_LABEL: Record<WorkingGroupPurchaseStatus, string> = {
  planned: 'Planned in a project',
  wanted: 'Waiting for approval',
  returned: 'Change asked for',
  approved: 'Approved',
  declined: 'Declined',
  ordered: 'Ordered',
  bought: 'Bought',
  received: 'Arrived',
  refunded: 'Money returned',
};

export type CountsAs = 'spent' | 'reserved' | 'none';

/** Ordered, bought or booked counts as spent; approved but not paid yet as reserved. */
export function countsAs(purchase: WorkingGroupPurchase): CountsAs {
  switch (purchase.status) {
    case 'approved':
      return 'reserved';
    case 'ordered':
    case 'bought':
    case 'received':
    case 'refunded':
      return 'spent';
    default:
      return 'none';
  }
}

export const COUNTS_LABEL: Record<CountsAs, string> = {
  spent: 'Spent',
  reserved: 'Reserved',
  none: 'Not counted yet',
};

export const amountCents = (purchase: WorkingGroupPurchase) => toCents(purchase.actualTotal ?? purchase.estimatedTotal);

export type FinanceRow =
  | { kind: 'purchase'; id: string; purchase: WorkingGroupPurchase }
  | { kind: 'booking'; id: string; booking: WorkingGroupBooking };

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** Why a file may not be uploaded: only PDF and images, at most 10 MB. */
export function fileProblem(file: File | null | undefined): string | undefined {
  if (!file) return undefined;
  if (!ACCEPTED_TYPES.includes(file.type)) return 'Only PDF or images (JPEG, PNG, GIF, WebP).';
  if (file.size > MAX_FILE_BYTES) return 'At most 10 MB.';
  return undefined;
}

/** What the preview may show: a PDF as its pages, an image as such; anything else is only downloaded. */
export function previewKind(type: string): 'pdf' | 'image' | null {
  const media = type.split(';')[0].trim().toLowerCase();
  if (media === 'application/pdf') return 'pdf';
  return /^image\/(jpeg|png|gif|webp)$/.test(media) ? 'image' : null;
}
export const ACCEPTED_FILES = 'application/pdf,image/jpeg,image/png,image/gif,image/webp';

const SIGNATURES: [type: string, pattern: RegExp][] = [
  ['application/pdf', /^[^]{0,1024}%PDF-/],
  ['image/png', /^\x89PNG/],
  ['image/jpeg', /^\xff\xd8\xff/],
  ['image/gif', /^GIF8/],
  ['image/webp', /^RIFF[^]{4}WEBP/],
];

/** Downloads arrive without their type. This tells it from the first bytes; anything unknown keeps the type it has. */
export async function withFileType(blob: Blob): Promise<Blob> {
  const start = String.fromCharCode(...new Uint8Array(await blob.slice(0, 1032).arrayBuffer()));
  const type = SIGNATURES.find(([, pattern]) => pattern.test(start))?.[0];
  return type ? new Blob([blob], { type }) : blob;
}

/** The headers that carry a raw file body. The name is encoded because a header cannot hold every letter. */
export const fileHeaders = (file: File): Record<string, string> => ({
  'X-File-Name': encodeURIComponent(file.name),
  'X-File-Content-Type': file.type || 'application/octet-stream',
});

/** Newest first. */
export const sortPeriods = (periods: readonly WorkingGroupBudgetPeriod[]) =>
  [...periods].sort((a, b) => b.startsOn.localeCompare(a.startsOn));

/** A shop link the server would refuse; a bare address such as "3djake.com" is fine and becomes https. */
export function shopLinkProblem(value: string): true | string {
  const clean = value.trim();
  if (clean === '') return true;
  if (/^http:\/\//i.test(clean)) return 'Use https:// instead of http://.';
  if (clean.includes('://') && !/^https:\/\//i.test(clean))
    return 'Enter a web address such as https://shop.example/item.';
  if (/\s/.test(clean)) return 'A web address has no spaces.';
  if (clean.length > 300) return 'The link is too long.';
  return true;
}
