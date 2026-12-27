'use strict';
// Aggregates and visitor events use separate endpoints.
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
  function trace(event,data={}){
    try{
      if(!active()||event==='routes')return;
      const {mode,q,ids,split,stage,ms,duration,track,side}=data;
      const body=JSON.stringify({visitor,sid,seq:seq++,event,t:event==='open'?Math.round(performance.timeOrigin):Date.now(),mode,q,ids,split,stage,ms,duration,track,side});
      fetch(eventHost+'/trace',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',keepalive:true,body}).catch(()=>{});
    }catch{}
  }
  function startVisit(reason){
    try{
      visitor=localStorage.getItem(vid)||'';
      if(!/^[a-f0-9]{32}$/.test(visitor)){visitor=random();localStorage.setItem(vid,visitor)}
      sid=random();seq=0;departed=false;trace(reason);
    }catch{stop();toggle.disabled=true}
  }
  function stop(){
    clearTimeout(timer);timer=null;counts={};visitor=sid='';toggle.checked=false;
  }
  function refresh(reason){
    try{
      if(!enabled()){stop();return}
      if(active())return;
      stop();toggle.checked=true;startVisit(reason);
    }catch{stop();toggle.disabled=true}
  }
  function init(){
    if(!online()){toggle.disabled=true;return}
    byId('visitSettings').hidden=false;
    refresh('open');
    toggle.onchange=()=>{
      const yes=toggle.checked;
      stop();
      try{
        localStorage.setItem(pref,yes?'on':'off');
        localStorage.setItem(key,yes?'yes':'no');
        if(yes)refresh('allow');
        else localStorage.removeItem(vid);
      }catch{toggle.disabled=true}
    };
    document.addEventListener('visibilitychange',()=>{if(!departed)trace(document.hidden?'hide':'show')});
    addEventListener('pagehide',()=>{departed=true;trace('leave')});
    addEventListener('pageshow',e=>{if(e.persisted){stop();refresh('return')}});
    addEventListener('storage',e=>{
      if(e.key===null){stop();return}
      if(e.key===key||e.key===vid||e.key===pref)refresh('return');
    });
  }
  function send(event,data={}){
    try{
      if(!active())return;
      trace(event,data);
      const body=JSON.stringify({event,...data});
      fetch(eventHost+'/v2',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
        redirect:'error',keepalive:true,body}).catch(()=>{});
    }catch{}
  }
  function flush(){
    clearTimeout(timer);timer=null;
    if(Object.keys(counts).length)send('routes',{counts});
    counts={};
  }
  addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
  return {init,trace,send,route(name,ok){
    const i=routes.indexOf(name);
    if(!active()||i<0)return;
    const key=i+(ok?'y':'n');
    counts[key]=(counts[key]||0)+1;
    if(!timer)timer=setTimeout(flush,4500);
  }};
})();
