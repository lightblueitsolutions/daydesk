/* Shows DayDesk's messages in this browser, also while DayDesk is closed. It does nothing else: no page goes through it. */
self.addEventListener("push", (event) => {
  let told = {};
  try {
    told = event.data.json();
  } catch {
    // A browser that gets a message has to show one.
  }
  event.waitUntil(
    self.registration.showNotification(told.title || "DayDesk", {
      body: told.body || "Open DayDesk to see what is new.",
      tag: told.tag,
      icon: "/icon.svg",
      data: { link: told.link || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { href } = new URL(event.notification.data.link, self.location.origin);
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = pages.find((page) => page.url === href);
      return open ? open.focus() : self.clients.openWindow(href);
    })(),
  );
});
