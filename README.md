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

## v9.6.4（快取 v19）：新增類型「刺青」

**資料表結構不用改。** 依需要做這幾件事：

1. **前端**：用升級包覆蓋（不含 `config.js`），`sw.js` 已升到 `yangliu-v19`。
2. **Edge Function**：重新部署 `submit`，讓投稿可以選「刺青」。沒部署的話，選刺青的投稿會被擋下。
3. **（選用，建議）資料庫**：SQL Editor 執行 `supabase/migrations/009_upgrade.sql`（可重複執行）。
   - 只更新 `preset_category_ids()` 與 `category_id()` 兩個函式，讓 `tattoo` 成為正式預設類型。
   - 已經用中文「刺青／刺青店／紋身」當自訂類型的店家，也會一併改成 `tattoo`。
   - 沒執行也能存、能篩選，只是只有刺青類型的店家，主要類型欄位會記成 `other`。

功能說明：

- **新類型**：刺青（🖋️ `tattoo`）。前台篩選、投稿表單（實體店與線上店家都能選）、後台店家管理與回報修正的類型下拉都會出現。

## v9.6.3（快取 v18）：修正投稿頁切換鈕

- 修正投稿頁點「🌐 線上店家」後，按鈕選中樣式一閃就消失的問題：原因是探索頁的切換程式也抓到了投稿頁的按鈕，現在只會處理自己頁面上的按鈕。
- 投稿說明中的連結提示會跟著切換：選線上店家時顯示「🔗 請附上官網／IG／賣場連結…」。

## v9.6.2（快取 v17）：重整一律回到「全部」

- 登陸進度條維持 v9.6 的樣式與間距。
- 「全部｜實體店｜線上店家」不再記住上次的選擇：每次重新整理頁面都回到「全部」。舊連結裡的 `?m=online` 也會被略過。

## v9.6（快取 v15）：🌐 線上店家

- **不需要跑任何 SQL**：資料表結構不變。線上店家以 `city = '線上店家'`、`district = '線上'`、`lat／lng = null` 存放，`map_url` 放官網／IG／Threads／賣貨便／電商網址；新店家 ID 會自動是 `tw-xxxx`。
- **探索頁**：最上方新增「全部｜📍 實體店｜🌐 線上店家」切換（網址參數 `m=online`／`m=physical`）。
  - 線上模式會隱藏縣市、行政區與捷運篩選，保留類型、標籤與關鍵字。
  - 「全部」模式下，線上店家排在實體店之後，卡片上有「🌐 線上」標示。
  - 附近模式只依距離排實體店，線上店家接在最後、不顯示距離。
- **店家卡片與詳情**：按鈕改為「🌐 前往官網／賣場」，在新分頁開啟。
- **已登陸、心得、回報與飄帶**：照常可用，飄帶名牌顯示「線上」。縣市圖鑑與縣市進度不計入線上店家。
- **投稿表單**：最上方可切換「📍 實體店／🌐 線上店家」。選線上時會隱藏縣市、行政區與座標，網址欄改為必填的「官網／IG／賣場網址」（https://）。
- **後台**：
  - 店家管理與回報修正的縣市下拉多了「🌐 線上店家」，選它時行政區自動固定為「線上」。
  - 審核線上投稿時不顯示座標欄，也不會出現「不是 Google Maps」的確認視窗。
- **需重新部署 Edge Function：`submit`**（放行線上店家免座標與一般 https 網址，並以網址比對重複）。

## v9.5（快取 v14）：快餐店／手搖、多選回報、後台下拉與回報原地修改

**資料表結構不用改。** 依需要做這幾件事：

1. **前端**：用升級包覆蓋（不含 `config.js`），`sw.js` 已升到 `yangliu-v14`。
2. **Edge Function**：重新部署 `report`（驗證多選問題）與 `submit`（認得新類型）。
   - `report` 沒重新部署也能收回報：新版前台會自己把勾選的問題寫進說明文字。
   - `submit` 沒重新部署時，投稿選「快餐店／手搖」會被擋下，建議一起部署。
3. **（選用，建議）資料庫**：SQL Editor 執行 `supabase/migrations/008_upgrade.sql`（可重複執行）。只更新兩個函式，讓 `fastfood`／`drink` 成為正式預設類型；沒執行也能存、能篩選，只是只有這兩種類型的店家，主要類型欄位會記成 `other`。

