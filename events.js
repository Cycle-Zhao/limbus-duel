'use strict';
// Only coarse counters leave the browser. Never include URLs, profile data or a session key.
window.Signals=(()=>{
  const toggle=byId('shareStats'),pref='limbus-game-events';
  toggle.checked=true;
  try{toggle.checked=localStorage.getItem(pref)!=='off'}catch{}
  const routes=['原站','Gcore','Fastly','GH-Proxy','小块','分段'];
  let counts={},timer;
  toggle.onchange=()=>{
    counts={};
    try{localStorage.setItem(pref,toggle.checked?'on':'off')}catch{}
  };
  function send(event,data={}){
    try{
      if(!toggle.checked||!eventHost||location.origin!=='https://cycle-zhao.github.io'||!location.pathname.startsWith('/limbus-duel/'))return;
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
  return {send,route(name,ok){
    const i=routes.indexOf(name);
    if(!toggle.checked||i<0)return;
    const key=i+(ok?'y':'n');
    counts[key]=(counts[key]||0)+1;
    if(!timer)timer=setTimeout(flush,4500);
  }};
})();
