'use strict';
(()=>{
  const {button,put,open,body,note}=Desk;
  const base=new URL('./',location.href).href;
  const resolve=p=>new URL(p,base).href;
  const cachesByType={engine:'limbus-engine-v1',units:'limbus-units-v1',music:'limbus-bgm:'+base};
  const available=Units.enabled&&'serviceWorker' in navigator&&window.caches&&crypto.subtle;
  let registration,installPrompt,task,installError=false,updating=false;
  const active=()=>$('desk').open&&$('deskLabel').textContent==='OFFLINE  /  STORAGE';
  const report=s=>{if(active())note.textContent=s};
  const mb=n=>(n/1e6).toFixed(2)+' MB';
  const block=(folder,[hash,size])=>({path:folder+'/'+hash+'.bin',hash,size,type:folder==='chunks'?'engine':'units'});
  const engine=Object.values(engineChunks).flat().map(row=>block('chunks',row));
  const music=tracks.map(([,path,size])=>({path,size,hash:musicHashes[path],type:'music'}));
  function files(ids){
    const groups=Engine.needed(ids),folder=['fast','units','lite'][Units.level];
    const parts=groups.flatMap(id=>unitIndex[id].map(row=>block(folder,row)));
    for(const id of groups)for(const row of Units.extras(id))parts.push(block('fx',row));
    if(Units.level===0)for(const id of groups)if(effectUnits[id])parts.push(block('effects',effectUnits[id]));
    return [...new Map(parts.map(p=>[p.path,p])).values()];
  }
  function maybeUpdate(){
    if(!registration?.waiting)return;
    $('cacheBtn').textContent='离线资源 · 有更新';
    report('新版本已就绪，请点「应用更新」或关闭全部游戏窗口后重新打开。');
    if(active()&&$('updates'))$('updates').textContent='应用更新';
  }
  if(available){
    addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e});
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(updating)location.reload();
      else if(active()&&!task)refresh();
    });
    navigator.serviceWorker.register('sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
      registration=reg;maybeUpdate();
      function watch(){
        const sw=reg.installing;
        sw?.addEventListener('statechange',()=>{
          if(sw.state==='redundant'&&!reg.active){installError=true;report('基础资源安装失败，请联网检查更新。')}
          if(sw.state==='installed')setTimeout(maybeUpdate,100);
        });
      }
      watch();reg.addEventListener('updatefound',watch);
    }).catch(()=>{installError=true;report('浏览器未允许离线安装。')});
  }
  async function stores(){
    return Object.fromEntries(await Promise.all(Object.entries(cachesByType).map(async([k,v])=>[k,await caches.open(v)])));
  }
  const total=list=>list.reduce((a,r)=>a+r.size,0);
  async function inspect(){
    const store=await stores(),seen=new Set();
    for(const db of Object.values(store))for(const req of await db.keys())if(req.url.startsWith(base))seen.add(req.url);
    return seen;
  }
  async function refresh(){
    const seen=await inspect();
    if(!active()||task)return;
    const missing=arr=>arr.filter(x=>!seen.has(resolve(x.path)));
    const all=files(DATA.order);
    const done=DATA.order.filter(id=>!missing(files([id])).length).length;
    const present=[...engine,...all,...music].filter(x=>seen.has(resolve(x.path)));
    const other=[0,1,2].filter(i=>i!==Units.level).flatMap(i=>Object.values([fastUnits,fullUnits,liteUnits][i]).flat().map(x=>block(['fast','units','lite'][i],x)));
    other.push(...[staticFx,hdFx].flatMap(idx=>Object.values(idx).flat().map(row=>block('fx',row))));
    if(Units.level!==0)other.push(...Object.values(effectUnits).map(x=>block('effects',x)));
    const bytes=total([...new Map([...present,...other.filter(x=>seen.has(resolve(x.path)))].map(r=>[r.path,r])).values()]);
    const ready=!!navigator.serviceWorker.controller;
    $('storageSummary').textContent=(ready?'页面已就绪':installError?'页面安装失败':'页面安装中')+'　·　引擎 '+(engine.length-missing(engine).length)+' / '+engine.length+'　·　人格 '+done+' / '+DATA.order.length+'　·　音乐 '+(music.length-missing(music).length)+' / '+music.length;
    $('storageSize').textContent='已缓存资源约 '+mb(bytes)+'（各画质，不含页面）。'+(ready&&!missing([...engine,...all]).length?'当前画质可离线对战。':'补齐当前画质还需 '+mb(total(missing([...engine,...all])))+'。');
    $('storageMeter').max=total([...engine,...all]);$('storageMeter').value=$('storageMeter').max-total(missing([...engine,...all]));
    for(const b of body.querySelectorAll('[data-unit]')){
      const list=files([b.dataset.unit]),left=missing(list);
      b.textContent=nameOf(b.dataset.unit)+' · '+DATA.roster[b.dataset.unit].identity+'　'+(left.length?mb(total(left)):'✓');
      b.classList.toggle('cached',!left.length);
    }
    maybeUpdate();
  }
  async function verified(bytes,part){
    if(bytes.byteLength!==part.size)return false;
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')===part.hash;
  }
  async function download(parts){
    if(task)return;
    const job=task=new AbortController(),queue=[...parts];
    let done=0,bad=0;
    const goal=total(parts);
    $('storageMeter').max=goal;$('storageMeter').value=0;
    $('stopCache').hidden=false;
    body.querySelectorAll('button:not(#stopCache)').forEach(b=>b.disabled=true);
    try{
      await Desk.warm.stop();
      const store=await stores();
      async function worker(){
        while(queue.length&&!job.signal.aborted){
          const part=queue.shift(),db=store[part.type],url=resolve(part.path);
          try{
            const hit=await db.match(url);
            if(!hit||!await verified(await hit.arrayBuffer(),part)){
              const ctrl=new AbortController(),stop=()=>ctrl.abort();
              job.signal.addEventListener('abort',stop,{once:true});
              const timer=setTimeout(stop,45000);
              try{
                job.signal.throwIfAborted();
                const res=await fetch(url,{signal:ctrl.signal,cache:'reload',credentials:'omit'});
                if(res.status!==200)throw Error();
                const bytes=await res.arrayBuffer();
                if(!await verified(bytes,part))throw Error();
                await db.put(url,new Response(bytes,{headers:{'Content-Type':part.type==='music'?'audio/mpeg':'application/octet-stream'}}));
              }finally{clearTimeout(timer);job.signal.removeEventListener('abort',stop)}
            }
            done+=part.size;
          }catch{if(!job.signal.aborted)bad++}
          if(active()){
            $('storageMeter').value=done;
            report('校验及缓存中　'+mb(done)+' / '+mb(goal));
          }
        }
      }
      report('正在检查已缓存分块…');
      await Promise.all([worker(),worker(),worker()]);
      report(job.signal.aborted?'已停止，保留成功的分块。':bad?bad+' 个文件未完成，检查网络或剩余空间后重试。':'所选资源校验完成。');
    }catch{report('缓存不可用，请检查浏览器权限和剩余空间。')}
    finally{
      task=null;
      if(active()){
        $('stopCache').hidden=true;
        body.querySelectorAll('button').forEach(b=>b.disabled=false);
        refresh().catch(()=>report('无法读取缓存'));
      }
    }
  }
  async function clear(){
    if(task||!confirm('清理本游戏的引擎、人格和音乐缓存？保留页面、战绩和收藏。下次对战需联网重新下载。'))return;
    task=new AbortController();
    try{
      await Desk.warm.clear();
      if(boot)await boot;
      for(const db of Object.values(await stores())){
        for(const req of await db.keys())if(req.url.startsWith(base))await db.delete(req);
      }
      report('已清理。当前已在内存中的资源在刷新后释放。');
    }catch{report('缓存清理失败。')}
    finally{task=null;if(active())await refresh()}
  }
  $('desk').addEventListener('close',()=>task?.abort());
  $('cacheBtn').onclick=()=>{
    open('OFFLINE  /  STORAGE','离线资源');
    if(!available){put(body,'p','请使用支持离线缓存的浏览器打开 HTTPS 游戏网址。双击本地完整版无需另行安装。');return}
    put(body,'b','当前画质　'+['流畅画质','原画质','标准画质'][Units.level]);
    Desk.warm.monitor();
    put(body,'p','正在检查资源…').id='storageSummary';
    put(body,'progress').id='storageMeter';
    put(body,'p','').id='storageSize';
    const controls=put(body,'div','','cacheActions');
    button(controls,'缓存全部人格',()=>download([...engine,...files(DATA.order)]));
    button(controls,'缓存音乐 '+mb(total(music)),()=>download(music));
    const halt=button(body,'停止缓存',()=>task?.abort());halt.id='stopCache';halt.hidden=true;
    const details=put(body,'details');put(details,'summary','按人格缓存 · 含所需引擎和共享资源');
    const list=put(details,'div','','unitsList');
    for(const id of order)button(list,nameOf(id),()=>download([...engine,...files([id])])).dataset.unit=id;
    const actions=put(body,'div','','cacheActions');
    button(actions,'安装到设备',async()=>{
      if(!installPrompt)return report('在浏览器菜单选择安装应用，或在 Safari 分享菜单选择添加到主屏幕。若已安装，可直接从桌面打开。');
      const prompt=installPrompt;installPrompt=null;
      try{await prompt.prompt()}catch{report('请使用系统浏览器菜单安装。')}
    });
    button(actions,'检查更新',async()=>{
      try{
        if(!registration)return report('请联网重新打开页面。');
        if(registration.waiting){updating=true;registration.waiting.postMessage('activate');return}
        await registration.update();report(registration.installing?'正在下载新版本…':'当前没有可用更新。');maybeUpdate();
      }catch{report('无法检查更新，请确认网络连接。')}
    }).id='updates';
    button(actions,'清理缓存',clear);
    put(body,'p','切换画质后需缓存对应资源。仅下载缺失或损坏的分块。关闭此窗口会停止下载。浏览器可能自动释放缓存，离线出行前请先断网试开一局。');
    refresh().catch(()=>report('无法读取缓存。'));
  };
})();
