self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) {}
  const title = typeof payload.title === "string" ? payload.title.slice(0, 80) : "POKÉ ALERT";
  const options = {
    body: typeof payload.body === "string" ? payload.body.slice(0, 240) : "새로운 공식 소식이 있어요.",
    icon: "/logo.png",
    badge: "/logo.png",
    tag: typeof payload.tag === "string" ? payload.tag.slice(0, 100) : "poke-alert",
    data: { url: typeof payload.url === "string" ? payload.url : "/" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(
    event.notification.data && event.notification.data.url || "/",
    self.location.origin
  );
  if (target.origin !== self.location.origin) return;
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const client of list) {
      if (new URL(client.url).origin === self.location.origin) return client.navigate(target.href).then(() => client.focus());
    }
    return clients.openWindow(target.href);
  }));
});
