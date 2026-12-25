// kani 2026-12-23 資安復盤⑱：手機畫面自動測試（虛構資料、外部服務全部擋掉）。執行：node --test tests/app.test.js
// 需要 playwright 與 Chrome
const { test, before, after } = require('node:test'), A = require('node:assert/strict'), fs = require('fs'), http = require('http'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'), gasMock = require('./gas-mock');
const ROOT = path.join(__dirname, '..'), HTML = path.resolve(process.env.APP_HTML || path.join(ROOT, 'index.html'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const GAS = 'https://script.google.com/macros/s/DEMO/exec', TOKEN = gasMock.TOKEN;
let srv, browser, base;
before(async () => {
  srv = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]), f = p === '/' ? HTML : path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, r)); base = 'http://localhost:' + srv.address().port + '/';
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : { channel: 'chrome' });
});
after(async () => { await browser.close(); srv.close(); });

const sites = (n, dev = 4) => Array.from({ length: n }, (_, i) => ({ id: 'demo' + i, name: '示範路' + i + '號口', district: '示範區', village: '測試里', dept: '示範分局/示範所', boxNo: 'DEMO-' + i, surveyor: '測試員', address: '示範路' + i + '號', lat: 25 + i * 0.002, lng: 121.5, surveyDate: '2026-12-01', createdAt: 1e12 + i, updatedAt: 1e12 + i,
  devices: Array.from({ length: dev }, (_, k) => ({ id: 'demo' + i + 'd' + k, type: ['box', 'cam', 'ifbox', 'cam'][k % 4], kind: '全景', corner: 'NE', pole: 'P' + k, place: '示範' + k, lat: 25 + i * 0.002 + k * 1e-4, lng: 121.5 })) }));

async function open(list, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), log = { err: [], csp: [], up: [] };
  await ctx.route(u => u.hostname !== 'localhost', async rt => {
    const u = new URL(rt.request().url()), cors = { 'access-control-allow-origin': '*' };
    if (u.hostname.endsWith('github.io')) { const f = path.join(ROOT, u.pathname.replace('/intersection-gps', '')); return fs.existsSync(f) ? rt.fulfill({ path: f, headers: { ...cors, 'content-type': MIME[path.extname(f)] || 'application/octet-stream' } }) : rt.fulfill({ status: 404, headers: cors }); }
    if (u.hostname === 'script.google.com' && opt.gas) { const p = JSON.parse(rt.request().postData() || '{}'); if (p.upload) log.up.push(p.upload.files.map(f => f.name)); const a = opt.gas(p); return a === 'abort' ? rt.abort() : rt.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(a) }); }
    return rt.abort();
  });
  const page = async () => {
    const p = await ctx.newPage(); p.on('pageerror', e => log.err.push(String(e))); p.on('console', m => { if (/Content Security Policy/.test(m.text())) log.csp.push(m.text()); });
    await p.goto(base); return p;
  };
  const p = await page();
  await p.evaluate(async ([l, gas, url, token]) => { state.sites = l.map(normalize); lsSave(); await new Promise(r => setTimeout(r, 300)); if (gas) gasPut({ url, token, pending: {} }); }, [list, !!opt.gas, GAS, TOKEN]);
  await p.reload(); await p.waitForFunction(n => state.sites.length === n, list.length);
  return { ctx, p, page, log, close: () => ctx.close() };
}
const edit = (p, id, note) => p.evaluate(async ([id, note]) => { openSite(id); state.draft.note = note; state.dirty = true; await flushSave(); }, [id, note]);
const imp = (p, list) => p.evaluate(l => { window.__imp = importBackup(new File([typeof l === 'string' ? l : JSON.stringify({ sites: l })], 'b.json')); return Promise.race([window.__imp, new Promise(r => setTimeout(r, 500))]); }, list);
const wait = ms => new Promise(r => setTimeout(r, ms));

test('兩個分頁同時編輯：新增、修改、刪除都會合併，不互相蓋掉', async () => {
  const s = await open(sites(4)), a = s.p, b = await s.page(); await b.waitForFunction(() => state.sites.length === 4);
  await b.waitForFunction(() => /另一個分頁/.test($('#toast').textContent));
  await a.evaluate(async () => { newSite(); state.draft.name = 'A新增'; state.dirty = true; await flushSave(); });
  await edit(b, 'demo0', 'B改'); await edit(a, 'demo1', 'A改'); await a.evaluate(() => deleteSite('demo2')); await wait(500);
  await b.evaluate(() => deleteSite('demo3')); await wait(500);
  for (const p of [a, b]) {
    const live = await p.evaluate(() => state.sites.map(x => x.name + '|' + x.note).sort()); await p.reload(); await wait(600);
    const disk = await p.evaluate(() => state.sites.map(x => x.name + '|' + x.note).sort());
    A.deepEqual(live, ['A新增|', '示範路0號口|B改', '示範路1號口|A改']); A.deepEqual(disk, live);
  }
  await s.close();
});

