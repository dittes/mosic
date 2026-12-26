/* Mosic offline shell. FILES and VERSION are written by tools/manifest.mjs. */
const VERSION = 'ed4e35a985';
const FILES = ["./","CNAME","css/app.css","css/page.css","fonts/LICENSE-fraunces.txt","fonts/LICENSE-hanken-grotesk.txt","fonts/fraunces-italic.woff2","fonts/hanken-grotesk.woff2","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon.svg","imprint.html","index.html","js/audio/engine.js","js/audio/graph.js","js/audio/limiter.worklet.js","js/audio/patches.js","js/audio/render.js","js/core/schema.js","js/core/store.js","js/core/util.js","js/io/analyze.worker.js","js/io/clip.js","js/io/library.js","js/io/link.js","js/io/midi.js","js/io/recording.js","js/main.js","js/music/composer.js","js/music/composer.worker.js","js/music/palettes.js","js/music/theory.js","js/music/tools.js","js/ui/dialogs.js","js/ui/dom.js","js/ui/garden.js","js/ui/ink.js","js/ui/orbit.js","js/ui/parts.js","js/ui/perform.js","js/visual/gl.js","js/visual/halo.js","js/visual/ink.js","js/visual/orrery.js","js/visual/resonance.js","js/visual/silk.js","js/visual/stage.js","js/visual/tide.js","licenses.json","manifest.webmanifest"];
const CACHE = `mosic-${VERSION}`;
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
// A new version waits until every Mosic tab is closed, so a session never changes under the player.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('mosic-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => { const c = await caches.open(CACHE), hit = await c.match(e.request, { ignoreSearch: true }) ?? (e.request.mode === 'navigate' && u.pathname === new URL('./', location).pathname ? await c.match('index.html') : null); return hit ?? fetch(e.request); })());
});
