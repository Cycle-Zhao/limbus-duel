let unitIndex=fullUnits;
// One queue shared by speculative selection and actual battle requests.
const Units=(()=>{
  const enabled=location.protocol!=='file:'&&window.isSecureContext&&!!window.DecompressionStream;
  const levels=[fastUnits,fullUnits,liteUnits];
  let level=enabled?0:1;
  try{
    const saved=localStorage.getItem('limbus-quality-v5');
    if(enabled&&['0','1','2'].includes(saved))level=Number(saved);
  }catch{}
  unitIndex=levels[level];
  const cache=enabled&&window.caches?caches.open('limbus-units-v1').catch(()=>null):null;
  const jobs=new Map(),waiting=[];
  let running=0,timer;
  const total=id=>unitIndex[id].reduce((a,p)=>a+p[1],0);
  function pump(){
    while(running<4&&waiting.length){
      const task=waiting.shift();
      running++;
      task.run().then(task.resolve,task.reject).finally(()=>{running--;pump()});
    }
  }
  async function read(job,[hash,size]){
    const url=new URL(job.folder+hash+'.bin',location.href),store=await cache;
    let error;
    const bytes=new Uint8Array(size);
    let offset=0;
    for(let attempt=0;attempt<3;attempt++){
      const stop=new AbortController();
      job.controllers?.add(stop);
      let clock;
      const reset=()=>{clearTimeout(clock);clock=setTimeout(()=>stop.abort(),15000)};
      try{
        reset();
        const hit=!attempt&&store&&await store.match(url).catch(()=>null);
        // Reuse complete ranges after a broken connection.
        offset=offset>=size?0:Math.floor(offset/65536)*65536;
        if(attempt===1&&job.folder==='fast/'){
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
          const end=attempt?Math.min(offset+131072,size):size;
          const headers=attempt?{Range:'bytes='+offset+'-'+(end-1)}:{};
          const res=hit||await fetch(url,{signal:stop.signal,headers,cache:attempt?'reload':'default'});
          if(!res.ok)throw Error('HTTP '+res.status);
          if(res.status===200)offset=0;
          const reader=res.body.getReader();
          for(;;){
            const part=await reader.read();
            if(part.done)break;
            reset();bytes.set(part.value,offset);offset+=part.value.length;
          }
          if(offset!==(res.status===200?size:end))throw Error('文件不完整');
        }
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==hash)throw Error('校验失败');
        job.done+=size;
        if(store&&!hit)await store.put(url,new Response(bytes)).catch(()=>{});
        return bytes;
      }catch(e){error=e;stop.abort();if(job.controllers&&job!==audioJob)throw e}
      finally{clearTimeout(clock);job.controllers?.delete(stop)}
    }
    throw Error('资源下载失败 '+hash.slice(0,7)+' '+error.message);
  }
  function schedule(id){
    if(jobs.has(id))return jobs.get(id);
    const job={id,done:0,folder:['fast/','units/','lite/'][level]};
    jobs.set(id,job);
    job.promise=Promise.all(unitIndex[id].map(part=>new Promise((resolve,reject)=>{
      waiting.push({job,resolve,reject,run:()=>read(job,part)});
    }))).catch(error=>{
      if(jobs.get(id)===job)jobs.delete(id);
      return {error};
    });
    pump();
    return job;
  }
  function select(ids){
    const keep=new Set(ids);
    for(const id of jobs.keys())if(!keep.has(id))jobs.delete(id);
    for(let i=waiting.length-1;i>=0;i--){
      const task=waiting[i];
      if(jobs.get(task.job.id)!==task.job){
        waiting.splice(i,1);task.reject(Error('阵容已变更'));
      }
    }
    for(const id of keep)if(!Engine.packs.has(id))schedule(id);
  }
  function preview(ids){
    clearTimeout(timer);
    if(enabled)timer=setTimeout(()=>select(ids),280);
  }
  async function prepare(ids,report){
    clearTimeout(timer);
    if(!enabled)return;
    select(ids);
    const active=ids.filter(id=>!Engine.packs.has(id)).map(schedule);
    if(!active.length)return;
    const size=active.reduce((a,j)=>a+total(j.id),0);
    const update=()=>report('bytes',active.reduce((a,j)=>a+j.done,0),size);
    update();
    const interval=setInterval(update,150);
    try{
      await Promise.all(active.map(async job=>{
        const result=await job.promise;
        if(result.error)throw Error((DATA.roster[job.id]?.name||'公共资源')+' '+result.error.message);
      }));
    }finally{clearInterval(interval)}
  }
  async function unpack(id){
    if(!enabled)return readPack(id);
    const parts=await schedule(id).promise;
    if(parts.error)throw parts.error;
    const chunks=await Promise.all(parts.map(part=>new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
    const buffer=await new Blob(chunks).arrayBuffer(),view=new DataView(buffer);
    const decoder=new TextDecoder(),entries=[];
    for(let offset=0;offset<buffer.byteLength;){
      const n=view.getUint16(offset,true),length=view.getUint32(offset+2,true);
      offset+=6;
      const name=decoder.decode(new Uint8Array(buffer,offset,n));
      offset+=n;
      entries.push([name,new Uint8Array(buffer.slice(offset,offset+length))]);
      offset+=length;
    }
    jobs.delete(id);
    if(level!==1){
      // Restore the exact original canvas bounds before pygame reads its anchors.
      let cursor=0;
      async function restore(){
        while(cursor<entries.length){
          const row=entries[cursor++],bytes=row[1];
          if(!row[0].endsWith('.png')||bytes.length<12||new DataView(bytes.buffer).getUint32(0)!==0x4c513031)continue;
          const header=new DataView(bytes.buffer);
          const canvas=new OffscreenCanvas(header.getUint32(4,true),header.getUint32(8,true));
          const img=await createImageBitmap(new Blob([bytes.subarray(12)],{type:'image/webp'}));
          canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
          img.close();
          row[1]=new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer());
        }
      }
      await Promise.all([restore(),restore(),restore()]);
    }
    return entries;
  }
  function toggle(){
    clearTimeout(timer);
    select([]);
    for(const paths of Engine.packs.values())for(const name of paths){
      Engine.py.FS.unlink(name);AudioBus.buffers.delete(name);
    }
    Engine.packs.clear();
    level=(level+1)%levels.length;
    unitIndex=levels[level];
    try{localStorage.setItem('limbus-quality-v5',String(level))}catch{}
  }
  // Only fetch blocks containing sounds. A failed sound never interrupts a match.
  let audioJob;
  function stopAudio(){
    if(audioJob)for(const ctrl of audioJob.controllers)ctrl.abort();
    audioJob=null;
  }
  async function streamAudio(ids){
    stopAudio();
    if(level!==0||!AudioBus.ctx||AudioBus.muted)return;
    const job=audioJob={folder:'lite/',done:0,controllers:new Set()};
    const stride=524288;
    for(const id of ids){
      const blocks=new Map();
      for(const [name,start,size] of soundRanges[id]){
        if(job!==audioJob)return;
        if(AudioBus.buffers.has(name))continue;
        try{
          const bytes=new Uint8Array(size);
          for(let pos=start;pos<start+size;){
            const i=Math.floor(pos/stride);
            if(!blocks.has(i)){
              blocks.clear();
              const compressed=await read(job,liteUnits[id][i]);
              const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
              blocks.set(i,new Uint8Array(await new Response(stream).arrayBuffer()));
            }
            if(job!==audioJob)return;
            const slice=blocks.get(i).subarray(pos%stride,pos%stride+start+size-pos);
            if(!slice.length)throw Error('音效数据不完整');
            bytes.set(slice,pos-start);pos+=slice.length;
          }
          await AudioBus.sound(name,bytes,()=>job===audioJob);
        }catch(e){if(job===audioJob)console.warn('跳过剩余音效',id,e);break}
      }
    }
  }
  return {preview,prepare,unpack,enabled,toggle,streamAudio,stopAudio,get low(){return level===2},get level(){return level}};
})();
