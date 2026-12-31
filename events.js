'use strict';
// A single acknowledged event drives both counts and visitor detail.
window.Signals=(()=>{
  const toggle=byId('shareStats'),pref='limbus-game-events';
  toggle.checked=false;
  const routes=['原站','Gcore','Fastly','GH-Proxy','小块','分段'];
  let counts={},timer;
  const key='limbus-visit-opt-v1',vid='limbus-visitor-v1';
  let visitor='',sid='',seq=0,departed=false;
  const online=()=>location.origin==='https://cycle-zhao.github.io'&&location.pathname.startsWith('/limbus-duel/');
  const random=()=>crypto.randomUUID().replaceAll('-','');
  // A missing preference means default-on. Do not manufacture a consent record.
  const enabled=()=>localStorage.getItem(key)!=='no'&&localStorage.getItem(pref)!=='off';
  function active(){
    try{return online()&&toggle.checked&&visitor&&sid&&enabled()&&localStorage.getItem(vid)===visitor&&!!eventHost}
    catch{return false}
  }
  const age=7*86400000,limit=500,routeKey='limbus-delivery-route',pending=new Map();
  const device=/iPad|Tablet|Android(?!.*Mobile)/i.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)?'tablet':
    /Mobile|iPhone|Android/i.test(navigator.userAgent)?'phone':'desktop';
  let db,volatile=false,alarm,busy=false,controller,epoch=0,failures=0,until=0,last='',status='等待连接',lost=0;
  const info=byId('deliveryStatus'),retry=byId('deliveryRetry');
  function show(text){
    if(text)status=text;
    if(info)info.textContent=toggle.checked?
      status+'　·　待发送 '+pending.size+' 条'+(last?'　·　上次成功 '+last:'')+
      (volatile?'　·　仅本页暂存':'')+(lost?'　·　丢弃 '+lost+' 条':''):
      toggle.disabled?'浏览器存储不可用':'游戏统计已关闭';
    if(retry)retry.disabled=!toggle.checked||busy||!pending.size;
  }
  function openQueue(){
    if(!db)db=new Promise((resolve,reject)=>{
      const r=indexedDB.open('limbus-delivery-v3',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('outbox',{keyPath:'id'});
      r.onsuccess=()=>resolve(r.result);
      r.onblocked=r.onerror=()=>reject(Error('storage'));
    });
    return db;
  }
  async function storage(fn){
    try{
      const conn=await openQueue();
      return await new Promise((resolve,reject)=>{
        const tx=conn.transaction('outbox','readwrite'),q=tx.objectStore('outbox'),r=fn(q);
        tx.oncomplete=()=>resolve(r?.result);
        tx.onabort=()=>reject(tx.error);
      });
    }catch{volatile=true;show()}
  }
  function discard(rows){
    for(const r of rows)pending.delete(r.id);
    if(rows.length)storage(q=>{for(const r of rows)q.delete(r.id)});
  }
  function prune(){
    const cutoff=Date.now()-age;
    const sorted=[...pending.values()].sort((a,b)=>a.t-b.t);
    const bad=sorted.filter((r,i)=>r.t<=cutoff||i<sorted.length-limit);
    lost+=bad.length;discard(bad);
  }
  async function restore(gen){
    const records=await storage(q=>q.getAll());
    if(gen!==epoch||!active())return;
    for(const r of records||[]){
      if(r.visitor===visitor)pending.set(r.id,r);
      else storage(q=>{q.delete(r.id)});
    }
    prune();show();schedule(250);
  }
  function schedule(delay){
    if(!active()||busy||alarm||!pending.size)return;
    alarm=setTimeout(()=>{alarm=null;pump()},delay);
  }
  function enqueue(event,data={}){
    if(!active())return;
    const {mode,q,ids,split,stage,reason,ms,duration,track,side,players,counts,seed,setup,fast_idle,parallel,fault,site,lineNo}=data;
    const row={visitor,sid,seq:seq++,event,t:Date.now(),device,version:DATA.build,mode,q,ids,split,stage,reason,ms,duration,track,side,players,counts,seed,setup,fast_idle,parallel,fault,site,lineNo};
    row.id=sid+'/'+row.seq;
    pending.set(row.id,row);
    storage(store=>{store.put(row)});
    prune();show();schedule(550);
  }
  async function pump(){
    if(busy||!active())return;
    prune();if(!pending.size){show();return}
    busy=true;clearTimeout(alarm);alarm=null;
    const gen=epoch,batch=[...pending.values()].sort((a,b)=>a.t-b.t).slice(0,16);
    // Stay below the 16 KiB request limit even for twenty custom fighters.
    while(batch.length>1&&JSON.stringify(batch).length>15000)batch.pop();
    const order=Date.now()<until?['pages','worker']:['worker','pages'];
    let done=false;
    for(const [idx,line] of order.entries()){
      if(gen!==epoch||!active())return;
      const label=line==='worker'?'Workers':'Pages';
      show((idx?'切换到 ':'发送中 · ')+label);
      const abort=controller=new AbortController(),timeout=setTimeout(()=>abort.abort(),line==='worker'?4000:8000);
      try{
        const body=JSON.stringify(batch.map(({id,...r})=>({...r,retry:!!(idx||failures||r.sid!==sid||Date.now()-r.t>10000)})));
        const host=line==='worker'?eventHost:'https://limbus-data-test.pages.dev';
        const res=await fetch(host+'/v3',{method:'POST',body,credentials:'omit',referrerPolicy:'no-referrer',
          redirect:'error',keepalive:true,signal:abort.signal});
        if(!res.ok)continue;
        const ack=await res.json();
        if(gen!==epoch||!active())return;
        if(ack.v!==3||ack.line!==line||!Array.isArray(ack.invalid))continue;
        discard(batch);lost+=ack.invalid.length;
        if(line==='worker')until=0;
        else if(idx)until=Date.now()+15*60000;
        try{localStorage.setItem(routeKey,String(until))}catch{}
        done=true;failures=0;
        if(ack.invalid.length<batch.length)last=new Date().toLocaleTimeString('zh-CN',{hour12:false});
        show(ack.invalid.length?'部分事件无效 · '+label:'连接正常 · '+label);
        break;
      }catch{}finally{clearTimeout(timeout)}
    }
    if(gen!==epoch)return;
    busy=false;controller=null;
    if(!done){failures++;show('两条线路暂不可用，稍后重试')}else show();
    schedule(done?200:Math.min(300000,5000*2**Math.min(6,failures-1)));
  }
  function trace(event,data){enqueue(event,data)}
  function send(event,data){enqueue(event,data)}
  function startVisit(reason){
    try{
      visitor=localStorage.getItem(vid)||'';
      if(!/^[a-f0-9]{32}$/.test(visitor)){visitor=random();localStorage.setItem(vid,visitor)}
      sid=random();seq=0;departed=false;
      until=Math.min(Date.now()+900000,Number(localStorage.getItem(routeKey))||0);
      restore(epoch);trace(reason);
    }catch{stop();toggle.disabled=true}
  }
  function stop(){
    epoch++;controller?.abort();controller=null;busy=false;clearTimeout(alarm);alarm=null;
    pending.clear();failures=0;last='';lost=0;status='等待连接';
    clearTimeout(timer);timer=null;counts={};visitor=sid='';toggle.checked=false;show();
  }
  function refresh(reason){
    try{
      if(!enabled()){stop();storage(q=>q.clear());return}
      if(active())return;
      stop();toggle.checked=true;startVisit(reason);
    }catch{stop();toggle.disabled=true}
  }
  function init(){
    if(!online()){toggle.disabled=true;return}
    byId('visitSettings').hidden=false;
    refresh('open');show();
    if(retry)retry.onclick=()=>pump();
    addEventListener('online',()=>pump());
    toggle.onchange=()=>{
      const yes=toggle.checked;
      stop();
      try{
        localStorage.setItem(pref,yes?'on':'off');
        localStorage.setItem(key,yes?'yes':'no');
        if(yes)refresh('allow');
        else{
          localStorage.removeItem(vid);localStorage.removeItem(routeKey);
          storage(q=>q.clear());
        }
      }catch{toggle.disabled=true}
    };
    document.addEventListener('visibilitychange',()=>{if(!departed)trace(document.hidden?'hide':'show')});
    addEventListener('pagehide',()=>{departed=true;trace('leave');pump()});
    addEventListener('pageshow',e=>{if(e.persisted){stop();refresh('return')}});
    addEventListener('storage',e=>{
      if(e.key===null){stop();storage(q=>q.clear());return}
      if(e.key===key||e.key===vid||e.key===pref)refresh('return');
    });
  }
  function flush(){
    clearTimeout(timer);timer=null;
    if(Object.keys(counts).length)send('routes',{counts});
    counts={};
  }
  addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){flush();pump()}});
  return {init,trace,send,route(name,ok){
    const i=routes.indexOf(name);
    if(!active()||i<0)return;
    const key=i+(ok?'y':'n');
    counts[key]=(counts[key]||0)+1;
    if(!timer)timer=setTimeout(flush,4500);
  }};
})();
