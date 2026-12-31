// kani 2026-12-25 經理團檢查（v143）：這次修正的每個問題都有一個會失敗的測試。執行：node --test tests/fixes.test.js
const H = require('./app-helper'), { A, fs, path, ROOT, HTML, MIME, gasMock, sites, open, wait } = H;
const test = (name, fn) => H.test(name, { timeout: 60000 }, fn);   // 卡住就算失敗，不要整個停住

test('貼座標：短網址、門牌不再被當成座標；度分秒、順序相反、全形、千分位都看得懂', async () => {
  const s = await open(sites(1)), r = await s.p.evaluate(l => l.map(t => { const c = parseCoords(t); return c && (c.error ? 'x' : c.lat.toFixed(4) + ',' + c.lng.toFixed(4)); }), [
    'https://maps.app.goo.gl/Ab3x7Qz5', '中正路12號3樓', '-25.04776, 121.51706', '25.04776, 21.51706', '',
    '25°02\'51.9"N 121°31\'01.4"E', '25°02′51.9″ 121°31′01.4″', '121.51706, 25.04776', '２５．０４７７６，１２１．５１７０６', '25.04776,121.51706',
    '25.04776, 121.51706 https://maps.app.goo.gl/Ab3x7Qz5', 'https://www.google.com/maps/place/%E8%87%BA/@25.04776,121.51706,17z', 'https://www.google.com/maps/dir/25.04776,121.51706/25.2,121.8', 'https://www.google.com/maps/search/25.04776,+121.51706',
    '25.047,121.517']);
  A.deepEqual(r.slice(0, 4), ['x', 'x', 'x', 'x']); A.equal(r[4], null); A.deepEqual(r.slice(5, 14), Array(9).fill('25.0478,121.5171')); A.equal(r[14], '25.0470,121.5170');
  const tw = await s.p.evaluate(() => ['302000 2770000', 'X 302,000 Y 2,770,000', 'TWD97 Y 2770000, X 302000'].map(t => parseCoords(t).lat.toFixed(4))); A.deepEqual(tw, Array(3).fill('25.0372'));
  A.ok(await s.p.evaluate(() => !!parseCoords('忠孝路25巷121號').error));
  await s.close();
});

test('座標不在臺灣範圍：匯出前的檢查會提醒', async () => {
  const s = await open(sites(1)); A.ok(await s.p.evaluate(() => { const d = state.sites[0]; d.lat = 2770000; return siteIssues(d).includes('座標不在臺灣範圍'); })); await s.close();
});

const roads = (lat, lng) => { const w = (id, n, a, b) => ({ type: 'way', id, tags: { highway: 'residential', name: n }, nodes: [id * 10, 1, id * 10 + 1], geometry: [{ lat: lat + a, lon: lng + b }, { lat, lon: lng }, { lat: lat - a, lon: lng - b }] }); return { elements: [w(2, '甲路', 0.001, 0), w(3, '乙路', 0, 0.001)] }; };

test('查路型途中切到別的路口、按復原、改座標：結果寫回正確的路口，訊息不會跑錯', async () => {
  const s = await open(sites(3)), p = s.p;
  await p.evaluate(j => { window.__go = []; fetchRoads = (la, ln, R) => R ? Promise.reject(new Error('x')) : new Promise(r => __go.push(() => r(JSON.parse(j[la])))); }, Object.fromEntries([25, 25.002, 25.004, 25.05].map(l => [l, JSON.stringify(roads(l, 121.5))])));
  // 切到別的路口
  let r = await p.evaluate(async () => { openSite('demo1'); const q = autoRoads(state.draft); openSite('demo2'); __go.shift()(); await q; await new Promise(r => setTimeout(r, 200)); const d = JSON.parse(localStorage.getItem(LS_KEY)).find(x => x.id === 'demo1'); return [d.arms && d.arms.length, !!d.roadAuto, state.draft.id, state.draft.arms || null, state.roadMsg]; });
  A.deepEqual(r, [4, true, 'demo2', null, null]);
  // 復原（草稿換成新物件）
  r = await p.evaluate(async () => { openSite('demo0'); state.draft.note = 'a'; scheduleSave(); const q = autoRoads(state.draft); histGo(-1); __go.shift()(); await q; await flushSave(); return [state.draft.arms.length, state.sites.find(x => x.id === 'demo0').arms.length]; }); A.deepEqual(r, [4, 4]);
  // 查詢途中座標改了 → 舊結果作廢
  r = await p.evaluate(async () => { openSite('demo2'); const q = autoRoads(state.draft); state.draft.lat = 25.05; __go.shift()(); await q; return [state.draft.arms || null, roadRun.size]; }); A.deepEqual(r, [null, 0]);
  A.deepEqual(s.log.err, []); await s.close();
});

