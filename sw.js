// 离线支持：应用文件先走网络、断网时用缓存；固定版本的 PDF 组件缓存后直接用
// Offline support: app files are network-first with a cache fallback; the pinned PDF component is cache-first
const CACHE = 'paper-writing-v9';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'demo/main.tex', 'demo/sections/method.tex', 'demo/references.bib',
  ...['main', 'core', 'db', 'store', 'latex', 'bib', 'diff', 'zip', 'ai', 'edits', 'litapi', 'pdf', 'context', 'ui', 'sheet', 'vault', 'rules', 'phrases', 'pptx', 'jobs', 'templates', 'mdtex', 'docx', 'readers', 'track', 'figx', 'math', 'backup'].map((x) => `js/${x}.js`),
  ...['home', 'revise', 'argue', 'refs', 'review', 'language', 'submit', 'chat', 'settings', 'write'].map((x) => `js/views/${x}.js`),
  ...['common', 'start', 'lib', 'take', 'use', 'check', 'assets', 'plan', 'read', 'draft', 'norms', 'progress'].map((x) => `js/views/write/${x}.js`)];
const PINNED = /\/(?:pdf\.js\/4\.10\.38|pdfjs-dist@4\.10\.38|katex@0\.16\.22)\//;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('paper-writing-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return; const u = new URL(r.url);
  if (PINNED.test(u.pathname)) { e.respondWith(caches.open(CACHE).then(async (c) => { const hit = await c.match(r.url); if (hit) return hit; const x = await fetch(r); if (x.ok && x.type === 'cors') c.put(r.url, x.clone()); return x; })); return; }
  if (u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return; // AI 和文献接口从不缓存
  e.respondWith(caches.open(CACHE).then(async (c) => { try { const x = await fetch(r); if (x.ok) c.put(r, x.clone()); return x; } catch (err) { const hit = await c.match(r, { ignoreSearch: true }) || (r.mode === 'navigate' ? await c.match('index.html') : null); if (hit) return hit; throw err; } }));
});
