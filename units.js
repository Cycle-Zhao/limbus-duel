let unitIndex=fullUnits;
// One queue shared by speculative selection and actual battle requests.
const Units=(()=>{
  const enabled=location.protocol!=='file:'&&window.isSecureContext&&!!window.DecompressionStream;
  const levels=[fastUnits,fullUnits,liteUnits];
  let level=enabled?2:1;
  try{
    const saved=localStorage.getItem('limbus-quality-v5');
    if(enabled&&['0','1','2'].includes(saved))level=Number(saved);
  }catch{}
  unitIndex=levels[level];
  let override=null;
  try{
    const value=localStorage.getItem('limbus-fx-v1');
    if(enabled&&(value==='1'||value==='0'))override=value==='1';
  }catch{}
  const defaultFx=q=>override??(q===1);
  let hd=defaultFx(level);
  function toggleFx(){
    override=!hd;
    try{localStorage.setItem('limbus-fx-v1',override?'1':'0')}catch{}
    use(level,override);
  }
  function extras(id){
    if(level===1)return [];
    return [...(staticFx[id]||[]),...(hd?hdFx[id]||[]:[])];
  }
  const cache=(async()=>{
    try{return enabled?await window.caches?.open('limbus-units-v1'):null}catch{return null}
  })();
  const jobs=new Map(),waiting=[];
  let running=0,timer;
  const total=id=>unitIndex[id].concat(extras(id)).reduce((a,p)=>a+p[1],0);
  function pump(){
    while(running<4&&waiting.length){
      const task=waiting.shift();
      running++;
      task.run().then(task.resolve,task.reject).finally(()=>{running--;pump()});
    }
  }
  async function read(job,[hash,size],folder=job.folder){
    const url=new URL(folder+hash+'.bin',location.href),store=await cache;
    let error,whole=false;
    if(job.cancelled)throw Error('已停止');
    const bytes=new Uint8Array(size);
    let offset=0;
    const optional=folder==='fx/'&&!job.background;
    for(let attempt=0;attempt<(optional?1:3);attempt++){
      const stop=new AbortController();
      job.controllers?.add(stop);
      let clock,direct=null;
      const reset=()=>{clearTimeout(clock);clock=setTimeout(()=>stop.abort(),optional?4500:15000)};
      try{
        // A restrictive proxy can reject both Range and rescue files.
        // Give the last request a fresh full response in that case.
        if(attempt===2&&whole){
          await new Promise(resolve=>setTimeout(resolve,350));
          if(job.cancelled)throw Error('已停止');
          offset=0;
        }
        reset();
        const hit=!attempt&&store&&await store.match(url).catch(()=>null);
        if(job.cancelled)throw Error('已停止');
        // Reuse complete ranges after a broken connection.
        offset=offset>=size?0:Math.floor(offset/65536)*65536;
        if(!hit&&!attempt&&folder!=='fx/'&&window.fetchUnitBlock){
          clearTimeout(clock);
          bytes.set(await window.fetchUnitBlock(folder,hash,size,stop.signal));
          offset=size;
        }
        if(attempt===1&&folder==='fast/'){
            direct='小块';
            while(offset<size){
              const part=await fetch('rescue/'+hash+'-'+(offset/65536)+'.dat',{signal:stop.signal});
              if(!part.ok)throw Error('HTTP '+part.status);
              const piece=new Uint8Array(await part.arrayBuffer());
              if(piece.length!==Math.min(65536,size-offset))throw Error('小文件不完整');
              bytes.set(piece,offset);offset+=piece.length;
              reset();
            }
          }
        while(offset<size){
          const partial=attempt&&!(attempt===2&&whole);
          const end=partial?Math.min(offset+131072,size):size;
          const headers=partial?{Range:'bytes='+offset+'-'+(end-1)}:{};
          if(!hit)direct=partial?'分段':'原站';
          const res=hit||await fetch(url,{signal:stop.signal,headers,cache:attempt?'reload':'default'});
          if(!res.ok)throw Error('HTTP '+res.status);
          if(res.status===200)offset=0;
          if(!res.body?.getReader){
            const part=new Uint8Array(await res.arrayBuffer());
            bytes.set(part,offset);offset+=part.length;
          }else{
            const reader=res.body.getReader();
            for(;;){
              const part=await reader.read();
              if(part.done)break;
              reset();bytes.set(part.value,offset);offset+=part.value.length;
            }
          }
          if(offset!==(res.status===200?size:end))throw Error('文件不完整');
        }
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==hash)throw Error('校验失败');
        if(direct)window.Signals?.route(direct,true);
        job.done+=size;
        if(job.cancelled)throw Error('已停止');
        if(store&&!hit){
          const write=store.put(url,new Response(bytes));
          if(job.background)await write;else await write.catch(()=>{});
        }
        return bytes;
      }catch(e){
        error=e;
        if(attempt===1)whole=!offset||offset>=size||e.name!=='AbortError';
        stop.abort();
        if(job.cancelled||e.name==='QuotaExceededError')throw e;
        if(direct)window.Signals?.route(direct,false);
      }
      finally{clearTimeout(clock);job.controllers?.delete(stop)}
    }
    throw Object.assign(Error('资源下载失败 '+hash.slice(0,7)+' '+error.message),{cause:error});
  }
  // Use the same URLs, integrity validation and cache as normal scene loads.
  async function cachePlan(groups){
    const store=await cache;
    if(!store)throw Error('缓存不可用');
    const present=new Set((await store.keys()).map(req=>req.url));
    return [[liteUnits,'lite/'],[fullUnits,'units/'],[hdFx,'fx/']].map(([index,folder])=>{
      const unique=new Map(groups.flatMap(id=>index[id]||[]));
      const parts=[...unique].filter(([h])=>!present.has(new URL(folder+h+'.bin',location.href).href));
      return {folder,parts,left:parts.reduce((sum,p)=>sum+p[1],0)};
    });
  }
  async function cachePart(folder,part,signal){
    const job={folder,background:true,done:0,controllers:new Set()};
    const stop=()=>{job.cancelled=true;for(const ctrl of job.controllers)ctrl.abort()};
    checkLoadAbort(signal);
    signal.addEventListener('abort',stop,{once:true});
    try{await read(job,part)}finally{signal.removeEventListener('abort',stop)}
  }
  function schedule(id){
    if(jobs.has(id))return jobs.get(id);
    const job={id,controllers:new Set(),done:0,folder:level===0?'fast/':level===2?'lite/':'units/'};
    jobs.set(id,job);
    const enqueue=(part,folder)=>new Promise((resolve,reject)=>{
      waiting.push({job,resolve,reject,run:()=>read(job,part,folder)});
    });
    const base=Promise.all(unitIndex[id].map(part=>enqueue(part,job.folder)));
    // A failed optional overlay must never prevent the base scene from loading.
    const overlay=parts=>Promise.all(parts.map(part=>enqueue(part,'fx/'))).catch(()=>[]);
    const icons=overlay(level===1?[]:staticFx[id]||[]);
    const detail=overlay(level!==1&&hd?hdFx[id]||[]:[]);
    job.promise=Promise.all([base,icons,detail]).then(([a,b,c])=>a.concat(b,c)).catch(error=>{
      if(jobs.get(id)===job)jobs.delete(id);
      stopJob(job);
      return {error};
    });
    pump();
    return job;
  }
  function stopJob(job){
    job.cancelled=true;
    for(const ctrl of job.controllers)ctrl.abort();
    for(let i=waiting.length-1;i>=0;i--){
      if(waiting[i].job===job)waiting.splice(i,1)[0].reject(Error('阵容已变更'));
    }
  }
  function select(ids){
    const keep=new Set(ids);
    for(const [id,job] of jobs)if(!keep.has(id)){
      stopJob(job);
      jobs.delete(id);
    }
    for(const [id,job] of effects)if(!keep.has(id)){
      stopJob(job);
      effects.delete(id);
    }
    for(const id of keep)if(!Engine.packs.has(id))schedule(id);
  }
  function preview(ids){
    clearTimeout(timer);
    if(enabled)timer=setTimeout(()=>{select(ids);loadAudio(ids)},180);
  }
  async function prepare(ids,report){
    clearTimeout(timer);
    if(!enabled)return;
    select(ids);
    const sounds=loadAudio(ids);
    const active=ids.filter(id=>!Engine.packs.has(id)).map(schedule);
    if(!active.length)return waitAudio(sounds,report);
    const size=active.reduce((a,j)=>a+total(j.id),0);
    const update=()=>report('bytes',active.reduce((a,j)=>a+j.done,0),size);
    update();
    const interval=setInterval(update,150);
    try{
      await Promise.all(active.map(async job=>{
        const result=await job.promise;
        if(result.error)throw Object.assign(Error((DATA.roster[job.id]?.name||'公共资源')+' '+result.error.message),{cause:result.error});
      }));
    }finally{clearInterval(interval)}
    await waitAudio(sounds,report);
  }
  async function unpack(id){
    if(!enabled)return readPack(id);
    const job=schedule(id),quality=level;
    const parts=await job.promise;
    if(parts.error)throw parts.error;
    const chunks=await Promise.all(parts.map(part=>new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
    // The records can straddle compressed blocks. Keep just one joined copy.
    const buffer=chunks.length===1?chunks[0]:new ArrayBuffer(chunks.reduce((sum,b)=>sum+b.byteLength,0));
    if(chunks.length>1){
      const bytes=new Uint8Array(buffer);
      let at=0;
      for(const part of chunks){bytes.set(new Uint8Array(part),at);at+=part.byteLength}
    }
    chunks.length=0;
    const view=new DataView(buffer);
    const decoder=new TextDecoder(),records=new Map();
    for(let offset=0;offset<buffer.byteLength;){
      const n=view.getUint16(offset,true),length=view.getUint32(offset+2,true);
      offset+=6;
      const name=decoder.decode(new Uint8Array(buffer,offset,n));
      offset+=n;
      // Keep the simulation's alpha masks separate from optional display textures.
      const mask=records.has(name)&&/gregor_priest_fx_|sinclair_wax_fx|donquixote_index_标记/.test(name);
      records.set(mask?name+'.display.png':name,/\.(wav|ogg)$/i.test(name)?new Uint8Array(buffer.slice(offset,offset+length)):new Uint8Array(buffer,offset,length));
      offset+=length;
    }
    const entries=[...records];
    if(quality!==1){
      // Restore the exact original canvas bounds before pygame reads its anchors.
      let cursor=0;
      async function restore(){
        while(cursor<entries.length){
          if(job.cancelled)return;
          const row=entries[cursor++],bytes=row[1];
          if(!row[0].endsWith('.png')||bytes.length<12||new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0)!==0x4c513031)continue;
          const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
          const img=await createImageBitmap(new Blob([bytes.subarray(12)],{type:'image/webp'}));
          row[1]={img,w:header.getUint32(4,true),h:header.getUint32(8,true)};
        }
      }
      const results=await Promise.allSettled([restore(),restore(),restore()]);
      const failed=results.find(r=>r.status==='rejected');
      if(failed||job.cancelled){
        if(jobs.get(id)===job)jobs.delete(id);
        for(const [,data] of entries)data.img?.close();
        throw failed?.reason||Error('阵容已变更');
      }
    }
    if(jobs.get(id)===job)jobs.delete(id);
    return entries;
  }
  let preferred=level;
  function use(next,detail=defaultFx(next)){
    if(level===next&&hd===detail)return;
    hd=detail;
    clearTimeout(timer);
    select([]);
    for(const paths of Engine.packs.values())for(const name of paths){
      Engine.drop(name);
    }
    Engine.packs.clear();
    level=next;
    unitIndex=levels[level];
  }
  function toggle(){
    preferred=(preferred+1)%levels.length;
    use(preferred);
    try{localStorage.setItem('limbus-quality-v5',String(level))}catch{}
  }
  const effects=new Map();
  function loadAudio(ids){
    if(level!==0||!AudioBus.ctx||AudioBus.muted)return [];
    return ids.filter(id=>effectUnits[id]).map(id=>{
      if(effects.has(id))return effects.get(id).promise;
      const job={folder:'effects/',controllers:new Set(),done:0};
      effects.set(id,job);
      job.promise=(async()=>{
        const bytes=await read(job,effectUnits[id]);
        const view=new DataView(bytes.buffer),decode=new TextDecoder();
        const clips=[];
        for(let pos=0;pos<bytes.length;){
          const n=view.getUint16(pos,true),size=view.getUint32(pos+2,true);
          pos+=6;
          const name=decode.decode(bytes.subarray(pos,pos+n));pos+=n;
          if(!AudioBus.buffers.has(name))clips.push(AudioBus.sound(name,bytes.slice(pos,pos+size),()=>!job.cancelled));
          pos+=size;
        }
        await Promise.all(clips);
      })().catch(e=>{
        if(!job.cancelled){effects.delete(id);console.warn('音效下载失败',id,e)}
      });
      return job.promise;
    });
  }
  async function waitAudio(sounds,report){
    if(!sounds.length)return;
    report('audio');
    let timer;
    try{await Promise.race([Promise.all(sounds),new Promise(r=>timer=setTimeout(r,3000))])}
    finally{clearTimeout(timer)}
  }
  return {use,extras,defaultFx,toggleFx,get hd(){return hd},get preferred(){return preferred},get foreground(){return running>0||waiting.length>0},cachePlan,cachePart,cancel(){clearTimeout(timer);if(enabled)select([])},preview,prepare,unpack,enabled,toggle,loadAudio,get low(){return level===2},get level(){return level}};
})();

