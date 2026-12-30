// kani 2026-12-30：試用版（try/）不能動到正式版的資料和總表。執行：node --test tests/try.test.js
const path = require('path'); process.env.APP_HTML = path.join(__dirname, '../try/index.html');
const { test, A, gasMock, sites, open, fs, ROOT } = require('./app-helper'), O = { timeout: 60000 };
const URL1 = 'https://script.google.com/macros/s/DEMO/exec', B = 'intersection' + '-';

test('試用版：正式版的資料原封不動，清空試用資料也不會碰到', O, async () => {
  const s = await open([]), p = s.p, prod = () => p.evaluate(b => JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith(b)).sort().map(k => [k, localStorage[k]])), B);
  await p.evaluate(b => { localStorage[b + 'sites-v1'] = '[{"id":"prod"}]'; localStorage[b + 'gas-v1'] = '{"url":"https://script.google.com/macros/s/PROD/exec"}'; return new Promise(r => { const q = indexedDB.open(b + 'photos', 1); q.onupgradeneeded = () => q.result.createObjectStore('p'); q.onsuccess = () => { q.result.close(); r(); }; }); }, B);
  const was = await prod(); await p.reload(); A.equal(await p.evaluate(() => state.sites.length), 0); A.match(await p.textContent('.try-bar'), /試用版 \d+/);
  await p.evaluate(async () => { newSite(1); state.draft.name = '試用'; state.dirty = true; await flushSave(); }); A.equal(await prod(), was);
  await p.click('#tryClear'); await Promise.all([p.waitForNavigation(), p.click('#tryClear')]); await p.waitForTimeout(500); A.equal(await p.evaluate(() => state.sites.length), 0); A.equal(await prod(), was);
  A.ok((await p.evaluate(() => indexedDB.databases())).some(d => d.name === B + 'photos')); A.deepEqual(s.log.err, []); await s.close();
});
test('試用版：正式總表拒絕（網址或總表相同都擋）；其他總表要確認名稱才會寫入', O, async () => {
  const g = gasMock(), got = [], s = await open(sites(1), { gas: q => { got.push(q); return g.post(q); } }), p = s.p; await p.evaluate(() => { gasPut({ pending: {} }); });
  await s.ctx.route(URL1, rt => rt.request().method() === 'GET' ? rt.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: 'OK（版本 11）' }) : rt.fallback());
  const go = () => p.evaluate(async ([u, t]) => { $('#cloudSet').hidden = false; $('#cloudSet').open = true; $('#f-gasurl').value = u; $('#f-gastoken').value = t; $('#btnGasSave').click(); await new Promise(r => setTimeout(r, 900)); return [gasCfg().url || '', $('#gasDiag').textContent]; }, [URL1, gasMock.TOKEN]);
  await p.evaluate(([b, u]) => { localStorage[b + 'gas-v1'] = JSON.stringify({ url: u }); }, [B, URL1]); let r = await go(); A.equal(r[0], ''); A.match(r[1], /這是正式總表/);
  await p.evaluate(b => { localStorage.removeItem(b + 'gas-v1'); }, B); r = await go(); A.equal(r[0], ''); A.match(r[1], /示範總表/); A.ok(got.every(q => q.ping)); r = await go(); A.equal(r[0], URL1); await p.waitForTimeout(600); A.ok(got.some(q => q.sites)); await s.close();
});
test('試用版檔案沒有正式版的儲存鍵；快取名稱分開', () => { for (const f of ['try/index.html', 'try/sw.js']) A.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /intersection-(?!gps\b)/); });