test('等 GPS 時回到清單：路口和設備的定位都會存下來', async () => {
  const s = await open(sites(2)), p = s.p;
  const r = await p.evaluate(async () => { autoRoads = async () => {}; geoFill = async () => {}; let go; gpsFix = ok => { go = ok; };
    openSite('demo0'); siteGps(state.draft); $('#btnBack').click(); await new Promise(r => setTimeout(r, 100)); go({ lat: 25.03, lng: 121.55, accuracy: 5 });
    openSite('demo1'); const d = state.draft.devices[1]; locateDevice(state.draft, d); $('#btnBack').click(); await new Promise(r => setTimeout(r, 100)); go({ lat: 25.04, lng: 121.56, accuracy: 6 });
    await new Promise(r => setTimeout(r, 200)); const l = JSON.parse(localStorage.getItem(LS_KEY)); return [l[0].lat, l[0].lng, l[1].devices[1].lat, l[1].devices[1].acc, state.draft]; });
  A.deepEqual(r, [25.03, 121.55, 25.04, 6, null]); A.deepEqual(s.log.err, []); await s.close();
});

test('地圖伺服器回「逾時的空結果」：不當成沒有路，也不存快取', async () => {
  const s = await open(sites(1)), p = s.p;
  const r = await p.evaluate(async good => { const out = []; let body = { elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 25 seconds.' }; const n0 = window.fetch;
    window.fetch = async (u, o) => /interpreter/.test(u) ? { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) } : n0(u, o); waysMem.length = 0;
    try { await fetchRoads(25, 121.5); out.push('no error'); } catch (e) { out.push(e.kind); }
    body = { elements: [] }; out.push((await fetchRoads(25, 121.5)).elements.length, localStorage.getItem(ROAD_CACHE)); body = good; out.push((await fetchRoads(25, 121.5)).elements.length); return out; }, roads(25, 121.5));
  A.deepEqual(r, ['busy', 0, null, 2]); await s.close();
});

test('總表上傳途中又修改：會再傳一次；超過 200 個路口會自動接著傳下一批', async () => {
  const g = gasMock(), got = []; const s = await open(sites(230, 1), { gas: p => { if (p.sites) got.push(p.sites.map(x => x.id)); return g.post(p); } }), p = s.p;
  await p.evaluate(async () => { const c = gasCfg(); c.pending = {}; gasPut(c); clearTimeout(gasTimer);
    const real = gasPost; gasPost = async (...a) => { const r = await real(...a); if (!window.__once) { window.__once = 1; openSite('demo0'); state.draft.address = '途中改的地址'; state.dirty = true; await flushSave(); } return r; };
    queueCloud('demo0'); await pushCloud(); });
  await p.waitForFunction(() => !gasBusy && !Object.keys(gasCfg().pending).length, null, { timeout: 15000 });
  A.ok(g.body().some(r => r.includes('途中改的地址'))); got.length = 0;
  await p.evaluate(() => { const c = gasCfg(); state.sites.forEach(x => { c.pending[x.id] = 'up'; }); gasPut(c); return pushCloud(); });
  await p.waitForFunction(() => !gasBusy && !Object.keys(gasCfg().pending).length, null, { timeout: 15000 });
  A.equal(got[0].length, 200); A.equal(new Set(got.flat()).size, 230); await s.close();
});

