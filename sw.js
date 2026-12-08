// 洋流航圖 · Service Worker
// 策略：同網域的檔案「網路優先、失敗才用快取」，所以更新網站後使用者會立刻拿到新版，
// 離線時仍能打開已看過的頁面與店家資料。Supabase、字型等外部請求一律不經過快取。

const CACHE = 'yangliu-v17';
const SHELL = [
  './', 'index.html', 'manifest.json', 'data/shops.json',
  'assets/style.css', 'assets/config.js', 'assets/util.js', 'assets/marquee.js', 'assets/store.js', 'assets/sb.js',
  'assets/taiwan-districts.js', 'assets/district-layouts.js', 'assets/feedback.js', 'assets/tags.js', 'assets/badges.js', 'assets/pocket.js', 'assets/sync.js', 'assets/account.js', 'assets/shopinfo.js', 'assets/map.js', 'assets/ribbons.js', 'assets/fontscale.js', 'assets/multiselect.js', 'assets/canvas.js', 'assets/random.js', 'assets/submit.js', 'assets/app.js',
  'assets/icons/icon-192.png', 'assets/icons/favicon.svg', 'favicon.ico',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/admin.html') || url.pathname.endsWith('/admin.js')) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req, { ignoreSearch: req.mode === 'navigate' }))
        || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())),
  );
});