功能說明：

- **新類型**：快餐店（🍱 `fastfood`）、手搖（🧋 `drink`）。
- **前台回報改為多選**：已歇業／找不到、類型不對、標籤不對、店名有誤、縣市／行政區有誤、地圖連結／座標有誤、備註或其他資訊有誤，外加選填補充說明。存在既有的 `reports.detail` 欄位，最前面是「［問題：類型不對、標籤不對］」，後面接補充說明；有勾「已歇業」時 `kind` 為 `closed`，否則為 `wrong`。
- **後台店家管理**：縣市、行政區改為連動下拉；類型（最多 3 個）、標籤改為下拉多選。原資料不在標準清單內的值（自訂類型、「臺東市」這類舊寫法）會標示「原資料」並保留，不會被改壞。
- **後台回報原地修改**：依使用者勾選的問題，只展開對應欄位（類型、標籤、縣市＋行政區、店名、地圖＋座標、備註），按「💾 儲存修改並標記已處理」一次更新店家並結案。舊格式回報（例如「✏️ 資訊有誤」）有「快速修改欄位」按鈕可展開需要的欄位。

## v9.4（快取 v13）：夜間模式重製「深夜黑潮 × 燈塔暖橘」

只需要覆蓋前端檔案，`sw.js` 已升到 `yangliu-v13`。

- 夜間色盤：背景 `#0D131A`、卡片／彈窗／輸入框 `#151E28`、次層區塊 `#1C2735`、分隔線 `#263445`、主文字 `#E8E6E1`、次要文字 `#93A3B5`、主色燈塔暖橘 `#D96B43`（hover `#E57C56`）、點綴海流藍 `#5E9BB8`；移除所有黃／金點綴。
- 暖橘底上的文字一律用深色（對比 5.5:1；淺色字只有 2.7:1 不及格）。
- 按鈕、標籤、輸入框等可互動元件的框線用 `#5D7490`（對比 3.5:1，符合 WCAG 對元件邊界的要求），卡片與面板的分隔線維持低調的 `#263445`。
- 中間洋流三色帶在夜間降亮為 `#C44822`／`#E6E2DA`，粗黑字維持 `#111111`。
- 前後台實測所有可見文字皆達 WCAG AA（夜間最低 5.45:1）。

## v9.3（快取 v12）：介面字體大小切換

只需要覆蓋前端檔案，`sw.js` 已升到 `yangliu-v12`。

- 頁首（深淺色按鈕旁）與後台右上角新增「Aa」按鈕，可選 精簡（約 88%）／標準／放大（約 115%）／特大（約 130%）。
- 設定存在 `localStorage`（`yangliu_font_scale`），`<head>` 最前面的小段程式會在載入 CSS 前先套用，重新整理不閃爍。
- 以根元素字級縮放，按鈕、標籤、卡片、面板、對話框、底部導覽的字級與間距一起縮放；跑馬燈、地圖方塊、飄帶與下載圖卡維持固定像素，不受影響。

## v9.2（快取 v11）：飄帶口號更新

只需要覆蓋前端檔案，`sw.js` 已升到 `yangliu-v11`。

- 10 款飄帶換上洋流／台派經典口號：大洋流、台北順起來、洋流、怎麼會怕黑水（副標：勇氣的讚歌）、民主的航線（還在航行中）、TAIPEI SOOOON!!、民主的星光（匯聚而不息）、戒慎恐懼、洋流・慧聚、我就是民主廣場（報頭：順報、印章：加倍努力）、最短的捷徑／就是繞遠路（夜刊特仕）。
- 新增原創小水獺、小水滴圖示；夜刊特仕款加入低調的「ゴゴゴ」擬聲字、銳利星芒與速度線。
- 產圖與後台背景會先載入飄帶上所有文字的網路字型，避免畫成系統字。

## v9 微調（快取 v10）：飄帶行政區名牌

只需要覆蓋前端檔案，`sw.js` 已升到 `yangliu-v10`。

