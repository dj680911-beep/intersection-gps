// kani 2026-12-23：模擬 Google Apps Script 環境，直接執行 index.html 內嵌的 #gasSrc（全部虛構資料，不連任何外部服務）
const fs = require('fs'), vm = require('vm'), path = require('path');
const FILE = process.env.APP_HTML || path.join(__dirname, '..', 'index.html');
const src = () => fs.readFileSync(FILE, 'utf8').match(/id="gasSrc">([\s\S]*?)<\/script>/)[1];
const TOKEN = 'a'.repeat(64);

// 試算表會把看起來像日期／數字／公式的文字自動轉型；前面有 ' 的當純文字
function coerce(v) {
  if (typeof v !== 'string') return v;
  if (v[0] === "'") return v.slice(1);
  if (/^\d{1,4}[-/]\d{1,2}([-/]\d{1,2})?$/.test(v)) return 'DATE<' + v + '>';
  if (/^\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^[=+]/.test(v)) return 'FORMULA<' + v + '>';
  return v;
}

module.exports = function mock(opt = {}) {
  let uid = 0;
  const g = opt.grid || [[], []], calls = [], props = Object.assign({ TOKEN }, opt.props), cache = {}, drive = [];
  let maxC = opt.maxC || 40, maxR = opt.maxR || 1000, writes = 0, fetches = 0;
  const row = r => { while (g.length < r) g.push([]); return g[r - 1]; };
  const get = (r, c) => { const v = row(r)[c - 1]; return v === undefined ? '' : v; };
  const inside = (r, c, nr, nc) => { if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > maxR || c + nc - 1 > maxC) throw new Error('範圍超出工作表 ' + [r, c, nr, nc]); };
  const last = f => { let n = 0; g.forEach((R, i) => R.forEach((v, j) => { if (v !== '' && v != null) n = Math.max(n, f(i, j)); })); return n; };
  const sheet = {
    getLastRow: () => last(i => i + 1), getLastColumn: () => last((i, j) => j + 1),
    getMaxRows: () => maxR, getMaxColumns: () => maxC,
    insertColumnsAfter(a, n) { maxC += n; },
    insertRowsAfter(a, n) { calls.push('insertRows'); row(a); g.splice(a, 0, ...Array.from({ length: n }, () => [])); maxR += n; },
    deleteRows(a, n) { calls.push('deleteRows'); if (maxR - n < 3) throw new Error('不能刪除所有未凍結的列'); g.splice(a - 1, n); maxR -= n; },
    getRange(r, c, nr = 1, nc = 1) {
      inside(r, c, nr, nc);
      const put = f => { calls.push('write'); if (++writes === opt.failAt) throw new Error('Service Spreadsheets timed out'); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) row(r + i)[c + j - 1] = coerce(f(i, j)); return this; };
      const range = {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => get(r + i, c + j))),
        setValues(v) { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('大小不符'); put((i, j) => v[i][j]); return range; },
        setValue(v) { put(() => v); return range; },
        setFontWeight: () => range,
        clearContent() { calls.push('clear'); put(() => ''); return range; }
      };
      return range;
    }
  };
  // v11 既有設備工作表（opt.exist＝二維陣列，沒有就是還沒建立）
  let exg = opt.exist || null; const exSheet = { getLastRow: () => exg.length, getLastColumn: () => Math.max(0, ...exg.map(r => r.length)),
    getRange(r, c, nr = 1, nc = 1) { const o = { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (exg[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; })), setValues(v) { calls.push('exWrite'); v.forEach((x, i) => x.forEach((y, j) => { (exg[r - 1 + i] = exg[r - 1 + i] || [])[c - 1 + j] = coerce(y); })); return o; }, setValue: y => o.setValues([[y]]), setFontWeight: () => o }; return o; } };
  const folder = {
    getName: () => '示範資料夾', getUrl: () => 'https://example.com/folder',
    getFilesByName(n) { const a = drive.filter(f => f.name === n); return { hasNext: () => a.length > 0, next: () => a.shift() }; },
    createFile(b) { const f = { name: b.n, size: b.d.length, getSize: () => b.d.length, getUrl: () => 'https://example.com/f' + drive.indexOf(f) }; drive.push(f); return f; }
  };
  const lock = { tryLock() { calls.push('lock'); return !opt.lockFail; }, waitLock() { calls.push('lock'); if (opt.lockFail) throw new Error('lock timeout'); }, releaseLock() { calls.push('unlock'); } };
  const claude = opt.claude || { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"items":[],"lines":[],"place":""}' }] };
  const ctx = {
    console: { error() {}, log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => n === '既有設備' ? (exg ? exSheet : null) : sheet, insertSheet: () => { exg = [[]]; return exSheet; }, getSheets: () => [sheet], getUrl: () => 'https://example.com/sheet', getName: () => '示範總表' }) },
    LockService: { getScriptLock: () => lock },
    DriveApp: { getFolderById: () => folder, createFolder: () => folder },
    Utilities: { getUuid: () => 'u' + (++uid), newBlob: (d, m, n) => ({ d, m, n }), base64Decode: s => Buffer.from(s, 'base64'), formatDate: (d, z, f) => /HH/.test(f) ? '2026-12-30 10:00:0' + (uid++ % 10) : opt.day || '20261223' },
    Logger: { log() {} },
    CacheService: { getScriptCache: () => ({ get: k => (opt.noRate ? null : cache[k] || null), put: (k, v) => { cache[k] = v; } }) },
    UrlFetchApp: { fetch() { fetches++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify(claude) }; } },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ t, setMimeType() { return this; } }) }
  };
  vm.createContext(ctx); vm.runInContext(src(), ctx);
  return {
    g, calls, props, drive, fetches: () => fetches,
    exist: () => exg,
    header: () => g[1].map(String),
    body: () => g.slice(2).filter(r => r.some(v => v !== '' && v != null)),
    post: p => JSON.parse(ctx.doPost({ postData: { contents: typeof p === 'string' ? p : JSON.stringify(p) } }).t)
  };
};
module.exports.TOKEN = TOKEN;