test('Excel 匯入：座標格式、公式、日期、看不懂的設備都有交代；開著的路口不會把匯入內容蓋掉', async () => {
  const s = await open(sites(2)), p = s.p;
  const r = await p.evaluate(async () => {
    await needXlsx(); fxAutoGenAll = async () => {}; const wb = new ExcelJS.Workbook(), a = wb.addWorksheet('路口'), d = wb.addWorksheet('設備');
    a.addRow(['路口名稱*', '主機(機箱)位置', 'Y北緯', 'x東經', '勘查時間', '備註']);
    a.addRow(['示範路0號口', '匯入的地址', '25°02\'51.9"N', '121°31\'01.4"E', new Date(Date.UTC(2026, 11, 1, 18)), { formula: 'X1' }]);
    a.addRow(['新路口', '', '二十五度', '121.5', '', '']); a.addRow(['整數路口', '', 25, 121.5, '', '']); a.addRow(['二度路口', '', 2770000, 302000, '', '']);
    d.addRow(['路口名稱*', '設備類型*']); d.addRow(['新路口', '主機']); d.addRow(['新路口', '飛碟']);
    openSite('demo0'); state.draft.surveyor = '剛改的人'; state.dirty = true;
    const buf = await wb.xlsx.writeBuffer(); let msg = ''; const t0 = toast; toast = (t, ms) => { msg = t; t0(t, ms); };
    await importXlsx(new File([buf], 'a.xlsx')); const open = [state.draft.address, state.draft.surveyor, state.draft.lat, state.draft.surveyDate, state.draft.note];
    state.draft.status = '完工'; state.dirty = true; await flushSave(); const f = n => state.sites.find(x => x.name === n);
    return { open, kept: f('示範路0號口').address, bad: [f('新路口').lat, f('新路口').devices.length], int: f('整數路口').lat, tw: (+f('二度路口').lat).toFixed(4), msg }; });
  A.deepEqual(r.open, ['匯入的地址', '剛改的人', 25.047750, '2026-12-01', '']); A.equal(r.kept, '匯入的地址'); A.deepEqual(r.bad, ['', 1]); A.equal(r.int, 25); A.equal(r.tw, '25.0372');
  A.match(r.msg, /「路口」第 3 列「新路口」座標不對/); A.match(r.msg, /「設備」第 3 列設備類型「飛碟」/); A.deepEqual(s.log.err, []); await s.close();
});

test('清單匯入後自動生成途中打開路口：路型、門牌寫進正在編輯的那一份', async () => {
  const s = await open(sites(1)), p = s.p;
  const r = await p.evaluate(async j => { let go; fetchRoads = (a, b, R) => R ? Promise.reject(new Error('x')) : new Promise(r => { go = () => r(j); }); fxSnapRefs = async () => 0; nlscVillage = async () => null; osmAddress = async () => ''; state.sites[0].address = '';
    const q = fxAutoGenAll([state.sites[0]]); await new Promise(r => setTimeout(r, 100)); openSite('demo0'); state.draft.note = '邊等邊改'; state.dirty = true; await flushSave(); go(); await q; await flushSave();
    const x = JSON.parse(localStorage.getItem(LS_KEY))[0]; return [state.draft.arms.length, x.arms.length, x.note]; }, roads(25, 121.5));
  A.deepEqual(r, [4, 4, '邊等邊改']); await s.close();
});

test('看不見的控制字元不會讓圖片匯出失敗', async () => {
  const s = await open(sites(1)), ok = await s.p.evaluate(() => { state.sites[0].devices[1].pole = 'P\u00011'; return !new DOMParser().parseFromString(svgFile(state.sites[0], null), 'application/xml').querySelector('parsererror'); }); A.equal(ok, true); await s.close();
});

