// kani 2026-12-29 v147：離線總表（電腦裡的 Excel）自動測試（虛構資料；用瀏覽器內建的私有檔案區當作電腦檔案）
const H = require('./app-helper'), { test, A, gasMock, sites, open, wait } = H;

/* 準備一份「從 Google 下載」的總表：有識別碼、手填 IP、公式欄、篩選、其他工作表零件，沒有元件識別碼 */
const prep = async (p, opt = {}) => { await p.setViewportSize({ width: 1280, height: 900 }); return p.evaluate(async opt => {
  await needXlsx(); await needZip();
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await buildXlsx([], 'cam', true)); const ws = wb.worksheets[0], hd = []; ws.getRow(2).eachCell((c, i) => { hd[i] = xlH(c.value); });
  const at = h => hd.indexOf(xlH(h)), n = hd.length; ws.getCell(2, n).value = KEY_HDR; ws.getCell(2, n + 1).value = '我的公式';
  let r = 3; if (!opt.empty) state.sites.forEach(s => xlSiteRows(s).forEach((w, i) => {
    SHEET_COLS.forEach((c, j) => { if (c.src >= 0 && w.v[c.src] != null) ws.getCell(r, j + 1).value = w.v[c.src]; });
    ws.getCell(r, at('IPCAM_IP')).value = `10.0.${s.id.slice(4)}.${i + 1}`; ws.getCell(r, at('繳費日期')).value = new Date(Date.UTC(2026, 11, 5)); ws.getCell(r, at('繳費日期')).numFmt = 'yyyy/mm/dd';
    ws.getCell(r, n).value = s.id; ws.getCell(r, n + 1).value = { formula: `COUNTA(A${r}:D${r})`, result: 3 }; r++; }));
  ws.autoFilter = `A2:${colName(n)}${r - 1}`;
  const z = await JSZip.loadAsync(await wb.xlsx.writeBuffer()); z.file('xl/charts/chart1.xml', '<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>');
  const dir = await navigator.storage.getDirectory(), h = await dir.getFileHandle('總表.xlsx', { create: true }), w = await h.createWritable(); await w.write(await z.generateAsync({ type: 'uint8array' })); await w.close();
  window.showOpenFilePicker = async () => [h]; window.showSaveFilePicker = async () => h; window.__h = h;
  window.grid = async () => { const x = await xlOpen((await xlRead(h)).bytes), l = xlLayout(x), out = []; for (let r = 3; r <= x.lastRow; r++) { const o = { r, key: x.get(r, l.key), eid: x.get(r, l.eid), st: x.get(r, l.st) }; ['攝影機編號', 'IPCAM_IP', '繳費日期', '機箱安裝路段(路口名稱)', '目前狀態', '攝影機架設桿'].forEach(k => { o[k.slice(0, 6)] = x.get(r, l.hd.indexOf(xlH(k))); }); const f = x.cell(r, l.hd.indexOf('我的公式')); o.f = f ? (f.textContent.match(/COUNTA\([^)]*\)/) || [''])[0] : ''; out.push(o); } return out; };
  window.change = async fn => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await xlRead(h)).bytes); const ws = wb.worksheets[0]; fn(ws, k => { for (let c = 1; c < 200; c++) if (xlH(ws.getCell(2, c).value) === xlH(k)) return c; }); const w = await h.createWritable(); await w.write(await wb.xlsx.writeBuffer()); await w.close(); };
}, opt); };
const mode = (p, m) => p.selectOption('#xlsMode', m);
const pick = async p => { await p.click('#btnXlsPick'); await p.waitForFunction(() => !xlBusy && state.xlMsg); };
const go = async (p, act = 'go', before) => { await p.evaluate(() => { state.xlMsg = null; }); await p.click('#btnXlsGo'); await p.waitForFunction(() => document.querySelector('#xlDlg') || state.xlMsg); const has = await p.$('#xlDlg'); if (has) { if (before) await before(); await p.click(`#xlDlg [data-xl="${act}"]`); } await p.waitForFunction(() => !xlBusy && state.xlMsg); return p.evaluate(() => state.xlMsg.text); };
const start = async (n, m = 'excel', opt) => { const s = await open(sites(n), opt); await prep(s.p); await mode(s.p, m); await pick(s.p); return s; };

