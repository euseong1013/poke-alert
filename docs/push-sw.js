const OFFICIAL_HOSTS = new Set([
  "pokemonkorea.co.kr",
  "www.pokemonkorea.co.kr",
  "pokemoncard.co.kr",
  "www.pokemoncard.co.kr",
]);

function safeNotificationUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !OFFICIAL_HOSTS.has(url.hostname) ||
        url.username || url.password || url.port) return self.location.origin + "/";
    return url.href;
  } catch {
    return self.location.origin + "/";
  }
}

self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title = typeof payload.title === "string" && payload.title.trim()
    ? payload.title.trim().slice(0, 80)
    : "POKÉ ALERT";
  const body = typeof payload.body === "string"
    ? payload.body.trim().slice(0, 180)
    : "새로운 포켓몬 카드 소식이 등록됐어요.";
  const url = safeNotificationUrl(payload.url);
  const tag = typeof payload.announcementId === "string" &&
    /^[a-f0-9-]{1,80}$/i.test(payload.announcementId)
    ? "poke-alert-" + payload.announcementId
    : "poke-alert-update";

  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    data: { url },
    renotify: false,
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = safeNotificationUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    try {
      await self.clients.openWindow(target);
    } catch {
      await self.clients.openWindow(self.location.origin + "/");
    }
  })());
});
