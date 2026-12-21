// Service worker – Misceláneos (funciona sin conexión)
const CACHE = 'misc-v29';
const BASE = new URL('./', self.location).href;
const PAGINA = BASE + 'index.html';
const ARCHIVOS = ['', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'config.js', 'modulos.js'].map(f => BASE + f);
const ESPERA_RED = 3500; // ms: si la red no responde, se usa la copia guardada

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

function conTiempo(promesa, ms) {
  return new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error('timeout')), ms);
    promesa.then(r => { clearTimeout(t); ok(r); }, err => { clearTimeout(t); mal(err); });
  });
}

async function guardar(req, r) {
  try {
    if (r && (r.ok || r.type === 'opaque')) {
      const c = await caches.open(CACHE);
      await c.put(req, await limpia(r.clone()));
    }
  } catch (_) {}
}

self.addEventListener('fetch', e => {
  const req = e.request;
  // Solo archivos de la propia app: las consultas al servidor (Supabase: usuarios y permisos) van siempre directo a la red
  if (req.method !== 'GET' || !req.url.startsWith(BASE)) return;

  // Herramientas (modulos.js) y configuración: primero la red (versión nueva); sin internet, la copia guardada
  if (/\/(modulos|config)\.js$/.test(new URL(req.url).pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const r = await conTiempo(fetch(req, { cache: 'no-cache' }), 8000);
        if (r && r.ok) { await c.put(req, await limpia(r.clone())); return r; }
        throw new Error('respuesta no válida');
      } catch (_) {
        return (await c.match(req, { ignoreSearch: true })) || new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Abrir la app (navegación): red con límite de tiempo; si no hay, la copia guardada
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await conTiempo(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }), ESPERA_RED);   // siempre pregunta al servidor si hay versión nueva
        if (r && r.ok) {
          const c = await caches.open(CACHE);
          const copia = await limpia(r.clone());
          await c.put(PAGINA, copia.clone()); await c.put(BASE, copia);
          return await limpia(r);
        }
        throw new Error('respuesta no válida');
      } catch (_) {
        const c = await caches.open(CACHE);
        return (await c.match(PAGINA)) || (await c.match(BASE)) ||
               (await c.match(req, { ignoreSearch: true })) ||
               new Response('<h2 style="font-family:sans-serif">Sin conexión. Abre la app una vez con internet.</h2>',
                            { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // Resto (íconos, manifest, fuentes): la copia guardada al instante y se actualiza por detrás
  e.respondWith((async () => {
    const conVersion = new URL(req.url).searchParams.has('v');   // herramientas.js?v=N: cada versión es un archivo distinto
    const guardada = await caches.match(req, { ignoreSearch: !conVersion });
    const red = fetch(req).then(r => { guardar(req, r); return r; });
    if (guardada) { e.waitUntil(red.catch(() => {})); return guardada; }
    try { return await red; } catch (_) { return Response.error(); }
  })());
});
