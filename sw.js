const CACHE='aai-fashion-v5';
const SHELL=['./logo-hd.jpg','./icon-192.png','./icon-512.png','./marketplace.css','./marketplace.js','./manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(SHELL);await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('aai-fashion-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
  if(e.request.mode==='navigate') {
    e.respondWith(fetch(e.request,{cache:'no-store'}).catch(()=>new Response('Website is offline. Reconnect to access your account and orders.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})));
    return;
  }
  const urls=SHELL.map(x=>new URL(x,self.registration.scope).href);
  if(urls.includes(e.request.url))e.respondWith(fetch(e.request).then(async r=>{if(r.ok){const c=await caches.open(CACHE);await c.put(e.request,r.clone());}return r;}).catch(()=>caches.match(e.request)));
});