- 三色帶兩款的名牌改為滿版橫帶，兩側邊條在名牌上下乾淨中斷，不再被切一半。
- 深海航海圖：明體＋細雙線框與四角點；航海日報：粗明體＋報紙上下雙線（號外）、印章框（夜刊）；流光海浪：膠囊框改細；貼紙市集維持原樣。名牌明體使用 Google Fonts 的 Noto Serif TC，已加入 `index.html` 與 `admin.html` 的字型連結。
- 行政區名逐字排版：2 字加寬字距，3 字以上依框寬自動縮小，左右一定留白；網頁與產圖一致。

## 第八批（v9）：洋流條置中、新圖示、原創飄帶系列、後台飄帶背景

只需要覆蓋前端檔案（不含 `config.js`，資料庫與 Edge Function 都不用動），`sw.js` 已升到 `yangliu-v9`。

- **洋流條置中**：每台裝置實際使用的字型不同（Noto Sans TC、PingFang TC…），字在行內的高低也不同。`marquee.js` 會量出目前字型的筆畫上下緣，分別替中文、英數、分隔符號計算位移，讓筆畫上下留白對稱地壓在白帶上。
- **新圖示**：橘紅／白／黑三色「洋」字徽章。
  - `favicon.ico`（放在網站根目錄）、`assets/icons/favicon.svg`、`icon-192.png`、`icon-512.png`：透明背景圓形徽章。
  - `apple-touch-icon.png`、`maskable-512.png`：滿版三色帶，iOS 不會補黑邊。
- **飄帶 10 款原創設計**（5 個系列各兩款）：街頭三色帶、深海古航海圖、流光海浪、貼紙市集、航海日報。網頁上的 SVG 與下載的圖卡是同一份圖形規格，兩邊一致。飄帶牆新增「飄帶圖鑑」可以看全部款式。已解鎖的飄帶會依新款式重新呈現。
- **後台飄帶背景牆**：全系列飄帶在背景多排交錯慢慢流動，不影響操作。右上角「🎀 飄帶」可開關（會記住設定），「👀 純欣賞」會暫時收起前景面板，按「返回後台」或 Esc 回來。系統開啟「減少動態效果」時不會捲動。

## 第七批（v8）：跑馬燈修正與洋流條改版

只需要覆蓋前端檔案（不含 `config.js`，資料庫與 Edge Function 都不用動），`sw.js` 已升到 `yangliu-v8`。

- 修正 iOS 上跑馬燈捲幾秒後卡住、文字消失的問題：改由 `assets/marquee.js` 依螢幕寬度計算重複次數，每組文字各自循環，單一合成層寬度控制在 iOS 上限以內；從背景切回、旋轉螢幕、字型載入後都會自動重新計算。
- 中間洋流條改為橘紅／白／橘紅三色帶，粗黑大字壓在白帶上（深色模式也維持同樣配色）。

## 升級到第六批（007）：標籤大掃除、新增「有狗」、後台與效能修正

照這個順序升級：

1. **資料庫**：SQL Editor 貼上 `supabase/migrations/007_upgrade.sql` 全文執行（可以重複執行）。
   - 預設標籤新增「🐶 有狗」（「寵物友善」改用 🐾）。
   - **一次性清除既有店家的標籤**：只保留訪客用「＋補充標籤」加上、且沒被撤銷的標籤，以及管理員核准的訪客自訂標籤；其餘全部清空，之後交由群眾協作重新累積。這個步驟只會在第一次執行時進行，之後重跑會顯示「已清除過，這次略過」，不會清掉後來新加的標籤。
   - 新增 `shops (city, status)` 索引，加速投稿時的重複比對。
2. **Edge Function**：重新部署 `submit` 與 `shop-tags` 兩支函式。
3. **前端**：用升級包覆蓋（不含 `config.js`），`sw.js` 已升到 `yangliu-v7`。
4. **重新產生快照**：到 GitHub → Actions →「每日喚醒資料庫並更新店家快照」→ Run workflow 手動跑一次，`data/shops.json` 會改成清空標籤後的內容，並改為單行壓縮格式。也可以在後台「批次匯入／快照」下載後自行上傳。

這一批的其他修正：

- 後台「店家管理」搜尋框在注音、倉頡等輸入法組字時不會再被打斷；搜尋與切換篩選只更新下方清單。前台搜尋框也加上同樣的組字保護。
- 沒有待確認店家時，「店家管理」預設顯示「上架中」。
- 儲存單一店家後只更新那一筆，不再重新讀取全部店家。
- 非管理員帳號登入後台時，只顯示提示與登出按鈕。
- 投稿函式：先檢查每日上限再做重複比對；Google Maps 重複比對只查同縣市；店名與推薦原因命中嚴重違禁詞會直接擋下。

