// kani 2026-12-23 資安復盤⑱：Apps Script 自動測試。執行：node --test tests/gas.test.js
const { test } = require('node:test'), A = require('node:assert/strict'), mock = require('./gas-mock');
const token = mock.TOKEN, KEY = '路口識別碼（自動，勿改）', H = ['機箱編號', '路口名稱', '備註'];
const S = (id, ...rows) => ({ id, rows }), send = (m, sites, remove) => m.post({ token, headers: H, sites, remove });

test('沒有或錯誤的驗證碼一律拒絕，而且不會先佔住鎖', () => {
  for (const p of [{ ping: true }, { ping: true, token: 'b'.repeat(64) }, { ping: true, token: [token] }, { ping: true, token: true }, { recognize: {} }, 'null', '{{{', '[]', '']) {
    const m = mock(), r = m.post(p); A.equal(r.ok, false); A.deepEqual(m.calls, []);
  }
  A.equal(mock().post({ ping: true }).badToken, true);
  A.equal(mock().post({ ping: true, token }).ok, true);
});

test('等不到鎖時回「忙碌」，不會丟出錯誤頁', () => {
  const r = mock({ lockFail: true }).post({ token, ping: true }); A.equal(r.ok, false); A.equal(r.busy, true);
});

test('公式、日期樣子、前面有 0 的文字都照原樣存', () => {
  const m = mock(), raw = [['=1+1', '+SUM(1)', '@x'], ['12-3', '0123', '2026/1/2'], ["'115/12/02", '路口12號', 'TRUE']];
  A.equal(send(m, [S('s1', ...raw)]).ok, true);
  A.deepEqual(m.body().map(r => r.slice(0, 3)), [['=1+1', '+SUM(1)', '@x'], ['12-3', '0123', '2026/1/2'], ['115/12/02', '路口12號', 'TRUE']]);
});

test('自己加的欄位、右側手寫欄、手動列都保留；列數增減正確', () => {
  const m = mock({ grid: [[], ['編號', '機箱編號', '路口名稱', '我的欄', '備註', KEY, '右側'],
    [1, 'A1', '甲', '註甲', '', 's1', '右甲'], [2, 'B1', '乙', '註乙', '', 's2', '右乙'], [3, '手動', '手動列', '', '', '', '右手'], [4, 'C1', '丙', '註丙', '', 's3', '右丙'], [5, 'C2', '丙', '註丙2', '', 's3', '右丙2']] });
  const r = send(m, [S('s3', ['C1', '丙', '改']), S('s1', ['A1', '甲', '改'], ['A2', '甲', '新']), S('s4', ['D1', '丁', ''])], ['s2']);
  A.equal(r.ok, true); A.equal(r.rows, 5);
  A.deepEqual(m.body().map(x => Array.from({ length: 7 }, (_, i) => x[i] ?? '')), [
    [1, 'A1', '甲', '註甲', '改', 's1', '右甲'], [2, 'A2', '甲', '', '新', 's1', ''], [3, '手動', '手動列', '', '', '', '右手'],
    [4, 'C1', '丙', '註丙', '改', 's3', '右丙'], [5, 'D1', '丁', '', '', 's4', '']]);
  A.ok(!m.calls.includes('clear'));
});

test('右側有圖例時，新路口仍從第一個空列開始寫', () => {
  const m = mock({ grid: [[], [...H, KEY, '', '圖例'], ['', '', '', '', '', '紅'], ['', '', '', '', '', '藍']] });
  A.equal(send(m, [S('a', ['1', '甲', ''])]).rows, 1); A.deepEqual(m.g[2].slice(0, 6), ['1', '甲', '', 'a', '', '紅']);
});