test('分頁通知收不到、手機小容量區也滿了，仍然會合併', async () => {
  const s = await open(sites(2)), a = s.p; await a.evaluate(() => { tabBus && tabBus.close(); tabBus = null; });
  const b = await s.page(); await b.waitForFunction(() => state.sites.length === 2);
  for (const p of [a, b]) await p.evaluate(() => { tabBus && tabBus.close(); tabBus = null; const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === LS_KEY) throw new Error('QuotaExceeded'); return o.call(this, k, v); }; });
  await edit(a, 'demo0', 'A改'); await wait(300); await edit(b, 'demo1', 'B改'); await wait(300);
  await b.reload(); await wait(600); A.deepEqual(await b.evaluate(() => state.sites.map(x => x.note)), ['A改', 'B改']);
  await s.close();
});

test('開啟時讀不到大容量儲存區，存檔也不會蓋掉原本的路口；照片不會被清掉', async () => {
  const s = await open(sites(3)), p = s.p;
  await p.evaluate(async () => { state.sites[0].devices[0].photos = ['ph_demo1']; state.sites[0].updatedAt = Date.now(); await photoPut('ph_demo1', new Blob(['x'])); lsSave(); await new Promise(r => setTimeout(r, 300)); localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_T_KEY); });
  const r = await p.evaluate(async () => {
    const real = idbTx; idbTx = () => Promise.reject(new Error('壞了')); state.sites = (await localSites()).map(normalize); const empty = state.sites.length;
    lsPut(LS_KEY + '-orph', { ph_demo1: 1 }); await photoGc(); const photos = (await photoKeys()).length;
    newSite(); state.draft.name = '新的'; state.dirty = true; await flushSave(); await new Promise(r => setTimeout(r, 200));
    idbTx = real; return { empty, photos };
  });
  A.deepEqual(r, { empty: 0, photos: 1 });
  await p.reload(); await wait(600); A.equal(await p.evaluate(() => state.sites.length), 4);
  await s.close();
});

test('沒人用的照片：剛出現先保留，滿一天才刪；還能復原的不刪', async () => {
  const s = await open(sites(1)), r = await s.p.evaluate(async () => {
    for (const k of ['ph_old', 'ph_new', 'ph_undo']) await photoPut(k, new Blob(['x']));
    hist.undo = ['{"photos":["ph_undo"]}']; lsPut(LS_KEY + '-orph', { ph_old: 1, ph_undo: 1 }); await photoGc(); return (await photoKeys()).sort();
  });
  A.deepEqual(r, ['ph_new', 'ph_undo']); await s.close();
});

test('匯入較舊的備份：先問，可保留／覆蓋／取消', async () => {
  for (const [btn, note, extra] of [['keep', '最新', 1], ['over', '舊', 1], ['', '最新', 0]]) {
    const s = await open(sites(1)), p = s.p; await edit(p, 'demo0', '最新');
    const old = { ...sites(1)[0], note: '舊' }, add = { ...sites(2)[1] }; await imp(p, [old, add]);
    await p.waitForSelector('#impDlg'); await p.click(`#impDlg [data-imp="${btn}"]`); await p.evaluate(() => window.__imp);
    A.deepEqual(await p.evaluate(() => [state.sites[0].note, state.sites.length, !!$('#impDlg')]), [note, 1 + extra, false]); await s.close();
  }
  const s = await open(sites(1)); await imp(s.p, [{ ...sites(1)[0], note: '較新', updatedAt: 2e12 - 1e9 > Date.now() ? Date.now() : 2e12 }]);
  A.equal(await s.p.evaluate(() => state.sites[0].note), '較新'); await s.close();
});

test('匯入壞掉的檔案：清掉有問題的部分，清單仍正常', async () => {
  const s = await open(sites(2)), p = s.p;
  for (const t of ['', 'null', '{"sites":"x"}', '[1,null,"a"]']) await imp(p, t);
  await imp(p, [{ id: 'z1', name: '甲', devices: null }, { id: 'z2', name: { a: 1 }, devices: [null, 5, { type: '不存在' }, { type: 'constructor' }, { type: 'cam', id: 'c1', pole: {} }] }, { id: '"><b>', name: '丙', devices: 'x' }]);
  await p.evaluate(() => state.sites.forEach(x => { openSite(x.id); TABS.forEach(t => setTab(Array.isArray(t) ? t[0] : t.id || t)); }));
  A.deepEqual(await p.evaluate(() => [state.sites.length, state.sites.find(x => x.id === 'z2').devices.length, state.sites.every(x => IMP_ID.test(x.id))]), [5, 1, true]);
  A.deepEqual(s.log.err, []); await s.close();
});

