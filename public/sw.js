// Cache only the verified game shell and its static assets, never any API or
// authentication response. Keep caches belonging to other apps untouched.
const PREFIX = "echo-arena-" + encodeURIComponent(new URL(self.registration.scope).pathname) + "-";
const CACHE = PREFIX + "paradox-v3-1";
const STATIC = ["/manifest.webmanifest","/icon-192.png","/icon-512.png"];
const isStatic = path => STATIC.includes(path) || /^\/assets\/[A-Za-z0-9._/-]+\.(?:js|mjs|css|woff2?|png|webp|svg)$/.test(path) && !path.includes("..");
const good = response => response.ok && !response.redirected && response.type !== "opaque";
async function storeStatic(cache,path) {
  if(await cache.match(path))return;
  const response = await fetch(path,{credentials:"same-origin",cache:"reload"});
  if (good(response) && !response.headers.get("content-type")?.includes("text/html")) await cache.put(path,response);
}
async function storeShell(cache,response) {
  if(!good(response)||!response.headers.get("content-type")?.includes("text/html"))return;
  const html=await response.clone().text();
  // This route is static game UI only. Never preserve a login screen or error.
  if(!html.includes("command-menu")||!html.includes("Echo Arena")||!html.includes("Выбери режим"))return;
  await cache.put("/",response);
  const links=[...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map(m=>m[1]).filter(isStatic);
  await Promise.allSettled([...new Set(links)].map(path=>storeStatic(cache,path)));
}
self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await Promise.allSettled(STATIC.map(path=>storeStatic(cache,path)));
    try{const response=await fetch("/",{credentials:"same-origin",cache:"reload"});await storeShell(cache,response);}catch{}
    await self.skipWaiting();
  })());
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    await Promise.all((await caches.keys()).filter(key=>key.startsWith(PREFIX)&&key!==CACHE).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=="GET"||url.origin!==self.location.origin||request.headers.has("authorization"))return;
  if(request.mode==="navigate"&&url.pathname==="/"){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      try{const response=await fetch(request);if(!url.search)await storeShell(cache,response.clone());return response;}
      catch{return await cache.match("/")||new Response("Эхо-Арена: откройте игру один раз с сетью.",{status:503});}
    })());return;
  }
  if(!isStatic(url.pathname))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(request);if(cached)return cached;
    const response=await fetch(request);
    if(good(response)&&!response.headers.get("content-type")?.includes("text/html"))await cache.put(request,response.clone());
    return response;
  })());
});
