import { useEffect } from 'react';

/**
 * Ties a browser that shows push notifications to the session that just started, or ends the notifications of somebody
 * else who used it before. Browsers without the permission load nothing.
 */
export function PushDeviceSync() {
  useEffect(() => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    void import('./pushDevice').then(({ readPushDevice }) => readPushDevice()).catch(() => undefined);
  }, []);
  return null;
}