test('惡意備份檔不會執行程式；內容安全政策擋掉行內事件', async () => {
  const s = await open(sites(1)), p = s.p, X = '"><img src=x onerror="window.__x=1"><svg onload="window.__x=1">';
  const o = sites(1, 4)[0]; o.id = 'evil'; ['name', 'district', 'village', 'dept', 'address', 'boxNo', 'note', 'lat', 'lng', 'mapRot', 'scale', 'roadEW'].forEach(k => { o[k] = X; });
  o.devices.forEach((d, i) => { d.id = 'e' + i + X; ['pole', 'place', 'kind', 'label', 'rot', 'hdg', 'lat', 'corner', 'note'].forEach(k => { d[k] = X; }); }); o.arms = [{ bearing: X, name: X, widthM: X }];
  await imp(p, [o]);
  await p.evaluate(() => { openSite('evil'); TABS.forEach(t => { try { setTab(Array.isArray(t) ? t[0] : t.id || t); } catch (e) {} }); }); await wait(300);
  A.equal(await p.evaluate(() => !!window.__x), false);
  A.equal(await p.evaluate(async () => { const d = document.createElement('div'); d.innerHTML = '<img src=x onerror="window.__y=1">'; document.body.append(d); await new Promise(r => setTimeout(r, 200)); return !!window.__y; }), false);
  await s.close();
});

test('正常操作不會觸發安全政策；表單按 Enter 不會關掉視窗', async () => {
  const s = await open(sites(2)), p = s.p;
  await p.evaluate(() => { openSite('demo0'); TABS.forEach(t => setTab(Array.isArray(t) ? t[0] : t.id || t)); openDevDialog(state.draft.devices[1], { edit: true }); });
  const i = p.locator('dialog[open] form[data-nosubmit] input[type=text], dialog[open] form[data-nosubmit] input:not([type])').first(); await i.focus(); await i.press('Enter'); await wait(150);
  A.equal(await p.evaluate(() => !!document.querySelector('dialog[open]')), true);
  await p.evaluate(async () => { document.querySelector('dialog[open]').close(); await pngOf(state.sites[0], 72); });
  A.deepEqual(s.log.csp.filter(t => !/googleapis|gstatic/.test(t)), []); A.deepEqual(s.log.err, []); await s.close();
});

test('總表上傳：有問題的路口列出來，其他照常寫入；驗證碼錯不重試；其他錯誤間隔拉長', async () => {
  const g = gasMock(); let mode = ''; const s = await open(sites(5), { gas: p => mode ? { ok: false, version: 9, ...(mode === 'token' ? { badToken: true, error: '驗證碼不對' } : { error: '忙碌' }) } : g.post(p) }), p = s.p;
  const push = () => p.evaluate(async () => { const c = gasCfg(); state.sites.forEach(x => { c.pending[x.id] = 'up'; }); gasPut(c); await pushCloud(); clearTimeout(gasTimer); const d = gasCfg(); return { err: state.cloudErr, pend: Object.keys(d.pending).length, skip: d.skip, shown: $('#cloudStatus').hidden ? '' : $('#cloudStatus').textContent }; });
  await p.evaluate(() => { state.sites[2].devices[1].place = '字'.repeat(2100); state.sites[0].boxNo = '12-3'; state.sites[0].devices[1].pole = '0123'; });
  let r = await push(); A.equal(r.err, null); A.equal(r.pend, 0); A.deepEqual(Object.keys(r.skip), ['demo2']); A.match(r.shown, /示範路2號口/);
  A.equal(new Set(g.body().map(x => x[33])).size, 4); A.equal(g.body()[0][0], '12-3'); A.equal(g.body()[0][22], '0123');
  await p.evaluate(() => { state.sites[2].devices[1].place = '好'; }); r = await push(); A.deepEqual(r.skip, {}); A.equal(r.shown, '');
  mode = 'token'; r = await push(); A.match(r.err, /改好後/); A.equal(r.pend, 5);
  mode = 'busy'; A.match((await push()).err, /。1 分鐘後/); A.match((await push()).err, /。2 分鐘後/); A.match((await push()).err, /。4 分鐘後/);
  await s.close();
});

test('一鍵上傳：中途斷線後只補沒傳的；圖片失敗會列出且下次再傳', async () => {
  let n = 0; const s = await open(sites(30, 1), { gas: p => { if (p.upload && ++n === 2) return 'abort'; return { ok: true, version: 9, rows: 1, files: p.upload ? p.upload.files.map(() => 'https://example.com/f') : undefined }; } }), p = s.p;
  await p.evaluate(() => { preflight = async () => true; loadMap = async () => null; buildVsdx = async () => new Uint8Array(9); buildXlsx = async () => new Uint8Array(9); pngOf = async x => { if (window.__bad && x.id === 'demo3') throw new Error('壞'); return new Uint8Array(9); }; });
  const up = all => p.evaluate(async all => { await oneClickUpload(null, false, all); return { ...state.upMsg, left: upChanged().map(x => x.id) }; }, all);
  let r = await up(false); A.equal(r.ok, false); A.equal(r.left.length, 30);
  r = await up(false); A.equal(r.ok, true); A.equal(r.left.length, 0);
  A.deepEqual(s.log.up.map(x => x.length), [20, 13, 13]); A.deepEqual(s.log.up[1], s.log.up[2]);
  await p.evaluate(() => { window.__bad = 1; }); r = await up(true); A.equal(r.ok, false); A.match(r.text, /示範路3號口/); A.deepEqual(r.left, ['demo3']);
  await p.evaluate(() => { window.__bad = 0; }); r = await up(false); A.equal(r.ok, true); A.deepEqual(r.left, []);
  await s.close();
});

