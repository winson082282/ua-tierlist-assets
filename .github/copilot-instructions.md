# 專案背景與修改注意事項

## 產出與部署

- 天梯表原始碼位於 `TierList/`，網頁入口是 `UA天梯表網頁.html`。修改原始檔，不要修改 `TierList/bin/` 內的任何檔案。
- `TierList/.vscode/settings.json` 設定 Run on Save：儲存指定的 HTML、JS 或 CSS 原始檔時，會呼叫 `build-blogger.ps1`，將本地 JS、CSS 內嵌到單一的 `bin/Blogger用.html`。此腳本會覆寫該檔案，因此不要執行；編輯時也要留意並避免 Run on Save 自動觸發。
- 單一 HTML 供使用者自行貼到 Google Blogger 發布；不要自行修改或產生 `bin` 內的檔案。

## 原始碼與資料

- `main.js` 負責 Google Sheets 資料載入、篩選、排序及天梯表功能；`style.css` 負責主要版面。`selection.js`、`selection-codec.js` 和 `selection.css` 處理選取、分享及抽選相關功能；`image-export.js` 處理圖片匯出共用功能。
- 網頁執行時從 Google Sheets 發布的 CSV 載入牌組與篩選選項，網址定義在 `main.js`。`水鬼團UA天梯表維護.xlsx` 是 Google Sheets 下載下來供參考的快照，不是網頁執行時使用的資料庫。

## Blogger 版面

- 測試頁：<https://mizuoni.blogspot.com/p/union-arena-tier-list-test.html?m=1>
- 正式頁：<https://mizuoni.blogspot.com/p/union-arena-tier-list.html?m=1>
- `?m=1` 是行動版，`?m=0` 是網路版。以下是目前佈景主題的觀察，並非所有 Blogger 主題皆相同；更換主題後須重新確認。
- 目前外層結構為 `body > #navbar` 與 `body > .content` 同層，內容則位於 `.content > .content-outer > ... > .post-body.entry-content > .tier-list-container`。
- 原本全域 `body` 使用 flex，Blogger 的 `.content` 會依內容縮窄，導致觀看模式比有抽選面板的抽選模式窄。直接移除 body flex 又會讓行動版空白 `#navbar` 佔據頂端約 30px，並使有最大寬度的 `.content-outer` 靠左。
- `main.js` 偵測 `.post-body.entry-content` 後，替 body 加上 `tier-list-blogger-host`，並替容器加上 `in-blogger-host`。`style.css` 保留 body flex，讓 Blogger 的 `.content` 填滿可用寬度，並將 `.content-outer` 置中；容器 class 另用於浮動篩選區。修改相關邏輯時，請同時維持獨立頁面與 Blogger 兩種模式的行為。
- 目前主題的 `.content-outer` 行動版最大寬度為 960px，網路版曾實測為 1500px；這些數值是觀察結果，不應假設為 Blogger 通用限制。

## 驗證

- 瀏覽器測試頁位於 `TierList/URL_tests/selection-codec.test.html` 和 `TierList/URL_tests/selection-integration.test.html`。整合測試需透過本機 HTTP 伺服器開啟，並能載入 Google Sheets 與 CDN 資料。
- 修改版面時，檢查獨立頁面及 Blogger 中的觀看／抽選模式，並涵蓋行動與較寬螢幕；注意內容寬度、置中及頂端空白。測試若有既有失敗或外部資料無法載入，應如實回報。
- 驗證時不要執行會修改 `TierList/bin/` 的建置或自動化流程。
