# 技術架構

分罐記帳是一個純前端的 PWA：瀏覽器直接載入 `index.html` 與 `css/`、`js/` 的檔案，**沒有框架、沒有建置流程**。帳號與資料同步使用 Firebase，網站部署在 GitHub Pages。

| 項目 | 使用技術 |
|---|---|
| 畫面 | HTML + CSS + 原生 JavaScript（一般 `<script>`，不是 ES module） |
| 離線 | Service Worker（`sw.js`）、Firestore 離線持久化（`enablePersistence({synchronizeTabs:true})`） |
| 帳號 | Firebase Authentication（Google、Email／密碼）；Firebase SDK 10.12.2 compat 版，從 gstatic 載入 |
| 資料庫 | Cloud Firestore |
| 權限 | Firestore 安全規則（`firestore.rules`） |
| 部署 | GitHub Pages（儲存庫根目錄就是網站根目錄） |

相關文件：計算規則見 [calculation-rules.md](calculation-rules.md)；部署與 Firebase 設定見 [deployment.md](deployment.md)。

### 系統架構

每位成員的手機各自執行同一個 PWA。資料先存在本機（localStorage），登入後由同步層和 Firestore 保持一致，所以沒有網路也能記帳；共用罐就是兩個帳號透過 Firestore 讀寫同一份資料。程式檔案由 GitHub Pages 提供，經過 Service Worker 快取；App 另外會讀取線上的 `js/config.js`，偵測是否有新版本。

```mermaid
flowchart LR
  A[你的手機] --> PWA
  B[對方的手機] --> PWA
  subgraph PWA[分罐記帳 PWA]
    UI[畫面<br/>總覽、明細、設定、表單、月結算]
    CALC[計算核心<br/>分配、結轉、墊付]
    SYNC[同步層<br/>帳本、共用罐、回報]
    LOCAL[(本機儲存<br/>localStorage)]
    SW[Service Worker<br/>離線快取]
  end
  SYNC <--> LOCAL
  SYNC --> AUTH[Firebase Auth<br/>Google、Email 登入]
  SYNC <--> FS[(Firestore<br/>資料庫與安全規則)]
  GH[GitHub Pages<br/>提供程式檔案] --> SW
  UI -.->|新版本偵測| GH
```

---

## 離線與版本更新

- **Service Worker（`sw.js`）**
  - 快取名稱是 `fenguan-<版本>`。版本來自 `index.html` 註冊時帶的 `sw.js?v=<APP_VERSION>`，所以 `sw.js` 本身不用改版本號。
  - 安裝時預先快取 `CORE` 清單中的檔案（App 啟動需要的所有檔案）。
  - 自己網域的檔案一律**網路優先**，並向伺服器驗證（`cache:'no-cache'`），避免 `index.html`、`css/`、`js/` 混用不同版本；離線時才使用快取。
  - 只快取自己網域、字型（Google Fonts）與 Firebase SDK（`www.gstatic.com`）。Firebase 的登入與資料連線、匯率服務（v46，`cdn.jsdelivr.net`、`*.currency-api.pages.dev`）一律直接走網路。
- **新版本偵測（`js/notify.js`）**：啟動 8 秒後，以及 App 回到前景時（最多每 15 分鐘一次），讀取線上的 `js/config.js` 比對 `APP_VERSION`；版本不同時，通知鈴鐺提示重新載入。

---

## 檔案結構與職責

### App 內部分層