test('有照片又 14 天沒備份會提醒，備份後消失', async () => {
  const l = sites(1); l[0].devices[0].photos = ['ph_a']; const s = await open(l), p = s.p, show = () => p.evaluate(() => { bkRemind(); return !$('#bkMsg').hidden; });
  A.equal(await show(), false); await p.evaluate(() => lsPut(BK_KEY, { first: Date.now() - 15 * 864e5 })); A.equal(await show(), true);
  await p.click('#btnBackup'); await wait(400); A.equal(await show(), false); await s.close();
});

test('存檔兩邊都失敗時有紅字；500 個路口開啟與存檔夠快', async () => {
  const s = await open(sites(500, 8)), p = s.p, t = Date.now(); await p.reload(); await p.waitForFunction(() => state.sites.length === 500); A.ok(Date.now() - t < 15000);
  const ms = await p.evaluate(async () => { openSite('demo9'); state.draft.note = 'x'; state.dirty = true; const a = performance.now(); await flushSave(); return performance.now() - a; }); A.ok(ms < 3000, '存檔 ' + ms);
  await p.evaluate(async () => { idbTx = () => Promise.reject(new Error('x')); Storage.prototype.setItem = () => { throw new Error('滿'); }; state.draft.note = 'y'; state.dirty = true; await flushSave(); await new Promise(r => setTimeout(r, 200)); });
  A.match(await p.evaluate(() => $('#syncText').textContent), /存檔失敗/); await s.close();
});

test('測試版停用：舊網址轉到正式版，可挑選帶入路口（含照片、草圖），不蓋掉正式版也不動測試版資料', async () => {
  const s = await open(sites(2)), p = s.p;
  const b = sites(4); b[0].note = '測試版改過'; b[2].devices[0].photos = ['ph_b1']; b[3].name = '不要帶入';   // demo1 兩邊一樣 → 不列出
  const raw = JSON.stringify(b);
  await p.evaluate(async ([raw]) => {
    localStorage.setItem('intersection-beta-sites-v1', raw); localStorage.setItem('intersection-beta-sites-v1-t', '5');
    localStorage.setItem('intersection-beta-sketch-v1', JSON.stringify({ demo2: { id: 'sk_b', iw: 10, ih: 10 } }));
    await new Promise((ok, no) => { const r = indexedDB.open('intersection-beta-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onerror = no; r.onsuccess = () => { const t = r.result.transaction('p', 'readwrite'); t.objectStore('p').put(new Blob(['a']), 'ph_b1'); t.objectStore('p').put(new Blob(['b']), 'sk_b'); t.oncomplete = () => { r.result.close(); ok(); }; }; });
    lsPut(BETA_KEY, { hide: 1 });
  }, [raw]);
  await p.goto(base + 'beta/index.html'); await p.waitForURL(u => u.pathname === '/'); await p.waitForSelector('#betaMsg:not([hidden])');
  A.match(await p.textContent('#betaMsg'), /3 個路口/); await p.click('[data-beta=open]'); await p.uncheck('#betaDlg li:nth-child(3) input'); await p.click('[data-beta=go]');
  await p.waitForFunction(() => state.sites.length === 4 && !$('#betaDlg')); await wait(300);
  const r = await p.evaluate(async () => ({ names: state.sites.map(x => x.name), notes: state.sites.filter(x => x.note).map(x => x.id === 'demo0'), ph: !!(await photoGet('ph_b1')), sk: !!(await photoGet('sk_b')) && skGet('demo2').id, raw: localStorage.getItem('intersection-beta-sites-v1'), left: $('#betaMsg').textContent }));
  A.deepEqual(r.names.sort(), ['示範路0號口', '示範路0號口（測試版）', '示範路1號口', '示範路2號口']); A.deepEqual(r.notes, [false]); A.equal(r.ph, true); A.equal(r.sk, 'sk_b'); A.equal(r.raw, raw); A.match(r.left, /1 個路口/);
  await p.click('[data-beta=hide]'); await p.reload(); await wait(3500); A.equal(await p.isHidden('#betaMsg'), true); A.equal(await p.evaluate(() => state.sites.length), 4);
  A.deepEqual(s.log.err, []); await s.close();
});

test('沒用過測試版：不提示，也不會多建資料庫', async () => {
  const s = await open(sites(1)), p = s.p; await wait(3500); A.equal(await p.isHidden('#betaMsg'), true);
  A.deepEqual(await p.evaluate(async () => (await indexedDB.databases()).map(d => d.name).filter(n => /beta/.test(n))), []); await s.close();
});

test('雲端版（Claude 頁面）：讀寫共用資料庫、有手寫匯入、不連被擋的網站', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), ext = [], err = [], p = await ctx.newPage(); p.on('pageerror', e => err.push(String(e)));
  await ctx.route('**/*', rt => { const u = new URL(rt.request().url()), f = path.join(ROOT, u.pathname);   // 用別的主機名稱：Claude 頁面不會加 github.io 的安全政策
    if (u.hostname === 'cloud.test') return u.pathname === '/' ? rt.fulfill({ path: HTML, contentType: MIME['.html'] }) : fs.existsSync(f) ? rt.fulfill({ path: f, contentType: MIME[path.extname(f)] }) : rt.fulfill({ status: 404 });
    ext.push(u.href); return rt.abort(); });
  await p.addInitScript(list => {
    const db = window.__db = { sites: new Map(list.map(s => [s.id, s])) }; let cb;
    const fire = () => cb && cb({ docs: [...db.sites].map(([id, v]) => ({ id, data: () => JSON.parse(JSON.stringify(v)) })) });
    const ns = { db: { collection: c => ({ doc: id => ({ set: async v => { (db[c] = db[c] || new Map()).set(id, JSON.parse(JSON.stringify(v))); if (c === 'sites') fire(); }, get: async () => ({ exists: false }), delete: async () => { db[c].delete(id); fire(); } }), onSnapshot: f => { cb = f; setTimeout(fire, 20); } }) }, user: { id: async () => 'u1', isOwner: async () => true }, downloads: { save: async f => { window.__saved = f.filename; } } };
    window.claude = { use: async n => ns[n] || null };
  }, sites(3));
  await p.goto('http://cloud.test/'); await p.waitForFunction(() => state.store === 'db' && state.sites.length === 3);
  await p.evaluate(() => { openSite('demo1'); setTab('sketch'); });
  A.equal(await p.isVisible('#secSketch'), true);
  const cv = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 560; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 560); g.lineWidth = 3; g.strokeRect(50, 35, 700, 490); g.beginPath(); g.moveTo(330, 100); g.lineTo(330, 500); g.moveTo(420, 100); g.lineTo(420, 500); g.stroke(); return c.toDataURL('image/png').split(',')[1]; });
  await p.setInputFiles('#skFile', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(cv, 'base64') }); await p.waitForSelector('#skImg', { state: 'attached' });
  A.equal(await p.locator('[data-sk=ai]').count(), 0); A.ok(await p.locator('[data-sk=trace], [data-sk=lnedit]').count() >= 1);
  await p.evaluate(async () => { state.draft.note = '雲端'; state.dirty = true; await flushSave(); });
  A.equal(await p.evaluate(() => window.__db.sites.get('demo1').note), '雲端'); A.equal(await p.evaluate(() => window.__db.sites.size), 3);
  A.ok(await p.evaluate(async () => (await kaiFaceList()).length > 50 && (await fetch(kaiFaces[0].url)).ok));   // 標楷體跟頁面放一起
  await p.waitForTimeout(4000); A.deepEqual(ext.filter(u => !/^https:\/\/(cdn\.jsdelivr\.net\/npm|fonts\.googleapis\.com|fonts\.gstatic\.com)\//.test(u) && !/twkai\.css$/.test(u)), []);
  A.ok(ext.some(u => u.endsWith('/jszip@3.10.2/dist/jszip.min.js'))); A.deepEqual(err, []); await ctx.close();
});

