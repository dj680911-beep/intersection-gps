---
name: gas-conventions
description: 修改 Google Apps Script（index.html 內嵌的 #gasSrc、任何 .gs 檔、doPost/doGet、試算表寫入、雲端上傳、呼叫外部 API）時自動套用的安全與相容規範。
user-invocable: false
---

# Apps Script 規範（路口繪圖程式）

改任何 Apps Script 程式碼之前與之後，逐條確認下列規則。最後在回報裡列出「檢查了哪幾條、修了什麼」。

## 1. 金鑰與驗證碼
- 金鑰（例如 `CLAUDE_API_KEY`、`OPENAI_API_KEY`）與驗證碼 `TOKEN` **只放** `PropertiesService.getScriptProperties()`，**不寫進**程式碼、試算表、執行紀錄以外的地方，也不回傳給前端。
- `doPost` 一開始就驗證 `TOKEN`：沒有或不對就拒絕，比對用逐字不提早結束的 `sameStr_()`。
- 執行紀錄只顯示「已設定 ✓／未設定」，不印出金鑰內容。
- 錯誤訊息給前端用通用文字，不洩漏內部路徑、ID 或堆疊。

## 2. 寫入試算表前
- 依第 2 列標題名稱對應欄位，不寫死欄號；用 `路口識別碼（自動，勿改）` 欄原地更新，避免重複列。
- 每個欄位先驗證型別、長度、格式（數字、日期、座標範圍），不合格就略過那個路口並回報（`skipped`），不要硬寫，也不要擋住其他路口。
- **只動受影響的列**：不要 `clearContent()` 後整批重寫；先補列、寫值，最後才刪多餘的列；不碰對不到標題的欄。
- 含數字的文字經 `text_()` 加 `'`，避免被自動轉成數字或日期。
- **防公式注入**：字串開頭是 `= + - @` 的一律經 `safe_()` 前面加 `'`（前端 `cloudRows` 也要防）。

## 3. 上傳檔案
- 只接受白名單 MIME（`TYPES`），副檔名要跟類型一致；檔名經 `cleanName_()` 過濾；單檔上限 `MAX_BYTES`。
- 只寫進使用者自己的資料夾（指令碼屬性 `FOLDER_ID`，沒有就自動建立）。

## 4. 版本與相容
- 改了前後端介面（新增 action、欄位、回傳格式）→ `#gasSrc` 的 `var VERSION` +1，必要時調高 index.html 的 `GAS_VERSION`（最低需求，連線檢查用 `v>=GAS_VERSION`）。
- 調高 `GAS_VERSION` 代表每位使用者都要重貼程式碼、執行 `testDrive`、部署新版本：**先問 kani**，並在回報中寫出使用者要做的步驟。
- 測試版與正式版的 Apps Script 設定是分開的（`intersection-gas-v1` / `intersection-beta-gas-v1`），測試要接「總表副本」，不要動正式總表。

## 5. 外部 API（Claude／OpenAI 等）
- 用 `UrlFetchApp.fetch(..., {muteHttpExceptions:true})`，檢查狀態碼，失敗時回傳通用錯誤。
- 模型名稱先查官方文件確認是最新、未淘汰的版本，換掉時在回報中說明。
- 只送必要的資料（例如裁切後的圖），不存圖、不把回應寫進試算表，除非需求明確要求。

## 6. 個資提醒
- 涉及人員姓名、單位、路口地點、照片時，在回報最後提醒 kani：試算表與雲端資料夾的分享權限是否應設為「限制」（不要用「知道連結者可檢視」）。

## 7. 檢查方式
- 跑 `node --test tests/gas.test.js`（改行為要一起改測試）。
- hooks 會自動用 Node 檢查語法與版本號；另外用 Playwright 模擬 Apps Script 回應測試前端流程（成功、驗證碼錯誤、逾時三種情況）。
