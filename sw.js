const revision='73a7f8534c493c9e',assets=["index.html", "icon192.png", "icon512.png", "style.css?v=16", "expansion.css?v=15", "favicon.png", "manifest.webmanifest", "data.js?v=15", "network.js?v=16", "unit-index.js?v=7", "units.js?v=12", "platform.js?v=15", "music/tracks.js?v=9", "events.js?v=16", "game.js?v=16", "desk.js?v=15", "media-index.js?v=12", "expansion.js?v=15", "offline.js?v=12", "faces/donquixote_index.png", "faces/faust_shi.png", "faces/gregor_priest.png", "faces/heathcliff.png", "faces/heathcliff_rouge.png", "faces/ishmael_jeong.png", "faces/mbo_outis.png", "faces/meursault.png", "faces/outis_tcorp.png", "faces/rodion_tears.png", "faces/ryoshu.png", "faces/sinclair_wax.png", "faces/yisang.png", "faces/yisang_index_father.png", "faces/yisang_wcorp.png"],music=["music/reunion.mp3", "music/alaya.mp3", "music/bari.mp3", "music/gears.mp3", "music/rouge.mp3"];
// The build supplies revision, assets and music. All keys stay inside this Pages project.
const base=self.registration.scope;
const prefix='limbus-shell:'+base+':',shell=prefix+revision, audio='limbus-bgm:'+base;
const resolve=path=>new URL(path,base).href;
const known=new Map(assets.map(name=>[new URL(name,base).pathname,resolve(name)]));
const songs=new Set(music.map(resolve));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const store=await caches.open(shell);
  await store.addAll(assets.map(name=>new Request(resolve(name),{cache:'reload'})));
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
