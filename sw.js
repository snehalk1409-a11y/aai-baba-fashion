const CACHE='aai-fashion-v7';
const SHELL=['./logo-hd.jpg','./icon-192.png','./icon-512.png','./marketplace.js','./manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil((async()=>{const cache=await caches.open(CACHE);await Promise.allSettled(SHELL.map(path=>cache.add(path)));await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('aai-fashion-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
  if(e.request.mode==='navigate') {
    e.respondWith(fetch(e.request,{cache:'no-store'}).catch(()=>new Response('Website is offline. Reconnect to access your account and orders.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})));
    return;
  }
  const urls=SHELL.map(x=>new URL(x,self.registration.scope).href);
  if(urls.includes(e.request.url))e.respondWith((async()=>{
    try { const r=await fetch(e.request);if(r.ok){try{const cache=await caches.open(CACHE);await cache.put(e.request,r.clone())}catch{}}return r; }
    catch(err){const cached=await caches.match(e.request);if(cached)return cached;return new Response('Asset unavailable',{status:503})}
  })());
});
