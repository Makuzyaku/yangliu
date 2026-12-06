# 洋流航圖｜台派友善店家

台派友善店家的查詢與推薦網站，採手機優先設計。功能包括：依縣市、行政區、類型與特色標籤篩選，關鍵字搜尋，「戒慎恐懼・隨機靠岸！」單抽，半日洋流散步，收入航圖／已登陸紀錄，洋流飄帶牆，Canvas 分享圖卡，以及「先審後上」的網友投稿。

整套服務都用免費方案：

| 角色 | 服務 | 費用 |
|---|---|---|
| 網站主機 | Cloudflare Pages（由 GitHub 自動部署） | 免費 |
| 資料庫、登入、審核 | Supabase Free | 免費 |
| 防機器人 | Cloudflare Turnstile | 免費 |
| 每日喚醒＋備援快照 | GitHub Actions | 免費 |

---

## 檔案結構

```
/
├─ index.html          前台（探索／隨機／飄帶牆／投稿）
├─ admin.html          管理員後台
├─ manifest.json       PWA 設定（可加入主畫面）
├─ sw.js               離線快取（網路優先）
├─ assets/
│  ├─ config.js        ★ 唯一需要你填的設定檔
│  ├─ style.css        雙主題（順報街頭飄帶風／黑潮星空航海風）
│  ├─ app.js           前台主程式：資料、篩選、網址同步、卡片
│  ├─ util.js          共用常數（類型、標籤、縣市）與小工具
│  ├─ store.js         個人紀錄（localStorage）
│  ├─ sb.js            Supabase 連線、Turnstile、匿名身分
│  ├─ map.js           台北 12 區方塊地圖
│  ├─ random.js        隨機靠岸、半日散步、相鄰區補位
│  ├─ ribbons.js       5 款洋流飄帶、飄帶牆
│  ├─ canvas.js        洋流飄帶證、打卡貼紙
│  ├─ submit.js        投稿與回報
│  ├─ admin.js         管理員後台
│  └─ icons/           App 圖示
├─ data/shops.json     店家靜態快照（首屏載入＋資料庫備援）
├─ supabase/
│  ├─ schema.sql       資料表、權限規則、觸發器、函式
│  ├─ seed.sql         初始 128 間店家
│  └─ functions/
│     ├─ submit/index.ts   投稿驗證
│     └─ report/index.ts   回報驗證
└─ .github/workflows/keepalive.yml   每日喚醒＋更新快照
```

---

## 部署教學

整個流程都在網頁上操作，不需要安裝任何命令列工具。大約需要 40 分鐘。

> 小提醒：還沒完成第 2～6 步之前，網站就已經可以部署和瀏覽了（唯讀模式）。你可以先做第 1、7 步看看成果，再慢慢補上後端。

### 步驟 1：把檔案放上 GitHub

