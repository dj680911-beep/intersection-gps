// kani 2026-12-30「跟著我走」。執行：node --test tests/follow.test.js（全部虛構資料）
// 正式版還沒有這個功能時，改測試用版（try/index.html）
{ const fs = require('fs'), path = require('path'), ix = path.join(__dirname, '../index.html'); if (!process.env.APP_HTML && !/function fwOpen\(/.test(fs.readFileSync(ix, 'utf8'))) process.env.APP_HTML = path.join(__dirname, '../try/index.html'); }
const H = require('./app-helper'), { A, gasMock, sites, open } = H;
const test = (name, fn) => H.test(name, { timeout: 60000 }, fn);
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} 應該接近 ${b}`);
const HDR = ['識別碼', '設備種類', '設備編號', '路口名稱', '地址', '北緯', '東經', '附掛位置', '拍攝方向', '位置狀態', '備註', '更新時間'];
// 不連 GPS：直接餵讀數
const start = p => p.evaluate(() => { if (TRY_BUILD) { const c = gasCfg(); if (c.url) { c.tryOk = c.url; gasPut(c); } } fwStart = () => {}; loadRefs = async () => [{ k: 't', e: 10, n: 5, no: 'T123', src: '開放資料' }]; osmAddress = async () => '示範路12號'; autoRoads = async () => {}; geoFill = async () => {};
  window.gps = (la, lo, acc, o = {}) => { const n = Date.now; if (o.dt) { window.__dt = (window.__dt || 0) + o.dt; } Date.now = () => n(); fwGps({ coords: { latitude: la, longitude: lo, accuracy: acc, speed: o.speed ?? null } }); }; });
const T = 1 / 111320;

test('手機朝向：平拿、斜拿、直立都算出同一個方向；磁北修正；iPhone 用指南針校正', async () => {
  const s = await open([]), r = await s.p.evaluate(() => { const o = []; for (const b of [0, 30, 60, 89, 100]) o.push(fwHeadOf(330, b, 0, 0)); o.push(fwHeadOf(330, 0, 0, 90), fwHeadOf(0, 180, 0, 0) === null ? 0 : 1);
    fw.open = false; fw.c = { lat: 25.04, lng: 121.5 }; fw.trim = 0; fw.iosOff = null; fwOrient({ alpha: 100, beta: 10, gamma: 0, webkitCompassHeading: 40, webkitCompassAccuracy: 5 }); o.push(fw.raw); fwOrient({ alpha: 80, beta: 85, gamma: 0, webkitCompassHeading: 200, webkitCompassAccuracy: 5 }); o.push(fw.raw, fwDecl(22.63)); return o; });
  r.slice(0, 5).forEach(v => near(v, 30, 0.01)); near(r[5], 120, 0.01); near(r[7], 40 - 5.07, 0.01, 'iPhone 平拿'); near(r[8], 60 - 5.07, 0.01, 'iPhone 直立不跟著亂跳'); near(r[9], -4.36, 0.03); await s.close();
});

test('GPS：跳點不採用；站著不動取平均；誤差不誇大；走動時跟上', async () => {
  const s = await open([]), p = s.p; await start(p);
  const r = await p.evaluate(T => { fwOpen(); const o = []; gps(25, 121.5, 10); gps(25 + 4 * T, 121.5, 10); o.push((fw.me.lat - 25) / T, fw.me.acc); gps(25.02, 121.5, 10); o.push((fw.me.lat - 25) / T); gps(25 + 60 * T, 121.5, 10, { speed: 1.5 }); return o; }, T);
  near(r[0], 2, 0.1); A.equal(r[1], 10); near(r[2], 2, 0.1, '跳點'); await s.close();
});

test('校正位置：之後的讀數一起修正；離太遠、差太多、過期都不套用；飄走的讀數不採用', async () => {
  const s = await open([]), p = s.p; await start(p);
  const r = await p.evaluate(T => { const o = [], n = () => o.push((fw.me.lat - 25) / T); fwOpen(); gps(25, 121.5, 8); fwAim({ mode: 'me', title: 'x' }); o.push(fwAimOk()); fw.c = { lat: 25 + 6 * T, lng: 121.5 }; fw.aim.moved = 1; fwAimDone(); n(); gps(25, 121.5, 8, { speed: 0 }); n(); gps(25 + 30 * T, 121.5, 8, { speed: 1.4 }); n();
    gps(25 + 45 * T, 121.5, 8, { speed: 0 }); n(); const was = fw.corr.lat; fwCalib({ lat: 25 + 200 * T, lng: 121.5 }); o.push(fw.corr.lat === was); fw.corr.t -= 700000; gps(25 + 30 * T, 121.5, 8, { speed: 1.4 }); n(); o.push(fw.corr); return o; }, T);
  A.equal(r[0], false, '要先拖過地圖才能校正'); [6, 6, 36, 36].forEach((v, i) => near(r[i + 1], v, 0.2)); A.equal(r[5], true); near(r[6], 30, 0.2); A.equal(r[7], null); await s.close();
});

const drag = async p => { const b = await p.locator('#fwMap').boundingBox(), x = b.x + 90, y = b.y + b.height / 2 + 60; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 20, y + 15, { steps: 4 }); await p.mouse.up(); };
test('加設備一定要用準星：GPS 很準、校正過、先拖過地圖都不能跳過', async () => {
  const s = await open([]), p = s.p; await start(p); await p.evaluate(() => { fwOpen(); gps(25, 121.5, 15); }); A.match(await p.textContent('#fwPill'), /校正位置/); await p.evaluate(() => gps(25, 121.5, 3)); await p.click('[data-fw=add]'); A.ok(await p.isDisabled('#fwAimOk')); await p.click('[data-fw=aimno]');
  await drag(p); A.equal(await p.evaluate(() => fw.follow), false); await p.click('[data-fw=add]'); A.ok(await p.isDisabled('#fwAimOk')); await drag(p); A.ok(!await p.isDisabled('#fwAimOk')); await p.click('[data-fw=me]'); A.ok(await p.isDisabled('#fwAimOk')); await p.click('[data-fw=aimno]');
  await p.click('[data-fw=calib]'); await p.waitForSelector('[data-fw=ref]', { state: 'attached' }); await p.evaluate(() => $('[data-fw=ref]').click()); await p.click('#fwAimOk'); A.match(await p.textContent('#fwPill'), /已校正/); await p.click('[data-fw=add]'); A.ok(await p.isDisabled('#fwAimOk')); A.equal(await p.evaluate(() => state.sites.length), 0); A.deepEqual(s.log.err, []); await s.close();
});

test('地圖投影：畫面座標和經緯度來回一致（旋轉、傾斜都一樣），標記位置跟 CSS 畫面相同', async () => {
  const s = await open([]), p = s.p; await start(p);
  const r = await p.evaluate(() => { fwOpen(); gps(25.04, 121.5, 5); fw.h = 37; const V = fwView(), a = fwUnproj(V, 80, 60), b = fwProj(V, a[0], a[1]); fw.up = 0;
    const w = $('#fwWorld'), [cx, cy] = fwPx(fw.c.lat, fw.c.lng); cancelAnimationFrame(fw.raf); fw.raw = null; fw.rot = 37; fwDraw(); const e = document.createElement('div'); e.style.cssText = `position:absolute;width:0;height:0;left:${cx + a[0] - fw.o[0]}px;top:${cy + a[1] - fw.o[1]}px`; w.appendChild(e); const q = e.getBoundingClientRect(), m = $('#fwMap').getBoundingClientRect(), g = fwLL(...fwPx(25.04, 121.5)); return [b, [q.left - m.left, q.top - m.top], g]; });
  near(r[0][0], 80, 0.01); near(r[0][1], 60, 0.01); near(r[1][0], 80, 1.5, 'CSS'); near(r[1][1], 60, 1.5, 'CSS'); near(r[2].lat, 25.04, 1e-6); await s.close();
});

test('GPS 誤差超過 20 公尺：要先用準星對準才能加；點參考點直接用它的位置和編號', async () => {
  const s = await open([]), p = s.p; await start(p);
  await p.evaluate(() => { fwOpen(); gps(25.04, 121.5, 35); }); A.equal(await p.locator('#fwCross').isVisible(), false); await p.click('[data-fw=add]'); { await p.waitForTimeout(600); A.ok(await p.locator('#fwCross svg').isVisible(), '準星要看得到'); const c = await p.locator('#fwCross svg').boundingBox(), m = await p.locator('#fwMap').boundingBox(); near(c.x + c.width / 2, m.x + m.width / 2, 1); near(c.y + c.height / 2, m.y + m.height / 2, 1); A.ok(await p.evaluate(() => { const r = $('#fwMap').getBoundingClientRect(), e = $('#fwCross'); e.style.pointerEvents = 'auto'; const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); e.style.pointerEvents = ''; return e.contains(top); }), '準星不能被蓋住'); } A.ok(await p.isDisabled('#fwAimOk')); A.equal(await p.evaluate(() => state.sites.length), 0);
  await p.waitForSelector('[data-fw=ref]', { state: 'attached' }); await p.evaluate(() => $('[data-fw=ref]').click()); A.ok(!await p.isDisabled('#fwAimOk')); await p.click('#fwAimOk'); await p.click('[data-fw=q][data-k=box][data-v="1"]'); await p.click('[data-fw=addok]');
  const d = await p.evaluate(() => state.draft.devices[0]); A.equal(d.type, 'box'); A.equal(d.pole, 'T123'); A.equal(d.mount, '台電桿'); A.equal(d.llFrom, 'ref'); near((d.lat - 25.04) / T, 5, 0.6);
  await p.reload(); await p.waitForFunction(() => state.sites.length === 1); A.equal(await p.evaluate(() => state.sites[0].devices.map(x => x.type).sort().join()), 'box,tpc'); A.deepEqual(s.log.err, []); await s.close();
});

test('只放一個元件：桿子、民宅、網路點、公梯、文字都放在準星位置，圖面看得到、存檔還在', async () => {
  const s = await open([]), p = s.p; await start(p); await p.evaluate(() => { loadRefs = async () => []; fwOpen(); gps(25.04, 121.5, 5); });
  const T9 = ['house', 'cht', 'lamp', 'tpc', 'lead', 'sig', 'net', 'ladder', 'rsign', 'label'], at = [];
  for (const [i, t] of T9.entries()) { await p.click('[data-fw=add]'); await p.evaluate(i => { fw.c = { lat: 25.04 + (i % 3 - 1) * 0.00025, lng: 121.5 + ((i / 3 | 0) - 1) * 0.0003 }; fw.aim.moved = 1; fwAimTxt(); }, i); at.push(await p.evaluate(() => [+fw.c.lat.toFixed(6), +fw.c.lng.toFixed(6)])); await p.click('#fwAimOk'); await p.click(t === 'sig' ? '[data-fw=sk][data-k="單支"]' : `[data-fw=solo][data-k=${t}]`);
    if (t === 'house') { await p.waitForTimeout(80); A.equal(await p.inputValue('#fwSheet [data-fx=no]'), '12號'); await p.fill('#fwSheet [data-fx=no]', '78號'); } if (t === 'cht') await p.fill('#fwSheet [data-fx=no]', 'P5');
    if (t === 'label') { await p.click('[data-fw=addok]'); A.equal(await p.evaluate(() => state.draft.devices.length), 9, '沒寫字不能加'); await p.fill('#fwSheet [data-fx=text]', '示範文字'); } await p.click('[data-fw=addok]'); await p.waitForFunction(n => state.draft.devices.length === n, i + 1); }
  await p.click('[data-fw=add]'); await drag(p); await p.click('#fwAimOk'); await p.click('[data-fw=q][data-k=box][data-v="1"]'); await p.click('[data-fw=solo][data-k=house]'); A.equal(await p.evaluate(() => state.fx.solo), undefined); await p.click('[data-fw=addno]');
  const r = await p.evaluate(() => { const d = state.draft; fxSiteFromDevs(d); fxAutoScale(d); const L = layoutSite(d, null), svg = renderSVG(L); return { dev: d.devices.map(x => [x.type, x.lat, x.lng, x.llFrom]), stars: L.items.filter(x => x.kind === 'star').length, t: ['78號', 'P5', '示範文字', '路牌桿1'].map(t => svg.includes(t)), h: d.devices[0].place, c: [d.lat, d.lng], svg }; });
  A.deepEqual(r.dev, T9.map((t, i) => [t, ...at[i], 'aim'])); A.equal(r.stars, 6, "桿子才畫 ★"); A.deepEqual(r.t, [true, true, true, true]); if (process.env.SVG) require('fs').writeFileSync(process.env.SVG, r.svg);
  await p.reload(); await p.waitForFunction(() => state.sites.length === 1); A.deepEqual(await p.evaluate(() => state.sites[0].devices.map(x => [x.type, x.lat, x.lng, x.llFrom])), r.dev); A.deepEqual(s.log.err, []); await s.close();
});

test('號誌桿：單支、90 度、180 度三種樣式和橫臂方向；桿子的圓圈在定位點上；舊資料照舊', async () => {
  const s = await open([]), p = s.p; await start(p); await p.evaluate(() => { loadRefs = async () => []; fwOpen(); gps(25.04, 121.5, 5); fw.raw = 0; fw.compassAt = Date.now() + 1e6; });
  for (const [i, k] of ['單支', '90度', '180度'].entries()) { await p.click('[data-fw=add]'); await p.evaluate(i => { fw.c = { lat: 25.04 + (i - 1) * 0.0004, lng: 121.5 }; fw.aim.moved = 1; fwAimTxt(); }, i); await p.click('#fwAimOk'); A.equal(await p.locator('#fwSheet [data-fw=sk]').count(), 3); await p.click(`[data-fw=sk][data-k="${k}"]`); if (i === 1) await p.click('[data-fw=skh]'); await p.click('[data-fw=addok]'); await p.waitForFunction(n => state.draft.devices.length === n, i + 1); }
  const r = await p.evaluate(async () => { const d = state.draft; fxSiteFromDevs(d); fxAutoScale(d); const L = layoutSite(d, null), S = L.items.filter(x => x.kind === 'star'), M = L.items.filter(x => ['68', '2', '6'].includes(x.master)); const off = M.map(m => { const o = POLE_AT[m.master], k = m.w / VTPL.masters[m.master].w, a = m.angle || 0, x = m.x + (o[0] * Math.cos(a) - o[1] * Math.sin(a)) * k, y = m.y + (o[0] * Math.sin(a) + o[1] * Math.cos(a)) * k; return Math.min(...S.map(t => Math.hypot(t.x - x, t.y - y))); });
    const old = layoutSite(normalize({ lat: 25, lng: 121.5, devices: [{ id: 'a', type: 'sig', corner: 'NE' }] }), null).items.find(x => x.master === '68'), b = await buildVsdx([{ site: d }]), z = await JSZip.loadAsync(b), pg = await z.file('visio/pages/page1.xml').async('string'), rel = await z.file('visio/pages/_rels/page1.xml.rels').async('string');
    return { k: d.devices.map(x => [x.sk, x.hdg]), m: M.map(x => [x.master, Math.round((x.angle || 0) * 180 / Math.PI)]), off, old: old && +(old.w / VTPL.masters['68'].w).toFixed(2), v: ['68', '2', '6'].map(i => pg.includes(`Master="${i}"`) && rel.includes(`rIdM${i}"`)) }; });
  A.deepEqual(r.k, [['單支', null], ['90度', 0], ['180度', null]].map(x => x[1] == null ? [x[0], undefined] : x)); A.deepEqual(r.m.sort(), [['2', -90], ['6', 0], ['68', 0]]); r.off.forEach(v => near(v, 0, 0.005, '圓圈')); A.equal(r.old, 1.5); A.deepEqual(r.v, [true, true, true]); A.deepEqual(s.log.err, []); await s.close();
});

