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
  ctx:null, muted:false, buffers:new Map(), channels:Array(64).fill(null), started:0, errors:[], player:null,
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
  slot(priority){
    let best=-1;
    for(let i=0;i<this.channels.length;i++){
      const entry=this.channels[i];
      if(!entry)return i;
      if(entry.priority>priority)continue;
      const old=this.channels[best];
      if(!old||entry.priority<old.priority||
         (entry.priority===old.priority&&entry.serial<old.serial))best=i;
    }
    return best;
  },
  stop(i,serial){
    const entry=this.channels[i];
    if(entry&&(serial===undefined||entry.serial===serial))entry.release(true);
  },
  halt(){this.channels.forEach((v,i)=>this.stop(i))},
  play(i,name,volume=1,priority=0,done=null){
    const clip=this.buffers.get(name);
    if(!clip||!Number.isInteger(i)||i<0||i>=this.channels.length)return 0;
    this.stop(i);
    const ctx=this.ctx,src=ctx.createBufferSource(),gain=ctx.createGain();
    gain.gain.value=Math.max(0,Math.min(1,volume));
    src.buffer=clip;src.connect(gain).connect(this.master);
    const entry={src,gain,priority,serial:++this.started,release:stop=>{
      if(this.channels[i]!==entry)return;
      this.channels[i]=null;
      src.onended=null;
      if(stop)src.stop();
      src.disconnect();gain.disconnect();
      done?.();
    }};
    this.channels[i]=entry;
    src.onended=()=>entry.release(false);
    try{src.start()}catch(e){entry.release(false);throw e}
    return entry.serial;
  }
};
const measure=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
const swords=new Map(),rotator=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});
window.webHost={
  dawn:null,
  // pygame-ce BLEND_RGB_MULT with equal channel factors. RGBX and BGRA
  // share the same lanes. Preserve alpha and avoid copying the stage.
  // Match pygame RGB_MULT (ceil / 256), then RGB_ADD, without copying
  // the frame across the WASM boundary. Reuse three 256-entry tables.
  redTint(address,count,dark,r,g,b,add,bgra,transparent){
    const mem=Engine.py._module.HEAPU32;
    const lut=this.tintTable??=new Uint32Array(768);
    const rs=bgra?16:0,bs=16-rs;
    for(let i=0;i<256;i++){
      const c=(i*dark+255)>>>8;
      lut[i]=Math.min(255,((c*r+255)>>>8)+add)<<rs;
      lut[i+256]=((c*g+255)>>>8)<<8;
      lut[i+512]=((c*b+255)>>>8)<<bs;
    }
    for(let j=address>>>2,end=j+count;j<end;j++){
      const c=mem[j];
      if(transparent&&!(c>>>24))continue;
      mem[j]=(c&0xff000000)|lut[(c>>>rs)&255]|lut[256+((c>>>8)&255)]|lut[512+((c>>>bs)&255)];
    }
  },
  dawnShade(address,count,k){
    const pixels=Engine.py._module.HEAPU32;
    for(let i=address>>>2,end=i+count;i<end;i++){
      const c=pixels[i];
      pixels[i]=(c&0xff000000)|((((c&0xff00ff)*k+0xff00ff)>>>8)&0xff00ff)|
        ((((c&0xff00)*k+0xff00)>>>8)&0xff00);
    }
  },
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
  visibleRows(src,pitch,w,h){
    const pixels=Engine.py._module.HEAPU32,rows=new Int32Array(h*2);
    let start=src>>>2;
    for(let y=0;y<h;y++,start+=pitch){
      let l=0,r=w;
      while(l<r&&!(pixels[start+l]>>>24))l++;
      while(r>l&&!(pixels[start+r-1]>>>24))r--;
      rows[2*y]=l;rows[2*y+1]=r;
    }
    return rows;
  },
  blend(dst,src,pitch,x,y,w,h,opacity,bgra,rows=null,left=0,top=0){
    if(!opacity)return;
    const mem=Engine.py._module.HEAPU32;
    let from=src>>>2,to=(dst>>>2)+960*y+x;
    for(let row=0;row<h;row++,from+=pitch,to+=960){
      const index=(row+top)*2;
      const begin=rows?Math.max(0,rows[index]-left):0;
      const end=rows?Math.min(w,rows[index+1]-left):w;
      for(let i=begin;i<end;i++){
        let c=mem[from+i];const sa=c>>>24;
        if(!sa)continue;
        if(bgra)c=(c&0xff00ff00)|((c&255)<<16)|((c>>>16)&255);
        const a=sa*opacity/255|0;
        if(a===255){mem[to+i]=c;continue}
        // Each 16-bit lane is at most 255*257. Preserve pygame rounding.
        const d=mem[to+i],k=256-a,j=a+1;
        mem[to+i]=((((d&0xff00ff)*k+(c&0xff00ff)*j)>>>8)&0xff00ff)|
          ((((d&0xff00)*k+(c&0xff00)*j)>>>8)&0xff00);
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
    const fine=Units.hd;
    const co=Math.cos(angle),si=Math.sin(angle),u=Math.cos(spin),v=Math.sin(spin);
    const ax=(u*co/aspect-v*si)*w/size,ay=(-u*si/aspect-v*co)*w/size;
    const bx=(v*co/aspect+u*si)*h/size,by=(-v*si/aspect+u*co)*h/size;
    const dx=Math.ceil((Math.abs(co)*aspect+Math.abs(si))*size*.5);
    const dy=Math.ceil((Math.abs(si)*aspect+Math.abs(co))*size*.5);
    const x0=Math.max(-cx,-dx),x1=Math.min(960-cx,dx),y1=Math.min(720-cy,dy);
    for(let y=Math.max(-cy,-dy);y<y1;y++){
      const bias=fine ? .29 : .5;
      let px=w*.5+(x0+bias)*ax+(y+bias)*ay,py=h*.5+(x0+bias)*bx+(y+bias)*by;
      let k=(dst>>>2)+(y+cy)*960+x0+cx;
      for(let x=x0;x<x1;x++,k++,px+=ax,py+=bx){
        if(px<0||px>=w||py<0||py>=h)continue;
        // Sample the projected footprint twice in HD, retaining the clipped fast path.
        const c=mem[(src>>>2)+(py|0)*w+(px|0)];
        let a=c>>>24,rr=c&255,gg=c>>>8&255,bb=c>>>16&255;
        if(fine){
          const sx=px+(ax+ay)*.42,sy=py+(bx+by)*.42;
          const q=sx>=0&&sx<w&&sy>=0&&sy<h?mem[(src>>>2)+(sy|0)*w+(sx|0)]:0;
          if(q!==c){
            const qa=q>>>24,sum=a+qa;
            if(!sum)continue;
            rr=(rr*a+(q&255)*qa)/sum;gg=(gg*a+(q>>>8&255)*qa)/sum;bb=(bb*a+(q>>>16&255)*qa)/sum;
            a=(sum+1)>>1;
          }
        }
        if(!a)continue;
        const d=mem[k],r=d&255,g=d>>>8&255,b=d>>>16&255;
        const R=Math.min(255,rr+flash),G=Math.min(255,gg+flash),B=Math.min(255,bb+flash);
        mem[k]=(((r<<8)+(R-r)*a+R)>>>8)|(((g<<8)+(G-g)*a+G)&65280)|((((b<<8)+(B-b)*a+B)&65280)<<8);
      }
    }
  },
  release(){swords.clear()},
  sprite(name,address){
    const item=Engine.bitmaps.get(name);
    if(!item)return null;
    const {img,w,h}=item;
    const c=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
    c.drawImage(img,0,0,w,h);
    // Copy RGBA straight into the new, tightly packed pygame surface.
    Engine.py._module.HEAPU8.set(c.getImageData(0,0,w,h).data,address>>>0);
    c.canvas.width=0;
  },
  spriteHeight:name=>Engine.bitmaps.get(name)?.h||0,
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
  channelCount:AudioBus.channels.length,
  channel:(force,priority)=>force?AudioBus.slot(priority):AudioBus.channels.indexOf(null),
  busy:(i,serial)=>!!serial&&AudioBus.channels[i]?.serial===serial,
  stop:(i,serial)=>AudioBus.stop(i,serial),
  play:(i,name,volume,priority)=>AudioBus.play(i,name,volume,priority),
  volume(i,v,serial){const c=AudioBus.channels[i];if(c&&c.serial===serial)c.gain.gain.value=Math.max(0,Math.min(1,v))}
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
            height = int(webHost.spriteHeight(name))
            image = pg.Surface((width,height),pg.SRCALPHA,32,(255,65280,16711680,4278190080))
            assert image.get_pitch()==width*4
            webHost.sprite(name,image._pixels_address)
            return image
    return image_load(path,*args)
pg.image.load = browser_sprite
# Bound decoded frame memory independently of WASM linear memory growth.
frame_store.LIMIT=48*1024**2
TextureCache.limit=40*1024**2

# Small labels use SDL's normal blitter. Submit their nine layers as a batch.
import game.utils as _utils, game.ui as _ui
from pyodide.ffi import to_js as _to_js

# Retain desktop slots (including reserves), death order, art and red tint.
# Only transfer pixels once per identity and slot state when it changes.
def _outside_status(self, surface, world, now=None):
    if world.match_layout == 'duel':
        return
    fresh = getattr(self, '_web_slots', None) is not world.status_slots
    if not fresh and self._web_seq == world._status_dead_seq:
        return
    self._web_slots = world.status_slots
    self._web_seq = world._status_dead_seq
    teams = []
    for side in 'AB':
        slots = world.status_slots[side]
        ranks = {id(slot): i for i, slot in enumerate(_ui.order_status_slots(slots))}
        teams.append([(slot['cfg']['id'], ranks[id(slot)], slot['dead']) for slot in slots])
    if fresh:
        for name in {item[0] for team in teams for item in team}:
            for dead in (False, True):
                icon = self._status_icon(name, 144, dead)
                webHost.statusIcon(name, dead, *icon.get_size(), _to_js(pg.image.tobytes(icon,'RGBA')))
    webHost.teamStatus(json.dumps(teams), fresh)

UI.draw_team_status = _outside_status
_outline_native = _utils.draw_text_outline
@lru_cache(16)
def _outline_offsets(d):
    return ((-d,0),(d,0),(0,-d),(0,d),(-d,-d),(d,-d),(-d,d),(d,d))
def _outline_fast(surface,font,text,pos,color,outline=(0,0,0),width=4,center=True):
    base,mask=_utils._text_layers(font,text,tuple(color),tuple(outline))
    if surface is not screen or base.get_width()*base.get_height()>=8192:
        return _outline_native(surface,font,text,pos,color,outline,width,center)
    rect=base.get_rect()
    xy=(round(pos[0]),round(pos[1]))
    if center: rect.center=xy
    else: rect.topleft=xy
    layers=[(mask,(rect.x+x,rect.y+y)) for x,y in _outline_offsets(width)]
    layers.append((base,rect))
    surface.blits(layers,False)
    return rect
_ui.draw_text_outline=_outline_fast

# Ghosts are full-size subsurfaces with independent opacity. Their parent
# pixels never change. Weak keys release row bounds along with each frame.
from weakref import WeakKeyDictionary
from game.entities import Character as _Actor
_rows = WeakKeyDictionary()
_ghost_draw = _Actor.draw_ghosts
class _GhostTarget:
    def blit(self,image,rect):
        parent=image.get_parent()
        if parent is None or rect.w*rect.h<8192 or image.get_size()!=parent.get_size():
            return screen.blit(image,rect)
        visible=rect.clip(screen.get_clip())
        if not visible or not image.get_alpha(): return visible
        bounds=_rows.get(parent)
        if bounds is None:
            if image.get_masks() not in ((255,65280,16711680,4278190080),(16711680,65280,255,4278190080)) or image.get_colorkey() is not None:
                return screen.blit(image,rect)
            bounds=webHost.visibleRows(parent._pixels_address,parent.get_pitch()//4,rect.w,rect.h)
            _rows[parent]=bounds
        dx,dy=visible.x-rect.x,visible.y-rect.y
        pitch=image.get_pitch()//4
        webHost.blend(screen._pixels_address,image._pixels_address+(dy*pitch+dx)*4,
                      pitch,visible.x,visible.y,visible.w,visible.h,image.get_alpha(),
                      image.get_masks()[0]!=255,bounds,dx,dy)
        return visible
_ghost_target=_GhostTarget()
def _draw_ghosts(self,surface,camera):
    if self.ghosts:
        _ghost_draw(self,_ghost_target if surface is screen else surface,camera)
_Actor.draw_ghosts=_draw_ghosts
# Only renderers see display copies. Mask builders retain the original texture.
from game import gregor, wax, prescript, index_yisang, faust_shi, wcorp, outis, rouge, thumb_rodion
from game import entities as _entities

def health_motion(enabled):
    _entities.WEB_TRAILS = enabled
    if not enabled and world is not None:
        for actor in world.characters:
            actor.health_trail = None

from types import FunctionType

def _visual(fn, **bindings):
    f=FunctionType(fn.__code__,dict(fn.__globals__,**bindings),fn.__name__,fn.__defaults__,fn.__closure__)
    f.__kwdefaults__=fn.__kwdefaults__
    return f

def _overlay(path, original):
    key=os.path.relpath(str(path))+'.display.png'
    return browser_sprite(key).convert_alpha() if webHost.spriteWidth(key) else original

@lru_cache(8)
def _draw_gregor(key):
    img,info=gregor._fx_image(key)
    path=info.get("file") or f"assets/wiki/gregor_priest_fx_{key}.png"
    return _overlay(path,img),info

@lru_cache(6)
def _draw_wax(i):
    img,pos=wax.source(i)
    return _overlay(wax.BASE/f"sinclair_wax_fx{i}.png",img),pos

@lru_cache(5)
def _draw_mark(key):
    return _overlay(prescript.BASE/f"{prescript.ID}_{key}.png",prescript.artwork(key))

_scaled_wax=lru_cache(6)(_visual(wax.scaled.__wrapped__,source=_draw_wax))
wax.draw=_visual(wax.draw,source=_draw_wax,scaled=_scaled_wax)
gregor._draw_fx=_visual(gregor._draw_fx,_fx_image=_draw_gregor)
prescript.Prescript.draw=_visual(prescript.Prescript.draw,artwork=_draw_mark)

# A higher resolution source for the browser's clipped pass only.
# Keep the original frame generator and all world dimensions unchanged.
_standard_face=mbo._spin_face
_detail_face=_visual(_standard_face,_SPIN_BASE_HEIGHT={k:v*1.5 for k,v in mbo._SPIN_BASE_HEIGHT.items()})
def _set_detail(enabled):
    mbo._spin_face=_detail_face if enabled else _standard_face
    rodion._sword_sprite_image=_fine_sword if enabled else sword_sprite

def _fine_sword(path,angle,zoom):
    return rotate_sword(path,round(angle,1),max(.02,rodion.SWORD_SPRITE_DRAW_SCALE*zoom))

def _reset_visuals():
    for f in (_scaled_wax,_draw_wax,_draw_gregor,_draw_mark,wax.source,wax.aura_mask,
              wax.scaled,prescript.artwork,prescript.marker_shape,index_yisang.icon,
              index_yisang.status_icon,rouge.artwork,sword_box,thumb_rodion.scaled_icon,thumb_rodion.icon):
        f.cache_clear()
    for cache in (gregor._FX_IMAGES,gregor._FX_MASKS,gregor._BLOOD_HAND_CACHE,
                  faust_shi._FX_IMAGES,faust_shi._FX_SCALED,outis._CLOCK_CACHE,
                  wcorp._RIFT_SCALED,rodion._SWORD_SPRITE_BASES,rodion._SWORD_SPRITE_CACHE,
                  _entities._FORTUNE_IMAGE_CACHE,_entities._FORTUNE_SCALED_CACHE):
        cache.clear()
    gregor._BLOOD_HAND_IMAGE=faust_shi._ARROW_IMAGE=outis._CLOCK_IMAGE=wcorp._RIFT_IMAGE=None

`);
    for(const name of ['setup','health_motion','movement','command','frame','teardown','shuffle','expansion'])this.api[name]=this.py.globals.get(name);
    this.api.health_motion(byId('healthMotion').checked);
    this.stats.boot=Math.round(performance.now()-t);
  },
  bitmaps:new Map(),
  drop(name){
    if(name==='game/dawn_fx/browser.js')webHost.dawn?.unload();
    this.py.FS.unlink(name);
    this.bitmaps.get(name)?.img.close();this.bitmaps.delete(name);
    AudioBus.buffers.delete(name);
  },
  async mount(entries){
    const fs=this.py.FS, paths=[], jobs=[], dirs=new Set();
    const dawnFiles=entries.filter(([name])=>name.startsWith('game/dawn_fx/')&&!name.endsWith('.py'));
    if(dawnFiles.length) {
      const textures={};
      try{
        const [,code]=dawnFiles.find(([name])=>name.endsWith('/browser.js'));
        if(!webHost.dawn){
          const url=URL.createObjectURL(new Blob([typeof code==='string'?decode(code):code],{type:'text/javascript'}));
          try{await script(url)}finally{URL.revokeObjectURL(url)}
        }
        for(const [name,b] of dawnFiles)if(name.endsWith('.png')){
          const key=name.split('/').pop().slice(0,-4);
          textures[key]=b.img||await createImageBitmap(new Blob([typeof b==='string'?decode(b):b],{type:'image/png'}));
        }
        if(Object.keys(textures).length!==10)throw Error('黎明特效包不完整');
        webHost.dawn.mount(textures,Units.hd?1:Units.level);
      }catch(e){
        for(const img of Object.values(textures))img.close();
        for(const [,data] of entries)data.img?.close();
        throw e;
      }
    }
    for(const [name,b64] of entries){
      const bytes=typeof b64==='string'?decode(b64):b64;
      const dir=name.slice(0,name.lastIndexOf('/'));
      if(!dirs.has(dir)){fs.mkdirTree(dir);dirs.add(dir)}
      if(name.startsWith('game/dawn_fx/')&&!name.endsWith('.py')){
        // The original desktop renderer is redirected to the Canvas compositor.
        fs.writeFile(name,new Uint8Array());
      }else if(bytes.img){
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
    // A cancelled mount can still be finishing decodeAudioData.
    while(this.preparing)await this.preparing.catch(()=>{});
    const work=this.prepareMatch(opt,report,signal,lineup);
    this.preparing=work;
    try{return await work}finally{this.preparing=null}
  },
  async prepareMatch(opt,report,signal,lineup){
    const t=performance.now();
    checkLoadAbort(signal);
    const needed=new Set(this.needed(opt.ids));
    if(typeof Units!=='undefined')await Units.prepare([...needed],report);
    checkLoadAbort(signal);
    for(const [key,files] of this.packs){
      if(needed.has(key))continue;
      for(const name of files){
        this.drop(name);
      }
      this.packs.delete(key);
    }
    const keys=[...needed].filter(key=>!this.packs.has(key));
    const read=key=>typeof Units==='undefined'?readPack(key):Units.unpack(key);
    const close=entries=>{for(const [,data] of entries)data.img?.close()};
    // Decompress at most one extra pack while audio from the current pack
    // is decoding. Keep virtual FS writes serial, including after a cancel.
    let ahead=null;
    try{
      for(let i=0;i<keys.length;i++){
        checkLoadAbort(signal);
        const key=keys[i];
        report(key,i+1,keys.length);
        const pending=ahead;
        ahead=null;
        const entries=await (pending||read(key));
        if(signal?.aborted){close(entries);checkLoadAbort(signal)}
        if(i+1<keys.length&&typeof Units!=='undefined'&&Units.enabled){
          ahead=read(keys[i+1]);
          ahead.catch(()=>{}); // Errors are propagated on the next iteration.
        }
        const files=await this.mount(entries);
        if(signal?.aborted){
          for(const name of files)this.drop(name);
          checkLoadAbort(signal);
        }
        this.packs.set(key,files);
      }
    }finally{if(ahead)ahead.then(close,()=>{})}
    report('start',needed.size,needed.size);
    if(lineup)await lineup;
    await nextPaint();
    checkLoadAbort(signal);
    // Python parses integer literals exactly, including seeds beyond JS safe integers.
    let payload=JSON.stringify(opt);
    if((opt.replay||opt.rules) && opt.replaySeed!=null){
      const seed=opt.replaySeed;
      if(typeof seed!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(seed)||BigInt(seed)>18446744073709551615n)throw Error('无效种子');
      payload='{"seed":'+seed+','+payload.slice(1);
    }
    this.py.runPython(Units.hd?'_set_detail(True)':'_set_detail(False)');
    this.address=this.api.setup(payload);
    this.context=byId('fight').getContext('2d',{alpha:false});
    this.stats.prepare=Math.round(performance.now()-t);
  },
  tick(count,fps,elapsed=0){
    this.composed=false;
    const winner=this.api.frame(count,fps,elapsed);
    if(this.composed)return winner;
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
    webHost.dawn?.reset();
    Desk.shards.clear();
    this.py.runPython('_reset_visuals()');
    this.api.teardown();AudioBus.halt();
  }
};
