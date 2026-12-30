// 手機畫面測試共用工具：本機伺服器、Chrome、虛構路口（app.test.js 與 fixes.test.js 共用）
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
    if ((f !== HTML && !f.startsWith(ROOT)) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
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
  await p.evaluate(async ([l, gas, url, token, folds]) => { state.sites = l.map(normalize); lsSave(); await new Promise(r => setTimeout(r, 300)); if (gas) gasPut({ url, token, pending: {} }); if (folds) localStorage.setItem(FOLD_KEY, JSON.stringify(['foldOut', 'foldUp', 'foldStat', 'foldSet'])); }, [list, !!opt.gas, GAS, TOKEN, opt.folds !== false]);
  await p.reload(); await p.waitForFunction(n => state.sites.length === n, list.length);
  return { ctx, p, page, log, close: () => ctx.close() };
}
const edit = (p, id, note) => p.evaluate(async ([id, note]) => { openSite(id); state.draft.note = note; state.dirty = true; await flushSave(); }, [id, note]);
const imp = (p, list) => p.evaluate(l => { window.__imp = importBackup(new File([typeof l === 'string' ? l : JSON.stringify({ sites: l })], 'b.json')); return Promise.race([window.__imp, new Promise(r => setTimeout(r, 500))]); }, list);
const wait = ms => new Promise(r => setTimeout(r, ms));

module.exports = { test, A, fs, path, ROOT, HTML, MIME, gasMock, sites, open, edit, imp, wait, get browser() { return browser; }, get base() { return base; } };