/* ---------- kani 2026-12-25「檢查相關程式，找出問題並改良」（v142） ---------- */
// 假的 GPS、道路、區里、門牌：由測試決定什麼時候回來
const fake = p => p.evaluate(() => {
  window.__fix = []; gpsFix = (ok, no) => { window.__fix.push([ok, no]); };
  window.__road = []; fetchRoads = (la, lo, geom) => new Promise(r => { const f = () => { const g = (a, b) => ({ lat: +la + a, lon: +lo + b }); r({ elements: [{ type: 'way', id: 1, nodes: [1, 2, 3], geometry: [g(-1e-3, 0), g(0, 0), g(1e-3, 0)], tags: { highway: 'primary', name: '測試路' } }, { type: 'way', id: 2, nodes: [4, 2, 5], geometry: [g(0, -1e-3), g(0, 0), g(0, 1e-3)], tags: { highway: 'primary', name: '示範街' } }] }); }; f.geom = !!geom; window.__road.push(f); });
  window.__geo = []; nlscVillage = () => new Promise(r => window.__geo.push(() => r({ town: '示範區', village: '現場里', code: '10017' }))); osmAddress = async () => '示範路5號';
  window.__tick = () => new Promise(r => setTimeout(r, 60));
});
const FIX = { lat: 25.12, lng: 121.72, accuracy: 5 };

test('定位、查路型還沒完成就離開或開別的路口：結果存回原本的路口，不會不見也不會跑到別的路口', async () => {
  const s = await open(sites(2)), p = s.p; await fake(p);
  const r = await p.evaluate(async F => {
    newSite(); const id = state.draft.id; await __tick(); $('#btnBack').click(); await __tick(); openSite('demo0');
    __fix[0][0](F); await __tick(); const msg = [state.coordMsg, state.roadMsg, state.dupNear]; __road.forEach(f => f()); __geo.forEach(f => f()); await __tick();
    const n = state.sites.find(x => x.id === id), o = state.sites.find(x => x.id === 'demo0');
    return { id, msg, lat: n.lat, arms: (n.arms || []).length, name: n.name, v: n.village, addr: n.address, o: [o.lat, o.village, o.arms, state.draft.lat], html: /已自動判斷|已用 GPS/.test($('#editor').textContent) };
  }, FIX);
  A.deepEqual(r.msg, [null, null, null]); A.deepEqual([r.lat, r.arms, r.v, r.addr], [25.12, 4, '現場里', '示範路5號']); A.match(r.name, /測試路/); A.deepEqual(r.o, [25, '測試里', undefined, 25]); A.equal(r.html, false);
  await wait(300); await p.reload(); await p.waitForFunction(() => state.sites.length === 3); A.equal(await p.evaluate(id => state.sites.find(x => x.id === id).lat, r.id), 25.12);   // 真的有存進手機
  A.deepEqual(s.log.err, []); await s.close();
});

