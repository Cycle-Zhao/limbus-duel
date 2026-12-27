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
  async sound(name,bytes,current=()=>true){
    if(!this.ctx)return;
    try{const clip=await this.ctx.decodeAudioData(bytes.buffer);if(current())this.buffers.set(name,clip)}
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
  flash(dst,R,G,B,a){
    if(!a)return;
    const m=Engine.py._module.HEAPU32,k=256-a,rb=(R|(B<<16))*(a+1),g=G*(a+1);
    for(let i=dst>>>2,end=i+960*720;i<end;i++){
      const d=m[i];
      m[i]=(((((d&0xff00ff)*k+rb)>>>8)&0xff00ff)|((((d>>>8)&255)*k+g)&0xff00));
    }
  },
  blend(dst,src,pitch,x,y,w,h,opacity,bgra){
    const mem=Engine.py._module.HEAPU32;
    let from=src>>>2,to=(dst>>>2)+960*y+x;
    for(let row=0;row<h;row++,from+=pitch,to+=960){
      for(let i=0;i<w;i++){
        let c=mem[from+i];const sa=c>>>24;
        if(!sa)continue;
        if(bgra)c=(c&0xff00ff00)|((c&255)<<16)|((c>>>16)&255);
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
  disk(dst,src,w,h,cx,cy,size,aspect,angle,spin,flash){
    const mem=Engine.py._module.HEAPU32;
    // Fold the rotation, side-view squeeze, zoom and camera rotation into
    // one inverse transform. Only visit the visible ellipse's bounding box.
    const co=Math.cos(angle),si=Math.sin(angle),u=Math.cos(spin),v=Math.sin(spin);
    const ax=(u*co/aspect-v*si)*w/size,ay=(-u*si/aspect-v*co)*w/size;
    const bx=(v*co/aspect+u*si)*h/size,by=(-v*si/aspect+u*co)*h/size;
    const dx=Math.ceil((Math.abs(co)*aspect+Math.abs(si))*size*.5);
    const dy=Math.ceil((Math.abs(si)*aspect+Math.abs(co))*size*.5);
    const x0=Math.max(-cx,-dx),x1=Math.min(960-cx,dx),y1=Math.min(720-cy,dy);
    for(let y=Math.max(-cy,-dy);y<y1;y++){
      let px=w*.5+(x0+.5)*ax+(y+.5)*ay,py=h*.5+(x0+.5)*bx+(y+.5)*by;
      let k=(dst>>>2)+(y+cy)*960+x0+cx;
      for(let x=x0;x<x1;x++,k++,px+=ax,py+=bx){
        if(px<0||px>=w||py<0||py>=h)continue;
        const c=mem[(src>>>2)+(py|0)*w+(px|0)],a=c>>>24;
        if(!a)continue;
        const d=mem[k],r=d&255,g=d>>>8&255,b=d>>>16&255;
        const R=Math.min(255,(c&255)+flash),G=Math.min(255,(c>>>8&255)+flash),B=Math.min(255,(c>>>16&255)+flash);
        mem[k]=(((r<<8)+(R-r)*a+R)>>>8)|(((g<<8)+(G-g)*a+G)&65280)|((((b<<8)+(B-b)*a+B)&65280)<<8);
      }
    }
  },
  release(){swords.clear()},
  sprite(name){
    const item=Engine.bitmaps.get(name);
    if(!item)return null;
    const {img,w,h}=item;
    const c=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
    c.drawImage(img,0,0,w,h);
    return new Uint8Array(c.getImageData(0,0,w,h).data.buffer);
  },
  spriteWidth:name=>Engine.bitmaps.get(name)?.w||0,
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
      online=await downloadEngine(report);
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
    // The browser holds compressed-mode sprites at reduced resolution until pygame needs them.
    this.py.runPython(`
def browser_sprite(path, *args):
    if str(path).endswith('.png'):
        name = os.path.relpath(str(path))
        width = int(webHost.spriteWidth(name))
        if width:
            pixels = webHost.sprite(name)
            data = bytes(pixels.to_py())
            return pg.image.frombytes(data, (width,len(data)//(4*width)), 'RGBA')
    return image_load(path,*args)
pg.image.load = browser_sprite
`);
    for(const name of ['setup','movement','command','frame','teardown','shuffle','expansion'])this.api[name]=this.py.globals.get(name);
    this.stats.boot=Math.round(performance.now()-t);
  },
  bitmaps:new Map(),
  drop(name){
    this.py.FS.unlink(name);
    this.bitmaps.get(name)?.img.close();this.bitmaps.delete(name);
    AudioBus.buffers.delete(name);
  },
  async mount(entries){
    const fs=this.py.FS, paths=[], jobs=[];
    for(const [name,b64] of entries){
      const bytes=typeof b64==='string'?decode(b64):b64;
      fs.mkdirTree(name.slice(0,name.lastIndexOf('/')));
      if(bytes.img){
        this.bitmaps.set(name,bytes);
        fs.writeFile(name,new Uint8Array());
      }else if(/\.(wav|ogg)$/i.test(name)){
        // Name lookup stays with GameWorld, the decoded samples live in Web Audio.
        fs.writeFile(name,new Uint8Array());
        if(bytes.length)jobs.push(AudioBus.sound(name,bytes));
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
  needed(ids){
    const keys=new Set(['common',...ids.filter(Boolean)]);
    if(keys.has('yisang_index_father')||keys.has('donquixote_index'))keys.add('prescript_fx');
    return [...keys];
  },
  async prepare(opt,report=()=>{},signal,lineup){
    const t=performance.now();
    signal?.throwIfAborted();
    const needed=new Set(this.needed(opt.ids));
    if(typeof Units!=='undefined')await Units.prepare([...needed],report);
    signal?.throwIfAborted();
    for(const [key,files] of this.packs){
      if(needed.has(key))continue;
      for(const name of files){
        this.drop(name);
      }
      this.packs.delete(key);
    }
    let i=0;
    for(const key of needed){
      signal?.throwIfAborted();
      report(key,++i,needed.size);
      if(this.packs.has(key))continue;
      const entries=await (typeof Units==='undefined'?readPack(key):Units.unpack(key));
      if(signal?.aborted){
        for(const [,data] of entries)data.img?.close();
        signal.throwIfAborted();
      }
      const files=await this.mount(entries);
      if(signal?.aborted){
        for(const name of files)this.drop(name);
        signal.throwIfAborted();
      }
      this.packs.set(key,files);
    }
    report('start',i,i);
    if(lineup)await lineup;
    await nextPaint();
    signal?.throwIfAborted();
    // Python parses integer literals exactly, including seeds beyond JS safe integers.
    let payload=JSON.stringify(opt);
    if(opt.replay && opt.replaySeed!=null){
      const seed=opt.replaySeed;
      if(typeof seed!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(seed)||BigInt(seed)>18446744073709551615n)throw Error('无效种子');
      payload='{"seed":'+seed+','+payload.slice(1);
    }
    this.address=this.api.setup(payload);
    this.context=byId('fight').getContext('2d',{alpha:false});
    this.stats.prepare=Math.round(performance.now()-t);
  },
  tick(count,fps,elapsed=0){
    const winner=this.api.frame(count,fps,elapsed);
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