async function cloud(list, opt) {   // 模擬 Claude 頁面：db.set 可以放慢或失敗
  const ctx = await H.browser.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage(), err = []; p.on('pageerror', e => err.push(String(e)));
  await ctx.route('**/*', rt => { const u = new URL(rt.request().url()); return u.hostname === 'cloud.test' && u.pathname === '/' ? rt.fulfill({ path: HTML, contentType: MIME['.html'] }) : rt.abort(); });
  await p.addInitScript(([list, opt]) => {
    const m = window.__m = new Map(list.map(s => [s.id, s])), calls = window.__calls = []; window.__opt = opt; let cb; const cl = v => JSON.parse(JSON.stringify(v));
    const fire = () => cb && cb({ docs: [...m].map(([id, v]) => ({ id, data: () => cl(v) })) });
    const col = c => ({ doc: id => ({ get: async () => ({ exists: !!opt.loc, data: () => opt.loc }), set: async v => { v = cl(v); await new Promise(r => setTimeout(r, __opt.slow || 0)); if (__opt.fail > 0) { __opt.fail--; throw new Error('斷線'); } m.set(id, v); fire(); }, delete: async () => { m.delete(id); fire(); } }), onSnapshot: f => { cb = f; setTimeout(fire, 20); } });
    const ns = { db: { collection: col }, user: { id: async () => 'u1' }, mcp: { callTool: async (srv, tool, a) => { calls.push([tool, cl(a)]); if (tool !== 'get_values') return {}; return { payload: { values: /A2:ZZ2$/.test(a.range) ? [__opt.head] : __opt.rows } }; } } };
    window.claude = { use: async n => ns[n] || null };
  }, [list, opt || {}]);
  await p.goto('http://cloud.test/'); await p.waitForFunction(n => state.store === 'db' && state.sites.length === n, list.length); return { ctx, p, err };
}

test('雲端版：存檔慢或失敗時切換路口、刪除，修改都不會遺失', async () => {
  const { ctx, p, err } = await cloud(sites(3), { slow: 300 });
  await p.evaluate(async () => { openSite('demo0'); state.draft.note = '第一次'; state.dirty = true; flushSave(); await new Promise(r => setTimeout(r, 50)); state.draft.note = '第二次'; state.dirty = true; openSite('demo1'); });
  await wait(1200); A.equal(await p.evaluate(() => __m.get('demo0').note), '第二次');
  await p.evaluate(() => { __opt.slow = 0; __opt.fail = 1; state.draft.note = '重試'; state.dirty = true; return flushSave(); }); A.notEqual(await p.evaluate(() => __m.get('demo1').note), '重試'); A.match(await p.textContent('#syncText'), /自動重試/);
  await p.waitForFunction(() => __m.get('demo1').note === '重試', null, { timeout: 6000 });
  await p.evaluate(async () => { __opt.slow = 200; openSite('demo2'); state.draft.note = 'x'; state.dirty = true; flushSave(); await deleteSite('demo2'); }); await wait(600);
  A.deepEqual(await p.evaluate(() => [__m.has('demo2'), state.sites.length]), [false, 2]); A.deepEqual(err, []); await ctx.close();
});

test('雲端版寫總表：自己加的欄位不清空，0123、12-3 照原樣', async () => {
  const [one] = sites(1, 2); one.boxNo = '12-3'; const { ctx, p, err } = await cloud([one], { loc: { sheetId: 'x'.repeat(30), gid: 0, tab: '工作表1', folderId: '' }, head: ['機箱編號', '我的備註', '路口名稱', '路口識別碼（自動，勿改）'], rows: [['舊', '手寫內容', '舊名', 'demo0']] });
  await p.evaluate(async () => { while (!locReady || !LOC.sheetId) await new Promise(r => setTimeout(r, 50)); queueCloud('demo0'); clearTimeout(gasTimer); await pushCloud(); });
  const w = await p.evaluate(() => __calls.filter(c => c[0] === 'update_values').map(c => c[1])); A.equal(w.length, 1); A.deepEqual(w[0].values, [["'12-3", null, "'示範路0號口", 'demo0']]); A.deepEqual(err, []); await ctx.close();
});

