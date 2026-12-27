'use strict';
const Desk=(()=>{
  const dialog=$('desk'),body=$('deskBody'),note=$('deskNote');
  const put=(parent,tag,text='',cls='')=>{
    const el=document.createElement(tag);el.textContent=text;el.className=cls;parent.append(el);return el;
  };
  function button(parent,text,fn,cls=''){
    const el=put(parent,'button',text,cls);el.onclick=fn;return el;
  }
  function open(label,title){
    $('deskLabel').textContent=label;$('deskTitle').textContent=title;
    body.replaceChildren();note.textContent='';
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  $('deskClose').onclick=()=>dialog.close();
  const portrait=(parent,id)=>{const pic=put(parent,'img');pic.alt=nameOf(id);pic.title=full(id);pic.src=face(id);return pic};
  const full=id=>nameOf(id)+' · '+DATA.roster[id].identity;
  const validInt=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
  const clock=ms=>[Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':');
  const key='limbus-local-records-v1';
  function empty(){
    return {version:1,games:0,finished:0,ms:0,best:0,streak:0,peak:0,roster:{},history:[],favorites:[]};
  }
  function lineup(){return {mode:mode.id,size,chain,ids:[...slots]}}
  function validLine(x){
    const m=DATA.modes.find(i=>i.id===x.mode);
    if(!m||typeof x.chain!=='boolean'||(x.chain&&m.id!=='duel'))return false;
    const [lo,hi]=x.chain?DATA.gauntlet:m.limits;
    return validInt(x.size,hi)&&x.size>=lo&&Array.isArray(x.ids)&&x.ids.length===(x.chain?1:x.size)+(m.layout.startsWith('boss')?1:x.size)&&x.ids.every(id=>DATA.order.includes(id));
  }
  function parse(text){
    const p=JSON.parse(text);
    if(p.version!==1||!['games','finished','ms','best','streak','peak'].every(k=>validInt(p[k]))||
       p.finished>p.games||p.best>p.finished||p.streak>p.best||
       !Array.isArray(p.history)||p.history.length>30||!p.history.every(h=>validLine(h)&&validInt(h.ts,8640000000000000)&&validInt(h.ms)&&['A','B','D','X'].includes(h.side))||
       !Array.isArray(p.favorites)||p.favorites.length>40||!p.favorites.every(validLine)||
       !p.roster||typeof p.roster!=='object'||Array.isArray(p.roster)||!Object.entries(p.roster).every(([id,r])=>DATA.order.includes(id)&&validInt(r.n)&&validInt(r.done,r.n)&&validInt(r.w,r.done)))throw Error('存档内容不完整');
    return p;
  }
  let profile=empty(),volatile=false,invalid=false;
  try{const saved=localStorage.getItem(key);if(saved)profile=parse(saved)}catch{volatile=invalid=true}
  function save(){
    if(invalid)return;
    try{localStorage.setItem(key,JSON.stringify(profile));volatile=false}catch{volatile=true}
  }
  function stats(id){return profile.roster[id]??={n:0,w:0,done:0}}
  function restore(x){
    if(view==='draft'&&slots.some(Boolean)&&!confirm('用记录中的阵容替换当前选择？'))return;
    dialog.close();highlight(DATA.modes.findIndex(m=>m.id===x.mode));enter();
    resize(x.size,x.chain);slots=[...x.ids];active=0;updateDraft();
  }
  function list(items,favs){
    if(!items.length)put(body,'p',favs?'选好完整阵容后，在选人页点「☆ 阵容」收藏。':'完成一场对战后，这里会出现记录。');
    for(const [i,x] of items.entries()){
      const row=put(body,'div','','archiveRow'),info=put(row,'div');
      const title=x.chain?'连续单挑':DATA.modes.find(m=>m.id===x.mode).name;
      put(info,'b',title+(favs?'':'　'+({A:'A 方胜',B:'B 方胜',D:'平局',X:'未结算'})[x.side]));
      const line=put(info,'div','','miniTeams');
      x.ids.forEach((id,j)=>{if(j===(x.chain?1:x.size))put(line,'b','VS');portrait(line,id)});
      if(!favs)put(info,'span',new Date(x.ts).toLocaleString('zh-CN')+' · '+clock(x.ms));
      const actions=put(row,'div','','rowActions');
      button(actions,'载入',()=>restore(x));
      if(favs)button(actions,'移除',()=>{profile.favorites.splice(i,1);save();archive(2)});
    }
  }
  function archive(tab=0){
    open('LOCAL RECORDS','战绩档案');
    const tabs=put(body,'div','','deskTabs');
    ['概览','最近 30 场','收藏阵容','存档管理'].forEach((t,i)=>button(tabs,t,()=>archive(i)).setAttribute('aria-pressed',i===tab));
    if(volatile)note.textContent='无法持续保存，请导出备份。若原存档损坏，可导入有效备份恢复。';
    const p=profile;
    if(tab===0){
      button(body,'已保存战报',()=>{dialog.close();Expansion.library()});
      const grid=put(body,'div','','metrics');
      for(const [label,value] of [['累计开战',p.games],['完整结算',p.finished],['对战时长',clock(p.ms)],['A 方最长连胜',p.best],['最高单次伤害',p.peak]]){
        const cell=put(grid,'div');put(cell,'span',label);put(cell,'strong',value);
      }
      const ids=Object.keys(p.roster).sort((a,b)=>p.roster[b].n-p.roster[a].n);
      put(body,'p',ids.length?'最常上阵　'+full(ids[0]):'还没有出战记录。');
      for(const id of ids){
        const r=p.roster[id],row=put(body,'div','','rank');
        portrait(row,id);put(row,'span',full(id));put(row,'b',r.n+' 次');
        put(row,'b',r.done?(100*r.w/r.done).toFixed(1)+'%':'—');
      }
      put(body,'p','仅本机。按阵容席位统计双方胜率，平局计入分母，退出和重战前未完成的对局不算胜负。A 方为左侧，连续单挑按每轮胜负计算人格胜率，连胜按最后一轮结算。时长不含暂停，伤害取对敌单次实际扣血。');
    }
    if(tab===1)list(p.history,false);
    if(tab===2){
      if(view==='draft'){
        const line=lineup();
        const add=button(body,'＋ 收藏当前阵容',()=>{
          if(p.favorites.length>=40){note.textContent='最多收藏 40 套，请先移除一套。';return}
          p.favorites.unshift(line);save();archive(2);
        });
        if(slots.includes(null)){add.disabled=true;add.textContent='请先补满阵容'}
        else if(p.favorites.some(x=>x.mode===line.mode&&x.chain===line.chain&&x.ids.join()===line.ids.join())){add.disabled=true;add.textContent='当前阵容已收藏'}
      }
      list(p.favorites,true);
    }
    if(tab===3){
      put(body,'p','战绩与收藏留在当前浏览器。无痕模式关闭或清除站点数据后记录可能丢失。存档不含缓存资源和密钥。');
      button(body,'导出 JSON 存档',()=>{
        const a=document.createElement('a');a.download='limbus-'+Date.now()+'.json';
        a.href=URL.createObjectURL(new Blob([JSON.stringify(p)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
      });
      const file=put(body,'input');file.type='file';file.accept='.json';file.hidden=true;
      button(body,'导入本地存档',()=>file.click());
      file.onchange=async()=>{
        try{
          const f=file.files[0];if(!f||f.size>262144)throw Error();
          const next=parse(await f.text());
          if(!confirm('将以 '+next.games+' 场战绩、'+next.favorites.length+' 套收藏覆盖当前存档。确定继续？'))return;
          profile=next;invalid=false;save();archive();
        }catch{note.textContent='无效存档，未覆盖当前记录。'}finally{file.value=''}
      };
    }
  }
  $('profileBtn').onclick=()=>archive();
  $('collect').onclick=()=>archive(2);

  // Subscribe to the Web runtime's existing events without patching simulation code.
  const observe=`
def _web_hit(e):
    source, target = e.get('source'), e.get('target')
    if source and target and source.team != target.team:
        _report['peak'] = max(_report['peak'], round(e['amount']))
def _web_end(e):
    _report['rounds'].append(e.get('team') or 'D')
world.events.subscribe('damage', _web_hit)
world.events.subscribe('match_end', _web_end)
`;
  let match=null,activeSince=null,lock=null,waking=false;
  function begin(restart=false){
    let start=0;
    try{
      if(!restart)Engine.py.runPython(observe);
      start=Engine.py.runPython("_report={'peak':0,'rounds':[]}\nworld.gauntlet_index");
    }catch(err){console.warn('无法监听本局',err)}
    match={...lineup(),ms:0,start,ts:Date.now()};
    if(!restart)Desk.manual=false;
    activeSince=paused?null:performance.now();wake();
  }
  function entry(){
    return {mode:chain?'chain':mode.id,q:Units.level,ids:(chain?[slots[0],...slots.slice(1+match.start)]:slots).map(id=>DATA.order.indexOf(id))};
  }
  function pause(on){
    if(match){
      if(activeSince!==null)match.ms+=performance.now()-activeSince;
      activeSince=on?null:performance.now();
      $('skillBar').hidden=on||!Desk.manual;
    }
    wake();
  }
  function finish(done){
    if(!match)return {};
    pause(true);
    const row=match;match=null;wake();
    row.ms=Math.round(row.ms);
    let result={peak:0,rounds:[]};
    try{result=JSON.parse(Engine.py.runPython('json.dumps(_report)'))}catch{}
    const p=profile, rounds=done?result.rounds:[];
    const side=rounds.at(-1)||'X', participants=[];
    function add(id,success){
      const r=stats(id);r.n++;
      if(success!==null){r.done++;if(success)r.w++}
      participants.push([DATA.order.indexOf(id),success?1:0]);
    }
    if(row.chain){
      for(let i=0;i<Math.min(row.size-row.start,Math.max(1,rounds.length));i++){
        const w=rounds[i];add(row.ids[0],w?w==='A':null);add(row.ids[1+row.start+i],w?w==='B':null);
      }
    }else row.ids.forEach((id,i)=>add(id,side==='X'?null:side===(i<row.size?'A':'B')));
    p.games++;p.ms+=row.ms;p.peak=Math.max(p.peak,result.peak);
    if(side!=='X'){p.finished++;p.streak=side==='A'?p.streak+1:0;p.best=Math.max(p.best,p.streak)}
    row.side=side;p.history.unshift(row);p.history.length=Math.min(30,p.history.length);save();
    return {side,duration:Math.min(row.ms,86400000),players:side==='X'?[]:participants};
  }
  function versus(opt){
    const ids=opt?.ids||slots,n=opt?.split||split();
    $('versusMode').textContent=(opt?.title||(chain?'连续单挑':titles[selected]))+'　/　'+['极速','原画质','低画质'][Units.level];
    [ids.slice(0,n),ids.slice(n)].forEach((ids,i)=>{
      const team=$(i?'rightTeam':'leftTeam');team.replaceChildren();
      team.dataset.count=ids.length;team.classList.toggle('crowded',ids.length>6);
      ids.forEach((id,j)=>{
        const panel=put(team,'div','','fighter');panel.style.setProperty('--delay',j*48+'ms');
        portrait(panel,id);put(panel,'span',nameOf(id));
      });
    });
  }

  // Long press previews a card; ordinary taps still fill the next seat immediately.
  let hold,swallow=false,lastTouch={};
  const roster=$('roster');
  roster.addEventListener('pointerdown',e=>{
    clearTimeout(hold);swallow=false;
    const card=e.target.closest('.person');if(!card||e.button!==0)return;
    const id=card.dataset.id;
    if(e.pointerType==='touch'&&lastTouch.id===id&&performance.now()-lastTouch.at<270)swallow=true;
    if(e.pointerType==='touch')lastTouch={id,at:performance.now()};
    hold=setTimeout(()=>{
      swallow=true;open('IDENTITY  /  '+DATA.roster[id].label,nameOf(id));
      const r=DATA.roster[id],box=put(body,'div','','inspect');portrait(box,id);
      const detail=put(box,'div');put(detail,'b',r.identity);
      put(detail,'p','基础生命 '+r.max_hp+'　速度 '+r.speed);put(detail,'p','技能配置 '+r.skills.length+' 项');
      button(body,'技能百科',()=>{dialog.close();Expansion.catalog(id)});
      button(body,'加入当前槽位',()=>{dialog.close();choose(order.indexOf(id))});
    },520);
  });
  for(const type of ['pointerup','pointercancel','pointerleave'])roster.addEventListener(type,()=>clearTimeout(hold));
  roster.addEventListener('click',e=>{if(swallow&&e.detail){e.stopImmediatePropagation();swallow=false}},true);
  roster.oncontextmenu=e=>e.preventDefault();
  const teams=$('teams');let drag;
  teams.addEventListener('pointerdown',e=>{
    const seat=e.target.closest('.seat');if(!seat||e.button!==0||drag)return;
    const index=[...teams.querySelectorAll('.seat')].indexOf(seat);
    if(!slots[index])return;
    drag={seat,index,id:e.pointerId,x:e.clientX,y:e.clientY};
  });
  teams.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(!drag.ghost){
      if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<9)return;
      teams.setPointerCapture(e.pointerId);
      drag.ghost=portrait(document.body,slots[drag.index]);drag.ghost.className='dragGhost';
    }
    drag.ghost.style.left=e.clientX+'px';drag.ghost.style.top=e.clientY+'px';
    drag.target?.classList.remove('receiving');
    drag.target=document.elementFromPoint(e.clientX,e.clientY)?.closest('#teams .seat');
    drag.target?.classList.add('receiving');
  });
  function drop(e){
    if(!drag||drag.id!==e.pointerId)return;
    const {index,ghost,target}=drag;drag=null;
    ghost?.remove();target?.classList.remove('receiving');
    if(!ghost||e.type!=='pointerup'||!target)return;
    const j=[...teams.querySelectorAll('.seat')].indexOf(target);
    if(j<0||view!=='draft')return;
    [slots[index],slots[j]]=[slots[j],slots[index]];active=j;updateDraft();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(type,drop);
  let stay=true,autoPause=false;
  async function wake(){
    if(!navigator.wakeLock)return;
    const needed=()=>stay&&!!match&&!paused&&!document.hidden;
    if(!needed()){lock?.release().catch(()=>{});lock=null;return}
    if(lock||waking)return;
    waking=true;
    try{
      const current=await navigator.wakeLock.request('screen');
      if(!needed())await current.release();
      else{lock=current;current.onrelease=()=>{if(lock===current)lock=null}}
    }catch{}finally{waking=false}
  }
  // Cache only compressed files. The running world and its textures stay untouched.
  const warm=(()=>{
    const seenKey='limbus-battle-more-opened';
    let seen=false,current=null,timer;
    try{seen=localStorage.getItem(seenKey)==='1'}catch{}
    const hint=put($('battle'),'div','', 'qualityHint');
    hint.hidden=true;
    put(hint,'span','老老实实用极速模式很枯燥吧');
    put(hint,'span','点开"..."利用现在的时间加载更高的画质吧( •̀ .̫ •́ )✧');
    function position(){
      if(hint.hidden)return;
      const stage=$('stage').getBoundingClientRect(),controls=document.querySelector('#battle .controls').getBoundingClientRect();
      const head=Math.max(0,document.querySelector('header').getBoundingClientRect().bottom);
      const W=document.documentElement.clientWidth,H=innerHeight;
      const bottom=Math.max(stage.bottom,controls.bottom);
      const regions=[
        [0,bottom,W,H-bottom],[0,head,W,stage.top-head],
        [0,stage.top,stage.left,stage.height],
        [Math.max(stage.right,controls.right),stage.top,W-Math.max(stage.right,controls.right),stage.height]
      ];
      hint.style.visibility='hidden';
      for(const [x,y,w,h] of regions){
        if(w<40||h<40)continue;
        const vertical=w<90;
        hint.classList.toggle('vertical',vertical);
        hint.style.width=vertical?'auto':Math.min(w-14,460)+'px';
        hint.style.height=vertical?Math.min(h-10,420)+'px':'auto';
        if(hint.offsetHeight>h-6||hint.offsetWidth>w-6||hint.scrollHeight>hint.offsetHeight+2||hint.scrollWidth>hint.offsetWidth+2)continue;
        hint.style.left=(x+w/2)+'px';hint.style.top=(y+h/2)+'px';
        hint.style.visibility='visible';break;
      }
    }
    addEventListener('resize',position);
    addEventListener('scroll',position,{passive:true});
    function hide(){clearTimeout(timer);hint.hidden=true}
    function opened(){
      hide();seen=true;
      try{localStorage.setItem(seenKey,'1')}catch{}
    }
    addEventListener('storage',e=>{if(e.key===seenKey&&e.newValue==='1'){seen=true;hide()}});
    function stop(s){
      if(!s?.job)return;
      s.job.abort();s.job=null;s.status='已停止';render(s);
    }
    function end(){
      hide();stop(current);current=null;
    }
    async function begin(ids){
      end();
      if(Units.level!==0||$('extra').hidden||!Units.enabled||!window.caches)return;
      const s=current={job:null,plan:null,status:'',box:null};
      try{
        const plan=await Units.cachePlan(Engine.needed(ids));
        if(current!==s)return;
        s.plan=plan;
        if(!seen&&plan[0].parts.length&&view==='battle'&&!document.hidden){
          hint.hidden=false;position();timer=setTimeout(hide,5000);
        }
      }catch{s.status='缓存不可用'}
      render(s);
    }
    function render(s){
      if(current!==s||!s.box?.isConnected)return;
      for(const [i,b] of s.buttons.entries()){
        const group=s.plan?.[i],n=group?.left;
        b.disabled=!n||!!s.job;
        b.textContent=['后台加载低画质','后台加载原画质'][i]+(!group?'':n?' · '+(n/1e6).toFixed(2)+' MB':' · 已缓存');
      }
      s.cancel.hidden=s.meter.hidden=!s.job;
      s.label.textContent=s.status;
      if(s.job)s.meter.value=s.progress;
    }
    async function run(s,i){
      if(current!==s||s.job||!s.plan?.[i].left)return;
      const group=s.plan[i],goal=group.left,job=s.job=new AbortController();
      const update=()=>{
        s.progress=(goal-group.left)/goal;
        s.status=['低画质','原画质'][i]+' · '+Math.floor(s.progress*100)+'%';
        render(s);
      };
      update();
      try{
        while(group.parts.length){
          job.signal.throwIfAborted();
          const part=group.parts[0];
          await Units.cachePart(group.folder,part,job.signal);
          if(job!==s.job)return;
          group.parts.shift();group.left-=part[1];update();
          if(group.parts.length)await new Promise(r=>setTimeout(r,80));
        }
        s.status='已缓存';
      }catch(e){
        if(job===s.job)s.status=e.name==='QuotaExceededError'?'缓存空间不足':'加载失败，点击重试';
      }finally{if(job===s.job){s.job=null;render(s)}}
    }
    function menu(){
      const s=current;
      if(!s)return;
      s.box=put(body,'div','','qualityCache');
      s.buttons=[0,1].map(i=>button(s.box,'',()=>run(s,i)));
      s.meter=put(s.box,'progress');s.meter.max=1;
      s.label=put(s.box,'small');s.label.setAttribute('role','status');
      s.cancel=button(s.box,'停止',()=>stop(s));
      render(s);
    }
    return {begin,end,opened,menu};
  })();
  $('extra').onclick=()=>{
    warm.opened();
    autoPause=!paused;if(autoPause)setPause(true);
    open('BATTLE CONTROLS','战斗操作');
    button(body,Desk.manual?'恢复自动施放':'改为手动施放',()=>{dialog.close();setPause(false);command('KeyM')});
    button(body,document.fullscreenElement?'退出全屏':'横屏全屏',()=>{dialog.close();$('full').click()});
    if(navigator.wakeLock){
      const btn=button(body,'',()=>{stay=!stay;label()});
      const label=()=>btn.textContent='战斗时请求保持亮屏 · '+(stay?'开':'关');label();
    }
    button(body,AudioBus.muted?'恢复声音':'静音',()=>{$('sound').click();dialog.close()});
    warm.menu();
    put(body,'p','手动模式下，① 和 ② 对应场上前两名角色。全屏、旋转及亮屏效果取决于设备支持。');
  };
  dialog.addEventListener('close',()=>{if(autoPause&&view==='battle'&&paused&&!document.hidden)setPause(false);autoPause=false});
  let lowFrames=0,warned=false;
  function performanceHint(fps){
    if(warned||Units.level===0||paused)return;
    lowFrames=fps<25?lowFrames+1:0;
    if(lowFrames>=4){warned=true;message('帧率偏低，可在选人页切换极速画质',4500)}
  }
  return {warm,begin,entry,pause,finish,versus,manual:false,performanceHint,open,body,note,put,button};
})();