test('加號誌桿一定先問種類：加設備選附掛桿子、自動畫、設備分頁都要選；選了就畫出來，也可以不畫桿子', async () => {
  const s = await open([]), p = s.p; await start(p); await p.evaluate(() => { loadRefs = async () => []; fwOpen(); gps(25.04, 121.5, 5); });
  const go = async q => { await p.click('[data-fw=add]'); await drag(p); await p.click('#fwAimOk'); await p.selectOption('#fwSheet [data-fx=mount]', '號誌桿'); A.equal(await p.locator('#fwSheet [data-fw=msk]').count(), 4); A.equal(await p.locator('#fwSheet [data-fw=msk].on').count(), 0, '沒有預設'); if (q) await p.click(`#fwSheet [data-fw=q][data-k=${q}][data-v="1"]`); await p.click('[data-fw=addok]'); A.match(await p.textContent('body'), /請先選號誌桿種類/); };
  const types = () => p.evaluate(() => state.draft ? state.draft.devices.filter(x => x.type !== 'range').map(x => x.type + (x.sk || '')) : []);
  await go('pano'); A.deepEqual(await types(), []); await p.click('#fwSheet [data-fw=msk][data-k="90度"]'); await p.click('[data-fw=addok]'); await p.waitForFunction(() => state.draft.devices.some(x => x.type === 'sig')); A.deepEqual(await types(), ['cam', 'sig90度']);
  A.ok(await p.evaluate(() => { const [c, g] = ['cam', 'sig'].map(t => state.draft.devices.find(x => x.type === t)); return c.lat === g.lat && c.lng === g.lng && g.llFrom === 'aim' && !g.at; }));
  await go('box'); await p.click('#fwSheet [data-fw=msk][data-k="不畫桿子"]'); await p.click('[data-fw=addok]'); await p.waitForFunction(() => state.draft.devices.some(x => x.type === 'box')); A.deepEqual(await types(), ['cam', 'sig90度', 'box']);
  await go(''); await p.click('#fwSheet [data-fw=msk][data-k="180度"]'); await p.click('[data-fw=addok]'); await p.waitForFunction(() => state.draft.devices.filter(x => x.type === 'sig').length === 2); A.deepEqual((await types()).slice(-1), ['sig180度']);
  // 自動畫、設備分頁
  const r = await p.evaluate(async () => { const d = state.draft, n = () => d.devices.length; fwClose(); const fx = fxOf(d); fx.mount = '號誌桿'; fx.qty = { pano: 1 }; const a = n(); await fxAdd(); const b = n(), m = fx.msg && fx.msg.text; fxOf(d).sk = '單支'; await fxAdd(); const g = d.devices.filter(x => x.type === 'sig').pop(); const kinds = [...document.querySelectorAll('#secAdd [data-add=sig]')].map(x => x.dataset.sk2); addFromBtn({ dataset: { add: 'sig', sk2: '180度' } }); return { same: a === b, m, sk: g.sk, at: !!g.at, kinds, last: d.devices[d.devices.length - 1].sk }; });
  A.deepEqual(r, { same: true, m: '請先選號誌桿種類（單支、90 度、180 度）', sk: '單支', at: true, kinds: ['單支', '90度', '180度'], last: '180度' }); A.deepEqual(s.log.err, []); await s.close();
});