test('離線更新 Excel：手填欄位、日期、公式、篩選和其他零件都不變；新路口接在最下面', async () => {
  const s = await start(2), p = s.p; await s.ctx.setOffline(true);
  await p.evaluate(async () => { const a = state.sites[0]; a.status = '完工'; a.updatedAt = Date.now(); state.sites.push(normalize({ ...JSON.parse(JSON.stringify(a)), id: 'new1', name: '=新路口&<', devices: a.devices.map(d => ({ ...d, id: 'n' + d.id })) })); lsSave(); });
  const msg = await go(p); A.match(msg, /新增 2 列/);
  const g = await p.evaluate(() => grid()); A.equal(g.length, 6);
  A.deepEqual(g.slice(0, 4).map(o => [o.key, o.eid, o.IPCAM_, o['繳費日期'], o.f]), [['demo0', 'demo0d1', '10.0.0.1', '2026/12/05', 'COUNTA(A3:D3)'], ['demo0', 'demo0d3', '10.0.0.2', '2026/12/05', 'COUNTA(A4:D4)'], ['demo1', 'demo1d1', '10.0.1.1', '2026/12/05', 'COUNTA(A5:D5)'], ['demo1', 'demo1d3', '10.0.1.2', '2026/12/05', 'COUNTA(A6:D6)']]);
  A.deepEqual(g.map(o => o['目前狀態']), ['完工', '完工', null, null, '完工', '完工']); A.deepEqual([g[4].key, g[4]['機箱安裝路段'], g[4].f], ['new1', '=新路口&<', '']);
  const f = await p.evaluate(async () => { const z = await JSZip.loadAsync((await xlRead(__h)).bytes), t = await z.file('xl/worksheets/sheet1.xml').async('string'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await xlRead(__h)).bytes); return [!!z.file('xl/charts/chart1.xml'), /<autoFilter[^>]*ref="A2:([A-Z]+)(\d+)"/.exec(t).slice(1), wb.worksheets[0].getCell('A1').formula]; });
  A.equal(f[0], true); A.equal(f[1][1], '8'); A.match(f[2], /SUBTOTAL/);
  A.match(await go(p), /已經是最新/); A.deepEqual(s.log.err, []); await s.close();
});

test('在 Excel 改過的格子保留；勾選才改用程式的', async () => {
  const s = await start(1), p = s.p; await go(p);
  await p.evaluate(async () => { await change((ws, c) => { ws.getCell(3, c('目前狀態')).value = '人工狀態'; }); state.sites[0].status = '施工中'; lsSave(); });
  A.match(await go(p), /更新 1 格、保留 1 格/); A.deepEqual((await p.evaluate(() => grid())).map(o => o['目前狀態']), ['人工狀態', '施工中']);
  await go(p, 'go', () => p.evaluate(() => { const i = document.querySelector('#xlDlg [data-xlcol]'); i.checked = true; i.dispatchEvent(new Event('change', { bubbles: true })); }));
  A.deepEqual((await p.evaluate(() => grid())).map(o => o['目前狀態']), ['施工中', '施工中']); await s.close();
});

