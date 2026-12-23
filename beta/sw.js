/* 測試版已停用（2026-12-23）：這個檔只負責把手機裡舊的測試版快取清掉、解除自己。不動路口資料。 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  await caches.delete('intersection-beta-v1');
  await self.registration.unregister();
})()));
