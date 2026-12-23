// kani 2026-12-23 資安復盤⑱：手機畫面自動測試（虛構資料、外部服務全部擋掉）。執行：node --test tests/app.test.js
// 需要 playwright 與 Chrome；測試版：APP_HTML=beta/index.html node --test tests/app.test.js
const { test, before, after } = require('node:test'), A = require('node:assert/strict'), fs = require('fs'), http = require('http'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright'), gasMock = require('./gas-mock');
const ROOT = path.join(__dirname, '..'), HTML = path.resolve(process.env.APP_HTML || path.join(ROOT, 'index.html'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const BETA = /beta/.test(HTML), GAS = 'https://script.google.com/macros/s/DEMO/exec', TOKEN = gasMock.TOKEN;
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

test('測試版與正式版資料分開', { skip: !BETA }, () => {
  const t = fs.readFileSync(HTML, 'utf8'); for (const k of t.match(/"intersection-[a-z0-9-]+"/g)) A.match(k, /^"intersection-beta-/);
});