## 升級到第五批功能（006）：店家座標與附近店家

已經在跑第四批的網站，照這個順序升級：

1. **資料庫**：SQL Editor 貼上 `supabase/migrations/006_upgrade.sql` 全文執行（可以重複執行）。會在 `shops`、`submissions` 新增選填的 `lat`、`lng`（兩個都空白，或兩個都在合法範圍內），並更新 `shops_public` 與 `import_shops`。跑完之後重跑 004、005 也不會出錯；**請不要再重跑 002、003**（舊版的公開 view 欄位較少，會和新版衝突）。
2. **Edge Function**：重新部署 `submit`（加入選填座標的檢查）。其他函式不用動。
3. **前端**：用升級包裡的檔案覆蓋（不含 `config.js`，你原本的設定會保留），`sw.js` 已升到 `yangliu-v6`，使用者重新整理後就會拿到新版。
4. **每日快照**：`keepalive.yml` 不用改。它抓的是 `shops_public?select=*`，`lat`、`lng` 會自動寫進 `data/shops.json`，座標有變動也會觸發提交。

使用說明：

- **附近店家**：探索頁的「📍 附近店家」只有在使用者按下去時才會詢問定位權限；網頁開啟時不會主動詢問。距離完全在瀏覽器裡計算，位置不會上傳、不會寫進網址、也不會存檔。沒有座標的店家不會出現在附近模式裡，清單底部會提示還有幾間沒有座標。
- **補座標**：後台「店家管理」按「📍 缺少座標」可以列出還沒有座標的上架店家。貼上含座標的 Google Maps 長網址會自動帶入；也可以在緯度欄直接貼上「25.0339, 121.5644」，會自動拆成兩欄。
- **短網址沒有座標**：`maps.app.goo.gl` 這類短網址本身不含座標，需要在 Google Maps 開啟後複製網址列的長網址，或在地點上按右鍵／長按複製座標。
- **JSON 匯入**：每筆資料可以多加 `"lat"`、`"lng"`（選填），不完整或超出範圍時會存成空值。
- 目前預設的 128 間店家都還沒有座標，要先在後台補上，附近模式才會有結果。

## 升級到第四批功能（005）：頁首登入與雲端同步、店家相關貼文與新聞

已經部署過 004 的專案，照下面 3 步升級：

1. **資料庫**：SQL Editor 貼上 `supabase/migrations/005_upgrade.sql` 全文執行（可以重複執行）。會新增 `user_data`（個人雲端紀錄）與 `shop_links`（相關貼文與新聞）兩張表；跑完之後重跑 004 也不會出錯。
2. **新增 shop-links 函式**：Edge Functions → Deploy a new function → 名稱填 **`shop-links`**，貼上 `supabase/functions/shop-links/index.ts`，Deploy 後把 **Verify JWT 關閉**。會沿用現有的 `TURNSTILE_SECRET`、`ALLOWED_ORIGINS`、`FEEDBACK_SALT`。其他函式不需要更新。
3. **前端**：上傳升級包裡的檔案覆蓋舊檔（升級包不含 `assets/config.js`）。快取版本已升到 `yangliu-v5`。

升級後的變化：
- **頁首常駐「登入」**：在任何頁面都能登入，登入後會回到原本的頁面。本機已有收藏或登陸紀錄時，按鈕旁會出現小提示點。
- **登入後的帳號選單**：顯示頭像與同步狀態，可以立即同步、查看「我的投稿紀錄」、登出，或「登出並清除這台裝置的紀錄」（適合共用電腦）。
- **本機與雲端的聯集合併**：某個帳號第一次在這台裝置登入時，雲端與本機的收藏、登陸紀錄會取聯集，不會互相覆蓋；兩邊都有的登陸紀錄保留較早的時間，備忘錄以有內容的為準。如果本機紀錄屬於另一個帳號，會先詢問是否要合併。
- **登入後即時同步**：收藏、登陸、取消都會立刻反映在畫面上，背景再寫回雲端。取消的項目會如實同步，不會被合併回來。兩台裝置同時修改時，雲端用版本號判斷，會自動合併兩邊的變更。
- **店家詳情**：點卡片上的店名，可以開啟詳情，最下方是「相關貼文與報導」（平台小標籤＋標題，另開新分頁，不嵌入任何外掛框；超過 5 則會先收合）。
- **補充相關貼文／新聞**：只接受白名單網站，需通過 Turnstile 與不雅字詞過濾，同一間店不能重複送同一則連結（會先去除追蹤參數），同一來源每天最多 5 筆，送出後一律待審。
- **審核投稿時一併公開佐證連結**：佐證連結在白名單內時，可以勾選「核准時一併公開」並填寫標題。
- **後台「📰 貼文與新聞」分頁**：審核群眾送來的連結（可修改標題、附 VirusTotal 檢查），並管理已上架的連結。

