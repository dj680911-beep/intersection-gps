#!/usr/bin/env node
// Hook2（PreToolUse）：擋住 Claude 直接手改「自動產生」或「有完整性驗證」的檔案。
//   beta/index.html、beta/sw.js → 由 sh beta/make-beta.sh 產生（手改會跟正式版不同步、資料鍵可能混用）
//   refpts/*.json            → 由每月 GitHub Actions（tools/build_refpoints.py）產生
//   lib/*                    → 自架程式庫，index.html 用 SRI 驗證；內容變了瀏覽器會拒絕載入
// 只擋 Edit/Write 類工具；用 Bash 執行 make-beta.sh、build_refpoints.py 不受影響。
// 沒有 node 的電腦：這個 hook 會略過（不擋任何操作）。
import fs from "node:fs";
import path from "node:path";

let j = {};
try { j = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch { process.exit(0); }
const file = (j.tool_input && (j.tool_input.file_path || j.tool_input.notebook_path)) || "";
if (!file) process.exit(0);
const root = process.env.CLAUDE_PROJECT_DIR || j.cwd || process.cwd();
const rel = path.relative(root, path.resolve(root, file)).split(path.sep).join("/");

const rules = [
  [/^beta\/(index\.html|sw\.js)$/, "測試版是由 make-beta.sh 產生的。請改開發用的 index.html（或 /tmp 開發複本），再執行：sh beta/make-beta.sh <來源index.html>"],
  [/^refpts\//, "refpts/ 是每月排程（tools/build_refpoints.py）自動產生的資料，要改請改產生程式。"],
  [/^lib\//, "lib/ 是自架程式庫，index.html 用 SRI 驗證完整性。要升級請從 npm 取出、驗 integrity，並同步更新 index.html 的 integrity 值。"],
];
for (const [re, why] of rules) {
  if (re.test(rel)) {
    console.error(`⛔ 已擋下直接修改 ${rel}：${why}`);
    process.exit(2);
  }
}
process.exit(0);