test('路牌桿：可以當附掛位置，圖面和 Visio 都寫「牌」', async () => {
  const s = await open([]), p = s.p; await start(p); await p.evaluate(() => { loadRefs = async () => []; fwOpen(); gps(25.04, 121.5, 5); }); await p.click('[data-fw=add]'); await drag(p); await p.click('#fwAimOk'); await p.selectOption('#fwSheet [data-fx=mount]', '路牌桿'); await p.click('[data-fw=q][data-k=pano][data-v="1"]'); await p.click('[data-fw=addok]');
  const r = await p.evaluate(() => { const d = state.draft, L = layoutSite(d, null); d.devices.push({ id: 'z', type: 'rsign', lat: d.devices[0].lat, lng: d.devices[0].lng, llFrom: 'aim', corner: 'NE' }); const L2 = layoutSite(d, null); const f = l => flattenMasters(l.items); return [d.devices[0].mount, f(L).filter(x => x.glyph === '牌').length, f(L2).filter(x => x.master === '9').length, cleanMount('路牌'), exType('路牌桿') && exType('路牌桿').type]; });
  A.deepEqual(r, ['路牌桿', 1, 1, '路牌桿', 'rsign']); A.deepEqual(s.log.err, []); await s.close();
});

test('在地圖上拖動元件：按住才會動、同一點一起移、可放回原位、快速滑動是拖地圖', async () => {
  const s = await open([]), p = s.p; await start(p); await p.evaluate(() => { loadRefs = async () => []; fwOpen(); gps(25.04, 121.5, 5); });
  await p.click('[data-fw=add]'); await drag(p); await p.click('#fwAimOk'); await p.selectOption('#fwSheet [data-fx=mount]', '其他桿'); await p.click('[data-fw=q][data-k=box][data-v="1"]'); await p.click('[data-fw=q][data-k=pano][data-v="1"]'); await p.click('[data-fw=addok]'); await p.waitForFunction(() => state.draft.devices.length > 1); await p.evaluate(() => { fw.follow = false; fw.c = { lat: state.draft.devices[0].lat, lng: state.draft.devices[0].lng }; state.draft.devices.push({ id: 'far', type: 'house', place: '1號', lat: 25.0403, lng: 121.5003, llFrom: 'aim', corner: 'NE' }, { id: 'old', type: 'cht', ex: 'q1', old: 1, lat: fw.c.lat, lng: fw.c.lng, llFrom: 'exist', corner: 'NE' }); fwPins(); fwKick(); }); await p.waitForTimeout(300);
  const pos = () => p.evaluate(() => state.draft.devices.filter(x => x.type !== 'range').map(x => [x.id, x.lat, x.lng])), P0 = await pos(), box = async () => { const b = await p.locator('.fw-pin[data-fw=dev]').first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  let [x, y] = await box(); const c0 = await p.evaluate(() => fw.c.lat); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y + 40, { steps: 5 }); await p.mouse.up(); A.deepEqual(await pos(), P0, '快速滑動不能移到元件'); A.notEqual(await p.evaluate(() => fw.c.lat), c0); A.equal(await p.evaluate(() => fw.mv), null);
  await p.waitForTimeout(100); [x, y] = await box(); await p.mouse.move(x, y); await p.mouse.down(); await p.waitForTimeout(450); const want = await p.evaluate(([x, y]) => { const m = $('#fwMap').getBoundingClientRect(), V = fwView(), a = fwUnproj(V, x - m.left, y - m.top), b = fwUnproj(V, x - m.left + 40, y - m.top - 30), w = fw.mv.w, q = fwLL(w[0] + b[0] - a[0], w[1] + b[1] - a[1]); return [q.lat, q.lng]; }, [x, y]);
  await p.mouse.move(x + 40, y - 30, { steps: 6 }); await p.mouse.up(); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }); A.match(await p.textContent('#fwBar'), /2 個一起移/); let q = await pos(); near(q[0][1], want[0], 3e-6); near(q[0][2], want[1], 3e-6); A.deepEqual(q[1].slice(1), q[0].slice(1)); A.deepEqual(q.slice(2), P0.slice(2), '別的位置和既有設備不動');
  const scr = () => p.evaluate(() => { const c = fwPx(fw.c.lat, fw.c.lng); fw.k0 = Math.pow(2, fw.z - 19); return [(fw.mv.w[0] - c[0]) * fw.k0, (fw.mv.w[1] - c[1]) * fw.k0]; }), a = await scr(); await p.click('[data-fw=zin]'); const b = await scr(); near(a[0], b[0], 1); near(a[1], b[1], 1);
  await drag(p); A.notDeepEqual((await pos())[0], q[0], '手指不壓在圖示上也能微調'); await p.click('[data-fw=mvno]'); A.deepEqual(await pos(), P0); A.equal(await p.evaluate(() => fw.mv), null);
  await p.evaluate(() => fwDevSheet(state.draft.devices[0].id)); await p.click('[data-fw=mvgo]'); await drag(p); await p.click('[data-fw=mvok]'); q = await pos(); A.notDeepEqual(q[0], P0[0]); A.equal(await p.evaluate(() => state.draft.devices[0].llFrom), 'aim'); A.equal(await p.evaluate(() => fwMvStart('old')), false); await p.evaluate(() => fwClose()); await p.reload(); await p.waitForFunction(() => state.sites.length === 1); A.equal(await p.evaluate(() => state.sites[0].devices[0].lat), q[0][1]); A.deepEqual(s.log.err, []); await s.close();
});

