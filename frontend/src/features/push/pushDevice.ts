import {
  disablePush,
  enablePush,
  getPushSetup,
  syncPush,
} from '../../api/generated/notification-rules/notification-rules';
import { base64UrlToBuffer } from '../auth/mfa/webauthn';

const workerFile = '/push-sw.js';

/** Whether this browser shows push notifications, or what is in the way. */
export type PushSupport = 'supported' | 'needs-home-screen' | 'unsupported';

export function pushSupport(): PushSupport {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'supported';
  // iPhones and iPads offer it only to a page opened from the Home Screen. An iPad says it is a Mac.
  const appleMobile =
    /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && 'ontouchend' in document);
  return appleMobile ? 'needs-home-screen' : 'unsupported';
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Whether this browser shows the signed-in person's push notifications. Ends those of somebody who used it before. */
export async function readPushDevice(): Promise<{ enabled: boolean }> {
  if (pushSupport() !== 'supported') return { enabled: false };
  const subscription = await currentSubscription();
  if (!subscription) return { enabled: false };
  const { enabled } = await syncPush({ endpoint: subscription.endpoint });
  if (!enabled) await subscription.unsubscribe();
  return { enabled };
}

export class PushBlockedError extends Error {}

/** Asks for the permission, which browsers only allow right after a click, and subscribes this browser. */
export async function enablePushDevice(): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') throw new PushBlockedError();
  const { publicKey } = await getPushSetup();
  await navigator.serviceWorker.register(workerFile);
  const { pushManager } = await navigator.serviceWorker.ready;
  // One made for another key would refuse the new key.
  await (await pushManager.getSubscription())?.unsubscribe();
  const subscription = await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToBuffer(publicKey),
  });
  const { keys } = subscription.toJSON();
  try {
    await enablePush({ endpoint: subscription.endpoint, p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '' });
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
}

export async function disablePushDevice(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await disablePush({ endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
