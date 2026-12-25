/* เก็บเฉพาะหน้าแอปและไอคอนไว้ในเครื่อง ข้อมูลสมาชิกและยอดเงินไม่ถูกเก็บ */
var CACHE = 'sra-web-v2';
var SHELL = ['/app/', '/app/api.js', '/config.js', '/icons/v2/logo.svg', '/manifest.webmanifest', '/icons/v2/icon-192.png', '/icons/v2/icon-32.png', '/icons/v2/apple-touch-icon.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (x) { return x !== CACHE; }).map(function (x) { return caches.delete(x); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || SHELL.indexOf(u.pathname) === -1) return;
  // เอาเวอร์ชันล่าสุดจากเน็ตก่อนเสมอ ถ้าออฟไลน์จึงใช้ของในเครื่อง
  e.respondWith(fetch(e.request).then(function (r) { if (r.ok) { var c = r.clone(); caches.open(CACHE).then(function (k) { k.put(u.pathname, c); }); } return r; })
    .catch(function () { return caches.match(u.pathname); }));
});