test('底圖：預設電子地圖（之前存過航照預設值的也一樣），一鍵換航照並記住', async () => {
  const s = await open([]), p = s.p; await start(p); const src = () => p.evaluate(() => [...fw.want][0].split('/')[0]);
  await p.evaluate(() => { localStorage.setItem(FW_KEY, JSON.stringify({ layer: 'PHOTO2', tilt: 20 })); fwOpen(); gps(25.04, 121.5, 5); }); await p.waitForFunction(() => fw.want && fw.want.size); A.equal(await src(), 'EMAP');
  await p.click('#fwSide [data-fw=layer]'); await p.waitForFunction(() => [...fw.want][0].startsWith('PHOTO2')); A.match(await p.textContent('#fwSide [data-fw=layer]'), /電子/); await p.evaluate(() => { fwClose(); fwOpen(); gps(25.04, 121.5, 5); }); await p.waitForFunction(() => [...fw.want][0].startsWith('PHOTO2'));
  await p.click('[data-fw=view]'); await p.click('#fwSheet [data-fw=layer][data-k=EMAP]'); A.equal(await p.getAttribute('#fwSheet [data-k=EMAP]', 'aria-pressed'), 'true'); await p.waitForFunction(() => [...fw.want][0].startsWith('EMAP')); A.deepEqual(s.log.err, []); await s.close();
});