test('刪掉一支攝影機、排序、移動欄位後，IP 仍跟著原本的攝影機；刪除只標示不刪列', async () => {
  const s = await start(1), p = s.p; await go(p);
  await p.evaluate(async () => { await change(ws => { const a = ws.getRow(3).values, b = ws.getRow(4).values; ws.getRow(3).values = b; ws.getRow(4).values = a; }); const d = state.sites[0]; d.devices = d.devices.filter(x => x.id !== 'demo0d1'); d.updatedAt = Date.now(); lsSave(); });
  A.match(await go(p), /標示刪除 1 列/);
  A.deepEqual((await p.evaluate(() => grid())).map(o => [o.eid, o.IPCAM_, o.st]), [['demo0d3', '10.0.0.2', null], ['demo0d1', '10.0.0.1', '程式已刪除']]);
  await p.evaluate(() => { state.sites = [normalize({ id: 'zz', name: '另一個' })]; lsSave(); }); await go(p);
  A.deepEqual((await p.evaluate(() => grid())).map(o => o.st), ['程式已刪除', '程式已刪除', null]); await s.close();
});

test('別台裝置的路口不會被標示刪除；第一次對不出攝影機會問', async () => {
  const s = await open(sites(2)), p = s.p; await prep(p); await mode(p, 'excel'); await pick(p);
  await p.evaluate(async () => { await change((ws, c) => { ws.getCell(3, c('攝影機編號')).value = 'X9'; ws.getCell(4, c('攝影機編號')).value = 'X8'; }); state.sites = state.sites.filter(x => x.id === 'demo0'); lsSave(); });
  A.match(await go(p), /還有 1 個路口沒有更新/); let g = await p.evaluate(() => grid()); A.deepEqual(g.map(o => [o.eid, o.st]), [[null, null], [null, null], [null, null], [null, null]]);
  await go(p, 'go', async () => { const l = p.locator('#xlDlg [data-xlrow]'); await l.nth(0).selectOption('demo0d3'); await l.nth(1).selectOption('x'); });
  g = await p.evaluate(() => grid()); A.deepEqual(g.map(o => [o.eid, o.st, o.IPCAM_]), [['demo0d3', null, '10.0.0.1'], [null, '程式已刪除', '10.0.0.2'], [null, null, '10.0.1.1'], [null, null, '10.0.1.2'], ['demo0d1', null, null]]); await s.close();
});

test('第一次對應前就刪掉攝影機，編號遞補也不會把 IP 配錯：改成詢問', async () => {
  const s = await start(1), p = s.p; await p.evaluate(() => { const d = state.sites[0]; d.devices = d.devices.filter(x => x.id !== 'demo0d1'); lsSave(); });
  A.equal(await p.evaluate(() => xlSiteRows(state.sites[0])[0].code), 'A1');
  A.match(await go(p), /還有 1 個路口沒有更新/); A.deepEqual((await p.evaluate(() => grid())).map(o => o.eid), [null, null]);
  await go(p, 'go', async () => { const l = p.locator('#xlDlg [data-xlrow]'); await l.nth(1).selectOption('demo0d3'); await l.nth(0).selectOption('x'); });
  A.deepEqual((await p.evaluate(() => grid())).map(o => [o.eid, o.IPCAM_, o.st]), [[null, '10.0.0.1', '程式已刪除'], ['demo0d3', '10.0.0.2', null]]); await s.close();
});

test('送出的內容經過真正的 Apps Script 程式：手填欄位寫進 Google、其他欄不動', async () => {
  const hd = (require('./gas-mock')(), ['機箱編號', '攝影機編號', 'IPCAM_IP', '繳費日期', 'IPCAM_GATEWAY', '我自己的欄']), KEY = '路口識別碼（自動，勿改）';
  const g = gasMock({ maxC: 60, grid: [[], [...hd, KEY], ['舊', 'A1', '舊IP', '', '舊閘道', '別動', 'demo0']] });
  const s = await start(1, 'both', { gas: p => g.post(p) }), p = s.p; await go(p); await p.evaluate(() => { state.xlMsg = null; }); await p.click('#btnXlsSend'); await p.waitForSelector('#xlDlg'); await p.click('#xlDlg [data-xl="go"]'); await p.waitForFunction(() => !xlBusy && state.xlMsg);
  A.match(await p.evaluate(() => state.xlMsg.text), /1 個路口送到/); A.deepEqual(g.body().map(r => Array.from({ length: 7 }, (_, i) => r[i] ?? '')), [['DEMO-0', 'A1', '10.0.0.1', '2026/12/05', '舊閘道', '別動', 'demo0'], ['DEMO-0', 'B1', '10.0.0.2', '2026/12/05', '', '', 'demo0']]); await s.close();
});

