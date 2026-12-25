/* POKÉ ALERT Web Push service worker. Keep this file at the site root for root scope. */
const ALLOWED_HOSTS = new Set([
  'pokemoncard.co.kr',
  'www.pokemoncard.co.kr',
  'pokemonkorea.co.kr',
  'www.pokemonkorea.co.kr',
]);

function safeTarget(value) {
  try {
    const url = new URL(value || '/', self.location.origin);
    if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) {
      return self.location.origin + '/';
    }
    return url.href;
  } catch {
    return self.location.origin + '/';
  }
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: '새로운 포켓몬 카드 소식이 도착했어요.' };
  }

  const title = typeof payload.title === 'string' && payload.title.length <= 80
    ? payload.title : 'POKÉ ALERT';
  const body = typeof payload.body === 'string' && payload.body.length <= 240
    ? payload.body : '새로운 포켓몬 카드 소식을 확인해 보세요.';
  const announcementId = typeof payload.announcementId === 'string'
    ? payload.announcementId.slice(0, 80) : 'latest';

  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag: 'poke-alert-' + announcementId,
    renotify: false,
    data: { url: safeTarget(payload.url) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = safeTarget(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.focus();
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
