// 离线缓存：首次打开时把所有文件存下来，之后断网也能玩。
// VERSION 由 tools/stamp-sw.js 按文件内容自动生成；文件有改动时版本号会变，浏览器随之更新缓存。
const VERSION = 'b6d8c78aaa';
const CACHE = 'poker-coach-' + VERSION;
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/cards.js',
  'js/evaluator.js',
  'js/ranges.js',
  'js/equity.js',
  'js/rangeTracker.js',
  'js/engine.js',
  'js/bots.js',
  'js/coach.js',
  'js/stats.js',
  'js/session.js',
  'js/ui.js',
  'js/main.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('poker-coach-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then((c) =>
      c.match(req, { ignoreSearch: true }).then((hit) =>
        hit ||
        fetch(req)
          .then((res) => {
            if (res.ok && res.type === 'basic') c.put(req, res.clone());
            return res;
          })
          .catch(() => (req.mode === 'navigate' ? c.match('index.html') : Response.error()))
      )
    )
  );
});