---

## 升級到第三批功能（004）：投稿防重、合併審核、圖卡主題、勳章、盲盒、口袋名單分享

已經部署過 003 的專案，照下面 3 步升級：

1. **資料庫**：SQL Editor 貼上 `supabase/migrations/004_upgrade.sql` 全文執行（可以重複執行）。這次只新增兩個欄位和兩個函式，不會改動既有資料。
2. **更新 submit 函式**：用新版 `supabase/functions/submit/index.ts` 整份取代後 Deploy（Verify JWT 維持關閉）。其他 Edge Functions 不需要更新。
3. **前端**：上傳升級包裡的檔案覆蓋舊檔（升級包不含 `assets/config.js`）。快取版本已升到 `yangliu-v4`。

升級後的變化：
- **投稿前即時判重**：輸入店名或貼上 Google Maps 連結時，會比對網站上已有的店家。地圖連結會先去掉 `?g_st=ic` 這類追蹤參數再比對。命中時顯示提示卡，可以「前往查看店家」或「直接去幫這間店補充標籤」。如果是不同分店，勾選「這不是同一間店」就能繼續送出；後端也會再檢查一次。
- **同一間店的多筆投稿不再被擋**：後台會自動歸成一組（顯示「🔥 N 人同時投稿」）。類型與標籤會取聯集讓你勾選，推薦原因並列顯示，按一次「合併核准上架」只會新增 1 間店家，每位投稿人的紀錄都會顯示通過。誤併時可以按「拆開個別審核」。
- **圖卡工作室**：打卡貼紙和洋流飄帶證新增 4 種主題（復古車票、日系印章、霓虹夜市、手繪航海圖），可以從 16 句分類口號挑一句，或自訂 15 字內的短句，也能選擇印上最多 3 枚成就勳章，全部即時預覽。飄帶牆也新增 4 款對應的飄帶。
- **全台制霸**：在某縣市登陸過至少 1 間店，全台地圖上的縣市方塊就會插上 🚩，並顯示「全台探索進度 X / 22 縣市」。
- **探索成就勳章**：23 枚，依本機的登陸與收藏紀錄自動解鎖，在「飄帶牆」查看進度。
- **條件式盲盒抽店**：「隨機」頁可以自己設定縣市、行政區、類型、特色標籤再抽。沒有符合的店家時，可以一鍵放寬條件再抽一次。
- **分享我的口袋名單**：在「飄帶牆」或探索頁開啟「只看我的航圖」時，可以產生 `?list=…&title=…` 連結。朋友打開會看到專屬的清單頁，還能一鍵全部加入自己的收藏。

---

## 升級到第二批功能（003）：多類型店家、擴充標籤、群眾協作補標籤

已經部署過 002 的專案，照下面 5 步升級：

1. **資料庫**：SQL Editor 貼上 `supabase/migrations/003_upgrade.sql` 全文執行（可以重複執行）。舊的單一類型會自動轉成多類型；舊標籤會自動更名（素食→素食友善、深夜→深夜營業），「獨立書店」從標籤改成類型。
   - ⚠️ 跑過 003 之後**不要再執行 002**（002 裡的舊版函式授權會找不到）。全新安裝只要跑 `schema.sql`。