test('設備定位中就離開、按復原，或刪掉設備：定位照樣存好、不出錯', async () => {
  const s = await open(sites(2)), p = s.p; await fake(p);
  const r = await p.evaluate(async F => {
    const at = id => { const x = state.sites.find(y => y.id === id).devices[1]; return [x.lat, x.lng]; };
    openSite('demo0'); locateDevice(state.draft, state.draft.devices[1]); $('#btnBack').click(); await __tick(); openSite('demo1'); __fix[0][0](F); await __tick(); const a = at('demo0');
    state.draft.note = '一'; histTrack(); hist.t = 0; state.draft.note = '二'; histTrack(); locateDevice(state.draft, state.draft.devices[1]); histGo(-1); __fix[1][0](F); await flushSave(); const b = at('demo1');
    const d = state.draft.devices[2], n0 = state.draft.devices.length; locateDevice(state.draft, d); state.draft.devices.splice(2, 1); scheduleSave(); __fix[2][0](F); await flushSave();
    return { a, b, n: state.sites.find(y => y.id === 'demo1').devices.length - n0 };
  }, FIX);
  A.deepEqual(r, { a: [25.12, 121.72], b: [25.12, 121.72], n: -1 }); A.deepEqual(s.log.err, []); await s.close();
});

test('前一個路口還在定位時新增下一個，新的路口也會自己定位；重查路型以最後一次為準', async () => {
  const s = await open(sites(1)), p = s.p; await fake(p);
  const r = await p.evaluate(async F => {
    newSite(); const a = state.draft.id; newSite(); const b = state.draft.id, n = __fix.length; __fix[1] && __fix[1][0]({ ...F, lat: 25.2 }); __fix[0][0](F); await __tick();
    const la = id => liveSite({ id }).lat; openSite('demo0'); state.draft.lat = 25; autoRoads(state.draft); const i = __road.length; state.draft.lat = 25.05; autoRoads(state.draft); __road[i](); await __tick(); __road[i - 1](); await __tick();
    return { n, a: la(a), b: la(b), c: state.draft.center.lat };
  }, FIX);
  A.deepEqual([r.n, r.a, r.b], [2, 25.12, 25.2]); A.ok(Math.abs(r.c - 25.05) < 1e-4, '路口中心 ' + r.c); await s.close();
});

test('拍照還在處理就離開路口：照片仍掛回原本的設備', async () => {
  const s = await open(sites(2)), p = s.p;
  const r = await p.evaluate(async () => { let go; shrinkPhoto = () => new Promise(r => { go = () => r(new Blob(['x'])); }); openSite('demo0'); const w = addPhotos('demo0d1', [new Blob(['a'])]); $('#btnBack').click(); await new Promise(r => setTimeout(r, 60)); openSite('demo1'); go(); await w; return [photoIds(state.sites[0].devices[1]).length, state.sel]; });
  A.deepEqual(r, [1, 'demo1']); await s.close();
});

test('貼座標：看得懂度分秒和經緯度顛倒；地址或臺灣以外的數字會擋下來', async () => {
  const s = await open(sites(1)), r = await s.p.evaluate(() => ['25.04776, 121.51706', '121.51706, 25.04776', `25°02'51.9"N 121°31'01.4"E`, '25度2分51.9秒 121度31分1.4秒', 'https://www.google.com/maps/place/x/@25.04776,121.51706,17z', '302146.6, 2771000.5', '中山路12號3樓', '35.68, 139.76', 'https://www.google.com/maps/@35.68,139.76,17z'].map(t => { const c = parseCoords(t); return c.error ? 'x' : c.lat.toFixed(3) + ',' + c.lng.toFixed(3); }));
  A.deepEqual(r.slice(0, 5), ['25.048,121.517', '25.048,121.517', '25.048,121.517', '25.048,121.517', '25.048,121.517']); A.match(r[5], /^25\.0\d+,121\.5/); A.deepEqual(r.slice(6), ['x', 'x', 'x']); await s.close();
});

test('正在打字時定位、路型查好了：不會打斷輸入，離開欄位後畫面才更新', async () => {
  const s = await open(sites(1)), p = s.p; await fake(p);
  await p.evaluate(() => { openSite('demo0'); siteGps(state.draft); }); await p.focus('#f-name'); await p.keyboard.type('新'); await p.evaluate(async F => { __fix[0][0](F); await __tick(); __road.forEach(f => f()); await __tick(); }, FIX);
  await p.keyboard.type('名'); A.match(await p.evaluate(() => document.activeElement.id + state.draft.name), /^f-name.*新名/); A.equal(await p.evaluate(() => state.draft.lat), 25.12);
  await p.evaluate(() => document.activeElement.blur()); await wait(600); A.match(await p.evaluate(() => $('#editor').textContent), /已自動判斷/); A.deepEqual(s.log.err, []); await s.close();
});

