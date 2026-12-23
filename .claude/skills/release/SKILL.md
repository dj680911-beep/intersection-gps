---
name: release
description: 路口繪圖程式發版流程：APP_VER +1、自動測試、開 PR、測試通過後合併、同步雲端版與專案檔。用法 /release [這次改了什麼]
disable-model-invocation: true
argument-hint: "[這次改了什麼]"
---

# /release 發版流程

參數：`$ARGUMENTS`＝這次的修改說明。只有一個正式版，沒有測試版。

## 0. 先確認
- `git status` 乾淨、在最新的 `main` 上開新分支（例如 `v125-簡短說明`）。
- 直接改 root `index.html`。

## 1. 版本號
- `const APP_VER="NNN"` +1。
- 改了 Apps Script 介面才動 `#gasSrc` 的 `VERSION`／`GAS_VERSION`（見 skill `gas-conventions`）。

## 2. 檢查（全部通過才往下）
- hooks 已在每次改檔後做語法＋版本號檢查；再手動跑一次確認：
  `printf '{"tool_input":{"file_path":"%s"}}' "$PWD/index.html" | node .claude/hooks/check-html.mjs`。
- Playwright 冒煙測試（手機尺寸 390×844）：
  - `page.route` 把 `https://dj680911-beep.github.io/intersection-gps/lib/*` 對應到本機 `lib/`，Apps Script 回應用假資料。
  - 開頁面沒有 console error；能新增路口、開三個分頁、配置圖有畫出來；這次改的功能實際操作一次並截圖。
- 測試失敗就修，只重跑失敗的項目。

## 3. PR 與合併
- commit 與 PR 一律繁體中文；PR 說明寫：改了什麼、版本號、測試方式與結果、使用者需不需要做什麼（例如重貼 Apps Script）。
- 依 repo 規則：**測試通過後直接合併到 main**，合併後回報即可。

## 4. 收尾
- 在 `docs/開發紀錄/版本歷程.md` 加一行（版本號、PR、範圍、重點），更新「目前狀態」；有新的使用者決定或做法改變，同步改對應主題檔。
- 雲端版（Claude 頁面）發布同一份 `index.html`＋`fonts/twkai/`，做法見 `docs/開發紀錄/開發與測試流程.md`。
- 把新的 `index.html`、`sw.js` 同步到專案檔 `intersection-tool/`（若此環境有專案檔資料夾）。
- 回報：PR 連結、新版本號、手機會在背景自動更新（不用手動）、需要使用者做的事。
- 若操作流程有明顯改變，提醒是否要更新使用手冊／流程圖。