2. **更新 submit 函式**：用新版 `supabase/functions/submit/index.ts` 整份取代後 Deploy。
3. **新增 shop-tags 函式**：Deploy a new function → 名稱填 **`shop-tags`**，貼上 `supabase/functions/shop-tags/index.ts`，Deploy 後把 **Verify JWT 關閉**。會沿用現有的 `TURNSTILE_SECRET`、`ALLOWED_ORIGINS`、`FEEDBACK_SALT`。
4. **（選擇性）更新 feedback 函式**：這次只改了註解用語，不更新也可以正常運作。
5. **前端**：上傳升級包裡的檔案覆蓋舊檔（升級包不含 `assets/config.js`）。快取版本已升到 `yangliu-v3`。

升級後的變化：
- **類型改成可複選（最多 3 個）**，預設類型擴充為 13 種：正餐、小吃、咖啡廳、甜點飲品、烘焙麵包、餐酒館、深夜食堂、獨立書店、文創小店、選物店、老屋空間、藝文展演、美髮養生。投稿時也可以自訂類型（2～10 字）。原本的「書店文創」改稱「文創小店」、「生活選物」改稱「選物店」，類型代碼不變，舊連結照常可用。
- **預設標籤擴充為 13 個**：有貓、寵物友善、不限時、有插座、一人友善、深夜營業、素食友善、早餐、復古裝潢、銅板價、氣氛安靜、老闆親切、親子友善。投稿可自訂標籤（2～12 字），類型與標籤合計最多 8 個標籤。
- **店家卡片新增「＋補充標籤」**：從預設標籤補充免審核、立即生效（同一網路或裝置每天最多 5 個）；建議新的特色標籤要經過管理員審核。
- **22 縣市的行政區方塊都依實際地理方位排位**；行政區多的縣市在手機上可以左右滑動。
- 意見箱用語改為「意見回饋／聯絡我們」。

---

## 已經部署過舊版？請看這裡：第一批功能升級

這一版新增了全台 22 縣市 × 368 區、連結防毒防釣魚、意見箱和隱藏管理入口。已經部署過的專案，照下面 4 步升級即可：

1. **資料庫**：Supabase → SQL Editor，貼上 `supabase/migrations/002_upgrade.sql` 全文並執行（可以重複執行，不會影響既有資料）。
2. **更新 submit 函式**：Edge Functions → `submit` → 用新版 `supabase/functions/submit/index.ts` 的內容整份取代，然後 Deploy。
3. **新增 feedback 函式**：Deploy a new function → Via Editor，名稱填 **`feedback`**，貼上 `supabase/functions/feedback/index.ts`，Deploy 後一樣把 **Verify JWT 關閉**。
   - 選填：在 Secrets 加一個 `FEEDBACK_SALT`（隨便打一長串英數字），用來把訪客 IP 加鹽雜湊。沒設定時會改用 `TURNSTILE_SECRET` 當鹽。
4. **前端**：把新版檔案上傳到 GitHub，覆蓋舊檔案（**注意不要覆蓋你已經填好的 `assets/config.js`**）。Cloudflare 會自動重新部署；`sw.js` 的快取版本已經升到 `yangliu-v2`，使用者重新整理一次就會拿到新版。

