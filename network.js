'use strict';
const engineChunks={"pyodide.asm.wasm":[["673a9baa17b09664f62d278a8ffed0df3c5b1862b9e23d64b65cb065cdec42ac",524288],["c9188e35410ca2e91a8094bef5aaef1a2cc3549417f5b9fbc5da3a777c2d27a7",524288],["fd7c569438147aa7404fa5b9050e343a80c92dbbbcfccecd9e34669b1e6ffa99",524288],["da9c2ac73954fcba0fa7d3d0559dab3b400143ab3ff5e0e7262074be873a6f99",524288],["549057b942cd13d49755e3e4502728df2b82e0cb0f9558cfcef239cca4085cd2",524288],["ae30178583d263cf88ef82613ea1301c32c2410beb26a4d8911c7cf16da5334a",198170]],"python_stdlib.zip":[["8d6036ad2c66db2c4e42ab31822bade8ff6868c6866a1cd0af850a2bb2150c87",524288],["d90a3e57975578c97fcdfe1a5a15d08798fcdb4ba3b7f4c5e5cfb82c0cd3e7fc",524288],["873da86dc9594cb9710f21ac99799c53c1b9b9496c8105c54247f4c762ff298d",524288],["bf544ff89f3642966c42a69ff0425131f987ac4c20bb5b7371b0a04e9bec5895",524288],["6cdf37e2b415b420acf26c82507fd5ab57137cc2dc4c2ba1d83a4308ea1329bf",1566]],"pyodide-lock.json":[["090d1067de452d40a97d7b7fe2cfa1dc39ce1efd5f42077281903218765d50fd",29001]],"pyodide.asm.js":[["ae35a6ef74ad4897ad35ebf918a6a4a769dd1d126b22396eecc8ed174446bbc4",222016]],"loader.js":[["277d317bf8e7d2ed65eb0927a2ea4a1f585efbdebbe84be62c58e67cdc055a29",7054]],"pygame_ce-2.5.6.dev2-cp313-cp313-pyodide_2025_0_wasm32.whl":[["63057442739f30fad6d5c655734eef66d1f4155ca4850d6249b07db95419421f",524288],["7988bd59e06f49ea0f258227c2f075e3dab2dcf2b1184177d73015269f2e492c",524288],["973bc5c0b9c1dcf1c26fb74b8e185c2fbebfab01e5cb990259c6ef8223223585",524288],["62e0824d6d07598f911ecd44a0205c71bf21b55c436d619ede283805105f26e3",5243]],"bridge.js":[["2c7703812d295e15ee2b4c06997e2aabfa1995ed5a941c682420e3f96fcd0f12",3616]],"engine.js":[["db8aa6ec8f521a88959c417b9ead95751fd1d2ccc60ef8968533e2f80e529f27",284220]]};
// Download only the current engine. A failed connection costs at most one block per worker.
async function downloadEngine(report){
  const cache=await window.caches?.open('limbus-engine-v1').catch(()=>null);
  const queue=Object.values(engineChunks).flat(), total=queue.reduce((s,p)=>s+p[1],0);
  const blocks=new Map();
  let done=0, failure;
  const update=label=>report(label,done,total);
  update('下载引擎');
  async function worker(){
    while(queue.length&&!failure){
      const [key,size]=queue.shift(), url=new URL('chunks/'+key+'.bin',location.href);
      for(let attempt=0;attempt<3;attempt++){
        const controller=new AbortController();
        let timer;
        const watchdog=()=>{
          clearTimeout(timer);
          timer=setTimeout(()=>controller.abort(),18000);
        };
        try{
          watchdog();
          const hit=!attempt&&cache&&await cache.match(url).catch(()=>null);
          const res=hit||await fetch(url,{signal:controller.signal,cache:attempt?'reload':'default'});
          if(!res.ok)throw Error('HTTP '+res.status);
          const reader=res.body.getReader(), bytes=new Uint8Array(size);
          let offset=0;
          for(;;){
            const part=await reader.read();
            if(part.done)break;
            watchdog();
            bytes.set(part.value,offset);offset+=part.value.length;
          }
          const hash=await crypto.subtle.digest('SHA-256',bytes);
          if(offset!==size||Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==key)
            throw Error('分块校验失败');
          blocks.set(key,bytes);done+=size;
          update(hit?'读取缓存':'下载引擎');
          if(cache&&!hit)await cache.put(url,new Response(bytes)).catch(()=>{});
          break;
        }catch(e){
          if(attempt===2){failure=e;return}
          update('网络重试 '+(attempt+1)+'/2');
          await new Promise(r=>setTimeout(r,500*(attempt+1)));
        }finally{clearTimeout(timer)}
      }
    }
  }
  await Promise.all(Array.from({length:4},worker));
  if(failure)throw failure;
  update('解压引擎');
  const files=new Map();
  for(const [name,parts] of Object.entries(engineChunks)){
    const stream=new Blob(parts.map(([key])=>blocks.get(key))).stream().pipeThrough(new DecompressionStream('gzip'));
    files.set(name,new Uint8Array(await new Response(stream).arrayBuffer()));
  }
  return files;
}
