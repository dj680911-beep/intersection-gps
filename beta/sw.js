/* 路口設備紀錄（手機版）離線快取 — 和 index.html 放在同一個資料夾 */
const CACHE = 'intersection-beta-v1';
const PAGE = new URL('./', self.registration.scope).href;
const TILES = 'intersection-tiles-v1', TILE_MAX = 3000;
let tilePuts = 0;
async function trimTiles(cache) { const ks = await cache.keys(); if (ks.length > TILE_MAX) for (const k of ks.slice(0, ks.length - TILE_MAX + 300)) await cache.delete(k); }
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  // 程式本身：先用手機裡的版本（秒開、沒網路也能用），背景再抓新版存起來
  // 測試版（/beta/）有自己的 sw.js 和資料，正式版不接手它的頁面
  if (url.origin === location.origin && url.pathname.startsWith(new URL('beta/', self.registration.scope).pathname)) return;
  if (req.mode === 'navigate' && url.origin === location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(PAGE);
      const net = fetch(req, { cache: 'no-store' }).then(r => { if (r.ok) cache.put(PAGE, r.clone()); return r; });
      if (cached) { e.waitUntil(net.catch(() => {})); return cached; }
      try { return await net; } catch (err) { return new Response('<meta charset="utf-8"><p style="font:16px sans-serif;padding:20px">目前沒有網路，第一次開啟需要連上網路。</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }); }
    })());
    return;
  }
  // kani 2026-12-19 復盤⑤：國土測繪底圖瓦片存在手機（出發前預載後，到現場沒訊號也有底圖）；最多約 3000 張，超過刪最舊的
  if (url.hostname === 'wmts.nlsc.gov.tw') {
    e.respondWith(caches.open(TILES).then(async cache => {
      const hit = await cache.match(req); if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) e.waitUntil(cache.put(req, r.clone()).then(() => { if (++tilePuts % 100 === 0) return trimTiles(cache); }).catch(() => {}));
      return r;
    }));
    return;
  }
  // 匯出用的元件（/lib/ 自架程式庫，含 SRI 檢查）、字型：下載過一次就存在手機裡（網址有固定版本號，不會變）
  if (url.hostname === 'cdnjs.cloudflare.com' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com' || (url.origin === location.origin && (url.pathname.includes('/fonts/twkai/') || url.pathname.includes('/lib/')))) {
    e.respondWith(caches.open(CACHE).then(async cache => {
      const hit = await cache.match(req); if (hit) return hit;
      const r = await fetch(req); if (r.ok || r.type === 'opaque') cache.put(req, r.clone()); return r;
    }));
  }
});