test('手動輸入新的經緯度：圖面中心跟著換到新位置，並重查路型', async () => {
  const l = sites(1); l[0].center = { lat: 25, lng: 121.5 }; const s = await open(l), p = s.p; await fake(p);
  await p.evaluate(() => { openSite('demo0'); state.locMore = true; renderEditor(); }); await p.fill('#f-lat', '25.3'); await p.focus('#f-lng'); await wait(250); A.equal(await p.evaluate(() => document.activeElement.id), 'f-lng');
  await p.fill('#f-lng', '121.6'); await p.locator('#f-lng').blur(); await wait(300); A.equal(await p.evaluate(() => __road.filter(f => !f.geom).length), 1);
  await p.evaluate(async () => { __road.forEach(f => f()); await __tick(); }); A.deepEqual(await p.evaluate(() => [state.draft.center.lat, state.draft.arms.length].map(x => +x.toFixed(3))), [25.3, 4]); await s.close();
});

test('Excel 匯入：開著的路口會換成新內容；座標不對的不會蓋掉原本的', async () => {
  const s = await open(sites(2)), p = s.p; await p.evaluate(() => needXlsx());
  const r = await p.evaluate(async () => {
    openSite('demo0'); state.draft.surveyor = '剛改的'; scheduleSave();
    const wb = new ExcelJS.Workbook(), w = wb.addWorksheet('路口'); w.addRow(['路口名稱', '備註', 'Y北緯', 'x東經']); w.addRow(['示範路0號口', '匯入的', 25.5, 121.6]); w.addRow(['示範路1號口', '匯入二', '不知道', 121.6]);
    await importXlsx(new File([await wb.xlsx.writeBuffer()], 'a.xlsx')); const m = $('#toast').textContent; state.draft.boxNo = 'X'; state.dirty = true; await flushSave();
    const [a, b] = state.sites; return { a: [a.note, a.surveyor, a.boxNo, a.lat], b: [b.note, b.lat], m };
  });
  A.deepEqual(r.a, ['匯入的', '剛改的', 'X', 25.5]); A.deepEqual(r.b, ['匯入二', 25.002]); A.match(r.m, /座標/); await s.close();
});

test('超過 200 個路口：總表會自動分批全部傳完；已不存在的路口不會卡住', async () => {
  const n = []; const s = await open(sites(450, 1), { gas: q => { if (q.sites) n.push(q.sites.length); return { ok: true, version: 9 }; } }), p = s.p;
  await p.evaluate(() => { const c = gasCfg(); for (let i = 0; i < 210; i++) c.pending['gone' + i] = 'up'; state.sites.forEach(x => { c.pending[x.id] = 'up'; }); gasPut(c); pushCloud(); });
  for (let i = 0; i < 40 && n.reduce((a, b) => a + b, 0) < 450; i++) await wait(250); await wait(200);
  A.deepEqual(n, [200, 200, 50]); A.equal(await p.evaluate(() => Object.keys(gasCfg().pending).length), 0); await s.close();
});

test('自動編號的桿號不寫進總表', async () => {
  const s = await open(sites(1)), r = await s.p.evaluate(() => { const x = state.sites[0]; x.devices.forEach(d => { d.pole = '中華1'; d.poleAuto = 1; }); return ['cam', 'site'].map(m => JSON.stringify(siteRows([x], m))).join(''); });
  A.equal(/中華1/.test(r), false); await s.close();
});

test('沒網路時抓不到底圖、道路、參考點：恢復後會重抓；匯出時會說哪些路口缺圖', async () => {
  const s = await open(sites(1)), p = s.p;
  const r = await p.evaluate(async () => {
    const x = state.sites[0], T = Date.now, real = window.fetch; let up = false; waysAround = async () => { if (!up) throw new Error('斷線'); return { elements: [{ type: 'way', geometry: [{ lat: 25, lon: 121.499 }, { lat: 25, lon: 121.501 }], tags: {} }] }; };
    loadTile = async () => { if (!up) throw new Error('tile'); return document.createElement('canvas'); }; nlscFail = async () => { throw new Error('tiles'); }; window.fetch = (u, o) => /refpts/.test(u) && !up ? Promise.reject(new TypeError('x')) : real(u, o);
    const m1 = await loadMap(x), miss = missNote([x]); refsFor(x); await new Promise(r => setTimeout(r, 100)); up = true; const drew = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (i, ...a) { return i.width ? drew.call(this, i, ...a) : 0; };
    window.dispatchEvent(new Event('online')); const m2 = await loadMap(x); return { m1, miss, m2: !!m2, ways: geomMem[geomKey(x)].ways.length, miss2: missNote([x]), refs: refMem[geomKey(x)] };
  });
  A.equal(r.m1, null); A.match(r.miss, /示範路0號口/); A.equal(r.m2, true); A.equal(r.ways, 1); A.equal(r.miss2, ''); A.equal(!!(r.refs && r.refs.pts), false); await s.close();
});

