'use strict';
// Aggregates and opt-in visitor events use separate endpoints.
window.Signals=(()=>{
  const toggle=byId('shareStats'),pref='limbus-game-events';
  toggle.checked=true;
  try{toggle.checked=localStorage.getItem(pref)!=='off'}catch{}
  const routes=['原站','Gcore','Fastly','GH-Proxy','小块','分段'];
  let counts={},timer;
  const opt=byId('visitOpt'),ask=byId('visitAsk'),key='limbus-visit-opt-v1',vid='limbus-visitor-v1';
  let visitor='',sid='',seq=0,departed=false;
  const online=()=>location.origin==='https://cycle-zhao.github.io'&&location.pathname.startsWith('/limbus-duel/');
  const random=()=>crypto.randomUUID().replaceAll('-','');
  function trace(event,data={}){
    try{
      if(!online()||!toggle.checked||!opt.checked||!visitor||!sid||!eventHost||event==='routes')return;
      if(localStorage.getItem(key)!=='yes'||localStorage.getItem(vid)!==visitor||localStorage.getItem(pref)==='off')return;
      const {mode,q,ids,stage,ms,duration,track,side}=data;
      const body=JSON.stringify({visitor,sid,seq:seq++,event,t:event==='open'?Math.round(performance.timeOrigin):Date.now(),mode,q,ids,stage,ms,duration,track,side});
      fetch(eventHost+'/trace',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',keepalive:true,body}).catch(()=>{});
    }catch{}
  }
  function startVisit(reason){
    try{
      visitor=localStorage.getItem(vid)||'';
      if(!/^[a-f0-9]{32}$/.test(visitor)){visitor=random();localStorage.setItem(vid,visitor)}
      sid=random();seq=0;departed=false;trace(reason);
    }catch{visitor=sid='';opt.checked=false}
  }
  function chooseVisit(yes){
    ask.hidden=true;opt.checked=yes&&toggle.checked;
    try{
      localStorage.setItem(key,opt.checked?'yes':'no');
      if(opt.checked)startVisit('allow');
      else{visitor=sid='';localStorage.removeItem(vid)}
    }catch{opt.checked=false}
  }
  function init(){
    try{
      if(!online())return;
      byId('visitSettings').hidden=false;
      opt.disabled=!toggle.checked;
      opt.onchange=()=>chooseVisit(opt.checked);
      byId('visitYes').onclick=()=>chooseVisit(true);
      byId('visitNo').onclick=()=>chooseVisit(false);
      opt.checked=toggle.checked&&localStorage.getItem(key)==='yes';
      ask.hidden=!toggle.checked||localStorage.getItem(key)!==null;
      if(opt.checked)startVisit('open');
      document.addEventListener('visibilitychange',()=>{if(!departed)trace(document.hidden?'hide':'show')});
      addEventListener('pagehide',()=>{departed=true;trace('leave')});
      addEventListener('pageshow',e=>{if(e.persisted&&opt.checked&&localStorage.getItem(key)==='yes')startVisit('return')});
      addEventListener('storage',e=>{
        if(e.key===key||e.key===vid||e.key===pref||e.key===null){
          if(localStorage.getItem(key)!=='yes'||localStorage.getItem(vid)!==visitor||localStorage.getItem(pref)==='off'){
            visitor=sid='';opt.checked=false;
          }
          ask.hidden=true;
        }
      });
    }catch{}
  }
  toggle.onchange=()=>{
    counts={};
    opt.disabled=!toggle.checked;
    if(!toggle.checked)chooseVisit(false);
    try{localStorage.setItem(pref,toggle.checked?'on':'off')}catch{}
  };
  function send(event,data={}){
    try{
      if(!toggle.checked||!eventHost||location.origin!=='https://cycle-zhao.github.io'||!location.pathname.startsWith('/limbus-duel/'))return;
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
    if(!toggle.checked||i<0)return;
    const key=i+(ok?'y':'n');
    counts[key]=(counts[key]||0)+1;
    if(!timer)timer=setTimeout(flush,4500);
  }};
})();
