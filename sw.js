/* 路口設備紀錄（手機版）離線快取 — 和 index.html 放在同一個資料夾 */
const CACHE = 'intersection-v1';
const PAGE = new URL('./', self.registration.scope).href;
const TILES = 'intersection-tiles-v1', TILE_MAX = 3000;
const REFS = 'intersection-refpts-v1', REF_MAX = 400;
let tilePuts = 0;
async function trim(cache, max, extra) { const ks = await cache.keys(); if (ks.length > max) for (const k of ks.slice(0, ks.length - max + extra)) await cache.delete(k); }
// kani 2026-12-25 檢查改良：只存真正的程式頁，而且不讓較舊的版本蓋掉較新的（GitHub 剛發布時，不同伺服器可能還給舊版）
const verOf = t => { const m = /const APP_VER="(\d+)"/.exec(t); return m ? +m[1] : 0; };
async function savePage(cache, r) {
  const v = verOf(await r.clone().text()); if (!v) return;
  const old = await cache.match(PAGE); if (old && verOf(await old.text()) > v) return;
  await cache.put(PAGE, r);
}
self.addEventListener('install', e => {   // 第一次開啟就把程式存起來，之後沒網路也能開
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(async c => { const r = await fetch(PAGE, { cache: 'no-store' }); if (r.ok) await savePage(c, r); }).catch(() => {}));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  // 程式本身：先用手機裡的版本（秒開、沒網路也能用），背景再抓新版存起來
  // 測試版（/beta/）有自己的 sw.js 和資料，正式版不接手它的頁面
  if (url.origin === location.origin && url.pathname.startsWith(new URL('beta/', self.registration.scope).pathname)) return;
  if (req.mode === 'navigate' && url.origin === location.origin) {
    const root = new URL(PAGE).pathname; if (url.pathname !== root && url.pathname !== root + 'index.html') return;   // 其他頁面照瀏覽器原本的方式開
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(PAGE);
      const net = fetch(req, { cache: 'no-store' }).then(r => { if (r.ok) e.waitUntil(savePage(cache, r.clone()).catch(() => {})); return r; });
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
      if (r.ok) e.waitUntil(cache.put(req, r.clone()).then(() => { if (++tilePuts % 100 === 0) return trim(cache, TILE_MAX, 300); }).catch(() => {}));
      return r;
    }));
    return;
  }
  // kani 2026-12-25 檢查改良：桿子參考點有網路時抓最新的並存起來，沒網路（或 4 秒沒回應）用存著的
  if (url.origin === location.origin && url.pathname.includes('/refpts/')) {
    e.respondWith(caches.open(REFS).then(async cache => {
      const hit = await cache.match(req);
      const net = fetch(req).then(async r => { if (r.ok) { await cache.put(req, r.clone()); await trim(cache, REF_MAX, 40); } return r; });
      if (!hit) return net;
      e.waitUntil(net.catch(() => {}));
      return Promise.race([net.then(r => r.ok ? r : hit, () => hit), new Promise(ok => setTimeout(() => ok(hit), 4000))]);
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