test('圖面更新加快（v144）：找底圖不再完整排版，圖心／比例尺／方向和完整排版一樣，圖面內容不變', async () => {
  const s = await open(sites(1, 8)), r = await s.p.evaluate(() => {
    const base = state.sites[0], out = [], cp = f => { const d = JSON.parse(JSON.stringify(base)); f(d); return d; }, noBox = d => d.devices.forEach(x => { if (x.type === 'box') { delete x.lat; delete x.lng; } });
    const cases = { 一般: () => {}, 轉向: d => { d.rotDeg = 37; }, 拖底圖: d => { d.mapOff = { e: 12, n: -8 }; d.rotDeg = 20; }, 凍結圖心: d => { d.frame = { e: 5, n: 9 }; }, 比例尺: d => { d.scaleM = 80; }, 機箱沒定位: noBox, 機箱沒定位轉向: d => { noBox(d); d.rotDeg = 50; }, 機箱手放: d => { noBox(d); d.posV2 = 1; d.devices[0].pos = { x: 1, y: 0.5 }; }, 沒有設備: d => { d.devices = []; } };
    const pick = L => JSON.stringify([L.mPerIn, L.rcx, L.rcy, L.rot, L.piv, L.moff]);
    for (const [k, f] of Object.entries(cases)) { const d = cp(f), full = layoutSite(d, null), geo = layoutGeo(d); if (pick(full) !== pick(geo)) out.push(k); }
    openSite(base.id); const core = layoutCore; let n = 0; layoutCore = (...a) => { if (!a[3]) n++; return core(...a); }; refreshEditorBits(); layoutCore = core;
    return { out, n };
  });
  A.deepEqual(r, { out: [], n: 1 }); A.deepEqual(s.log.err, []); await s.close();
});

test('總表新北版表頭（v145）：新舊表頭都寫得進正確欄位，人工填的欄位不會被清空', async () => {
  const KEY = '路口識別碼（自動，勿改）', layout = await (async () => { const s = await open(sites(1)); const r = await s.p.evaluate(() => [SHEET_COLS.map(c => c.name), HEADERS]); await s.close(); return r; })();
  const [now, old] = layout; A.equal(now.length, 109); A.equal(new Set(now).size, 109); A.equal(now[0], '機箱類別'); A.equal(now[91], '備註03');
  for (const dup of ['分局', '所別', '行政區', '里別', '路口名稱', 'Y北緯', 'x東經', '方位', '拍攝模式']) A.equal(now.includes(dup), false);
  const run = async (hd, manual) => {
    const row = hd.map(h => h === manual ? '人工填' : '').concat(['demo0']), g = gasMock({ maxC: 130, grid: [[], [...hd, KEY], row] }), s = await open(sites(1), { gas: p => g.post(p) });
    const r = await s.p.evaluate(async () => { const c = gasCfg(); c.pending = { demo0: 'up' }; gasPut(c); await pushCloud(); clearTimeout(gasTimer); return [state.cloudErr, gasCfg().pending]; });
    A.deepEqual(r, [null, {}]); await s.close(); A.equal(g.header().length, hd.length + 1);
    return g.body().map(b => (h, k = 0) => b[[...hd, KEY].map((x, i) => x === h ? i : -1).filter(i => i >= 0)[k]]);
  };
  let [a, b] = await run(now, '繳費日期');
  A.equal(a('繳費日期'), '人工填'); A.equal(a('機關單位(分局)'), '示範分局'); A.equal(a('機關分岐單位\n(派出所)'), '示範所'); A.equal(a('區公所'), '示範區'); A.equal(a('村里'), '測試里');
  A.equal(a('機箱安裝路段(路口名稱)'), '示範路0號口'); A.equal(a('機箱安裝位置(安裝位置)'), '示範路0號'); A.equal(a('機箱緯度'), 25); A.equal(a('攝影機緯度'), 25.0001); A.equal(b('攝影機緯度'), 25.0003);
  A.equal(a('拍攝類型'), '全景'); A.equal(a('攝影機安裝位置'), '示範1'); A.equal(a('總數'), 1); A.equal(b(KEY), 'demo0');
  [a, b] = await run(old, 'DVS連接埠');
  A.equal(a('分局'), '示範分局'); A.equal(a('路口名稱'), '示範路0號口'); A.equal(a('Y北緯'), 25); A.equal(a('Y北緯', 1), 25.0001); A.equal(b('Y北緯', 1), 25.0003);
});

