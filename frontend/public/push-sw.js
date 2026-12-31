// Shows push notifications of the staff application while it is closed. It has no fetch handler: the application itself
// never runs from here. Safari shows the same messages by itself (declarative web push), the other browsers through this
// file. The backend builds the messages in backend/internal/push/delivery.go.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let notification = {};
  try {
    notification = event.data.json().notification ?? {};
  } catch {
    // Browsers withdraw the permission from pages that receive a message and show nothing.
  }
  event.waitUntil(
    self.registration.showNotification(notification.title || 'New notification', {
      body: notification.body,
      icon: '/api/v1/public/branding/app-icon',
      data: { navigate: notification.navigate },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // A window of its own: the one that is open may hold unsaved work.
  event.waitUntil(self.clients.openWindow(event.notification.data?.navigate || '/dashboard'));
});