test('附近有建檔路口：先問接續；取消加設備不留空白路口', async () => {
  const s = await open(sites(1)), p = s.p; await start(p);
  await p.evaluate(() => { fwOpen(); gps(25.0002, 121.5, 5); }); A.match(await p.textContent('#fwBar'), /接續「示範路0號口」/); await p.click('[data-fw=contno]'); await p.click('[data-fw=add]'); await drag(p); await p.click('#fwAimOk'); await p.click('[data-fw=addno]');
  A.equal(await p.evaluate(() => state.sites.length), 1); await p.evaluate(() => { fwClose(); fwOpen(); gps(25.0002, 121.5, 5); }); await p.click('[data-fw=cont]'); A.equal(await p.evaluate(() => state.draft.id), 'demo0'); A.deepEqual(s.log.err, []); await s.close();
});

test('既有設備：分批下載、查周邊、勾選不重複、數量一起算、灰色既設、取消勾選可以勾回來', async () => {
  const rows = [['', '機箱', 'M1', '甲路口', '示範路1號', 25.0401, 121.5, '', '', '已確認', '', ''], ['', '車牌攝影機', '0012', '甲路口', '示範路2號', 25.0402, 121.5001, '號誌桿', '東北', '', '=1+1', ''], ['', '看不懂的東西', 'X', '', '', '', '', '', '', '', '', ''], ['', '全景攝影機', 'C9', '', '示範路9號', '', '', '', '', '待確認', '', '']];
  const g = gasMock({ exist: [HDR, ...rows] }), s = await open([], { gas: p => g.post(p) }), p = s.p; await start(p);
  await p.evaluate(() => { fwOpen(); gps(25.04, 121.5, 5); }); await p.click('[data-fw=near]'); await p.click('[data-fw=dl]'); await p.waitForSelector('[data-fwex]');
  A.equal(await p.locator('[data-fwex]').count(), 2); A.match(await p.textContent('#fwNearL'), /C9（位置待確認）/); A.ok(g.exist().slice(1, 3).every(r => /^ex/.test(r[0])));
  for (let i = 0; i < 2; i++) await p.locator('[data-fwex]').nth(i).check(); await p.click('[data-fw=shut]');
  let r = await p.evaluate(() => { fwPick(exRows()[0], true); const d = state.draft, c = counts(d), L = layoutSite(d, null), svg = renderSVG(L), R = siteRows([d], 'cam'); return [d.devices.length, c.box, c.plate, (svg.match(/>既設</g) || []).length, /url\(#oldGray\)/.test(svg), R.rows.length, d.devices[1].hdg, d.devices[1].label]; });
  A.deepEqual(r, [2, 1, 1, 2, true, 1, 45, '0012']);
  await p.click('[data-fw=list]'); await p.locator('[data-fwon]').nth(0).click(); A.equal(await p.evaluate(() => state.draft.devices.length), 1); await p.locator('[data-fwon]').nth(1).click(); A.equal(await p.evaluate(() => state.draft.devices.length), 2);
  await p.locator('[data-fw=gray]').first().click(); A.equal(await p.evaluate(() => (renderSVG(layoutSite(state.draft, null)).match(/>既設</g) || []).length), 1); A.deepEqual(s.log.err, []); A.deepEqual(s.log.csp, []); await s.close();
});

test('校正位置：存手機、存回試算表只改那一筆；別人改過先問；下載失敗保留舊資料', async () => {
  const g = gasMock({ exist: [HDR, ['a1', '機箱', 'M1', '', '示範路1號', '', '', '', '', '待確認', '自己的備註', ''], ['a2', '機箱', 'M2', '', '', 25.041, 121.5, '', '', '', '', '']] }); let fail = 0;
  const s = await open([], { gas: p => fail ? 'abort' : g.post(p) }), p = s.p; await start(p);
  await p.evaluate(async () => { fwOpen(); gps(25.04, 121.5, 5); fwNearSheet(); }); await p.click('[data-fw=dl]'); await p.waitForFunction(() => ex.db); await p.fill('[data-fwr=q]', '示範路'); await p.click('[data-fw=exaim][data-id=a1]'); await drag(p); const at = await p.evaluate(() => [+fw.c.lat.toFixed(6), +fw.c.lng.toFixed(6)]); await p.click('#fwAimOk'); await p.waitForSelector('[data-fw=exsave]');
  fail = 1; await p.evaluate(() => exDownload($('[data-fw=dl]'))); A.equal(await p.evaluate(() => ex.db.rows.length), 2); fail = 0;
  await p.click('[data-fw=exsave]'); await p.waitForFunction(() => !Object.keys(ex.fix).length); A.deepEqual(g.exist()[1].slice(5, 11), [...at, '', '', '已確認', '自己的備註']); A.equal(g.exist()[2][5], 25.041);
  g.exist()[2][5] = 25.05; await p.evaluate(async () => { await exFix('a2', { lat: 25.0411, lng: 121.5 }); }); await p.click('[data-fw=exsave]'); await p.waitForSelector('[data-fw=exmine]'); A.equal(g.exist()[2][5], 25.05); await p.click('[data-fw=exmine]'); await p.waitForFunction(() => !Object.keys(ex.fix).length); A.equal(g.exist()[2][5], 25.0411);
  await p.evaluate(() => exFix('a2', { lat: 25.0412, lng: 121.5 })); g.exist()[2][5] = 25.06; await p.evaluate(() => exDownload($('[data-fw=dl]'))); await p.click('[data-fw=exsave]'); await p.waitForSelector('[data-fw=extheirs]'); A.equal(g.exist()[2][5], 25.06, '校正後別人改過、又重新下載，還是要先問'); await p.click('[data-fw=extheirs]'); await p.waitForFunction(() => !Object.keys(ex.fix).length); near(await p.evaluate(() => exRows().find(x => x.id === 'a2').lat), 25.06, 1e-9);
  A.deepEqual(s.log.err, []); await s.close();
});

test('匯入 Excel：欄位名稱不同也對得到、TWD97 座標、密碼欄不列出、確認後才取代', async () => {
  const s = await open([]), p = s.p; await start(p);
  await p.evaluate(async () => { fwOpen(); gps(25.0372, 121.515, 5); await needXlsx(); const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('清冊'); ws.addRow(['設備清冊']); ws.addRow(['類別', '編號', '設置地點', 'Y', 'X', '連線密碼']); ws.addRow(['攝影機', 'K-1', '<img src=x onerror=alert(1)>路', 2770000, 302000, 'secret']); await exReadXlsx(new File([await wb.xlsx.writeBuffer()], 'a.xlsx')); });
  A.equal(await p.evaluate(() => ex.db), null); A.doesNotMatch(await p.textContent('#fwSheet'), /連線密碼/); await p.click('[data-fw=impok]'); await p.waitForFunction(() => ex.db);
  const r = await p.evaluate(() => ({ r: ex.db.rows[0], j: JSON.stringify(ex.db), img: document.querySelectorAll('#fwSheet img').length })); near(r.r.lat, 25.0372, 1e-3); A.equal(r.r.no, 'K-1'); A.doesNotMatch(r.j, /secret/); A.equal(r.img, 0); A.deepEqual(s.log.err, []); await s.close();
});

test('街景：有金鑰才嵌入、走 15 公尺才換、收合不載入；沒金鑰只給外部連結', async () => {
  const s = await open([]), p = s.p; await start(p);
  const r = await p.evaluate(T => { const o = []; fwOpen(); gps(25.04, 121.5, 5); fwSvTick(); o.push(document.querySelectorAll('#fwSv iframe').length); fwSet({ key: 'k'.repeat(39) }); fwSvBar(); fwSvTick(); const f = () => { const l = [...document.querySelectorAll('#fwSv iframe')]; return l.length ? l[0].src : ''; }; o.push(f()); fw.sv.t -= 9000; gps(25.04 + 8 * T, 121.5, 5, { speed: 1 }); fwSvTick(); o.push(f() === o[1]); gps(25.04 + 20 * T, 121.5, 5, { speed: 1 }); fwSvTick(); o.push(f() !== o[1]); fwSet({ svOn: 0 }); fwSvBar(); fwSvTick(); o.push(f()); return o; }, T);
  A.equal(r[0], 0); A.match(r[1], /^https:\/\/www\.google\.com\/maps\/embed\/v1\/streetview\?key=k+&location=25\.040000,121\.500000/); A.equal(r[2], true); A.equal(r[3], true); A.equal(r[4], ''); A.deepEqual(s.log.csp, []); await s.close();
});

test('準星、既有設備的位置在圖面上不會被推到路邊；旁邊的元件讓開', async () => {
  const s = await open([]), r = await s.p.evaluate(T => { const d = normalize({ id: 'z', lat: 25, lng: 121.5, devices: [{ id: 'a', type: 'box', lat: 25, lng: 121.5, llFrom: 'aim' }, { id: 'b', type: 'box', lat: 25 + 4 * T, lng: 121.5, llFrom: 'exist', old: 1 }, { id: 'c', type: 'cam', kind: '全景', pole: 'P1', mount: '路燈桿', lat: 25 + 4 * T, lng: 121.5, llFrom: 'aim' }] }); const L = layoutSite(d, null); return L.items.filter(i => i.kind === 'star').map(i => i.props.map(p => p.join('=')).join(',')); }, T);
  A.equal(r.length, 3); r.slice(1).forEach(x => A.match(x, /南北偏移\(m\)=4(,|$)/)); r.forEach(x => A.doesNotMatch(x, /移到路邊|貼齊/)); await s.close();
});

const EXH = HDR;
H.test('v11 既有設備：沒驗證碼拒絕；沒有工作表可以建立；自動補識別碼；欄位順序不同也對得到', () => {
  const m = gasMock(); assert(m.post({ exist: { op: 'list' } }).badToken); const P = q => m.post({ token: gasMock.TOKEN, exist: q });
  A.equal(P({ op: 'list' }).none, true); P({ op: 'setup' }); A.deepEqual(m.exist()[0], EXH);
  const n = gasMock({ exist: [['自己的欄', '東經', '北緯', '設備種類', '識別碼'], ['x', 121.5, 25, '機箱', ''], ['y', '', '', '', '']] }), r = n.post({ token: gasMock.TOKEN, exist: { op: 'list' } });
  A.equal(r.rows.length, 1); A.equal(r.rows[0][5], '25'); A.equal(r.rows[0][6], '121.5'); A.ok(r.rows[0][0]); A.equal(n.exist()[2][4], ''); A.equal(n.exist()[1][0], 'x'); const k = gasMock({ exist: [['識別碼', '設備種類'], [7, '機箱'], ['', '機箱'], [9, '機箱']] }); k.post({ token: gasMock.TOKEN, exist: { op: 'list' } }); A.deepEqual([k.exist()[1][0], k.exist()[3][0]], [7, 9]);
  function assert(v) { A.ok(v); }
});
H.test('v11 存回：只改四個欄；衝突、找不到、座標不對都不寫', () => {
  const m = gasMock({ exist: [EXH, ['a', '機箱', '001', '', '', 25, 121.5, '', '', '待確認', '備註', '']] }), P = o => m.post({ token: gasMock.TOKEN, exist: Object.assign({ op: 'save', id: 'a', lat: 25.1, lng: 121.6, was: '', wasLat: '25', wasLng: '121.5' }, o) });
  for (const o of [{ lat: 99 }, { lat: '25.1' }, { id: '=1' }]) A.equal(P(o).ok, false); A.equal(P({ id: 'zz' }).gone, true); A.equal(P({ was: '昨天' }).conflict, true); A.equal(P({ wasLat: '24' }).conflict, true); A.equal(P({ op: 'del' }).ok, false); A.equal(m.calls.includes('exWrite'), false);
  A.equal(P({}).saved, true); const r = m.exist()[1]; A.deepEqual([r[0], r[2], r[5], r[6], r[9], r[10]], ['a', '001', 25.1, 121.6, '已確認', '備註']); A.equal(P({}).conflict, true); A.equal(P({ force: true }).saved, true);
});

/* ---------- kani 2026-12-31「整合自動畫到這裏來」：設備清單、匯入、推估、待定位 ---------- */
// 虛構門牌：示範市示範路 N 號
const nomi = (s, o = {}) => { const q = []; return s.ctx.route(u => u.hostname === 'nominatim.openstreetmap.org', async rt => { const u = new URL(rt.request().url()), t = u.searchParams.get('q'); q.push([t, Date.now(), u.search]); if (o.fail && o.fail()) return rt.abort(); const m = /示範路(\d+)號/.exec(t), n = m && +m[1], hit = { 12: 25.0402, 14: 25.0404, 90: 25.08 }[n];
  const row = (lat, h) => ({ lat: String(lat), lon: '121.5000', display_name: `${h || ''}, 示範路, 示範市, 臺灣`, address: h ? { road: '示範路', house_number: h } : { road: '示範路' } });
  return rt.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(hit ? [row(hit, n + '號')] : /示範路/.test(t) ? [row(25.0401)] : []) }); }).then(() => q); };
const mkList = (p, rows, drop = []) => p.evaluate(async ([rows, drop]) => { await needXlsx(); const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('自動畫清單'), C = IMP_FX_ROW.filter(c => !drop.includes(c[0])); ws.addRow(C.map(c => c[1])); rows.forEach(o => ws.addRow(C.map(c => o[c[0]] ?? ''))); window.__f = new File([await wb.xlsx.writeBuffer()], 'x.xlsx'); }, [rows, drop]);
const doImp = p => p.evaluate(() => fwImport(window.__f)), idle = p => p.waitForFunction(() => !est.on, null, { timeout: 20000 });
const st = p => p.evaluate(() => state.sites.map(x => liveSite(x)).map(s => [s.name, fxPlaces(s).map(g => g.no + ':' + g.st + (g.sig ? '+sig' : '')).join(' ')]));

test('自動畫分頁直接開地圖；沒有 GPS 也能貼座標、找地址，先跳過去、按「就是這裡」才加入', async () => {
  const s = await open(sites(1)), p = s.p; await nomi(s); await start(p); await p.setViewportSize({ width: 1280, height: 800 });
  await p.evaluate(() => { openSite('demo0'); }); A.equal(await p.locator('#secField').count(), 0); await p.click('.tabs [data-tab=field]'); A.ok(await p.isVisible('#fw')); A.equal(await p.evaluate(() => fw.sid), 'demo0'); near(await p.evaluate(() => fw.c.lat), 25, 1e-6);
  await p.evaluate(() => gps(25.2, 121.5, 5)); near(await p.evaluate(() => fw.c.lat), 25, 1e-6, '人在遠處，地圖停在路口');
  await p.click('[data-fw=add]'); A.ok(await p.isDisabled('#fwAimOk')); await p.fill('#fwFind', '25.0011, 121.5002'); await p.press('#fwFind', 'Enter'); near(await p.evaluate(() => fw.c.lat), 25.0011, 1e-6); A.equal(await p.evaluate(() => state.draft.devices.length), 4, '還沒按就是這裡，不能加'); A.match(await p.textContent('#fwAimTxt'), /就是這裡/);
  await p.click('#fwAimOk'); A.deepEqual(await p.evaluate(() => [state.fx.fix.lat, state.fx.fix.lng, state.fx.fix.src]), [25.0011, 121.5002, 'aim']); await p.click('[data-fw=addno]'); near(await p.evaluate(() => fw.c.lat), 25.0011, 1e-3, '加完不跳回遠處的自己');
  await p.click('[data-fw=add]'); await p.fill('#fwFind', 'abc'); await p.click('[data-fw=find]'); A.match(await p.textContent('#fwFindRes'), /看不出座標/); await p.fill('#fwFind', '示範市示範路12號'); await p.evaluate(() => fwBar()); A.equal(await p.inputValue('#fwFind'), '示範市示範路12號', '重畫時不能清掉正在打的字'); await p.click('[data-fw=find]'); await p.click('[data-fw=findpick]'); near(await p.evaluate(() => fw.c.lat), 25.0402, 1e-6); A.ok(!await p.isDisabled('#fwAimOk'));
  await p.click('[data-fw=aimno]'); await p.click('[data-fw=close]'); await p.evaluate(() => { state.sites = []; lsSave(); state.draft = null; render(); fwOpen(); }); await p.click('[data-fw=add]'); A.ok(await p.isDisabled('#fwAimOk')); await p.fill('#fwFind', '25.04 121.5'); await p.click('[data-fw=find]'); await p.click('#fwAimOk'); A.equal(await p.evaluate(() => fw.sheet), 'add'); A.deepEqual(s.log.err, []); await s.close();
});

test('匯入清單：齊全的路口自動生成；只有地址的推估、查不到的待定位；確認、補選號誌桿後才算齊全', async () => {
  const s = await open([]), p = s.p, q = await nomi(s); await start(p); await p.evaluate(() => { loadRefs = async () => []; window.gen = []; autoRoads = async d => { gen.push(d.name); }; fwOpen(); });
  await mkList(p, [{ site: '甲路口', mount: '路燈桿', no: 'A1', cam: '全景', surveyor: '虛構員', lat: 25.05, lng: 121.5 }, { site: '乙路口', mount: '路燈桿', no: 'B1', cam: '全景', box: 1, lat: 25.04, lng: 121.5 }, { site: '乙路口', mount: '路燈桿', no: 'B2', cam: '車牌', ifbox: 1, addr: '示範市示範路12號前' }, { site: '乙路口', mount: '民宅', no: 'B3', box: 1, addr: '示範市示範路90號' }, { site: '乙路口', mount: '民宅', no: 'B4', box: 1, addr: '示範市示範路77號' }, { site: '乙路口', mount: '民宅', no: 'B5', box: 1 }, { site: '乙路口', mount: '號誌桿', no: 'B6', cam: '全景', lat: 25.0401, lng: 121.5 }, { site: '丙路口', mount: '號誌桿', no: 'C1', cam: '全景', sk: '180度', lat: 25.06, lng: 121.5 }]);
  await doImp(p); A.match(await p.textContent('#fwSheet'), /匯入結果/); await idle(p); await p.waitForFunction(() => gen.length === 2, null, { timeout: 15000 });
  A.deepEqual(await p.evaluate(() => gen.sort()), ['丙路口', '甲路口'].sort(), '有推估、待定位的路口不自動生成'); A.deepEqual(await st(p), [['甲路口', 'A1:'], ['乙路口', 'B1: B2:est B3:wait B4:wait B5:wait B6:+sig'], ['丙路口', 'C1:']]);
  A.deepEqual(q.map(x => x[0]), ['示範市示範路12號', '示範市示範路90號', '示範市示範路77號']); q.slice(1).forEach((x, i) => A.ok(x[1] - q[i][1] >= 1000, '每秒最多 1 次')); A.ok(q.every(x => { const v = [...new URLSearchParams(x[2]).keys()].sort().join(); return v === 'accept-language,addressdetails,countrycodes,format,limit,q'; }), '只送地址'); A.equal(await p.evaluate(() => state.sites.map(liveSite).find(x => x.name === '丙路口').devices.find(x => x.type === 'sig').sk), '180度');
  await p.click('li:has-text("乙路口") [data-fw=resgo]'); A.match(await p.textContent('#fwSheet'), /待定位 3 處.*推估，要確認 1 處.*號誌桿還沒選種類 1 處/s); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('[data-fw=gen]'); A.match(await p.textContent('#fwSheet'), /待定位 3 處.*推估 1 處.*沒選種類 1 處/s); await p.click('#fwSheet [data-fw=list]'); await p.click('[data-fw=gsk][data-k="90度"]'); await p.click('[data-fw=gsee]'); near(await p.evaluate(() => fw.c.lat), 25.0402, 1e-6); A.equal(await p.locator('.fw-pin.est').count(), 2, '同一位置兩個設備都標推估');
  // 拖動＝確認，放回原位＝還是推估
  const cam = await p.evaluate(() => state.draft.devices.find(x => x.pole === 'B2').id); await p.evaluate(id => { fwMvStart(id, 1); fw.mv.w[0] += 50; fw.mv.dirty = 1; fwMvSave(); }, cam); A.equal((await st(p))[1][1].includes('B2:est'), false); await p.evaluate(() => fwMvEnd(0)); A.ok((await st(p))[1][1].includes('B2:est')); await p.evaluate(() => fwListSheet()); await p.click('[data-fw=gok]');
  A.deepEqual(await p.evaluate(() => state.draft.devices.filter(x => x.pole === 'B2' && isGpsDev(x)).map(x => [x.llFrom, x.est])), [['aim', undefined], ['aim', undefined]]);
  for (const n of [3, 2, 1]) { await p.locator('[data-fw=gaim]').first().click(); await drag(p); await p.click('#fwAimOk'); A.equal((await st(p))[1][1].split(':wait').length - 1, n - 1); if (n > 1) A.equal(await p.evaluate(() => fw.sheet), 'list'); }
  await p.evaluate(() => { fwListSheet(); }); await p.click('[data-fw=gen]'); await p.waitForFunction(() => !fw.open && gen.includes('乙路口')); A.equal(await p.evaluate(() => state.tab), 'map'); A.deepEqual(s.log.err, []); await s.close();
});

test('匯入清單：重複的先問；錯的列寫出第幾列；沒網路列待定位，之後可以重新推估、停止、繼續；舊範本照用', async () => {
  const s = await open([]), p = s.p; let bad = false; const q = await nomi(s, { fail: () => bad }); await start(p); await p.evaluate(() => { loadRefs = async () => []; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.__on !== false }); __on = false; fwOpen(); });
  const L = [{ site: '丁路口', mount: '路燈桿', no: 'D1', cam: '全景', lat: 25.04, lng: 121.5 }, { site: '丁路口', mount: '路燈桿', no: 'D2', cam: '紅外線', lat: 25.04, lng: 121.5 }, { site: '丁路口', mount: '路燈桿', no: 'D3', cam: '全景', lat: 'abc', lng: 'x' }, { site: '丁路口', mount: '民宅', no: 'D4', box: 1, addr: '示範路12號' }, { site: '丁路口', mount: '民宅', no: 'D5', box: 1, addr: '示範市示範路14號' }, { site: '丁路口', mount: '民宅', box: 1, addr: '示範市示範路' }];
  await mkList(p, L, ['sk']); await doImp(p); const t = await p.textContent('#fwSheet'); A.match(t, /第 3 列：攝影機類型/); A.match(t, /第 4 列「丁路口」：座標格式不對/); A.equal(q.length, 0); A.match(t, /待定位 3 處/); await p.click('[data-fw=est]'); A.equal(q.length, 0, '沒網路不查');
  await p.evaluate(() => { __on = true; }); await p.click('[data-fw=est]'); await p.click('[data-fw=eststop]'); await idle(p); A.equal(q.length, 1); A.equal((await st(p))[0][1], 'D1: D4:est D5:wait 民宅1:wait'); await p.click('[data-fw=est]'); await idle(p); A.equal((await st(p))[0][1], 'D1: D4:est D5:est 民宅1:wait', '從剩下的繼續；沒門牌的不推估'); A.equal(q.length, 2);
  // 重新整理後推估記號還在
  await p.evaluate(() => flushSave()); await p.reload(); await p.waitForFunction(() => state.sites.length === 1); await start(p); A.equal((await st(p))[0][1], 'D1: D4:est D5:est 民宅1:wait');
  const n = () => p.evaluate(() => liveSite(state.sites[0]).devices.filter(x => x.type === 'cam' || x.type === 'box').length), n0 = await n(); await p.evaluate(() => { loadRefs = async () => []; openSite(state.sites[0].id); fwOpen(true); }); await mkList(p, L.concat({ site: '丁路口', mount: '民宅', no: 'D9', box: 1, lat: 25.0401, lng: 121.5 })); await doImp(p); A.match(await p.textContent('#fwSheet'), /已經建立的位置.*4 個/s); A.equal(await n(), n0); await p.click('[data-fw=impskip]'); await p.waitForFunction(() => fw.sheet === 'list'); A.equal(await n(), n0 + 1); await doImp(p); await p.click('[data-fw=impadd]'); await p.waitForFunction(() => fw.sheet === 'list'); A.equal(await n(), n0 + 6); await idle(p); A.deepEqual(s.log.err, []); await s.close();
});