test('匯出總表 Excel（v145）：新北版表頭與顏色、資料在對的欄位、統計公式指到新的欄位', async () => {
  const s = await open(sites(2)), r = await s.p.evaluate(async () => {
    await needXlsx(); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await buildXlsx(state.sites, 'cam')); const w = wb.getWorksheet('工作表1'), st = wb.getWorksheet('統計'), hd = [], v = {};
    w.getRow(2).eachCell((c, i) => { hd.push(c.value); v[c.value] = [w.getCell(3, i).value, c.fill.fgColor.argb, c.font.color.argb, colName(i - 1), w.getCell(1, i).value.formula]; });
    return { hd, v, f: st.getCell(3, 3).value.formula, n: [2, 3, 4, 7].map(c => st.getCell(3, c).value.result), same: JSON.stringify(hd) === JSON.stringify(SHEET_COLS.map(c => c.name)) };
  });
  A.equal(r.same, true); A.deepEqual(r.v['機箱類別'].slice(0, 3), [null, 'FFFF0000', 'FFFFFFFF']); A.equal(r.v['機箱安裝路段(路口名稱)'][0], '示範路0號口'); A.equal(r.v['機箱數量'][0], 1);
  A.equal(r.v['村里'][0], '測試里'); A.match(r.f, new RegExp('\\$' + r.v['區公所'][3] + '\\$3.*\\$' + r.v['機箱數量'][3] + '\\$3')); A.match(r.v['機箱數量'][4], /^SUBTOTAL\(9,/); A.deepEqual(r.n, [2, 2, 4, 4]);
  A.deepEqual(s.log.err, []); await s.close();
});

test('總表攝影機三欄（v146）：往攝方位＝鏡頭朝向、安裝位置＝地址、攝影機類型', async () => {
  const s = await open(sites(1)), r = await s.p.evaluate(() => {
    const d = JSON.parse(JSON.stringify(state.sites[0])); d.arms = []; d.rotDeg = 0;
    const cam = o => Object.assign({ id: uid(), type: 'cam', kind: '全景' }, o);
    d.devices = [cam({ corner: 'NE' }), cam({ corner: 'SW', place: '示範路1號旁路燈桿' }), cam({ corner: 'NW', dir: '西南角' }), cam({ corner: 'C' }), cam({ corner: 'NE', place: '東南角', addr: '示範路2號' }),
      cam({ corner: 'NE', hdg: 0 }), cam({ corner: 'NE', hdg: 0, rot: 14 }), cam({ corner: 'SE', kind: '球型' }), cam({ corner: 'NE', ctype: '半球' }), cam({ corner: 'NE', ctype: '<b>' })];
    d.devices.forEach((x, i) => { x.pole = 'P' + i; x.code = 'T' + i; });
    const one = m => siteRows([d], m).rows.sort((a, b) => a[COL.S] < b[COL.S] ? -1 : 1).map(x => [x[COL.X], x[COL.AA], x[COL.AH]]), by = one('cam');
    d.rotDeg = 90; const turned = one('cam')[6][1]; d.rotDeg = 0;
    return { by, turned, lines: one('site')[0].map(v => String(v).split('\n').length) };
  });
  A.deepEqual(r.by, [[null, '西南方', '固定'], ['示範路1號旁路燈桿', '東北方', '固定'], [null, '西南方', '固定'], [null, null, '固定'], ['示範路2號', '西南方', '固定'],
    [null, '北方', '固定'], [null, '南方', '固定'], [null, '西北方', '球機'], [null, '西南方', '半球'], [null, '西南方', '固定']]);
  A.equal(r.turned, '東方'); A.deepEqual(r.lines, [10, 10, 10]);
  await s.p.evaluate(() => { openSite('demo0'); openDevDialog(state.draft.devices[1], { edit: true }); });
  const on = () => s.p.evaluate(() => document.querySelector('#devDlg [data-dlgpick="ctype"].on').dataset.v);
  A.equal(await on(), '固定'); await s.p.click('#devDlg [data-dlgpick="kind"][data-v="球型"]'); A.equal(await on(), '球機');
  await s.p.click('#devDlg [data-dlgpick="ctype"][data-v="360"]'); A.equal(await on(), '360'); A.equal(await s.p.evaluate(() => state.draft.devices[1].ctype), '360');
  if (process.env.SHOT) await s.p.screenshot({ path: process.env.SHOT });
  A.deepEqual(s.log.err, []); await s.close();
});

