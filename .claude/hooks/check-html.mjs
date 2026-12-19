#!/usr/bin/env node
// Hook1（PostToolUse）：Claude 改完 index.html／sw.js／.gs 後，自動檢查 JavaScript 語法與版本號。
// 只「編譯」不執行程式（vm.Script），不連網、不改檔。發現問題 → exit 2，訊息回給 Claude 去修。
// 沒有 node 的電腦：這個 hook 會略過（不擋任何操作）。
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

let input = "";
try { input = fs.readFileSync(0, "utf8"); } catch { process.exit(0); }
let file = "";
try {
  const j = JSON.parse(input || "{}");
  file = (j.tool_input && (j.tool_input.file_path || j.tool_input.notebook_path)) || "";
} catch { process.exit(0); }
if (!file) process.exit(0);
const base = path.basename(file);
if (!/^(index\.html|sw\.js)$/.test(base) && !/\.gs$/.test(base)) process.exit(0);
if (!fs.existsSync(file)) process.exit(0);

const src = fs.readFileSync(file, "utf8");
const errors = [];
const lineOf = (idx) => src.slice(0, idx).split("\n").length;

// 用前面補換行的方式，讓錯誤行號對得上原始檔
function compile(code, startLine, label) {
  try {
    new vm.Script("\n".repeat(Math.max(0, startLine - 1)) + code, { filename: file });
  } catch (e) {
    const m = String(e.stack || "").match(/:(\d+)\n/);
    errors.push(`${label}語法錯誤（約第 ${m ? m[1] : "?"} 行）：${e.message}`);
  }
}

if (base === "index.html") {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m, n = 0;
  while ((m = re.exec(src))) {
    const attrs = m[1], code = m[2];
    const isGas = /id=["']gasSrc["']/.test(attrs);
    const type = (attrs.match(/type=["']([^"']+)["']/) || [])[1] || "";
    if (/src=/.test(attrs) && !code.trim()) continue;          // 外部程式庫（lib/ 有 SRI）
    if (type && !isGas && !/javascript|module/.test(type)) continue;
    n++;
    compile(code, lineOf(m.index + m[0].indexOf(">") + 1), isGas ? "內嵌 Apps Script（#gasSrc）" : `第 ${n} 段程式 `);
  }
  // Apps Script 版本號：工具端 GAS_VERSION 是「最低需要的版本」（連線檢查用 v>=GAS_VERSION），
  // 所以內嵌 #gasSrc 的 VERSION 不能比它小，否則使用者照貼的新程式碼也會被判成舊版
  const gas = src.match(/<script[^>]*id=["']gasSrc["'][^>]*>([\s\S]*?)<\/script>/i);
  const gv = gas && gas[1].match(/var\s+VERSION\s*=\s*(\d+)/);
  const tv = src.match(/const\s+GAS_VERSION\s*=\s*(\d+)/);
  if (gas && !gv) errors.push("#gasSrc 裡找不到 var VERSION = 數字");
  if (gv && tv && +gv[1] < +tv[1]) errors.push(`GAS 版本號不對：#gasSrc 的 VERSION=${gv[1]} 比 GAS_VERSION=${tv[1]} 還小（內嵌程式碼要 ≥ 工具要求的版本）`);
  if (!/const APP_VER="\d+"/.test(src)) errors.push('找不到 const APP_VER="數字"（自動更新靠它判斷新版）');
  // 測試版：資料鍵必須是 beta 的，避免跟正式版資料混在一起
  if (/[\\/]beta[\\/]index\.html$/.test(file) && !/GAS_KEY="intersection-beta-gas-v1"/.test(src))
    errors.push("beta/index.html 的 GAS_KEY 不是 intersection-beta-gas-v1（請用 sh beta/make-beta.sh 重新產生）");
} else {
  compile(src, 1, base + " ");
}

if (errors.length) {
  console.error("❌ 自動檢查沒過（" + file + "）：\n- " + errors.join("\n- ") + "\n請先修好再繼續。");
  process.exit(2);
}
process.exit(0);