test('從別處貼來的隱形控制字元、罕用字，不會讓圖片和 Visio 壞掉', async () => {
  const s = await open(sites(1)), r = await s.p.evaluate(async () => {
    const x = state.sites[0]; x.name = '換\u000b行\u0001字' + '𠮷'.repeat(20); x.autoMap = ''; x.devices[1].place = 'a\u0002b'; await needZip(); const ok = t => !new DOMParser().parseFromString(t, 'application/xml').querySelector('parsererror');
    const z = await JSZip.loadAsync(await buildVsdx([{ site: x, map: null }])), out = [ok(svgFile(x, null))]; for (const f of ['visio/pages/pages.xml', 'visio/pages/page1.xml']) out.push(ok(await z.file(f).async('string'))); out.push((await pngOf(x, 40, null)).size > 1000); return out;
  });
  A.deepEqual(r, [true, true, true, true]); await s.close();
});

test('雲端版：上一筆還在存就切換路口、或存檔失敗，最後的修改都不會不見', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); await ctx.route('**/*', rt => new URL(rt.request().url()).href === 'http://cloud.test/' ? rt.fulfill({ path: HTML, contentType: MIME['.html'] }) : rt.abort());
  await p.addInitScript(list => { const m = window.__m = new Map(list.map(s => [s.id, s])); let cb; window.__slow = 150; const fire = () => cb({ docs: [...m].map(([id, v]) => ({ id, data: () => JSON.parse(JSON.stringify(v)) })) });
    const db = { collection: () => ({ doc: id => ({ set: async v => { v = JSON.parse(JSON.stringify(v)); await new Promise(r => setTimeout(r, window.__slow)); if (window.__down) throw new Error('斷線'); m.set(id, v); fire(); }, get: async () => ({ exists: false }), delete: async () => { m.delete(id); fire(); } }), onSnapshot: f => { cb = f; setTimeout(fire, 10); } }) };
    window.claude = { use: async n => n === 'db' ? db : null }; }, sites(3));
  await p.goto('http://cloud.test/'); await p.waitForFunction(() => state.store === 'db' && state.sites.length === 3);
  await p.evaluate(async () => { const ed = v => { state.draft.note = v; state.dirty = true; }; openSite('demo0'); ed('一'); flushSave(); await new Promise(r => setTimeout(r, 30)); ed('二'); openSite('demo1'); ed('三'); $('#btnBack').click(); });
  await wait(900); A.deepEqual(await p.evaluate(() => ['demo0', 'demo1'].map(i => __m.get(i).note)), ['二', '三']);
  await p.evaluate(async () => { window.__down = 1; openSite('demo2'); state.draft.note = '斷線時'; state.dirty = true; await flushSave(); $('#btnBack').click(); await new Promise(r => setTimeout(r, 400)); window.__down = 0; await sendDb(); });
  A.equal(await p.evaluate(() => __m.get('demo2').note), '斷線時'); await ctx.close();
});

test('離線快取：只存程式頁、不會被舊版蓋掉、第一次開就能離線；參考點離線可用', async () => {
  const vm = require('node:vm'), h = {}, stores = {}, U = 'https://x.test/app/'; let net = {}; const wu = [];
  const cache = n => { const m = stores[n] = stores[n] || new Map(), k = q => q.url || q; return { match: async q => m.has(k(q)) ? m.get(k(q)).clone() : undefined, put: async (q, r) => { m.set(k(q), r); }, keys: async () => [...m.keys()], delete: async q => m.delete(k(q)) }; };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), { self: { registration: { scope: U }, addEventListener: (t, f) => { h[t] = f; }, skipWaiting() {}, clients: { claim() {} } }, location: new URL(U), caches: { open: async n => cache(n) }, URL, Response, console, setTimeout, fetch: async q => { const u = String(q.url || q); if (!(u in net)) throw new TypeError('斷線'); return new Response(net[u]); } });
  const page = v => `<html>const APP_VER="${v}"`, go = async (u, mode) => { let r; h.fetch({ request: { method: 'GET', url: u, mode }, respondWith: x => { r = x; }, waitUntil: x => wu.push(x) }); const t = r && await (await r).text(); await wait(20); return t; }, saved = async () => (await cache('intersection-v1').match(U)).text();
  net = { [U]: page(142) }; h.install({ waitUntil: x => wu.push(x) }); await Promise.all(wu); net = {}; A.equal(await go(U, 'navigate'), page(142));
  net = { [U]: page(141) }; await go(U, 'navigate'); A.equal(await saved(), page(142)); net = { [U]: page(143) }; await go(U, 'navigate'); A.equal(await saved(), page(143));
  net = { [U + 'docs/a.html']: '別的頁' }; await go(U + 'docs/a.html', 'navigate'); A.equal(await saved(), page(143));
  net = { [U + 'refpts/1_2.json']: '[1]' }; await go(U + 'refpts/1_2.json', 'cors'); net = {}; A.equal(await go(U + 'refpts/1_2.json', 'cors'), '[1]');
});