test('首頁收合（v148）：路口清單在最前面、收合狀態會記住；總表沒寫成功時收起來也看得到，點了會打開', async () => {
  const s = await open(sites(2), { folds: false, gas: p => ({ ok: false, error: '測試失敗' }) }), p = s.p, vis = q => p.locator(q).isVisible();
  A.deepEqual([await vis('#sites'), await vis('#btnXlsx'), await vis('#btnUpload'), await vis('#cloudWarn'), await vis('#filters')], [true, false, false, false, false]);
  await p.click('#foldOut>summary'); A.equal(await vis('#btnXlsx'), true); await wait(200);
  await p.reload(); await p.waitForFunction(() => state.sites.length === 2); A.deepEqual([await vis('#btnXlsx'), await vis('#btnUpload')], [true, false]);
  await p.evaluate(() => { state.cloudErr = '測試失敗'; renderCloud(); }); A.equal(await vis('#cloudWarn'), true);
  await p.click('#cloudWarn'); A.deepEqual([await vis('#btnUpload'), /測試失敗/.test(await p.textContent('#cloudStatus')), await vis('#cloudStatus')], [true, true, true]);
  await p.click('#btnFilt'); await p.selectOption('#fDist', { index: 1 }); A.equal(await p.textContent('#btnFilt'), '篩選中');
  await p.click('.site'); A.equal(await vis('#fabBtn'), true); await p.click('#fabBtn'); await p.click('[data-jump="tab:map"]'); A.equal(await p.evaluate(() => state.tab), 'map');
  await p.click('#btnBack'); await p.click('#galBtn'); A.equal(await vis('#gal'), true); A.deepEqual(s.log.err, []); await s.close();
});

test('號誌桿、車牌轉動後匯出 Visio：角度＝範本原本的角度＋圖面上的角度（v150 以前號誌桿差 90 度）', async () => {
  const s = await open(sites(1)), r = await s.p.evaluate(async () => {
    const top = x => { const sh = new DOMParser().parseFromString(x, 'text/xml').getElementsByTagName('Shape')[0], a = [...sh.children].find(c => c.getAttribute('N') === 'Angle'); return a ? +a.getAttribute('V') : 0; };
    const d = normalize({ lat: 25, lng: 121.5, devices: [{ id: 'a', type: 'sig', corner: 'NE', rot: 30 }, { id: 'b', type: 'cam', kind: '車牌', corner: 'SW', rot: 30 }] });
    await needZip(); const z = await JSZip.loadAsync(await buildVsdx([{ site: d, map: null }])), own = {};
    const rel = new DOMParser().parseFromString(await z.file('visio/masters/_rels/masters.xml.rels').async('string'), 'text/xml'), to = {}; [...rel.getElementsByTagName('Relationship')].forEach(e => { to[e.getAttribute('Id')] = e.getAttribute('Target'); });
    for (const m of new DOMParser().parseFromString(await z.file('visio/masters/masters.xml').async('string'), 'text/xml').getElementsByTagName('Master')) { const id = m.getAttribute('ID'); own[id] = top(await z.file('visio/masters/' + to[m.getElementsByTagName('Rel')[0].getAttribute('r:id')]).async('string')); }
    const pg = new DOMParser().parseFromString(await z.file('visio/pages/page1.xml').async('string'), 'text/xml');
    const out = ['68', '29'].map(id => { const sh = [...pg.getElementsByTagName('Shape')].find(e => e.getAttribute('Master') === id), a = [...sh.children].find(c => c.getAttribute('N') === 'Angle'); return +(+a.getAttribute('V') - own[id]).toFixed(5); });
    return out;
  });
  A.deepEqual(r, [-0.5236, -0.5236]); await s.close();   // 圖面順時針 30 度
});
