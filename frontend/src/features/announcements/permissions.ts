import type { PermissionId } from '../../api/generated/models';

/** Who gets the page: everybody who may see one of its places. The server decides place by place. */
export const ANNOUNCEMENT_PERMISSIONS: readonly PermissionId[] = [
  'website.read',
  'website.manage',
  'signage.read',
  'signage.override',
  'notifications.send',
];