升級後：
- 頁尾的「管理」連結已經移除。管理頁一樣可以直接輸入 `/admin.html` 進入，或在頁尾的經緯度座標上 **2 秒內連點 5 下**。
- Google Maps 連結改成嚴格白名單，只接受 `maps.app.goo.gl`、`goo.gl/maps`、`www.google.com/maps`、`maps.google.com`。`google.com.tw` 等其他網址會被擋下（手機 App 按「分享」得到的都是 `maps.app.goo.gl`，不受影響）。已上架但不在白名單的舊連結，前台的導航按鈕會自動改用店名搜尋。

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
│  ├─ util.js          共用常數（類型、標籤）、連結白名單與小工具
│  ├─ taiwan-districts.js  全台 22 縣市 × 368 鄉鎮市區（北中南東離島分組）
│  ├─ district-layouts.js  22 縣市行政區方塊的地理排位
│  ├─ feedback.js      意見回饋表單、隱藏管理入口彩蛋
│  ├─ tags.js          「＋補充標籤」面板
│  ├─ badges.js        探索成就勳章
│  ├─ pocket.js        口袋名單分享連結與好友清單檢視
│  ├─ store.js         個人紀錄（localStorage）
│  ├─ sync.js          本機與雲端同步（聯集合併、即時同步、版本衝突處理）
│  ├─ account.js       頁首登入與帳號選單
│  ├─ shopinfo.js      店家詳情、相關貼文與報導
│  ├─ sb.js            Supabase 連線、Turnstile、匿名身分
│  ├─ map.js           雙層方塊地圖（全台縣市 → 行政區）
│  ├─ random.js        隨機靠岸、半日散步、相鄰區補位
│  ├─ ribbons.js       5 款洋流飄帶、飄帶牆
│  ├─ canvas.js        圖卡工作室：洋流飄帶證、打卡貼紙（5 種主題、口號、勳章）
│  ├─ submit.js        投稿與回報
│  ├─ admin.js         管理員後台
│  └─ icons/           App 圖示
├─ data/shops.json     店家靜態快照（首屏載入＋資料庫備援）
├─ supabase/
│  ├─ schema.sql       全新安裝用：資料表、RLS、GRANT、觸發器、函式（已含 002）
│  ├─ seed.sql         初始 128 間店家
│  ├─ migrations/
│  │  ├─ 002_upgrade.sql   第一批升級
│  │  ├─ 003_upgrade.sql   第二批升級
│  │  ├─ 004_upgrade.sql   第三批升級
│  │  ├─ 005_upgrade.sql   第四批升級
│  │  ├─ 006_upgrade.sql   第五批升級（座標與附近店家）
│  │  └─ 007_upgrade.sql   第六批升級（標籤大掃除、有狗）
│  └─ functions/
│     ├─ submit/index.ts     投稿驗證（含 368 區與連結白名單）
│     ├─ report/index.ts     回報驗證
│     ├─ feedback/index.ts   意見箱驗證
│     ├─ shop-tags/index.ts  群眾補標籤、建議標籤
│     └─ shop-links/index.ts 群眾補充相關貼文與新聞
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
3. 用同樣方式建立 **`report`**、**`feedback`**、**`shop-tags`**、**`shop-links`**，分別貼上對應資料夾裡的 `index.ts`。
4. 五支函式都要進入 **Details／Settings**，把 **Enforce JWT Verification（Verify JWT）關閉**並儲存。
   - 這不會降低安全性：函式內部會自己驗證登入身分。關閉它，是為了避免新版金鑰格式被閘道擋下。
5. 到 **Edge Functions → Secrets**（或 **Project Settings → Edge Functions**），新增：
   - `TURNSTILE_SECRET` ＝ 第 5 步的 Secret Key（**必填**）
   - `ALLOWED_ORIGINS` ＝ `https://你的專案.pages.dev`（選填，多個網址用逗號分隔；設定後，從其他網站送來的投稿與意見會直接被拒絕）
   - `FEEDBACK_SALT` ＝ 任意一長串英數字（選填，意見箱把 IP 加鹽雜湊用）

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

1. 打開 `https://專案名.pages.dev/admin.html`，用你的 Google 帳號登入。（前台頁尾沒有管理連結；也可以在頁尾經緯度座標上 2 秒內連點 5 下進入。）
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
| 釣魚／惡意地圖連結 | 只接受 4 種 Google Maps 官方網址，擋下帳密、連接埠、相似網域等偽裝手法 | 前端提示＋Edge Function 強制攔截 |
| 惡意佐證連結 | 常見社群、論壇、新聞網域為綠燈；其他網域為黃燈，後台只顯示純文字，附 VirusTotal 查毒按鈕 | Edge Function 標記＋後台安全顯示 |
| 意見箱洗版 | Turnstile＋同一 IP（雜湊）或同一裝置 10 分鐘 1 則 | Edge Function＋資料庫觸發器 |
| 意見箱辱罵 | 嚴重辱罵直接攔截；輕度不雅字詞照收但自動歸到「垃圾」 | Edge Function |
| 亂補標籤 | 只能補預設標籤；同店不可重複；Turnstile＋同一 IP（雜湊）或裝置每天 5 個；後台可一鍵撤銷 | Edge Function＋資料庫函式 |
| 自訂標籤／類型惡搞 | 2～12 字、不能放網址、不雅字詞過濾，且一律先審後上 | Edge Function＋人工審核 |
| 管理頁被找到 | 前台不放連結；就算被找到，沒有管理員身分也讀不到任何資料 | 資料庫 RLS |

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

