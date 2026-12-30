#!/usr/bin/env node
// kani 2026-12-30「跟著我走」試用版：從 index.html、sw.js 產生 try/（獨立網址、獨立資料）。
//   node tools/make-try.mjs 1      數字＝試用版編號，每次更新 +1，手機才會自動換新
// 不改 index.html。儲存鍵全部換成 ixtry- 開頭，跟正式版的 intersection- 分開。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), n = +process.argv[2];
if (!Number.isInteger(n) || n < 1) { console.error("請給試用版編號，例：node tools/make-try.mjs 1"); process.exit(1); }
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const once = (s, a, b) => { const k = s.split(a).length - 1; if (k !== 1) throw new Error(`「${a}」應該剛好一處，現在 ${k} 處`); return s.replace(a, () => b); };
const keys = s => s.replace(/intersection-(?!gps\b)/g, "ixtry-");
let h = keys(read("index.html"));
h = once(h, "const TRY_BUILD=0;", `const TRY_BUILD=${n};`);
h = once(h, h.match(/const APP_VER="\d+"/)[0], `const APP_VER="${n}"`);
h = once(h, "<title>路口繪圖程式</title>", '<title>路口繪圖程式（試用）</title><meta name="robots" content="noindex">');
const w = keys(read("sw.js"));
for (const s of [h, w]) if (/intersection-(?!gps\b)/.test(s)) throw new Error("還有正式版的儲存鍵");
if (!h.includes('"intersection"+"-gas-v1"')) throw new Error("少了正式總表的比對");
fs.mkdirSync(path.join(root, "try"), { recursive: true });
fs.writeFileSync(path.join(root, "try/index.html"), h); fs.writeFileSync(path.join(root, "try/sw.js"), w);
console.log(`已產生 try/（試用版 ${n}）`);
