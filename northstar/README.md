# Trackin 台股研究工作區

依《投資組合管理平台_最終系統規格書》1.0 製作的繁體中文前端。採原生 HTML、CSS 與 JavaScript ES Modules，透過 Firebase Authentication 驗證 Google 帳號，個人工作區依 UID 儲存在 Cloud Firestore。收盤行情及三大法人採官方資料，研究總覽顯示分市場金額，個股頁顯示買賣股數。

## 在本機開啟

在本目錄執行下列指令，需要 Node.js 22 以上。啟動網站及服務測試均可直接使用 Node.js。

~~~powershell
node server.js
~~~

預設開啟 [http://localhost:4173/](http://localhost:4173/)。Google 登入需使用 Firebase 授權的主機名稱。所有資產採相對路徑，頁面導覽使用 hash，支援 GitHub Pages 專案子路徑。

按「使用 Google 登入」，在 Google 視窗選擇帳號。初次登入的帳戶、持倉、追蹤清單皆為空。可從全站搜尋輸入「台積」開啟研究頁，加入追蹤，再按「加入持倉」建立帳戶並輸入股數。登出後可選另一個 Google 帳號驗證清單隔離。

## 程式結構

| 路徑 | 責任 |
|---|---|
| `public/index.html`、`public/styles.css`、`public/assets/` | 網頁入口、響應式版面、品牌及台灣地圖 |
| `public/js/pages.js`、`public/js/ui.js` | 六個頁面、行情狀態、表單與鍵盤搜尋元件 |
| `public/js/app.js` | 路由守衛、畫面更新、表單流程與各區塊重試 |
| `public/js/services/personal.js` | 欄位驗證、帳戶及清單異動 |
| `public/js/services/firebase-personal.js`、`firestore.rules` | Google 登入、工作區即時讀取與交易寫入、依 Firebase UID 授權 |
| `public/js/services/catalog.js`、`public/data/exchange.js` | ISIN 主檔、官方收盤價、最近五個交易日的法人快照，另以年度交易日索引讀取歷史日報 |
| `scripts/sync-market.mjs`、`public/js/services/reports.js` | 讀取兩交易所的公開報表、核對交易日與法人合計、更新靜態快照 |
| `public/js/services/market.js` | 分區非同步載入、正規化資料、獨立市場快取與故障模擬 |
| `tests/` | 服務測試與瀏覽器端對端測試 |

本機專案連到 `northstar-invest`。首次儲存時，Firestore 會建立 `workspaces/{uid}`，存放個人設定、投資帳戶、持倉與追蹤清單。該文件僅開放對應的 Google 登入使用者讀寫。舊版存於瀏覽器的個人資料需另行移轉。

台股主檔來自 ISIN 公開清單，涵蓋上市櫃股票、特別股、創新板股票、臺灣存託憑證與 ETF。沒有官方收盤價或無法人明細時顯示缺資料，持有數量仍可閱讀。行情和法人資料可從畫面連回交易所原表。基本面與新聞仍使用測試樣本。新聞只保留標題、來源、來源提供的發布日期與 HTTPS 原文連結。來源未提供發布時分時，畫面標示日期精度。

## 資料更新與 Pages 發布

個股報價每 5 秒更新，漲跌金額及百分比按該筆成交的昨收參考價計算。日 K 線可水平拖曳，也可用歷史位置滑桿回看。紅色實心 K 棒代表收高於開，綠色實心 K 棒代表收低於開。

公司財報使用 FinMind 損益表及資產負債表。財報顯示最新一期、上季與去年同期，並列出營收、獲利、EPS、ROE 與資產負債指標。比率的季變動與年變動用百分點表示。ROE 使用本期稅後淨利除以期初、期末平均權益，未年化。

月營收表顯示最近 12 筆月營收，並用上個月及去年同月計算月增率和年增率。營收、獲利及報酬率改善標紅，轉弱標綠。負債比率下降標紅，上升標綠。資產、負債及權益總額的變動維持中性色。

首頁台指期透過本機伺服器的 `/api/futures` 查詢期交所行情網，每 30 秒更新同一近月契約的日盤、夜盤分時走勢與最近漲跌幅。休市時段留白，夜盤時間跨日換算。靜態部署時，台指期分時需另外提供此端點。開啟中的網頁每五分鐘檢查股票官方快照。來源暫時無法回應時，畫面保留上次資料的日期。

台指期日 K 可用與個股相同的期間和歷史位置控制。歷史日 K 將同一交易日、同一近月契約的夜盤與日盤合成 OHLC，並隨期貨到期換月。換月價差保留在近月連續走勢裡。

執行 `node scripts/sync-market.mjs` 可重抓交易所公開資料，再執行 `node scripts/archive-flows.mjs` 更新近一年的法人交易日索引及上櫃每月檔案。上市較早交易日依所選日期讀取 FinMind，市場總額及個股股數分別查詢。本機伺服器每 30 分鐘檢查更新，重新整理頁面即可載入新版。未收盤、休市或未公告時顯示已有報表的實際交易日。市場金額採新臺幣元，個股以股計；外資排除外資自營商，自營商含自行買賣與避險。

GitHub Actions 從 `main` 發布 `northstar/public/` 至 GitHub Pages。排程於台灣時間週一至五 16:20、19:20 嘗試更新後發布，也可手動執行。排程可能受到 GitHub 排隊及交易所服務狀態影響。

## 部署行情後端

倉庫根目錄的 `render.yaml` 定義 Render 免費 Web Service。它會從 `main` 建置 `northstar/`，先跑測試，再以 Node.js 同時供應前端、`/api/quote` 和 `/api/futures`。Render 使用 `/api/health` 判斷服務是否可用；行情來源中斷時，各行情端點回傳可重試的錯誤，首頁保留原始時間的快取。Render 免費服務從休眠恢復時可能需要較長時間。

GitHub Pages 預設使用 `https://trackin-market.onrender.com` 取得即時行情。更換後端時，可設定 GitHub Actions 變數 `TRACKIN_API_ORIGIN` 並重新執行 Pages 工作流程。行情後端只對 `TRACKIN_PAGES_ORIGIN` 指定的網站開放跨網域讀取。Google 登入和個人資料繼續由同一個 Firebase 專案管理。若也要在 Render 網址使用 Google 登入，請將該網域加入 Firebase Authentication 的授權網域。

## 測試與重現

~~~powershell
node --test tests/services.test.js
~~~

若測試環境已安裝 Playwright 與 Chrome，可在預覽伺服器執行期間執行下列指令。測試使用獨立瀏覽器內容，不會修改日常瀏覽器的清單。

~~~powershell
node tests/browser.mjs
~~~

`PLAYWRIGHT_PATH` 可指定已安裝的 Playwright 套件路徑。`PREVIEW_URL` 可覆寫測試網址；`BROWSER_CHANNEL=msedge` 可切換為 Edge。瀏覽器測試各跑 1440px 與 360px 兩種寬度。

登入後，可用下列相對網址重現局部故障：

~~~text
/?mock-quote=timeout#/stock/2330
/?mock-fundamentals=rate#/stock/2330
/?mock-news=auth#/stock/2330
/?mock-quote=empty#/stock/2330
/?mock-quote=stale#/stock/2330
~~~

每個故障參數對該標的與區塊的首次請求生效，按「重試」後回到原本的測試資料。重新載入頁面可再次重現故障。已過期的固定快照，在重試成功後仍標示其原始時間。測試離線時，先開啟標的，再以瀏覽器開發者工具切換為離線；同一個已載入的工作區仍可讀取清單與有時間標記的快取。

## 本階段驗收

| 規格書第 9 節 | 已驗證結果與邊界 |
|---|---|
| 1、8、10 技術、憑證與資料來源 | 原生靜態前端可由本機 HTTP 開啟；公開 Web 設定用於 Firebase Google 登入。GitHub Pages 由專用 workflow 發布。 |
| 2、3 登入與個人隔離 | 未登入導向登入頁、重新載入保留工作階段、登出、A/B 清單及設定隔離、跨帳戶 ID 的修改拒絕均通過。瀏覽器迴歸測試使用獨立的測試身分提供者。 |
| 4 台股研究 | 代碼與名稱搜尋、無結果提示、鍵盤選取、行情來源與時間、缺值、新聞排序及原文連結通過。 |
| 5、6 帳戶及持倉範圍 | 新增／編輯／封存／刪除帳戶、持倉異動、拒絕無效數量、追蹤去重、取消刪除、重新登入保留資料均通過。頁面按規格僅呈現市場資料與個人清單。 |
| 7 資料服務故障 | 通過逾時、限流、授權失敗、空資料、過期、離線快取、重試只更新對應區塊，以及行情缺失保留股數的測試。 |
| 9 響應式介面 | Chrome 158 與 Edge 158 在 1440px、360px 均通過六頁主要流程與寬度檢查。Safari、前一主要版本及實體行動裝置尚待相容性驗收。 |
