// 网页版的 Service Worker：只管通知。安卓的 Chrome 不让页面直接弹通知，要从这里弹；点了回到开着的 Sofy，没开着就打开一个。
// 不缓存页面、不拦请求（没有 fetch 处理），以后网页推送也在这里收。

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) return open.focus();
      return self.clients.openWindow("/");
    })(),
  );
});
