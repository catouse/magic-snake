// The build adds the asset digests and version above. Each version is immutable.
// Keep the old worker in control while the new one installs or a lesson is open.
const scope = self.registration.scope
const prefix = 'magic-snake-36:' + scope + ':'
const current = prefix + version
// Pages redirects index.html to the directory. A redirected cache entry
// cannot serve a navigation, so fetch and cache the directory URL directly.
const index = new URL('index.html', scope).href
const urls = new Map(Object.entries(assets).map(([path, integrity]) =>
  [path === './index.html' ? scope : new URL(path, scope).href, integrity]))
const requestFor = url => new Request(url, {
  cache: 'no-store', integrity: urls.get(url), redirect: url === scope ? 'error' : 'follow'
})

self.addEventListener('install', event => {
  event.waitUntil(caches.open(current).then(cache => cache.addAll([...urls.keys()].map(requestFor))))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== current) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  url.search = ''
  const key = url.href === index ? scope : url.href
  if (!urls.has(key)) return
  event.respondWith((async () => {
    const cache = await caches.open(current)
    const stored = await cache.match(key)
    if (stored) return stored
    const response = await fetch(requestFor(key))
    if (response.ok) await cache.put(key, response.clone()).catch(()=>{})
    return response
  })())
})

self.addEventListener('message', event => {
  if (event.data !== 'verify' || !event.ports[0]) return
  event.waitUntil((async () => {
    let complete = false
    try {
      const cache = await caches.open(current)
      const saved = new Set((await cache.keys()).map(r => r.url))
      const missing = [...urls.keys()].filter(key => !saved.has(key))
      if (missing.length) await cache.addAll(missing.map(requestFor))
      complete = true
    } catch {
      // Never report a partially evicted library as available offline.
    }
    event.ports[0].postMessage({ complete })
  })())
})
