'use strict';
const $=byId;
const eventHost='https://limbus-play.zj080121.workers.dev'; // configured locally before release
let loadTime=null,matchCode='';
let loadStage='engine';
function matchSetup(opt){
  const r=opt?.rules;
  if(r)return [r.seconds,r.rate,r.arena,+r.auto,...[...r.A,...r.B].map(u=>
    [u.health,u.damage,u.speed,u.cooldown,u.initial,+u.immortal,+u.invulnerable,u.stage,u.resource])];
  if(opt?.cup)return [opt.cup.seconds,opt.rate];
}
function recordPlay(event,more={}){
  const ms=loadTime===null?0:Math.max(0,Math.min(3600000,Math.round(performance.now()-loadTime)));
  if(special?.preview)return;
  if(special?.replay){
    if(event==='battle'){
      matchCode=special.originalCode;
      // Legacy lineups have no seed. Share the actual new draw, without
      // forwarding any additional fields from the imported code.
      if(special.replaySeed==null){
        try{
          const {mode,ids,split}=JSON.parse(atob(matchCode.slice(4)));
          const seed=Engine.py.runPython("str(world.config['seed'])");
          const setup=matchSetup(special),parallel=special.parallel,fast_idle=special.fast_idle;
          matchCode='LD1.'+btoa(JSON.stringify({mode,ids,split,seed,setup,fast_idle,parallel,version:DATA.build}));
        }catch(err){console.warn(err)}
      }
    }
    return;
  }
  if(event==='battle'||event==='rematch'){
    matchCode='';
    try{
      more.seed=Engine.py.runPython("str(world.config['seed'])");
      const r=special?.rules;
      more.setup=matchSetup(special);
      more.fast_idle=!!Engine.py.runPython("world.config.get('fast_idle',False)");
      more.parallel=!!Engine.py.runPython("world.config.get('parallel_animations',True)");
      const mode=special?(r?'sandbox':'cup'):more.mode;
      const split=r?special.split:undefined;
      const {ids,seed,setup,fast_idle,parallel}=more;
      matchCode='LD1.'+btoa(JSON.stringify({mode,ids,split,seed,setup,fast_idle,parallel,version:DATA.build}));
    }catch(err){console.warn('无法取得对局配置',err)}
  }
  if(special){Signals.trace(event,{ms,stage:loadStage,...more,split:special.split,mode:special.rules?'sandbox':'cup'});return}
  Signals.send(event,{ms,stage:loadStage,...more});
}
let special=null,rate=1,elapsedStamp=0,playedMs=0;
const face=id=>'faces/'+id+'.png';
const healthMotion=$('healthMotion');
try{healthMotion.checked=localStorage.getItem('limbus-health-motion')!=='0'}catch{}
healthMotion.onchange=()=>{
  try{localStorage.setItem('limbus-health-motion',healthMotion.checked?'1':'0')}catch{}
  Engine.api.health_motion?.(healthMotion.checked);
};
const idleButton=$('fastIdle');
function setFastIdle(on){
  idleButton.checked=on===true;
  try{sessionStorage.setItem('limbus-fast-idle',on?'1':'0')}catch{}
}
try{idleButton.checked=sessionStorage.getItem('limbus-fast-idle')==='1'}catch{}
idleButton.onchange=()=>setFastIdle(idleButton.checked);
const parallelButton=$('parallel');
const parallelEnabled=()=>parallelButton.checked;
try{parallelButton.checked=sessionStorage.getItem('limbus-parallel')!=='0'}catch{}
parallelButton.onchange=()=>{
  try{sessionStorage.setItem('limbus-parallel',parallelEnabled()?'1':'0')}catch{}
};
const icon=s=>'<svg class="symbol"><use href="#'+s+'"/></svg>';
const portraits=['yisang_index_father','mbo_outis','heathcliff_rouge','donquixote_index','meursault'];
const titles=['对决','团队战','Boss 战','团队车轮战','车轮 Boss 战'];
const rules=['双方各选一名罪人','每队 2–4 人同时出战','1–4 人联手挑战 Boss','每队 2–6 人依次上场','2–6 人轮流挑战 Boss'];
const icons=['sword','team','crown','relay','boss'];
let view='modes',selected=0,mode,size,chain=false,slots=[],active=0,cursor=0;
let boot,paused=false,last=0,accumulator=0,stamp=0,frames=0,fps=60,request=0;
let toastId;
function message(s,ms=2200){
  clearTimeout(toastId);$('toast').textContent=s;$('toast').hidden=false;
  toastId=setTimeout(()=>$('toast').hidden=true,ms);
}
function show(name){
  if(view==='battle'&&name!=='battle')Desk.warm.end();
  view=name;
  if(name==='loading')Desk.warm.yield();
  if(name==='draft'||name==='modes')Units.use(Units.preferred);
  if($('quality'))$('quality').hidden=!window.isSecureContext||typeof Units==='undefined'||!Units.enabled||!['modes','draft'].includes(view);
  renderFx();
  if(name==='modes'&&typeof Units!=='undefined')Units.preview([]);
  for(const id of ['modes','draft','loading','battle'])$(id).hidden=name!==id;
  document.body.classList.toggle('playing',name==='battle');
  $('toast').hidden=true;
  window.scrollTo(0,0);
}
let bootError;
let engineStatus='';
function reportBoot(label,done,total){
  engineStatus=label+(total?' '+Math.floor(done*100/total)+'%':'…');
  if(!Engine.api.frame){$('random').textContent=total?'引擎 '+Math.floor(done*100/total)+'%':label.startsWith('补载')?'补载中…':engineStatus;$('random').title=engineStatus;}
  if(view==='loading'){
    $('loadName').textContent=total?label+' '+(done/1e6).toFixed(2)+' / '+(total/1e6).toFixed(2)+' MB':engineStatus;
    if(total)$('progress').value=done/total;
    else $('progress').removeAttribute('value');
  }
}
function renderFx(){
  const btn=$('fxQuality');
  btn.hidden=$('quality').hidden;
  btn.textContent=Units.hd?'高清特效':'流畅特效';
  btn.setAttribute('aria-pressed',String(Units.hd));
}
$('fxQuality').onclick=()=>{
  if(!['modes','draft'].includes(view))return;
  Desk.warm.manualFx();Units.toggleFx();renderFx();
  if(view==='draft')Units.preview(Engine.needed(slots));
};
if(typeof Units!=='undefined'&&Units.enabled&&$('quality')){
  const btn=$('quality');
  function renderQuality(){
    btn.hidden=false;renderFx();
    btn.textContent=['流畅画质','原画质','标准画质'][Units.level];
    btn.setAttribute('aria-pressed',String(Units.level!==1));
    btn.title=['流畅画质 · 同步加载音效，点击切换原画质','点击切换标准画质','点击切换流畅画质'][Units.level];
  }
  btn.onclick=()=>{
    if(!['modes','draft'].includes(view))return;
    Desk.warm.manual();Units.toggle();renderQuality();Signals.trace('quality',{q:Units.level});
    if(view==='draft')Units.preview(Engine.needed(slots));
    message(['流畅画质 · 同步加载音效','已恢复原画质','标准画质 · 图片宽高减半'][Units.level]);
  };
  renderQuality();
}
function ensure(){
  if(!boot)boot=Engine.init(reportBoot).catch(e=>{bootError=e;Signals.send("bootfail");console.error(e);boot=null;return false}).then(v=>v!==false);
  return boot;
}
function highlight(n){
  selected=(n+DATA.modes.length)%DATA.modes.length;
  [...$('choices').children].forEach((el,i)=>{
    el.classList.toggle('chosen',selected===i);el.setAttribute('aria-pressed',selected===i);
  });
  $('counter').textContent='0'+(selected+1)+' / 05';
}
DATA.modes.forEach((m,i)=>{
  const card=document.createElement('button');card.className='mode';
  card.innerHTML='<img src="'+face(portraits[i])+'" alt=""><span class="serial">0'+(i+1)+'</span><span class="mark">✓</span>'+icon(icons[i])+'<h3>'+titles[i]+'</h3><span class="versus">'+['1 V 1','N V N','N V 1','N V N','N V 1'][i]+'</span><span class="desc">'+rules[i]+'</span>';
  card.onclick=()=>{if(selected===i)enter();else highlight(i)};
  $('choices').append(card);
});
highlight(0);
Signals.init();
if(location.protocol!=='file:')ensure();
function enter(){
  mode=DATA.modes[selected];size=mode.team_size;chain=false;slots=[];cursor=0;
  $('draftName').textContent=titles[selected]+' · 选择人格';
  resize(size);show('draft');recordPlay('draft',{mode:mode.id});
  if(Engine.api.frame){$('random').disabled=false;$('random').innerHTML=icon('die')+'随机补满'}else{
    $('random').disabled=true;
    $('random').textContent=engineStatus||'引擎载入中…';
    ensure().then(ok=>{
      if(ok&&view==='draft'&&typeof Units!=='undefined')Units.preview(Engine.needed(slots));
      $('random').disabled=false;
      $('random').innerHTML=icon('die')+'随机补满';
      if(!ok && view==='draft')message(bootError.message+'，点击随机补满重试',12000);
    });
  }
}
$('enter').onclick=enter;
$('back').onclick=()=>{Signals.trace('back');show('modes')};
const boss=()=>mode.layout.startsWith('boss');
const split=()=>chain?1:size;
function resize(n,newChain=chain){
  const a=slots.slice(0,split()),b=slots.slice(split());
  size=n;chain=newChain;
  const fit=(arr,len)=>Array.from({length:len},(_,i)=>arr[i]||null);
  slots=[...fit(a,split()),...fit(b,boss()?1:n)];
  active=Math.max(0,slots.indexOf(null));
  $('chain').hidden=mode.id!=='duel';$('chain').setAttribute('aria-pressed',chain);
  $('sizes').hidden=mode.id==='duel'&&!chain;
  $('sizeLabel').textContent=chain?'对手人数':boss()?'挑战人数':'每队人数';
  $('size').textContent=size;
  const [lo,hi]=chain?DATA.gauntlet:mode.limits;
  $('minus').disabled=size<=lo;$('plus').disabled=size>=hi;
  updateDraft();
}
$('minus').onclick=()=>resize(size-1);$('plus').onclick=()=>resize(size+1);
$('chain').onclick=()=>resize(chain?1:3,!chain);
$('clear').onclick=()=>{Signals.trace('clear');slots.fill(null);active=0;updateDraft()};
const order=[...DATA.order].sort((a,b)=>Number(DATA.exclude.includes(a))-Number(DATA.exclude.includes(b)));
const draftOrder=order.filter(id=>!DATA.exclude.includes(id));
function nameOf(id){return id==='meursault'?'默尔索':DATA.roster[id].name}
function choose(i){
  cursor=Math.max(0,draftOrder.indexOf(order[i]));slots[active]=order[i];
  Signals.trace('pick',{mode:chain?'chain':mode.id,ids:[DATA.order.indexOf(order[i])]});
  const next=slots.indexOf(null,active+1);
  active=next>=0?next:slots.includes(null)?slots.indexOf(null):(active+1)%slots.length;
  updateDraft();
}
draftOrder.forEach((id,i)=>{
  const c=DATA.roster[id],btn=document.createElement('button');
  btn.className='person';btn.dataset.id=id;btn.title=c.name+' · '+c.identity;
  btn.innerHTML='<img alt="" loading="lazy" src="'+face(id)+'"><span class="caption"><strong>'+nameOf(id)+'</strong><span class="sub">'+c.identity+'</span></span><em></em>';
  btn.onclick=()=>choose(order.indexOf(id));$('roster').append(btn);
});
function updateDraft(){
  [...$('roster').children].forEach((btn,i)=>{
    const n=slots.filter(x=>x===draftOrder[i]).length;
    btn.classList.toggle('picked',n>0);
    const badge=btn.querySelector('em');
    badge.textContent=n?'×'+n:'';
    badge.hidden=!badge.textContent;
  });
  $('teams').replaceChildren();
  let k=0;
  for(const [i,team] of [slots.slice(0,split()),slots.slice(split())].entries()){
    const row=document.createElement('div');
    row.className='row'+(team.length>=3?' long':'');
    row.innerHTML='<span class="side">'+(i?(boss()?'BOSS':chain?'对手':'B 队'):(boss()||chain?'挑战':'A 队'))+'</span>';
    team.forEach((id,j)=>{
      const index=k++,btn=document.createElement('button');
      btn.className='seat'+(active===index?' active':'');
      btn.title=id?DATA.roster[id].name+' · '+DATA.roster[id].identity+'　点击选中，再点移除':'点击选择此位置';
      btn.innerHTML='<span class="number">0'+(j+1)+'</span>'+(id?'<img src="'+face(id)+'" alt="">':'')+'<span>'+(id?nameOf(id)+' · '+DATA.roster[id].identity:active===index?'＋ 选择人格':'空位')+'</span>';
      btn.onclick=()=>{if(index===active)slots[index]=null;active=index;updateDraft()};
      row.append(btn);
    });
    $('teams').append(row);
  }
  $('start').disabled=slots.includes(null);
  if(typeof Units!=='undefined')Units.preview(Engine.needed(slots));
}
$('random').onclick=async()=>{
  if(!Engine.api.frame){
    $('random').disabled=true;
    const ok=await ensure();
    $('random').disabled=false;
    $('random').innerHTML=icon('die')+'随机补满';
    if(!ok)return failed(bootError);
  }
  if(view!=='draft')return;
  if(!slots.includes(null))return message('阵容已满，可点击槽位替换人格');
  slots=JSON.parse(Engine.api.shuffle(JSON.stringify(slots)));updateDraft();
  Signals.trace('random',{mode:chain?'chain':mode.id,ids:slots.map(id=>DATA.order.indexOf(id))});
};
// Only a fixed category leaves the browser. Never transmit the exception text.
function loadReason(err){
  const root=err?.cause?.cause||err?.cause||err;
  const msg=String(root?.message||root||'');
  const http=/HTTP (\d{3})/.exec(msg)?.[1];
  if(http)return http==='404'?'missing':http==='429'?'limited':http[0]==='5'?'server':'http';
  if(root?.name==='QuotaExceededError')return 'quota';
  if(root?.name==='SecurityError'||root?.name==='NotAllowedError')return 'denied';
  if(/校验|不完整|空文件|offset is out of bounds/i.test(msg))return 'integrity';
  if(/out of memory|allocation failed|array buffer allocation|memory access out of bounds/i.test(msg))return 'memory';
  if(/is not a function|is not defined|unsupported|not supported|undefined .*digest/i.test(msg))return 'compat';
  if(root?.name==='TimeoutError'||root?.name==='AbortError'||/超时|timed out/i.test(msg))return 'timeout';
  if(loadStage==='decode'||root?.name==='EncodingError')return 'decode';
  if(navigator.onLine===false)return 'offline';
  if(/fetch|network|load failed|connection/i.test(msg))return 'network';
  return 'unknown';
}
// Only fixed codes leave the device. Never send messages, stacks or URLs.
function crashInfo(err){
  const text=String(err?.stack||'')+'\n'+String(err||'');
  const code=/pose_index/.test(text)?'pose':/out of memory|allocation failed|memory access out of bounds/i.test(text)?'memory':
    /AttributeError/.test(text)?'attribute':/IndexError|KeyError/.test(text)?'lookup':
    /TypeError/.test(text)?'type':/ValueError|RangeError/.test(text)?'value':
    /PythonError|Traceback/.test(text)?'python':'other';
  const loc=[...text.matchAll(/File "(?:[^"\n]*\/)?game\/(index_yisang|entities|dawn|wax|scene|combat|parallel_shows|effects|ui)\.py", line (\d{1,5})/g)].at(-1);
  return loc?{fault:code,site:loc[1],lineNo:Number(loc[2])}:{fault:code};
}
function failed(err){
  if(loadTime!==null){
    recordPlay('fail',{reason:loadReason(err),q:Units.level});
    Units.cancel();
  }
  else if(view==='battle'){const info=crashInfo(err);Desk.finish(false);recordPlay('crash',info)}
  loadTime=null;
  console.error(err||'runtime unavailable');
  if(Engine.api.teardown)Engine.finish();
  returnFromMatch();message('加载失败，请检查网络后重试。'+(err?String(err).split('\n')[0]:''),8000);
}
let loadController,slowTimer;
function clearSlow(){
  clearTimeout(slowTimer);
  $('slow').hidden=true;
}
$('cancelLoad').onclick=()=>{
  if(view!=='loading')return;
  recordPlay('cancel');loadTime=null;
  loadController.abort();
  clearSlow();
  if(typeof Units!=='undefined')Units.cancel();
  returnFromMatch();
};
async function waitForLineup(signal){
  // Wait only for the entrance, not the decorative slow portrait zoom.
  const entrances=$('versus').getAnimations({subtree:true})
    .filter(a=>a.animationName==='slideIn'||a.animationName==='stampVS');
  await Promise.allSettled(entrances.map(a=>a.finished));
  if(signal.aborted)return;
  await new Promise(resolve=>requestAnimationFrame(resolve));
  if(!signal.aborted)await new Promise(resolve=>setTimeout(resolve,1000));
}
function returnFromMatch(){
  const old=special;special=null;rate=1;
  if(old){show(old.from);old.back()}else show('draft');
}
async function start(opt=null,restart=null){
  if(!restart&&!opt&&(view!=='draft'||slots.includes(null)))return;
  special=opt;
  const ids=opt?.ids||slots;
  if(!restart)rate=opt?.rate||1;
  $('cancelLoad').textContent=opt?'‹　返回':'‹　返回选人';
  const {signal}=loadController=new AbortController();
  clearSlow();
  slowTimer=setTimeout(()=>{if(!signal.aborted&&view==='loading')$('slow').hidden=false},5000);
  loadStage='engine';loadTime=restart?null:performance.now();
  show('loading');$('loadName').textContent=engineStatus||'正在启动战斗引擎';$('progress').removeAttribute('value');
  try{
    const level=restart?.level??(opt?.preview?Units.preferred:await Desk.warm.choose(ids));
    if(signal.aborted)return;
    const detail=restart?.detail??await Desk.warm.chooseFx(ids,level);
    if(signal.aborted)return;
    Units.use(level,detail);
    if(!restart)recordPlay('load',{mode:opt?'duel':chain?'chain':mode.id,q:level,ids:ids.map(id=>DATA.order.indexOf(id))});
    Desk.versus(opt);
    const lineup=opt?.preview?null:waitForLineup(signal);
    const ready=await ensure();
    if(signal.aborted)return;
    if(!ready){
      $('random').innerHTML=icon('die')+'随机补满';
      return failed(bootError);
    }
    $('random').innerHTML=icon('die')+'随机补满';
    loadStage='assets';
    await Engine.prepare(opt?{mode:'duel',size:1,fast_idle:restart?.fast_idle??idleButton.checked,parallel:restart?.parallel??parallelEnabled(),...opt,...(restart?{replaySeed:restart.seed}:{})}:{mode:mode.id,ids:[...slots],size,chain,fast_idle:restart?.fast_idle??idleButton.checked,parallel:restart?.parallel??parallelEnabled()},(key,i,count)=>{
      if(signal.aborted)return;
      loadStage=key==='audio'?'audio':key==='bytes'?'assets':key==='start'?'start':'decode';
      if(key==='audio'){$('loadName').textContent='准备战斗音效';$('progress').removeAttribute('value');return}
      if(key==='bytes'){
        $('progress').value=i/count;
        $('loadName').textContent='角色素材 '+(i/1e6).toFixed(1)+' / '+(count/1e6).toFixed(1)+' MB';
        return;
      }
      $('progress').value=key==='start'?1:(i-1)/count;
      $('loadName').textContent=key==='start'?'准备入场':'载入'+(DATA.roster[key]?.name||'公共资源')+'　'+i+' / '+count;
    },signal,lineup);
    if(signal.aborted)return;
    if(restart?.round){
      Engine.py.globals.set('_previous_rounds',restart.reports);
      Engine.py.runPython(`
world.gauntlet_index = ${restart.round}
world.config['gauntlet']['index'] = world.gauntlet_index
world.config['characters'] = [dict(world.gauntlet_challenger), dict(world.gauntlet_opponents[world.gauntlet_index])]
world.reports = _previous_rounds
del _previous_rounds
world.reset_match()`);
    }
    $('auto').textContent='自动战斗';$('skillBar').hidden=true;
    Desk.manual=false;show('battle');setPause(false);$('fps').textContent='';fps=60;
    $('rateBtn').hidden=!opt||!!opt.preview;$('rateBtn').textContent=rate+'×';
    $('extra').hidden=!!opt?.preview;
    $('reset').hidden=!!opt?.preview||!!opt?.cup||!!opt?.replay;
    $('exit').textContent=opt?'‹ 返回':'‹ 选人';
    if(!opt?.preview&&AudioBus.player&&!AudioBus.player.paused)AudioBus.player.restart().catch(console.warn);
    if(document.hidden)setPause(true);
    Engine.tick(0,60);
    if(!opt)Desk.begin();
    else{Desk.manual=opt.rules?.auto===false;$('skillBar').hidden=!Desk.manual}
    recordPlay(restart?'rematch':'battle',opt?{q:Units.level,ids:ids.map(id=>DATA.order.indexOf(id))}:Desk.entry());loadTime=null;
    Desk.warm.begin(ids);
    playedMs=0;elapsedStamp=performance.now();
    last=stamp=performance.now();frames=0;
    request=requestAnimationFrame(loop);
  }catch(e){if(!signal.aborted)failed(e)}
  finally{restart?.reports?.destroy();if(!signal.aborted)clearSlow()}
}
$('start').onclick=()=>start();
$('rateBtn').onclick=()=>{rate=rate===4?.5:rate*2;$('rateBtn').textContent=rate+'×'};
const held=new Set();
function move(){
  const axis=(a,b)=>Number(held.has(a))-Number(held.has(b));
  Engine.api.movement(axis('KeyD','KeyA'),axis('KeyS','KeyW'),axis('ArrowRight','ArrowLeft'),axis('ArrowDown','ArrowUp'));
}
function releaseKeys(){if(held.size){held.clear();move()}}
window.addEventListener('keyup',e=>{if(held.delete(e.code))move()});
window.addEventListener('blur',releaseKeys);
function leave(winner){
  if(view!=='battle')return;
  cancelAnimationFrame(request);
  releaseKeys();
  const opt=special;
  let rounds=[],advance;
  if(winner&&!opt?.preview){
    rounds=Expansion.call('reports');
    if(rounds.length)rounds[0].shareCode=matchCode;
    if(opt?.cup&&!opt.replay)advance=opt.advance();
  }
  const summary=opt?{duration:Math.min(86400000,Math.round(playedMs)),side:rounds[0]?.winner||'X'}:Desk.finish(!!winner);
  recordPlay(winner?'end':'exit',summary);
  Engine.finish();
  if(!winner||opt?.preview){returnFromMatch();return}
  special=null;rate=1;show(opt?.from||'draft');
  if(opt?.cup&&!opt.replay){opt.result(advance,matchCode);return}
  Expansion.report(rounds,opt);
}
function loop(t){
  if(view!=='battle')return;
  try{
    if(!paused){
      accumulator+=Math.max(0,Math.min(.05,(t-last)/1000))*rate;last=t;
      // Absorb rAF timestamp rounding around 16.667 ms without changing dt.
      const steps=Math.floor(accumulator*60+0.08);
      if(steps){
        accumulator-=steps/60;
        const elapsed=Math.max(0,t-elapsedStamp);elapsedStamp=t;playedMs+=elapsed;
        const winner=Engine.tick(steps,fps,elapsed/1000);
        frames++;
        if(winner)return leave(winner);
      }
      if(t-stamp>=1000){fps=Math.round(frames*1000/(t-stamp));frames=0;stamp=t;Desk.performanceHint(fps);$('fps').textContent=fps+' FPS'}
    }
    request=requestAnimationFrame(loop);
  }catch(e){failed(e)}
}
function setPause(on){
  releaseKeys();Desk.pause(on);paused=on;elapsedStamp=last=stamp=performance.now();accumulator=frames=0;
  $('pauseOverlay').hidden=!on;$('pause').textContent=on?'继续':'暂停';
  if(on){$('skillBar').hidden=true;AudioBus.ctx?.suspend().catch(console.warn)}
  else{AudioBus.unlock();if(Desk.manual&&!special?.preview&&!special?.cup)$('skillBar').hidden=false}
}
// Reuse the live world for ordinary resets. A texture upgrade needs a clean mount.
let resetting=false;
async function rematch(){
  if(resetting)return;
  resetting=true;
  const session=loadController;
  try{
    const level=await Desk.warm.choose(special?.ids||slots,Units.level);
    const detail=await Desk.warm.chooseFx(special?.ids||slots,level);
    if(view!=='battle'||session!==loadController||document.querySelector('dialog[open]'))return;
    if(level===Units.level&&detail===Units.hd)return command('KeyR',true);
    const restart={level,detail,fast_idle:!!Engine.py.runPython("world.config.get('fast_idle',False)"),parallel:!!Engine.py.runPython("world.config.get('parallel_animations',True)")};
    if(special?.rules)restart.seed=Engine.py.runPython("str(world.config['seed'])");
    if(!special&&chain){
      restart.round=Engine.py.runPython('world.gauntlet_index');
      if(restart.round)restart.reports=Engine.py.runPython('world.reports[:world.gauntlet_index]');
    }
    cancelAnimationFrame(request);releaseKeys();
    if(!special)Desk.finish(false);
    Engine.finish();
    await start(special,restart);
  }finally{resetting=false}
}
function command(code,ready=false){
  if(view!=='battle')return;
  if(code==='Escape')return leave();
  if(special?.replay&&!['Space','KeyH'].includes(code))return;
  if((special?.preview||special?.cup)&&code!=='Space')return;
  if(code==='KeyR'&&!ready&&(Desk.warm.canUpgrade(Units.level)||Desk.warm.canFx()))return rematch();
  if(code==='KeyH')return $('guide').click();
  if(code==='Space')return setPause(!paused);
  if(paused&&code!=='KeyR')return;
  if(code==='KeyR'&&special?.rules){AudioBus.halt();playedMs=0;setPause(false)}
  if(code==='KeyR'&&!special){Desk.finish(false);AudioBus.halt();setPause(false)}
  const auto=Engine.api.command(code);
  if(code==='KeyR'&&special?.rules)recordPlay('rematch',{q:Units.level,ids:special.ids.map(id=>DATA.order.indexOf(id))});
  if(code==='KeyR'&&!special){Desk.begin(true);recordPlay('rematch',Desk.entry())}
  if(code==='KeyM'||code==='KeyR')Desk.manual=!auto;
  $('auto').textContent=auto?'自动战斗':'手动施放';
  if(code==='KeyM'||code==='KeyR')$('skillBar').hidden=auto;
}
$('exit').onclick=()=>leave();
$('pause').onclick=$('resume').onclick=()=>command('Space');
$('auto').onclick=()=>command('KeyM');
$('reset').onclick=()=>command('KeyR');
$('skills').onclick=()=>{if(!paused)$('skillBar').hidden=!$('skillBar').hidden};
for(const [i,key] of [...'1234589076'].entries()){
  const button=document.createElement('button');button.textContent=(i<5?'① ':'② ')+key;
  button.onclick=()=>command('Digit'+key);$('skillBar').append(button);
}
document.addEventListener('visibilitychange',()=>{if(view==='battle'&&document.hidden)setPause(true)});
$('guide').onclick=()=>{if(view==='battle'&&!paused)setPause(true);$('help').showModal()};
$('full').onclick=async()=>{
  if(document.fullscreenElement&&screen.orientation?.unlock)try{screen.orientation.unlock()}catch{}
  try{if(document.fullscreenElement)await document.exitFullscreen();else {
    await document.documentElement.requestFullscreen();
    if(view==='battle'&&matchMedia('(pointer:coarse)').matches)await screen.orientation?.lock?.('landscape').catch(()=>{});
  }}
  catch{message('当前浏览器无法进入全屏')}
};
$('sound').onclick=()=>{
  AudioBus.setMute(!AudioBus.muted);$('sound').classList.toggle('muted',AudioBus.muted);
  if(view==='battle'&&typeof Units!=='undefined'){
    if(!AudioBus.muted)Units.loadAudio(Engine.needed(special?.ids||slots));
  }
  $('sound').title=AudioBus.muted?'取消静音':'静音';$('sound').setAttribute('aria-label',$('sound').title);
};
const musicMenu=$('musicMenu');
document.title+=' · '+DATA.release;
$('releaseVersion').textContent='v'+DATA.release+' · ';
$('bgm').onclick=()=>musicMenu.showModal();
function musicState(text,active=-1){
  $('musicStatus').textContent=text;
  $('bgm').querySelector('span').textContent=active<0?'BGM 关':'BGM 开';
  $('bgm').setAttribute('aria-pressed',active>=0);
  [...$('songs').querySelectorAll('button')].forEach((b,i)=>b.setAttribute('aria-pressed',i===active));
}
function stopMusic(){
  const p=AudioBus.player;
  AudioBus.player=null;
  if(p){p.pause();p.removeAttribute('src');p.load()}
  musicState('音乐已关闭');
}
$('stopMusic').onclick=stopMusic;
if(typeof tracks!=='undefined')tracks.forEach(([name,url,bytes],i)=>{
  const row=document.createElement('div'),play=document.createElement('button');
  play.textContent='▶　'+name;
  const size=document.createElement('span');
  size.textContent=(bytes/1e6).toFixed(2)+' MB';play.append(size);

  row.append(play);$('songs').append(row);
  play.onclick=()=>{
    stopMusic();
    const p=AudioBus.player=new Audio(url);
    p.loop=true;p.volume=DATA.bgm.volume;p.muted=AudioBus.muted;
    const status=text=>{if(p===AudioBus.player)musicState(text+' · '+name,i)};
    const fail=()=>{if(p===AudioBus.player){stopMusic();musicState(name+' 加载失败，请点击重试')}};
    let counted=false;
    p.onplaying=()=>{status('正在循环播放');if(!counted&&p===AudioBus.player){counted=true;Signals.send('music',{track:i})}};
    p.onwaiting=()=>status('正在缓冲');
    p.onerror=fail;
    p.restart=()=>{p.currentTime=0;return p.play()};
    status('正在加载');
    p.play().catch(fail);
  };
});
window.addEventListener('pointerdown',()=>{if(view!=='battle'||!paused)AudioBus.unlock()},{capture:true});
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||document.querySelector('dialog[open]')||e.target.closest('a'))return;
  const k=e.code;
  if(view!=='battle'||!paused)AudioBus.unlock();
  if(view==='loading'&&k==='Escape')return $('cancelLoad').click();
  if(k==='KeyF'){e.preventDefault();if(!e.repeat)$('full').click();return}
  if(view==='battle'){
    if(special?.rules&&/^(Key[WASD]|Arrow(Left|Right|Up|Down))$/.test(k)){
      e.preventDefault();if(!paused&&!e.repeat){held.add(k);move()}return;
    }
    if(!/^(Digit[0-9]|Key[MRHG]|Tab|Space|Escape)$/.test(k))return;
    e.preventDefault();if(!e.repeat)command(k);
  }else if(view==='modes'){
    if(['ArrowRight','ArrowDown','KeyD','ArrowLeft','ArrowUp','KeyA'].includes(k)){
      e.preventDefault();highlight(selected+(['ArrowRight','ArrowDown','KeyD'].includes(k)?1:-1));$('choices').children[selected].focus();
    }else if(k==='Enter'&&!e.repeat&&!e.target.closest('nav,#profileBtn,#cacheBtn,.expLinks')){e.preventDefault();enter()}
  }else if(view==='draft'){
    if(k==='Escape')show('modes');
    if(k.startsWith('Arrow')){
      e.preventDefault();
      const cols=getComputedStyle($('roster')).gridTemplateColumns.split(' ').length;
      cursor=(cursor+({ArrowRight:1,ArrowLeft:-1,ArrowDown:cols,ArrowUp:-cols}[k])+draftOrder.length)%draftOrder.length;
      $('roster').children[cursor].focus();
    }
    if(k==='Enter'&&!e.repeat&&(e.target===document.body||e.target.closest('#roster'))){
      e.preventDefault();
      if(!slots.includes(null))start();
      else choose(order.indexOf(e.target.closest('.person')?.dataset.id??draftOrder[cursor]));
    }
  }
},true);