test('寫到一半失敗：其他路口都還在，重傳一次就補齊', () => {
  const all = Array.from({ length: 20 }, (_, i) => S('s' + i, ['K' + i, '路口', '']));
  const upd = [S('s3', ['改', '改', '改'], ['多', '多', '多']), S('s7'), S('s9', ['改9', '', '']), S('new', ['新', '新', ''])];
  for (let failAt = 1; failAt < 12; failAt++) {
    const m0 = mock(); send(m0, all);
    const m = mock({ grid: m0.g, failAt }), r = send(m, upd), ids = new Set(m.body().map(x => x[3]));
    if (r.ok) continue;
    for (let i = 0; i < 20; i++) if (i !== 7) A.ok(ids.has('s' + i), `第 ${failAt} 次寫入失敗後 s${i} 不見了`);
    const again = mock({ grid: m.g }); A.equal(send(again, upd).ok, true);
    A.equal(again.body().length, 21); A.equal(again.body().filter(x => x[3] === 's3').length, 2);
  }
});

test('一個路口資料不合格只略過那一個', () => {
  const m = mock(), r = send(m, [S('ok', ['1', '好', '']), S('bad', ['1', '2', '字'.repeat(2001)]), S('<x>', ['a', 'b', 'c']), S('obj', [{}, 'b', 'c']), null, S('ok2', ['2', '好', ''])]);
  A.equal(r.ok, true); A.deepEqual(m.body().map(x => x[3]), ['ok', 'ok2']);
  A.deepEqual(r.skipped.map(x => x.id), ['bad', '<x>', 'obj', '']);
});

test('特殊識別碼 __proto__ 不會弄壞資料；刪光所有路口也不出錯', () => {
  const m = mock({ maxR: 5 }); A.equal(send(m, [S('__proto__', ['1', 'x', 'y']), S('a', ['1', 'x', 'y'], ['2', 'x', 'y'])]).ok, true);
  A.equal(m.body().length, 3); A.equal(send(m, [], ['__proto__', 'a']).ok, true); A.equal(m.body().length, 0);
});

test('大量資料：3,000 路口可寫入，重寫時寫入次數很少', () => {
  const m = mock({ maxR: 20000 }), all = Array.from({ length: 3000 }, (_, i) => S('s' + i, ...Array.from({ length: 4 }, () => ['v', '路口' + i, '']))), t = Date.now();
  A.equal(send(m, all).rows, 12000); m.calls.length = 0; A.equal(send(m, all).rows, 12000);
  A.ok(m.calls.filter(c => c === 'write').length <= 2); A.ok(Date.now() - t < 20000);
});

test('上傳：擋掉不允許的類型；重傳同一檔不重複建立', () => {
  const up = files => ({ token, upload: { files } }), f = { name: '圖.png', mime: 'image/png', b64: 'QUJD' }, m = mock({ props: { FOLDER_ID: 'x' } });
  A.equal(m.post(up([{ name: 'a.exe', mime: 'application/x-msdownload', b64: 'AA==' }])).ok, false);
  A.equal(m.post(up([{ name: 'a.html', mime: 'text/html', b64: 'AA==' }])).ok, false);
  A.equal(m.post(up([{ name: 'a', mime: 'constructor', b64: 'AA==' }])).ok, false);
  A.equal(m.post(up(Array(21).fill(f))).ok, false); A.equal(m.drive.length, 0);
  A.equal(m.post(up([f])).ok, true); A.equal(m.post(up([f])).files.length, 1); A.equal(m.drive.length, 1);
  m.post(up([{ ...f, b64: 'QUJDRA==' }])); A.equal(m.drive.length, 2);
});

test('AI 辨識：每分鐘與每日上限、格式失敗有清楚訊息', () => {
  const ask = { token, recognize: { b64: 'AA==', w: 100, h: 100 } }, run = (m, n) => { let ok = 0; for (let i = 0; i < n; i++) if (m.post(ask).ok) ok++; return ok; };
  const props = { CLAUDE_API_KEY: 'x' };
  A.equal(run(mock({ props }), 30), 5);
  A.equal(run(mock({ props, noRate: true }), 130), 100);
  A.equal(run(mock({ props: { ...props, AI_DAILY_MAX: '3' }, noRate: true }), 9), 3);
  A.equal(run(mock({ props: { ...props, AI_DAILY_MAX: '0' }, noRate: true }), 3), 0);
  A.equal(run(mock({ props: { ...props, AI_DAY: '20261222:100' }, noRate: true }), 2), 2);
  A.match(mock({ props, claude: { stop_reason: 'schema_enforcement_failed', content: [] } }).post(ask).error, /再試一次/);
});