從概念上把程式分成四層，箭頭表示上層使用下層。實際上所有檔案共用同一個全域範圍，**不是嚴格分層**：例如同步層收到雲端資料後會呼叫 `safeRender()` 重繪畫面，舊資料轉換也分散在多個檔案（見[舊資料轉換](#舊資料轉換)）。

```mermaid
flowchart TB
  subgraph L1[事件與畫面]
    E[事件分派<br/>data-action] --- V[總覽與明細<br/>依罐子類型顯示] --- ST[設定] --- F[表單與面板] --- SUM[月結算]
  end
  subgraph L2[計算核心]
    P[計畫分配] --- M[逐月推進] --- C[超支墊付] --- JO[共用罐超支平分] --- SP[個人支出]
  end
  subgraph L3[狀態與同步]
    STATE[狀態 S<br/>localStorage] --- LS[帳本同步] --- J[共用罐<br/>撥款、墊付鏡像] --- RPT[回報問題]
  end
  subgraph L4[平台]
    SWK[Service Worker] --- VER[版本、更新紀錄<br/>與通知] --- MIG[資料轉換] --- ERR[錯誤紀錄]
  end
  L1 --> L2 --> L3 --> L4
```

| 層 | 主要檔案 |
|---|---|
| 事件與畫面 | `main.js`、`views/home.js`、`views/list.js`、`calendar.js`、`month.js`、`views/settings.js`、`summary.js`、`dev.js`、`sheet.js`、`entry.js`、`color.js`、`ui.js`、`reorder.js` |
| 計算核心 | `calc.js`（評等在 `summary.js`）；外幣換算 `currency.js`（v46）；分類與子分類 `categories.js`（v50） |
| 狀態與同步 | `state.js`、`cloud.js`、`shared-jars.js`、`account.js`、`report.js`；固定收支 `recurring.js`（v47） |
| 平台 | `sw.js`、`config.js`、`changelog.js`、`notify.js`、`setup.js`、`init.js` |

### 檔案

```
index.html             畫面骨架；CSS 與 JS 的載入順序寫在這裡
sw.js                  Service Worker：離線快取（CORE 清單）
firebase-config.js     Firebase 專案設定（公開資訊，必須 push）
firestore.rules        Firestore 安全規則（修改後要貼到 Firebase 主控台）
manifest.webmanifest   PWA 設定
icon-192.png / icon-512.png / apple-touch-icon.png
css/
  base.css             配色變數（含深色模式）、版面、共用元件、分頁列、提示訊息、動態效果
  notify.css           通知鈴鐺與通知面板
  home.css             總覽：罐子、各罐收支、拖拉排序、超支樣式；總覽與明細共用的月份選擇器（v51）
  list.css             明細：紀錄列、月初結算、圓餅圖、搜尋、左滑刪除、列表／日曆切換與日曆（v48）
  sheet.css            底部表單：記帳、計算機鍵盤、分類面板、emoji 與顏色面板
  settings.css         設定頁
  dev.css              開發者選項
  report.css           回報問題：表單、我的回報、回報管理、鈴鐺的回報通知
  summary.css          月結算的共用版面與動畫
  themes.css           月結算的 7 種風格（.th-<id>）
docs/                  專案文件
```

#### js/

依載入順序排列：

| 檔案 | 職責 |
|---|---|
| `config.js` | `APP_VERSION`（新版本偵測會讀取線上的這個檔案）、`DEV_UID`（開發者帳號）、程式錯誤紀錄（最早載入，記錄 `error`／`unhandledrejection` 最近 10 筆） |
| `changelog.js` | `CHANGELOG`：所有版本的更新紀錄（由新到舊）；`changelogOk()` 檢查第一筆是否等於 `APP_VERSION` |
| `state.js` | 共用工具（`uid`、`today`、`esc`、`money`）、預設資料 `defaults()`、全域狀態 `S`、明細頁的篩選狀態、本機儲存 |
| `cloud.js` | Firebase 初始化、登入狀態監聽、帳本與紀錄的同步、寫入流程（`persist`、`putTxn`、`removeTxn`、`replaceAll`）、`safeRender()` |
| `shared-jars.js` | 共用罐：監聽罐子與紀錄、邀請、成員管理、撥款與墊付紀錄的同步（mirror）、共用支出的修改資訊 `editNote()`、`byLine()`（v45）、`migrateSharedCats()` |
| `account.js` | 登入、註冊、重設密碼、登出 |
| `setup.js` | 舊資料轉換 `migrate()`、`migrateAlloc()`；防止雙指縮放；動態效果設定 |
| `notify.js` | 通知鈴鐺（目前版本的更新內容、v36 轉換說明、回報通知）、新版本偵測 |
| `init.js` | 啟動流程 `init()`、匯出／還原備份、匯出 CSV |
| `currency.js` | 外幣（v46）：匯率的取得與保存（`fxRefresh()`、`fxHist()`、`fxResolve()`）、換算與四捨五入（`fxConvert()`、`fxRateFromTwd()`、`fxAmount()`）、幣別名稱與符號、`migrateCurrencies()`。見下方[外幣與匯率](#外幣與匯率v46) |
| `recurring.js` | 固定收支（v47）：產生邏輯 `recurringDue()`（純函式）、檢查與產生 `recurringCheck()`、待確認 `recPending()`、略過 `recSkip()`、鈴鐺的新紀錄 `recNew()`、設定頁的列表與總覽／明細的待確認區塊、`migrateRecurring()`。表單的設定欄位、新增與修改設定在 `entry.js`。見下方[固定收支](#固定收支v47) |
| `calc.js` | 計算核心：罐子類型（`isSave()`、`carries()`）、計畫分配、共用罐撥款、結轉、月底結算、超支墊付、共用罐超支平分；`migrateCover()`、`migrateKind()`、`migrateJarPlan()`、`migrateJarOwner()` |
| `categories.js` | 支出分類的子分類（v50）：主分類與子分類的判斷 `catParent()`、`isSubCat()`、`catRootId()`、`catSubs()`、`catRoots()`；沿用主分類的 emoji 與罐子 `catEmoji()`、`catBucketId()`；「餐飲・午餐」`catFullName()`；依主分類加總 `catRollup()`（含「未細分」`CAT_UNSPLIT`）；設定頁的修改 `addSubCat()`、`setCatBucket()`、`deleteCat()`（見 [calculation-rules.md](calculation-rules.md#13-支出分類的子分類v50)） |
| `views/home.js` | `render()`、總覽頁、儲蓄目標（`goalView()`、`checkGoals()`，v44）；以及明細與總覽共用的紀錄清單 `monthItems()`、`jarSpendItems()`、`sharedExpenseItems()` |
| `views/list.js` | 明細頁：紀錄列、月初結算、本月超支墊付、圓餅圖（v50：點有子分類的主分類展開子分類 `listCatRoot`）、搜尋（v50：備註與分類名稱 `searchText()`） |
| `calendar.js` | 明細的日曆（v48）：每日一般支出 `calDaySpend()`、四個等級 `calLevels()`、金額簡寫 `calShort()`、日曆顏色 `calColorOf()`（這四個是純函式，見 [calculation-rules.md](calculation-rules.md#12-明細的日曆v48)）；列表／日曆切換、日曆與選取日的紀錄 |
| `month.js` | 月份切換（v51）：總覽與明細共用的月份選擇器 `monthNav()`（‹ 年月 ›、原生月份選擇、「回到本月」）；兩頁共用 `listMonth`。純函式 `monthStep()`（不超過 `horizon()`）、`monthClamp()`、滑動判斷 `monthSwipeDir()`；排除區域 `swipeBlocked()`；切換與動畫 `goMonth()`、`goMonthTo()`。見下方[切換月份](#切換月份v51) |
| `views/settings.js` | 設定頁（分區展開狀態、支出分類分組；v50：子分類的展開與刪除主分類時的詢問 `openCatDelete()`） |
| `summary.js` | 月結算畫面、評等、結算風格 `THEMES`、`migrateTheme()`；v50：分類排行依主分類，展開後先列子分類 |
| `dev.js` | 開發者選項（連點設定頁的版本號 7 次開啟）：評等條件、結算風格、更新紀錄、回報管理 |
| `report.js` | 回報問題：監聽 `reports`、送出（圖片壓縮）、我的回報、回報管理、鈴鐺的新回報／新進度 |
| `sheet.js` | 底部表單的開關、下拉收合、背景鎖定捲動、emoji 面板 |
| `color.js` | 罐子顏色面板（推薦色、我的顏色）、依底色決定文字顏色、`migrateColors()` |
| `entry.js` | 記一筆／編輯：計算機鍵盤、分類列（v50：選有子分類的主分類時，下方展開一排子分類 `subRowHtml()`）與分類面板、存檔 |
| `ui.js` | 提示訊息（含復原）、左滑刪除、刪除共用支出 `delShared()`（v45） |
| `reorder.js` | 拖拉排序：總覽長按罐子、設定頁罐子與分類（組內）的 ≡ 把手 |
| `main.js` | 事件分派（click／input／change），最後呼叫 `init()` 啟動 |

---

## script 載入順序與注意事項

`index.html` 依序載入：

```
firebase-config.js → Firebase SDK（app、auth、firestore compat）
→ js/config.js → changelog.js → state.js → cloud.js → shared-jars.js → account.js
→ setup.js → notify.js → init.js → calc.js → categories.js → currency.js → recurring.js → views/home.js → views/list.js → calendar.js → month.js
→ views/settings.js → summary.js → dev.js → report.js → sheet.js → color.js
→ entry.js → ui.js → reorder.js → main.js
```

所有 JS 檔案共用同一個全域範圍，因此：

- **檔案頂層直接執行的程式碼，只能使用前面已載入的檔案定義的東西。** 例如 `changelog.js` 頂層會讀 `APP_VERSION`，所以 `config.js` 必須排在它前面；`setup.js` 頂層會呼叫 `applyMotion()`。
- **函式宣告不會跨檔案提升。** 在函式內部互相呼叫沒有問題（呼叫時所有檔案都已載入）。`init()` 在 `main.js` 的最後才呼叫，所以啟動流程可以用到任何檔案的函式。
- **不要在兩個檔案用 `const`／`let` 宣告同名的變數**，會造成 SyntaxError，整個檔案都不會執行。
- **任何一個檔案載入失敗，App 會停在右上角顯示「載入中」的狀態。** 載入失敗的檔名會記到錯誤紀錄。
- 新增或刪除 `css/`、`js/` 的檔案時，要同時更新 `index.html` 的載入清單（注意順序）與 `sw.js` 的 `CORE`。

### 事件與畫面更新

- 互動元素用 `data-action="xxx"` 標記，由 `main.js` 的 click／input／change 監聽器依 `data-action`、`data-edit` 分派。不要寫 inline `onclick`。
- 畫面更新呼叫 `render()`。雲端同步觸發的重繪使用 `safeRender()`：使用者正在編輯 `#view` 裡的輸入框時，先暫緩重繪，離開欄位後才更新。

---

## 計算核心概覽

`stats()` 每次都從紀錄重新計算所有罐子的餘額。只有「依計畫分配」的收入會先經過計畫分配；支出、轉移、全部放入一罐的收入直接進入逐月推進。撥給共用罐的錢有兩個來源：每月撥款依自己的撥款設定 `jarPlan` 計算；超支份額則讀取自己寫入共用罐的 `cover` 紀錄。兩者都算所屬罐子自己的支出。

這張圖只是概覽，各步驟的規則與輸出欄位以 [calculation-rules.md](calculation-rules.md) 為準。

```mermaid
flowchart TB
  R[個人紀錄<br/>支出、轉移、全部放入一罐的收入] --> MW
  RI[依計畫分配的收入] --> PA[計畫分配<br/>依每月金額分配，超出計畫的放入 excessTo]
  JP[撥款設定 jarPlan<br/>每月撥款] --> MW
  CV[自己寫入共用罐的 cover 紀錄<br/>超支份額] --> MW
  PA --> MW
  subgraph MW["逐月推進 stats()，每個月依序計算"]
    B1[本月餘額<br/>上月結轉＋本月進－本月出] --> B2[超支墊付<br/>依 coverBy，不連鎖] --> B3[月底結算<br/>歸零罐子結算進 sweepTo]
  end
  MW --> O1[罐子餘額]
  MW --> O2[總覽的顯示<br/>花費型：可用、超支<br/>儲蓄型：本月淨存、累積]
  MW --> O3[個人支出<br/>月結算與評等]
  B3 -.->|成為下個月的上月結轉| B1
```

---

## 資料結構

罐子餘額**不儲存**，每次都從紀錄即時計算。所以修改過去的紀錄後，之後月份的結轉與結算會自動跟著更新。

### 全域狀態 `S`

存在 localStorage 的 `fenguan-ledger-v1`；登入後與 Firestore 的 `ledgers/{ledgerId}` 同步。

| 欄位 | 說明 |
|---|---|
| `buckets[]` | 個人罐子 `{id, name, color, amt, kind, carry, coverBy, goal, goalReachedAt}`。`goal` 是儲蓄型的目標金額（v44，數字；未設定為 `null` 或沒有這個欄位）；改成花費型時保留但不使用。`goalReachedAt` 是第一次達成目標的時間（ms），用來避免重複提示，見 [calculation-rules.md](calculation-rules.md#儲蓄目標v44)。`amt` 是每月金額；`kind` 是類型：`'spend'` 花費型、`'save'` 儲蓄型（v43）；`carry` 表示會不會結轉：儲蓄型一律是 `true`，花費型的 `true` 表示「沒花完的錢留到下個月」，`false` 表示月底歸零（舊版裝置只看 `carry`，所以算出的金額一致）；`coverBy` 是超支時墊付的個人罐子 id（`null` 表示不墊付，不能是自己）。舊資料可能留有 `pct`（比例），已不使用 |
| `categories[]` | 個人分類 `{id, emoji, name, bucketId, parentId?}`。`bucketId` 只能是個人罐子；陣列順序就是設定頁與分類面板中各組內的順序。v50：有 `parentId`（指向主分類）的是**子分類**，只有一層；子分類的 `bucketId` 一律和主分類相同（主分類改罐子時一起改，計算時也一律看主分類的罐子 `catBucketId()`），`emoji` 可以是空字串（沿用主分類的）。`parentId` 找不到主分類、或指向另一個子分類時，當作主分類。共用罐的共用分類沒有子分類 |
| `txns[]` | 個人紀錄，見下方「紀錄」 |
| `allocMode` | 固定為 `'amount'`（比例模式已在 v26 移除，舊資料由 `migrateAlloc()` 轉換） |
| `excessTo` | 收入超過計畫的錢放入的罐子（只能是儲蓄型） |
| `sweepTo` | 歸零罐子月底的剩餘或不足放入的罐子（只能是儲蓄型） |
| `kindV43` | v43 罐子類型轉換（`migrateKind()`）已完成的旗標 |
| `kindNote` | 轉換後在設定頁「罐子」分區顯示提示，請使用者檢查每個罐子的類型；任何一台裝置按「知道了」後改為 `false`，所有裝置都不再顯示 |
| `remainderId` | v31 以前的「指定罐子」。v32 起只由 `migrateCover()` 讀取（帳本沒有 `excessTo`、`sweepTo` 時轉換）；寫回雲端時填入 `sweepTo` 的值，給舊版裝置使用 |
| `jarPlan{}` | 自己對各共用罐的撥款設定，key 是共用罐 id：`{from, until, name, hist[]}`。`from` 是開始撥款的月份；`until` 是不再是成員後停止的月份（不含）；`name` 是共用罐名稱的備份；`hist[]` 每筆 `{m, amt, src, coverBy}`，從 `m` 月起生效 |
| `jarOwnerV36` | v36 共用罐所屬罐子轉換（`migrateJarOwner()`）已完成的旗標 |
| `jarOwnerNote` | 轉換時改掉的墊付設定說明 `{at, items[]}`，顯示在通知面板 |
| `shelfOrder[]` | 總覽的罐子順序（含共用罐 `sj:<jarId>`） |
| `currencies[]` | 已新增的外幣代碼（v46），例如 `['JPY']`。沒有這個欄位時由 `migrateCurrencies()` 補上日幣；使用者刪光了就是空陣列。台幣一律可以選，不在清單中 |
| `recurring[]` | 固定收支的設定（v47），見下方「固定收支的設定」 |
| `recurringSkips[]` | 被略過或被使用者刪除的月份（v47），每筆是 `'{設定id}_{YYYY-MM}'`，這些月份之後不再產生。**只用 `arrayUnion`／`arrayRemove` 寫入雲端**（不放進 `persist()`），避免兩台裝置互相覆蓋；只有還原備份、清除資料時整份寫入 |
| `myColors[]` | 我的顏色（色碼，最多 16 個；個人罐子、共用罐與日曆顏色的面板共用） |
| `calColor` | 明細日曆的主色（v48，色碼）；沒有設定（`null` 或沒有這個欄位）時使用預設的 `#E07B39`。在設定頁「顯示」修改 |
| `gradeRules` | 評等條件 `{sRate, aRate, bMaxOver}`；`null` 時使用預設值 |
| `sumTheme` | 月結算風格 id |
| `themeText{}` | 各風格自訂的稱號與評語 `{<風格id>: {titles, comments}}` |
| `gradeComments` | v22 的評語，已由 `migrateTheme()` 轉入 `themeText.classic`；寫回雲端時一律填 `null` |
| `ledgerId`、`ledgerOwner`、`ledgerName` | 只存在本機，記錄這台裝置連到哪個雲端帳本；匯出備份時不包含 |

**固定收支的設定（`recurring[]`，v47）**：

| 欄位 | 說明 |
|---|---|
| `id` | 設定 id（`r` 開頭） |
| `type`、`amount`、`note` | 類型（`expense`／`income`／`transfer`）、金額（台幣）、備註 |
| `catId`、`bucketId` | 支出：分類（只能是個人罐子的分類，可以是子分類）；`bucketId` 是建立時的罐子，產生時一律依分類**目前**所屬的罐子（子分類是主分類目前的罐子） |
| `mode`、`target` | 收入：`'pct'` 依每月計畫分配；`'one'` 全部放入 `target` |
| `from`、`to` | 轉移：只能是個人罐子 |
| `day` | 每月幾號（1～31）；該月沒有這一天時，在月底那天 |
| `startMonth`、`endMonth` | 開始月份；結束月份（`null` 表示沒有結束） |
| `how` | `'auto'` 自動記帳／`'confirm'` 提醒確認 |
| `paused`、`pauses[]` | 是否暫停；每一段暫停期間 `{from, to}`（`YYYY-MM-DD`，`from` ≤ 到期日 < `to` 的月份不產生；`to` 為 `null` 表示還在暫停） |
| `createdAt` | 建立時間（ms） |

設定用到的分類或罐子被刪除時不產生，設定頁標示「需要修改」；被固定收支（收入、轉移）使用的罐子不能刪除。

`jarPlan.hist` 的欄位：

- `src` 是共用罐的**所屬罐子**（撥款來源）。
- `coverBy` 是共用罐超支時，自己的份額由哪個個人罐子墊付。
- v36 起，`setJarPlan(jid,'src',…)` 會同時改 `coverBy`，兩者一律相同；v35 以前的月份可能不同或為 `null`，維持原樣。
- 新的共用罐用 `newJarPlan()` 建立；修改一律透過 `setJarPlan()`（只從當月起生效）。

#### 紀錄（`txns[]` 與 `ledgers/{id}/txns`）

共同欄位：`{id, ts, type, amount, date, note}`；`date` 為 `YYYY-MM-DD`，`ts` 為建立時間。

| `type` | 其他欄位 |
|---|---|
| `income` | `mode`：`'pct'` 依每月計畫分配；`'one'` 全部放入 `target` |
| `expense` | `catId`、`bucketId`；外幣支出另有外幣欄位（見下方）。v50：選子分類時 `catId` 是子分類的 id，`bucketId` 是主分類的罐子；紀錄不另外存主分類 |
| `transfer` | `from`、`to`（v36 起不能選共用罐；舊紀錄可能是 `sj:<jarId>`） |

`id` 以 `sj:` 開頭的值代表共用罐（`isSJ()`、`sjId()`）。

**固定收支產生的紀錄（v47）**：一般紀錄，另外有 `recurringId`（設定 id）、`recurringMonth`（`YYYY-MM`），自動記帳產生的另有 `recAuto:true`。`id` 固定為 `rec_{設定id}_{YYYY-MM}`，同一筆設定的同一個月份只會有一筆。編輯時保留這些欄位；列表標示「固定」。

**外幣欄位（v46）**：個人支出與共用罐的 `expense` 使用外幣時才有，沒有 `currency` 就是台幣。

| 欄位 | 說明 |
|---|---|
| `currency` | 幣別代碼，例如 `'JPY'` |
| `origAmount` | 外幣金額（最多 2 位小數） |
| `rate` | 1 單位外幣兌換的台幣（6 位有效數字） |
| `rateDate` | 匯率日期（`YYYY-MM-DD`）；手動修改時是紀錄的日期 |
| `rateManual` | 是否為手動修改的匯率 |

`amount` 仍是台幣金額（`round(origAmount × rate)`，手動修改台幣金額時就是輸入的數字），所有計算只看 `amount`（見 [calculation-rules.md](calculation-rules.md#10-外幣支出v46)）。舊版（v45 以前）的裝置編輯外幣紀錄時，會把它存成一般的台幣紀錄（台幣金額不變）。

### localStorage

| key | 內容 |
|---|---|
| `fenguan-ledger-v1` | 全域狀態 `S` |
| `fenguan-errlog` | 最近 10 筆程式錯誤 `[{m, src, t}]`（回報問題時可以附上，畫面上不顯示） |
| `fenguan-motion` | 動態效果設定：`standard`／`reduce`／`off`（沒有設定時依系統的「減少動態效果」） |
| `fenguan-notice` | 通知鈴鐺：看過哪個版本的更新內容、何時看過、是否清除（更新內容顯示 24 小時） |
| `fenguan-mignote` | 這台裝置已清除的 v36 轉換說明（記 `jarOwnerNote.at`） |
| `fenguan-rptseen` | 回報者在這台裝置已看過的回報進度 `{reportId: sig}` |
| `fenguan-dev` | 開發者模式是否開啟 |
| `fenguan-setopen` | 設定頁展開的分區 |
| `fenguan-catopen` | 支出分類展開的分組（罐子的 id 或 `sj:<jarId>`），以及展開子分類的主分類（`p:<分類 id>`，v50） |
| `fenguan-memclosed` | 帳號與共用中收合的成員區塊 |
| `fenguan-sumsort` | 月結算分類排行的排序方式 |
| `fenguan-colors` | v28 的「最近使用」顏色，只在轉入「我的顏色」時讀取 |
| `fenguan-fx` | 匯率（v46）：`{date, day, rates, hist}`。`date` 是匯率日期、`day` 是這台裝置最後一次取得成功的日期、`rates` 是 `{JPY: 1 日圓的台幣, …}`；`hist` 是查過的歷史匯率 `{日期: {date, rates}}`，最多保留 30 天份 |
| `fenguan-recseen` | 這台裝置上次打開通知面板的時間（v47）；之後才自動記入的固定收支顯示在鈴鐺 |
| `fenguan-listview` | 明細的檢視方式（v48）：`list`／`cal`。搜尋時暫時顯示列表，不改這個值 |
| `fenguan-hideinc` | 明細頁是否隱藏收入金額（v49）：`1` 隱藏／`0` 顯示，沒有設定時顯示。只影響明細頁的收入列與合計列的收入，不跟著帳本同步 |
| `fenguan-cur` | 這台裝置上次記支出使用的幣別（v46）；不在帳本的幣別清單中時改用台幣 |

### Firestore

```
ledgers/{ledgerId}                 個人帳本
ledgers/{ledgerId}/txns/{id}       個人紀錄
jars/{jarId}                       共用罐
jars/{jarId}/txns/{id}             共用罐紀錄
invites/{email}_{jarId}            共用邀請
reports/{reportId}                 App 內回報
reports/{reportId}/images/{n}      回報的圖片
```

**`ledgers/{ledgerId}`**：`name`、`owner`、`members[]`（只有本人）、`createdAt`、`updatedAt`，以及 `S` 中會同步的欄位（`buckets`、`categories`、`allocMode`、`excessTo`、`sweepTo`、`remainderId`、`jarPlan`、`shelfOrder`、`gradeRules`、`sumTheme`、`themeText`、`myColors`、`jarOwnerV36`、`jarOwnerNote`、`kindV43`、`kindNote`、`gradeComments`、`currencies`、`recurring`、`calColor`）。另有 `recurringSkips`（v47），只用 `arrayUnion`／`arrayRemove` 寫入。

**`jars/{jarId}`**：`owner`、`members[]`、`memberInfo{uid: {name, email}}`、`name`、`color`、`categories[]`（共用分類 `{id, emoji, name}`，陣列順序即顯示順序，在設定頁「支出分類」管理）、`createdAt`、`updatedAt`。v45 起所有成員都能修改 `name`、`color`、`categories`；`owner`、`members`、`memberInfo` 依原本的規則（邀請、退出、移除成員）。

**`jars/{jarId}/txns/{id}`**：共同欄位 `kind`、`amount`、`date`、`note`、`by`（記錄者 uid）、`byName`。

| `kind` | 說明 | 寫入者與文件 id |
|---|---|---|
| `expense` | 共用支出；另有 `emoji`、`catName`、`catKey`、`split`（記錄當下的成員人數）、`ts`，外幣支出另有外幣欄位（同個人紀錄，v46），被修改過時另有修改紀錄（見下方） | 記錄者新增，任意 id；v45 起任何成員都能修改、刪除 |
| `contrib` | 每月撥款；`src`、`srcId` = 所屬罐子的名稱與 id | 各成員自己的裝置，`contrib_{uid}_{月份}` |
| `cover` | 共用罐超支時自己的份額；`src`、`srcId` = 墊付的罐子 | 各成員自己的裝置，`cover_{uid}_{月份}` |
| `in` | 舊的轉入，或「全部放入一罐」放進共用罐的收入 | 由個人紀錄 mirror，`m_{個人紀錄 id}` |
| `withdraw` | 舊的轉出 | 由個人紀錄 mirror，`m_{個人紀錄 id}` |

`expense` 以外的紀錄都由成員自己的裝置自動寫入，只有本人能修改、刪除；其他成員點開時只顯示說明。

**共用支出的修改紀錄（v45，`saveDraft()`）**：只保留最後一次修改。

| 欄位 | 說明 |
|---|---|
| `editedBy`、`editedByName` | 最後修改的人 |
| `editedAt` | 最後修改的時間（ms） |
| `editedFields[]` | 這次改了哪些欄位：`amount` 金額（含幣別、外幣金額、匯率，v46）、`cat` 分類、`date` 日期、`note` 備註 |
| `prevAmount` | 這次有改金額時，修改前的金額；沒改金額就不存這個欄位 |

- 編輯時 `by`、`byName`、`ts`、`split` 維持原值；分類沒變時，保留原本存下的 `emoji`、`catName`。
- 儲存時四個欄位都沒變，不寫入，也不更新修改紀錄。
- 別人記的支出只能改成同一個共用罐的分類（`lockedJar()`）；自己的支出可以改到其他共用罐或個人罐子（刪除舊紀錄、新增一筆）。
- 顯示由 `editNote()`、`byLine()`（`shared-jars.js`）產生，例如「對方記錄・你在 11/20 修改金額（原本 $2,000）、備註」，用在紀錄列的副標題與編輯畫面。
- **刪除別人的支出**（`delShared()`，`ui.js`）：先確認「這筆是○○記錄的」，從畫面隱藏（`jarPendingDel`），5 秒後才真的刪除，期間可以復原；App 切到背景、登出時立刻送出刪除。因為安全規則不允許用別人的名義新增，所以不能像自己的紀錄一樣「刪除後重新寫回」。

**`invites/{email}_{jarId}`**：`jid`、`owner`（邀請者 uid）、`email`（受邀者，小寫）、`jarName`、`fromName`、`createdAt`。

**`reports/{reportId}`**：

| 欄位 | 說明 |
|---|---|
| `uid`、`name`、`email` | 回報者 |
| `type` | `bug`（問題）／`idea`（建議）／`other`（其他） |
| `area` | 相關功能（選填）：總覽、明細、記帳、月結算、共用罐、設定、其他 |
| `text` | 內容（最多 5000 字） |
| `imageCount` | 圖片數量（最多 3 張） |
| `appVersion` | App 版本（一定附上） |
| `device`、`diag` | 勾選「一併附上」時才有：`{ua, screen, viewport, standalone, lang}`、最近 10 筆程式錯誤 `[{m, src, t}]` |
| `status` | `new` 未讀／`read` 已讀／`doing` 處理中／`done` 已解決／`wontfix` 不處理 |
| `issue`、`fixedIn`、`reply` | GitHub issue 編號、修正的版本、開發者的回覆（選填，只有開發者能寫） |
| `createdAt`、`updatedAt`、`statusChangedAt` | 時間 |

**`reports/{reportId}/images/{0..2}`**：`data` = 壓縮後的 JPEG（base64）。長邊先縮到 1280 像素，太大時依序改為 960、720，畫質 0.7～0.4，單張不超過 700KB。和回報在同一個 batch 寫入。回報不使用 Cloud Storage。

各集合的讀寫權限見 [deployment.md](deployment.md#安全規則)。

---

## 舊資料轉換

啟動時（`init()`）、還原備份時（`replaceAll()`）與收到雲端帳本時（`subscribe()`）會執行轉換，已轉換過的資料不會再變動。

| 函式 | 檔案 | 內容 |
|---|---|---|
| `migrate()` | `setup.js` | 很舊的收入紀錄（`alloc`）轉成 `mode`（只在啟動與還原時執行） |
| `migrateAlloc()` | `setup.js` | v26：比例分配轉成每月金額，`allocMode` 改為 `'amount'` |
| `migrateCover()` | `calc.js` | v32：`remainderId` 轉成 `excessTo`、`sweepTo` 與歸零罐子的 `coverBy`；清除無效的 `coverBy`、`excessTo`、`sweepTo` |
| `migrateKind()` | `calc.js` | v43：沒有 `kind` 的罐子依 `carries()` 補上類型（會結轉 → 儲蓄型 `carry:true`；每月歸零 → 花費型 `carry:false`），所以餘額不變。每次都會補（舊版裝置新增的罐子也會補到）；儲蓄型的 `carry` 一律改回 `true`；`excessTo`、`sweepTo` 指定的罐子一律是儲蓄型。第一次轉換時設定 `kindV43` 與 `kindNote`。要在 `migrateCover()` 之後執行 |
| `migrateJarPlan()` | `calc.js` | 舊的撥款設定（`amt`）轉成 `hist[]` |
| `migrateJarOwner()` | `calc.js` | v36：從當月起 `coverBy = src`，過去月份不變；改到的設定記在 `jarOwnerNote` |
| `migrateTheme()` | `summary.js` | v22 的 `gradeComments` 轉入 `themeText.classic`（還原備份時不執行） |
| `migrateColors()` | `color.js` | v28 本機的「最近使用」顏色轉入 `myColors` |
| `migrateRecurring()` | `recurring.js` | v47：沒有 `recurring`、`recurringSkips` 時補上空陣列 |
| `migrateCurrencies()` | `currency.js` | v46：帳本沒有 `currencies` 時補上 `['JPY']`；空陣列維持不變 |
| `migrateSharedCats()` | `shared-jars.js` | v34：扣共用罐（`sj:<jarId>`）的個人分類，轉成該共用罐的共用分類；已不是成員時改扣第一個個人罐子。只在共用罐清單由伺服器確認後執行 |

---

## 雲端同步

- **登入後連線（`cloudConnect()`）**：找出自己的帳本，沒有就把這台裝置的資料上傳成新帳本。雲端已有帳本、而這台裝置也有紀錄時，會先詢問，同意後把本機資料下載成備份檔，再改用雲端帳本。
- **監聽（`subscribe()`）**：帳本文件與 `txns` 子集合各一個監聽器。收到帳本後執行舊資料轉換，有變動就寫回。`txns` 的監聽器包含 metadata 變動（v47，`includeMetadataChanges`），用 `Cloud.txnsFresh` 記錄紀錄是否來自伺服器（不是離線快取）；只有 metadata 變動時不重繪。
- **儲蓄目標的達成判斷（`checkGoals()`，v44）**：在 `render()` 最後執行，會寫入罐子的 `goalReachedAt`。已登入時，要等登入狀態確定（`Cloud.authKnown`）、帳本與紀錄都收到（`ledgerLoaded`、`txnsLoaded`）、共用罐與其紀錄都載入後才判斷，避免只收到一半的資料時誤判「掉回目標以下」而重複提示。
- **寫入**：設定類的變動用 `persist()`（延遲 600ms 合併寫入整份帳本設定）；紀錄用 `putTxn()`／`removeTxn()` 逐筆寫入。
- **共用罐（`startJars()`）**：監聽自己是成員的 `jars`，以及每個罐子的 `txns`。成員關係變動時，同步調整 `jarPlan`（新罐子建立撥款設定；不再是成員時設定 `until`）。
- **mirror（`desiredMirrors()`、`syncMirrors()`）**：每台裝置依自己的 `jarPlan` 與個人紀錄，算出應該存在於共用罐、由自己寫入的紀錄（`contrib`、`cover`、`m_` 開頭的 `in`／`withdraw`），和共用罐中實際的紀錄比對後新增、更新或刪除。資料有變動時延遲 1.2 秒執行。
  - 不同版本的裝置同時在線時，可能互相覆蓋撥款紀錄（尚未加版本保護）。

### 共用罐同步流程

以共用罐超支為例：任何成員記下共用支出後，每位成員的 App 都會收到即時快照，用 `jarOver()` 算出本月新超支，依**目前**成員人數平分，再由自己的裝置寫入自己的份額。每台裝置算出的結果必須一致，各自只寫自己的紀錄。份額的計算方式見 [calculation-rules.md](calculation-rules.md#5-共用罐超支依人數平分jarover)。

```mermaid
sequenceDiagram
  participant P as 對方的 App
  participant FS as Firestore
  participant Y as 你的 App
  Note over P,Y: 每位成員也依自己的撥款設定，寫入每月撥款 contrib_{uid}_{月份}
  P->>FS: 在共用罐記一筆支出
  FS-->>Y: 即時快照更新
  Y->>Y: jarOver() 計算本月新超支，依目前成員人數平分
  Y->>FS: 寫入自己的份額 cover_{uid}_{月份}
  FS-->>P: 即時快照更新
  FS-->>Y: 即時快照更新
  Y->>Y: 從所屬罐子扣除自己的份額，不足時由該罐子的 coverBy 墊付
  Note over P,Y: 對方的 App 也會計算並寫入對方自己的份額，沒有寫入的成員會標示「尚未墊付」
```

---

## 固定收支（v47）

沒有背景排程：App 啟動（`init()`）、帳本或紀錄的快照收到時、登出時、App 回到前景（`visibilitychange`）與恢復連線（`online`）時，執行 `recurringCheck()`。

- **產生邏輯 `recurringDue(設定, 既有紀錄 id, recurringSkips, 今天)`** 是純函式，回傳要產生的紀錄（`create`）與待確認項目（`pending`）。到期 = 月份在 `startMonth`～`endMonth` 之間、到期日 ≤ 今天、不在暫停期間、不在 `recurringSkips`、還沒有對應 id 的紀錄。好幾個月沒打開 App 時補上所有錯過的月份；不提前產生未來的紀錄。
- **本機模式（未登入）**：直接寫入。
- **登入時**：要等帳本與紀錄都收到、紀錄快照來自伺服器（`Cloud.txnsFresh`）、而且有網路才產生；離線時不產生，等連線並同步完成後再檢查。
- **防止多台裝置重複產生或覆蓋**：每一筆都用 Firestore **transaction**「不存在才建立」：
  1. 讀取 `txns/rec_…`，已存在就放棄（不覆蓋其他裝置建立或修改過金額的紀錄）。
  2. 讀取帳本的 `recurringSkips`，有這個月就放棄（其他裝置剛略過或刪除，這台還沒收到）。
  3. 都沒有才建立。兩台裝置同時建立時，Firestore 會讓後到的 transaction 重試，重試時讀到已存在就放棄。transaction 需要連到伺服器，離線時會失敗，等下一次檢查。
- **刪除**：刪除有 `recurringId` 的紀錄時（`removeTxn()`），用同一個 batch 刪除紀錄並 `arrayUnion` 加入 `recurringSkips`；「復原」寫回紀錄時（`putTxn()`）同一個 batch `arrayRemove`。
- **待確認**（`how:'confirm'`）：由 `recPending()` 從設定與既有紀錄即時算出，不儲存；已登入時資料載入完成前不顯示。總覽與明細最上方顯示「待確認的固定收支（N）」：「確認」打開記帳表單並帶入設定（日期是到期日），以固定格式的 id 用 `putTxn()` 寫入（離線也能確認，兩台裝置都確認也只會是同一筆）；「略過這個月」加入 `recurringSkips`。
- **管理**：設定頁「固定收支」分區列出所有設定；新增與修改用記帳表單的設定模式（`draft.ruleEdit`），暫停、恢復、刪除在修改畫面。修改只影響之後才產生的紀錄；刪除設定時，過去的紀錄保留。
- **記帳表單「設為固定收支」**（只在新增時）：每月幾號預設是這筆的日期，`startMonth` 是這筆的月份，這筆就是當月那一筆（固定 id）；儲存後立刻補上中間到本月已到期的月份，表單會先提示是哪些月份。外幣支出與共用罐的分類不能設為固定收支。
- **鈴鐺**：「本月已自動記入 N 筆固定收支」（`recAuto` 且 `ts` 晚於 `fenguan-recseen`，打開通知面板後清除；不全是本月的時候不加「本月」），以及「有 N 筆固定收支待確認」。
- **舊版裝置**：v46 刪除固定收支產生的紀錄時不會加入 `recurringSkips`，新版裝置下次會再產生；所有裝置都要更新到 v47。v46 編輯這類紀錄時會遺失 `recurringId`，但 id 不變，不會重複產生。

---

## 切換月份（v51）

總覽與明細使用同一個月份選擇器 `monthNav()`，共用 `listMonth`，切換分頁時維持同一個月份。箭頭、「回到本月」、原生月份選擇器與滑動都經過 `goMonth()`／`goMonthTo()`。

- **範圍**：往後最多到 `horizon()`（和共用罐撥款相同的最遠月份），往前沒有限制。原生選擇器設 `max`，選到更遠的月份時改成最遠的月份（`monthClamp()`）。
- **滑動判斷 `monthSwipeDir({x0, dx, dy, blocked})`**（純函式）：水平位移超過 60px、且至少是垂直位移的 1.5 倍才切換；起點在螢幕最左側 20px 內（iPhone 的返回手勢）不判斷。往左滑是下一個月，往右滑是上一個月。
- **排除 `swipeBlocked()`**：不在總覽或明細、有覆蓋畫面（`lockScroll()` 加上的 `html.lock`：底部表單、通知面板、月結算、開發者選項）、正在拖拉排序、明細「所有月份」搜尋中；或起點在罐子列 `.shelf`、紀錄列 `li.swipe`、圓餅圖 `#pieSvg`、輸入框上。日曆檢視不排除。
- **事件**：被動的 `touchstart`／`touchend`，放開手指時才判斷，移動中不攔截，所以上下捲動不受影響；兩指觸控不判斷。只支援觸控，電腦上用箭頭。
- **動畫**：只有隨月份變動的內容會動（總覽的 `.mbody`、明細的 `#listResults`），月份選擇器不動。標準：舊內容往滑動方向滑出、新內容從另一側滑入（各約 0.1 秒，Web Animations API）；減少：淡出淡入；關閉：直接切換。已在最遠月份時往左滑，內容回彈 16px（只有標準）。動畫中再切換時，先完成上一次的切換。`#view` 設 `overflow-x:clip`，避免滑出的內容產生左右捲動。

---

## 外幣與匯率（v46）

- **匯率來源**：[fawazahmed0/exchange-api](https://github.com/fawazahmed0/exchange-api)。免費、不需要金鑰、允許瀏覽器直接呼叫（CORS），授權為 CC0（不需要標示來源，設定頁仍註明來源）。每天更新一次，有 2024-03-02 起的歷史匯率，包含台幣。
  - 讀取 `twd.min.json`（1 台幣 = x 外幣），換算成 1 外幣 = 1/x 台幣。一次請求就有所有幣別。
  - 主要網址 `cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{latest|YYYY-MM-DD}/v1/currencies/twd.min.json`，失敗時改用 `{latest|YYYY-MM-DD}.currency-api.pages.dev/v1/currencies/twd.min.json`。
  - 以歐洲央行資料為基礎的服務（例如 Frankfurter）沒有台幣，不能使用。
  - Service Worker 不快取、不攔截這兩個網域（不在 `CACHE_HOSTS` 中）。
- **取得時機**：啟動 3 秒後（帳本有外幣時）、打開記帳表單或切換幣別時；**每天最多成功取得一次**（`fenguan-fx` 的 `day` 是今天就不再取得）。失敗或沒有網路時使用最近一次的匯率，表單標示匯率日期；從來沒取得過時，提示手動輸入匯率。
- **補記過去的支出**（日期早於最新匯率的日期）：查當天的歷史匯率並存起來；服務沒有那一天時使用最新的匯率，並提示可以手動修改。修改新紀錄的日期會重新查匯率（手動修改過的除外）；既有的紀錄修改日期時維持原本的匯率。
- **幣別清單**：帳本的 `currencies`（跟著帳本同步），在設定頁「幣別」新增或刪除。可以新增的是匯率服務有、而且是通行法定貨幣（`Intl.supportedValuesOf('currency')`）的幣別，排除加密貨幣、貴金屬與已停用的貨幣。刪除幣別不影響過去的紀錄；編輯使用已刪除幣別的紀錄時，仍可以保留原本的幣別。
- **顯示**：紀錄列顯示外幣金額（`¥1,200`），下方小字 `≈ $250`；合計、每日支出使用台幣。編輯畫面顯示外幣金額、匯率、匯率日期，手動修改過時標示「手動」。CSV 多了幣別、外幣金額、匯率三欄（`金額` 欄仍是台幣）。

---

## 回報問題（`js/report.js`）

- **監聽**：一般帳號只監聽 `where('uid','==',自己)`，開發者監聽整個 `reports`。排序在手機上做，不需要複合索引。
  - 登入時 `startReports()`、登出時 `stopReports()`。這兩個寫在 `onAuthStateChanged`，不在 `cloudStop()`，因為 `subscribe()` 會先呼叫 `cloudStop()`。
- **回報管理**只看登入帳號是否為開發者（`isDev()`：uid 等於 `DEV_UID`），**不看**開發者模式（任何人都能開啟開發者模式）。真正的權限由 `firestore.rules` 的 `isDev()` 控制，兩處的 uid 必須一致（見 [deployment.md](deployment.md#5-開發者帳號)）。
- 開發者打開未讀的回報時，自動改為已讀。
- **詳細頁面的排列**（我的回報與回報管理共用 `rptHeadHtml`、`rptBodyHtml`、`rptProgressHtml`）：標頭（類別、相關功能、狀態、送出日期）→ 內容 → 圖片 → 處理進度 → 最下方的「開發者回覆」（`rptReplyHtml`，沒有回覆時不顯示）。回報管理在圖片和處理進度之間多一個預設收合的「技術資訊」，最下方則是「處理」區塊（狀態、issue、修正版本、回覆輸入框），開發者在這裡修改已送出的回覆。
- **回報者的新進度**：狀態（未讀與已讀都視為沒有進度）＋ issue ＋ 修正版本 ＋ 回覆組成的字串，和 `fenguan-rptseen` 中記的不同，就算有新進度。這台裝置第一次載入時，現有的進度全部當作已看過。開發者本人的回報不顯示新進度。
- 回報不包含任何記帳資料或金額；一般畫面不顯示錯誤紀錄。
