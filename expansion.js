'use strict';
const Expansion=(()=>{
 const modal=$('exp'),body=$('expBody'),note=$('expNote');
 const put=Desk.put, box=(parent,cls='expRow')=>put(parent,'div','',cls);
 const label=id=>nameOf(id)+' · '+DATA.roster[id].identity;
 const number=n=>n==null?'—':(+n.toFixed(2)).toLocaleString('zh-CN');
 const seconds=n=>n==null?'—':number(n)+' 秒';
 function portrait(parent,id){const img=put(parent,'img');img.src=face(id);img.alt=label(id);return img}
 function call(op,params={}){
   const result=JSON.parse(Engine.api.expansion(JSON.stringify({op,...params})));
   if(op==='catalog'){
     const ult=result.characters.find(c=>c.id==='rodion_thumb')?.skills.find(s=>s.id==='RodionEyeUltimate');
     // Two opening hits, twelve slashes, then three finishing hits.
     if(ult?.events?.length===17){
       const cuts=ult.events.slice(2,14);
       const text=cuts.every(v=>v===cuts[0])?'十二连斩每刀基础伤害 '+cuts[0]+'。':'';
       ult.note=ult.note.replace(/十二连斩每刀基础伤害 [0-9.]+。/,text);
     }
   }
   return result;
 }
 let db,info,timer,epoch=0;
 function warn(e){console.warn(e);note.textContent=String(e.message||e).trim().split('\n').at(-1)}
 function btn(parent,title,fn,cls=''){
   const b=put(parent,'button',title,cls);
   b.onclick=async()=>{try{await fn(b)}catch(e){warn(e)}};
   return b;
 }
 function select(parent,title,options,value,fn){
   const field=put(parent,'label',title),s=put(field,'select');
   for(const [v,n] of options)s.add(new Option(n,v));
   s.value=value;s.onchange=()=>fn(s.value);return s;
 }
 function field(parent,title,obj,key,min,max,step=1){
   const el=put(put(parent,'label',title),'input');el.type='number';el.min=min;el.max=max;el.step=step;el.value=obj[key]??'';
   if(key==='seed')el.placeholder='随机';
   el.oninput=()=>{obj[key]=el.value===''?null:Number(el.value);el.setCustomValidity(el.value===''&&key!=='seed'?'请输入数值':'')};
   return el;
 }
 function check(parent,title,obj,key,change){
   const l=put(parent,'label','', 'expCheck'),c=put(l,'input');c.type='checkbox';c.checked=obj[key];
   l.append(title);c.onchange=()=>{obj[key]=c.checked;change?.()};
 }
 const speeds=[[.5,'0.5×'],[1,'1×'],[2,'2×'],[4,'4×']];
 const options=order.map(id=>[id,label(id)]);
 const rates=(parent,obj)=>select(parent,'播放速度',speeds,obj.rate,v=>obj.rate=+v);
 function close(){clearTimeout(timer);epoch++;modal.close()}
 $('expClose').onclick=close;
 modal.addEventListener('cancel',()=>{clearTimeout(timer);epoch++});
 function open(tag,title){
   epoch++;clearTimeout(timer);body.replaceChildren();note.textContent='';
   $('expTag').textContent=tag;$('expTitle').textContent=title;
   if(!modal.open)modal.showModal();modal.scrollTop=0;
 }
 async function ready(fn){
   open('LIMBUS / SYSTEM','准备数据');const key=epoch;
   try{
     if(!await ensure())throw bootError||Error('引擎未就绪，请重试');
     if(key!==epoch)return;
     info??=call('catalog');fn();
   }catch(e){warn(e)}
 }
 function store(key,value,game){
   db??=new Promise((resolve,reject)=>{
     const r=indexedDB.open('limbus-archive-v1',1);
     r.onupgradeneeded=()=>r.result.createObjectStore('data');
     r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
   });
   return db.then(db=>new Promise((resolve,reject)=>{
     const tx=db.transaction('data',value===undefined?'readonly':'readwrite'),data=tx.objectStore('data');
     const r=value===undefined?data.get(key):data.put(value,key);
     if(key==='cup'&&value!==undefined){
       if(game)data.put(game.report,'round/'+game.token);
       else data.delete(IDBKeyRange.bound('round/','round/~'));
     }
     tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);
   }));
 }
 function table(parent,headers,rows){
   const wrap=box(parent,'expScroll'),t=put(wrap,'table');
   for(const [i,row] of [headers,...rows].entries()){
     const tr=put(t,'tr');for(const v of row)put(tr,i?'td':'th',v??'—');
   }
 }
 async function library(){
   open('LOCAL ARCHIVE','已保存战报');const key=epoch;
   try{
     const list=await store('reports')||[];if(key!==epoch)return;
     put(body,'p','本机保存最近 50 份手动归档，锦标赛另行自动保存。');
     for(const r of list)btn(body,new Date(r.ts).toLocaleString()+' · '+r.rounds.length+' 局 · '+r.rounds[0].players.map(p=>nameOf(p.id)).join(' / '),()=>report(r.rounds,null,library),'recordLink');
   }catch(e){warn(e)}
 }
 function report(rounds,opt=null,back=null){
   open('BATTLE REPORT','战斗结算');
   if(!rounds.length){note.textContent='本局无可用战报';return}
   let index=rounds.length-1,tab=0;
   const panes=['总览','生存','技能','击杀时间线','特殊机制'];
   const titlesByKey=Object.fromEntries((info??=call('catalog')).characters.flatMap(c=>c.skills.map(s=>[s.id,s.title])));
   titlesByKey.DawnReflect='黎明事务所反伤';
   const skill=k=>titlesByKey[k]||k||'未知来源';
   function render(){
     body.replaceChildren();
     const r=rounds[index],rows=r.players,mvp=rows.find(p=>p.uid===r.mvp);
     const header=box(body,'expHero');if(mvp)portrait(header,mvp.id);
     const text=box(header,'');put(text,'small',r.reason==='timeout'?'TIME LIMIT':'RESULT');
     put(text,'h3',r.winner?r.winner+' 队获胜':'平局');
     if(mvp)put(text,'b','★ MVP　'+mvp.uid+'　'+label(mvp.id));
     put(text,'p','战斗 '+seconds(r.seconds)+'　有效伤害 '+number(rows.reduce((s,p)=>s+p.effective,0)));
     if(rounds.length>1){
       const line=box(body);
       put(line,'b','共 '+rounds.length+' 局 · A 胜 '+rounds.filter(r=>r.winner==='A').length+' · B 胜 '+rounds.filter(r=>r.winner==='B').length);
       select(line,'逐局查看',rounds.map((r,i)=>[i,'第 '+r.round+' 局']),index,v=>{index=+v;render()});
     }
     const tabs=box(body,'expRow tabs');
     panes.forEach((name,i)=>btn(tabs,name,()=>{tab=i;render()}).setAttribute('aria-pressed',tab===i));
     const who=p=>p.uid+' '+nameOf(p.id),lookup=uid=>{const p=rows.find(p=>p.uid===uid);return p?who(p):'未知来源'};
     if(!tab){
       const max=Math.max(1,...rows.map(p=>p.effective));
       for(const p of [...rows].sort((a,b)=>b.effective-a.effective)){
         const row=box(body,'damage '+p.team);portrait(row,p.id);
         const detail=box(row,'');put(detail,'b',p.uid+' · '+label(p.id));put(detail,'div','总伤 '+number(p.damage)+'　DPS '+number(p.dps)+'　峰值 '+number(p.peak)+'　击杀 '+p.kills+'　助攻 '+p.assists);
         const bar=box(detail,'gauge');box(bar,'').style.width=p.effective/max*100+'%';
         put(row,'strong',number(p.effective)+'\n'+number(p.share*100)+'%');
       }
       put(body,'p','右侧为有效伤害和队内占比。MVP 按有效伤害、有效治疗、击杀助攻、生存贡献评分。');
     }
     if(tab===1)table(body,['席位','生命','承伤','治疗','减免','入场','存活','死亡顺序'],rows.map(p=>[who(p),p.max_hp?number(p.hp)+' / '+number(p.max_hp):'未上场',number(p.taken),number(p.healing),number(p.mitigation),seconds(p.entered),seconds(p.survival),p.order]));
     if(tab===2)table(body,['席位','技能','施放','命中','有效伤害','峰值','命中率'],rows.flatMap(p=>Object.entries(p.skills).map(([k,x])=>[who(p),skill(k),x.casts,x.hits,number(x.effective),number(x.peak),x.rate==null?'—':number(x.rate*100)+'%'])));
     if(tab===3){if(!r.deaths.length)put(body,'p','本局没有击杀记录');for(const d of r.deaths)put(body,'p',seconds(d.at)+'　'+lookup(d.source)+'　→　'+lookup(d.target)+'　·　'+skill(d.skill))}
     if(tab===4)for(const p of rows)put(body,'p',who(p)+'　终极 '+p.ultimate+'　贡献 '+number(p.score)+'　'+Object.entries(p.states).map(([k,n])=>k+' ×'+n).join('　'));
     const controls=box(body,'expRow foot');
     if(!back)btn(controls,'保存战报',async b=>{b.disabled=true;const list=await store('reports')||[];await store('reports',[{rounds,ts:Date.now()},...list].slice(0,50));b.textContent='已保存'});
     btn(controls,back?'返回':opt?.replay?'返回重演':opt?'返回沙盒':'返回选人',()=>{close();(back||opt?.back)?.()});
     if(!back)btn(controls,'再次挑战',()=>{close();start(opt)},'primary');
     const code=rounds[0].shareCode;
     if(code){
       const fold=put(body,'details','','shareFold');
       put(fold,'summary',rounds.length>1?'分享整组对局码':'分享对局码');
       const field=put(fold,'textarea');
       field.readOnly=true;field.rows=2;field.value=code;field.setAttribute('aria-label','分享对局码');
       field.onclick=()=>field.select();
       btn(fold,'复制对局码',async b=>{
         try{await navigator.clipboard.writeText(code);b.textContent='已复制'}
         catch{field.focus();field.select();b.textContent='请手动复制选中内容'}
       });
     }
   }
   render();
 }
 function catalog(id){ready(()=>book(id))}
 function book(id,key,variant=0){
   open('IDENTITY / ARCHIVE','人格档案');
   const top=box(body);
   btn(top,'已保存战报',library);
   const picker=box(body,'expRoster');
   const grid=box(body,'expGrid');
   const show={test:!!id&&DATA.exclude.includes(id)};
   const search=put(top,'input');search.placeholder='搜索人格、定位或技能';search.type='search';
   check(top,'含测试人格',show,'test',filter);
   function filter(){
     picker.replaceChildren();
     for(const c of info.characters.filter(x=>(show.test||!DATA.exclude.includes(x.id))&&[label(x.id),x.role,...x.skills.map(s=>s.title)].join(' ').includes(search.value.trim()))){
       const b=btn(picker,'',()=>book(c.id));b.title=label(c.id);portrait(b,c.id);
       b.setAttribute('aria-pressed',c.id===id);
     }
     if(!picker.children.length)put(picker,'p','没有匹配的人格');
   }
   id??=info.characters.find(c=>!DATA.exclude.includes(c.id)).id;filter();search.oninput=filter;
   const c=info.characters.find(x=>x.id===id),pic=box(grid,'dossier');
   portrait(pic,id);put(pic,'h3',c.name);put(pic,'b',c.identity);put(pic,'p',c.role+'　生命 '+c.hp+'　速度 '+c.speed);
   btn(pic,view==='draft'?'加入当前槽位':'加入对决',()=>{close();if(view!=='draft'){highlight(0);enter()}choose(order.indexOf(id))});
   const right=box(grid,'');put(right,'p',c.mechanic);put(right,'p','搭配建议　'+c.support);
   const tabs=box(right,'expRow tabs'),s=c.skills.find(x=>x.id===key)||c.skills[0];
   if(!s)return;
   for(const a of c.skills)btn(tabs,a.title,()=>book(id,a.id)).setAttribute('aria-pressed',a===s);
   put(right,'h3',s.title);put(right,'p',s.note);
   put(right,'p','冷却 '+seconds(s.cooldown)+'　距离 '+number(s.reach)+'　动作表 '+seconds(s.seconds));
   if(s.events.length)put(right,'p','分段伤害 '+s.events.join(' / '));
   if(s.details.length>1)select(right,'演示弹序',s.details.map((_,i)=>[i,'第 '+(i+(s.id==='MboStage1'?1:4))+' 发']),variant,v=>book(id,s.id,+v));
   put(right,'p',s.details[variant]);
   btn(right,'▷　预览技能',()=>{close();start({preview:s.id,variant,ids:[id,'yisang'],split:1,from:view,title:'技能演示',back:()=>book(id,s.id,variant)})},'primary');
 }
 let lab,side='A',slot=0,saveSlot=1,scope='one';
 function laboratory(){
   open('SANDBOX / EXHIBITION','自定义沙盒');
   lab??=structuredClone(info.presets[0]);
   const controls=box(body);
   select(controls,'预设',[['','切换预设'],...['默认','十人挑战神父','无冷却','镜像','全员一血','高伤低血','持久战'].map((v,i)=>[i,v])],'',v=>{
     if(v==='')return;lab=structuredClone(info.presets[+v]);slot=0;side='A';laboratory()
   });
   select(controls,'存档',[1,2,3,4,5].map(i=>[i,'槽位 '+i]),saveSlot,v=>saveSlot=+v);
   btn(controls,'保存',()=>{const data=validate();localStorage.setItem('limbus-sandbox-'+saveSlot,JSON.stringify(data));note.textContent='已保存至槽位 '+saveSlot});
   btn(controls,'读取',()=>{const raw=localStorage.getItem('limbus-sandbox-'+saveSlot);if(!raw)throw Error('空槽位');lab=call('rules',{data:JSON.parse(raw)});slot=0;laboratory()});
   btn(controls,'交换双方',()=>{[lab.A,lab.B]=[lab.B,lab.A];slot=0;laboratory()});
   const grid=box(body,'expGrid'),teams=box(grid,'expTeams');
   for(const team of ['A','B']){
     const head=box(teams);put(head,'b',team+' 队　'+lab[team].length+' / 10');
     btn(head,'−',()=>{lab[team].pop();slot=0;laboratory()}).disabled=lab[team].length<=1;
     btn(head,'＋',()=>{lab[team].push(structuredClone(lab[team].at(-1)));side=team;slot=lab[team].length-1;laboratory()}).disabled=lab[team].length>=10;
     const seats=box(teams,'expRoster');
     lab[team].forEach((x,i)=>{
       const b=btn(seats,'',()=>{side=team;slot=i;laboratory()});
       b.title=label(x.id);portrait(b,x.id);put(b,'span',team+(i+1));b.setAttribute('aria-pressed',side===team&&slot===i);
     });
   }
   const x=lab[side][slot],right=box(grid,'');
   select(right,side+' 队 · 席位 '+(slot+1),options,x.id,v=>{lab[side][slot]=call('fighter',{id:v});laboratory()});
   const fields=box(right,'expFields');
   const names={health:'生命倍率',damage:'伤害倍率',speed:'移动倍率',cooldown:'冷却倍率',initial:'初始生命 %（0 默认）'};
   for(const [k,range] of Object.entries(info.ranges))field(fields,names[k],x,k,...range,'any');
   if(info.stages[x.id])select(fields,'阶段',info.stages[x.id].map((n,i)=>[i,n]),x.stage,v=>x.stage=+v);
   if(info.resources[x.id]){const [name,lo,hi]=info.resources[x.id];field(fields,name,x,'resource',lo,hi)}
   check(fields,'无限生命',x,'immortal');check(fields,'无敌',x,'invulnerable');
   const copies=box(right);
   for(const [title,teams] of [['复制通用属性到本队',[side]],['应用到全场',['A','B']]])btn(copies,title,()=>{
      for(const team of teams)for(const other of lab[team])for(const k of [...Object.keys(names),'immortal','invulnerable'])other[k]=x[k];
      note.textContent='已复制倍率、初始生命和保护设置。专属阶段与资源保持不变。'
   });
   const rules=box(body,'expFields');
   rates(rules,lab);field(rules,'时限（秒）',lab,'seconds',1,3600);field(rules,'随机种子',lab,'seed',0,Number.MAX_SAFE_INTEGER);
   select(rules,'场地',Array.from({length:6},(_,i)=>[i,'场地 '+(i+1)]),lab.arena,v=>lab.arena=+v);
   check(rules,'自动战斗',lab,'auto');
   put(body,'p','沙盒不计入标准胜率。冷却倍率 0 为无冷却。手动模式用 WASD 和方向键移动双方首位。人数和倍速越高，设备负担越大。');
   function validate(){return call('rules',{data:lab})}
   btn(box(body,'expRow foot'),'开始沙盒',()=>{
     const rules=validate(),ids=[...rules.A,...rules.B].map(x=>x.id);
     close();start({rules,rate:rules.rate,ids,split:rules.A.length,from:'modes',title:'自定义沙盒',back:laboratory})
   },'primary');
 }
 const cupForm={kind:'single',bo:1,repeat:false,shuffle:true,seed:null,rate:1,seconds:180,auto:true};
 let picks=Array(4).fill(''),cup,roundPage=1;
 const kinds={single:'单败淘汰',double:'双败淘汰',league:'循环积分'};
 function cupSetup(){
   open('TOURNAMENT / REGISTRATION','自动锦标赛');
   const tools=box(body);
   btn(tools,'继续上次赛事',async()=>{
     const key=epoch,data=await store('cup');
     if(key!==epoch)return;
     if(!data)throw Error('还没有赛事存档');
     cup=call('cup',{data});bracket();
   });
   btn(tools,'随机补满',()=>{
      const pool=order.filter(id=>!DATA.exclude.includes(id)&&(cupForm.repeat||!picks.includes(id)));
      picks=picks.map(v=>{
        if(v||!pool.length)return v;
        const k=Math.floor(Math.random()*pool.length);return cupForm.repeat?pool[k]:pool.splice(k,1)[0]
      });cupSetup();
      if(picks.includes(''))note.textContent='正式池已用尽。允许重复可填满，也可以保留空位。';
   });
   btn(tools,'清空',()=>{picks.fill('');cupSetup()});
   const fields=box(body,'expFields');
   select(fields,'席位',[4,8,16,32].map(n=>[n,n+' 席']),picks.length,v=>{picks=Array.from({length:+v},(_,i)=>picks[i]||'');cupSetup()});
   select(fields,'赛制',Object.entries(kinds),cupForm.kind,v=>cupForm.kind=v);
   select(fields,'系列赛',[1,3,5,7].map(n=>[n,'BO'+n]),cupForm.bo,v=>cupForm.bo=+v);
   rates(fields,cupForm);field(fields,'每局时限（秒）',cupForm,'seconds',1,3600);field(fields,'随机种子',cupForm,'seed',0,2**53-100000);
   for(const [k,t] of [['repeat','允许重复'],['shuffle','打乱分组'],['auto','自动连战']])check(fields,t,cupForm,k);
   const seats=box(body,'expFields');
   picks.forEach((id,i)=>select(seats,'# '+(i+1),[['','空位'],...options],id,v=>picks[i]=v));
   put(body,'p','至少 2 人，空位不参赛。每小局自动保存，退出未完成的小局不会晋级。赛事战绩独立。');
   btn(box(body,'expRow foot'),'生成对阵',async b=>{
     const {auto,rate,seconds,...params}=cupForm;
     const data=call('create',{data:{...params,seed:params.seed??Math.floor(Math.random()*1e9),picks:picks.filter(Boolean)}});
     data.settings={auto,rate,seconds};
     const next=call('cup',{data});
     b.disabled=true;const key=epoch;
     try{
       const old=await store('cup');
       if(key!==epoch||old&&!confirm('新赛事将替换本机上一次赛事及其战报，继续吗？'))return;
       await store('cup',data);cup=next;if(key===epoch)bracket()
     }finally{b.disabled=false}
   },'primary');
 }
 function bracket(page){
   const {state:s,next,rank,mvp}=cup,settings=s.settings,active=s.series[s.cursor];
   const who=k=>k?'#'+k+' '+label(s.players[k].id):'轮空';
   const pages=[...new Set(s.series.map(e=>e.stage))];
   roundPage=page??active?.stage??pages.at(-1);
   open('TOURNAMENT / BO'+s.bo,kinds[s.kind]+' · '+(s.champion?'已结束':'第 '+active.stage+' 轮'));
   const head=box(body,'expHero');
   if(s.champion){
     portrait(head,s.players[s.champion].id);const text=box(head,'');
     put(text,'small','CHAMPION');put(text,'h3',who(s.champion));if(mvp)put(text,'b','赛事 MVP　'+who(mvp));
   }else{
     portrait(head,next.picks[0]);const text=box(head,'');
     put(text,'small',active.group+' / '+next.token);put(text,'h3',who(active.left)+'　VS　'+who(active.right));
     put(text,'b','当前比分　'+active.score.join(' : '));portrait(head,next.picks[1]);
   }
   const actions=box(body);
   btn(actions,'新建赛事',cupSetup);
   btn(actions,'赛事统计',()=>{
     open('TOURNAMENT / RANK','赛事统计');
     btn(body,'返回赛程',()=>bracket(roundPage));
     table(body,['席位','系列胜负','小局胜场 / 总数','场均输出','最高输出','治疗','击杀','场均贡献'],rank.map(k=>{
       const p=s.players[k];return [who(k),p.wins+' / '+p.losses,p.victories+' / '+p.games,number(p.damage/(p.games||1)),number(p.peak),number(p.healing),p.kills,number(p.score/(p.games||1))]
     }));
   });
   if(!s.champion){
     rates(actions,settings);
     check(actions,'自动连战',settings,'auto',()=>{if(!settings.auto){clearTimeout(timer);note.textContent='连战已暂停'}});
     btn(actions,'进入下一局',playCup,'primary');
   }
   select(actions,'赛程',pages.map(n=>[n,'第 '+n+' 轮']),roundPage,v=>bracket(+v));
   const tree=box(body,'cupTree');
   for(const e of s.series.filter(e=>e.stage===roundPage)){
     const card=box(tree,'pair'+(e===active?' live':''));
     put(card,'small',e.group+' · '+e.number);
     [e.left,e.right].forEach((k,i)=>{
       const row=box(card,'pairLine');if(k)portrait(row,s.players[k].id);
       put(row,'span',(k&&e.winner===k?'✓ ':'')+who(k));put(row,'b',e.score[i]);
     });
     const games=box(card);
     for(const g of e.games)btn(games,g.token+' '+(g.result||'平')+(g.result&&(g.report?!g.report.winner:g.decided)?' 判定':''),async()=>{
       clearTimeout(timer);const key=epoch,r=g.report||await store('round/'+g.token);
       if(key!==epoch)return;
       if(!r)throw Error('本机未找到这场战报');
       report([r],null,()=>bracket(roundPage))
     });
   }
 }
 function playCup(){
   if(!cup.next)return;
   const {next,state}=cup,settings=state.settings;
   close();start({ids:next.picks,split:1,title:'锦标赛 · '+next.token,cup:settings,seed:next.seed,rate:settings.rate,from:'modes',back:()=>bracket(),
     advance:()=>call('cup',{data:state,token:next.token}),result:async (result,shareCode)=>{
       cup=result;open('TOURNAMENT','正在保存赛程');const key=epoch;
       // Keep full reports off the Python restore path, commit both records atomically.
       const g=cup.state.series[state.cursor].games.at(-1);
       const detail={report:{...g.report,shareCode},token:g.token};
       g.decided=!!g.result&&!g.report.winner;delete g.report;
       try{await store('cup',cup.state,detail)}catch(e){if(epoch===key){bracket();warn(e)}return}
       if(key!==epoch)return;
       bracket();
       if(cup.next&&settings.auto){
         note.textContent='3 秒后自动进入下一局。关闭窗口、查看详情或取消自动连战可暂停。';
         timer=setTimeout(()=>{if(modal.open&&!document.hidden&&cup.state.settings.auto)playCup();else note.textContent='已暂停自动连战'},3000);
       }
     }});
 }
 function decodeReplay(code){
   const check=ok=>{if(!ok)throw Error('对局码无效或版本不兼容，请重新复制完整内容')};
   check(code.startsWith('LD1.')&&code.length<=12000);
   let d;
   try{d=JSON.parse(atob(code.slice(4)))}catch{check(false)}
   check(d&&Array.isArray(d.ids)&&d.ids.length>=2&&d.ids.length<=20&&d.ids.every(n=>Number.isInteger(n)&&n>=0&&n<DATA.order.length));
   const {mode:m,seed,setup:a}=d,ids=d.ids.map(n=>DATA.order[n]);
   check(seed==null||typeof seed==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(seed)&&BigInt(seed)<=18446744073709551615n);
   const opt={replay:true,fast_idle:d.fast_idle===true,parallel:typeof d.parallel==="boolean"?d.parallel:Number(d.version)>=28,originalCode:code,replaySeed:seed,ids,from:'modes',back:()=>replay(code)};
   if(m==='sandbox'||m==='cup'){
     check(!seed||Array.isArray(a));
     if(a)check(Number.isInteger(a[0])&&a[0]>=1&&a[0]<=3600&&[.5,1,2,4].includes(a[1]));
     opt.rate=a?.[1]??1;
     if(m==='cup'){
       check(ids.length===2&&(!a||a.length===2));
       Object.assign(opt,{title:'锦标赛单局',split:1,cup:{seconds:a?.[0]??180}});
     }else{
       const n=d.split;
       check(Number.isInteger(n)&&n>0&&n<=10&&ids.length>n&&ids.length-n<=10);
       if(a)check(a.length===4+ids.length&&Number.isInteger(a[2])&&[0,1].includes(a[3]));
       const fighters=ids.map((id,i)=>{
         if(!a)return call('fighter',{id});
         const u=a[4+i];
         check(Array.isArray(u)&&u.length===9&&u.every(Number.isFinite)&&[0,1].includes(u[5])&&[0,1].includes(u[6]));
         const [health,damage,speed,cooldown,initial,immortal,invulnerable,stage,resource]=u;
         return {id,health,damage,speed,cooldown,initial,immortal:!!immortal,invulnerable:!!invulnerable,stage,resource};
       });
       opt.title='自定义沙盒';opt.split=n;
       opt.rules=call('rules',{data:{version:1,A:fighters.slice(0,n),B:fighters.slice(n),seconds:a?.[0]??180,rate:opt.rate,arena:a?.[2]??0,auto:a?!!a[3]:true,seed:null}});
     }
   }else{
     const chain=m==='chain'&&ids.length>2;
     const model=DATA.modes.find(x=>x.id===(m==='chain'?'duel':m));check(model);
     const boss=model.layout.startsWith('boss'),size=chain||boss?ids.length-1:ids.length/2;
     const [lo,hi]=chain?DATA.gauntlet:model.limits;
     check(Number.isInteger(size)&&size>=lo&&size<=hi);
     Object.assign(opt,{mode:model.id,chain,size,split:chain?1:size,title:chain?'连续单挑':model.name});
   }
   return opt;
 }
 function replay(code=''){
   open('REPLAY / LD1','对局重演');
   put(body,'p','粘贴对局码，先核对阵容再开始。重演不计入本地战绩。');
   const input=put(body,'textarea','','replayInput');
   input.placeholder='LD1.…';input.maxLength=12000;input.value=code;input.spellcheck=false;
   input.setAttribute('aria-label','对局码');
   const controls=box(body),preview=box(body,'');
   input.oninput=()=>{preview.replaceChildren();note.textContent=''};
   btn(controls,'预览对局',async b=>{
     preview.replaceChildren();note.textContent='';
     const raw=input.value.trim(),key=epoch;
     if(!raw.startsWith('LD1.'))throw Error('请粘贴以 LD1. 开头的完整对局码');
     b.disabled=true;
     try{
       note.textContent='正在准备引擎…';
       if(!await ensure())throw Error('引擎未就绪，请重试');
       if(key!==epoch||input.value.trim()!==raw)return;
       note.textContent='';
       const opt=decodeReplay(raw);
       put(preview,'h3',opt.title+(opt.fast_idle?' · 移速×1.2':'')+' · 多人动画'+(opt.parallel?'开':'关')+' · '+(opt.replaySeed?'种子 '+opt.replaySeed:'旧记录，仅阵容 · 随机开局'));
       for(const [side,team] of [['A',opt.ids.slice(0,opt.split)],['B',opt.ids.slice(opt.split)]]){
         put(preview,'b',side+' 队');
         const line=box(preview,'expRoster');
         for(const id of team){const card=box(line,'');portrait(card,id);put(card,'span',label(id))}
       }
       if(opt.cup||opt.rules)put(preview,'p',(opt.cup||opt.rules).seconds+' 秒 · '+opt.rate+'×'+(opt.rules?' · 场地 '+(opt.rules.arena+1)+(opt.rules.auto?' · 自动':' · 手动'):''));
       put(preview,'p',opt.replaySeed?'按当前版本重新模拟，不包含玩家按键。':'原始种子和自定义参数未保存，使用默认规则。');
       btn(preview,'开始重演',()=>{close();start(opt)},'primary');
     }finally{b.disabled=false}
   });
 }
 $('replayBtn').onclick=()=>replay();
 $('codexBtn').onclick=()=>catalog();
 $('cupBtn').onclick=()=>ready(cup?()=>bracket():cupSetup);
 $('labBtn').onclick=()=>ready(laboratory);
 return {call,report,catalog,library};
})();