1. 到 [github.com](https://github.com) 登入，按右上角 **＋ → New repository**。
2. Repository name 填 `yangliu`（可自訂），選 **Public**，按 **Create repository**。
3. 在新的 repo 頁面按 **uploading an existing file**，把整個資料夾的**內容**（不是資料夾本身）拖進去。
   - ⚠️ `.github` 是隱藏資料夾，用拖曳的方式有時會漏掉。如果上傳後沒看到它，請按 **Add file → Create new file**，檔名輸入 `.github/workflows/keepalive.yml`，再把檔案內容貼上。
4. 按 **Commit changes**。

### 步驟 2：建立 Supabase 資料庫

1. 到 [supabase.com](https://supabase.com) 用 GitHub 登入，按 **New project**。
2. Region 選 **Northeast Asia (Tokyo)** 或 **Southeast Asia (Singapore)**，設一組資料庫密碼（自己保管好），建立專案。
3. 左側選 **SQL Editor → New query**，貼上 `supabase/schema.sql` 的全部內容，按 **Run**。
4. 再開一個新查詢，貼上 `supabase/seed.sql`，按 **Run**，就會匯入 128 間店。
5. 到 **Project Settings → API Keys**（舊版介面是 **API**），記下：
   - **Project URL**（例如 `https://abcd1234.supabase.co`）
   - **Publishable key**（舊版叫 `anon` `public`）
   - ⚠️ 不要拿 `service_role` 或 `secret` 金鑰，那兩把絕對不能放在前端。

### 步驟 3：設定 Google 登入

1. 到 [Google Cloud Console](https://console.cloud.google.com/)，建立一個新專案。
2. 先到 **APIs & Services → OAuth consent screen**，User type 選 **External**，填 App 名稱「洋流航圖」與你的 Email，完成後按 **Publish app**。
3. 到 **APIs & Services → Credentials → Create Credentials → OAuth client ID**：
   - Application type：**Web application**
   - Authorized redirect URIs：填 `https://你的專案代碼.supabase.co/auth/v1/callback`（Supabase 的 Google 設定頁上會直接顯示這個網址，複製過來即可）
4. 記下 **Client ID** 與 **Client secret**。
5. 回到 Supabase：**Authentication → Sign In / Providers → Google**，打開開關，貼上 Client ID 與 Client secret，儲存。

### 步驟 4：開啟匿名身分（給「推一把」和「回報」使用）

**Authentication → Sign In / Providers**，在使用者註冊設定中打開 **Allow anonymous sign-ins**，儲存。

使用者完全不會察覺這個匿名身分。它的用途是讓資料庫可以限制「同一裝置、同一店家、同一天只能推一次」。

### 步驟 5：設定 Cloudflare Turnstile（防機器人）

1. 到 [Cloudflare Dashboard](https://dash.cloudflare.com) 註冊或登入，左側選 **Turnstile → Add widget**。
2. Widget name 填「洋流航圖」，Hostnames 加入：
   - `你的專案.pages.dev`（第 7 步會拿到；可以先填預計的名稱，之後再回來補）
   - `localhost`（本機測試用）
   - 你的自訂網域（如果有的話）
3. Widget Mode 選 **Managed**，建立後記下 **Site Key** 和 **Secret Key**。
4. 回到 Supabase：**Authentication → Attack Protection**，打開 **Enable Captcha protection**，Provider 選 **Turnstile**，貼上 **Secret Key**，儲存。

### 步驟 6：部署兩支 Edge Function

1. Supabase 左側選 **Edge Functions → Deploy a new function → Via Editor**。
2. 函式名稱填 **`submit`**（名稱必須完全一樣），把編輯器內容全部刪掉，貼上 `supabase/functions/submit/index.ts`，按 **Deploy**。
3. 用同樣方式建立 **`report`**，貼上 `supabase/functions/report/index.ts`。
4. 兩支函式都要進入 **Details／Settings**，把 **Enforce JWT Verification（Verify JWT）關閉**並儲存。
   - 這不會降低安全性：函式內部會自己驗證登入身分。關閉它，是為了避免新版金鑰格式被閘道擋下。
5. 到 **Edge Functions → Secrets**（或 **Project Settings → Edge Functions**），新增：
   - `TURNSTILE_SECRET` ＝ 第 5 步的 Secret Key（**必填**）
   - `ALLOWED_ORIGINS` ＝ `https://你的專案.pages.dev`（選填，多個網址用逗號分隔，只允許這些網站呼叫）

`SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY` 由 Supabase 自動提供，不用另外設定。

### 步驟 7：填寫 config.js 並部署網站

1. 在 GitHub repo 打開 `assets/config.js`，按鉛筆圖示編輯，填入三個值：

   ```js
   supabaseUrl: 'https://abcd1234.supabase.co',
   supabaseKey: 'sb_publishable_xxx 或 eyJhbGciOi...（anon key）',
   turnstileSiteKey: '0x4AAAAAAA...',
   ```

   這三個都是公開金鑰，放在前端是安全的。
2. 按 **Commit changes**。
3. 到 Cloudflare Dashboard：**Workers & Pages → Create → Pages → Connect to Git**，選剛剛的 repo。
   - Framework preset：**None**
   - Build command：**留空**
   - Build output directory：**`/`**
4. 按 **Save and Deploy**，約一分鐘後就會拿到 `https://專案名.pages.dev`。
5. 回到 Supabase：**Authentication → URL Configuration**：
   - Site URL：`https://專案名.pages.dev`
   - Redirect URLs：加入 `https://專案名.pages.dev/**` 與 `http://localhost:8000/**`
6. 回到 Turnstile，確認 Hostnames 已經包含這個網址。

之後只要在 GitHub 改檔案，Cloudflare 就會自動重新部署。

### 步驟 8：設定自己為管理員

1. 打開 `https://專案名.pages.dev/admin.html`，用你的 Google 帳號登入。
2. 頁面會顯示「這個帳號不是管理員」，並附上一段 SQL，把它複製下來。
3. 到 Supabase **SQL Editor** 貼上執行，再重新整理管理頁即可。

### 步驟 9：開啟每日喚醒與快照

1. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**，新增兩個：
   - `SUPABASE_URL`：Project URL
   - `SUPABASE_KEY`：Publishable／anon key
2. **Settings → Actions → General → Workflow permissions**，選 **Read and write permissions**，儲存。
3. 到 **Actions** 分頁，點「每日喚醒資料庫並更新店家快照」→ **Run workflow**，手動跑一次，確認是綠勾。

> Supabase 免費專案連續一週沒有任何請求就會被暫停。只要網站有人瀏覽，或這個排程每天執行，就不會被暫停。
> 另外，GitHub 可能會停用長期沒有新提交的 repo 的排程，若收到通知信，到 Actions 頁面重新啟用即可。

---

## 防惡搞機制總覽

| 威脅 | 對策 | 在哪裡把關 |
|---|---|---|
| 投稿直接上架 | 投稿只會寫進 `submissions`（審核中），前台完全讀不到 | 資料庫 RLS |
| 繞過前端直接打 API 投稿 | 前端沒有任何寫入權限，只能經過 Edge Function | 資料庫 RLS |
| 機器人灌水 | 蜜罐欄位＋Turnstile（每次投稿與回報都要驗證） | Edge Function |
| 匿名洗版 | 投稿必須 Google 登入，每人每天 3 筆 | Edge Function＋資料庫觸發器 |
| 推一把灌票 | 匿名身分建立時需過 Turnstile；同身分同店同日只算一次；每身分每天最多 30 次 | 資料庫函式 |
| 惡意回報下架 | 回報只進後台，不會自動隱藏店家；每人每天 10 筆 | Edge Function＋資料庫 |
| 竄改人氣數字 | `boost_count` 只能由資料庫函式累加 | 資料庫 RLS |
| 重複投稿 | 前端即時提醒＋伺服器比對＋資料庫唯一索引 | 三層 |
| 慣犯 | 管理頁「退回並封鎖」 | `banned_users` |

---

## 日常管理

**審核投稿**：打開 `admin.html` →「待審投稿」。可以先修改店名、類型、標籤、備註，再按「核准上架」。如果名單裡已有同名店家，頁面會顯示提醒。

**處理回報**：在「回報」分頁可以選「確認歇業」（店家會從前台隱藏，資料保留，使用者的登陸紀錄也不受影響）、「已處理」或「忽略」。

**待確認標籤**：「店家管理」分頁預設只顯示待確認的店（笑貓咖哩、雙貓戲絲堂、書與咖啡 & 喵甜圈）。確認後在標籤欄補上「有貓」，勾選「已確認」並儲存。

**批次匯入其他縣市**：「批次匯入」分頁貼上 JSON 即可：

```json
[
  { "city": "新北市", "district": "板橋區", "name": "範例咖啡", "category": "咖啡廳", "tags": ["有貓"] }
]
```

**解除封鎖**：在 SQL Editor 執行
`delete from public.banned_users where user_id = '使用者的 id';`

---

## 擴充指南

- **新增縣市的方塊地圖**：在 `assets/map.js` 的 `TILE_LAYOUTS` 加一組 `{ d: 行政區, c: 欄, r: 列 }`。沒有設定地圖的縣市，會自動改用行政區按鈕篩選。如果要讓半日散步也能跨區補位，可以在 `assets/random.js` 的 `ADJ` 加入相鄰表。
- **新增特色標籤**：在 `assets/util.js` 的 `TAGS` 與 `supabase/functions/submit/index.ts` 的 `TAGS` 都加上，並重新部署 submit 函式。
- **捷運線篩選**：在管理頁「店家管理」的捷運線欄位填入（例如「淡水信義線」）。只要有任何一間店填了資料，前台就會自動出現捷運篩選。
- **網址參數**：`?city=台北市&d=大安區&cat=cafe&tag=有貓&q=咖啡&fav=1&sort=boost&view=random`，可以直接分享。

---

## 本機測試

ES 模組需要透過網頁伺服器開啟，不能直接雙擊 HTML 檔：

```bash
cd 這個資料夾
python3 -m http.server 8000
# 打開 http://localhost:8000
```

---

## 常見問題

- **按「推一把」顯示「網站還沒連上資料庫」**：`config.js` 還沒填，或填錯了。
- **真人驗證一直失敗**：檢查 Turnstile 的 Hostnames 有沒有包含目前的網址。
- **Google 登入後回到首頁、沒有登入成功**：檢查 Supabase 的 Redirect URLs 有沒有 `https://你的網域/**`。
- **投稿顯示「伺服器設定未完成」**：Edge Function 的 Secret 少了 `TURNSTILE_SECRET`。
- **改了程式但手機上看起來沒變**：Service Worker 採「網路優先」，重新整理一次就會更新。若還是沒變，清除網站資料後再試。