**審核連結**：投稿裡的連結，只有通過白名單的才會變成可點擊的連結。未知網域會顯示成純文字，並標示 ⚠️，請先按「用 VirusTotal 檢查」確認安全，再決定要不要開啟。

**標籤協作**：「標籤協作」分頁上方是訪客建議的自訂標籤，可以先改字再核准（會自動寫入該店家）或退回。下方是最近的群眾免審補標籤紀錄，發現亂標，按「一鍵撤銷」就會從店家移除。來源只顯示雜湊值的前幾碼，不會顯示 IP。

**貼文與新聞**：「📰 貼文與新聞」分頁上方是待審連結，網域都已通過白名單，仍建議先按「用 VirusTotal 檢查」再核准。下方是已上架的連結，失效時可以直接刪除。

**合併審核**：「待審投稿」會自動把同一間店的投稿歸成一組。判斷依據是「同縣市＋同行政區＋店名相同」或「Google Maps 連結相同」。如果投稿人勾選了「這不是同一間店」，卡片上會顯示 🏪 提示，請特別留意是不是分店。分組結果只存在這次瀏覽，按「重設分組」可以還原。

**多類型**：審核投稿與店家管理的「類型」欄位用逗號分隔，例如 `咖啡廳, 獨立書店, 黑膠唱片行`。預設類型寫中文名稱就好，其他文字會成為自訂類型，最多 3 個。

**意見箱**：「意見箱」分頁預設只顯示未讀。可以標記已讀、標為垃圾或刪除。被自動判定用語不當的意見會直接歸到「垃圾」，需要時可以切換篩選查看。訪客 IP 只會以雜湊值保存。

**解除封鎖**：在 SQL Editor 執行
`delete from public.banned_users where user_id = '使用者的 id';`

---

## 擴充指南

- **行政區方塊版面**：22 縣市的排位都在 `assets/district-layouts.js`，格式是「行政區:欄,列」，想微調位置直接改數字即可（同一縣市內不可重複）。想讓半日散步優先從「隔壁區」補位，可以在 `assets/random.js` 的 `ADJ` 加入相鄰表；沒有相鄰表的縣市，會依清單順序補位。
- **預設類型／標籤**：要同時修改 4 個地方，前端 `assets/util.js`（`CATEGORIES`、`TAGS`）、`submit` 函式、`shop-tags` 函式（只有標籤），以及資料庫函式 `preset_category_ids()`／`preset_tags()`（在 SQL Editor 用 `create or replace function` 更新）。類型 id 一經使用就不要再改。
- **行政區資料**：如果日後行政區有調整，要同時修改 `assets/taiwan-districts.js` 和 `supabase/functions/submit/index.ts` 裡的 `TW_RAW`，並重新部署 submit 函式。
- **佐證連結綠燈網域**：要同時修改 `assets/util.js` 和 `supabase/functions/submit/index.ts` 裡的 `TRUSTED_SOURCE_DOMAINS`。
- **圖卡口號**：口號庫在 `assets/canvas.js` 的 `SLOGANS`，每句請維持 15 字內。
- **成就勳章**：在 `assets/badges.js` 的 `BADGES`，每枚指定一個指標和門檻即可。
- **不雅字詞清單**：`BLOCK_WORDS`（直接攔截）與 `FLAG_WORDS`（歸為垃圾），在 feedback、submit、shop-tags、shop-links 四支函式裡各有一份相同的清單，修改時都要改。
- **佐證／相關連結白名單**：`TRUSTED_SOURCE_DOMAINS` 在 `assets/util.js`、`submit` 與 `shop-links` 函式各有一份，要一起修改。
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
- **附近店家一直沒有結果**：先確認店家有座標（後台「📍 缺少座標」），再確認瀏覽器允許這個網站使用位置；定位只能在 https 網址下使用。
- **登入後收藏沒有同步**：確認已執行 `005_upgrade.sql`，並在帳號選單按「立即同步」。同步狀態顯示「同步暫時失敗」時，通常是網路不穩，稍後會自動重試。
- **意見箱顯示「剛剛已經收到你的意見」**：同一個網路或裝置 10 分鐘內只能寄 1 則，這是正常的防洗版機制。
- **改了程式但手機上看起來沒變**：Service Worker 採「網路優先」，重新整理一次就會更新。若還是沒變，清除網站資料後再試。