test('失敗情境：檔案使用中、預覽後又被改、選錯檔、有密碼、整列複製、搬走，都不會弄壞原檔', async () => {
  const s = await start(1), p = s.p; await p.evaluate(() => { state.sites[0].status = '完工'; lsSave(); window.sum = async () => xlHash(Array.from((await xlRead(__h)).bytes).join()); });
  const s0 = await p.evaluate(() => sum());
  await p.evaluate(() => { window.__cw = FileSystemFileHandle.prototype.createWritable; FileSystemFileHandle.prototype.createWritable = async () => { throw new DOMException('x', 'NoModificationAllowedError'); }; });
  A.match(await go(p), /關閉這份檔案/); A.equal(await p.evaluate(() => sum()), s0);
  await p.evaluate(() => { FileSystemFileHandle.prototype.createWritable = __cw; });
  A.match(await go(p, ''), /已取消/); A.equal(await p.evaluate(() => sum()), s0);
  await p.click('#btnXlsGo'); await p.waitForSelector('#xlDlg'); await wait(30); await p.evaluate(() => change(ws => { ws.getCell('A3').value = '剛改的'; })); await p.click('#xlDlg [data-xl="go"]'); await p.waitForFunction(() => /重新比對/.test((document.querySelector('#xlDlg') || {}).textContent)); await p.click('#xlDlg [data-xl="go"]'); await p.waitForFunction(() => !xlBusy);
  A.equal(await p.evaluate(async () => (await xlOpen((await xlRead(__h)).bytes)).get(3, 1)), '剛改的');
  await p.evaluate(() => change((ws, c) => { ws.getCell(4, c('元件識別碼（自動，勿改）')).value = ws.getCell(3, c('元件識別碼（自動，勿改）')).value; })); A.match(await go(p), /1 個路口沒有更新/);
  const bad = b => p.evaluate(async b => { const d = await navigator.storage.getDirectory(), h = await d.getFileHandle('bad.xlsx', { create: true }), w = await h.createWritable(); await w.write(b === 'other' ? await (async () => { const k = new ExcelJS.Workbook(); k.addWorksheet('a').getCell('A2').value = '別的'; return k.xlsx.writeBuffer(); })() : new Uint8Array(b)); await w.close(); window.showOpenFilePicker = async () => [h]; state.xlMsg = null; document.querySelector('#btnXlsPick').click(); while (xlBusy || !state.xlMsg) await new Promise(r => setTimeout(r, 20)); return state.xlMsg.text; }, b);
  A.match(await bad([0xD0, 0xCF, 0x11, 0xE0]), /密碼/); A.match(await bad([0x50, 0x4B, 1, 2]), /打不開/); A.match(await bad('other'), /找不到這些標題/);
  await p.evaluate(async () => { await (await navigator.storage.getDirectory()).removeEntry('總表.xlsx'); }); A.match(await go(p), /找不到這份 Excel/); await s.close();
});

