// Shows push messages while the website is closed. It keeps no data and does not touch the pages of the website.
// The API never puts a medicine, a code or an address in a push message.

async function show({ notification = {}, data = {} }) {
  const { title = 'PharmaChoice', body = '' } = notification;
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // An open page in front already shows the message itself.
  if (pages.some((page) => page.visibilityState === 'visible')) return;
  // The same message from two open tabs replaces itself, because it has the same tag.
  await self.registration.showNotification(title, { body, icon: '/icon-192.png', tag: `${title} ${body}`, data: { link: data.link ?? '/' } });
}

self.addEventListener('push', (event) => event.waitUntil(show(event.data?.json() ?? {})));
// Test mode: an open page of this website hands the message over, because no push service is connected.
self.addEventListener('message', (event) => {
  if (event.data?.testPush) event.waitUntil(show(event.data.testPush));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.link ?? '/', self.location.origin);
  if (target.origin !== self.location.origin) return; // never opens another website
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (pages) => {
      const page = pages[0];
      if (!page) return self.clients.openWindow(target.href);
      await page.focus();
      page.postMessage({ open: target.pathname + target.search });
      return undefined;
    }),
  );
});
