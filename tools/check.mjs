#!/usr/bin/env node
// 一鍵檢查（kani 2026-12-27：常用流程寫成模組，不用一直確認）
//   node tools/check.mjs          全部檢查＋自動測試（發版前跑這個）
//   node tools/check.mjs --quick  只做語法、版本號、版本歷程、機密檢查（約 1 秒）
// 全部通過 exit 0，有問題 exit 1 並列出原因。只讀檔案，不改檔；自動測試只用虛構資料。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const quick = process.argv.includes("--quick");
const errors = [], notes = [];
const git = (...a) => {
  const r = spawnSync("git", ["-c", "core.quotepath=false", ...a], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
  return r.status === 0 ? r.stdout : null;
};
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const appVer = (s) => +((s || "").match(/const APP_VER="(\d+)"/) || [])[1] || 0;

// 1. 語法與 Apps Script 版本號：跟改檔時的 hook 用同一支程式
for (const f of ["index.html", "beta/index.html", "sw.js", "beta/sw.js", "try/index.html", "try/sw.js"]) {
  const r = spawnSync(process.execPath, [path.join(root, ".claude/hooks/check-html.mjs")], {
    input: JSON.stringify({ tool_input: { file_path: path.join(root, f) } }), encoding: "utf8",
  });
  if (r.status !== 0) errors.push(`${f}：${(r.stderr || "檢查程式沒有正常結束").trim()}`);
}

// 2. 有改 index.html 就要加版本號，並寫版本歷程
const ver = appVer(read("index.html"));
const oldHtml = git("show", "origin/main:index.html");
if (oldHtml === null) notes.push("找不到 origin/main，略過「版本號有沒有加」的檢查（先 git fetch origin main）");
else if (oldHtml !== read("index.html")) {
  const old = appVer(oldHtml);
  if (ver !== old + 1) errors.push(`index.html 有改，APP_VER 應該是 ${old + 1}，現在是 ${ver}（不加的話手機不會自動更新）`);
}
const log = read("docs/開發紀錄/版本歷程.md");
if (!new RegExp(`^\\| v${ver}(?!\\d)`, "m").test(log)) errors.push(`版本歷程.md 還沒有 v${ver} 這一行`);
if (!log.includes(`正式版 **v${ver}**`)) errors.push(`版本歷程.md「目前狀態」還不是 v${ver}`);
if (!log.includes(`下一版 APP_VER：**${ver + 1}**`)) errors.push(`版本歷程.md「下一版 APP_VER」應該是 ${ver + 1}`);

// 3. repo 是公開的：不可以有金鑰、試算表／雲端資料夾 ID、Apps Script 部署網址（只報檔名行號，不印內容）
const secrets = [
  [/sk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/, "疑似 API 金鑰"],
  [/AIza[A-Za-z0-9_-]{30,}/, "疑似 Google 金鑰"],
  [/gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/, "疑似 GitHub 權杖"],
  [/AKfycb[A-Za-z0-9_-]{20,}/, "Apps Script 部署 ID"],
  [/(?:spreadsheets\/d|drive\/(?:u\/\d\/)?folders|file\/d)\/[A-Za-z0-9_-]{25,}/, "試算表／雲端資料夾 ID"],
];
const files = (git("ls-files", "-z", "--cached", "--others", "--exclude-standard") || "").split("\0")
  .filter((f) => f && !/^(lib|fonts|refpts)\//.test(f) && /\.(html|js|mjs|gs|md|json|ya?ml|py|sh|txt)$/.test(f) && fs.existsSync(path.join(root, f)));
if (!files.length) errors.push("列不出 repo 檔案，機密檢查沒有執行");
for (const f of files) read(f).split("\n").forEach((line, i) => {
  for (const [re, why] of secrets) if (re.test(line)) errors.push(`${f}:${i + 1} ${why}，公開 repo 不能放`);
});

for (const n of notes) console.log("ℹ️ " + n);
if (errors.length) { console.error("❌ 檢查沒過：\n- " + errors.join("\n- ")); process.exit(1); }
console.log(`✅ 語法、版本號 v${ver}、版本歷程、機密檢查都通過`);
if (quick) process.exit(0);

// 4. 自動測試（各檔同時跑）。雲端容器的工具路徑自動帶入，電腦上用自己設定的
const env = { ...process.env };
const pw = "/opt/node-tools/node_modules/playwright", chrome = "/usr/bin/google-chrome";
if (!env.PLAYWRIGHT && fs.existsSync(pw)) env.PLAYWRIGHT = pw;
if (!env.CHROME && fs.existsSync(chrome)) env.CHROME = chrome;
const tests = fs.readdirSync(path.join(root, "tests")).filter((f) => f.endsWith(".test.js")).map((f) => "tests/" + f);
const t = spawnSync(process.execPath, ["--test", "--test-reporter=dot", ...tests], { cwd: root, env, stdio: "inherit" });
console.log(t.status === 0 ? "✅ 自動測試全部通過，可以發版" : "❌ 自動測試沒過");
process.exit(t.status === 0 ? 0 : 1);
