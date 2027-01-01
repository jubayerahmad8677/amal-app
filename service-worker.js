// আপডেট দিলে VERSION বদলান, তাহলে ব্যবহারকারীর ফোনে নতুন সংস্করণ আসবে।
const VERSION = 'v7';
const CORE = `core-${VERSION}`;
const FONTS = 'fonts-v1';
const FILES = [
  './', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
  './mushaf/', './mushaf/app.js', './mushaf/style.css',
  './mushaf/data/surahs-meta.json', './mushaf/seed-user-data.json',
];

// রিডাইরেক্ট হয়ে আসা উত্তর সরাসরি ব্রাউজারকে দিলে Chrome ERR_FAILED দেয়।
// তাই এমন উত্তরের একটা পরিষ্কার কপি বানিয়ে নিই।
function clean(res) {
  if (!res || !res.redirected) return Promise.resolve(res);
  return res.clone().blob().then(body =>
    new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
  );
}

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CORE)
      .then(cache => Promise.all(FILES.map(f =>
        fetch(f, { cache: 'reload' }).then(clean).then(res => { if (res && res.ok) return cache.put(f, res); })
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CORE && k !== FONTS).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: একবার অনলাইনে লোড হলে পরে অফলাইনেও চলবে
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.open(FONTS).then(async cache => {
        const hit = await cache.match(req);
        const net = fetch(req).then(res => {
          if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
          return res;
        }).catch(() => hit);
        return hit || net;
      })
    );
    return;
  }

  if (url.origin !== location.origin) return;

  // পেজ খোলা: সবসময় সংরক্ষিত মূল পাতা দেখাই, পেছনে নতুন কপি এনে রাখি
  if (req.mode === 'navigate') {
    // আমলের পাতা আর মুসহাফের পাতা আলাদা — যেটা খুলছেন সেটাই দেখাই
    const page = url.pathname.includes('/mushaf') ? './mushaf/' : './';
    e.respondWith(
      caches.match(page).then(hit => {
        const net = fetch(page, { cache: 'reload' }).then(clean).then(res => {
          if (res && res.ok) { const copy = res.clone(); caches.open(CORE).then(c => c.put(page, copy)); }
          return res;
        }).catch(() => null);
        if (hit) { e.waitUntil(net); return hit; }
        return net.then(res => res || new Response('অফলাইন: প্রথমবার ইন্টারনেট দিয়ে খুলুন।', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
      })
    );
    return;
  }

  // বাকি নিজের ফাইল: ক্যাশ আগে, না পেলে নেটওয়ার্ক
  e.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(clean).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CORE).then(c => c.put(req, copy)); }
        return res;
      });
    })
  );
});
