/* Sistem Perekodan Kesalahan Ringan Murid — Service Worker
 *
 * FAIL INI TIDAK PERLU DIUBAH SETIAP KALI index.html DIKEMAS KINI.
 * Selepas index.html baharu dimuat naik, pengguna hanya perlu muat semula (refresh) halaman.
 *
 * Cara kerja:
 *  - Halaman aplikasi (index.html): RANGKAIAN DAHULU. Setiap kali dibuka / dimuat semula, versi terkini
 *    diambil terus daripada pelayan (memintas cache pelayar DAN cache CDN GitHub Pages yang boleh menyimpan
 *    salinan lama sehingga 10 minit) dan salinannya disimpan untuk kegunaan luar talian.
 *    Jika tiada internet, atau pelayan tidak menjawab dalam masa yang ditetapkan, salinan tersimpan dipaparkan.
 *  - Ikon, logo dan manifest: salinan tersimpan dipaparkan serta-merta dan dikemas kini di latar belakang.
 *  - Pustaka luar yang bervesi dalam alamatnya (SheetJS, jsDelivr @versi): disimpan sekali dan digunakan semula.
 *  - Alamat luar lain (log masuk Google, Telegram) tidak disentuh: sentiasa terus ke sumbernya.
 *  - Panggilan API (POST) dan Google Apps Script tidak pernah disimpan.
 */
const CACHE = 'demerit-app';            // nama tetap: tidak perlu ditukar
const MASA_TUNGGU_MS = 6000;            // jika rangkaian terlalu perlahan, guna salinan tersimpan
const HALAMAN = './index.html';
const SHELL = [HALAMAN, './manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './logo.png'];
const LUAR = ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'];   // disimpan tanpa melambatkan pemasangan
// Hanya pustaka luar yang alamatnya mengandungi nombor versi boleh disimpan secara kekal
const BERVERSI = /^https:\/\/(cdn\.sheetjs\.com\/xlsx-\d|cdn\.jsdelivr\.net\/npm\/[^/]+@\d)/;

/** fetch dengan had masa supaya pemasangan tidak tergantung jika rangkaian perlahan. */
function ambil(u, opt, ms) {
  return Promise.race([fetch(u, opt), new Promise((_, gagal) => setTimeout(() => gagal(new Error('masa tamat')), ms))]);
}
function simpan(c, u) {
  return ambil(u, { cache: 'no-store' }, 8000).then(r => (r.ok || r.type === 'opaque') ? c.put(u, r) : null).catch(() => null);
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => {
    LUAR.forEach(u => simpan(c, u));                      // tidak ditunggu
    return Promise.all(SHELL.map(u => simpan(c, u)));
  }).then(() => self.skipWaiting()));
});

// Serasi dengan butang "Muat Semula" versi lama
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))   // buang cache versi lama (demerit-v17-…)
      .then(() => self.clients.claim())
  );
});

/** Ambil index.html terkini (memintas cache pelayar) dan simpan salinannya. */
function ambilHalaman() {
  // ?_v= memaksa CDN GitHub Pages mengambil fail terkini (tanpanya, salinan lama boleh dihantar sehingga 10 minit
  // selepas index.html dimuat naik, dan mesej "Versi baharu tersedia" akan berulang walaupun dimuat semula).
  return fetch(HALAMAN + '?_v=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' }).then(res => {
    if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(HALAMAN, cp)); }
    return res;
  });
}

/** Rangkaian dahulu; salinan tersimpan jika luar talian, ralat pelayan atau terlalu perlahan. */
function halaman() {
  const net = ambilHalaman();
  const simpanan = () => caches.match(HALAMAN);
  return new Promise(selesai => {
    let siap = false;
    const guna = r => { if (!siap && r) { siap = true; selesai(r); } };
    const pemasa = setTimeout(() => simpanan().then(guna), MASA_TUNGGU_MS);
    net.then(res => {
      clearTimeout(pemasa);
      if (res.ok) guna(res);
      else simpanan().then(c => guna(c || res));                 // ralat pelayan: guna salinan jika ada
    }).catch(() => {
      clearTimeout(pemasa);
      simpanan().then(c => guna(c || new Response(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Luar talian</title>' +
        '<p style="font-family:system-ui;padding:24px">Tiada sambungan internet. Sila sambung ke internet dan muat semula halaman.</p>',
        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    });
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                                  // API (POST) tidak disimpan
  const url = new URL(req.url);
  if (/(^|\.)script\.google(usercontent)?\.com$/.test(url.hostname)) return;

  // Semakan versi oleh aplikasi (index.html?_v=...): sentiasa terus dari rangkaian
  if (url.searchParams.has('_v')) { e.respondWith(fetch(req.url, { cache: 'no-store' })); return; }

  // Halaman aplikasi
  const diriSendiri = url.origin === self.location.origin;
  if (req.mode === 'navigate' || (diriSendiri && /\/(index\.html)?$/.test(url.pathname))) {
    e.respondWith(halaman());
    return;
  }

  // Alamat luar lain (log masuk Google, Telegram, dsb.) TIDAK dipintas: ia berubah dari semasa ke semasa
  // dan mesti sentiasa diambil terus daripada sumbernya.
  if (!diriSendiri && !BERVERSI.test(req.url)) return;

  // Pustaka luar bervesi (nombor versi dalam alamat): simpan sekali
  if (!diriSendiri) {
    e.respondWith(caches.match(req).then(c => c || fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) { const cp = res.clone(); caches.open(CACHE).then(x => x.put(req, cp)); }
      return res;
    })));
    return;
  }

  // Aset dalam laman (ikon, logo, manifest): salinan tersimpan serta-merta, kemas kini di latar belakang
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => {
      const net = fetch(req, { cache: 'no-cache' }).then(res => {
        if (res && res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
        return res;
      }).catch(() => cached || Response.error());
      if (cached) { e.waitUntil(net.catch(() => {})); return cached; }
      return net;
    })
  );
});
