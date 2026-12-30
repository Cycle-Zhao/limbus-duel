const revision='e51d33351c0fefae',assets=["index.html", "icon192.png", "icon512.png", "style.css?v=28s", "expansion.css?v=18", "favicon.png", "manifest.webmanifest", "data.js?v=33", "network.js?v=33", "unit-index.js?v=32", "fx-index.js?v=30", "units.js?v=29r1", "platform.js?v=32", "music/tracks.js?v=33", "events.js?v=29r1", "game.js?v=32", "desk.js?v=28s", "media-index.js?v=33", "expansion.js?v=30", "offline.js?v=29r1", "faces/donquixote_index.png", "faces/faust_shi.png", "faces/gregor_dawn.png", "faces/gregor_priest.png", "faces/heathcliff.png", "faces/heathcliff_rouge.png", "faces/ishmael_jeong.png", "faces/mbo_outis.png", "faces/meursault.png", "faces/outis_tcorp.png", "faces/rodion_tears.png", "faces/rodion_thumb.png", "faces/ryoshu.png", "faces/sinclair_wax.png", "faces/yisang.png", "faces/yisang_index_father.png", "faces/yisang_wcorp.png"],music=["music/reunion.mp3", "music/alaya.mp3", "music/bari.mp3", "music/gears.mp3", "music/rouge.mp3", "music/valencina.mp3", "music/history.mp3"];
// The build supplies revision, assets and music. All keys stay inside this Pages project.
const base=self.registration.scope;
const prefix='limbus-shell:'+base+':',shell=prefix+revision, audio='limbus-bgm:'+base;
const resolve=path=>new URL(path,base).href;
const known=new Map(assets.map(name=>[new URL(name,base).pathname,resolve(name)]));
const songs=new Set(music.map(resolve));
// Old cache-first shells cannot discover a new homepage until activation.
// Supply only the self-contained menu control, retaining their original assets.
async function bridgeLegacyMenu(store){
  if(!self.registration.active)return;
  const url=resolve('index.html'),page=await store.match(url);
  if(!page)return;
  const html=await page.text();
  const block=html.match(/<!-- menu-update:start -->[\s\S]*?<!-- menu-update:end -->/);
  if(!block)return;
  for(const name of await caches.keys()){
    if(!name.startsWith(prefix)||name===shell||!(/^[0-9a-f]{16}$/).test(name.slice(prefix.length)))continue;
    const legacy=await caches.open(name),response=await legacy.match(url);
    if(!response||!response.ok)continue;
    const old=await response.text(),anchor='<div id="choices">';
    if(old.includes('id="menuUpdate"')||!old.includes('<main id="modes">')||
       !old.includes('src="offline.js?v=12"')||!old.includes(anchor))continue;
    const headers=new Headers(response.headers);
    for(const h of ['content-length','content-encoding','etag','last-modified'])headers.delete(h);
    await legacy.put(url,new Response(old.replace(anchor,()=>block[0]+'\n  '+anchor),{headers}));
  }
}

self.addEventListener('install',event=>event.waitUntil((async()=>{
  const store=await caches.open(shell);
  await store.addAll(assets.map(name=>new Request(resolve(name),{cache:'reload'})));
  await bridgeLegacyMenu(store).catch(()=>{});
})()));
self.addEventListener('message',e=>{if(e.data==='activate')e.waitUntil(self.skipWaiting())});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==shell)await caches.delete(key);
  await self.clients.claim();
})()));
async function fromMusic(req){
  const hit=await caches.match(req.url,{cacheName:audio});
  if(!hit)return fetch(req);
  const range=req.headers.get('Range');
  if(!range)return hit;
  const m=/^bytes=(\d+)-(\d*)$/.exec(range);
  if(!m)return fetch(req);
  const blob=await hit.blob(),start=Number(m[1]),end=m[2]?Math.min(Number(m[2]),blob.size-1):blob.size-1;
  if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+blob.size}});
  return new Response(blob.slice(start,end+1),{status:206,headers:{
    'Content-Type':'audio/mpeg','Content-Range':'bytes '+start+'-'+end+'/'+blob.size,
    'Content-Length':String(end-start+1),'Accept-Ranges':'bytes'
  }});
}
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||!req.url.startsWith(base))return;
  if(songs.has(req.url)){event.respondWith(fromMusic(req));return}
  const path=new URL(req.url).pathname;
  const key=path===new URL(base).pathname?resolve('index.html'):known.get(path);
  if(!key)return;
  event.respondWith(caches.match(key,{cacheName:shell}).then(hit=>hit||fetch(req)));
});