test('備份可以還原；建立新的空白總表也能用；重新開啟後記得檔案', async () => {
  const s = await start(1), p = s.p; await p.evaluate(() => { state.sites[0].status = '完工'; lsSave(); }); await go(p);
  await p.evaluate(() => { state.xlMsg = null; }); await p.click('#btnXlsBak'); await p.click('#xlDlg [data-xl="r0"]'); await p.waitForFunction(() => !xlBusy && state.xlMsg); A.equal((await p.evaluate(() => grid()))[0]['目前狀態'], null);
  await p.reload(); await wait(500); A.equal(await p.inputValue('#xlsMode'), 'excel'); A.match(await p.textContent('#xlsName'), /總表\.xlsx/); await go(p);
  await prep(p, { empty: true }); await p.evaluate(() => { state.xlMsg = null; }); await p.click('#btnXlsNew'); await p.waitForFunction(() => !xlBusy && state.xlMsg); A.match(await go(p), /新增 2 列/); A.deepEqual((await p.evaluate(() => grid())).map(o => o.key), ['demo0', 'demo0']); await s.close();
});

test('送到 Google：手填欄位一起帶過去、公式與空白欄不送、沒變的不重送；存檔不會自動改 Google', async () => {
  const calls = [], g = p => { calls.push(p); return p.ping ? { ok: true, version: 9 } : { ok: true, version: 9, skipped: [] }; };
  const s = await start(2, 'both', { gas: g }), p = s.p; await wait(3000); calls.length = 0;
  await H.edit(p, 'demo0', '改備註'); await wait(3200); A.equal(calls.filter(c => c.sites).length, 0);
  await go(p); const send = async () => { await p.evaluate(() => { state.xlMsg = null; }); await p.click('#btnXlsSend'); await p.waitForSelector('#xlDlg'); };
  await send(); await p.evaluate(() => { const i = document.querySelector('[data-xloff="繳費日期"]'); i.checked = false; i.dispatchEvent(new Event('change', { bubbles: true })); }); await p.click('#xlDlg [data-xl="go"]'); await p.waitForFunction(() => !xlBusy && state.xlMsg);
  const c = calls.find(c => c.sites); A.deepEqual(c.sites.map(x => x.id), ['demo0', 'demo1']); A.equal(c.sites[0].rows[1][c.headers.indexOf('IPCAM_IP')], '10.0.0.2');
  for (const h of ['繳費日期', '我的公式', 'IPCAM_GATEWAY', '元件識別碼（自動，勿改）']) A.equal(c.headers.includes(h), false); A.equal(typeof c.token, 'string');
  await send(); A.match(await p.textContent('#xlDlg'), /已經是最新/); await p.click('#xlDlg [data-xl=""]');
  await p.waitForFunction(() => !xlBusy); calls.length = 0; await p.evaluate(() => change((ws, k) => { ws.getCell(5, k('IPCAM_IP')).value = '10.9.9.9'; })); await send(); await p.click('#xlDlg [data-xl="go"]'); await p.waitForFunction(() => !xlBusy && state.xlMsg);
  A.deepEqual(calls.filter(c => c.sites).map(c => c.sites.map(x => x.id)), [['demo1']]); A.deepEqual(s.log.err, []); await s.close();
});

test('存放設定：只用 Excel 時完全不送；預設跟以前一樣；手機看不到 Excel 選項', async () => {
  let n = 0; const s = await open(sites(1), { gas: () => { n++; return { ok: true, version: 9, skipped: [] }; } }), p = s.p; A.equal(await p.inputValue('#xlsMode'), 'google');
  await H.edit(p, 'demo0', 'a'); await wait(3000); A.ok(n > 0); await prep(p); await mode(p, 'excel'); n = 0; await H.edit(p, 'demo0', 'b'); await p.evaluate(() => oneClickUpload(null, false, true)); await wait(3000); A.equal(n, 0); await s.close();
  const c = await H.browser.newContext({ userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/150 Mobile Safari/537.36', serviceWorkers: 'block' }); await c.route(u => u.hostname !== 'localhost', r => r.abort()); const q = await c.newPage(); await q.goto(H.base); await wait(300);
  A.deepEqual(await q.evaluate(() => [canXls, [...$('#xlsMode').options].filter(o => !o.disabled).map(o => o.value)]), [false, ['google', 'files']]); await c.close();
});
