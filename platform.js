'use strict';
const byId = id=>document.getElementById(id);
const nextPaint = ()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
const decode = str=>Uint8Array.fromBase64 ? Uint8Array.fromBase64(str) : Uint8Array.from(atob(str), c=>c.charCodeAt(0));
function script(url){
  return new Promise((ok,fail)=>{
    const tag=document.createElement('script');
    tag.src=url;
    tag.onload=()=>{tag.remove();ok()};
    tag.onerror=()=>{tag.remove();fail(Error('无法读取 '+url))};
    document.head.append(tag);
  });
}
const arrivals = new Map();
window.receivePack = (key,files)=>arrivals.set(key,files);
async function readPack(key) {
  await script('packs/'+key+'.js');
  const entries=arrivals.get(key);
  arrivals.delete(key);
  if(!entries)throw Error(key+' 资源包不完整');
  return entries;
}
const AudioBus = {
  ctx:null, muted:false, buffers:new Map(), channels:Array(32).fill(null), started:0, errors:[], player:null,
  unlock(){
    if(!this.ctx && window.AudioContext){
      this.ctx=new AudioContext({sampleRate:48000});
      this.master=this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.setMute(this.muted);
    }
    if(this.ctx?.state==='suspended')this.ctx.resume().catch(console.warn);
  },
  setMute(value){
    this.muted=value;
    if(this.master)this.master.gain.value=value?0:1;
    if(this.player)this.player.muted=value;
  },
  async sound(name,bytes){
    if(!this.ctx)return;
    try{this.buffers.set(name,await this.ctx.decodeAudioData(bytes.buffer))}
    catch(e){this.errors.push(name);console.warn('无法解码',name,e)}
  },
  stop(i){
    const item=this.channels[i];
    if(item){this.channels[i]=null;item.src.stop();item.gain.disconnect()}
  },
  halt(){this.channels.forEach((v,i)=>this.stop(i))},
  play(i,name){
    this.stop(i);
    const clip=this.buffers.get(name);
    if(!clip)return;
    const ctx=this.ctx,src=ctx.createBufferSource(),gain=ctx.createGain();
    src.buffer=clip;src.connect(gain).connect(this.master);
    const entry={src,gain,end:ctx.currentTime+clip.duration};
    this.channels[i]=entry;
    src.onended=()=>{if(this.channels[i]===entry)this.channels[i]=null;gain.disconnect()};
    src.start();this.started++;
  }
};
const measure=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
const swords=new Map(),rotator=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});
window.webHost={
  // Same integer alpha formula as pygame-ce. Most of a ghost's surface is
  // transparent. Skip those pixels before reading the stage from WASM memory.
  blend(dst,src,pitch,x,y,w,h,opacity){
    const mem=Engine.py._module.HEAPU32;
    let from=src>>>2,to=(dst>>>2)+960*y+x;
    for(let row=0;row<h;row++,from+=pitch,to+=960){
      for(let i=0;i<w;i++){
        const c=mem[from+i],sa=c>>>24;
        if(!sa)continue;
        const a=sa*opacity/255|0;
        if(a===255){mem[to+i]=c;continue}
        const d=mem[to+i], r=d&255, g=(d>>>8)&255, b=(d>>>16)&255;
        const R=c&255,G=(c>>>8)&255,B=(c>>>16)&255;
        mem[to+i]=(((r<<8)+(R-r)*a+R)>>>8)|
          (((g<<8)+(G-g)*a+G)&0xff00)|((((b<<8)+(B-b)*a+B)&0xff00)<<8);
      }
    }
  },
  rotate(key,address,w,h,sw,sh,dx,dy,co,si){
    if(!swords.has(key)){
      const base=new OffscreenCanvas(w,h);
      const view=new Uint8ClampedArray(Engine.py._module.HEAPU8.buffer,address,w*h*4);
      base.getContext('2d',{willReadFrequently:true}).putImageData(new ImageData(view,w,h),0,0);
      swords.set(key,base);
    }
    const c=rotator;
    if(c.canvas.width<sw)c.canvas.width=sw;
    if(c.canvas.height<sh)c.canvas.height=sh;
    c.resetTransform();c.clearRect(0,0,sw,sh);
    c.setTransform(co,-si,si,co,-dx,-dy);
    c.drawImage(swords.get(key),-w/2,-h/2);
    return new Uint8Array(c.getImageData(0,0,sw,sh).data.buffer);
  },
  release(){swords.clear()},
  now:()=>performance.now(),
  width(font,text){measure.font=font;return Math.max(1,Math.ceil(measure.measureText(text).width)+2)},
  text(font,w,h,text,color,bg){
    measure.canvas.width=w;measure.canvas.height=h;
    if(bg){measure.fillStyle=bg;measure.fillRect(0,0,w,h)}
    measure.font=font;measure.textBaseline='middle';measure.fillStyle=color;
    measure.fillText(text,1,h/2+0.6);
    return new Uint8Array(measure.getImageData(0,0,w,h).data.buffer);
  },
  channel(force){
    const c=AudioBus.channels;
    const i=c.indexOf(null);
    if(i>=0||!force)return i;
    return c.reduce((a,b,j)=>b.end<c[a].end?j:a,0);
  },
  busy:i=>!!AudioBus.channels[i],
  stop:i=>AudioBus.stop(i),
  play:(i,name)=>AudioBus.play(i,name),
  volume(i,v){const c=AudioBus.channels[i];if(c)c.gain.gain.value=Math.max(0,Math.min(1,v))}
};
const Engine={
  py:null, api:{}, packs:new Map(), stats:{}, screen:null,
  async init(report=()=>{}){
    const t=performance.now();
    let online;
    if(location.protocol!=='file:' && window.isSecureContext && window.DecompressionStream && typeof downloadEngine==='function'){
      try{online=await downloadEngine(report)}
      catch(e){
        console.warn('分块不可用，切回原始文件',e);
        report('重试原始文件');
        online=new Map();
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),90000);
        try{
          await Promise.all(Object.keys(engineChunks).map(async name=>{
            const path=name==='engine.js'?'packs/':name==='bridge.js'?'':'runtime/';
            const res=await fetch(path+name,{signal:controller.signal});
            if(!res.ok)throw Error(name+' HTTP '+res.status);
            online.set(name,new Uint8Array(await res.arrayBuffer()));
          }));
        }finally{clearTimeout(timeout);controller.abort()}
      }
    }
    async function load(name){
      if(!online)return script(name);
      const bytes=online.get(name.split('/').pop());
      const url=URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
      try{await script(url)}finally{URL.revokeObjectURL(url)}
    }
    report('初始化引擎');
    const offline=location.protocol==='file:';
    const [ , , local, src, bridge ]=await Promise.all([
      load('runtime/pyodide.asm.js'),load('runtime/loader.js'),
      offline?readPack('runtime'):null, online?load('packs/engine.js').then(()=>{const data=arrivals.get('engine');arrivals.delete('engine');return data}):readPack('engine'),load('bridge.js')
    ]);
    const oldFetch=window.fetch;
    if(online){
      window.fetch=async (url,opts)=>{
        const target=new URL(url.url||url,location.href);
        const bytes=online.get(target.pathname.split('/').pop());
        if(target.origin!==location.origin||!bytes)return oldFetch(url,opts);
        return new Response(bytes,{headers:{'Content-Type':target.pathname.endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
      };
    }else if(offline){
      const files=new Map(local);
      window.fetch=async url=>{
        const name=String(url).split('/').pop();
        if(!files.has(name))throw Error('缺少本地运行库 '+name);
        return new Response(decode(files.get(name)),{headers:{'Content-Type':name.endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
      };
    }
    try{
      const root=new URL('runtime/',location.href).href;
      this.py=await loadPyodide({indexURL:root,packageBaseUrl:root,env:{PYTHONDONTWRITEBYTECODE:'1'}});
      await this.py.loadPackage('pygame-ce');
    }finally{window.fetch=oldFetch}
    this.py.canvas.setCanvas2D(byId('canvas'));
    await this.mount(src);
    this.py.runPython(window.bridgeSource);
    for(const name of ['setup','command','frame','teardown','shuffle'])this.api[name]=this.py.globals.get(name);
    this.stats.boot=Math.round(performance.now()-t);
  },
  async mount(entries){
    const fs=this.py.FS, paths=[], jobs=[];
    for(const [name,b64] of entries){
      const bytes=decode(b64);
      fs.mkdirTree(name.slice(0,name.lastIndexOf('/')));
      if(/\.(wav|ogg)$/i.test(name)){
        // Name lookup stays with GameWorld, the decoded samples live in Web Audio.
        fs.writeFile(name,new Uint8Array());
        jobs.push(AudioBus.sound(name,bytes));
      }else {
        fs.writeFile(name,bytes);
        if(name.endsWith('faust_shi_idle.png')){
          // Desktop file has a PNG extension but a WebP header.
          const img=await createImageBitmap(new Blob([bytes]),{premultiplyAlpha:'none'});
          const c=new OffscreenCanvas(img.width,img.height).getContext('2d');
          c.drawImage(img,0,0);
          fs.writeFile(name+'.size',img.width+' '+img.height);
          fs.writeFile(name+'.rgba',new Uint8Array(c.getImageData(0,0,img.width,img.height).data.buffer));
          img.close();paths.push(name+'.size',name+'.rgba');
        }
      }
      paths.push(name);
    }
    await Promise.all(jobs);
    return paths;
  },
  async prepare(opt,report=()=>{}){
    const t=performance.now();
    const needed=new Set(['common',...opt.ids]);
    if(needed.has('yisang_index_father')||needed.has('donquixote_index'))needed.add('prescript_fx');
    for(const [key,files] of this.packs){
      if(needed.has(key))continue;
      for(const name of files){
        this.py.FS.unlink(name);AudioBus.buffers.delete(name);
      }
      this.packs.delete(key);
    }
    let i=0;
    for(const key of needed){
      report(key,++i,needed.size);
      if(this.packs.has(key))continue;
      const files=await this.mount(await readPack(key));
      this.packs.set(key,files);
    }
    report('start',i,i);
    await nextPaint();
    this.address=this.api.setup(JSON.stringify(opt));
    this.context=byId('fight').getContext('2d',{alpha:false});
    this.stats.prepare=Math.round(performance.now()-t);
  },
  tick(count,fps){
    const winner=this.api.frame(count,fps);
    const buffer=this.py._module.HEAPU8.buffer;
    if(!this.screen||this.screen.data.buffer!==buffer||this.screen.data.byteOffset!==this.address){
      this.screen=new ImageData(new Uint8ClampedArray(buffer,this.address,960*720*4),960,720);
    }
    // SDL's opaque RGBX surface leaves the fourth byte unused. Make it opaque
    // before Canvas premultiplies, without an extra full-frame allocation.
    const rgbx=new Uint32Array(buffer,this.address,960*720);
    for(let i=0;i<rgbx.length;i++)rgbx[i]|=0xff000000;
    this.context.putImageData(this.screen,0,0);
    return winner;
  },
  finish(){
    this.api.teardown();AudioBus.halt();
  }
};