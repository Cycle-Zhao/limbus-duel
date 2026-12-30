'use strict';
const engineChunks={"pyodide.asm.wasm":[["673a9baa17b09664f62d278a8ffed0df3c5b1862b9e23d64b65cb065cdec42ac",524288],["c9188e35410ca2e91a8094bef5aaef1a2cc3549417f5b9fbc5da3a777c2d27a7",524288],["fd7c569438147aa7404fa5b9050e343a80c92dbbbcfccecd9e34669b1e6ffa99",524288],["da9c2ac73954fcba0fa7d3d0559dab3b400143ab3ff5e0e7262074be873a6f99",524288],["549057b942cd13d49755e3e4502728df2b82e0cb0f9558cfcef239cca4085cd2",524288],["ae30178583d263cf88ef82613ea1301c32c2410beb26a4d8911c7cf16da5334a",198170]],"python_stdlib.zip":[["8d6036ad2c66db2c4e42ab31822bade8ff6868c6866a1cd0af850a2bb2150c87",524288],["d90a3e57975578c97fcdfe1a5a15d08798fcdb4ba3b7f4c5e5cfb82c0cd3e7fc",524288],["873da86dc9594cb9710f21ac99799c53c1b9b9496c8105c54247f4c762ff298d",524288],["bf544ff89f3642966c42a69ff0425131f987ac4c20bb5b7371b0a04e9bec5895",524288],["6cdf37e2b415b420acf26c82507fd5ab57137cc2dc4c2ba1d83a4308ea1329bf",1566]],"pyodide-lock.json":[["090d1067de452d40a97d7b7fe2cfa1dc39ce1efd5f42077281903218765d50fd",29001]],"pyodide.asm.js":[["ae35a6ef74ad4897ad35ebf918a6a4a769dd1d126b22396eecc8ed174446bbc4",222016]],"loader.js":[["277d317bf8e7d2ed65eb0927a2ea4a1f585efbdebbe84be62c58e67cdc055a29",7054]],"pygame_ce-2.5.6.dev2-cp313-cp313-pyodide_2025_0_wasm32.whl":[["63057442739f30fad6d5c655734eef66d1f4155ca4850d6249b07db95419421f",524288],["7988bd59e06f49ea0f258227c2f075e3dab2dcf2b1184177d73015269f2e492c",524288],["973bc5c0b9c1dcf1c26fb74b8e185c2fbebfab01e5cb990259c6ef8223223585",524288],["62e0824d6d07598f911ecd44a0205c71bf21b55c436d619ede283805105f26e3",5243]],"bridge.js":[["80824fe7cf3f57c1d46eb61ea1d2d9e218f866d78f20d1464cf9fb8d4d7aca2d",6062]],"engine.js":[["9b295c9899140b64b70d800547e22bddf7fb8cb7913ec553216d4ed2af24c767",350870]]};
const repairBlocks={"pyodide.asm.wasm": "7b361c488a8d650535b497f541f791ccc0b96a51f4245b7e3565cf7381ef7c9d", "python_stdlib.zip": "200cadb22c9ac89226ace58c812e70535a66b566e590f5b027b15b818b14b32d", "pygame_ce-2.5.6.dev2-cp313-cp313-pyodide_2025_0_wasm32.whl": "1992e899ada91227ee53733ac1fd417c47e2a7ebfc4f14b15849d25497262498"};
// Some mobile WebViews expose AbortSignal without throwIfAborted.
function checkLoadAbort(signal){
  if(signal?.aborted)throw signal.reason||new DOMException('Cancelled','AbortError');
}
// Download only the current engine. A failed connection costs at most one block per worker.
async function downloadEngine(report){
  let cache;
  try{cache=await window.caches?.open('limbus-engine-v1')}catch{}
  const queue=Object.values(engineChunks).flat(), total=queue.reduce((s,p)=>s+p[1],0);
  const blocks=new Map();
  let done=0;
  const update=label=>report(label,done,total);
  update('下载引擎');
  // Mirrors serve immutable copies. The local manifest authenticates every block.
  const revision='33d8d26ff2ca4db461e7a5201b05a007e540ac30';
  const originOnly=new Set([
    ...engineChunks['bridge.js'],...engineChunks['engine.js'],
    ...fullUnits.rodion_thumb,...liteUnits.rodion_thumb,...fastUnits.rodion_thumb,effectUnits.rodion_thumb,
    ...fullUnits.gregor_dawn,...liteUnits.gregor_dawn,...fastUnits.gregor_dawn,effectUnits.gregor_dawn
  ].map(([hash])=>hash));
  const routes=[{name:'原站',base:new URL('./',location.href).href}];
  if(location.hostname==='cycle-zhao.github.io'&&location.pathname.startsWith('/limbus-duel/')){
    for(const name of ['Gcore','Fastly']){
      routes.push({name,base:'https://'+name.toLowerCase()+'.jsdelivr.net/gh/Cycle-Zhao/limbus-duel@'+revision+'/'});
    }
  }
  for(const route of routes)Object.assign(route,{rate:0,active:0,tried:false,until:0});
  // Keep the proxy out of normal route selection and speed races.
  const backup={name:'GH-Proxy',rate:0,active:0,until:0,
    base:'https://gh-proxy.com/https://raw.githubusercontent.com/Cycle-Zhao/limbus-duel/'+revision+'/'};
  const progress=new Map();
  function showRoute(label){
    report(label,done+[...progress.values()].reduce((a,b)=>a+b,0),total);
  }
  async function verified(bytes,key){
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')===key;
  }
  function best(used){
    const available=routes.filter(r=>!used.has(r));
    const score=r=>r.until>Date.now()?-1:!r.tried?Infinity:(r.rate||50000)/(1+r.active);
    return available.sort((a,b)=>score(b)-score(a))[0];
  }
  // Probe with different real blocks. Only race a second copy if the first stalls or lags.
  async function fetchBlock(key,size,partial,folder='chunks/',signal){
    const engine=folder==='chunks/';
    const used=new Set(),pending=new Set();
    let closed=false;
    async function attempt(route){
      const controller=new AbortController();
      pending.add(controller);used.add(route);route.tried=true;route.active++;
      const limit=route===backup?setTimeout(()=>controller.abort(),22000):null;
      let timer,offset=0;
      const start=performance.now(),bytes=new Uint8Array(size);
      const refresh=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),route===backup?18000:9000)};
      try{
        refresh();
        const base=route.base;
        const res=await fetch(base+folder+key+'.bin',{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
        if(!res.ok)throw Error('HTTP '+res.status);
        const reader=res.body.getReader();
        for(;;){
          const part=await reader.read();
          if(closed)throw Error('已切换线路');
          if(part.done)break;
          bytes.set(part.value,offset);offset+=part.value.length;refresh();
          if(engine&&offset>(progress.get(key)||0)){
            progress.set(key,offset);
            showRoute('下载引擎 · '+route.name);
          }
        }
        if(offset!==size||!await verified(bytes,key))throw Error('引擎分块校验失败');
        const speed=size*1000/Math.max(1,performance.now()-start);
        route.rate=route.rate?route.rate*.4+speed*.6:speed;
        window.Signals?.route(route.name,true);
        return {bytes,route};
      }catch(e){
        if(!closed&&!signal?.aborted){
          window.Signals?.route(route.name,false);
          route.until=Date.now()+20000;
          if(route===routes[0]&&offset<size)partial.data=bytes.subarray(0,offset);
        }
        throw e;
      }finally{
        clearTimeout(limit);clearTimeout(timer);pending.delete(controller);controller.abort();route.active--;
      }
    }
    const cancel=()=>{for(const ctrl of pending)ctrl.abort()};
    checkLoadAbort(signal);
    signal?.addEventListener('abort',cancel,{once:true});
    let hedge;
    try{
      if(originOnly.has(key))return await attempt(routes[0]);
      const first=best(used);
      const primary=attempt(first);
      if(routes.length===1)return await primary;
      const alternate=new Promise((resolve,reject)=>{
        function launch(){
          clearTimeout(hedge);
          if(signal?.aborted)return reject(signal.reason);
          if(closed||used.size>1)return;
          const next=best(used);
          if(next.until>Date.now()&&first.until<=Date.now())return reject(Error('备用线路冷却中'));
          if(engine)showRoute('切换线路 · '+next.name);
          attempt(next).then(resolve,reject);
        }
        hedge=setTimeout(launch,engine?4500:1800);
        primary.catch(launch);
      });
      try{return await Promise.any([primary,alternate])}
      catch(e){
        const last=best(used);
        checkLoadAbort(signal);
        if(last&&last.until<=Date.now())try{return await attempt(last)}
        catch{checkLoadAbort(signal)}
        if(backup.until>Date.now()||backup.active>=2)throw e;
        if(engine)showRoute('备用线路 · '+backup.name);
        try{return await attempt(backup)}
        catch{
          checkLoadAbort(signal);
          if(engine)showRoute('回退原站');
          return await attempt(routes[0]);
        }
      }
    }finally{
      closed=true;clearTimeout(hedge);
      for(const controller of pending)controller.abort();
      signal?.removeEventListener('abort',cancel);
      if(engine)progress.delete(key);
    }
  }
  if(routes.length>1)window.fetchUnitBlock=(folder,key,size,signal)=>fetchBlock(key,size,{},folder,signal).then(r=>r.bytes);
  async function worker(){
    while(queue.length){
      const [key,size]=queue.shift(), url=new URL('chunks/'+key+'.bin',location.href);
      const cached=cache&&await cache.match(url).then(r=>r?.arrayBuffer()).catch(()=>null);
      if(cached?.byteLength===size&&await verified(cached,key)){
        blocks.set(key,new Uint8Array(cached));done+=size;showRoute('读取缓存');continue;
      }
      const partial={};
      try{
        const result=await fetchBlock(key,size,partial);
        blocks.set(key,result.bytes);done+=size;showRoute('下载引擎 · '+result.route.name);
        if(cache)await cache.put(url,new Response(result.bytes)).catch(()=>{});
        continue;
      }catch{showRoute('小文件补载')}
      const bytes=new Uint8Array(size);
      let offset=partial.data?.length||0;
      if(offset)bytes.set(partial.data);
      for(let attempt=1;attempt<3;attempt++){
        const controller=new AbortController();
        let timer;
        const watchdog=()=>{
          clearTimeout(timer);
          timer=setTimeout(()=>controller.abort(),12000);
        };
        try{
          watchdog();
          // Reuse complete ranges after a broken connection.
          offset=offset>=size?0:Math.floor(offset/65536)*65536;
          if(attempt===1){
            while(offset<size){
              const part=await fetch('rescue/'+key+'-'+(offset/65536)+'.dat',{signal:controller.signal});
              if(!part.ok)throw Error('HTTP '+part.status);
              const piece=new Uint8Array(await part.arrayBuffer());
              if(piece.length!==Math.min(65536,size-offset))throw Error('小文件不完整');
              bytes.set(piece,offset);offset+=piece.length;
              watchdog();
            }
          }
          while(offset<size){
            const end=attempt?Math.min(size,offset+131072):size;
            const headers=attempt?{Range:'bytes='+offset+'-'+(end-1)}:{};
            const res=await fetch(url,{headers,signal:controller.signal,cache:attempt?'reload':'default'});
            if(!res.ok)throw Error('HTTP '+res.status);
            if(res.status===200)offset=0;
            const before=offset,reader=res.body.getReader();
            for(;;){
              const part=await reader.read();
              if(part.done)break;
              watchdog();
              bytes.set(part.value,offset);offset+=part.value.length;
            }
            if(offset===before||offset!==(res.status===200?size:end))throw Error('下载不完整');
          }
          const hash=await crypto.subtle.digest('SHA-256',bytes);
          if(offset!==size||Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==key)
            throw Error('分块校验失败');
          window.Signals?.route(attempt===1?'小块':'分段',true);
          blocks.set(key,bytes);done+=size;
          showRoute('下载引擎 · 原站');
          if(cache)await cache.put(url,new Response(bytes)).catch(()=>{});
          break;
        }catch(e){
          controller.abort();
          window.Signals?.route(attempt===1?'小块':'分段',false);
          if(attempt===2){console.warn('分块失败',key,e);break}
          update('补下第 '+(Object.values(engineChunks).flat().findIndex(p=>p[0]===key)+1)+' 块 · '+(attempt+1)+'/2');
          await new Promise(r=>setTimeout(r,500*(attempt+1)));
        }finally{clearTimeout(timer)}
      }
    }
  }
  await Promise.all(Array.from({length:4},worker));
  const files=new Map();
  for(const [name,parts] of Object.entries(engineChunks)){
    const label=name.startsWith('pygame')?'pygame':name;
    const missing=parts.filter(([key])=>!blocks.has(key));
    if(missing.length===1&&repairBlocks[name]){
      const [key,size]=missing[0],controller=new AbortController();
      report('恢复 '+label);
      const timer=setTimeout(()=>controller.abort(),15000);
      try{
        const res=await fetch('repair-'+repairBlocks[name]+'.bin',{signal:controller.signal});
        if(!res.ok)throw Error('HTTP '+res.status);
        const parity=new Uint8Array(await res.arrayBuffer());
        if(parity.length!==524288)throw Error('恢复数据不完整');
        for(const [other] of parts){
          if(other===key)continue;
          const data=blocks.get(other);
          for(let i=0;i<data.length;i++)parity[i]^=data[i];
        }
        const bytes=parity.slice(0,size);
        const hash=await crypto.subtle.digest('SHA-256',bytes);
        if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==key)throw Error('恢复校验失败');
        blocks.set(key,bytes);
        if(cache)await cache.put(new URL('chunks/'+key+'.bin',location.href),new Response(bytes)).catch(()=>{});
      }catch(e){console.warn('恢复失败',name,e)}
      finally{clearTimeout(timer)}
    }
    if(parts.every(([key])=>blocks.has(key))){
      try{
        const stream=new Blob(parts.map(([key])=>blocks.get(key))).stream().pipeThrough(new DecompressionStream('gzip'));
        files.set(name,new Uint8Array(await new Response(stream).arrayBuffer()));
        continue;
      }catch(e){console.warn('解压失败',name,e)}
    }
    // Only fetch the original for this file. Do not restart the other downloads.
    const path=name==='engine.js'?'packs/':name==='bridge.js'?'':'runtime/';
    const ctrl=new AbortController();
    let received=0,last=Date.now();
    const show=()=>report('补载 '+label+' · '+(received/1e6).toFixed(2)+' MB');
    show();
    const timer=setInterval(()=>{
      if(Date.now()-last>15000)ctrl.abort();
      else show();
    },1000);
    try{
      const res=await fetch(path+name,{signal:ctrl.signal});
      if(!res.ok)throw Error('HTTP '+res.status);
      const reader=res.body.getReader(), pieces=[];
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        pieces.push(value);received+=value.length;last=Date.now();
      }
      if(!received)throw Error('空文件');
      files.set(name,new Uint8Array(await new Blob(pieces).arrayBuffer()));
    }catch(e){
      throw Error(label+' '+(ctrl.signal.aborted?'连接超时':e.message)+'，已保留成功缓存的分块');
    }finally{clearInterval(timer);ctrl.abort()}
  }
  report('启动引擎');
  return files;
}
