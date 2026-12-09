// 尾牙抽獎機 service worker：離線支援（stale-while-revalidate）。VERSION 在 build 時替換。
const VERSION = '__VERSION__';
const CACHE = 'lucky-draw-' + VERSION;
const CORE = ['./', './app/', './terms/', './privacy/', './style.css', './core.js', './app.js', './reel.js', './landing.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('lucky-draw-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
function cacheKey(req) {
  const url = new URL(req.url);
  if (req.mode !== 'navigate') return req;
  let p = url.pathname.replace(/index\.html$/, '');
  if (!p.endsWith('/')) p += '/';
  return new Request(url.origin + p);
}
// 先試網路（3 秒逾時），失敗或逾時就用快取：新版馬上生效，會場斷網時仍可離線使用。
function fromNetwork(req, key, cache) {
  return fetch(req).then((res) => { if (res.ok) cache.put(key, res.clone()); return res; });
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // 只處理本作品路徑，不碰同網域下其他作品。
  if (!url.pathname.startsWith(new URL('./', self.location).pathname)) return;
  const key = cacheKey(req);
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const net = fromNetwork(req, key, cache);
      const fallback = async () => (await cache.match(key, { ignoreSearch: true }))
        || (req.mode === 'navigate' && (await cache.match(new URL('./app/', self.location).href)))
        || null;
      let timer;
      const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), 3000); });
      try {
        const res = await Promise.race([net, timeout]);
        clearTimeout(timer);
        if (res) return res;
        e.waitUntil(net.catch(() => {}));
        return (await fallback()) || net; // 沒有快取就繼續等網路
      } catch {
        clearTimeout(timer);
        return (await fallback()) || Response.error();
      }
    }),
  );
});
