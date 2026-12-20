---
name: release
description: 路口繪圖程式發版流程：APP_VER +1、產生測試版、Playwright 手機冒煙測試、開 PR、測試通過後合併、同步專案檔。用法 /release [正式|測試] [這次改了什麼]
disable-model-invocation: true
argument-hint: "[正式|測試] [這次改了什麼]"
---

# /release 發版流程

參數：`$ARGUMENTS`（第一個字是「正式」或「測試」；沒寫就問一次。後面是這次的修改說明。）

## 0. 先確認
- `git status` 乾淨、在最新的 `main` 上開新分支（例如 `v125-簡短說明`）。
- 判斷這次是哪一種：
  - **正式**：改 root `index.html`，再同步產生測試版。
  - **測試**：只動 `/beta/`。用開發複本（例如 `/tmp/dev.html`）改好後執行 `sh beta/make-beta.sh /tmp/dev.html`，root 不動。
- 若測試版目前有正式版沒有的功能（比較兩邊 `APP_VER` 與功能），**不要**直接用 root 產生測試版，要把正式版的修改也套到測試版開發複本。

## 1. 版本號
- `const APP_VER="NNN"` +1（正式版和測試版不能共用同一號；看兩邊目前最大值再 +1）。
- 改了 Apps Script 介面才動 `#gasSrc` 的 `VERSION`／`GAS_VERSION`（見 skill `gas-conventions`）。
- 新增 localStorage 鍵時，確認 `beta/make-beta.sh` 有加對應的 beta 鍵與檢查。

## 2. 產生測試版
- `sh beta/make-beta.sh <來源index.html>`，要看到「beta 產生完成」。

## 3. 檢查（全部通過才往下）
- hooks 已在每次改檔後做語法＋版本號檢查；再手動跑一次確認：
  `printf '{"tool_input":{"file_path":"%s"}}' "$PWD/index.html" | node .claude/hooks/check-html.mjs`（beta 同樣跑一次）。
- Playwright 冒煙測試（手機尺寸 390×844）：
  - `page.route` 把 `https://dj680911-beep.github.io/intersection-gps/lib/*` 對應到本機 `lib/`，Apps Script 回應用假資料。
  - 開頁面沒有 console error；能新增路口、開三個分頁、配置圖有畫出來；這次改的功能實際操作一次並截圖。
- 測試失敗就修，只重跑失敗的項目。

## 4. PR 與合併
- commit 與 PR 一律繁體中文；PR 說明寫：改了什麼、版本號、測試方式與結果、使用者需不需要做什麼（例如重貼 Apps Script）。
- 依 repo 規則：**測試通過後直接合併到 main**，合併後回報即可。
- 新功能預設放測試版；kani 說「上線」才合併進正式版。已上線功能的修正可直接改正式版。

## 5. 收尾
- 在 `docs/開發紀錄/版本歷程.md` 加一行（版本號、PR、範圍、重點），更新「目前狀態」；有新的使用者決定或做法改變，同步改對應主題檔。
- 把新的 `index.html`、`sw.js` 同步到專案檔 `intersection-tool/`（若此環境有專案檔資料夾）。
- 回報：PR 連結、新版本號、手機會在背景自動更新（不用手動）、需要使用者做的事。
- 若操作流程有明顯改變，提醒是否要更新使用手冊／流程圖。