test('設備清單：附掛位置視窗在地圖上開、改完清單跟著換；定位用準星；範本有號誌桿種類；雲端版保留原表單', async () => {
  const s = await open(sites(1)), p = s.p; await start(p); await p.evaluate(() => { openSite('demo0'); fwOpen(true); }); await p.click('[data-fw=list]'); await p.click('[data-fw=gedit][data-id=P1]'); await p.fill('#fxg-no', 'P1新'); await p.click('[data-fxgdone]'); await p.waitForSelector('[data-fw=gedit][data-id="P1新"]');
  await p.click('[data-fw=gedit][data-id="P1新"]'); await p.click('[data-fxgloc]'); A.equal(await p.evaluate(() => fw.aim && fw.aim.mode), 'grp'); await p.click('[data-fw=aimno]'); await p.evaluate(() => { state.draft.scaleManual = 1; fwListSheet(); }); await p.click('[data-fw=autosc]'); A.equal(await p.evaluate(() => !!state.draft.scaleManual), false);
  A.deepEqual(await p.evaluate(async () => { await needXlsx(); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await buildFxTemplate()); const w = wb.worksheets[0], h = w.getRow(1).values; return [h.includes('號誌桿種類'), ['單支', '90', '180 度', '不畫桿子', 'x'].map(skOf), (document.createElement('div').innerHTML = fieldPaneHtml(state.draft)).includes('data-fximport')]; }), [true, ['單支', '90度', '180度', '不畫桿子', ''], true]);
  A.deepEqual(s.log.err, []); await s.close();
});
