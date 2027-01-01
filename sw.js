// Service worker – Misceláneos (funciona sin conexión)
const CACHE = 'misc-v62';
const BASE = new URL('./', self.location).href;
const PAGINA = BASE + 'index.html';
const ARCHIVOS = ['', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'config.js', 'modulos.js', 'version.json', 'pdf-crear.js', 'pdf-visor.js', 'pdf-visor-hilo.js'].map(f => BASE + f);

// Copia "limpia" de una respuesta (Android no acepta abrir respuestas que vinieron de una redirección)
async function limpia(r) {
  if (!r || !r.redirected) return r;
  const cuerpo = await r.blob();
  return new Response(cuerpo, { status: r.status, statusText: r.statusText, headers: r.headers });
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(ARCHIVOS.map(async url => {
      try {
        const r = await limpia(await fetch(url, { cache: 'reload' }));
        if (r && r.ok) await c.put(url, r);
      } catch (_) {}
    }));
    // La página principal se guarda también bajo "/" y "/index.html"
    const pag = (await c.match(PAGINA)) || (await c.match(BASE));
    if (pag) { await c.put(PAGINA, pag.clone()); await c.put(BASE, pag.clone()); }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  // Solo archivos de la propia app: las consultas al servidor (Supabase: usuarios y permisos) van siempre directo a la red
  if (req.method !== 'GET' || !req.url.startsWith(BASE)) return;
  // Consulta de la última versión publicada (version.json?red=...): siempre directo a GitHub, sin copia guardada
  if (new URL(req.url).searchParams.has('red')) return;

  // "Primero lo guardado" (igual que el Generador de informes): abre al instante con la copia del teléfono
  // y, si hay internet, descarga la versión nueva en segundo plano (se verá en la siguiente apertura).
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const guardada = (await c.match(PAGINA)) || (await c.match(BASE));
      const red = fetch(PAGINA, { cache: 'no-cache', credentials: 'same-origin' }).then(async r => {
        if (r && r.ok) { const copia = await limpia(r); await c.put(PAGINA, copia.clone()); await c.put(BASE, copia.clone()); return copia; }
        return null;
      }).catch(() => null);
      if (guardada) { e.waitUntil(red); return guardada; }
      return (await red) ||
             new Response('<h2 style="font-family:sans-serif">Sin conexión. Abre la app una vez con internet.</h2>',
                          { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    })());
    return;
  }

  // Resto (modulos.js, config.js, íconos, manifest): la copia guardada al instante y se actualiza por detrás
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const guardada = await c.match(req, { ignoreSearch: true });
    const red = fetch(req, { cache: 'no-cache' }).then(async r => {
      if (r && r.ok) { await c.put(req, await limpia(r.clone())); }
      return r;
    }).catch(() => null);
    if (guardada) { e.waitUntil(red); return guardada; }
    return (await red) || Response.error();
  })());
});
