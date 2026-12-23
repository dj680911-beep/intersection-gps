# 路口繪圖程式（intersection-gps）— Claude 工作說明

> 這個 repo 是**公開的**：這份檔案和 `.claude/` 只寫規則與流程，**不要寫入**試算表／資料夾 ID、驗證碼、金鑰、使用者的單位名稱或個資。

## 開發紀錄（改程式前先讀）
- `docs/開發紀錄/`：版本歷程、圖面規格、定位與查詢、自動畫與參考點、測試版功能、資安、**使用者決定**。先看 `docs/開發紀錄/README.md` 找要讀哪一份，不必回頭問使用者以前怎麼定的。
- 每個 PR 都要在 `docs/開發紀錄/版本歷程.md` 加一行；使用者有新決定就寫進 `使用者決定.md`；功能做法變了就把對應主題檔改成現況。

## 語言與溝通
- 一律使用**繁體中文**（程式註解、PR 標題與說明、回報）。
- 註解開頭習慣寫「kani 日期：需求」，方便日後追查為什麼這樣改。

## 專案是什麼
- 路口監視設備的現場勘查工具：手機定位路口、標記機箱／攝影機等設備，產生 Visio 配置圖（.vsdx）、繪圖總表（.xlsx），並經 Google Apps Script 上傳到使用者自己的試算表與雲端資料夾。
- 部署：GitHub Pages。正式版 `/`，測試版 `/beta/`（資料鍵全部加 beta，跟正式版分開）。
- 沒有建置工具、沒有 package.json：**單一檔案** `index.html`（約 850KB）＋ `sw.js`（離線快取）。

## 檔案地圖
| 路徑 | 說明 | 可以手改嗎 |
|---|---|---|
| `index.html` | 正式版全部程式（UI、繪圖、Visio/Excel 匯出、內嵌 Apps Script） | ✅ |
| `sw.js` | Service Worker 快取（CACHE 名稱） | ✅ |
| `beta/index.html`、`beta/sw.js` | 由 `sh beta/make-beta.sh <來源index.html>` 產生 | ⛔（hook 會擋） |
| `beta/make-beta.sh` | 產生測試版的腳本；新增 localStorage 鍵時要在這裡加 beta 對應 | ✅ |
| `refpts/*.json` | 附近桿子參考點，每月 GitHub Actions 由 `tools/build_refpoints.py` 產生 | ⛔（hook 會擋） |
| `lib/` | 自架程式庫（jszip、exceljs、leaflet），index.html 用 **SRI** 驗證 | ⛔（hook 會擋） |
| `fonts/twkai/` | 全字庫正楷體子集（OFL） | 盡量不動 |
| `.github/workflows/refpoints.yml` | 每月更新參考點；Mapillary 金鑰在 repo Secret `MAPILLARY_TOKEN` | ✅ |

## 版本號（每次改版都要注意）
- `const APP_VER="NNN"`（index.html）：**每次發版 +1**。手機版靠它偵測新版並自動更新，不加就不會更新。
- `GAS_VERSION`（index.html）＝工具要求的**最低** Apps Script 版本；內嵌 `#gasSrc` 的 `var VERSION` 必須 ≥ 它。改了 Apps Script 介面才一起調高，並提醒使用者重新貼程式碼、部署新版本。
- 測試版有正式版沒有的功能時，**不能**直接 `make-beta.sh index.html`（會蓋掉測試版功能），要用開發複本產生。

## 工作規則（kani 指定）
- **大功能／新系統**：①訪談 3～5 題、一次一題 → ②設計稿（架構、資料流、試算表欄位、權限、失敗情境）等確認 → ③以沒看過討論的角度審查 → ④實作＋安全檢查（輸入驗證、金鑰不寫死、權限、個資外洩）。
- **小修改**（改字、單一函式、小 bug）：直接改，說明改了哪裡。
- 新功能預設先放測試版，kani 說「上線」才進正式版；但已上線功能的**修正**可以直接改正式版再同步測試版。
- PR 測試通過後直接合併到 `main`，合併後回報即可。
- 用到 API、模型、函式庫時先確認最新版，已淘汰的要換掉並說明。
- 不能拖慢「讀取」和「定位」速度。

## Apps Script（後端）
- 內嵌在 `index.html` 的 `<script type="text/plain" id="gasSrc">`，使用者自己貼到自己的試算表部署。
- 規範細節見 skill `gas-conventions`（改 Apps Script 時 Claude 會自動套用）。

## 測試方式
- 自動測試：`node --test tests/gas.test.js tests/app.test.js`（虛構資料；雲端容器的環境變數見 `docs/開發紀錄/開發與測試流程.md`），GitHub 每個 PR 也會跑。畫面有改時另外用手機尺寸截圖確認。
- hooks（`.claude/settings.json`）會在每次改完 `index.html`／`sw.js`／`.gs` 後自動做 JavaScript 語法與版本號檢查；需要電腦有 Node.js，沒有就略過。

## 常用流程
- 發版：`/release`（skill，只有使用者呼叫時才跑）。
