import { createVfxSystem } from './vfxSkills.js';
import { createAudio } from './audio.js';
import { createBotSystem } from './bots.js';

let _started = false;

export function startGame(opts = {}) {
  const noopApi = {
    destroy: () => {},
    unlockAudio: () => {},
    toggleAudio: () => false,
    setMusicVol: () => {},
    setSfxVol: () => {},
    getAudioCfg: () => ({ on: true, music: 0.42, sfx: 0.68 }),
    enterSelect: () => {},
    getSlotsSnapshot: () => [null, null, null],
    applyCloudSlots: () => {},
    setOnlineHooks: () => {},
    getPlayerState: () => ({ active: false, zone: 0, x: 0, y: 0, dir: 'd', flip: false, moving: false, swing: 0, vx: 0, vy: 0, name: '', cls: 'barb', lvl: 1, skin: 0, hair: 0, style: 0, up: 0, side: '', eq: {} }),
    setRemotePlayers: () => {},
    getBotsInZoneCount: () => 0,
    getTotalBotsCount: () => 0,
    getZoneName: () => '',
    showToast: () => {},
  };
  if (_started) return noopApi;
  _started = true;
  let onlineHooks = {};
  const remotePlayers = [];
  let _stopped = false;
  let _raf = 0;
  const _cleanups = [];
  const _on = (target, event, handler) => {
    target.addEventListener(event, handler);
    _cleanups.push(() => target.removeEventListener(event, handler));
  };
  const AUDIO = createAudio();
  const _unlockAudio = () => AUDIO.unlock();
  _on(window, 'pointerdown', _unlockAudio);
  _on(window, 'keydown', _unlockAudio);
  const DARK_BIOMES = { heath: 1, swamp: 1, rock: 1, seacave: 1, coast: 1, dune: 1, sealair: 1 };
  const zoneTheme = (zi) => {
    const z = ZONES[zi];
    if (!z) return 'field';
    if (z.raid) return 'boss';
    if (z.town) return 'town';
    if (DARK_BIOMES[z.biome]) return 'dark';
    return 'field';
  };
  let bossMusicHold = 0;

/* ===== СИСТЕМА СЛОЁВ. Кадр 96x96 (2 пикселя спрайта = 1 пиксель мира), центр x=48, подошвы y=88. ===== */
const FW=96,FH=96,OUT=[28,24,42];
const SKINS=['#eab08a','#c9875a','#8a5638'],HAIRS=['#8a4b25','#e3b64e','#35323f','#b8432c','#c9ced8'];
const SLOTS={weapon:'Оружие',helm:'Голова',armor:'Доспех',legs:'Ноги',boots:'Сапоги',shield:'Щит',cape:'Плащ',hands:'Руки'};

/* ===== РАНГИ ===== */
const RANKS=[
 {name:'Обычный',  c:'#b9b9b9',main:'#848a92',trim:'#8a6a4a',cloth:'#77706a',gem:'#d8d8d8',k:1,  price:15},
 {name:'Необычный',c:'#5fd35f',main:'#4f8a52',trim:'#c9a15a',cloth:'#2f6b3c',gem:'#8dff8d',k:1.5,price:50},
 {name:'Редкий',   c:'#55a8ff',main:'#3f6fc4',trim:'#d5e2f0',cloth:'#27468c',gem:'#7fe6ff',k:2.1,price:130},
 {name:'Эпический',c:'#c27bff',main:'#7a45b8',trim:'#e8b85c',cloth:'#4c2378',gem:'#ff8cf4',k:2.9,price:320},
 {name:'Легендарный',c:'#ffc93c',main:'#e0a526',trim:'#fff0c2',cloth:'#c23a22',gem:'#6ff3ff',k:4,  price:800},
 {name:'Мифический',c:'#ff4d5e',main:'#4a2a38',trim:'#ff5a36',cloth:'#8f1230',gem:'#ffe066',k:5.5,price:2000},
 {name:'Ранг S',c:'#ff2a1f',main:'#c8321f',trim:'#ffd9a0',cloth:'#8a1a14',gem:'#ffe9a0',k:7.5,price:5000}];

/* ===== РИСОВАЛКА: 2.5D/3D нормали по полю расстояний, PBR-блики, подповерхностное рассеяние, мягкий AA ===== */
function cv(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
const box=(g,c,x,y,w,h)=>{g.fillStyle=c;g.fillRect(x,y,w,h)};
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
const ramps={};
/* богатая живописная 10-тоновая шкала со сдвигом оттенка (холодная тень -> тёплый свет -> блик) */
function ramp(hex){return ramps[hex]||(ramps[hex]=(c=>[[18,16,36,.72],[26,22,48,.56],[36,30,62,.38],[46,42,74,.18],[0,0,0,0],[255,228,186,.14],[255,236,198,.28],[255,244,214,.44],[255,249,228,.62],[255,253,244,.82]].map(([r,g,b,t])=>mix(c,[r,g,b],t)))(rgb(hex)))}
const BAYER=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map(v=>(v/16-.47)*.22);
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
let _dtBuf=new Float32Array(16384),_zfBuf=new Float32Array(16384);
function _ensureDT(sz){if(_dtBuf.length<sz){let n=_dtBuf.length;while(n<sz)n<<=1;_dtBuf=new Float32Array(n);_zfBuf=new Float32Array(n)}}
/* единый 3D-источник света (верх-лево-фронт) + контровой от неба */
const _L1x=-.54,_L1y=-.60,_L1z=.59;
const _H1l=Math.hypot(_L1x,_L1y,_L1z+1),_H1x=_L1x/_H1l,_H1y=_L1y/_H1l,_H1z=(_L1z+1)/_H1l;
const _L2x=.70,_L2y=.26,_L2z=.66;
/* телосложение: масштаб по ширине в зависимости от высоты (плечи, талия, бёдра, ноги) */
let WARP=null,HD=false;
/* героические пропорции: компактная голова, более высокий и собранный силуэт; низ остаётся на месте */
const HDK=.78,BDY=1.08,HDO=(88-34)*(1-BDY);
function hdk(y){const t=clamp((34-y)/6,0,1);return y<=34?1+(HDK-1)*t:1}
function hd(x,y){const k=hdk(y);return[48+(x-48)*k,(y<=34?34-(34-y)*k:34+(y-34)*BDY)+HDO]}
function invHd(fx,fy){const y0=fy-HDO;if(y0>=34)return[fx,34+(y0-34)/BDY];const y=34-(34-y0)/HDK;return[48+(fx-48)/hdk(y),y]}

const BUILD={barb:[1.22,1.1,1.08,1.1],pala:[1.22,1.1,1.1,1.1],dancer:[1.05,.88,.92,.9],rogue:[.96,.84,.9,.88],mage:[.95,.88,1.02,.95],shaman:[1.16,1.04,1.1,1],priest:[.97,.95,1.04,.98],archer:[.96,.84,.9,.9]};
const mkWarp=(cls,side)=>{const b=BUILD[cls];if(!b)return null;const e=side?.55:1,K=[[30,1],[36,b[0]],[50,b[1]],[57,b[2]],[66,b[3]],[96,b[3]]].map(([y,k])=>[y,1+(k-1)*e]);
 const k=y=>{if(y<=K[0][0])return K[0][1];for(let i=1;i<K.length;i++)if(y<=K[i][0]){const t=(y-K[i-1][0])/(K[i][0]-K[i-1][0]);return K[i-1][1]+(K[i][1]-K[i-1][1])*t}return K[K.length-1][1]};
 return{k,x:(x,y)=>48+(x-48)*k(y)}};
class Art{
 constructor(w,h,s=1,ox=0,oy=0){this.w=w;this.h=h;this.s=s;this.ox=ox;this.oy=oy;this.px=new Array(w*h).fill(null);this.m=new Uint8Array(w*h);this.mat='cloth';this.anime=true}
 set(x,y,v){if(x>=0&&y>=0&&x<this.w&&y<this.h){this.m[y*this.w+x]=v;const b=this.bb;if(b){if(x<b[0])b[0]=x;if(x>b[2])b[2]=x;if(y<b[1])b[1]=y;if(y>b[3])b[3]=y}}}
 poly(pts,v=1){const s=this.s,ox=this.ox,oy=this.oy,p=pts.map(q=>{let x=WARP?WARP.x(q[0],q[1]):q[0],y=q[1];if(HD)[x,y]=hd(x,y);return[(x+ox)*s,(y+oy)*s]}),ys=p.map(q=>q[1]);
  for(let y=Math.floor(Math.min(...ys));y<=Math.ceil(Math.max(...ys));y++){const yc=y+.5,xs=[];
   p.forEach((a,i)=>{const b=p[(i+1)%p.length];if((a[1]<=yc)!==(b[1]<=yc))xs.push(a[0]+(yc-a[1])/(b[1]-a[1])*(b[0]-a[0]))});
   xs.sort((a,b)=>a-b);for(let i=0;i+1<xs.length;i+=2)for(let x=Math.ceil(xs[i]-.5);x<xs[i+1]-.5;x++)this.set(x,y,v)}}
 ell(cx,cy,rx,ry,v=1){const s=this.s;if(WARP){rx*=WARP.k(cy);cx=WARP.x(cx,cy)}if(HD){const k=hdk(cy);rx*=k;ry*=cy<=34?k:BDY;[cx,cy]=hd(cx,cy)}cx=(cx+this.ox)*s;cy=(cy+this.oy)*s;rx*=s;ry*=s;for(let y=Math.floor(cy-ry);y<=cy+ry;y++)for(let x=Math.floor(cx-rx);x<=cx+rx;x++){const a=(x+.5-cx)/rx,b=(y+.5-cy)/ry;if(a*a+b*b<=1)this.set(x,y,v)}}
 rect(x,y,w,h,v=1){this.poly([[x,y],[x+w,y],[x+w,y+h],[x,y+h]],v)}
 /* сужающаяся конечность: от точки с шириной w1 к точке с шириной w2 */
 taper(x1,y1,w1,x2,y2,w2,v=1){const dx=x2-x1,dy=y2-y1,l=Math.hypot(dx,dy)||1,nx=-dy/l/2,ny=dx/l/2;
  this.poly([[x1+nx*w1,y1+ny*w1],[x2+nx*w2,y2+ny*w2],[x2-nx*w2,y2-ny*w2],[x1-nx*w1,y1-ny*w1]],v)}
 line(x1,y1,x2,y2,t,v=1){this.taper(x1,y1,t,x2,y2,t,v);if(t>2){this.ell(x1,y1,t/2,t/2,v);this.ell(x2,y2,t/2,t/2,v)}}

 has(x,y){const sx=Math.floor((x+this.ox)*this.s),sy=Math.floor((y+this.oy)*this.s);return sx>=0&&sy>=0&&sx<this.w&&sy<this.h&&!!this.px[sy*this.w+sx]}
 /* слой: истинное 3D-затенение по карте высот (Chamfer DT -> нормали -> Blinn-Phong, полусфера неба, Френель, SSS, AO) */
 layer(color,draw,flat,mat=this.mat){const{w,h,m,px,s}=this,base=rgb(color);m.fill(0);this.bb=[w,h,-1,-1];draw(this);const bb=this.bb;this.bb=null;if(bb[2]<0)return;
  const x0=bb[0],x1=bb[2],y0=bb[1],y1=bb[3],bw=x1-x0+3,bh=y1-y0+3,sz=bw*bh;
  const skipDT=flat||bw<=6||bh<=6;
  const isMetal=mat==='metal',isSkin=mat==='skin',isHair=mat==='hair';
  let dt=_dtBuf,zf=_zfBuf,invBev=1;
  if(!skipDT){
   _ensureDT(sz);dt=_dtBuf;zf=_zfBuf;
   let maxD=0;
   /* 1. Chamfer distance transform внутри ограничивающего прямоугольника */
   for(let ly=0;ly<bh;ly++){const gy=y0-1+ly,row=ly*bw;for(let lx=0;lx<bw;lx++){const gx=x0-1+lx,v=(gx>=0&&gy>=0&&gx<w&&gy<h)?m[gy*w+gx]:0;dt[row+lx]=v?1e5:0}}
   for(let ly=1;ly<bh;ly++){const row=ly*bw,pr=row-bw;for(let lx=1;lx<bw-1;lx++){const i=row+lx;let d=dt[i];if(!d)continue;
    const d1=dt[i-1]+1,d2=dt[pr+lx]+1,d3=dt[pr+lx-1]+1.414,d4=dt[pr+lx+1]+1.414;
    if(d1<d)d=d1;if(d2<d)d=d2;if(d3<d)d=d3;if(d4<d)d=d4;dt[i]=d}}
   for(let ly=bh-2;ly>=0;ly--){const row=ly*bw,nr=row+bw;for(let lx=bw-2;lx>=1;lx--){const i=row+lx;let d=dt[i];if(!d)continue;
    const d1=dt[i+1]+1,d2=dt[nr+lx]+1,d3=dt[nr+lx+1]+1.414,d4=dt[nr+lx-1]+1.414;
    if(d1<d)d=d1;if(d2<d)d=d2;if(d3<d)d=d3;if(d4<d)d=d4;dt[i]=d;if(d>maxD)maxD=d}}
   const bevCap=isMetal?6.2*s:isHair?5.8*s:isSkin?11*s:11.5*s;
   const bev=Math.max(1.4*s,Math.min(Math.max(maxD,1.4*s),bevCap));
   invBev=1/bev;
   /* 2. гладкий сферическо-подушечный профиль высот z = sqrt(1 - (1 - u)^2) */
   for(let i=0;i<sz;i++){const d=dt[i];if(d<=0){zf[i]=0;continue}const u=d*invBev>=1?1:d*invBev,om=1-u;zf[i]=Math.sqrt(1-om*om)}
  }
  const br=base[0],bg=base[1],bb2=base[2],isGreen=bg>br+10&&bg>bb2+6,isWarm=br>=bb2+10;
  const shR=isGreen?12:isWarm?28:15,shG=isGreen?30:isWarm?16:22,shB=isGreen?42:isWarm?46:50;
  const slopeK=isMetal?3.2:isHair?2.6:isSkin?2.1:2.45;
  const formK=flat?0.24:isMetal?0.42:0.52;
  const cx=(x0+x1)*.5,cy=(y0+y1)*.5,invRx=1/Math.max(2,(x1-x0)*.5),invRy=1/Math.max(2,(y1-y0)*.5);
  const grainAmp=isMetal?.024:isSkin?.014:isHair?.045:.052;
  const lum=(br*.299+bg*.587+bb2*.114)/255;
  const isBright=lum>.78;
  const invS=0.18/s;
  /* 3. затенение каждого пикселя и мягкое контактное AO под краем слоя (запись напрямую без аллокаций) */
  const XA=Math.max(0,x0-2),XB=Math.min(w-1,x1+2),YA=Math.max(0,y0-2),YB=Math.min(h-1,y1+2);
  for(let gy=YA;gy<=YB;gy++){const ly=gy-y0+1,row=ly*bw,gyN=(gy-cy)*invRy;for(let gx=XA;gx<=XB;gx++){
   const k=gy*w+gx,v=m[k];
   if(!v){
    if(!flat&&px[k]){
     const n1=((gx>0&&m[k-1])||(gx<w-1&&m[k+1])||(gy>0&&m[k-w])||(gy<h-1&&m[k+w]));
     if(n1){const p=px[k];px[k]=[Math.round(p[0]+(shR-p[0])*.36),Math.round(p[1]+(shG-p[1])*.36),Math.round(p[2]+(shB-p[2])*.36)]}
     else{const n2=((gx>1&&m[k-2])||(gx<w-2&&m[k+2])||(gy>1&&m[k-w*2])||(gy<h-2&&m[k+w*2])||(gx>0&&gy>0&&m[k-w-1])||(gx<w-1&&gy>0&&m[k-w+1])||(gx>0&&gy<h-1&&m[k+w-1])||(gx<w-1&&gy<h-1&&m[k+w+1]));
      if(n2){const p=px[k];px[k]=[Math.round(p[0]+(shR-p[0])*.15),Math.round(p[1]+(shG-p[1])*.15),Math.round(p[2]+(shB-p[2])*.15)]}}
    }
    continue}
   const gxN=(gx-cx)*invRx;
   const gr=(((Math.imul(gx,374761393)+Math.imul(gy,668265263))^(gx*127+gy*311))&255)/255-.5;
   let nx,ny,nz=1.0;
   if(skipDT){nx=gxN*formK+gr*grainAmp;ny=gyN*formK+gr*grainAmp*.8}
   else{const lx=gx-x0+1,i=row+lx;nx=-(zf[i+1]-zf[i-1])*.5*slopeK+gxN*formK+gr*grainAmp;ny=-(zf[i+bw]-zf[i-bw])*.5*slopeK+gyN*formK+gr*grainAmp*.8}
   const nl=Math.sqrt(nx*nx+ny*ny+1);nx/=nl;ny/=nl;nz/=nl;
   const ndotlRaw=nx*_L1x+ny*_L1y+nz*_L1z;
   const ndotl=ndotlRaw>0?ndotlRaw:0;
   const wdiff=Math.max(0,(ndotlRaw+(isSkin?.44:.32))/(isSkin?1.44:1.32));
   const ndothRaw=nx*_H1x+ny*_H1y+nz*_H1z,ndoth=ndothRaw>0?ndothRaw:0;
   const fillRaw=nx*_L2x+ny*_L2y+nz*_L2z,fill=fillRaw>0?fillRaw:0;
   const hemi=.5-.5*ny;
   const omz=1-nz>0?1-nz:0,fres=omz*omz;
   const rimSide=Math.max(0,.32-nx*.55-ny*.65);
   let rOut=br,gOut=bg,bOut=bb2;
   const ow=1-wdiff;
   const shAmt=flat?clamp(ow*.38,0,.38):clamp(ow*(isMetal?.74:.64)*(0.86+0.14*ow),0,.76);
   rOut+=(shR-rOut)*shAmt;gOut+=(shG-gOut)*shAmt;bOut+=(shB-bOut)*shAmt;
   const sunAmt=flat?wdiff*.16:ndotl*(isMetal?.36:isSkin?.24:.30);
   rOut+=(255-rOut)*sunAmt;gOut+=(240-gOut)*sunAmt;bOut+=(204-bOut)*sunAmt;
   const skyAmt=hemi*fill*(isMetal?.22:.14);
   rOut+=(150-rOut)*skyAmt;gOut+=(194-gOut)*skyAmt;bOut+=(255-bOut)*skyAmt;
   const grdAmt=(1-hemi)*(flat?.04:.10);
   rOut+=(184-rOut)*grdAmt;gOut+=(138-gOut)*grdAmt;bOut+=(96-bOut)*grdAmt;
   if(isMetal){
    const band=Math.sin(ny*4.4+nx*1.6);
    if(band>0){const ba=band*(flat?.08:.16);rOut+=(248-rOut)*ba;gOut+=(250-gOut)*ba;bOut+=(255-bOut)*ba}
    else{const da=-band*(flat?.06:.14);rOut+=(22-rOut)*da;gOut+=(28-gOut)*da;bOut+=(48-bOut)*da}
    const nh2=ndoth*ndoth,nh4=nh2*nh2,nh5=nh4*ndoth,nh20=nh4*nh4*nh4*nh4*nh4;
    const spec=nh20*(isBright?.68:1.05)+nh5*.26;
    const sp=clamp(flat?spec*.45:spec,0,.94);
    rOut+=(255-rOut)*sp;gOut+=(252-gOut)*sp;bOut+=(240-bOut)*sp;
    const rm=clamp(fres*(.28+.32*rimSide),0,.55);
    rOut+=(228-rOut)*rm;gOut+=(238-gOut)*rm;bOut+=(255-bOut)*rm;
   }else if(isSkin){
    const tDiff=ndotlRaw-.14,sss=Math.exp(-tDiff*tDiff*18)*.26;
    rOut+=(255-rOut)*sss;gOut+=(126-gOut)*sss*.8;bOut+=(94-bOut)*sss*.6;
    const nh2=ndoth*ndoth,nh4=nh2*nh2,nh10=nh4*nh4*nh2;
    const sp=clamp(nh10*.18,0,.28);
    rOut+=(255-rOut)*sp;gOut+=(244-gOut)*sp;bOut+=(228-bOut)*sp;
    const rm=clamp(fres*.20*rimSide,0,.28);
    rOut+=(255-rOut)*rm;gOut+=(220-gOut)*rm;bOut+=(192-bOut)*rm;
   }else if(isHair){
    const hBand=Math.max(0,1-Math.abs(ny+.32+Math.sin(gx*invS)*.08)*2.5);
    const hb3=hBand*hBand*hBand,nh2=ndoth*ndoth,nh4=nh2*nh2,nh12=nh4*nh4*nh4;
    const sp=clamp(hb3*.46+nh12*.2,0,.62);
    rOut+=(255-rOut)*sp;gOut+=(248-gOut)*sp;bOut+=(228-bOut)*sp;
    const rm=clamp(fres*.24*rimSide,0,.34);
    rOut+=(236-rOut)*rm;gOut+=(242-gOut)*rm;bOut+=(255-bOut)*rm;
   }else{
    const nh2=ndoth*ndoth,nh6=nh2*nh2*nh2;
    const vel=clamp(nh6*(flat?.08:.16)+fres*(.20+.22*rimSide),0,.38);
    rOut+=(252-rOut)*vel;gOut+=(244-gOut)*vel;bOut+=(220-bOut)*vel;
   }
   if(!skipDT){const edgeLift=clamp((1-dt[row+gx-x0+1]*invBev)*.06,0,.06);rOut+=(240-rOut)*edgeLift;gOut+=(236-gOut)*edgeLift;bOut+=(226-bOut)*edgeLift}
   if(v>1){const bt=v===2?-.36:v===3?.24:.44;if(bt<0){const q=-bt;rOut+=(shR-rOut)*q;gOut+=(shG-gOut)*q;bOut+=(shB-bOut)*q}else{rOut+=(255-rOut)*bt;gOut+=(248-gOut)*bt;bOut+=(228-bOut)*bt}}
   px[k]=[clamp(Math.round(rOut),0,255),clamp(Math.round(gOut),0,255),clamp(Math.round(bOut),0,255)]}}}
 dot(color,x,y,w=1,h=1){const c=rgb(color),s=this.s;if(WARP){w*=WARP.k(y);x=WARP.x(x,y)}if(HD){const k=hdk(y);w*=k;h*=y<=34?k:BDY;[x,y]=hd(x,y)}x+=this.ox;y+=this.oy;for(let j=Math.round(y*s);j<Math.round((y+h)*s);j++)for(let i=Math.round(x*s);i<Math.round((x+w)*s);i++)if(i>=0&&j>=0&&i<this.w&&j<this.h)this.px[j*this.w+i]=c}
 /* чёткий антиалиасинг-край без чёрной обводки: направленный тёплый рим-свет слева-сверху и мягкая тень справа-снизу */
 doneAnime(){const{w,h,px}=this,c=cv(w,h),g=c.getContext('2d'),d=g.createImageData(w,h),a=d.data;
  const offs=[[-1,0,1],[1,0,1],[0,-1,1],[0,1,1],[-1,-1,.5],[1,-1,.5],[-1,1,.5],[1,1,.5]];
  for(let y=0;y<h;y++){const y0=y*w,hasU=y>0,hasD=y<h-1;for(let x=0;x<w;x++){const k=y0+x,p=px[k];if(p){const q=k*4;a[q]=p[0];a[q+1]=p[1];a[q+2]=p[2];a[q+3]=255;continue}
   /* быстрый пропуск пустого фона вдали от силуэта */
   if(!((x>0&&px[k-1])||(x<w-1&&px[k+1])||(hasU&&px[k-w])||(hasD&&px[k+w])))continue;
   let wSum=0,rS=0,gS=0,bS=0,nx=0,ny=0;
   for(let i=0;i<8;i++){const o=offs[i],xx=x+o[0],yy=y+o[1];if(xx<0||yy<0||xx>=w||yy>=h)continue;const np=px[yy*w+xx];if(!np||np.nol)continue;const wt=o[2];wSum+=wt;rS+=np[0]*wt;gS+=np[1]*wt;bS+=np[2]*wt;nx-=o[0]*wt;ny-=o[1]*wt}
   if(wSum>0){const nl=Math.sqrt(nx*nx+ny*ny)||1;nx/=nl;ny/=nl;const sun=(nx*_L1x+ny*_L1y)*.5+.5;
    let r=rS/wSum,gg=gS/wSum,b=bS/wSum;
    if(sun<.5){const sh=(.5-sun)*.46;r+=(OUT[0]-r)*sh;gg+=(OUT[1]-gg)*sh;b+=(OUT[2]-b)*sh}
    else{const lt=(sun-.5)*.22;r+=(255-r)*lt;gg+=(246-gg)*lt;b+=(224-b)*lt}
    const q=k*4;a[q]=clamp(Math.round(r),0,255);a[q+1]=clamp(Math.round(gg),0,255);a[q+2]=clamp(Math.round(b),0,255);a[q+3]=Math.round(clamp(wSum*.34,0,.78)*255)}}}
  g.putImageData(d,0,0);if(this.res)c.k=this.res;return c}
 done(){return this.doneAnime()}}
const hex=a=>'#'+a.map(v=>v.toString(16).padStart(2,'0')).join('');

/* ===== СНАРЯЖЕНИЕ ===== */
const steel=r=>r===0?'#8f8780':r===4?'#f2c23c':r===5?'#5c2838':hex(mix(rgb('#d9e4f0'),rgb(RANKS[r].main),.3));
const plateCol=r=>r===0?'#76665a':r===4?'#dca32a':RANKS[r].main;
/* оружие: u вдоль оси к острию, v поперёк; ang: 0 вверх, по часовой */
function drawWeapon(A,it,hx,hy,ang,wc){if(it.dz)return drawWeaponDz(A,it,hx,hy,ang,wc);const r=it.r,R=it.pal||RANKS[r],s=Math.sin(ang),c=Math.cos(ang),metal=steel(r),ws=wc?wc.ws||1:1,bu=wc?wc.butt||1:1;
 const P=(u,v)=>{const uu=u<0?u*bu:u;return[hx+(uu*1.08*s+v*.92*c)*ws,hy-(uu*1.08*c-v*.92*s)*ws]};
 const poly=(col,pts,mat='metal')=>A.layer(col,a=>a.poly(pts.map(p=>P(...p))),false,mat);
 const seg=(col,u1,v1,u2,v2,t,mat='cloth')=>A.layer(col,a=>a.line(...P(u1,v1),...P(u2,v2),t*ws),false,mat);
 const gem=(u,v,big)=>{const[x,y]=P(u,v),q=(big?3:2)*ws;A.layer(R.trim,a=>a.ell(x,y,q+ws,q+ws),false,'metal');A.layer(R.gem,a=>a.ell(x,y,q,q),false,'metal');A.dot('#ffffff',Math.round(x-1),Math.round(y-1))};
 const wrap=(a,b)=>{for(let u=a;u<b;u+=2){const[x,y]=P(u,0);A.dot('#c79a62',Math.round(x),Math.round(y))}};
 if(it.fam==='sword'){const L=25+r*1.4,w=2.2+r*.38;
  seg('#5a3426',-6,0,3,0,2.6);wrap(-4,3);
  if(r===5)poly(metal,[[4,-w],[10,-w-3],[12,-w],[19,-w-3],[21,-w],[L-7,-w-3],[L,0],[L-7,w+3],[21,w],[19,w+3],[12,w],[10,w+3],[4,w]]);
  else if(r>=3)poly(metal,[[4,-w*.8],[L*.55,-w*.7],[L-7,-w-1.5],[L,0],[L-7,w+1.5],[L*.55,w*.7],[4,w*.8]]);
  else poly(metal,[[4,-w],[L-5,-w*.85],[L,0],[L-5,w*.85],[4,w]]);
  poly(hex(mix(rgb(metal),[255,255,255],.4)),[[5,-w*.75],[L-4,-.4],[5,0]]);
  if(r>=2)seg(r===5?R.trim:R.gem,7,.4,L-7,.4,r===5?2:1,'metal');
  const g=4+r*.9;poly(R.trim,[[1,-g],[4,-g-(r>=3?3:0)],[5,-g+1],[6,-2],[6,2],[5,g-1],[4,g+(r>=3?3:0)],[1,g],[3,1],[3,-1]]);
  if(r>=2)gem(3.5,0,r>=4);poly(R.trim,[[-6,-2],[-9,0],[-6,2],[-5,0]])}
 else if(it.fam==='axe'){const L=22+r*1.8;seg('#6b4128',-8,0,L+1,0,2.8);wrap(-7,3);
  const head=d=>{poly(metal,[[L-9-r*.6,d*1.5],[L-12-r,d*(7+r*.8)],[L-8,d*(10+r*.8)],[L-2,d*(11+r)],[L+3+r*.5,d*(8+r*.8)],[L-1,d*4],[L+1,d*1.5]]);
   seg(hex(mix(rgb(metal),[255,255,255],.55)),L-11-r,d*(7+r*.8),L+2+r*.4,d*(8+r*.8),1.2,'metal')};
  head(1);if(r>=2)head(-1);else poly(metal,[[L-7,-1],[L-5,-6],[L-2,-1]]);
  poly(R.trim,[[L-10,-2.4],[L+1,-2.4],[L+1,2.4],[L-10,2.4]]);poly(metal,[[L+1,-1.6],[L+7+r*.5,0],[L+1,1.6]]);
  if(r>=3)gem(L-4,0,r>=4);if(r>=4)for(const d of[-1,1])seg(R.gem,L-8,d*5,L-3,d*(8+r*.6),1,'metal')}
 else if(it.fam==='hammer'){const L=21+r*1.5,w=6+r*.8;seg('#6b4128',-8,0,L,0,3);wrap(-7,3);
  poly(metal,[[L-4,-w],[L-2,-w-1.5],[L+6,-w-1.5],[L+8,-w],[L+8,w],[L+6,w+1.5],[L-2,w+1.5],[L-4,w],[L-3,0]]);
  seg(R.trim,L-2,-w,L-2,w,2,'metal');seg(R.trim,L+5,-w,L+5,w,2,'metal');poly(metal,[[L+8,-2],[L+12+r,0],[L+8,2]]);
  if(r>=2)gem(L+1.5,0,r>=4);if(r>=4)for(const d of[-1,1])poly(R.gem,[[L-1,d*(w+1)],[L+2,d*(w+7)],[L+4,d*(w+1)]])}
 else if(it.fam==='dagger'){const L=15+r*1.3,w=1.8+r*.3;seg('#4a2b22',-4,0,3,0,2.4);
  poly(metal,r>=3?[[3,-w],[L*.55,-w-2],[L*.8,-w],[L,2],[L*.75,w*.6],[L*.55,w-1],[L*.4,w],[3,w]]:[[3,-w],[L-6,-w],[L,0],[L-6,w],[3,w]]);
  poly(hex(mix(rgb(metal),[255,255,255],.45)),[[4,-w*.7],[L-4,0],[4,0]]);if(r>=2)seg(R.gem,5,.3,L-6,.3,1,'metal');
  poly(R.trim,[[1,-4-r*.5],[4,-2.5],[4,2.5],[1,4+r*.5],[2.5,0]]);if(r>=2)gem(-5,0,r>=4)}
 else if(it.fam==='wand'){const L=14+r;seg(r<2?'#7a5230':R.trim,-5,0,L,0,2.4,r<2?'cloth':'metal');
  if(r>=3)for(const d of[-1,1])poly(R.trim,[[L,d*2],[L+3,d*(7+r*.5)],[L+11,d*5],[L+5,d*4],[L+4,d*2]]);
  poly(R.gem,[[L,0],[L+4,-3-r*.2],[L+9+r*.4,0],[L+4,3+r*.2]]);gem(L+3,0);if(r>=1)seg(R.trim,L-1,-3,L-1,3,2,'metal');
  if(r>=4){seg(R.trim,L+10,0,L+16,0,1.6,'metal');seg(R.trim,L+13,-3,L+13,3,1.6,'metal')}}
 else if(it.fam==='staff'){const L=(wc&&wc.L)||28+r*1.5,wood=r<2?'#7a4e30':r===5?'#452029':R.main;seg(wood,-14,0,L,0,2.8);wrap(-3,6);
  poly(R.trim,[[-14,-2],[-19,0],[-14,2]]);
  if(r===0){seg(wood,L,0,L+3,4,2.6);seg(wood,L+3,4,L+7,2,2);gem(L+3,-1)}
  else{for(const d of[-1,1]){seg(r>=2?R.trim:wood,L-2,d*1,L+3,d*(5+r*.4),2.4,'metal');seg(r>=2?R.trim:wood,L+3,d*(5+r*.4),L+11,d*3,1.8,'metal')
     ;if(r>=3)poly(R.trim,[[L+1,d*5],[L-2,d*(10+r*.6)],[L+5,d*6]])}
   poly(R.gem,[[L+1,0],[L+6,-3.5-r*.2],[L+11+r*.5,0],[L+6,3.5+r*.2]]);gem(L+5,0);seg(R.trim,L-5,-2.5,L-5,2.5,2,'metal');if(r>=4)gem(L+17,0,r===5)}}
 else if(it.fam==='totem'){const L=(wc&&wc.L)||26+r*1.3;seg(r>=4?R.trim:'#6e4428',-14,0,L,0,3);wrap(-3,6);
  poly(r<2?'#9a7452':R.main,[[L-3,-3],[L+2,-6-r*.4],[L+9,-5],[L+13,-2],[L+13,2],[L+9,5],[L+2,6+r*.4],[L-3,3]],'cloth');
  for(const d of[-1,1]){gem(L+5,d*2.4);if(r>=2)poly('#efe2c2',[[L+9,d*4],[L+13,d*(9+r*.5)],[L+19,d*(10+r*.5)],[L+14,d*7],[L+12,d*3]],'cloth')}
  for(let i=0;i<1+(r>>1);i++){const u=L-6-i*5;seg('#3a241c',u,-1,u-3,-6,1);poly(i%2?R.trim:R.gem,[[u-2,-4],[u-9,-8-i],[u-11,-6-i],[u-5,-3]],'cloth')}
  if(r>=3)gem(L+17,0,r>=4)}
 else{const H=18+r*1.8,wood=r<2?'#8a5430':r===5?'#9a1834':R.main;
  seg('#f0ead6',H,-3,0,-5,.9);seg('#f0ead6',0,-5,-H,-3,.9);
  for(const d of[1,-1]){seg(wood,0,3,d*H*.35,6,3);seg(wood,d*H*.35,6,d*H*.75,3.5,2.4);seg(wood,d*H*.75,3.5,d*H,-3,1.8);seg(R.trim,d*H*.35,5,d*H*.45,5,3.6,'metal');
   if(r>=2)poly(R.trim,[[d*H*.45,6],[d*H*.6,10+r],[d*H*.66,4]]);if(r>=4)poly(R.gem,[[d*H*.8,1],[d*(H+6),3],[d*H,-3]])}
  seg('#5a3426',-4,3,4,3,3.6);if(r>=3)gem(0,4.5,r>=4)}}
function drawShield(A,it,x,y,opt){if(it.sz)return drawShieldS(A,it,x,y,opt);const r=it.r,R=it.pal||RANKS[r],w=8+r*.55,h=12+r*.8,
 pts=r<2?[[x-w+3,y-10],[x+w-3,y-10],[x+w,y-5],[x+w,y+5],[x+w-4,y+10],[x,y+12],[x-w+4,y+10],[x-w,y+5],[x-w,y-5]]
   :[[x-w,y-h+3],[x-w*.45,y-h+2],[x,y-h-(r>=3?3:0)],[x+w*.45,y-h+2],[x+w,y-h+3],[x+w-1,y+1],[x+w*.55,y+h*.65],[x,y+h+1],[x-w*.55,y+h*.65],[x-w+1,y+1]];
 const inner=(k,col,mat)=>A.layer(col,a=>a.poly(pts.map(([px,py])=>[x+(px-x)*k,y+(py-y)*k])),false,mat);
 if(r>=4)A.layer(R.trim,a=>{for(const d of[-1,1])a.poly([[x+d*(w-1),y-h+6],[x+d*(w+7),y-h-3],[x+d*(w+3),y-h+6],[x+d*(w+6),y-h+7],[x+d*(w+1),y],[x+d*(w-1),y+3]])},false,'metal');
 A.layer(r<1?'#8a6a50':R.trim,a=>a.poly(pts),false,'metal');
 if(r<2){inner(.78,r?R.main:'#80603f','cloth');for(const d of[-4,0,4])A.dot('#4a2c1c',x+d,y-7,1,15);A.layer(r?R.trim:'#8f8780',a=>a.ell(x,y,3,3),false,'metal');for(const[p,q]of[[-6,-6],[5,-6],[-6,5],[5,5]])A.dot('#e8dcc4',x+p,y+q);return}
 inner(.8,plateCol(r),'metal');inner(.55,r===5?'#2c1420':R.cloth,'cloth');
 A.layer(R.trim,a=>{if(r===5){a.line(x-5,y-6,x,y,2);a.line(x+5,y-6,x,y,2);a.line(x,y,x,y+8,2)}else{a.rect(x-1,y-h+5,2,h*2-10);a.rect(x-w+4,y-2,w*2-8,2)}},false,'metal');
 A.layer(R.gem,a=>a.poly([[x,y-6-(r>=4?1:0)],[x+3+(r>=4?1:0),y-1],[x,y+4],[x-3-(r>=4?1:0),y-1]]),false,'metal');A.dot('#ffffff',x-1,y-4)}
const DY={PL:'#e2e8f2',PLH:'#f9fcff',PLD:'#8a96aa',PLDD:'#465266',CR:'#8e1824',CRH:'#c62f3d',CRD:'#480910',GD:'#d4ae64',GDH:'#f8e6b4',GDD:'#7c5922',EM:'#1da88c',EMH:'#7ef7d8',EMD:'#0b4b3d'};
function dynastyCape(A,dir,Y,sw){const side=dir==='s',b=Y+82;
 const pts=side?[[44,Y+34],[51,Y+35],[49,Y+52],[45,b],[35,b+2],[23-sw*2,b-3],[32-sw,Y+58],[39,Y+41]]
  :[[36,Y+34],[60,Y+34],[66,Y+54],[70+sw,b-4],[62,b+2],[54,b-1],[48,b+3],[42,b-1],[34,b+2],[26-sw,b-4],[30,Y+54]];
 A.layer(DY.CR,a=>a.poly(pts));
 /* светлая жемчужно-серебряная кайма и золотая вышивка */
 if(!side){
  A.layer(DY.PL,a=>a.poly([[39,Y+35],[57,Y+35],[62,Y+54],[66+sw,b-5],[61,b-2],[57,Y+54],[54,Y+38],[42,Y+38],[39,Y+54],[35,b-2],[30-sw,b-5],[34,Y+54]]),false,'metal');
  A.layer(DY.CRD,a=>a.poly([[44,Y+42],[48,b-4],[41,b-2]]),true);
  A.layer(DY.CRD,a=>a.poly([[52,Y+42],[55,b-2],[48,b-4]]),true);
  A.layer(DY.CRH,a=>a.poly([[47,Y+44],[49,Y+44],[50,b-7],[46,b-7]]),true);
  /* золотая окантовка подола и орлиная эмблема с изумрудом */
  A.layer(DY.GD,a=>{const lo=pts.slice(3,10);for(let i=1;i<lo.length;i++)a.line(lo[i-1][0],lo[i-1][1]-1.2,lo[i][0],lo[i][1]-1.2,2)},false,'metal');
  if(dir==='u'){
   A.layer(DY.GD,a=>a.poly([[48,Y+48],[58,Y+42],[55,Y+51],[60,Y+55],[52,Y+56],[48,Y+66],[44,Y+56],[36,Y+55],[41,Y+51],[38,Y+42]]),false,'metal');
   A.layer(DY.PLH,a=>a.poly([[48,Y+51],[52,Y+54],[48,Y+61],[44,Y+54]]),false,'metal');
   A.layer(DY.EM,a=>a.poly([[48,Y+52],[50.5,Y+55],[48,Y+58.5],[45.5,Y+55]]),false,'metal');
   A.dot(DY.EMH,47,Y+53.5,1.2,1.2)}
  for(const x of[38,58]){A.layer(DY.GD,a=>a.ell(x,Y+36,3.2,2.4),false,'metal');A.dot(DY.EM,x-1,Y+35,1.6,1.6)}
 }else{
  A.layer(DY.GD,a=>{a.line(45,b-1,24-sw*2,b-4,2);a.line(39,Y+42,32-sw,Y+58,1.5)},false,'metal');
  A.layer(DY.PL,a=>a.poly([[41,Y+44],[36,Y+62],[29-sw*1.5,b-5],[32-sw*1.5,b-4],[39,Y+62],[43,Y+45]]),false,'metal')}}
const DR={OB:'#252128',OBH:'#463f4c',OBD:'#131016',GM:'#5e5a68',GMH:'#a4a0b2',GMD:'#34313b',SC:'#bd311d',SCH:'#ef6634',SCD:'#69150d',GL:'#ffae42',GLH:'#fff2ae'};
function draconicCape(A,dir,Y,sw){const side=dir==='s',b=Y+81;
 const pts=side?[[44,Y+34],[50,Y+35],[48,Y+52],[43,b-2],[35,b+2],[28,b-6],[21-sw*2,b-1],[31-sw,Y+56],[39,Y+40]]
  :[[38,Y+34],[58,Y+34],[64,Y+52],[70+sw,b-5],[61,b-1],[55,b-8],[48,b+3],[41,b-8],[35,b-1],[26-sw,b-5],[32,Y+52]];
 A.layer(DR.OB,a=>a.poly(pts));
 if(!side){
  A.layer(DR.SCD,a=>a.poly([[41,Y+36],[55,Y+36],[59,Y+52],[66+sw,b-6],[60,b-4],[56,Y+54],[52,Y+39],[44,Y+39],[40,Y+54],[36,b-4],[30-sw,b-6],[37,Y+52]]));
  A.layer(DR.GMD,a=>a.poly([[45,Y+41],[51,Y+41],[53,b-9],[48,b-1],[43,b-9]]),true);
  A.layer(DR.SC,a=>{const lo=pts.slice(3,10);for(let i=1;i<lo.length;i++)a.line(lo[i-1][0],lo[i-1][1]-1.4,lo[i][0],lo[i][1]-1.4,2.1)},false,'metal');
  A.layer(DR.SCH,a=>{a.line(39,Y+37,33,Y+53,1.5);a.line(57,Y+37,63,Y+53,1.5)},false,'metal');
  if(dir==='u'){
   A.layer(DR.GM,a=>a.poly([[48,Y+47],[57,Y+42],[54,Y+51],[59,Y+55],[52,Y+57],[48,Y+67],[44,Y+57],[37,Y+55],[42,Y+51],[39,Y+42]]),false,'metal');
   A.layer(DR.SC,a=>a.poly([[48,Y+49],[52,Y+55],[48,Y+63],[44,Y+55]]),false,'metal');
   A.layer(DR.GL,a=>a.ell(48,Y+55.5,1.8,3.2),false,'metal');
   A.dot(DR.GLH,47.5,Y+54.5,1,1.6)}
  for(const x of[39,57]){A.layer(DR.SC,a=>a.ell(x,Y+35.5,3.2,2.4),false,'metal');A.layer(DR.GL,a=>a.ell(x,Y+35.5,1.2,1.6),false,'metal')}
 }else{
  A.layer(DR.SC,a=>{a.line(43,b-2,22-sw*2,b-2,2.0);a.line(39,Y+41,31-sw,Y+56,1.6)},false,'metal');
  A.layer(DR.GM,a=>a.poly([[42,Y+42],[36,Y+59],[29-sw*1.5,b-5],[33-sw*1.5,b-5],[39,Y+60],[44,Y+43]]),false,'metal')}}
const AR={IV:'#ebe8f0',IVH:'#ffffff',IVD:'#a8a4b8',CR:'#8b172c',CRH:'#c42e48',CRD:'#480916',GD:'#d0a564',GDH:'#f8e6b4',GDD:'#7c5922',BL:'#2daee6',BLH:'#a6f2ff',BLD:'#145a80',MK:'#4f576a',MKH:'#c8d2ea',MKD:'#222634'};
function arcanaCape(A,dir,Y,sw){const side=dir==='s',b=Y+82;
 const pts=side?[[44,Y+34],[50,Y+35],[49,Y+52],[44,b-1],[35,b+2],[23-sw*2,b-3],[32-sw,Y+57],[39,Y+41]]
  :[[38,Y+34],[58,Y+34],[64,Y+53],[68+sw,b-5],[60,b+1],[54,b-3],[48,b+3],[42,b-3],[36,b+1],[28-sw,b-5],[32,Y+53]];
 A.layer(AR.CR,a=>a.poly(pts));
 if(!side){
  A.layer(AR.IV,a=>a.poly([[40,Y+35],[56,Y+35],[61,Y+53],[65+sw,b-6],[60,b-3],[56,Y+54],[53,Y+38],[43,Y+38],[40,Y+54],[36,b-3],[31-sw,b-6],[35,Y+53]]),false,'metal');
  A.layer(AR.CRD,a=>a.poly([[44,Y+42],[48,b-4],[41,b-2]]),true);
  A.layer(AR.CRD,a=>a.poly([[52,Y+42],[55,b-2],[48,b-4]]),true);
  A.layer(AR.GD,a=>{const lo=pts.slice(3,10);for(let i=1;i<lo.length;i++)a.line(lo[i-1][0],lo[i-1][1]-1.2,lo[i][0],lo[i][1]-1.2,1.8)},false,'metal');
  if(dir==='u'){
   A.layer(AR.GD,a=>a.poly([[48,Y+47],[58,Y+42],[54,Y+51],[59,Y+55],[52,Y+57],[48,Y+67],[44,Y+57],[37,Y+55],[42,Y+51],[38,Y+42]]),false,'metal');
   A.layer(AR.IVH,a=>a.poly([[48,Y+50],[52,Y+54],[48,Y+62],[44,Y+54]]),false,'metal');
   A.layer(AR.BL,a=>a.poly([[48,Y+51.5],[50.5,Y+55],[48,Y+59],[45.5,Y+55]]),false,'metal');
   A.dot(AR.BLH,47.2,Y+53.5,1.1,1.1)}
  for(const x of[39,57]){A.layer(AR.GD,a=>a.ell(x,Y+35.5,3.0,2.2),false,'metal');A.dot(AR.BL,x-.8,Y+34.8,1.5,1.5)}
 }else{
  A.layer(AR.GD,a=>{a.line(44,b-1,24-sw*2,b-3,1.8);a.line(39,Y+41,32-sw,Y+57,1.4)},false,'metal');
  A.layer(AR.IV,a=>a.poly([[41,Y+43],[36,Y+61],[29-sw*1.5,b-5],[32-sw*1.5,b-4],[39,Y+61],[43,Y+44]]),false,'metal')}}
function drawCape(A,it,dir,Y,sw){if(it&&it.dyn)return dynastyCape(A,dir,Y,sw);if(it&&it.drac)return draconicCape(A,dir,Y,sw);if(it&&it.arc)return arcanaCape(A,dir,Y,sw);const r=it.r,R=it.pal||RANKS[r],cl=it.cls&&r>=2?it.cls:null,ragged=r===0||cl==='dancer'||(['rogue','shaman','barb','archer'].includes(cl)!==((it.sv||0)===2)),col=cl==='barb'?'#8a6a44':R.cloth,len=(39+r*1.6)*(cl==='barb'?.55:cl==='archer'?.7:1)*[1,.82,1.12,.94][it.sv||0],b=Y+36+len;
 let pts=dir==='s'?[[45,Y+35],[51,Y+36],[49,Y+52],[46,b-3],[38,b],[30-r-sw*3,b-2],[36-sw*2,Y+58],[41,Y+42]]
   :[[40,Y+35],[56,Y+35],[60,Y+52],[63+r*.8+sw,b-2],[56,b+1],[48,b-1],[40,b+1],[33-r*.8-sw,b-2],[36,Y+52]];
 if(ragged)pts=dir==='s'?[...pts.slice(0,3),[46,b-9],[41,b-3],[39,b-10],[33,b-4],[36,Y+58],pts[7]]:[...pts.slice(0,3),[61,b-4],[56,b-9],[53,b-1],[48,b-8],[43,b],[40,b-6],[35,b-3],pts[8]];
 if(r===5&&!ragged)pts=dir==='s'?[pts[0],pts[1],pts[2],[47,b],[43,b-9],[38,b+2],[34,b-8],[22-sw*3,b],[32,Y+60],pts[7]]
   :[[40,Y+35],[56,Y+35],[68+sw,Y+60],[73+sw,b-8],[65,b-12],[62,b+2],[55,b-7],[48,b+3],[41,b-7],[34,b+2],[31,b-12],[23-sw,b-8],[28-sw,Y+60]];
 A.layer(col,a=>a.poly(pts));
 const folds=dir==='s'?[[44,40,b-4,3],[41,35,b-3,4]]:[[43,38,b-4,5],[48,48,b-6,3],[53,58,b-4,5]];
 for(const[x0,x1,y1,w]of folds){A.layer(hex(mix(rgb(col),[20,6,40],.34)),a=>a.poly([[x0,Y+42],[x1-w/2-sw,y1],[x1+w/2-sw,y1-1]]),true);A.layer(hex(mix(rgb(col),[255,225,170],.2)),a=>a.poly([[x0-1,Y+44],[x1-w-sw,y1-3],[x1-w/2-sw,y1-2]]),true)}
 if(r>=2){const low=pts.filter(p=>p[1]>b-13);A.layer(R.trim,a=>low.slice(1).forEach((p,i)=>a.line(low[i][0],low[i][1]-1,p[0],p[1]-1,1.6)),false,'metal')}
 if(r>=3&&dir==='u'){A.layer(R.trim,a=>a.poly([[48,Y+46],[54,Y+56],[48,Y+68],[42,Y+56]]),false,'metal');A.layer(col,a=>a.poly([[48,Y+50],[51,Y+56],[48,Y+63],[45,Y+56]]));A.layer(R.gem,a=>a.ell(48,Y+56,2,3),false,'metal')}
 if(r>=1&&dir!=='s')for(const x of[40,56])A.layer(R.trim,a=>a.ell(x,Y+37,2,2),false,'metal')}
/* нога: бедро, голень, сапог */
const SOFT={barb:'#5a3e2c',rogue:'#2a2036',archer:'#5e4a2a',shaman:'#6a5236'};
const softCol=(it,R)=>SOFT[it.cls]||(it.cls==='mage'?hex(mix(rgb(R.cloth),[10,8,30],.28)):R.cloth);
function drawLeg(A,l,b,skin,hx,kx,fx,footY,side){
 const hy=footY-32,ky=footY-16,lDyn=!!(l&&l.dyn),bDyn=!!(b&&b.dyn),lDrac=!!(l&&l.drac),bDrac=!!(b&&b.drac),lArc=!!(l&&l.arc),bArc=!!(b&&b.arc);
 if(lArc){
  const o=side?1:(hx<48?-1:1);
  /* жемчужно-белые шёлковые леггинсы с бордовой филигранью */
  A.layer(AR.IV,a=>{a.taper(hx,hy,8.6,kx,ky,5.6);a.taper(kx,ky,5.4,fx,footY-4,3.8)},false,'cloth');
  A.layer(AR.IVH,a=>{a.taper(hx+o*.3,hy+2,3.6,kx+o*.2,ky,2.2);a.taper(kx,ky+2,2.4,fx,footY-5,1.6)},true,'cloth');
  A.layer(AR.CR,a=>{a.line(hx+o*.4,hy+3,kx+o*.2,ky-2,1.0);a.line(kx-o*.8,ky+3,fx-o*.5,footY-6,.9);a.line(kx+o*1.0,ky+3,fx+o*.7,footY-6,.9)},true,'cloth');
  /* золотые наколенные медальоны с голубым кристаллом */
  A.layer(AR.GD,a=>a.poly([[kx,ky-3.4],[kx+o*3.2,ky],[kx,ky+3.8],[kx-o*3.0,ky]]),false,'metal');
  A.layer(AR.BL,a=>a.ell(kx,ky,1.2,1.5),false,'metal');
  A.dot(AR.BLH,kx-.4,ky-.6,.6,.6);
 }else if(lDrac){
  const o=side?1:(hx<48?-1:1);
  /* тёмная обсидиановая кожа на бедре и внутренней части ног */
  A.layer(DR.OB,a=>{a.taper(hx,hy,8.8,kx,ky,5.6);a.taper(kx,ky,5.6,fx,footY-4,3.8)},false,'cloth');
  /* огненно-красные драконьи щитки на внешней части бедра с острыми шипами вверх */
  A.layer(DR.SCD,a=>a.poly([[hx+o*.2,hy+4],[hx+o*4.8,hy-1],[hx+o*7.2,hy-7.2],[hx+o*6.2,hy+3],[hx+o*7.8,hy+1],[kx+o*4.2,ky-2],[kx-o*.8,ky-1]]),false,'metal');
  A.layer(DR.SC,a=>a.poly([[hx+o*.8,hy+5],[hx+o*4.6,hy+1],[hx+o*6.4,hy-5.0],[hx+o*5.4,hy+3.8],[kx+o*3.8,ky-2],[kx-.4*o,ky-1]]),false,'metal');
  A.layer(DR.SCH,a=>a.poly([[hx+o*2.2,hy+4],[hx+o*5.0,hy-1],[hx+o*4.5,hy+6.5],[kx+o*2.4,ky-3]]),true,'metal');
  /* тёмно-стальные ребристые полосы и диагональная броня */
  A.layer(DR.GM,a=>{a.line(hx-o*3.4,hy+6,hx+o*4.6,hy+2,1.5);a.line(hx-o*2.8,hy+10.5,hx+o*4.4,hy+6.5,1.4)},false,'metal');
  /* огненно-красные ребристые поножи и стальная обводка */
  A.layer(DR.SC,a=>a.taper(kx+o*.4,ky+2,6.0,fx+o*.3,footY-5,4.2),false,'metal');
  A.layer(DR.SCH,a=>a.taper(kx+o*.6,ky+2,2.6,fx+o*.4,footY-6,1.8),true,'metal');
  A.layer(DR.OBD,a=>{a.line(kx-o*2.6,ky+6,kx+o*3.2,ky+5,1.1);a.line(kx-o*2.2,ky+10,kx+o*2.8,ky+9,1.1)},false,'cloth');
  A.layer(DR.GM,a=>a.poly([[kx+o*2.5,ky+2],[kx+o*5.6,ky-1],[kx+o*4.2,ky+8],[kx+o*1.8,ky+7]]),false,'metal');
  /* острые угловатые стальные наколенники с огненным бликом */
  A.layer(DR.GMD,a=>a.poly([[kx,ky-4.8],[kx+o*4.5,ky-2.5],[kx+o*4.8,ky+2.8],[kx,ky+5.4],[kx-o*3.8,ky+2.4],[kx-o*3.6,ky-2.2]]),false,'metal');
  A.layer(DR.GM,a=>a.poly([[kx,ky-4.0],[kx+o*3.8,ky-1.8],[kx+o*3.8,ky+2.0],[kx,ky+4.2],[kx-o*3.0,ky+1.8],[kx-o*2.8,ky-1.8]]),false,'metal');
  A.layer(DR.GMH,a=>a.poly([[kx+o*.4,ky-3.2],[kx+o*2.4,ky-1.2],[kx,ky+1.8],[kx-o*1.6,ky-.4]]),true,'metal');
  A.dot(DR.SCH,kx-.2,ky+2.6,1.2,1.2);
 }else if(lDyn){
  const o=side?1:(hx<48?-1:1);
  /* тёмно-алый поддоспешник на бедре и внутренней части икры */
  A.layer(DY.CR,a=>{a.taper(hx,hy,10.2,kx,ky,6.6);a.taper(kx,ky,6.4,fx,footY-4,4.2)},false,'cloth');
  /* массивные жемчужно-серебряные набедренники с золотой окантовкой */
  A.layer(DY.PL,a=>{a.taper(hx+o*.7,hy+2,8.8,kx+o*.4,ky-1,6.2);a.taper(kx,ky+1,6.8,fx,footY-5,4.6)},false,'metal');
  A.layer(DY.PLH,a=>{a.taper(hx+o*.2,hy+3,4.2,kx,ky-2,2.8);a.taper(kx,ky+2,3.4,fx,footY-6,2.0)},true,'metal');
  A.layer(DY.GD,a=>{a.line(hx-4.2,hy+2,kx-3.2,ky-3,1.2);a.line(hx+4.2,hy+2,kx+3.2,ky-3,1.2);a.line(kx-3.4,ky+3,fx-2.4,footY-7,1.0);a.line(kx+3.4,ky+3,fx+2.4,footY-7,1.0)},false,'metal');
  /* алая вставка на задней/внутренней стороне голени */
  A.layer(DY.CR,a=>a.poly([[kx-o*2.2,ky+5],[kx+o*.2,ky+4],[fx+o*.1,footY-8],[fx-o*2.1,footY-8]]),true,'cloth');
  /* крылатые золотисто-серебряные наколенники Династии */
  A.layer(DY.PL,a=>a.poly([[kx,ky-4.5],[kx+o*4.2,ky-2.5],[kx+o*8.4,ky-6.8],[kx+o*7.0,ky-1.2],[kx+o*9.2,ky+1.2],[kx+o*4.8,ky+3.2],[kx,ky+5.2],[kx-o*4.2,ky+2.2],[kx-o*4.6,ky-2]]),false,'metal');
  A.layer(DY.GD,a=>a.poly([[kx,ky-5.2],[kx+o*4.2,ky-3.2],[kx+o*6.5,ky-4.5],[kx+o*4.5,ky+2.2],[kx,ky+4.2],[kx-o*3.8,ky+1.6],[kx-o*3.4,ky-2.4]]),false,'metal');
  A.layer(DY.PLH,a=>a.poly([[kx+o*.5,ky-3],[kx+o*3,ky-1],[kx,ky+2],[kx-o*1.8,ky]]),true,'metal');
  A.layer(DY.EM,a=>a.ell(kx,ky+3.6,1.6,1.6),false,'metal');
  A.dot(DY.EMH,kx-.5,ky+3.1,.7,.7);
 }else{
  const lsoft=l&&l.cls&&l.r>=2&&l.cls!=='pala';
  const cloth=l?(lsoft?softCol(l,l.pal||RANKS[l.r]):l.r===0?'#6e5a44':l.r===1?'#7c5436':plateCol(l.r)):skin,mat=l?(l.r>=2&&!lsoft?'metal':'cloth'):'skin';
  A.layer(cloth,a=>{a.taper(hx,hy,8.5,kx,ky,5.6);a.ell(kx,ky,2.8,2.8);a.taper(kx,ky,6,fx,footY-5,3.8)},false,mat);
  if(lsoft){const R=l.pal||RANKS[l.r];A.layer(l.cls==='barb'?'#c8a070':R.trim,a=>a.line(kx-4,ky+1,kx+4,ky+1,1.6),false,'metal');if(l.r>=3)A.layer(R.trim,a=>a.line((hx+kx)/2-3,(hy+ky)/2,(hx+kx)/2+3,(hy+ky)/2,1),false,'metal')}
  else if(l){const R=l.pal||RANKS[l.r];if(l.r>=1)A.layer(l.r>=2?R.trim:'#4a3020',a=>a.poly([[kx-4,ky-2],[kx,ky-5-(l.r>=4?3:0)],[kx+4,ky-2],[kx+2,ky+3],[kx-2,ky+3]]),false,'metal');
   if(l.r>=3){A.dot(R.gem,kx-1,ky-2,2,2);A.layer(R.trim,a=>a.line((hx+kx)/2-3,(hy+ky)/2,(hx+kx)/2+3,(hy+ky)/2+1,1.2),false,'metal')}}}
 if(bArc){
  const d=side?5:0,o=side?-1:(fx<48?-1:1),mx=(kx+fx)/2,top=footY-16;
  /* изящные сапоги мага из белой кожи и бордового бархата с золотыми узорами */
  A.layer(AR.CR,a=>a.poly([[mx-3.8,top+1],[mx,top-2.4],[mx+3.8,top+1],[fx+3.4+d,footY-3.8],[fx+4.8+d,footY],[fx-3.4,footY],[fx-3.4,footY-4]]),false,'cloth');
  A.layer(AR.IV,a=>a.poly([[mx-2.6,top+3],[mx+2.6,top+3],[fx+2.2+d*.6,footY-4],[fx-2.0,footY-4]]),true,'metal');
  A.layer(AR.GD,a=>a.poly([[mx-4.2,top+1.2],[mx,top-3.0],[mx+4.2,top+1.2],[mx+3.2,top+3.4],[mx,top+1.0],[mx-3.2,top+3.4]]),false,'metal');
  A.layer(AR.GD,a=>a.poly([[fx-2.2+d*.4,footY-3.8],[fx+3.2+d,footY-3.8],[fx+4.8+d,footY],[fx-3.0,footY]]),false,'metal');
  A.dot(AR.BL,mx-.6,top+.4,1.2,1.2);
  A.dot('#221218',Math.round(fx-3.4),footY-1,8.2+d,1);
 }else if(bDrac){
  const d=side?5:0,o=side?-1:(fx<48?-1:1),mx=(kx+fx)/2,top=footY-15;
  /* драконьи сапоги: ало-оранжевая чешуя и тёмные обсидиановые ремни */
  A.layer(DR.SC,a=>a.poly([[mx-4.2,top+1],[mx+o*.6,top-2.8],[mx+4.4,top+1.5],[fx+3.6+d,footY-3.8],[fx+5.2+d,footY],[fx-3.6,footY],[fx-3.6,footY-4.2]]),false,'metal');
  A.layer(DR.SCH,a=>a.poly([[mx-1.8,top+1],[mx+1.2,top-1.8],[fx+2.2+d*.7,footY-3.2],[fx+3.4+d*.8,footY-1],[fx-1.4,footY-1]]),true,'metal');
  /* тёмные поперечные ремни и стальной каблук */
  A.layer(DR.OB,a=>{a.line(mx-4.2,top+2.2,mx+4.2,top+2.2,1.8);a.line(fx-3.6,footY-4.4,fx+3.4+d,footY-4.2,1.9)},false,'cloth');
  A.layer(DR.OBD,a=>{a.line(fx-1.2+d*.2,footY-3.2,fx-1.2+d*.2,footY-.4,.9);a.line(fx+1.2+d*.5,footY-3.2,fx+1.2+d*.5,footY-.4,.9)},false,'metal');
  A.layer(DR.GM,a=>a.poly([[fx+o*2.2,footY-6.5],[fx+o*5.4,footY-4.8],[fx+o*2.6,footY-2.6]]),false,'metal');
  A.dot('#1c1014',Math.round(fx-3.6),footY-1,8.6+d,1);
 }else if(bDyn){
  const d=side?5:0,o=side?-1:(fx<48?-1:1),mx=(kx+fx)/2,top=footY-15.5;
  /* массивные жемчужно-серебряные сабатоны с алой вставкой и золотым мыском */
  A.layer(DY.PL,a=>a.poly([[mx-4.6,top+2],[mx,top-2.5],[mx+4.6,top+2],[fx+3.8+d,footY-4.2],[fx+5.2+d,footY],[fx-4.0,footY],[fx-3.8,footY-4.5]]),false,'metal');
  A.layer(DY.CR,a=>a.poly([[fx+o*2.2,top+4],[fx+o*3.8,top+5],[fx+o*3.2,footY-3],[fx+o*1.0,footY-3]]),true,'cloth');
  A.layer(DY.GD,a=>a.poly([[mx-4.9,top+1.8],[mx,top-3.2],[mx+4.9,top+1.8],[mx+3.6,top+4.2],[mx,top+1.5],[mx-3.6,top+4.2]]),false,'metal');
  /* золотой носок и гранёный пирамидальный шип на щиколотке */
  A.layer(DY.GD,a=>a.poly([[fx-2.5+d*.4,footY-4.2],[fx+3.6+d,footY-4],[fx+5.4+d,footY],[fx-3.6,footY]]),false,'metal');
  A.layer(DY.PLH,a=>a.poly([[fx-1.4+d*.4,footY-3.2],[fx+2.2+d*.9,footY-3],[fx+2.6+d*.9,footY-1],[fx-1.4,footY-1]]),true,'metal');
  A.layer(DY.GDH,a=>a.poly([[fx+o*2.6,footY-6.5],[fx+o*5.8,footY-5],[fx+o*2.8,footY-2.8]]),false,'metal');
  A.dot(DY.EM,mx-.8,top+.5,1.5,1.5);
  A.dot('#24141a',Math.round(fx-4),footY-1,9+d,1);
 }else{
  const bsoft=b&&b.cls&&b.r>=2&&b.cls!=='pala';
  const br=b?b.r:-1,col=br<0?skin:bsoft?softCol(b,b.pal||RANKS[br]):br===0?'#5e4230':br===1?'#6e4426':plateCol(br),top=footY-(bsoft?(b.cls==='dancer'?((b.ti||0)<3?12:19):b.cls==='mage'?17:13):br>=2?15:br>=0?12:6),d=side?4:0,mx=(kx+fx)/2,bm=br>=2&&!bsoft?'metal':br<0?'skin':'cloth';
  A.layer(col,a=>a.poly([[mx-3.4,top],[mx+3.4,top],[fx+2.6,footY-4],[fx+3+d,footY-3],[fx+4+d,footY],[fx-3,footY],[fx-2.8,footY-4]]),false,bm);
  A.dot('#24141a',Math.round(fx-3),footY-1,7+d,1);
  if(b&&b.sv&&br>=2){const R=b.pal||RANKS[br];if(b.sv===1)A.layer(R.trim,a=>a.line(mx-4,top+4,mx+4,top+4,1.2),false,'metal');if(b.sv===2){A.dot(R.trim,Math.round(mx-3),top+3,6,1);A.dot(R.trim,Math.round(mx-3),top+7,6,1)}if(b.sv===3){A.dot(R.gem,Math.round(mx-1),top+2,2,2);A.dot(R.trim,Math.round(fx+2),footY-6,2,2)}}
  if(bsoft){const R=b.pal||RANKS[br];A.layer(b.cls==='barb'?'#c8a070':R.trim,a=>a.poly([[mx-4,top-1],[mx+4,top-1],[mx+3.6,top+2],[mx-3.6,top+2]]),false,'cloth');if(br>=3)A.dot(R.gem,mx-1,top,2,2)}
  else if(br>=0){const R=b.pal||RANKS[br];A.layer(br===0?'#8a6a4a':R.trim,a=>a.poly([[mx-4.2,top-1],[mx,top+1],[mx+4.2,top-1],[mx+3.6,top+2],[mx,top+4],[mx-3.6,top+2]]),false,br>=1?'metal':'cloth');
   if(br===3)A.dot(R.gem,mx-1,top+1,2,2);
   if(br===5){A.layer(R.trim,a=>a.poly([[fx-2,footY-11],[fx-8,footY-15],[fx-3,footY-6]]),false,'metal');for(const q of[-2,1,4])A.dot('#f4e6c8',fx+q+d,footY-1,2,1)}}}}
const TB=side=>side?[[44,34],[52,34],[55,40],[54,46],[51,51],[52,57],[44,57],[44,50],[42,42],[42,37]]:[[38,36],[44,33],[52,33],[58,36],[57,43],[53,50],[54,57],[42,57],[43,50],[39,43]];
const at=(pts,Y)=>pts.map(([x,y])=>[x,Y+y]);
function arcanaArmor(A,dir,Y,skin){const side=dir==='s',up=dir==='u';
 const P=(col,pts,mat='metal',fl=false)=>A.layer(col,a=>a.poly(at(pts,Y)),fl,mat);
 const L=(col,pts,t,mat='metal')=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat);
 /* шея и высокий ало-золотой воротник-стойка */
 A.layer(skin,a=>a.rect(side?46:45,Y+27,side?5:6,7),false,'skin');
 P(AR.CR,side?[[42,29],[53,30],[54,36],[42,36]]:[[40,29],[56,29],[58,36],[38,36]],'cloth');
 L(AR.GD,side?[[42,30,53,30.5]]:[[40,29.5,48,32.5],[56,29.5,48,32.5]],1.6);
 if(!up)A.dot(AR.BL,side?52:47.3,Y+31.2,1.4,1.4);
 /* приталенный жемчужно-белый лиф мантии */
 P(AR.IVD,side?[[43,35],[53,35],[56,41],[53,48],[52,55],[43,55],[42,48],[41,41]]:[[38,36],[44,32.5],[52,32.5],[58,36],[56,43],[52.5,50],[53.5,56],[42.5,56],[43.5,50],[40,43]],'cloth');
 P(AR.IV,side?[[44,35],[53,36],[55,41],[52,47],[44,47]]:[[39,36],[44,33],[52,33],[57,36],[55,42],[52,48],[44,48],[41,42]],'cloth');
 P(AR.IVH,side?[[46,36],[52,38],[53,42],[47,43]]:[[41,36],[48,34],[55,36],[52,41],[48,40],[44,41]],'cloth',true);
 if(!up){
  /* бордово-бархатная V-вставка и вертикальные ленты к талии */
  P(AR.CR,side?[[47,34],[54,35],[53,48],[49,54],[46,47]]:[[42,33.5],[54,33.5],[51.5,45],[48,54.5],[44.5,45]],'cloth');
  L(AR.GD,side?[[47,34,49,54],[54,35,53,48]]:[[42,33.5,48,54.5],[54,33.5,48,54.5],[45.5,41,45.5,52],[50.5,41,50.5,52]],1.1);
  /* золотые крылья на груди и лазурно-бирюзовый камень в центре */
  if(side){
   P(AR.GD,[[48,36],[55,35],[55,40],[51,43],[48,40]],'metal');
   P(AR.BL,[[52.5,37],[54.5,39.5],[52.5,42],[50.5,39.5]],'metal');A.dot(AR.BLH,52,Y+38.2,.9,.9)
  }else{
   P(AR.GD,[[48,36],[40,34],[42.5,39],[39,40.5],[44.5,43],[48,46],[51.5,43],[57,40.5],[53.5,39],[56,34]],'metal');
   P(AR.GDH,[[48,37.2],[42,35.5],[44,39.5],[48,42.5],[52,39.5],[54,35.5]],'metal',true);
   P(AR.BL,[[48,37.2],[50.2,40.2],[48,43.2],[45.8,40.2]],'metal');A.dot(AR.BLH,47.2,Y+38.8,1.1,1.1)}
 }else{
  /* спина: белая шёлковая спинка с бордовым центром и золотой вышивкой */
  P(AR.IV,[[39,36],[57,36],[55,49],[48,52],[41,49]],'cloth');
  P(AR.CR,[[45.5,34],[50.5,34],[50.5,53],[45.5,53]],'cloth');
  P(AR.GD,[[48,37.5],[41,35],[44,42],[48,45],[52,42],[55,35]],'metal');
  P(AR.BL,[[48,38.5],[49.8,41],[48,43.5],[46.2,41]],'metal')}
 /* широкий изогнутый золотой V-пояс с филигранью */
 P(AR.GD,side?[[42,51.5],[54,53],[54,57.2],[42,55.6]]:[[39.5,51],[48,53.8],[56.5,51],[57,55.8],[48,59],[39,55.8]],'metal');
 L(AR.CR,side?[[42.5,53.5,53.5,54.8]]:[[40.5,53,48,55.6],[55.5,53,48,55.6]],1.5,'cloth');
 L(AR.GDH,side?[[42.5,52,53.5,53.4]]:[[40.5,51.6,48,54.2],[55.5,51.6,48,54.2]],.9);
 /* фигурная бордовая юбка-табард с золотым краем и крылатые белые фалды */
 if(!side){
  P(AR.CR,[[40,56],[56,56],[55,69],[51,67],[48,70.5],[45,67],[41,69]],'cloth');
  L(AR.GD,[[41,69,45,67],[45,67,48,70.5],[48,70.5,51,67],[51,67,55,69]],1.4);
  P(AR.CRD,[[44,56.5],[52,56.5],[51.5,64],[48,68.5],[44.5,64]],'cloth');
  L(AR.GD,[[44.5,56.5,48,68.5],[51.5,56.5,48,68.5],[44.5,56.5,51.5,56.5]],1.1)}
 for(const d of side?[1]:[-1,1]){
  const x=side?47.2:48+d*7.5;
  P(AR.IV,[[x-3.4,55],[x+3.4,55],[x+6.4+d*2.0,68],[x+d*1.8,74],[x-3.2+d*.6,67]],'cloth');
  P(AR.IVH,[[x-1.6,56],[x+2.4,56],[x+4.2+d*1.2,66],[x+d*.8,68]],'cloth',true);
  L(AR.GD,[[x-3.2+d*.6,67,x+d*1.8,74],[x+d*1.8,74,x+6.4+d*2.0,68],[x+3.4,55,x+6.4+d*2.0,68]],1.3);
  if(!side)L(AR.CRD,[[x-1.8,61,x+3.4,63]],1.1,'cloth')}}
function draconicArmor(A,dir,Y,skin){const side=dir==='s',up=dir==='u';
 const P=(col,pts,mat='metal',fl=false)=>A.layer(col,a=>a.poly(at(pts,Y)),fl,mat);
 const L=(col,pts,t,mat='metal')=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat);
 /* шея и высокий тёмный стоячий воротник с алым подбоем */
 A.layer(skin,a=>a.rect(side?46:45,Y+27,side?5:6,7),false,'skin');
 P(DR.OB,side?[[41,28],[46,28],[54,32],[54,37],[41,37]]:[[38,28],[43,29],[48,34],[53,29],[58,28],[57,37],[39,37]],'cloth');
 L(DR.SC,side?[[42,29,46,32]]:[[39,29,44,32],[57,29,52,32]],1.3);
 /* приталенный рельефный корпус: обсидиан и стальные пластины */
 P(DR.OB,side?[[43,35],[53,35],[56,41],[53,49],[52,56],[43,56],[42,49],[41,41]]:[[37,36],[44,32],[52,32],[59,36],[57,43],[53,50],[54,57],[42,57],[43,50],[39,43]],'cloth');
 P(DR.GMD,side?[[45,36],[53,36],[55,42],[52,48],[45,48]]:[[40,35],[48,32.5],[56,35],[55,44],[48,48],[41,44]],'metal');
 P(DR.GM,side?[[47,36],[53,37],[55,42],[51,46],[47,45]]:[[42,35.5],[48,33.5],[54,35.5],[52.5,42.5],[48,45.5],[43.5,42.5]],'metal');
 P(DR.GMH,side?[[50,37],[54,40],[51,43]]:[[44,36.5],[48,34.5],[52,36.5],[48,39]],'metal',true);
 if(!up){
  /* сегментированные стальные рёбра пресса и алые бока */
  P(DR.SC,side?[[42,45],[46,46],[46,53],[42,52]]:[[40,44],[44,46],[44,52],[41,51]],'cloth');
  if(!side)P(DR.SC,[[56,44],[52,46],[52,52],[55,51]],'cloth');
  if(side){P(DR.GM,[[46,45],[53,46],[52,52],[46,52]],'metal');L(DR.OBD,[[46,48.5,52.5,49]],.9)}
  else{for(const y of[44.5,48.2]){P(DR.GM,[[43.5,y],[52.5,y],[51.5,y+2.8],[48,y+3.6],[44.5,y+2.8]],'metal');L(DR.OBD,[[45,y+.7,51,y+.7]],.7)}}
  /* фирменные изогнутые красные драконьи гребни-когти поверх плеч к груди */
  for(const d of side?[1]:[-1,1]){const x=side?50:48+d*7.5;
   P(DR.SCD,[[x-d*1.8,33],[x+d*3.4,32],[x+d*4.6,37],[x+d*1.6,43],[x-d*1.0,40]],'metal');
   P(DR.SC,[[x-d*1.0,33],[x+d*2.8,32.5],[x+d*3.8,36.5],[x+d*1.2,41.5],[x-d*.6,39]],'metal');
   P(DR.SCH,[[x+d*.2,33.5],[x+d*2.6,33.5],[x+d*2.0,38.5]],'metal',true);
   P(DR.GMH,[[x+d*.4,40.5],[x+d*2.0,40.8],[x+d*1.0,45.5]],'metal')}
  /* светящееся вертикальное око дракона на груди */
  const ex=side?53:48;
  P(DR.SC,[[ex,35.5],[ex+3.0,39.5],[ex,43.5],[ex-3.0,39.5]],'metal');
  P(DR.GL,[[ex,37],[ex+1.5,39.5],[ex,42],[ex-1.5,39.5]],'metal');
  A.dot(DR.GLH,ex-.4,Y+38.3,.9,1.8);
 }else{
  /* спина: тёмные стальные чешуйки и огненное око дракона */
  P(DR.GM,[[40,35],[56,35],[54,48],[48,51],[42,48]],'metal');
  P(DR.SC,[[45.5,34],[50.5,34],[50.5,52],[45.5,52]],'cloth');
  for(const d of[-1,1])P(DR.SC,[[48+d*3,35],[48+d*10,33],[48+d*8,39],[48+d*3,40]],'metal');
  P(DR.GL,[[48,38.5],[49.8,41.5],[48,44.5],[46.2,41.5]],'metal')}
 /* тёмный ребристый пояс с огненным узором и заострённой пластиной */
 P(DR.OB,side?[[42,52],[54,53],[54,56.8],[42,55.8]]:[[40,51.5],[48,53.2],[56,51.5],[57,55.5],[48,58],[39,55.5]],'cloth');
 L(DR.SC,side?[[42,52.5,54,53.5]]:[[40.5,52.5,48,54.2],[55.5,52.5,48,54.2]],1.5);
 const bx=side?51.5:48;
 P(DR.GM,[[bx,51],[bx+3.4,54.2],[bx,57.8],[bx-3.4,54.2]],'metal');
 P(DR.GL,[[bx,52.8],[bx+1.4,54.2],[bx,55.8],[bx-1.4,54.2]],'metal');
 /* заострённые тёмно-стальные и алые боковые щитки поверх обсидиановых штанов */
 if(!side)P(DR.OB,[[41,56],[55,56],[53,64],[48,68],[43,64]],'cloth');
 if(!side){
  P(DR.GMD,[[44.5,56.5],[51.5,56.5],[51,63],[48,68.5],[45,63]],'metal');
  L(DR.GMH,[[45.5,57.5,48,66],[50.5,57.5,48,66]],1.0)}
 for(const d of side?[1]:[-1,1]){
  const x=side?47.2:48+d*7.0;
  P(DR.GMD,[[x-3.2,55],[x+3.4,55],[x+5.8+d*2.0,64.5],[x+d*1.8,67],[x-3.2+d*.5,63]],'metal');
  P(DR.GM,[[x-2.6,55.5],[x+3.0,55.5],[x+4.8+d*1.6,63],[x+d*1.4,65],[x-2.4+d*.4,61.5]],'metal');
  L(DR.SC,[[x+d*.6,56,x+4.8+d*1.4,62.5]],1.2)}}
function dynastyArmor(A,dir,Y,skin){const side=dir==='s',up=dir==='u';
 const P=(col,pts,mat='metal',fl=false)=>A.layer(col,a=>a.poly(at(pts,Y)),fl,mat);
 const L=(col,pts,t,mat='metal')=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat);
 /* шея и высокий королевский ало-золотой горжет */
 A.layer(skin,a=>a.rect(side?46:45,Y+27,side?5:6,7),false,'skin');
 P(DY.CR,side?[[42,31],[54,32],[55,38],[42,38]]:[[39,31],[57,31],[59,37],[37,37]],'cloth');
 L(DY.GD,side?[[43,31,54,32]]:[[40,31,48,34],[56,31,48,34]],2.0);
 /* массивный широкий корпус: жемчужно-серебряная кираса */
 P(DY.PLD,side?[[42,35],[54,35],[58,42],[55,50],[53,58],[43,58],[41,50],[40,41]]:[[35,36],[44,32],[52,32],[61,36],[60,44],[55,51],[56,59],[40,59],[41,51],[36,44]],'metal');
 P(DY.PL,side?[[44,35],[53,36],[57,42],[54,48],[44,48],[42,41]]:[[36,36],[44,33],[52,33],[60,36],[58,43],[53,48],[43,48],[38,43]],'metal');
 P(DY.PLH,side?[[47,36],[54,38],[56,42],[52,45],[46,43]]:[[38,37],[45,34],[51,34],[58,37],[55,42],[48,40],[41,42]],'metal',true);
 /* сегментированный пресс с королевскими алыми боками */
 if(!up){
  P(DY.CR,side?[[42,46],[46,47],[46,54],[42,53]]:[[39,45],[43,47],[43,53],[40,52]],'cloth');
  if(!side)P(DY.CR,[[57,45],[53,47],[53,53],[56,52]],'cloth');
  if(side){P(DY.PL,[[46,46],[54,47],[53,53],[46,53]],'metal');L(DY.GD,[[46,49.5,53.5,50]],1.0)}
  else{for(const y of[46.5,50]){P(DY.PL,[[42.5,y],[53.5,y],[52.5,y+3],[48,y+3.8],[43.5,y+3]],'metal');L(DY.GDD,[[44,y+.8,52,y+.8]],.7)}}
  /* знаменитый золотой крылатый орёл на груди и изумруд в центре */
  if(side){
   P(DY.GD,[[47,38],[55,36],[56,41],[52,45],[47,42]],'metal');
   P(DY.GDH,[[49,38.5],[54,37.5],[55,40.5],[51,42.5]],'metal',true);
   P(DY.EM,[[53,39],[55,41],[53,43.5],[51,41]],'metal');A.dot(DY.EMH,52.5,Y+40,1,1)
  }else{
   P(DY.GD,[[48,37],[39,34],[42,40],[38,42],[44,44],[48,47],[52,44],[58,42],[54,40],[57,34]],'metal');
   P(DY.GDH,[[48,38.5],[41,36],[43.5,40.5],[46,43],[48,44.5],[50,43],[52.5,40.5],[55,36]],'metal',true);
   P(DY.EM,[[48,38],[50.8,41.5],[48,45],[45.2,41.5]],'metal');A.dot(DY.EMH,47,Y+39.8,1.3,1.3)}
  /* алые плечевые ластовицы горжета */
  if(!side)for(const d of[-1,1])P(DY.CR,[[48+d*7,32],[48+d*12,35],[48+d*9,37],[48+d*5,34]],'cloth');
 }else{
  /* спина: рельефная серебряная кираса с алой полосой и золотыми крыльями */
  P(DY.PL,[[37,36],[59,36],[57,49],[48,52],[39,49]],'metal');
  P(DY.CR,[[46,35],[50,35],[50,53],[46,53]],'cloth');
  P(DY.GD,[[48,38],[40,35],[44,43],[48,46],[52,43],[56,35]],'metal');
  P(DY.EM,[[48,39],[50,41.5],[48,44],[46,41.5]],'metal')}
 /* тяжёлый угловатый ало-золотой пояс с изумрудной пряжкой */
 P(DY.CR,side?[[42,52],[55,53],[55,57],[42,56]]:[[39,51.5],[48,53.5],[57,51.5],[58,56],[48,58.5],[38,56]],'cloth');
 L(DY.GD,side?[[42,52,55,53],[42,56,55,57]]:[[39,51.5,48,53.5],[57,51.5,48,53.5],[39,56,48,58.5],[57,56,48,58.5]],1.4);
 const bx=side?52.5:48;
 P(DY.GD,[[bx,51],[bx+4.2,54.5],[bx,58.5],[bx-4.2,54.5]],'metal');
 P(DY.EM,[[bx,52.5],[bx+2.4,54.5],[bx,56.8],[bx-2.4,54.5]],'metal');A.dot(DY.EMH,bx-.8,Y+53.5,1,1);
 /* массивные широкие набедренные щитки (фаулды) поверх алой туники */
 if(!side)P(DY.CR,[[40,56],[56,56],[54,67],[48,70],[42,67]],'cloth');
 if(!side){
  P(DY.PL,[[44,56.5],[52,56.5],[53,65],[48,69.5],[43,65]],'metal');
  L(DY.GD,[[43,65,48,69.5],[53,65,48,69.5],[45,57,48,62],[51,57,48,62]],1.2)}
 for(const d of side?[1]:[-1,1]){
  const x=side?47.5:48+d*7.5;
  P(DY.CR,[[x-4.2,55],[x+4.2,55],[x+6.8+d*1.8,66],[x+d*1.6,70.5],[x-4.4+d*.8,66]],'cloth');
  P(DY.PL,[[x-3.8,55],[x+4.0,55],[x+6.2+d*1.6,65],[x+d*1.4,69],[x-3.8+d*.8,65]],'metal');
  P(DY.PLH,[[x-2,56],[x+2.6,56],[x+4+d,64],[x+d*.6,66]],'metal',true);
  L(DY.GD,[[x-3.8+d*.8,65,x+d*1.4,69],[x+d*1.4,69,x+6.2+d*1.6,65],[x+4.0,55,x+6.2+d*1.6,65]],1.4)}}
function drawArmor(A,it,dir,Y,skin){if(it&&it.dyn)return dynastyArmor(A,dir,Y,skin);if(it&&it.drac)return draconicArmor(A,dir,Y,skin);if(it&&it.arc)return arcanaArmor(A,dir,Y,skin);drawArmor0(A,it,dir,Y,skin);if(it&&it.cls&&it.r>=2){armorOver(A,it,dir,Y,skin);if(it.cls!=='mage')svDecor(A,it,dir,Y)}}
function svDecor(A,it,dir,Y){const sv=it.sv||0,R=it.pal||RANKS[it.r],r=it.r,side=dir==='s',up=dir==='u';if(!sv||up)return;
 const P=(col,pts,mat)=>A.layer(col,a=>a.poly(at(pts,Y)),false,mat),L=(col,pts,t,mat)=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat),D=(col,x,y,w,h)=>A.dot(col,x,Y+y,w,h);
 if(sv===1){L(R.trim,side?[[45,36,53,52]]:[[40,35,56,54]],1.8,'metal');for(let i=0;i<4;i++)D(R.gem,side?46+i*2:42+i*4,Y?39+i*4:39+i*4,1,1)}
 else if(sv===2){const x=side?50:48;P(R.trim,[[x,38],[x+4,43],[x,50],[x-4,43]],'metal');P(R.gem,[[x,40],[x+2.4,43],[x,48],[x-2.4,43]],'metal');D('#ffffff',x-1,41,1,1)}
 else if(sv===3){L(R.trim,side?[[43,54,54,55]]:[[40,53,56,54]],2,'metal');for(let x=side?44:41;x<(side?54:56);x+=3)P(R.trim,[[x,55],[x+2,55],[x+1,58.5]],'metal');D(R.gem,side?49:47,52,3,3)}}
function armorOver(A,it,dir,Y,skin){const cl=it.cls,r=it.r,R=it.pal||RANKS[r],side=dir==='s',up=dir==='u',P=(col,pts,mat)=>A.layer(col,a=>a.poly(at(pts,Y)),false,mat),L=(col,pts,t,mat)=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat),D=(col,x,y,w,h)=>A.dot(col,x,Y+y,w,h);
 if(cl==='barb'){const fur=FURS[it.ti||0],leather='#4a2c1e';
  P(skin,side?[[44,34],[52,34],[55,40],[54,46],[51,50],[44,50],[42,42],[42,37]]:[[39,36],[44,33],[52,33],[57,36],[56,43],[52,50],[44,50],[40,43]],'skin');
  if(!up){D(hex(mix(rgb(skin),[120,40,60],.3)),side?50:46,41,side?2:3,1);if(!side)D(hex(mix(rgb(skin),[120,40,60],.3)),51,41,3,1);D(hex(mix(rgb(skin),[120,40,60],.25)),side?49:48,45,1,4);
   L(leather,side?[[45,36,53,50]]:[[41,36,55,51],[55,36,41,51]],2,'cloth');D('#c8c0b0',side?49:47,43,3,3);
   P(leather,side?[[43,50],[53,51],[53,55],[43,55]]:[[40,50],[56,50],[57,55],[39,55]],'cloth');D(R.trim,side?47:46,51,4,3);
   P(fur,side?[[43,55],[54,55],[55,63],[52,61],[49,64],[45,61],[42,63]]:[[41,55],[55,55],[56,63],[53,61],[50,65],[48,61],[45,65],[43,61],[40,63]],'cloth')}
  else{P(leather,[[41,36],[55,36],[54,52],[42,52]],'cloth');L('#6a4a30',[[41,38,55,50]],2,'cloth')}
  P(fur,side?[[44,33],[53,34],[54,37],[49,38],[44,37]]:[[41,33],[55,33],[57,37],[52,39],[48,37],[44,39],[39,37]],'cloth');return}
 if(cl==='pala'&&!up){const x=side?48:48;P(R.cloth,side?[[44,55],[53,55],[55,76],[50,80],[44,76]]:[[43,55],[53,55],[54,78],[48,83],[42,78]],'cloth');L(R.trim,side?[[44,76,50,80],[50,80,55,76]]:[[42,78,48,83],[48,83,54,78]],1.2,'metal');if(!side){L(R.trim,[[48,58,48,72]],1.6,'metal');L(R.trim,[[44,63,52,63]],1.6,'metal')}return}
 if(cl==='dancer'){const acc=R.acc||'#9a1f33',dk=hex(mix(rgb(R.cloth),[10,6,20],.4)),lv=it.ti||0,th=lv<1?61:lv<3?65:69;
  if(up){P(R.cloth,[[40,35],[56,35],[55,52],[41,52]],'metal');L(R.trim,[[48,35,48,52],[41,44,55,44]],1.2,'metal');P(acc,[[46,36],[50,36],[49,50],[47,50]],'cloth');
   P(R.cloth,[[40,55],[56,55],[57+(lv>=3?1:0),th-3],[48,th+2],[39-(lv>=3?1:0),th-3]],'metal');L(R.trim,[[39,th-3,48,th+2],[48,th+2,57,th-3]],1.2,'metal');return}
  if(side){P(R.cloth,[[44,35],[52,34],[56,41],[54,47],[52,52],[44,52],[42,44]],'metal');L(R.trim,[[44,35,52,34],[52,34,56,41]],1.4,'metal');
   if(lv>=2)L(dk,[[44,41,54,42],[44,46,53,47]],1,'metal');if(lv>=1)P(acc,[[47,48],[52,48],[51,53],[47,53]],'cloth');
   if(lv>=3){A.layer(R.gem,a=>a.poly(at([[51,37],[54,41],[51,45],[48,41]],Y)),false,'metal');D('#ffffff',50,39,1,1)}else if(lv>=1)D(R.gem,51,40,2,2);
   P(dk,[[43,52],[54,52],[55,56],[43,56]],'metal');L(R.trim,[[43,52,54,52]],1.2,'metal');
   P(R.cloth,[[43,56],[54,56],[56,th-4],[51,th],[44,th-4]],'metal');L(R.trim,[[44,th-4,51,th],[51,th,56,th-4]],1.2,'metal');if(lv>=1)P(acc,[[48,56],[51,56],[51,th-3],[49,th-1]],'cloth');return}
  P(R.cloth,[[40,35],[47,34],[49,36],[55,34],[57,38],[56,46],[52,52],[44,52],[40,46]],'metal');
  L(R.trim,[[40,36,47,35],[49,36,56,35]],1.4,'metal');
  if(lv>=2)L(dk,[[41,40,47,43],[55,40,49,43],[43,47,53,47]],1,'metal');
  if(lv>=1)for(const d of[-1,1])L(R.trim,[[48+d*8,37,48+d*3,45]],1,'metal');
  if(lv>=1)P(acc,[[46,45],[50,45],[49,52],[47,52]],'cloth');
  if(lv>=3){A.layer(R.gem,a=>a.poly(at([[48,37],[51,41],[48,45],[45,41]],Y)),false,'metal');D('#ffffff',47,39,1,1)}else if(lv>=1)D(R.gem,47,40,2,2);
  if(lv>=2)P(R.trim,[[44,34],[52,34],[50,37],[46,37]],'metal');if(lv>=4)for(const d of[-1,1])P(R.trim,[[48+d*4,34],[48+d*6,28+(lv<6?3:0)],[48+d*7,35]],'metal');
  P(dk,[[41,51],[55,51],[56,55],[40,55]],'metal');L(R.trim,[[41,51,55,51]],1.2,'metal');if(lv>=1)D(R.gem,47,52,2,2);
  for(const d of[-1,1]){P(R.cloth,[[48+d*1,55],[48+d*8,55],[48+d*(lv>=3?10:8),th-5],[48+d*6,th],[48+d*1,th-6]],'metal');L(R.trim,[[48+d*(lv>=3?10:8),th-5,48+d*6,th],[48+d*6,th,48+d*1,th-6]],1.2,'metal')}
  if(lv>=1){P(acc,[[46,55],[50,55],[49,th-2],[48,th+3],[47,th-2]],'cloth');L(R.trim,[[47,th-2,48,th+3],[49,th-2,48,th+3]],1,'metal')}return}
 if(cl==='rogue'){if(up){L('#6a4a30',[[41,38,55,50]],2,'cloth');return}
  P('#1e1628',side?[[45,36],[53,37],[52,51],[45,50]]:[[41,37],[55,37],[54,51],[42,51]],'cloth');L('#6a4a30',side?[[45,37,52,50]]:[[41,38,55,50],[55,38,41,50]],2,'cloth');D('#c8ced8',side?48:47,Y?44:44,3,3);
  P(R.cloth,side?[[43,34],[54,35],[55,39],[44,39]]:[[40,33],[56,33],[57,38],[48,41],[39,38]],'cloth');
  if(!side)L('#c8ced8',[[56,52,59,62]],1.6,'metal');return}
 if(cl==='archer'){if(!up){L('#6a4a28',side?[[45,37,53,50]]:[[42,37,55,52]],2.2,'cloth');L('#efe2b8',side?[[49,40,50,41]]:[[47,42,49,44]],1,'cloth');
   P(R.cloth,[[41,55],[55,55],[57,64],[54,61],[51,66],[48,61],[45,66],[42,61],[39,64]],'cloth')}
  P('#6a4a28',side?[[54,30],[60,28],[62,50],[56,52]]:[[56,30],[61,27],[64,48],[58,52]],'cloth');for(const[x,c]of[[57,'#efe2b8'],[59,'#d8553a'],[61,'#efe2b8']])D(c,side?x-2:x,24+(x%3),1,4);return}
 if(cl==='mage')return;
 if(cl==='priest'&&!up){P('#f4f0e8',side?[[46,38],[52,38],[53,84],[45,84]]:[[45,36],[51,36],[52,84],[44,84]],'cloth');L(R.trim,side?[[46,38,45,84],[52,38,53,84]]:[[45,36,44,84],[51,36,52,84]],1.2,'metal');
   L(R.trim,[[side?49:48,44,side?49:48,58]],1.8,'metal');L(R.trim,[[side?46:45,49,side?52:51,49]],1.8,'metal');if(r>=3)D(R.gem,side?48:47,62,2,2);P(R.trim,[[41,34],[55,34],[53,38],[43,38]],'metal');return}
 if(cl==='shaman'){const lv=it.ti||0,acc=R.acc||'#d8cfa8',bark=hex(mix(rgb(R.cloth),[40,24,12],.55)),bronze=hex(mix(rgb(R.trim),[40,24,10],.42)),
   lite=hex(mix(rgb(R.cloth),[190,235,110],.5)),mid=hex(mix(rgb(R.cloth),[120,200,80],.3)),deep=hex(mix(rgb(R.cloth),[8,20,10],.4)),fur=hex(mix(rgb(acc),[255,250,235],.35)),hemY=side?80:82;
  const fz=(x,y,rx,ry,c)=>A.layer(c||acc,a=>a.ell(x,Y+y,rx,ry),false,'cloth'),lf=(x,y,w,h,c)=>{leafPoly(A,x,Y+y,x,Y+y+h,w,c,deep);L(lite,[[x,y+1.5,x,y+h-1.5]],.8,'cloth')};
  if(up){for(let x=33;x<64;x+=4)fz(x,hemY,3.4,2.8);
   if(lv>=2){const rows=lv<4?2:3;for(let j=rows-1;j>=0;j--){const n=j%2?3:4;for(let k=0;k<n;k++)lf(48+(k-(n-1)/2)*7,52+j*10,3.6,15,[lite,mid,R.cloth][j%3])}
    P(bronze,[[44,40],[52,40],[51,50],[48,54],[45,50]],'metal');L(R.trim,[[44,40,45,50],[52,40,51,50],[45,50,48,54],[51,50,48,54]],1,'metal');if(lv>=3)P(R.gem,[[48,42],[50,46],[48,50],[46,46]],'metal')}
   P(acc,[[34,36],[41,31],[48,33],[55,31],[62,36],[60,45],[48,50],[36,45]],'cloth');for(let x=37;x<61;x+=4)fz(x,46+(x%8?1:-1)*.5,3.2,2.6,fur);
   if(lv>=3)for(let x=38;x<60;x+=5)D(R.trim,x,38,2,2);return}
  /* юбка из крупных перьев */
  if(!side){for(let x=31;x<66;x+=4)fz(x,hemY+1,3.6,3);
   if(lv>=2){const rows=lv<4?2:lv<7?3:4,cols=lv<4?3:4,h=rows>3?12:14;
    for(let j=rows-1;j>=0;j--){const n=j%2?cols-1:cols,pw=6.4;for(let k=0;k<n;k++){const x=48+(k-(n-1)/2)*pw,y=57+j*(rows>3?7.5:9);lf(x,y,3.7,h,[lite,mid,R.cloth,lite][j%4])}}
    if(lv>=6)for(const[x,y]of[[44,70],[52,68],[48,76],[40,74],[56,74]])D(R.gem,x,y,2,2)}
   else if(lv>=1){for(const d of[-1,1])lf(48+d*5,58,3.4,18,mid)}
   if(lv>=3)for(let x=33;x<64;x+=4)fz(x+2,hemY-2,3,2.4,fur)}
  else{for(let x=34;x<62;x+=4)fz(x,hemY+1,3.6,3);
   if(lv>=2){const rows=lv<4?2:3;for(let j=rows-1;j>=0;j--)for(let k=0;k<2;k++)lf(48+k*5+(j%2?2:0)-3,56+j*9,3.6,14,[lite,mid,R.cloth][j%3])}
   else if(lv>=1)lf(50,58,3.4,18,mid)}
  /* пояс и клыки */
  P(bark,side?[[43,50],[55,51],[56,56],[43,56]]:[[39,50],[57,50],[58,56],[38,56]],'cloth');L(R.trim,side?[[43,50,55,51],[43,56,56,56]]:[[39,50,57,50],[38,56,58,56]],1.1,'metal');
  if(lv>=1)for(let x=side?45:40;x<(side?55:57);x+=4.2)P('#f2ead6',[[x,56],[x+2.4,56],[x+1.2,61+(lv>=3?2:0)]],'metal');
  if(lv>=1){const gx=side?51:48;P(R.trim,[[gx,48],[gx+4,53],[gx,58],[gx-4,53]],'metal');P(lv>=2?R.gem:bark,[[gx,50],[gx+2,53],[gx,56],[gx-2,53]],'metal');if(lv>=2)D('#ffffff',gx-1,51,1,1)}
  /* нагрудник из бронзы и лозы */
  if(lv>=2){P(bronze,side?[[44,38],[54,39],[55,46],[50,50],[44,47]]:[[40,38],[56,38],[55,46],[48,50],[41,46]],'metal');
   L(R.trim,side?[[44,38,54,39],[44,47,50,50],[50,50,55,46]]:[[40,38,48,43],[56,38,48,43],[41,46,48,50],[55,46,48,50]],1.2,'metal');
   if(!side)L(R.trim,[[43,41,45,46],[53,41,51,46]],1,'metal');if(lv>=3){const gx=side?51:48;P(R.gem,[[gx,40],[gx+3,44],[gx,49],[gx-3,44]],'metal');D('#ffffff',gx-1,42,1,1)}}
  /* пышный меховой воротник-мантия */
  if(lv>=1||true){const big=lv>=2;P(acc,side?[[42,33],[56,33],[59,39],[52,45],[43,42]]:(big?[[34,36],[41,31],[48,34],[55,31],[62,36],[60,44],[48,48],[36,44]]:[[40,33],[48,35],[56,33],[57,40],[48,43],[39,40]]),'cloth');
   for(let x=side?44:(big?38:41);x<(side?58:(big?60:57));x+=3.6)fz(x,(side?41:(big?45:41))+(Math.round(x)%2),2.9,2.4,fur);
   if(lv>=3&&!side){fz(36,38,4,3.4,fur);fz(60,38,4,3.4,fur);L(R.trim,[[37,34,48,36],[48,36,59,34]],1.3,'metal')}}
  if(lv>=7)for(const[x,y]of[[36,70],[60,68],[40,78],[56,78]])D(R.gem,x,y,2,2)}}
function leafPoly(A,bx,by,tx,ty,w,c,dk){const dx=tx-bx,dy=ty-by,l=Math.hypot(dx,dy)||1,nx=-dy/l,ny=dx/l,mx=bx+dx*.42,my=by+dy*.42;
 A.layer(dk,a=>a.poly([[bx,by+.6],[mx+nx*(w+1),my+ny*(w+1)],[tx,ty-1],[mx-nx*(w+1),my-ny*(w+1)]]),false,'cloth');
 A.layer(c,a=>a.poly([[bx,by],[mx+nx*w,my+ny*w],[tx,ty],[mx-nx*w,my-ny*w]]),false,'cloth')}
function mageCoat(A,it,dir,Y){const r=it.r,R=it.pal||RANKS[r],lv=it.ti!=null?it.ti:r-2,sv=it.sv||0,side=dir==='s',up=dir==='u',
 P=(col,pts,mat)=>A.layer(col,a=>a.poly(at(pts,Y)),false,mat||'cloth'),L=(col,pts,t)=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,'metal'),D=(col,x,y,w,h)=>A.dot(col,x,Y+y,w,h);
 const col=R.cloth,dk=hex(mix(rgb(col),[10,6,30],.38)),acc=R.acc||hex(mix(rgb(col),[255,240,210],.5)),trim=R.trim,gem=R.gem,
  hem=Math.round(62+Math.max(0,Math.min(lv,5))*1.7+(lv>=6?2:0)+(sv===2?2:0));
 if(up){P(col,[[39,35],[57,35],[58,46],[56,53],[40,53],[38,46]]);
  P(col,[[40,52],[56,52],[59,hem-1],[48,hem+3],[37,hem-1]]);P(dk,[[47,40],[49,40],[49,hem+1],[47,hem+1]]);
  if(lv>=-1)L(trim,[[37,hem-1,48,hem+3],[48,hem+3,59,hem-1]],1.3);
  P(dk,[[39,50],[57,50],[57,54],[39,54]]);if(lv>=0)L(trim,[[39,50,57,50]],1);
  if(lv>=3){P(acc,[[38,35],[48,32],[58,35],[56,44],[48,47],[40,44]]);L(trim,[[40,44,48,47],[48,47,56,44]],1.3);if(lv>=4)D(gem,47,40,2,3)}
  else{P(trim,[[42,32],[54,32],[54,36],[48,37],[42,36]])}
  return}
 if(side){P(col,[[43,35],[53,34],[56,42],[55,53],[43,53],[41,44]]);
  P(col,[[42,52],[56,52],[58,hem-1],[51,hem+3],[42,hem]]);P(dk,[[50,56],[52,56],[53,hem],[50,hem+1]]);
  if(lv>=-1)L(trim,[[42,hem,51,hem+3],[51,hem+3,58,hem-1]],1.3);
  P(dk,[[42,50],[56,50],[56,54],[42,54]]);if(lv>=0)L(trim,[[42,50,56,50],[42,54,56,54]],1);
  if(lv>=0)P(trim,[[51,49],[54,52],[51,55],[48,52]],'metal');if(lv>=3)P(gem,[[51,50],[53,52],[51,54],[49,52]],'metal');
  L(trim,[[44,36,54,36]],1.5);if(lv>=1)L(trim,[[46,37,53,50]],1.1);
  if(lv>=2)P(acc,[[49,54],[53,54],[54,hem+2],[51,hem+5],[49,hem+2]]);
  if(lv>=3){P(acc,[[42,36],[53,34],[56,40],[50,45],[44,43]]);L(trim,[[42,36,53,34],[44,43,50,45],[50,45,56,40]],1.3)}
  if(lv>=5)for(const[x,y]of[[46,60],[52,64]])D(gem,x,y,1,1);return}
 /* спереди: длинный сюртук с разрезом, воротник-стойка, пояс, фартук-табард, мантия на плечах */
 const m=x=>96-x;
 P(col,[[39,35],[48,33],[57,35],[58,46],[56,53],[40,53],[38,46]]);
 for(const f of[x=>x,m]){P(col,[[f(40),52],[f(48),52],[f(47),hem],[f(43),hem+3],[f(36),hem-1],[f(38),59]]);P(dk,[[f(43),56],[f(44.5),56],[f(42),hem],[f(40.5),hem-1]])}
 if(lv>=-1)for(const f of[x=>x,m])L(trim,[[f(36),hem-1,f(43),hem+3],[f(43),hem+3,f(47),hem]],1.3);
 if(lv>=2){P(acc,[[46,53],[50,53],[51,hem+2],[48,hem+7],[45,hem+2]]);L(trim,[[45,hem+2,48,hem+7],[51,hem+2,48,hem+7],[46,53,45,hem+2],[50,53,51,hem+2]],1);
  if(lv>=3)P(gem,[[48,hem-5],[49.5,hem-2],[48,hem+1],[46.5,hem-2]],'metal')}
 if(sv===1&&lv>=1){L(trim,[[41,37,54,52],[55,37,42,52]],1.1)}
 else if(lv>=1){L(trim,[[42,36,48,51],[54,36,48,51]],1.2)}
 if(lv<3||sv===0)for(let i=0;i<3;i++)D(trim,47,40+i*3,2,1);
 P(dk,[[39,50],[57,50],[57,54],[39,54]]);L(trim,[[39,50,57,50]],1);if(lv>=0)L(trim,[[39,54,57,54]],1);
 if(lv>=0){P(trim,[[48,48],[53,52],[48,56],[43,52]],'metal');if(lv>=3)P(gem,[[48,49.5],[51,52],[48,54.5],[45,52]],'metal');if(lv>=3)D('#ffffff',47,50,1,1)}
 P(sv===3&&lv<3?trim:hex(mix(rgb(col),[255,240,210],.14)),[[42,32],[54,32],[55,36],[48,39],[41,36]]);L(trim,[[42,32,54,32]],1.2);
 if(lv>=3){P(acc,[[37,35],[43,32],[48,34],[53,32],[59,35],[57,43],[48,48],[39,43]]);L(trim,[[37,35,43,32],[53,32,59,35],[39,43,48,48],[48,48,57,43]],1.3);
  if(lv>=4)for(const d of[-1,1])D(gem,48+d*7-1,37,2,2);D(gem,47,43,2,2);if(lv>=4)L(trim,[[43,35,48,41],[53,35,48,41]],1)}
 if(lv>=5)for(const[x,y]of[[41,60],[55,62],[44,66],[52,67],[41,48],[55,47]])D(gem,x,y,1,1);
 if(lv>=6)for(const f of[x=>x,m])P(acc,[[f(37),hem-5],[f(41),hem-6],[f(40),hem+5],[f(36),hem+2]]);
 if(lv>=8)for(let x=38;x<60;x+=4)D(gem,x,hem+2+(x%8===2?1:0),1,2)}
function drawArmor0(A,it,dir,Y,skin){const side=dir==='s',up=dir==='u';
 if(!side)A.layer(skin,a=>a.rect(45,Y+28,6,8),false,'skin');else A.layer(skin,a=>a.rect(46,Y+28,5,8),false,'skin');
 if(!it){A.layer(skin,a=>a.poly(at(TB(side),Y)),false,'skin');return}
 const r=it.r,R=it.pal||RANKS[r],body=at(TB(side),Y),P=(col,pts,mat)=>A.layer(col,a=>a.poly(at(pts,Y)),false,mat),L=(col,pts,t,mat)=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat);
 const belt=()=>{P('#4a2c1e',side?[[43,51],[53,52],[53,55],[43,55]]:[[42,51],[54,51],[55,55],[41,55]]);P(R.trim,side?[[49,51],[53,51],[53,56],[49,55]]:[[45,51],[51,51],[50,56],[46,56]],'metal');if(r>=2)A.dot(R.gem,side?50:47,Y+52,2,2)};
 if(it.fam==='robe'&&(r<2||it.cls==='mage')){mageCoat(A,it,dir,Y);return}
 if(it.fam==='robe'){const col=r===0?'#7a6a62':R.cloth,f=r>=4?3:0;
  A.layer(col,a=>a.poly(body));P(col,side?[[44,53],[53,53],[56+f,70],[60+f,84],[34-f,84],[40,70]]:[[42,53],[54,53],[59,68],[65+f,84],[31-f,84],[37,68]]);
  const dk=hex(mix(rgb(col),[20,6,40],.34)),lt=hex(mix(rgb(col),[255,225,170],.2));
  for(const[x0,x1,w]of side?[[46,41,5],[50,52,4]]:[[44,37,5],[52,58,5],[48,49,3]]){A.layer(dk,a=>a.poly(at([[x0,58],[x1-w/2,83],[x1+w/2,82]],Y)),true);A.layer(lt,a=>a.poly(at([[x0-1,61],[x1-w,82],[x1-w/2,82]],Y)),true)}
  L(R.trim,[[33-f+(side?2:0),82,63+f-(side?3:0),82]],2.4,'metal');
  if(!up){if(side)L(R.trim,[[52,36,53,52],[53,55,57+f,82]],2,'metal');else{L(R.trim,[[43,34,48,45],[53,34,48,45]],1.8,'metal');P(R.main,[[45,54],[51,54],[52,74],[48,79],[44,74]]);L(R.trim,[[45,55,44,74],[51,55,52,74],[44,74,48,79],[52,74,48,79]],1,'metal')}
   if(r>=2){const x=side?52:48;P(R.gem,[[x,40],[x+3,44],[x,49],[x-3,44]],'metal');A.dot('#ffffff',x-1,Y+42)}}
  if(r>=3)for(const[x,y]of[[39,72],[56,70],[41,78],[58,77]])A.dot(R.gem,x,Y+y,2,2);belt();return}
 if(it.fam==='leather'){const col=r===0?'#70563e':R.cloth,f=r>=4?3:0;A.layer(col,a=>a.poly(body));
  P(col,side?[[43,55],[53,55],[55+f,67],[49,65],[46,68],[40-f,69]]:[[42,55],[54,55],[58+f,68],[51,65],[48,59],[45,65],[38-f,68]]);
  const vest=r===0?'#5a3e2c':R.main;
  P(vest,side?[[45,36],[53,37],[52,51],[45,50]]:[[41,37],[46,36],[48,46],[50,36],[55,37],[53,50],[43,50]],'cloth');
  if(!up){L('#4a2a1a',side?[[45,36,52,49]]:[[41,37,54,50],...(r>=1?[[55,37,42,50]]:[])],2.4);if(!side)for(const y of[40,43,46])A.dot('#e8d4a8',47,Y+y,3,1);
   L(R.trim,side?[[46,35,52,36]]:[[42,35,48,40],[54,35,48,40]],1.4,'metal');if(r>=2){const x=side?50:48;A.layer(R.gem,a=>a.ell(x,Y+43,2.4,2.4),false,'metal');A.dot('#ffffff',x-1,Y+42)}}
  else L('#4a2a1a',[[41,37,54,50]],2.4);
  if(r>=3)for(const x of side?[45]:[41,53]){P('#d4dae2',[[x,57],[x+2,57],[x+2,63],[x+1,66],[x,63]],'metal')}
  if(r===5&&!up)for(const[x,y]of[[43,44],[45,47],[52,44],[50,47]])A.dot(R.trim,x,Y+y,2,1);belt();return}
 const col=plateCol(r);A.layer(r===0?'#5e4a3c':hex(mix(rgb(col),[24,12,36],.35)),a=>a.poly(body),false,'metal');
 if(!up){ /* грудные пластины и пресс */
  if(side){P(col,[[46,35],[53,36],[55,41],[53,46],[46,45]],'metal');P(col,[[46,46],[52,47],[51,50],[46,50]],'metal')}
  else{P(col,[[40,36],[47,35],[47,45],[42,46],[39,41]],'metal');P(col,[[49,35],[56,36],[57,41],[54,46],[49,45]],'metal');for(const y of[46,49])P(col,[[43,y],[53,y],[52,y+2.4],[48,y+3],[44,y+2.4]],'metal')}
  L(R.trim,side?[[45,34,53,35]]:[[41,34,48,38],[55,34,48,38]],2,'metal');
  if(r>=2)L(R.trim,side?[[46,45,53,46]]:[[40,43,47,46],[56,43,49,46]],1.2,'metal');
  if(r>=3){const x=side?51:48;P(R.trim,[[x,37],[x+4,42],[x,49],[x-4,42]],'metal');P(R.gem,[[x,39],[x+2,42],[x,46],[x-2,42]],'metal');A.dot('#ffffff',x-1,Y+40)}
  if(r===5)for(const[x,y]of side?[[47,39],[48,43],[50,48]]:[[42,39],[44,43],[52,43],[54,39],[45,48],[51,48]])A.dot(R.trim,x,Y+y,2,1);
  if(r===0)for(const x of[42,48,54])for(const y of[39,45])A.dot('#d8d2c4',x-(side?3:0),Y+y)}
 else{P(col,[[40,36],[56,36],[54,46],[48,49],[42,46]],'metal');L(R.trim,[[48,35,48,48]],1.2,'metal');P(col,[[43,47],[53,47],[52,52],[44,52]],'metal')}
 /* набедренные щитки */
 if(r>=1)for(const d of side?[1]:[-1,1]){const x=side?47:48+d*6;P(col,[[x-4,54],[x+4,54],[x+5+d,63],[x+d,66],[x-3+d,63]],'metal');if(r>=2)L(R.trim,[[x-3+d,63,x+d,65.5],[x+d,65.5,x+5+d,63]],1,'metal')}
 if(r>=2&&!side)P(R.cloth,[[45,55],[51,55],[52,68],[48,72],[44,68]]),L(R.trim,[[44,68,48,72],[52,68,48,72]],1,'metal');
 belt()}
let GLV=null;
function drawGrip(A,it,skin,hx,hy){const r=it?it.r:-1,R=it&&(it.pal||RANKS[r]),robe=it&&it.fam==='robe',lea=it&&it.fam==='leather';
 if(GLV&&GLV.arc){A.layer(AR.CR,a=>a.ell(hx,hy+1,3.3,3.6),false,'cloth');A.layer(AR.GD,a=>a.line(hx-2.8,hy-.3,hx+2.8,hy-.3,1.2),false,'metal');A.dot(AR.BL,hx-.5,hy-1.1,1.1,1.1);return}
 if(GLV&&GLV.drac){A.layer(DR.OB,a=>a.ell(hx,hy+1,3.5,3.8),false,'metal');A.layer(DR.GM,a=>a.line(hx-3.0,hy-.3,hx+3.0,hy-.3,1.2),false,'metal');A.dot(DR.SC,hx-.6,hy-1.2,1.2,1.2);return}
 if(GLV&&GLV.dyn){A.layer(DY.PL,a=>a.ell(hx,hy+1,3.9,4.2),false,'metal');A.layer(DY.GD,a=>a.line(hx-3.4,hy-.4,hx+3.4,hy-.4,1.3),false,'metal');A.dot(DY.EM,hx-.7,hy-1.2,1.4,1.4);return}
 const bsk=it&&it.cls==='barb'&&r>=2,col=r<0||bsk?skin:lea?(r===0?'#70563e':R.cloth):robe?(r===0?'#7a6a62':R.cloth):(r===0?'#76665a':plateCol(r));
 A.layer(r>=2&&!robe?(lea?'#5a3c28':col):skin,a=>a.ell(hx,hy+1,2.6,2.9),false,r>=2&&!robe&&!lea?'metal':'skin');
 if(GLV){const g=GLV.pal||RANKS[GLV.r],gc=GLV.r===0?'#6e5a44':GLV.r===1?'#7c5436':g.cloth,mt=GLV.r>=2?'metal':'cloth';
  A.layer(gc,a=>a.ell(hx,hy+1,3.3,3.6),false,mt);if(GLV.sv===2)for(let q=-1;q<=1;q++)A.dot(g.trim,Math.round(hx+q*1.6),Math.round(hy+3),1,2);if(GLV.r>=3)A.dot(g.gem,hx,hy-1,1,1)}}
function drawArm(A,it,skin,sx,sy,hx,hy,out){const r=it?it.r:-1,R=it&&(it.pal||RANKS[r]),robe=it&&it.fam==='robe',lea=it&&it.fam==='leather',plate=it&&it.fam==='plate';
 const d=Math.hypot(hx-sx,hy-sy),bend=Math.max(0,20-d)*.3+1.5,ex=(sx+hx)/2+out*bend,ey=(sy+hy)/2+(out?0:bend),oo=out||(-1);
 if(it&&it.arc){
  /* рукав из белого шёлка с тёмно-бордовыми полосами */
  A.layer(AR.IV,a=>{a.taper(sx,sy,5.8,ex,ey,4.6);a.taper(ex,ey,4.6,hx,hy-1,3.4)},false,'cloth');
  A.layer(AR.CR,a=>a.taper(sx,sy,5.6,ex,ey,4.2),true,'cloth');
  A.layer(AR.IVH,a=>a.taper(ex,ey,2.2,hx,hy-1,1.6),true,'cloth');
  /* элегантный золотой манжет и бордовая перчатка */
  const fx=ex+(hx-ex)*.32,fy=ey+(hy-ey)*.32;
  A.layer(AR.GD,a=>a.line(fx-3.0,fy,fx+3.0,fy,1.5),false,'metal');
  A.layer(AR.CR,a=>a.ell(hx,hy+1,3.2,3.5),false,'cloth');
  A.layer(AR.GD,a=>a.line(hx-2.8,hy-.3,hx+2.8,hy-.3,1.1),false,'metal');
  A.dot(AR.BL,hx-.5,hy-1.1,1.1,1.1);
  /* заострённый белый с золотом наплечник-крыло с сапфировым кристаллом */
  A.layer(AR.CR,a=>a.poly([[sx-oo*3.2,sy-2.5],[sx+oo*2.8,sy-5.6],[sx+oo*9.5,sy-1.2],[sx+oo*11.2,sy+5.6],[sx+oo*4.5,sy+4.8],[sx-oo*2.4,sy+2.8]]),false,'cloth');
  A.layer(AR.IV,a=>a.poly([[sx-oo*2.6,sy-3.6],[sx+oo*2.2,sy-7.0],[sx+oo*7.8,sy-3.8],[sx+oo*12.2,sy+5.2],[sx+oo*7.8,sy+1.8],[sx+oo*2.6,sy+2.2],[sx-oo*2.2,sy+1.6]]),false,'metal');
  A.layer(AR.IVH,a=>a.poly([[sx-oo*1.2,sy-3.0],[sx+oo*2.2,sy-5.8],[sx+oo*6.6,sy-2.6],[sx+oo*9.6,sy+2.8],[sx+oo*3.2,sy+.6]]),true,'metal');
  A.layer(AR.GD,a=>{a.line(sx-oo*2.4,sy-3.2,sx+oo*2.2,sy-6.8,1.2);a.line(sx+oo*2.2,sy-6.8,sx+oo*11.8,sy+4.8,1.2)},false,'metal');
  A.layer(AR.BL,a=>a.poly([[sx+oo*3.0,sy-5.8],[sx+oo*5.2,sy-3.2],[sx+oo*3.4,sy-.8],[sx+oo*1.4,sy-3.2]]),false,'metal');
  A.dot(AR.BLH,sx+oo*2.6,sy-4.0,.9,.9);
  return}
 if(it&&it.drac){
  /* плечо и бицепс: огненно-красная драконья чешуя и тёмные полосы */
  A.layer(DR.SC,a=>{a.taper(sx,sy,6.0,ex,ey,4.8);a.ell(ex,ey,2.3,2.3)},false,'metal');
  A.layer(DR.OB,a=>a.line(ex-2.4,ey-.5,ex+2.4,ey-.5,1.4),false,'cloth');
  /* острый красный шип-плавник на локте / наруче */
  const fx=ex+(hx-ex)*.24,fy=ey+(hy-ey)*.24;
  A.layer(DR.SC,a=>a.poly([[ex-oo*1.0,ey-2.2],[ex+oo*3.2,ey-1.6],[ex+oo*7.2,ey-5.2],[ex+oo*5.8,ey+.6],[ex+oo*6.6,ey+2.6],[ex+oo*1.8,ey+2.2]]),false,'metal');
  A.layer(DR.SCH,a=>a.line(ex+oo*1.4,ey-.8,ex+oo*6.8,ey-4.4,1.1),false,'metal');
  A.layer(DR.SC,a=>a.taper(fx,fy,5.8,hx,hy-1,4.0),false,'metal');
  A.layer(DR.SCH,a=>a.taper(fx,fy,2.6,hx,hy-1,1.8),true,'metal');
  /* обсидиановая перчатка со стальными рёбрами и огненным бликом */
  A.layer(DR.OB,a=>a.ell(hx,hy+1,3.5,3.8),false,'metal');
  A.layer(DR.GM,a=>a.line(hx-3.0,hy-.3,hx+3.0,hy-.3,1.2),false,'metal');
  A.layer(DR.GM,a=>a.line(fx-2.8,fy,fx+2.8,fy,1.2),false,'metal');
  A.dot(DR.SC,hx-.6,hy-1.2,1.2,1.2);
  /* острые драконьи наплечники: тёмная сталь и шипастая алая чешуя */
  A.layer(DR.SCD,a=>a.poly([[sx-oo*3.6,sy-3.2],[sx+oo*2.8,sy-6.2],[sx+oo*10.4,sy-2.6],[sx+oo*9.8,sy+3.6],[sx+oo*4.2,sy+5.6],[sx-oo*3.0,sy+3.6]]),false,'metal');
  A.layer(DR.GM,a=>a.poly([[sx-oo*3.0,sy-4.0],[sx+oo*2.2,sy-7.0],[sx+oo*8.6,sy-4.2],[sx+oo*11.2,sy-1.2],[sx+oo*9.2,sy+2.8],[sx+oo*3.6,sy+4.2],[sx-oo*2.6,sy+2.6]]),false,'metal');
  A.layer(DR.GMH,a=>a.poly([[sx-oo*1.2,sy-3.2],[sx+oo*2.2,sy-5.6],[sx+oo*7.4,sy-3.2],[sx+oo*8.0,sy-.2],[sx+oo*2.8,sy+.8]]),true,'metal');
  A.layer(DR.SC,a=>a.poly([[sx+oo*3.6,sy-3.6],[sx+oo*8.4,sy-6.6],[sx+oo*7.2,sy-1.8],[sx+oo*11.6,sy-3.6],[sx+oo*8.8,sy+1.4],[sx+oo*3.6,sy+1.8]]),false,'metal');
  A.layer(DR.SCH,a=>a.line(sx+oo*4.6,sy-3.0,sx+oo*10.8,sy-3.2,1.0),false,'metal');
  A.layer(DR.GL,a=>a.ell(sx+oo*2.6,sy-.6,1.3,1.8),false,'metal');
  return}
 if(it&&it.dyn){
  /* плечо и бицепс в королевском алом бархате */
  A.layer(DY.CR,a=>{a.taper(sx,sy,7.2,ex,ey,5.6);a.ell(ex,ey,2.6,2.6)},false,'cloth');
  /* жемчужно-серебряные массивные наручи с крылатым шипом на локте */
  const fx=ex+(hx-ex)*.22,fy=ey+(hy-ey)*.22;
  A.layer(DY.PL,a=>a.poly([[ex-oo*1.2,ey-2.5],[ex+oo*3.5,ey-1.8],[ex+oo*8.2,ey-5.5],[ex+oo*6.6,ey+.8],[ex+oo*7.6,ey+3.0],[ex+oo*2.2,ey+2.6]]),false,'metal');
  A.layer(DY.GD,a=>a.line(ex+oo*1.6,ey-.8,ex+oo*7.8,ey-4.6,1.2),false,'metal');
  A.layer(DY.PL,a=>a.taper(fx,fy,6.8,hx,hy-1,4.8),false,'metal');
  A.layer(DY.PLH,a=>a.taper(fx,fy,3.2,hx,hy-1,2.2),true,'metal');
  A.layer(DY.CR,a=>a.line(fx-2.8,fy+1,fx+2.8,fy+1,1.6),false,'cloth');
  A.layer(DY.GD,a=>a.line(fx-3.4,fy,fx+3.4,fy,1.2),false,'metal');
  A.layer(DY.PL,a=>a.ell(hx,hy+1,3.7,4.0),false,'metal');
  A.layer(DY.GD,a=>a.line(hx-3.4,hy-.4,hx+3.4,hy-.4,1.2),false,'metal');
  A.dot(DY.EM,hx-.7,hy-1.2,1.4,1.4);
  /* МАССИВНЫЕ крылатые наплечники Династии */
  A.layer(DY.CR,a=>a.poly([[sx-oo*4.5,sy-3.5],[sx+oo*3.5,sy-7.5],[sx+oo*12.5,sy-2.8],[sx+oo*12.0,sy+5.0],[sx+oo*5.0,sy+7.8],[sx-oo*3.8,sy+5.2]]),false,'cloth');
  A.layer(DY.GD,a=>a.poly([[sx-oo*3.5,sy-4.8],[sx+oo*2.8,sy-8.8],[sx+oo*10.8,sy-5.6],[sx+oo*13.8,sy-1.0],[sx+oo*12.2,sy+4.6],[sx+oo*5.2,sy+6.8],[sx-oo*3.5,sy+4.0]]),false,'metal');
  A.layer(DY.PL,a=>a.poly([[sx-oo*3.0,sy-4.0],[sx+oo*2.6,sy-7.4],[sx+oo*9.8,sy-4.4],[sx+oo*12.6,sy-.4],[sx+oo*11.0,sy+3.8],[sx+oo*4.6,sy+5.6],[sx-oo*2.8,sy+3.0]]),false,'metal');
  A.layer(DY.PLH,a=>a.poly([[sx-oo*1.2,sy-3.4],[sx+oo*2.6,sy-6.2],[sx+oo*8.5,sy-3.6],[sx+oo*9.6,sy+.2],[sx+oo*3.5,sy+1.4]]),true,'metal');
  A.layer(DY.GDH,a=>{a.line(sx-oo*2.4,sy-3.4,sx+oo*2.6,sy-7.2,1.3);a.line(sx+oo*2.6,sy-7.2,sx+oo*11.4,sy-3.0,1.3);a.line(sx-oo*2.0,sy+2.8,sx+oo*10.6,sy+3.6,1.1)},false,'metal');
  A.layer(DY.EM,a=>a.ell(sx+oo*3.4,sy-.8,1.7,1.7),false,'metal');
  A.dot(DY.EMH,sx+oo*3.0,sy-1.4,.8,.8);
  return}
 const bsk=it&&it.cls==='barb'&&r>=2,col=r<0||bsk?skin:lea?(r===0?'#70563e':R.cloth):robe?(r===0?'#7a6a62':R.cloth):(r===0?'#76665a':plateCol(r));
 A.layer(col,a=>{a.taper(sx,sy,6.4,ex,ey,4.8);a.ell(ex,ey,2.3,2.3)},false,bsk?'skin':plate&&r>=2?'metal':r<0?'skin':'cloth');
 if(robe&&(r<2||it.cls==='mage')){const lv=it.ti!=null?it.ti:r-2;A.layer(col,a=>a.poly([[ex-2.5,ey-2],[ex+2.5,ey-2],[hx+3.4,hy+1],[hx+out*1,hy+3.5],[hx-3.4,hy]]));if(lv>=-1)A.layer(R.trim,a=>a.line(hx-3.6,hy+.5,hx+3.6,hy+1,lv>=2?2.2:1.4),false,'metal');if(lv>=4)A.layer(R.acc||R.trim,a=>a.line(hx-3.4,hy-2,hx+3.4,hy-1.5,1),false,'metal')}
 else if(robe){A.layer(col,a=>a.poly([[ex-2.5,ey-2],[ex+2.5,ey-2],[hx+4.5,hy+1],[hx+out*2,hy+5],[hx-4.5,hy]]));A.layer(R.trim,a=>a.line(hx-4,hy,hx+4,hy+1,1.6),false,'metal')}
 else{A.layer(r<1?skin:'#6e4a32',a=>a.taper(ex,ey,4.6,hx,hy,3.2),false,r<1?'skin':'cloth');
  if(r>=2){const fx=ex+(hx-ex)*.3,fy=ey+(hy-ey)*.3;A.layer(lea?R.main:col,a=>a.taper(fx,fy,6,hx,hy-1,4),false,'metal');A.layer(R.trim,a=>a.line(fx-2.5,fy,fx+2.5,fy,1.2),false,'metal')}}
 A.layer(r>=2&&!robe?(lea?'#5a3c28':col):skin,a=>a.ell(hx,hy+1,2.4,2.7),false,r>=2&&!robe&&!lea?'metal':'skin');
 if(GLV&&GLV.dyn){const fx=ex+(hx-ex)*.34,fy=ey+(hy-ey)*.34;
  A.layer(DY.PL,a=>a.taper(fx,fy,6.2,hx,hy,4.6),false,'metal');
  A.layer(DY.PLH,a=>a.taper(fx,fy,2.8,hx,hy,2.0),true,'metal');
  A.layer(DY.CR,a=>a.line(fx-3.2,fy+1,fx+3.2,fy+1,1.5),false,'cloth');
  A.layer(DY.GD,a=>a.line(fx-3.6,fy-.2,fx+3.6,fy-.2,1.3),false,'metal');
  A.layer(DY.PL,a=>a.ell(hx,hy+1,3.7,4.0),false,'metal');
  A.layer(DY.GD,a=>a.line(hx-3.3,hy-.3,hx+3.3,hy-.3,1.2),false,'metal');
  A.dot(DY.EM,hx-.7,hy-1.2,1.4,1.4)}
 else if(GLV){const g=GLV.pal||RANKS[GLV.r],gc=GLV.r===0?'#6e5a44':GLV.r===1?'#7c5436':g.cloth,mt=GLV.r>=2?'metal':'cloth',fx=ex+(hx-ex)*.4,fy=ey+(hy-ey)*.4;
  A.layer(gc,a=>a.taper(fx,fy,4.6,hx,hy,3.6),false,mt);A.layer(gc,a=>a.ell(hx,hy+1,3.1,3.4),false,mt);if(GLV.r>=1)A.layer(g.trim,a=>a.line(fx-3,fy+.5,fx+3,fy-.5,1.5),false,'metal');if(GLV.sv===1)A.layer(g.trim,a=>a.line(fx-4,fy-2,fx+4,fy-3,1.2),false,'metal');if(GLV.sv===2)for(let q=-1;q<=1;q++)A.dot(g.trim,Math.round(hx+q*1.6),Math.round(hy+3),1,2);if(GLV.sv===3)A.layer(g.gem,a=>a.ell(fx,fy,1.6,1.6),false,'metal');if(GLV.r>=3)A.dot(g.gem,hx,hy-1,1,1)}
 /* наплечники */
const cl=it&&it.cls&&r>=2?it.cls:null;
 if(cl==='barb'){A.layer(FURS[it.ti||0],a=>{a.ell(sx+oo*2,sy-1,5.5,3.6)},false,'cloth');A.layer(R.trim,a=>a.line(ex-3,ey,ex+3,ey+1,1.6),false,'metal');return}
 if(cl==='dancer'){const lv=it.ti||0,k=1+r*.25,acc=R.acc||'#9a1f33',sp=lv<2?0:Math.min(1,.3+(lv-2)*.12);
  if(lv>=3)A.layer(R.trim,a=>a.poly([[sx+oo*2,sy-4],[sx+oo*(5+k),sy-4-(5+r*.7)*sp],[sx+oo*(8+k),sy-3]]),false,'metal');
  if(lv>=2)A.layer(R.trim,a=>a.poly([[sx+oo*6,sy-1],[sx+oo*(8+(5+k)*sp),sy-1-4*sp],[sx+oo*8,sy+3]]),false,'metal');
  {const pk=(lv<2?.62:lv<4?.8:1);A.layer(R.cloth,a=>a.poly([[sx-oo*4*pk,sy-3*pk-1],[sx+oo*1,sy-6*pk],[sx+oo*8*pk,sy-3*pk],[sx+oo*9*pk,sy+2*pk],[sx+oo*4,sy+6*pk],[sx-oo*3,sy+4]]),false,'metal');
  A.layer(R.trim,a=>a.line(sx-oo*3,sy-3*pk,sx+oo*8*pk,sy-3*pk,1.2),false,'metal')}if(lv>=1)A.layer(acc,a=>a.line(sx+oo*1,sy+1,sx+oo*7,sy+1,1.4),false,'cloth');
  if(lv>=4)A.dot(R.gem,sx+oo*3-1,sy-1,2,2);
  A.layer(R.trim,a=>a.line(ex-3,ey+1,ex+3,ey+2,1.6),false,'metal');return}
 if(cl==='shaman'){const lv=it.ti||0,acc=R.acc||'#d8cfa8',bone='#efe6cc',lite=hex(mix(rgb(R.cloth),[190,235,110],.5)),mid=hex(mix(rgb(R.cloth),[120,200,80],.3)),deep=hex(mix(rgb(R.cloth),[8,20,10],.4)),fur=hex(mix(rgb(acc),[255,250,235],.35)),
   hs=lv<2?0:Math.min(1,.3+(lv-2)*.1),sc=lv<2?.72:lv<4?.88:1,cx0=sx+oo*3,pc=[lite,mid,R.gem];
  if(lv>=2)for(let k=0;k<(lv<4?2:3);k++)leafPoly(A,sx+oo*(2+k*2.4),sy-3,sx+oo*(6+k*4+hs*5),sy-10-k*2.5-hs*7,2.7+hs*.9,pc[k%3],deep);
  A.layer(acc,a=>a.ell(cx0,sy+2,7.4*sc,3.8*sc),false,'cloth');
  A.layer(R.trim,a=>a.ell(cx0,sy-1,6.4*sc,4.6*sc),false,'metal');A.layer(hex(mix(rgb(R.trim),[40,24,10],.45)),a=>a.ell(cx0,sy-.5,4.6*sc,3.2*sc),false,'metal');
  if(lv>=3)A.layer(R.gem,a=>a.ell(cx0,sy-1,1.7,1.7),false,'metal');
  A.layer(fur,a=>a.ell(cx0-oo*2,sy+3.5,3.6*sc,1.8),false,'cloth');
  if(lv>=4){const hx0=sx+oo*9,hy0=sy-4,sz=lv>=7?5.4:4.6,owl=hex(mix(rgb(R.trim),[110,62,30],.55)),disc=hex(mix(rgb(acc),[255,240,210],.3));
   for(const e of[-1,1])A.layer(owl,a=>a.poly([[hx0+e*sz*.9,hy0-sz*.3],[hx0+e*sz*.8,hy0-sz-3],[hx0+e*sz*.2,hy0-sz*.8]]),false,'cloth');
   A.layer(owl,a=>a.ell(hx0,hy0,sz,sz*.88),false,'cloth');A.layer(disc,a=>a.ell(hx0,hy0+.5,sz*.78,sz*.6),false,'cloth');
   for(const e of[-1,1]){A.layer('#1c1014',a=>a.ell(hx0+e*sz*.4,hy0-.2,1.9,1.9));A.layer(lv>=5?R.gem:'#f4e060',a=>a.ell(hx0+e*sz*.4,hy0-.2,1.2,1.2),false,'metal')}
   A.layer(R.trim,a=>a.poly([[hx0-1.2,hy0+1],[hx0+1.2,hy0+1],[hx0,hy0+3.8]]),false,'metal')}
  if(lv>=1)A.layer(fur,a=>a.ell(ex,ey+1,3.4,2.4),false,'cloth');return}
 if(cl==='mage'){const lv=it.ti||0,acc=R.acc||R.trim;if(lv>=2){A.layer(acc,a=>a.ell(sx+oo*2,sy-1,4.8,3.2),false,'cloth');A.layer(R.trim,a=>a.line(sx-oo*2,sy-3,sx+oo*6,sy-2,1.1),false,'metal')}
  if(lv>=5)A.layer(R.trim,a=>a.poly([[sx+oo*3,sy-3],[sx+oo*(6+(lv>=7?3:0)),sy-8-(lv>=7?3:0)],[sx+oo*7,sy-2]]),false,'metal');if(lv>=4)A.dot(R.gem,sx+oo*2-1,sy-2,2,2);return}
 if(cl==='priest')return;
 if(cl==='rogue'){A.layer('#2a1e36',a=>a.poly([[sx-oo*3,sy-3],[sx+oo*5,sy-4],[sx+oo*6,sy+3],[sx-oo*2,sy+2]]),false,'metal');A.layer(R.trim,a=>a.line(sx-oo*2,sy-3,sx+oo*5,sy-3,1),false,'metal');return}
 if(cl==='archer'){A.layer(R.cloth,a=>a.poly([[sx-oo*3,sy-4],[sx+oo*6,sy-6],[sx+oo*8,sy+1],[sx+oo*3,sy+3]]),false,'cloth');A.layer(R.trim,a=>a.poly([[sx+oo*1,sy-4],[sx+oo*7,sy-5],[sx+oo*4,sy-1]]),false,'cloth');return}
 if(r<0||robe&&r<3)return;const o=out||(-1),n=r*.5;
 const pad=(c,w,h,dy)=>A.layer(c,a=>a.poly([[sx-o*4,sy-h+dy],[sx+o*2,sy-h-1+dy],[sx+o*w,sy-h*.3+dy],[sx+o*(w+1),sy+h*.5+dy],[sx+o*2,sy+h*.4+dy],[sx-o*3,sy+dy]]),false,'metal');
 if(lea){if(r>=2){pad('#5c3c28',4+n*.6,4,1);if(r>=3)A.layer(R.trim,a=>a.poly([[sx,sy-3],[sx+o*(8+n),sy-6-r],[sx+o*5,sy]]),false,'metal')}return}
 if(robe){A.layer(R.trim,a=>a.poly([[sx-o*3,sy-3],[sx+o*7,sy-6-(r-3)*2],[sx+o*5,sy+2]]),false,'metal');A.dot(R.gem,sx+o,sy-2,2,2);return}
 if(r===0){pad('#6a5446',4,3,1);return}
 if(r>=4)A.layer(R.trim,a=>a.poly([[sx-o*1,sy-4],[sx+o*(9+(r===5?3:0)),sy-(r===5?15:11)],[sx+o*6,sy-2]]),false,'metal');
 if(r===5)A.layer('#f4e6c8',a=>a.poly([[sx-o*3,sy-4],[sx+o*1,sy-14],[sx+o*3,sy-4]]));
 if(r>=2)pad(col,6+n,4,4);pad(r===1?'#70503a':col,6+n,5,0);
 if(r>=2)A.layer(R.trim,a=>a.line(sx-o*3,sy-.5,sx+o*(6+n),sy+2,1.4),false,'metal');if(r>=3)A.dot(R.gem,sx+o*2-1,sy-3,2,2)}
function drawBackHair(A,look,dir,Y){const hair=HAIRS[look.hair],side=dir==='s',up=dir==='u',st=look.style||0,P=pts=>A.layer(hair,a=>a.poly(at(pts,Y)),false,'hair');
 if(st===1)P(side?[[40,18],[47,16],[46,34],[47,46],[41,42],[37,48],[35,32]]:[[39,19],[57,19],[60,34],[59,45],[55,41],[52,47],[48,42],[44,47],[41,41],[37,45],[36,34]]);
 if(st===2){if(side)P([[41,16],[36,18],[30,27],[32,38],[29,46],[37,39],[36,29],[42,23]]);else if(up)P([[45,20],[51,20],[53,32],[50,46],[48,42],[45,45],[43,32]]);else P([[55,18],[61,24],[62,34],[59,42],[59,32],[55,25]])}}
const FURS=['#9a7448','#7a8a62','#aab4c0','#5a4658','#c8a050','#b8cad4','#8a6a50','#d0a060','#6a5048','#7a3a3a'];
function classHelm(helm,P,L,D,side,up,cx,r,R){const cl=helm.cls,sv=helm.sv||0;
 if(cl==='pala'&&sv){const col=plateCol(r);
  if(sv===1){P(col,side?[[39,26],[39,14],[44,9],[52,9],[57,13],[59,21],[49,22],[50,27],[58,26],[55,34],[46,34],[41,31]]:[[38,18],[42,11],[54,11],[58,18],[58,28],[53,35],[50,31],[55,27],[55,23],[41,23],[41,27],[46,31],[43,35],[38,28]],'metal');L(R.trim,[[39,16,58,16],[39,22,58,22]],1.6,'metal');if(!up)L(R.trim,[[48,10,48,34]],1.6,'metal');return true}
  if(sv===2){P(col,side?[[40,20],[41,14],[45,10],[52,10],[56,14],[57,20]]:[[39,21],[40,15],[44,11],[52,11],[56,15],[57,21]],'metal');P(R.trim,[[39,19],[58,19],[58,22],[39,22]],'metal');
   for(let i=0;i<5;i++){const x=side?42+i*3.4:40+i*4.2;P(R.trim,[[x-1.6,19],[x,12-(i%2)*3],[x+1.6,19]],'metal')}if(r>=3&&!up)D(R.gem,side?54:48,14,2,3);return true}
  if(sv===3){P(col,side?[[39,26],[39,16],[44,11],[51,10],[56,13],[59,19],[59,21],[49,22],[50,27],[58,26],[55,34],[46,34],[41,31]]:[[38,18],[43,12],[48,9],[53,12],[58,18],[58,28],[53,35],[50,31],[55,27],[55,22],[49,22],[49,27],[47,27],[47,22],[41,22],[41,27],[46,31],[43,35],[38,28]],'metal');
   for(const d of side?[-1]:[-1,1])P(R.cloth,[[48+d*5,13],[48+d*14,16],[48+d*17,26],[48+d*12,30],[48+d*9,22]],'cloth');P(R.cloth,[[44,10],[48,3],[52,10]],'cloth');return true}}
 if(cl==='mage'&&sv){
  if(sv===1){P(R.cloth,[[36,17],[60,17],[64,21],[32,21]],'cloth');P(R.cloth,side?[[41,17],[43,7],[53,4],[58,17]]:[[40,17],[42,7],[50,3],[57,10],[56,17]],'cloth');L(R.trim,[[40,15,57,15]],2,'metal');P('#f0e8d0',[[58,9],[66,3],[62,13]],'cloth');if(r>=2&&!up)D(R.gem,side?52:47,13,2,2);return true}
  if(sv===2){P(R.cloth,side?[[38,32],[37,18],[42,10],[50,5],[56,12],[58,20],[53,19],[46,22],[45,30],[50,36],[39,38]]:[[36,34],[37,18],[42,10],[48,4],[54,10],[59,18],[60,34],[54,38],[52,33],[55,26],[54,19],[48,15],[42,19],[41,26],[44,33],[42,38]],'cloth');L(R.trim,[[41,19,48,15],[48,15,55,19]],1.2,'metal');if(r>=2&&!up)D(R.gem,side?50:47,11,2,2);return true}
  if(sv===3){L(R.trim,[[40,17,56,17]],2,'metal');P(R.trim,[[44,17],[46,10],[48,14],[50,8],[52,14],[54,10],[56,17]],'metal');if(!up)P(R.gem,[[48,11],[50,14],[48,17],[46,14]],'metal');return true}}
 if(cl==='dancer'){const col=R.cloth,acc=R.acc||'#9a1f33',lv=helm.ti||0,hs=lv<2?0:Math.min(1,.25+(lv-2)*.13),hh=v=>Math.max(2,Math.round(v*hs));
  /* общий обод: тёмный металл с камнем */
  const band=()=>{P(col,side?[[41,16],[57,14],[58,19],[41,21]]:[[39,17],[57,17],[58,21],[39,21]],'metal');L(R.trim,side?[[41,16,57,14],[41,21,58,19]]:[[39,17,57,17],[39,21,58,21]],1,'metal')};
  if(sv===0){band();if(lv>=1)for(let i=0;i<5;i++){const x=(side?42:40)+i*3.8,hgt=hh(i===2?13:i%2?6:9);P(R.trim,[[x-1.4,17],[x+.4,17-hgt],[x+2,17]],'metal')}
   const gx=side?54:48;if(lv>=2){P(R.gem,[[gx,13],[gx+2.5,17],[gx,21],[gx-2.5,17]],'metal');D('#ffffff',gx-1,15,1,1)}else D(R.gem,gx-1,17,2,2);return true}
  if(sv===1){band();for(const d of side?[-1]:[-1,1]){const x=side?42:48+d*9;{const q=.45+.55*hs;P(R.trim,[[x,18],[x+d*3*q,18-hh(6)],[x+d*10*q,18-hh(12)],[x+d*18*q,18-hh(16)],[x+d*13*q,18-hh(8)],[x+d*17*q,18-hh(7)],[x+d*11*q,18-hh(2)],[x+d*5,21]],'metal')};if(lv>=3)P(col,[[x,19],[x+d*8,12],[x+d*12,13],[x+d*5,20]],'metal')}
   const gx=side?54:48;P(R.gem,[[gx,14],[gx+2,17],[gx,20],[gx-2,17]],'metal');return true}
  if(sv===2){P(col,side?[[40,24],[40,14],[45,9],[53,9],[58,14],[59,21],[55,21],[54,26],[44,28]]:[[38,26],[38,15],[43,9],[48,7],[53,9],[58,15],[58,26],[54,22],[54,19],[42,19],[42,22]],'metal');
   L(R.trim,side?[[41,15,58,15]]:[[39,16,57,16]],1.4,'metal');P(col,side?[[46,27],[58,26],[56,34],[48,35],[45,31]]:[[42,27],[54,27],[53,33],[48,37],[43,33]],'cloth');
   if(!up){L(R.trim,side?[[47,30,57,30]]:[[43,30,53,30]],1,'metal');if(lv>=1)D(acc,side?52:47,28,side?3:2,1)}
   if(lv>=2)for(const d of side?[-1]:[-1,1])P(R.trim,[[48+d*9,17],[48+d*(9+hh(8)),17-hh(9)],[48+d*13,19]],'metal');if(!up&&lv>=2){const gx=side?53:48;D(R.gem,gx,11,2,2)}return true}
  /* sv===3: шлем-гребень со шипами назад и щёчными пластинами */
  P(col,side?[[40,23],[40,15],[45,10],[53,10],[57,15],[57,22],[53,21],[51,27],[44,27]]:[[39,24],[39,15],[44,10],[48,9],[52,10],[57,15],[57,24],[54,21],[54,18],[42,18],[42,21]],'metal');
  L(R.trim,side?[[41,16,56,16]]:[[40,17,56,17]],1.2,'metal');
  if(lv>=1)for(let i=0;i<4;i++){const x=side?55-i*4:48+(i-1.5)*4;P(R.trim,[[x-1.5,12],[x-(side?3:0),12-hh(10-(i%2)*3)],[x+1.5,12]],'metal')}
  if(!up&&lv>=3)for(const d of side?[-1]:[-1,1])P(R.trim,[[48+d*8,21],[48+d*9,30],[48+d*6,29]],'metal');
  if(!up&&lv>=2){const gx=side?53:48;P(R.gem,[[gx,12],[gx+2,15],[gx,18],[gx-2,15]],'metal')}return true}
 if(cl==='priest'&&sv){const col=R.cloth;
  if(sv===1){P('#f4f0e8',side?[[40,34],[38,18],[43,10],[51,8],[56,14],[58,22],[52,20],[48,26],[48,34]]:[[37,36],[38,18],[43,10],[48,8],[53,10],[58,18],[59,36],[54,32],[54,22],[48,17],[42,22],[42,32]],'cloth');L(R.trim,[[41,19,48,17],[48,17,55,19]],1,'metal');for(let i=0;i<14;i++){const a=i*Math.PI/7;D(R.trim,Math.round(48+Math.cos(a)*15),Math.round(6+Math.sin(a)*5),1,1)}return true}
  if(sv===2){L(R.trim,[[40,16,56,16]],1.6,'metal');if(!up){L(R.trim,[[48,8,48,16]],1.6,'metal');L(R.trim,[[45,11,51,11]],1.6,'metal');D(R.gem,47,15,2,2)}return true}
  if(sv===3){P(col,side?[[41,19],[43,6],[46,2],[50,9],[53,2],[56,6],[58,19]]:[[40,19],[42,6],[45,1],[48,9],[51,1],[54,6],[56,19]],'cloth');P(R.trim,[[40,16],[57,16],[57,20],[40,20]],'metal');if(r>=3&&!up)D(R.gem,48,17,2,2);return true}}
 if(cl==='shaman'){const lv=helm.ti||0,acc=R.acc||'#d8cfa8',bark=hex(mix(rgb(R.cloth),[40,24,12],.55)),bronze=hex(mix(rgb(R.trim),[40,24,10],.42)),ant=hex(mix(rgb('#efe6cc'),rgb(R.trim),.3)),
   lite=hex(mix(rgb(R.cloth),[190,235,110],.5)),mid=hex(mix(rgb(R.cloth),[120,200,80],.3)),deep=hex(mix(rgb(R.cloth),[8,20,10],.4)),fur=hex(mix(rgb(acc),[255,250,235],.35)),hs=lv<1?0:Math.min(1,.2+(lv-1)*.1);
  const ds=side?[-1]:[-1,1],bx=d=>side?44:48+d*7;
  const thick=(x1,y1,x2,y2,w1,w2,c)=>{const dx=x2-x1,dy=y2-y1,l=Math.hypot(dx,dy)||1,nx=-dy/l,ny=dx/l;P(c,[[x1+nx*w1,y1+ny*w1],[x2+nx*w2,y2+ny*w2],[x2-nx*w2,y2-ny*w2],[x1-nx*w1,y1-ny*w1]],'metal')};
  const antler=(x0,y0,d)=>{const k=.45+hs*.55,p1=[x0+d*(3+2*k),y0-5*k],p2=[x0+d*(5+4*k),y0-10*k],p3=[x0+d*(4+3*k),y0-14*k];
   thick(x0,y0,p1[0],p1[1],2.1,1.8,ant);thick(p1[0],p1[1],p2[0],p2[1],1.8,1.3,ant);thick(p2[0],p2[1],p3[0],p3[1],1.3,.5,ant);
   const n=lv<3?1:lv<6?2:3;thick(p1[0],p1[1],p1[0]+d*(4+2*k),p1[1]-3*k,1.3,.4,ant);if(n>=2)thick(p2[0],p2[1],p2[0]+d*(3+2*k),p2[1]-5*k,1.1,.4,ant);if(n>=3)thick(p2[0],p2[1],p2[0]-d*2,p2[1]-6*k,1,.4,ant);
   if(lv>=6)D(R.gem,p3[0]-1,p3[1]-1,2,2)};
  const lf=(x,y,tx,ty,w,c)=>{const dx=tx-x,dy=ty-y,l=Math.hypot(dx,dy)||1,nx=-dy/l,ny=dx/l,mx=x+dx*.42,my=y+dy*.42;P(deep,[[x,y],[mx+nx*(w+1),my+ny*(w+1)],[tx,ty-1],[mx-nx*(w+1),my-ny*(w+1)]],'cloth');P(c,[[x,y],[mx+nx*w,my+ny*w],[tx,ty],[mx-nx*w,my-ny*w]],'cloth')};
  const cc=[lite,mid,R.gem,R.cloth,acc];
  const band=()=>{P(bark,side?[[40,17],[58,15],[58,19],[40,21]]:[[38,17],[58,17],[59,20],[37,20]],'cloth');L(R.trim,side?[[40,17,58,15],[40,21,58,19]]:[[38,17,58,17],[37,20,59,20]],1.2,'metal')};
  if(sv===0){P(bark,side?[[40,21],[41,14],[45,10],[52,10],[56,14],[57,21]]:[[39,22],[40,15],[44,11],[48,9],[52,11],[56,15],[57,22]],'cloth');band();
   for(const d of ds)antler(bx(d),16,d);
   P(bronze,[[side?53:48,9],[side?58:53,16],[side?53:48,21],[side?48:43,16]],'metal');L(R.trim,[[side?53:48,9,side?58:53,16],[side?58:53,16,side?53:48,21],[side?53:48,21,side?48:43,16],[side?48:43,16,side?53:48,9]],1,'metal');
   if(!up)P(lv>=2?R.gem:bark,[[side?53:48,12],[side?55.5:50.5,16],[side?53:48,19],[side?50.5:45.5,16]],'metal');
   if(lv>=5)for(let i=0;i<3;i++)lf(side?46:48,12,(side?46:48)+(i-1)*7,0,2.6,cc[i]);return true}
  if(sv===1){P(R.cloth,side?[[39,35],[36,20],[41,10],[48,6],[56,11],[61,20],[55,21],[47,23],[45,29],[49,37],[40,40]]:[[34,39],[36,20],[42,10],[48,5],[54,10],[60,20],[62,39],[55,36],[56,27],[54,21],[48,17],[42,21],[40,27],[41,36]],'cloth');
   L(fur,side?[[56,12,61,20],[61,20,55,21],[55,21,47,23],[47,23,45,29],[45,29,49,37]]:[[42,21,48,17],[48,17,54,21],[40,27,41,36],[56,27,55,36]],2.8,'cloth');
   if(lv>=1)for(const d of ds)antler(bx(d)+d*2,11,d);
   if(lv>=4)for(let i=0;i<5;i++){const x=(side?48:48)+(i-2)*4.5,y=side?12:11-Math.abs(i-2)*-1;lf(x,12-(2-Math.abs(i-2)),x+(i-2)*2,12-(2-Math.abs(i-2))-5,1.8,cc[i%3])}
   if(!up){const gx=side?53:48;P(lv>=2?R.gem:R.trim,[[gx,10],[gx+2.5,14],[gx,18],[gx-2.5,14]],'metal')}return true}
  if(sv===2){P(ant,side?[[40,22],[40,15],[45,10],[52,10],[57,14],[58,22],[54,20],[50,21],[46,19],[42,22]]:[[38,23],[39,15],[44,10],[48,9],[52,10],[57,15],[58,23],[54,19],[50,21],[48,18],[46,21],[42,19]],'metal');
   L(R.trim,side?[[41,15,56,14]]:[[40,15,56,15]],1.3,'metal');
   if(!up)for(const x of side?[53]:[43,51]){D('#1c1014',x,16,3,3);D(lv>=3?R.gem:'#f4e060',x+1,17,1,1)}
   for(const d of ds){const k=.5+hs*.6;thick(bx(d),14,bx(d)+d*(5+4*k),14-5*k,2.4,1.8,ant);thick(bx(d)+d*(5+4*k),14-5*k,bx(d)+d*(9+8*k),14-9*k,1.8,.5,ant)}
   if(lv>=4)for(let i=0;i<3;i++)lf(side?47:48,11,(side?47:48)+(i-1)*6,1+Math.abs(i-1)*3,2.4,cc[i]);return true}
  /* sv===3: убор из крупных перьев */
  band();
  const n=3+Math.round(hs*4);
  for(let i=0;i<n;i++){const t=(i-(n-1)/2)/Math.max(1,(n-1)/2),ang=t*1.15,len=7+10*hs-Math.abs(t)*2,x0=side?47:48,y0=17;lf(x0,y0,x0+Math.sin(ang)*len*1.1,y0-Math.cos(ang)*len,2.6+hs*.9,cc[i%5])}
  if(!up&&lv>=2){const gx=side?54:48;P(R.gem,[[gx,15],[gx+2.5,19],[gx,23],[gx-2.5,19]],'metal')}
  return true}

 if(cl==='barb'){const iron=r>=4?plateCol(r):'#6a6a74',bone='#efe2c0';
  const fur=FURS[helm.ti||0],sv=helm.sv||0;
  P(iron,side?[[41,20],[42,14],[46,10],[52,10],[56,14],[57,19]]:[[40,20],[41,15],[45,11],[48,10],[51,11],[55,15],[56,20]],'metal');
  P(fur,side?[[40,17],[58,17],[58,21],[40,22]]:[[39,17],[57,17],[57,21],[39,22]],'cloth');for(let x=40;x<57;x+=4)D(lite(fur,.35),x,19+(x%3),2,2);
  if(r>=3&&!up)P(R.gem,side?[[53,11],[55,13],[53,15],[51,13]]:[[48,11],[50,13],[48,15],[46,13]],'metal');
  const x0=side?cx-3:cx,ds=side?[-1]:[-1,1];
  if(sv===0)for(const d of ds){const k=1+r*.5;P(bone,[[x0+d*7,17],[x0+d*10,15],[x0+d*(13+k),12],[x0+d*(15+k),7],[x0+d*(14+k),3],[x0+d*(12+k*.6),7],[x0+d*11,11],[x0+d*7,14]],'metal');P(R.trim,[[x0+d*7,15],[x0+d*10,14],[x0+d*10,17],[x0+d*7,18]],'metal')}
  else if(sv===1){P(fur,side?[[40,19],[41,10],[47,6],[54,7],[58,15],[58,19]]:[[39,19],[40,10],[45,6],[51,6],[56,10],[57,19]],'cloth');for(const d of ds){P(fur,[[x0+d*5,9],[x0+d*8,2],[x0+d*10,10]],'cloth')}if(!up){D(bone,side?55:45,19,1,3);D(bone,side?58:51,19,1,3)}}
  else if(sv===2)for(const d of ds){P(bone,[[x0+d*7,16],[x0+d*13,13],[x0+d*(19+r),7],[x0+d*(21+r),1],[x0+d*(17+r*.6),6],[x0+d*11,10],[x0+d*7,13]],'metal')}
  else for(let i=0;i<5;i++){const xx=(side?42:40)+i*3.8;P(iron,[[xx-1.4,12],[xx,5+(i%2)*3],[xx+1.4,12]],'metal')}
  return true}
 if(cl==='priest'){const col=R.cloth;
  P(col,side?[[41,19],[44,8],[50,1],[56,8],[58,19]]:[[40,19],[43,8],[48,1],[54,8],[57,19]],'cloth');
  P(R.trim,side?[[41,16],[58,16],[58,20],[41,20]]:[[40,16],[57,16],[57,20],[40,20]],'metal');
  if(!up){L(R.trim,[[side?50:48,4,side?50:48,15]],1.4,'metal');L(R.trim,[[side?47:45,8,side?53:51,8]],1.4,'metal')}
  if(r>=3&&!up)D(R.gem,side?54:48,17,2,2);
  if(r>=4){for(let i=0;i<10;i++){const a=i*Math.PI/5;D(R.trim,Math.round(48+Math.cos(a)*14),Math.round(6+Math.sin(a)*5),1,1)}}return true}
 return false}
function drawHead(A,look,dir,Y,helm){const skin=SKINS[look.skin],hair=HAIRS[look.hair],side=dir==='s',up=dir==='u';
 const r=helm?helm.r:-1,R=helm&&(helm.pal||RANKS[r]),full=helm&&helm.fam==='helm'&&r>=2&&!helm.dyn&&!helm.drac&&!helm.arc,cx=side?49:48;
 const P=(col,pts,mat)=>A.layer(col,a=>a.poly(at(pts,Y)),false,mat),L=(col,list,t,mat)=>A.layer(col,a=>list.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat),D=(col,x,y,w,h)=>A.dot(col,x,Y+y,w,h);
 if(up)drawBackHair(A,look,dir,Y);
 P(skin,side?[[43,16],[52,15],[55.8,18.8],[55.6,22.4],[57.6,26.2],[55.8,27.2],[55.2,30],[52.6,33],[47.2,32.2],[43.2,27]]:[[41.5,18],[44,15],[52,15],[54.5,18],[54.2,26],[51.8,30.2],[49.2,33.2],[46.8,33.2],[44.2,30.2],[41.8,26]],'skin');
 if(!up&&!side){D(skin,40.4,23.2,1,2.8);D(skin,54.6,23.2,1,2.8)}
 const dk=hex(mix(rgb(hair),[30,10,30],.45)),sh=hex(mix(rgb(skin),[95,38,48],.32)),sh2=hex(mix(rgb(skin),[70,26,34],.46));
 if(!up){const hl=rgb(hair),dark=(hl[0]+hl[1]+hl[2])/3<110,iris=dark?'#9e6e3c':'#4272a8',ir0=hex(mix(rgb(iris),[22,16,24],.5)),lid='#1c141c',brow=hex(mix(rgb(hair),[20,12,18],.38)),
   E=(col,fn)=>A.layer(col,fn,true,'skin');
  /* сдержанные героические глаза без аниме-бликов и румянца */
  const eye=(ex,rx,dx,out)=>{
   E(sh,a=>a.ell(ex,Y+24.6,rx*1.12,2.0));
   E('#ede8e0',a=>a.ell(ex,Y+24.7,rx*.96,1.35));
   E(ir0,a=>a.ell(ex+dx,Y+24.7,rx*.58,1.32));
   E(iris,a=>a.ell(ex+dx,Y+24.9,rx*.46,1.05));
   E(lid,a=>a.ell(ex+dx,Y+24.6,rx*.26,.7));
   E('#f6f4f0',a=>a.ell(ex+dx-rx*.18,Y+24.1,.4,.4));
   E(lid,a=>{a.line(ex-rx-.1,Y+23.7,ex+rx*.15,Y+23.1,1.1);a.line(ex+rx*.15,Y+23.1,ex+rx+.1,Y+23.7,1.0)});
   E(brow,a=>a.line(ex-rx*1.05,Y+21.7+(out<0?.15:-.15),ex+rx*1.05,Y+21.5+(out<0?-.2:.2),1.0))};
  if(side){
   E(sh,a=>{a.ell(46.4,Y+25.4,1.1,2.4);a.line(54.2,Y+27.5,55.8,Y+27.6,.8)});
   eye(53.0,1.75,.35,1);
   E(sh2,a=>a.line(53.2,Y+30.3,55.4,Y+30.0,.85));
   E(sh,a=>a.line(48.8,Y+31.8,52.8,Y+32.2,.8))}
  else{
   /* скулы, переносица, подбородок и спокойный рот */
   E(sh,a=>{a.line(42.4,Y+27.8,44.6,Y+30.0,.85);a.line(53.6,Y+27.8,51.4,Y+30.0,.85);a.line(47.4,Y+24.2,47.4,Y+27.6,.75)});
   eye(44.5,1.85,.12,-1);eye(51.5,1.85,-.12,1);
   D(sh2,47.4,27.8,1.2,.85);
   E('#7e4442',a=>a.line(46.3,Y+30.4,49.7,Y+30.4,.85));
   E(sh,a=>a.line(47.0,Y+31.3,49.0,Y+31.3,.7))}}
 if(look.beard&&!up){P(hair,side?[[45.5,27.5],[50,28.5],[55.5,27.5],[54.5,35.5],[51.2,40.2],[46.8,36.2]]:[[41.6,25],[44.5,28.5],[48,27.6],[51.5,28.5],[54.4,25],[53.4,34],[50,38.4],[48,41.2],[46,38.4],[42.6,34]],'hair');D('#763c3a',side?52.4:46.2,29.6,side?2.6:3.6,.9)}
 if(!full){
  if(up)P(hair,[[39,23],[40,15],[45,11],[51,11],[56,15],[57,23],[55,31],[52,29],[50,33],[47,29],[44,33],[43,28],[40,31]],'hair');
  else if(side){P(hair,[[40,23],[40,16],[44,11],[51,10],[56,13],[59,19],[55,18],[56,22],[52,18],[49,19],[47,17],[47,25],[44,23],[45,31],[41,29]],'hair')}
  else{P(hair,[[39,27],[38.5,17],[42.5,11.5],[48,9.5],[54,11.5],[58.5,17],[57,27],[56,31],[55.2,22],[54.6,17.5],[51.6,22.5],[50.4,17],[48,22.5],[45.6,17],[43.6,22.5],[42.6,18.5],[41.8,22],[40.6,31]],'hair')}
  const gl=hex(mix(rgb(hair),[255,232,190],.26)),dk2=hex(mix(rgb(hair),[20,6,20],.4));
  if(side){P(gl,[[43,13.5],[48,11.2],[53.5,12.4],[56.5,15.6],[52.5,14],[48,13.6],[44.5,15]],'hair');L(dk2,[[46,17,47,22],[50,16.5,50.5,20]],.8,'hair')}
  else{P(gl,[[43,14],[48,11],[53,13],[56,16],[52,14.4],[48,13.6],[44.6,15.2]],'hair');L(dk2,[[44.6,17.5,44,21.5],[48.4,17.2,48,22],[51.6,17.5,52.2,21.5]],.8,'hair');L(gl,[[41.4,19,41,26],[55.6,19,56,26]],.9,'hair')}}
 if(look.cls==='dancer'&&!up){const E=(pts)=>P(skin,pts,'skin');
  if(side)E([[44,21],[36,15],[45,26]]);else{E([[41,21],[33,15],[41,26]]);E([[55,21],[63,15],[55,26]])}}
 if(!helm)return;
 if(helm.arc){
  /* резная серебристо-стальная диадема-маска с высокими рожками и голубым камнем */
  if(!up){
   /* изящная нижняя/скуловая полумаска с прорезями для глаз */
   P(AR.MKD,side?[[47,20],[56,20],[57.5,27],[54,33],[48,32.5],[45,27]]:[[40.5,20],[55.5,20],[55.2,27.5],[51.5,33],[48,34],[44.5,33],[40.8,27.5]],'metal');
   P(AR.MK,side?[[47.5,20.5],[55.5,20.5],[56.5,26.8],[53.5,31.8],[48.5,31.2],[46,26.8]]:[[41.5,20.8],[54.5,20.8],[54.2,26.8],[51,31.5],[48,32.5],[45,31.5],[41.8,26.8]],'metal');
   L(AR.MKH,side?[[48,27,55,27],[52,22,55.5,29]]:[[42.5,26.8,47,28.8],[53.5,26.8,49,28.8],[48,21,48,32]],.9,'metal');
   /* светящиеся прорези глаз */
   if(side)P(AR.BLH,[[51.5,24.0],[55.2,23.6],[54.5,25.5],[51.8,25.4]],'metal');
   else for(const d of[-1,1])P(AR.BLH,[[48+d*1.8,24.4],[48+d*5.2,23.4],[48+d*4.6,25.6],[48+d*2.1,25.5]],'metal')}
  /* высокие изогнутые крылья-рожки короны (видны во всех ракурсах) */
  for(const d of side?[-1]:[-1,1]){const x=cx+d*7.0;
   P(AR.MKD,[[x,20.5],[x+d*3.4,13],[x+d*3.2,4.5],[x+d*1.2,11],[x+d*5.2,9.2],[x+d*4.6,17.5],[x,22]],'metal');
   P(AR.MK,[[x+d*.2,19.8],[x+d*2.8,13],[x+d*2.4,6.4],[x+d*1.0,12.4],[x+d*4.2,10.8],[x+d*3.6,17]],'metal');
   P(AR.MKH,[[x+d*1.2,16.5],[x+d*2.2,10.2],[x+d*2.8,15.5]],'metal')}
  /* обруч диадемы и серебряно-лазурный ромб на лбу */
  P(AR.MKD,side?[[39,17.5],[57,17.5],[57.5,21.5],[39,21.5]]:[[38.5,18],[57.5,18],[58,21.5],[48,23],[38,21.5]],'metal');
  P(AR.MKH,side?[[40,18],[56,18],[56.5,19.8],[40,19.8]]:[[39.5,18.4],[48,19.8],[56.5,18.4],[56.5,20.2],[48,21.6],[39.5,20.2]],'metal');
  if(!up){const gx=side?54:48;
   P(AR.MKH,[[gx,13.5],[gx+3.2,18.5],[gx,23.5],[gx-3.2,18.5]],'metal');
   P(AR.BL,[[gx,15.6],[gx+1.8,18.5],[gx,21.2],[gx-1.8,18.5]],'metal');
   D(AR.BLH,gx-.6,16.8,1.0,1.0)}
  return}
 if(helm.drac){
  /* открытая драконья диадема в стиле Draconic Leather (вместо капюшона) */
  for(const d of side?[-1]:[-1,1]){const x=cx+d*8.2;
   P(DR.SCD,[[x,19.5],[x+d*6.0,12.5],[x+d*13.0,3.5],[x+d*10.2,11.5],[x+d*15.2,10.2],[x+d*10.2,16.5],[x+d*5.8,20.5],[x,22]],'metal');
   P(DR.SC,[[x+d*.6,18.8],[x+d*5.6,12.5],[x+d*11.6,5.2],[x+d*9.4,12],[x+d*13.4,11.2],[x+d*9.0,16],[x+d*5.2,19.2]],'metal');
   P(DR.SCH,[[x+d*1.8,17.5],[x+d*6.0,12.2],[x+d*10.4,7.0],[x+d*8.2,12.4]],'metal')}
  P(DR.OB,side?[[39,17.5],[57,17.5],[58,21.2],[39,21.2]]:[[38,18.2],[58,18.2],[59,21.6],[48,23.2],[37,21.6]],'metal');
  P(DR.GM,side?[[39.5,17.2],[56.5,17.2],[57,19.4],[39.5,19.4]]:[[38.5,17.6],[48,19.0],[57.5,17.6],[58,19.8],[48,21.4],[38,19.8]],'metal');
  L(DR.GMH,side?[[41,17.8,56,17.8]]:[[40,18.2,48,19.5],[56,18.2,48,19.5]],.9,'metal');
  if(!up){const gx=side?54:48;
   P(DR.SC,[[gx,11.5],[gx+3.2,17.2],[gx,22.2],[gx-3.2,17.2]],'metal');
   P(DR.GL,[[gx,13.6],[gx+1.5,17.2],[gx,20.4],[gx-1.5,17.2]],'metal');
   D(DR.GLH,gx-.5,15.6,.9,1.8)}
  return}
 if(helm.dyn){
  /* массивный открытый венец-шлем Династии с крыльями и изумрудом */
  for(const d of side?[-1]:[-1,1]){const x=cx+d*8.5;
   P(DY.GD,[[x,20],[x+d*6.5,11],[x+d*14,1],[x+d*11.5,10],[x+d*16.5,8],[x+d*11.5,16],[x+d*13.5,18],[x+d*7.5,22],[x,24]],'metal');
   P(DY.PLH,[[x+d*1,18.5],[x+d*6.5,11.5],[x+d*12.5,3.5],[x+d*10.5,11],[x+d*14,9.8],[x+d*10,16],[x+d*6,20]],'metal')}
  P(DY.CR,side?[[40,18],[44,9],[53,9],[57,18]]:[[39,19],[43,10],[48,6],[53,10],[57,19]],'cloth');
  P(DY.PL,side?[[39,19],[42,12],[48,9],[54,12],[58,19]]:[[38,20],[40,13],[48,8],[56,13],[58,20]],'metal');
  P(DY.GD,side?[[38,17.5],[58,17.5],[58.5,21.5],[38,21.5]]:[[37,18.5],[59,18.5],[59.5,22],[37,22]],'metal');
  if(!up){const gx=side?54:48;
   P(DY.GD,[[gx,11],[gx+3.4,17.5],[gx,22.5],[gx-3.4,17.5]],'metal');
   P(DY.EM,[[gx,13.5],[gx+2,17.5],[gx,20.5],[gx-2,17.5]],'metal');
   D(DY.EMH,gx-.8,15.2,1,1)}
  return}
 if(helm.cls&&helm.r>=2&&classHelm(helm,P,L,D,side,up,cx,r,R))return;
 if(helm.fam==='hood'){const col=r===0?'#6e5c4a':R.cloth,pk=r>=2?r:0;
  A.layer(col,a=>{a.poly(at(side?[[39,32],[37,20],[41,11],[36,10-pk],[48,8],[56,12],[61,20],[55,18],[47,18],[44,24],[46,32],[55,36],[50,40],[38,40],[34,42]]
     :up?[[36,36],[37,20],[42,11],[48,6-pk],[54,11],[59,20],[60,36],[54,40],[48,43],[42,40]]
     :[[35,37],[37,20],[42,11],[48,6-pk],[54,11],[59,20],[61,37],[55,40],[52,35],[55,27],[54,19],[48,15],[42,19],[41,27],[44,35],[41,40]],Y))});
  if(!up&&(helm.cls==='rogue'||helm.cls==='archer')&&helm.sv===1){for(const x of side?[52]:[43,50]){A.layer('#1a1218',a=>a.ell(x+1.5,Y+23.5,2.6,2.6));A.layer(R.gem,a=>a.ell(x+1.5,Y+23.5,1.6,1.6),false,'metal')}L(R.trim,side?[[44,23,56,23]]:[[41,23,56,23]],.8,'metal')}
  else if(!up&&(helm.cls==='rogue'||helm.cls==='archer')){const mk=helm.cls==='rogue'?'#1c1424':'#46561e';P(mk,side?[[47,27],[57,26],[55,34],[48,35],[45,31]]:[[42,27],[54,27],[53,33],[48,37],[43,33]],'cloth');if(helm.cls==='rogue'&&r>=3)for(const x of side?[52]:[43,50])D(R.gem,x,23,3,1)}
  if(helm.cls==='archer'&&r>=2){const q=side?[[41,12],[31,1],[37,13]]:[[56,13],[65,2],[60,14]];P('#d8553a',q);P('#efe2b8',side?[[43,11],[36,0],[40,12]]:[[53,12],[59,1],[58,12]])}
  if(r>=1){const t=R.trim;if(up)L(t,[[48,8,48,40]],1.2,'metal');else if(side)L(t,[[61,20,47,18],[47,18,44,25],[44,25,46,32],[46,32,55,36]],1.4,'metal');else L(t,[[41,29,42,19],[42,19,48,15],[48,15,54,19],[54,19,55,29],[55,29,52,35],[41,29,44,35]],1.3,'metal')}
  if(r>=3&&!up){P(r===5?R.main:R.cloth,side?[[47,27],[57,26],[54,33],[48,34]]:[[42,27],[48,26],[54,27],[52,32],[48,35],[44,32]]);
   const gx=side?53:48;P(R.gem,[[gx,11],[gx+2,14],[gx,17],[gx-2,14]],'metal');if(r===5)for(const x of side?[52]:[43,50])D(R.gem,x,23,3,1)}
  if(r>=4&&!helm.cls)for(const d of side?[-1]:[-1,1])P(r===4?'#fff3d6':R.trim,[[cx+d*9,17],[cx+d*19,4],[cx+d*15,14],[cx+d*19,13],[cx+d*11,24]],r===4?'cloth':'metal');return}
 if(helm.fam==='hat'){
  if(r>=4&&!helm.cls){const h=7+r;P(R.trim,[[39,16],[37,16-h*.8],[43,11],[48,14-h],[53,11],[59,16-h*.8],[57,16]],'metal');P(R.cloth,[[39,14],[57,14],[57,18],[39,18]]);L(R.trim,[[39,18,57,18]],1.2,'metal');
   for(const x of[41,47,53])D(R.gem,x,15,2,2);P(R.gem,[[48,6],[51,10],[48,13],[45,10]],'metal');return}
  const col=r===0?'#6e6058':R.cloth,t=helm.ti!=null?helm.ti*.28+.4:r*.7;
  P(col,[[40,17],[43,8-t*.3],[41,3-t],[side?30:34,6-t],[37,1-t],[48,0-t*.5],[52,8],[56,17]]);
  P(col,side?[[33,18],[42,14],[56,14],[66,19],[57,20],[40,21]]:[[31,19],[40,15],[56,15],[65,19],[57,21],[48,19],[39,21]]);
  L(R.trim,[[41,14,55,14]],2.4,'metal');if(r>=1)L(R.trim,side?[[34,19,42,21],[57,20,65,19]]:[[32,19,39,20.5],[57,20.5,64,19]],1,'metal');
  if(r>=2&&!up&&(helm.ti==null||helm.ti>=1)){const gx=side?53:48;P(R.gem,[[gx,11],[gx+3,14],[gx,17],[gx-3,14]],'metal');D('#ffffff',gx-1,13,1,1)}
  if(r>=3)for(const[x,y]of[[45,8],[50,11],[42,4]])D(R.gem,x,y,2,2);return}
 const col=plateCol(r);
 if(r>=4&&(!helm.cls||helm.cls==='pala')){const ds=side?[-1]:[-1,1];for(const d of ds){const x=cx+d*8;
   if(r===4)P('#fff3d6',[[x,20],[x+d*7,12],[x+d*13,2],[x+d*11,11],[x+d*15,9],[x+d*11,16],[x+d*13,17],[x+d*7,21],[x,25]]);
   else P('#ead8b8',[[x-d*2,17],[x+d*7,13],[x+d*9,3],[x+d*8,-1],[x+d*13,6],[x+d*13,15],[x+d*8,20],[x,22]])}}
 if(r>=3&&r<5&&(!helm.cls||helm.cls==='pala'))P(R.cloth,side?[[52,12],[44,4],[32,8],[28,18],[37,12],[43,13]]:[[45,12],[43,6],[48,2],[53,6],[51,12]]);
 if(!full){P(col,side?[[40,20],[41,14],[45,10],[52,10],[56,14],[57,20]]:[[39,21],[40,15],[44,11],[48,9],[52,11],[56,15],[57,21]],'metal');
  P(R.trim,side?[[39,18],[58,18],[58,21],[39,21]]:[[38,19],[58,19],[58,22],[38,22]],'metal');
  if(r===1&&!up){P(R.trim,side?[[55,20],[58,20],[58,28],[56,28]]:[[47,20],[49,20],[49,27],[47,27]],'metal');for(const d of side?[-1]:[-1,1])P(col,[[48+d*7,21],[48+d*10,21],[48+d*9,30],[48+d*7,28]],'metal')}return}
 P(col,side?[[39,26],[39,16],[44,11],[51,10],[56,13],[59,19],[59,21],[49,22],[50,27],[58,26],[55,34],[46,34],[41,31]]
   :up?[[39,18],[43,12],[48,9],[53,12],[57,18],[58,29],[54,34],[42,34],[38,29]]
   :[[38,18],[43,12],[48,9],[53,12],[58,18],[58,28],[53,35],[50,31],[55,27],[55,22],[49,22],[49,27],[47,27],[47,22],[41,22],[41,27],[46,31],[43,35],[38,28]],'metal');
 L(R.trim,up?[[48,10,48,33],[39,22,57,22]]:side?[[39,19,58,19],[48,10,48,19]]:[[38,19,58,19],[48,10,48,19],[48,19,48,27]],1.6,'metal');
 if(!up&&r===5)for(const x of side?[52]:[43,50])D(R.gem,x,23,3,2);
 if(r>=3&&!up){const gx=side?55:48;P(R.gem,[[gx,12],[gx+2.5,15.5],[gx,19],[gx-2.5,15.5]],'metal');D('#ffffff',gx-1,14,1,1)}
 if(r===5&&!side&&(!helm.cls||helm.cls==='pala'))for(const x of[42,54])P('#ead8b8',[[x-2,13],[x,6],[x+2,13]])}

/* кадр: dir d|u|s, f 0..3 ходьба, 4 замах, 5 удар */
/* коды кадров: 10..17 ходьба (8), 20..25 атака (6), 30..33 дыхание в покое (4); 0..5 старые, для совместимости */
const F_WALK=10,F_ATK=20,F_IDLE=30;
function poseOf(f){if(f<6)f=[30,11,30,15,21,23][f];return f>=30?{k:'i',i:f-30}:f>=20?{k:'a',i:f-20}:{k:'w',i:f-10}}
const cache=new Map();
function frame(look,dir,f){
 const e=look.eq,key=[look.skin,look.hair,look.style,look.beard,look.dual,look.two,look.cls,dir,f,...Object.keys(SLOTS).map(s=>e[s]||'-')].join();
 let c=cache.get(key);if(c)return c;
 const it=s=>e[s]&&ITEMS[e[s]],skin=SKINS[look.skin],side=dir==='s';
 const armor=it('armor'),weapon=it('weapon'),shield=it('shield'),cape=it('cape');GLV=it('hands')||null;
 const po=poseOf(f),isW=po.k==='w',isA=po.k==='a',ph=isW?po.i/8*Math.PI*2:0,sn=Math.sin(ph),cs=Math.cos(ph);
 const Y=isW?[0,0,1,0,0,0,1,0][po.i]:isA?[0,0,0,1,1,0][po.i]:po.k==='i'?[0,0,1,1][po.i]:0;
 const sw=isW?sn*(side?4:2):0;
 const wx=dir==='d'?34:dir==='u'?62:53,m=dir==='d'?-1:1;
 const wf=weapon&&weapon.fam,down=!!weapon&&!look.two&&wf!=='bow'&&wf!=='staff';
 const isMS=(look.cls==='mage'||look.cls==='shaman')&&!!look.two&&(wf==='staff'||wf==='totem');
 const isSWand=!!(weapon&&weapon.dz&&weapon.dz.k==='s_wand'),isBow=wf==='bow',isSBow=!!(weapon&&weapon.dz&&weapon.dz.k==='s_bow'),isAk=!!(weapon&&weapon.dz&&weapon.dz.k==='s_blade'),isSSw=!!(weapon&&weapon.dz&&weapon.dz.k==='s_sword'),isDancer=look.cls==='dancer'&&!!look.dual&&!!weapon,isSShield=!!(shield&&shield.sz),isDyn=!!(armor&&armor.dyn)||!!(it('helm')&&it('helm').dyn),isDrac=!!(armor&&armor.drac)||!!(it('helm')&&it('helm').drac),isArc=!!(armor&&armor.arc)||!!(it('helm')&&it('helm').arc);
 const pad=isMS?54:(isSWand||isSBow||isSShield||isAk||isSSw||isDancer||((isDyn||isDrac||isArc)&&look.dual))?40:(isBow||look.dual)?20:(isDyn||isDrac||isArc)?14:0,FW2=FW+pad*2,FH2=FH+pad*2,A=new Art(FW2*2,FH2*2,2,pad,pad);A.anime=true;HD=true;
 /* опорные позы (fk: 0 покой, 4 замах, 5 удар), потом между ними считаются промежуточные кадры */
 const keyPose=(fk,sw)=>{
  let h=[wx+(side?sw:0),56-(side?0:Math.max(0,sw*m))],ang=down?(side?2.55:Math.PI-m*.5):(side?.6:m*.36),gd=22;
  if(fk===4){h=side?[41,40]:[wx+m*5,42];ang=side?-.9:m*.9}
  if(fk===5){h=side?[61,48]:dir==='d'?[38,59]:[59,45];ang=side?1.72:dir==='d'?3.55:-.3}
  if(isBow){
   if(side){h=fk===4?[49,50]:fk===5?[60,50]:[51+sw*.45,56]}
   else if(dir==='d'){h=fk===4?[39,52]:fk===5?[40,59]:[40,56-Math.max(0,sw*m)*.4]}
   else{h=fk===4?[57,52]:fk===5?[56,49]:[56,56-Math.max(0,sw*m)*.4]}
   ang=dir==='u'?-Math.PI/2:Math.PI/2}
  if(weapon&&weapon.fam==='staff'&&fk<4)ang=side?.14:m*.1;
  if(isSWand&&fk<4)ang=side?2.38:Math.PI-m*.68;
  let off=[dir==='d'?62:dir==='u'?34:44-sw,56-(side?0:Math.max(0,-sw*m))],offAng=down?(side?Math.PI+.7:Math.PI+m*.5):(side?-.7:-m*.36);
  if(look.dual){if(fk===4){off=side?[38,42]:[off[0]-m*4,42];offAng=side?-1.2:-m*.9}if(fk===5){off=side?[55,54]:[off[0],50];offAng=side?1.45:-m*.2}}
  if(isDancer&&fk<4){
   if(side){h=[54+sw,55.5];ang=1.6;off=[50-sw*.45,49.5];offAng=1.45}
   else{ang=Math.PI-m*.45;offAng=Math.PI+m*.45}}
  if(look.two&&weapon){
   if(isMS){
    if(side){h=[49+sw*.45,60];ang=.58;gd=20;if(fk===4){h=[45,51];ang=.22;gd=18}if(fk===5){h=[54,55];ang=1.08;gd=21}}
    else{const dm=-m;h=[dir==='d'?40:56,60];ang=.79*dm;gd=23.5;if(fk===4){h=[dir==='d'?42:54,53];ang=.58*dm;gd=20}if(fk===5){h=[dir==='d'?37:59,56];ang=1.06*dm;gd=23.5}}
    off=[h[0]+gd*Math.sin(ang),h[1]-gd*Math.cos(ang)]}
   else{
    if(side){h=[53+sw/2,55];ang=.55;if(fk===4){h=[49,44];ang=-.35}if(fk===5){h=[56,51];ang=1.3}}
    else{h=[dir==='d'?40:56,57];ang=wf==='staff'||wf==='totem'?.22*m:m<0?.9:-.9;if(fk===4){h=[h[0],48];ang*=.6}if(fk===5){h=[h[0]-m*2,52];ang*=1.4}}
    off=[h[0]+12*Math.sin(ang),h[1]-12*Math.cos(ang)]}}
  return{h,ang,off,offAng,gd}};
 const mixP=(p,q,t)=>({h:[p.h[0]+(q.h[0]-p.h[0])*t,p.h[1]+(q.h[1]-p.h[1])*t],ang:p.ang+(q.ang-p.ang)*t,off:[p.off[0]+(q.off[0]-p.off[0])*t,p.off[1]+(q.off[1]-p.off[1])*t],offAng:p.offAng+(q.offAng-p.offAng)*t,gd:p.gd+(q.gd-p.gd)*t});
 let P0;
 if(isA){const R=keyPose(0,0),Wk=keyPose(4,0),Sk=keyPose(5,0);P0=[mixP(R,Wk,.45),Wk,mixP(Wk,Sk,.62),Sk,mixP(Sk,R,.3),mixP(Sk,R,.7)][po.i]}
 else{P0=keyPose(0,sw);if(po.k==='i'&&!isBow)P0.ang+=[0,.02,.04,.02][po.i]*(side?1:isMS?-m:m)}
 let h=[P0.h[0],P0.h[1]+Y],ang=P0.ang,off=[P0.off[0],P0.off[1]+Y],offAng=P0.offAng;
 const WW=mkWarp(look.cls,side),wxy=(x,y)=>WW?[WW.x(x,y),y]:[x,y];
 if(isMS){
  /* верхняя рука кладётся точно на прямую ось посоха в экранных координатах */
  const[gx,gy]=hd(...wxy(h[0],h[1]+1)),[ox0,oy0]=invHd(gx+P0.gd*Math.sin(ang),gy-P0.gd*Math.cos(ang));
  off=[WW?48+(ox0-48)/WW.k(oy0-1):ox0,oy0-1]}
 const wp=[],wpx=new Map();
 const wcfg=isMS?(weapon.dz&&weapon.dz.k==='s_staff'?{sL:54,ws:1.18,butt:.74}:weapon.dz&&weapon.dz.k==='s_totem'?{sL:54,ws:1.25,butt:.74}:{L:53,ws:1.27,butt:.72}):null;
 /* запоминаем, где лежит оружие и какие пиксели оно заняло: по ним рисуется свечение */
 const putWeapon=(x,y,a)=>{[x,y]=wxy(x,isMS?y+1:y);WARP=null;const before=A.px.slice();let tx,ty;
  if(isMS||isBow||isAk||isSSw){const by=isBow?(dir==='u'?(isSBow?-.5:2.4):(isSBow?.5:-2.4)):0;[tx,ty]=hd(x,y+by);HD=false;drawWeapon(A,weapon,tx,ty,a,wcfg);HD=true}
  else{drawWeapon(A,weapon,x,y,a);[tx,ty]=hd(x,y)}
  WARP=WW;
  const span=isMS?(weapon.dz&&weapon.dz.k==='s_staff'?[18,(wcfg.sL+38)*.72*wcfg.ws,14*wcfg.ws]:weapon.dz&&weapon.dz.k==='s_totem'?[18,(wcfg.sL+38)*.68*wcfg.ws,14*wcfg.ws]:[24,(wcfg.L+15)*wcfg.ws,(wf==='totem'?7:6)*wcfg.ws]):null;
  wp.push({it:weapon,x:tx,y:ty,ang:a,span});
  for(let k=0;k<A.px.length;k++)if(A.px[k]!==before[k])wpx.set(k,A.px[k])};
 const offWpn=()=>look.dual&&weapon&&putWeapon(off[0],off[1],offAng);
 WARP=WW;const head=()=>{WARP=null;drawHead(A,look,dir,Y,it('helm'));WARP=WW},bhair=()=>{WARP=null;drawBackHair(A,look,dir,Y);WARP=WW},shd=(x,y,opt)=>{if(!shield)return;const[p]=wxy(x,y);WARP=null;if(shield.sz){const[tx,ty]=hd(p,y);HD=false;drawShield(A,shield,tx,ty,opt);HD=true}else drawShield(A,shield,p,y);WARP=WW};
 const arm=(hand,right,out)=>drawArm(A,armor,skin,side?(right?50:46):(right?57:39),Y+38,hand[0],hand[1],out);
 const grip=hand=>drawGrip(A,armor,skin,hand[0],hand[1]);
 const legs=()=>{const l=it('legs'),b=it('boots'),F=88;
  if(side){const s=isW?sn*9:isA?[-2,-4,1,7,6,3][po.i]:0,l1=isW?Math.max(0,-cs)*3.5:0,l2=isW?Math.max(0,cs)*3.5:0;drawLeg(A,l,b,skin,47,47-s*.4,46-s,F-l1,1);drawLeg(A,l,b,skin,49,49+s*.55,50+s,F-l2,1)}
  else{const a=isW?Math.max(0,sn)*5:0,z=isW?Math.max(0,-sn)*5:0,st=isA?[0,0,1,3,2,1][po.i]:0;drawLeg(A,l,b,skin,45,43,42,F-a-st*.5);drawLeg(A,l,b,skin,51,53,54,F-z+st*.5)}};
 const wpn=()=>weapon&&putWeapon(h[0],h[1],ang);
 const robeOver=armor&&armor.fam==='robe';
 /* верхушка посоха рисуется поверх наплечий и рук */
 const wTop=()=>{if(!(wf==='staff'||wf==='totem')||isMS)return;const lim=(Y+44)*A.s*FW;for(const[k,v]of wpx)if(k<lim)A.px[k]=v};
 if(dir==='d'){cape&&drawCape(A,cape,dir,Y,Math.abs(sw)/2);bhair();legs();drawArmor(A,armor,dir,Y,skin);head();
  if(isMS){arm(off,true,1);arm(h,false,-1);wpn();grip(off);grip(h)}
  else if(look.two){wpn();arm(off,true,1);arm(h,false,-1);wTop()}else{offWpn();arm(off,true,1);isSShield?shd(71,Y+52.5,{ang:.13,sx:.88,sc:shield.sz==='pala'?1.09:1.01,edge:-2.2}):shd(63,Y+54);wpn();arm(h,false,-1)}}
 else if(dir==='u'){wpn();offWpn();legs();drawArmor(A,armor,dir,Y,skin);arm(off,false,-1);arm(h,true,1);cape&&drawCape(A,cape,dir,Y,Math.abs(sw)/2);head();isSShield?shd(25,Y+52.5,{ang:-.13,sx:.88,sc:shield.sz==='pala'?1.09:1.01,edge:2.2}):shd(33,Y+54);wTop()}
 else if(isMS){arm(off,false,0);cape&&drawCape(A,cape,dir,Y,Math.abs(sw)/4);bhair();legs();drawArmor(A,armor,dir,Y,skin);head();arm(h,true,0);wpn();grip(off);grip(h)}
 else{offWpn();if(!look.two)arm(off,false,0);cape&&drawCape(A,cape,dir,Y,Math.abs(sw)/4);isSShield?shd(32-sw*.4,Y+50,{ang:-.16,sx:.84,sc:shield.sz==='pala'?1.09:1.01,edge:2.0}):shd(39,Y+51);bhair();legs();drawArmor(A,armor,dir,Y,skin);head();wpn();if(look.two)arm(off,false,0);arm(h,true,0);wTop()}
 WARP=null;HD=false;
 c=A.done();c.k=2;c.pad=pad;
 const mask=only=>{const W2=FW2*2,H2=FH2*2,m=cv(W2,H2),g=m.getContext('2d');g.fillStyle='#fff';for(const[k,col]of wpx)if(!only||A.px[k]===col)g.fillRect(k%W2,k/W2|0,1,1);const o=cv(FW2,FH2);o.getContext('2d').drawImage(m,0,0,FW2,FH2);return o};
 c.wp=wp;c.halo=mask(false);c.vis=mask(true);cache.set(key,c);return c}

/* иконка: только сам предмет, обрезанный по краям */
const icons={};
function copy(c){const n=cv(c.width,c.height);n.getContext('2d').drawImage(c,0,0);return n}
function jewelArt(A,v){const st=Object.keys(v.stats)[0],gem={str:'#ff4a3c',vit:'#4ae06a',agi:'#ffd84a',int:'#4ab8ff'}[st],R=RANKS[v.r],met=['#b8764a','#c8d0dc','#9ab0c8','#c8b8e0','#e8c050','#f8f0ff'][v.r];
 if(v.slot==='ring'){A.layer(met,a=>{a.ell(48,52,13,13);a.ell(48,52,8.5,8.5,0)},false,'metal');A.layer(met,a=>a.poly([[41,40],[55,40],[58,46],[48,50],[38,46]]),false,'metal');A.layer(gem,a=>a.ell(48,42,4.5,4.5),false,'metal')}
 else if(v.slot==='neck'){A.layer(met,a=>{a.line(30,28,48,60,2.4);a.line(66,28,48,60,2.4);a.line(30,28,26,18,2);a.line(66,28,70,18,2)},false,'metal');A.layer(met,a=>a.poly([[48,56],[55,64],[48,74],[41,64]]),false,'metal');A.layer(gem,a=>a.ell(48,65,4,5),false,'metal')}
 else{A.layer(met,a=>{a.poly([[48,26],[64,40],[58,66],[48,74],[38,66],[32,40]]);},false,'metal');A.layer(R.trim||'#ddd',a=>{a.line(48,30,48,70,1.6);a.line(35,44,61,44,1.6)},false,'metal');A.layer(gem,a=>a.ell(48,50,6,7),false,'metal');A.dot('#fff',46,47,2,2)}}
function icon(id){if(icons[id])return copy(icons[id]);
 const v=ITEMS[id],isSB=!!(v.dz&&v.dz.k==='s_bow'),isImp=!!(v.dz&&(v.dz.k==='s_staff'||v.dz.k==='s_totem')),isAk=!!(v.dz&&v.dz.k==='s_blade'),isSSw=!!(v.dz&&v.dz.k==='s_sword'),hi=true,A=new Art(FW*2,FH*2,2),skin=SKINS[0],AW0=A.w;A.anime=true;
 if(v.slot==='weapon'){const vv=v.dz&&v.r<6&&(v.dz.k==='staff'||v.dz.k==='totem')?{...v,dz:{...v.dz,L:Math.min(v.dz.L,17)}}:isSB?{...v,dz:{...v.dz,S:1.04}}:isImp?{...v,dz:{...v.dz,sL:34,S:.94}}:isAk?{...v,dz:{...v.dz,S:1.12}}:isSSw?{...v,dz:{...v.dz,S:1.04}}:v;drawWeapon(A,vv,isSB?50:isImp?26:isAk?26:isSSw?30:v.fam==='bow'?48:36,isSB?50:isImp?70:isAk?72:isSSw?68:v.fam==='bow'?48:64,isSB?Math.PI+.78:isImp?.78:isAk?.79:isSSw?.78:v.fam==='bow'?.6:.75)}
 else if(v.slot==='shield')drawShield(A,v,48,48);
 else if(v.slot==='cape')drawCape(A,v,'u',0,0);
 else if(v.slot==='hands'&&v.arc){for(const d of[-1,1]){const x=48+d*10.5;
  A.layer(AR.IV,a=>a.poly([[x-5.2,38],[x+5.2,38],[x+6.0,47],[x-6.0,47]]),false,'metal');
  A.layer(AR.IVH,a=>a.poly([[x-2.6,39],[x+2.4,39],[x+2.8,45.5],[x-2.4,45.5]]),true,'metal');
  A.layer(AR.GD,a=>a.poly([[x-5.8,37.5],[x+5.8,37.5],[x+6.4,40],[x-6.4,40]]),false,'metal');
  A.layer(AR.CR,a=>a.poly([[x-5.2,47],[x+5.2,47],[x+5.6,56],[x+2.2,61],[x-2.2,61],[x-5.6,56]]),false,'cloth');
  A.layer(AR.GD,a=>a.line(x-5.6,47.5,x+5.6,47.5,1.6),false,'metal');
  A.layer(AR.BL,a=>a.ell(x,43.5,1.7,2.0),false,'metal');A.dot(AR.BLH,x-.5,42.7,.8,.8)}}
 else if(v.slot==='hands'&&v.drac){for(const d of[-1,1]){const x=48+d*10.5;
  A.layer(DR.SCD,a=>a.poly([[x-5.5,38],[x+5.5,38],[x+7.4+d*2.4,35],[x+6.4,47],[x-6.4,47]]),false,'metal');
  A.layer(DR.SC,a=>a.poly([[x-5.0,39],[x+5.0,39],[x+6.6+d*1.8,36.8],[x+5.8,46.5],[x-5.8,46.5]]),false,'metal');
  A.layer(DR.SCH,a=>a.poly([[x-2.6,39.5],[x+2.6,39.5],[x+3.0,45.2],[x-2.4,45.2]]),true,'metal');
  A.layer(DR.OB,a=>a.poly([[x-5.4,47],[x+5.4,47],[x+5.8,56],[x+2.4,61],[x-2.4,61],[x-5.8,56]]),false,'metal');
  A.layer(DR.GM,a=>a.line(x-5.6,47.5,x+5.6,47.5,1.8),false,'metal');
  A.layer(DR.GM,a=>a.line(x-5.4,52.5,x+5.4,52.5,1.3),false,'metal');
  A.layer(DR.GL,a=>a.ell(x,43,1.5,2.2),false,'metal');A.dot(DR.GLH,x-.4,42,.8,1.2)}}
 else if(v.slot==='hands'&&v.dyn){for(const d of[-1,1]){const x=48+d*10.5;
  A.layer(DY.CR,a=>a.poly([[x-5.5,38],[x+5.5,38],[x+6.5,47],[x-6.5,47]]),false,'cloth');
  A.layer(DY.GD,a=>a.poly([[x-6.2,37],[x+6.2,37],[x+7.4,47],[x+4.8,49],[x-4.8,49],[x-7.4,47]]),false,'metal');
  A.layer(DY.PL,a=>a.poly([[x-5.0,39],[x+5.0,39],[x+6.0,46.5],[x-6.0,46.5]]),false,'metal');
  A.layer(DY.PLH,a=>a.poly([[x-3.0,39.5],[x+2.0,39.5],[x+2.8,45.5],[x-2.6,45.5]]),true,'metal');
  A.layer(DY.PL,a=>a.poly([[x-5.4,47],[x+5.4,47],[x+5.8,56],[x+2.4,61],[x-2.4,61],[x-5.8,56]]),false,'metal');
  A.layer(DY.PLH,a=>a.poly([[x-2.6,48],[x+2.2,48],[x+2.4,57],[x-2.2,57]]),true,'metal');
  A.layer(DY.GD,a=>a.line(x-5.8,51.5,x+5.8,51.5,1.8),false,'metal');
  A.layer(DY.GD,a=>a.line(x-5.4,55.5,x+5.4,55.5,1.3),false,'metal');
  A.layer(DY.EM,a=>a.ell(x,43,2.0,2.2),false,'metal');A.dot(DY.EMH,x-.7,42,1,1)}}
 else if(v.slot==='hands'){GLV=v;for(const d of[-1,1])drawArm(A,null,skin,48+d*9,38,48+d*11,50,d);GLV=null;for(let k=0;k<A.px.length;k++)if(((k/AW0|0)/A.s)<44)A.px[k]=null}
 else if(v.jewel){jewelArt(A,v)}
 else if(v.slot==='armor'){drawArmor(A,v,'d',0,skin);if(v.fam!=='robe'||v.arc)for(const d of[-1,1])drawArm(A,v,skin,48+d*9,38,48+d*13,48,d);for(let k=0;k<A.px.length;k++)if(((k/AW0|0)/A.s)<((v.dyn||v.drac||v.arc)?27:31))A.px[k]=null}
 else if(v.slot==='legs'&&v.arc){drawLeg(A,v,null,'#ebe8f0',45,43,42,88);drawLeg(A,v,null,'#ebe8f0',51,53,54,88);
  A.layer(AR.CR,a=>a.poly([[40,52],[56,52],[55,60],[48,64],[41,60]]),false,'cloth');
  A.layer(AR.GD,a=>a.poly([[39,51.5],[57,51.5],[56.5,55],[48,57.5],[39.5,55]]),false,'metal');
  A.layer(AR.BL,a=>a.ell(48,54.5,1.8,2.0),false,'metal');A.dot(AR.BLH,47.4,53.7,.8,.8);
  for(let k=0;k<A.px.length;k++)if(((k/AW0|0)/A.s)>81)A.px[k]=null}
 else if(v.slot==='legs'&&v.drac){drawLeg(A,v,null,'#252128',45,43,42,88);drawLeg(A,v,null,'#252128',51,53,54,88);
  A.layer(DR.OB,a=>a.poly([[39,52],[57,52],[56,59],[48,62],[40,59]]),false,'cloth');
  A.layer(DR.SC,a=>a.line(39.5,52.6,56.5,52.6,1.8),false,'metal');
  A.layer(DR.GM,a=>a.poly([[44,54],[52,54],[51,60],[48,64],[45,60]]),false,'metal');
  A.layer(DR.GL,a=>a.ell(48,55,1.6,2.2),false,'metal');A.dot(DR.GLH,47.6,54.2,.8,1.2);
  for(let k=0;k<A.px.length;k++)if(((k/AW0|0)/A.s)>81)A.px[k]=null}
 else if(v.slot==='legs'&&v.dyn){drawLeg(A,v,null,'#3a2a22',45,43,42,88);drawLeg(A,v,null,'#3a2a22',51,53,54,88);
  A.layer(DY.CR,a=>a.poly([[38,52],[58,52],[57,59],[48,62],[39,59]]),false,'cloth');
  A.layer(DY.GD,a=>a.poly([[37.5,51.5],[58.5,51.5],[58,54.5],[48,56.5],[38,54.5]]),false,'metal');
  A.layer(DY.PL,a=>a.poly([[43,55],[53,55],[52,61],[48,64],[44,61]]),false,'metal');
  A.layer(DY.GD,a=>a.poly([[48,51.5],[52,55],[48,59],[44,55]]),false,'metal');
  A.layer(DY.EM,a=>a.ell(48,55,2.2,2.2),false,'metal');A.dot(DY.EMH,47.2,54.2,1,1);
  for(let k=0;k<A.px.length;k++)if(((k/AW0|0)/A.s)>81)A.px[k]=null}
 else if(v.slot==='legs'){drawLeg(A,v,null,'#3a2a22',45,43,42,88);drawLeg(A,v,null,'#3a2a22',51,53,54,88);A.layer(v.r===0?'#6e5a44':v.r===1?'#7c5436':plateCol(v.r),a=>a.poly([[41,53],[55,53],[56,60],[40,60]]),false,v.r>=2?'metal':'cloth');for(let k=0;k<A.px.length;k++)if(((k/AW0|0)/A.s)>81)A.px[k]=null}
 else if(v.slot==='boots'){drawLeg(A,null,v,'#000000',40,40,40,88,1);drawLeg(A,null,v,'#000000',56,56,56,88,1);for(let k=0;k<A.px.length;k++)if(((k/AW0|0)/A.s)<((v.dyn||v.drac||v.arc)?69:73))A.px[k]=null}
 else if(v.slot==='helm'&&v.arc){const Y=30,P=(col,pts,mat='metal',fl=false)=>A.layer(col,a=>a.poly(at(pts,Y)),fl,mat),L=(col,pts,t,mat='metal')=>A.layer(col,a=>pts.forEach(p=>a.line(p[0],Y+p[1],p[2],Y+p[3],t)),false,mat);
  for(const d of[-1,1]){const x=48+d*7.0;
   P(AR.MKD,[[x,20.5],[x+d*3.4,13],[x+d*3.2,4.5],[x+d*1.2,11],[x+d*5.2,9.2],[x+d*4.6,17.5],[x,22]]);
   P(AR.MK,[[x+d*.2,19.8],[x+d*2.8,13],[x+d*2.4,6.4],[x+d*1.0,12.4],[x+d*4.2,10.8],[x+d*3.6,17]]);
   P(AR.MKH,[[x+d*1.2,16.5],[x+d*2.2,10.2],[x+d*2.8,15.5]],'metal',true)}
  P(AR.MKD,[[40.5,20],[55.5,20],[55.2,27.5],[51.5,33],[48,34.5],[44.5,33],[40.8,27.5]]);
  P(AR.MK,[[41.5,20.8],[54.5,20.8],[54.2,26.8],[51,31.5],[48,32.8],[45,31.5],[41.8,26.8]]);
  L(AR.MKH,[[42.5,26.8,47,28.8],[53.5,26.8,49,28.8],[48,21,48,32.4]],.9);
  for(const d of[-1,1])P(AR.BLH,[[48+d*1.8,24.4],[48+d*5.2,23.4],[48+d*4.6,25.6],[48+d*2.1,25.5]]);
  P(AR.MKD,[[38.5,18],[57.5,18],[58,21.5],[48,23],[38,21.5]]);
  P(AR.MKH,[[39.5,18.4],[48,19.8],[56.5,18.4],[56.5,20.2],[48,21.6],[39.5,20.2]]);
  P(AR.MKH,[[48,13.5],[51.2,18.5],[48,23.5],[44.8,18.5]]);
  P(AR.BL,[[48,15.6],[49.8,18.5],[48,21.2],[46.2,18.5]]);
  A.dot(AR.BLH,47.4,Y+16.8,1.0,1.0)}
 else if(v.slot==='helm'&&v.drac){const Y=30,P=(col,pts,mat='metal',fl=false)=>A.layer(col,a=>a.poly(at(pts,Y)),fl,mat);
  for(const d of[-1,1]){const x=48+d*8.2;
   P(DR.SCD,[[x,19.5],[x+d*6.0,12.5],[x+d*13.0,3.5],[x+d*10.2,11.5],[x+d*15.2,10.2],[x+d*10.2,16.5],[x+d*5.8,20.5],[x,22]]);
   P(DR.SC,[[x+d*.6,18.8],[x+d*5.6,12.5],[x+d*11.6,5.2],[x+d*9.4,12],[x+d*13.4,11.2],[x+d*9.0,16],[x+d*5.2,19.2]]);
   P(DR.SCH,[[x+d*1.8,17.5],[x+d*6.0,12.2],[x+d*10.4,7.0],[x+d*8.2,12.4]],'metal',true)}
  P(DR.OB,[[38,18.2],[58,18.2],[59,21.6],[48,24.2],[37,21.6]]);
  P(DR.GM,[[38.5,17.6],[48,19.0],[57.5,17.6],[58,19.8],[48,21.8],[38,19.8]]);
  P(DR.GMH,[[41,17.9],[48,19.2],[55,17.9],[48,20.2]],'metal',true);
  P(DR.SC,[[48,11.5],[51.4,17.2],[48,22.8],[44.6,17.2]]);
  P(DR.GL,[[48,13.6],[49.6,17.2],[48,20.6],[46.4,17.2]]);
  A.dot(DR.GLH,47.5,Y+15.6,.9,1.8)}
 else if(v.slot==='helm'&&v.dyn){const Y=30,P=(col,pts,mat='metal',fl=false)=>A.layer(col,a=>a.poly(at(pts,Y)),fl,mat);
  for(const d of[-1,1]){const x=48+d*8.5;
   P(DY.GD,[[x,20],[x+d*6.5,11],[x+d*14,1],[x+d*11.5,10],[x+d*16.5,8],[x+d*11.5,16],[x+d*13.5,18],[x+d*7.5,22],[x,24]]);
   P(DY.PLH,[[x+d*1,18.5],[x+d*6.5,11.5],[x+d*12.5,3.5],[x+d*10.5,11],[x+d*14,9.8],[x+d*10,16],[x+d*6,20]],'metal',true)}
  P(DY.CR,[[39,19],[43,10],[48,6],[53,10],[57,19]],'cloth');
  P(DY.PL,[[38,20],[40,13],[48,8],[56,13],[58,20]]);
  P(DY.PLH,[[42,17],[44,12.5],[48,10],[52,12.5],[54,17]],'metal',true);
  P(DY.GD,[[37,18.5],[59,18.5],[59.5,22],[48,24.5],[36.5,22]]);
  P(DY.PL,[[38.5,22],[42,22],[41.5,29],[38.5,26]]);
  P(DY.PL,[[57.5,22],[54,22],[54.5,29],[57.5,26]]);
  P(DY.GD,[[48,11],[51.8,17.5],[48,23],[44.2,17.5]]);
  P(DY.EM,[[48,13.5],[50.2,17.5],[48,20.8],[45.8,17.5]]);
  A.dot(DY.EMH,47.2,Y+15.2,1.1,1.1)}
 else{const bald={skin:0,hair:0},B=new Art(A.w,A.h,A.s);drawHead(A,bald,'d',0,v);drawHead(B,bald,'d',0,null);A.px=A.px.map((p,k)=>p&&B.px[k]&&String(p)===String(B.px[k])?null:p)}
 const AW=A.w,AH=A.h,big=A.done(),d=big.getContext('2d').getImageData(0,0,AW,AH).data;let x0=AW,y0=AH,x1=0,y1=0;
 for(let y=0;y<AH;y++)for(let x=0;x<AW;x++)if(d[(y*AW+x)*4+3]){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
 const N=144,c=cv(N,N),g=c.getContext('2d'),w=x1-x0+1,h=y1-y0+1,kk=(N-(v.r===6?10:12))/Math.max(w,h);
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.drawImage(big,x0,y0,w,h,(N-w*kk)/2,(N-h*kk)/2,w*kk,h*kk);
 if(v.r===6){const bx=20,by=20,r=15,gr=g.createRadialGradient(bx-4,by-5,1,bx,by,r);gr.addColorStop(0,'#ff9b80');gr.addColorStop(.55,'#d9342c');gr.addColorStop(1,'#8f2424');g.fillStyle=gr;g.beginPath();g.arc(bx,by,r,0,7);g.fill();g.lineWidth=2.2;g.strokeStyle='rgba(255,238,196,.85)';g.stroke();g.font='bold 21px sans-serif';g.textAlign='center';g.textBaseline='middle';g.lineWidth=2;g.strokeStyle='rgba(88,20,20,.55)';g.strokeText('S',bx,by+1);g.fillStyle='#fffaf2';g.fillText('S',bx,by+1)}
 icons[id]=c;return copy(c)}

/* ===== МОБЫ: гладкий рендер (anime-рампа + антиалиасинг), единый уровень детализации с героями ===== */
function dragon(f){const res=1.5,A=new Art(Math.ceil(196*res),Math.ceil(162*res),res);A.anime=true;
 const flap=[0,5,11,15,12,6,1,-2][f&7],
 nt=[0,1,2,3,2,0,-1,-1][f&7],
 br=[0,.8,1.6,1.1,0,-.6,-.8,-.4][f&7],
 sw=[0,3,6,4,0,-3,-5,-2][f&7],
 exhale=f>=3&&f<=5;
 const ox=6,oy=14;
 const P=(col,pts,mat)=>A.layer(col,a=>a.poly(pts.map(([x,y])=>[x+ox,y+oy+br])),false,mat);
 const E=(col,x,y,rx,ry,mat)=>A.layer(col,a=>a.ell(x+ox,y+oy+br,rx,ry),false,mat);
 /* выразительное перепончатое водное крыло-плавник с жемчужными лучами и био-жилками */
 const wing=(dx,bone,mem,rim,vein)=>{const y=-flap,w2=-flap*.55;
  P(mem,[[72+dx,72],[54+dx,28+y],[12+dx,4+y],[24+dx,29+y],[2+dx,42+y],[26+dx,53+w2],[15+dx,76+w2],[46+dx,70],[50+dx,89],[67+dx,79]]);
  P(rim,[[12+dx,4+y],[24+dx,29+y],[2+dx,42+y],[26+dx,53+w2],[15+dx,76+w2],[29+dx,62+w2],[18+dx,43+y],[31+dx,25+y]]);
  A.layer(vein,a=>{a.line(54+dx+ox,31+oy+y+br,20+dx+ox,14+oy+y+br,1.2);a.line(54+dx+ox,31+oy+y+br,10+dx+ox,42+oy+y+br,1.1);a.line(54+dx+ox,33+oy+y+br,22+dx+ox,71+oy+w2+br,1.1)},true);
  A.layer(bone,a=>{a.taper(72+dx+ox,72+oy+br,10,54+dx+ox,28+oy+y+br,5.6);a.taper(54+dx+ox,28+oy+y+br,5.6,12+dx+ox,4+oy+y+br,2.3);
   for(const[x,yy,wy]of[[2,42,y],[15,76,w2],[50,89,0]])a.taper(54+dx+ox,29+oy+y+br,3.6,x+dx+ox,yy+oy+wy+br,1.1)},false,'metal');
  P('#e4fbff',[[52+dx,26+y],[48+dx,11+y],[59+dx,27+y]],'metal')};
 wing(34,'#12385c','#185a7a','#3ab8cc','#7ef6ff');
 const leg=(x,col,d)=>{A.layer(col,a=>{a.taper(x+ox,92+oy+br*.3,21,x-6+d+ox,114+oy,9.5);a.taper(x-6+d+ox,114+oy,9.5,x+d+ox,132+oy,7.8);
  a.poly([[x+d-9+ox,128+oy],[x+d+10+ox,128+oy],[x+d+16+ox,137+oy],[x+d-9+ox,137+oy]])},false,'metal');
  for(const q of[-5,2,9])A.dot('#e4f8fa',x+d+q+ox,135+oy,3,4.5)};
 leg(68,'#13375a',-sw*.25);leg(120,'#13375a',sw*.25);
 /* могучий хвост с волнообразным хлёстом и раздвоенным плавником */
 P('#194c78',[[64,86],[42,97+sw*.25],[22,105+sw*.6],[6,95+sw],[2,80+sw],[11,88+sw],[20,89+sw*.5],[36,79+sw*.2],[60,70]],'metal');
 P('#2aa2c0',[[7,93+sw],[-2,69+sw],[13,81+sw],[1,110+sw],[18,100+sw*.6]],false);
 P('#8ef8f8',[[3,81+sw],[-2,69+sw],[9,79+sw]]);
 /* чешуйчатое тело и дышащее серебристо-аквамариновое брюхо */
 P('#1c568a',[[53,80],[68,62-br*.4],[95,58-br*.6],[117,62-br*.4],[133,77],[134,104+br*.5],[117,118+br*.6],[84,118+br*.5],[61,107]],'metal');
 P('#327aa8',[[64,74],[82,63-br*.4],[106,62-br*.5],[124,72],[118,86],[74,88]],'metal');
 P('#a8e6f0',[[88,97],[108,88],[127,82],[133,98+br*.5],[119,116+br*.6],[92,115+br*.5]]);
 for(let i=0;i<5;i++)A.layer('#3a88a8',a=>a.line(93+i*2+ox,99+i*4+oy+br,128-i*4+ox,87+i*6.5+oy+br,1.5),true);
 /* светящееся водное ядро в груди — ярче на вдохе/выдохе */
 E(exhale?'#68f6ff':'#2cd2ec',118,93,exhale?10:8.5,exhale?8.5:7);E('#e4ffff',118,93,exhale?5.5:4,exhale?4.5:3);
 /* шея с дыхательным изгибом и жаберными пластинами */
 P('#1d5e94',[[111,70],[121,47+nt],[136,33+nt],[152,37+nt],[148,56+nt],[136,66+nt*.5],[132,89]],'metal');
 P('#96dce8',[[136,60+nt],[148,54+nt],[134,74+nt*.5],[130,94],[126,78]]);
 for(let i=0;i<3;i++)A.layer(exhale?'#9efeff':'#40e8f4',a=>a.line(127+i*3+ox,57+i*5+oy+br+nt*.6,136+i*2+ox,63+i*5+oy+br+nt*.6,1.8),true);
 /* спинные кораллово-жемчужные шипы */
 for(const[x,y,ny]of[[64,67,0],[78,60,0],[92,58,0],[106,61,0],[118,53,nt*.5],[126,41,nt],[38,84,sw*.2],[24,94,sw*.5]])
  P('#6ceef4',[[x-6,y+5+ny],[x-3,y-11+ny],[x+7,y+3+ny]],'metal');
 wing(0,'#1a4b76','#2586a6','#76f8ff','#c8ffff');
 leg(76,'#206298',sw*.25);leg(116,'#206298',-sw*.25);
 /* задние коралловые рога и гребень */
 P('#dcf4f8',[[140,29+nt],[121,11+nt],[103,7+nt],[124,1+nt],[144,15+nt],[150,27+nt]],'metal');
 /* хищная драконья голова с выраженным изгибом и жаберным гребнем */
 P('#2370aa',[[132,35+nt],[144,25+nt],[158,27+nt],[169,35+nt],[181,41+nt],[181,49+nt],[168,51+nt],[154,51+nt],[140,49+nt]],'metal');
 const jaw=exhale?4:0;
 P('#174974',[[146,51+nt+jaw*.5],[166,53+nt+jaw],[178,56+nt+jaw],[170,65+nt+jaw],[152,61+nt+jaw*.5]],'metal');
 P('#0b1d34',[[154,50+nt],[178,50+nt],[175,56+nt+jaw],[156,55+nt+jaw*.5]]);
 for(let x=158;x<177;x+=5){P('#f8ffff',[[x,50+nt],[x+3,50+nt],[x+1,55+nt]]);P('#d8f2f4',[[x+2,56+nt+jaw],[x+5,56+nt+jaw],[x+3,51+nt+jaw]])}
 P('#f2fdff',[[150,27+nt],[139,3+nt],[123,-1+nt],[146,1+nt],[158,21+nt],[158,27+nt]],'metal');
 P('#54e8ee',[[134,35+nt],[118,28+nt],[125,44+nt],[136,45+nt]]);
 /* яркий ледяной глаз */
 A.dot('#081a2c',154+ox,35+oy+br+nt,9,6);A.dot('#72fbff',156+ox,36+oy+br+nt,6,4);A.dot('#0c2e44',159+ox,36+oy+br+nt,2,4);A.dot('#ffffff',157+ox,36+oy+br+nt,1.2,1.2);
 A.dot('#0c2238',174+ox,42+oy+br+nt,3,2);
 /* дыхание ледяной водной струи на фазах выдоха */
 if(exhale){const g=f===4?1:.7;P('#1bb4e4',[[172,52+nt],[189,43+nt-g*3],[189,70+nt+g*4],[172,61+nt]]);P('#76f8ff',[[175,54+nt],[188,48+nt-g*2],[188,65+nt+g*2],[175,59+nt]]);P('#eeffff',[[178,55+nt],[186,53+nt],[186,60+nt],[178,58+nt]])}
 const out=A.done();out.k=res;return out}
function beast(kind,f,boss){
 if(kind==='dragon')return dragon(f);
 const isBoss=!!boss||kind==='alpha',k=isBoss?1.32:1,res=isBoss?1.5:2,A=new Art(Math.ceil(96*k*res),Math.ceil(72*k*res),k*res);
 A.anime=true;
 const step=[0,6,0,-6][f],sw=[0,2,0,-2][f],bob=f%2;
 const P=(col,pts,mat)=>A.layer(col,a=>a.poly(pts.map(([x,y])=>[x,y+bob])),false,mat);
 const E=(col,x,y,rx,ry,mat)=>A.layer(col,a=>a.ell(x,y+bob,rx,ry),false,mat);
 const leg=(col,x,y,d,hind,claw)=>{const jx=x+d*.4+(hind?-5:1),jy=y+12,fx=x+d,fy=66-(d>0?3:0);
  A.layer(col,a=>{a.taper(x,y,hind?12:9,jx,jy,5.5);a.ell(jx,jy,2.8,2.8);a.taper(jx,jy,5.5,fx,fy-2,3.6);a.poly([[fx-3,fy-3],[fx+4,fy-2],[fx+7,fy+2],[fx-3,fy+2]])});
  for(const q of[1,3,5])A.dot(claw,fx+q,fy+1,1,2)};
 const tufts=(col,list,len,dx=-1,dy=.35)=>A.layer(col,a=>list.forEach(([x,y])=>a.poly([[x,y+bob-2],[x+dx*len,y+bob+dy*len],[x+1,y+bob+2]])),true);
 const lit=(c,t)=>hex(mix(rgb(c),t>0?[255,232,190]:[24,10,44],Math.abs(t)));
 const crown=(cx,cy)=>{if(!isBoss)return;const y=Math.max(10,cy);P('#f8c83c',[[cx-8,y],[cx-9,y-8],[cx-3.5,y-3.5],[cx,y-10],[cx+3.5,y-3.5],[cx+9,y-8],[cx+8,y]],'metal');P('#fff2a8',[[cx-6,y-1],[cx-6,y-4],[cx,y-8],[cx+6,y-4],[cx+6,y-1]],'metal');A.dot('#ff2d3f',cx-1,y-5+bob,2.4,2.8);A.dot('#ffd0c0',cx-.5,y-5+bob,1,1)};
 const bossAura=(pts)=>{if(!isBoss)return;for(const[x,y]of pts){P('#3a141c',[[x-3.8,y+1],[x-5,y-12],[x+1.5,y-5.5],[x+4,y+1]],'metal');P('#f04838',[[x-2.4,y],[x-3.6,y-10],[x+.8,y-4.5],[x+2.2,y]],'metal');A.dot('#ffd670',x-2.8,y-8.5+bob,1.2,1.6)}};

 if(kind==='boar'){const fur='#8e5638',dk='#5a3428',belly='#b98262';
  leg(dk,28,42,-step,1,'#d8c8a8');leg(dk,58,44,step,0,'#d8c8a8');A.layer(dk,a=>{a.line(17,34,9,30,2.4);a.line(9,30,8,38,1.6);a.ell(8,40,2.4,3)});
  P(fur,[[14,38],[18,27],[28,22],[42,18],[54,21],[64,28],[66,44],[56,53],[36,52],[20,50]]);
  P(belly,[[24,48],[38,49],[56,49],[46,54],[32,53]]);
  P('#3a2022',[[20,27],[24,17],[27,22],[30,11],[34,19],[38,7],[41,17],[46,8],[48,18],[54,12],[55,22],[60,19],[62,29],[44,22]]);
  tufts(lit(fur,.28),[[30,28],[38,26],[46,27],[34,34],[52,31],[25,35]],6);tufts(lit(fur,-.35),[[28,44],[40,43],[50,41],[20,42],[58,46]],6);
  leg(fur,24,42,step,1,'#f0e2c4');leg(fur,52,44,-step,0,'#f0e2c4');
  P(fur,[[58,30],[68,29],[78,36],[84,43],[82,50],[72,52],[62,48],[56,40]]);P(dk,[[60,32],[57,18],[64,22],[68,31]]);P('#c98a80',[[61,27],[60,22],[64,26]]);
  E('#d48a80',83,46,5,6,'skin');A.dot('#4a1a22',84,43+bob,2,2);A.dot('#4a1a22',84,48+bob,2,2);
  P('#f4ead0',[[74,50],[80,56],[86,52],[88,42],[84,50],[79,50]],'metal');P('#d8ccb0',[[70,50],[72,56],[77,57],[74,52]],'metal');
  A.dot('#1c0c10',70,36+bob,5,4);A.dot('#ffb040',71,37+bob,3,2);A.dot('#fff2c0',72,37+bob,1,1);P(dk,[[66,33],[76,35],[76,37],[66,36]]);
  bossAura([[30,24],[42,20],[54,23]])}

 else if(kind==='bear'){/* массивный бурый медведь */
  const fur=isBoss?'#4a2c22':'#74482a',dk=isBoss?'#2c1814':'#4a2c1a',chest=isBoss?'#7a4c3a':'#9c6c44',claw='#dfd2b8';
  const bleg=(c,x,d)=>{A.layer(c,a=>{a.taper(x,42,11,x+d*.6,56,8);a.taper(x+d*.6,56,8,x+d,64,7);a.poly([[x+d-6,61],[x+d+7,61],[x+d+10,67],[x+d-6,67]])});for(const q of[2,5,8])A.dot(claw,x+d+q,66,2,2)};
  bleg(dk,30,-step*.7);bleg(dk,58,step*.7);
  E(dk,14,36,5,5);
  P(fur,[[16,42],[18,26],[28,19],[44,14],[56,12],[66,18],[70,36],[66,52],[48,54],[24,52]]);
  P(chest,[[36,44],[52,44],[66,46],[62,53],[42,54],[30,50]]);
  tufts(lit(fur,.24),[[28,26],[38,22],[48,20],[56,22],[34,34],[46,32]],7);
  tufts(lit(fur,-.3),[[26,46],[42,46],[58,45]],6);
  bleg(fur,24,step*.7);bleg(fur,52,-step*.7);
  P(fur,[[56,20],[68,17],[80,22],[86,32],[84,42],[74,44],[60,40],[54,30]]);
  P(dk,[[64,21],[62,13],[69,14],[71,21]]);E('#8c5a44',65,17,2.2,2.2);
  P(dk,[[72,22],[72,14],[78,15],[80,23]]);E('#8c5a44',75,18,2,2);
  P(chest,[[76,30],[88,32],[90,39],[82,42],[74,38]]);
  E('#1c100c',88,33,3.5,3,'metal');A.dot('#5a463c',87,32+bob,1.5,1);
  P('#2c1012',[[77,38],[87,39],[84,42],[77,41]]);
  A.dot('#ffffff',80,39+bob,1,2);A.dot('#ffffff',84,39+bob,1,2);
  A.dot('#160c0c',73,27+bob,5,4);A.dot(isBoss?'#ff4030':'#ffb830',75,28+bob,3,2);A.dot('#fff6c8',76,28+bob,1,1);
  P(dk,[[70,23],[79,26],[79,28],[70,25]]);
  bossAura([[32,20],[44,15],[56,13]])}

 else if(kind==='orc'){/* орк-воин с широким боевым топором и наплечниками */
  const sk=isBoss?'#3c6228':'#528836',dk=isBoss?'#243c1a':'#345a24',iron='#6c7484',lth='#583824';
  const bx=46,ax=sw*.8;
  A.layer(dk,a=>{a.taper(bx-8,30,6,bx-14,44-sw,4.5);a.ell(bx-14,46-sw,4,4)});
  A.layer(lth,a=>{a.taper(bx-6,46,6.5,bx-10+step*.7,61,5);a.poly([[bx-15+step*.7,61],[bx-4+step*.7,61],[bx-3+step*.7,66],[bx-15+step*.7,66]])});
  A.layer(lth,a=>{a.taper(bx+6,46,6.5,bx+10-step*.7,61,5);a.poly([[bx+4-step*.7,61],[bx+16-step*.7,61],[bx+18-step*.7,66],[bx+4-step*.7,66]])});
  P('#3d2618',[[bx-13,42],[bx+13,42],[bx+15,53],[bx+6,51],[bx,55],[bx-6,51],[bx-15,53]]);
  P('#c8a040',[[bx-4,41],[bx+4,41],[bx+4,46],[bx-4,46]],'metal');
  P(sk,[[bx-15,24],[bx+15,24],[bx+13,42],[bx-13,42]]);
  P(lth,[[bx-13,24],[bx-4,24],[bx+10,41],[bx+4,42]]);
  P(lit(sk,.22),[[bx-10,27],[bx-2,27],[bx-2,35],[bx-9,35]]);
  P(lit(sk,.22),[[bx+2,27],[bx+10,27],[bx+10,35],[bx+2,35]]);
  E(iron,bx-14,26,7,6,'metal');P('#c4ccd8',[[bx-20,24],[bx-16,16],[bx-12,23]],'metal');
  E(iron,bx+14,26,7,6,'metal');P('#c4ccd8',[[bx+12,23],[bx+17,15],[bx+21,24]],'metal');
  P(sk,[[bx-8,12],[bx+7,11],[bx+11,18],[bx+10,26],[bx-7,26],[bx-10,19]]);
  P(dk,[[bx-9,14],[bx+9,14],[bx+10,18],[bx-9,17]]);
  P('#1e1410',[[bx-9,11],[bx-2,6],[bx+4,10],[bx-1,14]]);
  A.dot('#140808',bx+2,17+bob,5,3);A.dot('#ff3828',bx+3,18+bob,3,2);
  P('#2a1210',[[bx,22],[bx+10,22],[bx+9,25],[bx+1,25]]);
  P('#f4ead0',[[bx+2,23],[bx+4,17],[bx+5,23]],'metal');P('#f4ead0',[[bx+7,23],[bx+9,18],[bx+10,23]],'metal');
  /* древко и широкий двулезвийный боевой топор */
  A.layer('#684222',a=>a.line(bx+15+ax,46-ax,bx+34+ax,14-ax,3.2));
  P('#7a8294',[[bx+28+ax,18-ax],[bx+38+ax,5-ax],[bx+45+ax,12-ax],[bx+43+ax,23-ax],[bx+32+ax,29-ax],[bx+26+ax,25-ax]],'metal');
  P('#dce2ee',[[bx+38+ax,5-ax],[bx+45+ax,12-ax],[bx+43+ax,23-ax],[bx+32+ax,29-ax],[bx+36+ax,19-ax]],'metal');
  P('#5a6270',[[bx+27+ax,18-ax],[bx+21+ax,13-ax],[bx+19+ax,21-ax],[bx+25+ax,24-ax]],'metal');
  A.layer(sk,a=>{a.taper(bx+11,28,6.5,bx+16+ax,40-ax,5);a.ell(bx+17+ax,41-ax,4.5,4.5)});
  P(iron,[[bx+13+ax,36-ax],[bx+19+ax,35-ax],[bx+20+ax,40-ax],[bx+14+ax,41-ax]],'metal');
  crown(bx,11)}

 else if(kind==='skeleton'){/* скелет-воин с щитом и ржавым мечом */
  const bn='#e4dec8',bdk='#a29884',eye=isBoss?'#ff3c3c':'#44f0d8',cape=isBoss?'#7a1828':'#2c3852';
  const bx=48,ax=sw;
  P(cape,[[bx-8,26],[bx-22,38+sw],[bx-26,57],[bx-18,53],[bx-14,60],[bx-6,52],[bx-2,30]]);
  A.layer(bdk,a=>{a.line(bx-5,46,bx-8+step*.8,64,2.8);a.ell(bx-6+step*.8,65,4.5,2)});
  A.layer(bn,a=>{a.line(bx+4,46,bx+7-step*.8,64,2.8);a.ell(bx+9-step*.8,65,4.5,2)});
  P(bdk,[[bx-9,43],[bx+9,43],[bx+7,49],[bx-7,49]]);
  A.layer(bdk,a=>a.line(bx-1,26,bx-1,45,3));
  for(let i=0;i<4;i++){const ry=28+i*3.8;A.layer(bn,a=>a.line(bx-9,ry,bx+8,ry,2.2))}
  P(bn,[[bx-11,26],[bx+10,26],[bx+8,29],[bx-9,29]]);
  E('#4c525e',bx-12,39,9,11,'metal');E('#8c92a0',bx-11,39,6.5,8.5,'metal');E('#c8a040',bx-11,39,2.5,3,'metal');
  E(bn,bx+1,18,9,9);P(bdk,[[bx-4,23],[bx+8,23],[bx+7,28],[bx-2,28]]);
  for(const tx of[0,3,6])A.dot('#1c1816',bx+tx,25+bob,1,3);
  A.dot('#141016',bx-2,18+bob,3,4);A.dot('#141016',bx+4,18+bob,4,4);
  A.dot(eye,bx-1,19+bob,2,2);A.dot(eye,bx+5,19+bob,2,2);
  A.dot('#141016',bx+2,22+bob,2,2);
  A.layer(bn,a=>a.line(bx+9,28,bx+18+ax,40-ax,2.6));
  P('#6a5844',[[bx+14+ax,36-ax],[bx+24+ax,41-ax],[bx+23+ax,44-ax],[bx+13+ax,39-ax]],'metal');
  P('#9aa4b2',[[bx+20+ax,38-ax],[bx+38+ax,18-ax],[bx+40+ax,20-ax],[bx+24+ax,41-ax]],'metal');
  P('#dde4ee',[[bx+20+ax,38-ax],[bx+38+ax,18-ax],[bx+36+ax,19-ax],[bx+19+ax,37-ax]],'metal');
  crown(bx+1,10)}

 else if(kind==='tiger'){/* саблезубый тигр */
  const fur=isBoss?'#f0e8dc':'#e28c2c',dk=isBoss?'#8c827c':'#9e4e18',belly='#f8ecd2',str='#1e1614';
  leg(dk,28,42,-step,1,'#f4f0e8');leg(dk,58,42,step,0,'#f4f0e8');
  A.layer(fur,a=>{a.line(22,35,8,28+sw,4.2);a.line(8,28+sw,2,18+sw,3.6)});
  for(const tx of[16,10,5])A.dot(str,tx,28+sw*(tx<12?1:.5)+bob,2,4);
  P(fur,[[18,36],[24,26],[38,24],[52,22],[66,28],[68,42],[58,50],[40,46],[26,48],[19,43]]);
  P(belly,[[32,45],[44,44],[58,46],[62,50],[46,52],[34,48]]);
  for(const[sx,h]of[[28,11],[35,14],[42,15],[49,14],[56,12],[62,10]])
   P(str,[[sx,24],[sx+3,24],[sx+1,24+h],[sx-1,24+h-1]]);
  leg(fur,23,41,step,1,'#f4f0e8');leg(fur,52,43,-step,0,'#f4f0e8');
  A.dot(str,22+step*.4,48+bob,3,2);A.dot(str,52-step*.4,49+bob,3,2);
  P(belly,[[58,34],[70,38],[72,46],[64,50],[56,42]]);
  P(fur,[[60,24],[68,18],[79,20],[86,27],[92,32],[89,38],[76,40],[64,37],[59,30]]);
  P(str,[[68,20],[71,20],[69,28],[67,27]]);P(str,[[73,20],[76,20],[75,27],[73,26]]);
  P(fur,[[66,22],[69,11],[75,19]]);P('#d89a90',[[68,20],[70,14],[73,19]]);
  P(belly,[[74,34],[88,33],[90,39],[78,42]]);
  E('#1c1012',90,32,3,2.5,'metal');
  P('#fffdf4',[[84,36],[88,36],[87,48],[84,45]],'metal');
  P('#f0e8d4',[[79,37],[82,37],[81,46],[79,43]],'metal');
  A.dot('#140a0e',76,25+bob,6,4);A.dot(isBoss?'#ff3c38':'#44e86a',78,26+bob,3,2);A.dot('#ffffff',79,26+bob,1,1);
  bossAura([[36,24],[48,22],[60,26]])}

 else if(kind==='scorpion'){/* гигантский скорпион с жалом */
  const sh=isBoss?'#4e2a4a':'#8a5a2c',dk=isBoss?'#2c142a':'#523218',hi=isBoss?'#9a588e':'#c48e48',ven=isBoss?'#ff4a70':'#6cf850';
  const bx=44,cy=48;
  for(let i=0;i<3;i++){const lx=bx-12+i*12,d=(i%2?-1:1)*step*.7;
   A.layer(dk,a=>{a.line(lx,cy-2,lx-2+d,cy+6,2.8);a.line(lx-2+d,cy+6,lx-4+d,64,2)});
   A.layer(sh,a=>{a.line(lx+3,cy+1,lx+4-d,cy+9,2.8);a.line(lx+4-d,cy+9,lx+6-d,66,2)})}
  const segs=[[bx-18,cy-2,8,6],[bx-26,cy-10,7,6],[bx-30,cy-22,6.5,6.5],[bx-24,cy-33,6,6],[bx-12,cy-38,5.5,5.5],[bx+2,cy-35+sw,5.5,5.5]];
  segs.forEach(([sx,sy,rx,ry],i)=>{E(i%2?sh:dk,sx,sy,rx,ry,'metal');A.dot(hi,sx-1,sy-2+bob,3,1.5)});
  P(dk,[[bx+6,cy-36+sw],[bx+18,cy-34+sw],[bx+24,cy-25+sw],[bx+15,cy-29+sw],[bx+6,cy-31+sw]],'metal');
  E(ven,bx+23,cy-23+sw,2.5,3);
  E(sh,bx,cy-2,22,11,'metal');
  for(let i=0;i<4;i++)A.layer(dk,a=>a.line(bx-14+i*8,cy-12,bx-12+i*8,cy+6,1.6),true);
  P(hi,[[bx-10,cy-10],[bx+10,cy-10],[bx+14,cy-5],[bx-12,cy-5]]);
  A.layer(dk,a=>{a.taper(bx+16,cy-4,5,bx+30,cy-12-sw,4);a.taper(bx+18,cy+2,5.5,bx+32,cy+6+sw,4.5)});
  P(sh,[[bx+28,cy-14-sw],[bx+40,cy-20-sw],[bx+46,cy-14-sw],[bx+38,cy-10-sw],[bx+45,cy-8-sw],[bx+38,cy-5-sw],[bx+28,cy-8-sw]],'metal');
  P(sh,[[bx+30,cy+3+sw],[bx+43,cy-2+sw],[bx+49,cy+4+sw],[bx+40,cy+7+sw],[bx+48,cy+11+sw],[bx+40,cy+14+sw],[bx+30,cy+10+sw]],'metal');
  A.dot(ven,bx+16,cy-6+bob,2.5,2.5);A.dot(ven,bx+21,cy-4+bob,2,2);
  if(isBoss)crown(bx,cy-16)}

 else if(kind==='golem'){/* каменный голем с рунным ядром и трещинами */
  const st=isBoss?'#4e4c5a':'#727482',dk=isBoss?'#2c2a36':'#444652',hi=isBoss?'#848294':'#a6aab8',rune=isBoss?'#ff9830':'#4ce8ff',moss='#547e42';
  const bx=48;
  P(dk,[[bx-18,47],[bx-5,47],[bx-6+step*.6,66],[bx-20+step*.6,66]],'metal');
  P(st,[[bx+5,47],[bx+18,47],[bx+20-step*.6,66],[bx+6-step*.6,66]],'metal');
  A.layer(rune,a=>a.line(bx+12-step*.2,51,bx+13-step*.5,62,1.2),true);
  P(dk,[[bx-27,23+sw],[bx-16,21+sw],[bx-18,49+sw],[bx-32,49+sw],[bx-33,35+sw]],'metal');
  P(st,[[bx-22,20],[bx+22,20],[bx+18,47],[bx-18,47]],'metal');
  P(hi,[[bx-20,20],[bx+12,20],[bx+8,26],[bx-18,27]]);
  P(moss,[[bx-21,20],[bx-10,18],[bx-6,24],[bx-18,24]]);
  P(moss,[[bx+8,20],[bx+20,19],[bx+19,25],[bx+10,24]]);
  P('#1e2430',[[bx-8,30],[bx+8,30],[bx+6,41],[bx-6,41]]);
  E(rune,bx,35.5,5.5,4.5);E('#ffffff',bx,35.5,2.5,2);
  A.layer(rune,a=>{a.line(bx-6,35,bx-16,32,1.2);a.line(bx+6,35,bx+16,32,1.2)},true);
  P(st,[[bx-10,10],[bx+10,10],[bx+12,21],[bx-12,21]],'metal');
  P('#181a24',[[bx-7,14],[bx+7,14],[bx+7,17],[bx-7,17]]);
  A.dot(rune,bx-4,15+bob,3,2);A.dot(rune,bx+2,15+bob,3,2);
  P(st,[[bx+18,20-sw],[bx+32,22-sw],[bx+34,43-sw],[bx+30,53-sw],[bx+16,53-sw],[bx+15,37-sw]],'metal');
  P(hi,[[bx+19,21-sw],[bx+31,23-sw],[bx+29,29-sw],[bx+18,28-sw]]);
  A.layer(rune,a=>a.line(bx+20,40-sw,bx+31,36-sw,1.8),true);
  crown(bx,10)}

 else if(kind==='pirate'){/* пират с треуголкой, повязкой и саблей */
  const sk='#d2a47e',coat=isBoss?'#7a1826':'#223c62',sash=isBoss?'#e8b830':'#c42830',boot='#3a2418';
  const bx=48,ax=sw*.8;
  A.layer(coat,a=>{a.taper(bx-10,30,5.5,bx-16,44-sw,4);a.ell(bx-16,45-sw,3.5,3.5)});
  A.layer('#2c303a',a=>{a.taper(bx-5,45,5,bx-8+step*.7,58,4.2);a.taper(bx+5,45,5,bx+8-step*.7,58,4.2)});
  P(boot,[[bx-12+step*.7,56],[bx-4+step*.7,56],[bx-2+step*.7,66],[bx-13+step*.7,66]]);
  P(boot,[[bx+4-step*.7,56],[bx+12-step*.7,56],[bx+15-step*.7,66],[bx+4-step*.7,66]]);
  P('#ede8dc',[[bx-10,27],[bx+10,27],[bx+10,45],[bx-10,45]]);
  for(const y of[31,36,41])A.dot('#264470',bx-9,y+bob,18,2);
  P(coat,[[bx-14,26],[bx-5,27],[bx-5,48],[bx-15,48]]);
  P(coat,[[bx+5,27],[bx+14,26],[bx+15,48],[bx+5,48]]);
  if(isBoss){P('#e8b830',[[bx-15,26],[bx-7,26],[bx-8,30],[bx-14,30]],'metal');P('#e8b830',[[bx+7,26],[bx+15,26],[bx+14,30],[bx+8,30]],'metal')}
  P(sash,[[bx-13,41],[bx+13,41],[bx+13,46],[bx-13,46]]);
  P('#f0c840',[[bx-3,41],[bx+3,41],[bx+3,46],[bx-3,46]],'metal');
  E(sk,bx,20,8,8,'skin');
  P('#3a241a',[[bx-6,22],[bx+7,23],[bx+5,28],[bx-5,28]]);
  A.dot('#e8b830',bx-8,22+bob,2,3);
  A.layer('#181418',a=>a.line(bx-7,16,bx+8,19,1.5),true);
  A.dot('#141016',bx+3,18+bob,4,3);A.dot('#141016',bx-3,18+bob,2,2);
  if(isBoss)P('#e03038',[[bx-9,12],[bx-20,3],[bx-23,12],[bx-14,15]]);
  P('#1e1c24',[[bx-16,16],[bx+16,15],[bx+10,6],[bx-9,6]],'metal');
  P('#d8a838',[[bx-13,14],[bx+13,13],[bx+12,15],[bx-12,15]],'metal');
  A.dot('#f0ece0',bx,10+bob,3,3);
  A.layer(coat,a=>a.taper(bx+11,29,5.5,bx+17+ax,39-ax,4));
  A.dot(sk,bx+17+ax,40+bob-ax,3.5,3.5);
  A.dot('#e8c040',bx+20+ax,38+bob-ax,3,5);
  P('#c8d4e4',[[bx+21+ax,37-ax],[bx+33+ax,26-ax],[bx+43+ax,14-ax],[bx+45+ax,18-ax],[bx+35+ax,30-ax],[bx+23+ax,40-ax]],'metal');
  P('#f6faff',[[bx+23+ax,36-ax],[bx+43+ax,14-ax],[bx+42+ax,16-ax],[bx+22+ax,37-ax]],'metal')}

 else if(kind==='triton'){/* тритон с золотым трезубцем */
  const sk=isBoss?'#1e7488':'#2c9aa8',dk=isBoss?'#124254':'#18606e',fin=isBoss?'#68f4ff':'#48d4cc',gold='#d8ac44',brz='#8e6a2e';
  const bx=44,ax=sw;
  P(sk,[[bx-10,46],[bx+8,46],[bx+10,57],[bx-6,64],[bx-24+sw,66],[bx-18+sw,57],[bx-8,53]]);
  P(fin,[[bx-22+sw,62],[bx-34+sw,53],[bx-30+sw,66],[bx-36+sw,70],[bx-18+sw,67]]);
  for(const y of[50,55])A.dot(dk,bx-4,y+bob,10,2);
  P(sk,[[bx-12,28],[bx+12,28],[bx+10,47],[bx-10,47]]);
  P(gold,[[bx-11,29],[bx+11,29],[bx+9,44],[bx-9,44]],'metal');
  P(brz,[[bx-10,36],[bx+10,36],[bx+9,39],[bx-9,39]],'metal');
  P(fin,[[bx-15,28],[bx-8,22],[bx-6,33]],'metal');P(fin,[[bx+6,24],[bx+15,27],[bx+10,34]],'metal');
  /* плавниковый гребень и голова ниже края холста */
  P(fin,[[bx-6,17],[bx-13,8],[bx-2,12],[bx+4,6],[bx+8,16]]);
  E(sk,bx+1,21,8.5,8.5);
  P(fin,[[bx-8,18],[bx-16,22],[bx-8,26]]);
  P(dk,[[bx-1,17],[bx+9,19],[bx+9,21],[bx-1,20]]);
  A.dot('#0c2836',bx+4,21+bob,4,3);A.dot(isBoss?'#ffea50':'#9efeff',bx+5,21+bob,2,2);
  if(isBoss)crown(bx+1,13);
  /* рука и огромный золотой трезубец */
  A.layer(sk,a=>{a.taper(bx-8,31,4.5,bx-14,42-sw,4);a.ell(bx-14,43-sw,3.5,3.5)});
  A.layer(brz,a=>a.line(bx-12,50-ax*.4,bx+32,22-ax*.4,2.8));
  P(gold,[[bx+26,26-ax*.4],[bx+34,20-ax*.4],[bx+38,26-ax*.4],[bx+29,31-ax*.4]],'metal');
  P(gold,[[bx+31,21-ax*.4],[bx+43,7-ax*.4],[bx+47,9-ax*.4],[bx+35,23-ax*.4]],'metal');
  P(gold,[[bx+33,23-ax*.4],[bx+49,17-ax*.4],[bx+50,20-ax*.4],[bx+36,26-ax*.4]],'metal');
  P(gold,[[bx+34,26-ax*.4],[bx+46,28-ax*.4],[bx+45,32-ax*.4],[bx+32,29-ax*.4]],'metal');
  A.dot('#b8ffff',bx+46,8-ax*.4+bob,2,2);A.dot('#b8ffff',bx+49,18-ax*.4+bob,2,2);A.dot('#b8ffff',bx+46,30-ax*.4+bob,2,2);
  A.layer(sk,a=>{a.taper(bx+10,31,4.8,bx+16,40-ax*.4,4);a.ell(bx+16,41-ax*.4,3.8,3.8)})}

 else if(kind==='serpent'){/* подводная змея в чешуйчатой броне */
  const sc=isBoss?'#183a5c':'#1d4f6e',bel='#4a889e',arm=isBoss?'#8c9ab2':'#6a8096',hi='#c6d4e4',gold='#e0b44e',glow=isBoss?'#ff6a48':'#48f2f8';
  /* всплеск морской пены у основания */
  E('#7ce4ee',42,64,24,4);E('#d8ffff',44,63,14,2);
  /* гладкое S-образное тело змея */
  A.layer(sc,a=>{a.taper(14,56,11,34,60,11);a.taper(34,60,11,58,54,10);a.taper(58,54,10,32,42,10);a.taper(32,42,10,56,28,9.5);a.taper(56,28,9.5,72,20,8)});
  /* светлое ребристое брюхо */
  A.layer(bel,a=>{a.taper(20,62,5,54,58,5);a.taper(36,46,4,58,34,4)});
  /* изогнутые стальные сегменты брони (ламеллярные пояса) */
  [[24,57,0],[38,59,0],[52,55,-3],[28,44,3],[42,37,-3],[54,28,-5],[64,22,-4]].forEach(([sx,sy,dy],i)=>{
   const q=sw*(i%2?.3:-.3);
   P(arm,[[sx-5,sy-8+q],[sx+3,sy-9+q+dy],[sx+5,sy+5+q+dy],[sx-3,sy+6+q]],'metal');
   A.layer(hi,a=>a.line(sx-3,sy-7+q,sx+2,sy-8+q+dy,1.4),true);
   A.layer(gold,a=>a.line(sx-2,sy+4+q,sx+4,sy+3+q+dy,1.4),true)});
  /* светящиеся спинные шипы */
  for(const[sx,sy]of[[18,45],[25,35],[38,29],[52,21]])
   P(glow,[[sx-3,sy+2],[sx-1,sy-9],[sx+5,sy+2]],'metal');
  /* вздымающийся бронированный хвост слева */
  P(sc,[[16,56],[6,44+sw],[4,28+sw],[12,37+sw],[18,47]]);
  P(glow,[[4,28+sw],[0,18+sw],[10,27+sw]]);
  /* стальной шлем-капюшон и свирепая драконья морда */
  P(arm,[[54,20],[64,10],[78,12],[84,21],[74,29],[60,26]],'metal');
  P(gold,[[57,18],[66,12],[76,14],[70,20]],'metal');
  P(sc,[[62,17],[76,17],[89,22],[89,28],[76,30],[64,26]]);
  P('#0c1c2c',[[73,24],[89,25],[85,29],[74,28]]);
  P('#ffffff',[[79,24],[82,24],[80,30]],'metal');P('#ffffff',[[84,24],[87,24],[85,29]],'metal');
  A.dot('#081420',74,20+bob,5,3.5);A.dot(glow,76,21+bob,3,2);
  P('#dce8f4',[[82,18],[89,9],[86,20]],'metal');
  if(isBoss)crown(68,10)}

 else{/* волк / альфа */
  const fur=isBoss?'#4a3a4c':'#767e92',dk=isBoss?'#2c2032':'#4e5468',belly=isBoss?'#7a6470':'#ccd0dc',claw=isBoss?'#e86a5a':'#e8e4dc';
  leg(dk,30,40,-step,1,claw);leg(dk,57,42,step,0,claw);
  P(fur,[[24,34],[16,31],[8,24],[3,13+step/2],[1,26+step/2],[5,37],[11,44],[20,44],[26,42]]);P(belly,[[3,13+step/2],[2,22+step/2],[4,28],[8,23]]);
  tufts(lit(fur,.25),[[12,30],[16,36],[8,33]],6,-.6,-.6);
  P(fur,[[20,36],[25,29],[36,27],[46,24],[58,23],[66,30],[66,42],[60,50],[50,52],[40,46],[30,48],[22,45]]);
  E(fur,28,38,10,11);P(belly,[[34,46],[44,44],[56,48],[62,45],[58,53],[50,55],[42,48]]);
  tufts(lit(fur,.3),[[34,31],[42,29],[50,28],[30,35],[46,34],[38,35]],7);tufts(lit(fur,-.35),[[36,44],[46,43],[54,45],[28,45],[40,39]],6);
  leg(fur,25,40,step,1,claw);leg(fur,52,42,-step,0,claw);
  P(dk,[[46,27],[52,15],[53,22],[60,10],[60,19],[68,14],[67,24],[72,24],[66,34],[54,34],[48,32]]);
  P(belly,[[60,34],[70,38],[72,44],[68,44],[68,52],[63,47],[60,54],[57,46],[52,47],[54,38]]);
  P(dk,[[66,21],[63,6],[72,17]]);
  P(fur,[[62,24],[68,19],[76,19],[81,25],[92,29],[93,34],[86,36],[74,39],[66,38],[61,32]]);
  P(belly,[[70,34],[80,36],[91,34],[86,41],[76,43],[68,39]]);P('#3a141c',[[76,36],[90,34],[86,38],[77,39]]);
  for(const x of[79,83,87])A.dot('#ffffff',x,36+bob,1,2);A.dot('#d85a68',80,39+bob,4,1);
  P(fur,[[72,22],[76,6],[81,23]]);P('#c4868c',[[75,19],[76,11],[79,20]],'skin');
  E('#241420',91,30,3,2.6,'metal');A.dot('#8a8090',90,29+bob,2,1);
  A.dot('#140a12',74,25+bob,7,4);A.dot(isBoss?'#ff3228':'#ffc52e',76,26+bob,4,2);A.dot('#fff6c8',78,26+bob,1,1);P(dk,[[70,20],[82,25],[82,27],[70,23]]);
  tufts(lit(belly,.2),[[62,42],[58,40]],6,-.5,.9);
  if(isBoss){bossAura([[30,29],[38,28],[46,25]]);for(const q of[0,3,6])A.layer('#e8b4ac',a=>a.line(72+q,21+bob,69+q,33+bob,.9),true)}}
 const out=A.done();out.k=res;return out}
/* контур для объектов мира */
function outline(c){const g=c.getContext('2d'),w=c.width,h=c.height,d=g.getImageData(0,0,w,h),a=d.data,s=a.slice();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const k=(y*w+x)*4;if(s[k+3])continue;
  if((x&&s[k-1])||(x<w-1&&s[k+7])||(y&&s[k-w*4+3])||(y<h-1&&s[k+w*4+3])){a[k]=28;a[k+1]=20;a[k+2]=16;a[k+3]=255}}
 g.putImageData(d,0,0);return c}
/* ===== ОРУЖИЕ: каждое имеет свой дизайн (it.dz). Локальные координаты: u вдоль оружия от хвата, v поперёк ===== */
const lite=(c,t=.45)=>hex(mix(rgb(c),[255,255,255],t)),dark=(c,t=.4)=>hex(mix(rgb(c),[10,4,24],t));
/* профили клинка: t от 0 (у гарды) до 1 (остриё); возвращает [смещение, верх, низ] в долях ширины */
const BL={
 leaf:t=>{const k=(.62+.6*Math.sin(Math.PI*Math.min(1,.08+t*.9)))*(1-t**7);return[0,k,k]},
 str:t=>{const k=(1-.32*t)*(1-t**10);return[0,k,k]},
 great:t=>{const k=1.4*(1-.12*t)*(1-t**9);return[0,k,k]},
 falc:t=>[0,(.5+1.0*t**1.2)*(1-t**13),.42*(1-t**3)*(1-t**12)],
 scim:t=>{const k=(1.05-.4*t)*(1-t**8);return[1.8*t*t,k,k]},
 bone:t=>{const k=(.6+.5*Math.sin(Math.PI*t))*(1-t**8);return[1.4*t*t,k,k]},
 zig:t=>{const k=(1.05-.3*t)*(1-t**9);return[0,k,k]},
 wave:t=>{const k=1.1*(1-t**7);return[1.7*Math.sin(t*7),k,k]},
 thorn:t=>{const k=(.9-.35*t)*(1-t**7);return[2.2*t*t,k,k]},
 flame:t=>{const k=(.95+.2*Math.sin(t*9))*(1-t**8);return[.6*Math.sin(t*5),k,k]},
 wing:t=>{const k=(1.15-.25*t)*(1-t**10);return[0,k,k]},
 kat:t=>{const k=(.85-.3*t)*(1-t**6);return[1.2*t*t,k,k]},
 stil:t=>{const k=(.7-.3*t)*(1-t**5);return[0,k,k]},
 kris:t=>{const k=(.9-.3*t)*(1-t**5);return[1.3*Math.sin(t*10),k,k]},
 fang:t=>{const k=(1-.5*t)*(1-t**4);return[2.4*t*t,k,k]},
 cleave:t=>{const k=1.5*(1-t**16);return[0,k*(1-.2*t),k*(1-.2*t)]}};
function bladePts(sh,u0,L,w,cv=0,jag=0,jside=0,N=16){const f=BL[sh]||BL.str,top=[],bot=[];
 for(let i=0;i<=N;i++){const t=i/N,[c,a,b]=f(t),u=u0+(L-u0)*t,off=c*cv,j=jag&&i>1&&i<N-1?(i%2?jag:0):0;
  top.push([u,off+a*w+(jside!==2?j:0)]);bot.push([u,off-b*w-(jside!==1?(i%2?0:jag):0)])}
 return[...top,...bot.reverse()]}
function drawWeaponDz(A,it,hx,hy,ang,wc){const z0=it.dz,ws=wc?wc.ws||1:1,bu=wc?wc.butt||1:1;
 const z=wc&&wc.sL?{...z0,sL:wc.sL}:wc&&wc.L?{...z0,L:wc.L}:(z0.k==='staff'||z0.k==='totem')&&it.r<6?{...z0,L:Math.min(z0.L+13,Math.max(z0.L,38))}:z0,s=Math.sin(ang),c=Math.cos(ang);
 const SC=(z.S||1)*ws,P=(u,v)=>{const uu=u<0?u*bu:u;return[hx+(uu*1.08*s+v*.92*c)*SC,hy-(uu*1.08*c-v*.92*s)*SC]};
 const poly=(col,pts,mat='metal',fl=false)=>A.layer(col,a=>a.poly(pts.map(p=>P(...p))),fl,mat);
 const seg=(col,u1,v1,u2,v2,t,mat='cloth',fl=false)=>A.layer(col,a=>a.line(...P(u1,v1),...P(u2,v2),t*ws),fl,mat);
 const ell=(col,u,v,r1,r2=r1,mat='metal')=>{const[x,y]=P(u,v);A.layer(col,a=>a.ell(x,y,r1*ws,r2*ws),false,mat)};
 const dot=(col,u,v,w=1,h=1)=>{const[x,y]=P(u,v);A.dot(col,Math.round(x),Math.round(y),w,h)};
 const gem=(u,v,big,col=z.a)=>{const q=big?3:2;ell(lite(col,.2),u,v,q+1,q+1);ell(col,u,v,q,q);dot('#ffffff',u-.6,v-.6)};
 const wrap=(a,b,col='#c79a62')=>{for(let u=a;u<b;u+=2)dot(col,u,0)};
 const T={poly,seg,ell,dot,gem,wrap,P,z};
 (WFAM[z.k]||WFAM.sword)(T);
}
/* ---------- меч / кинжал ---------- */
function guardOf(T,g,u,gw,z){const{poly,seg,ell,dot,gem}=T,a=z.a,m=lite(z.m,.1);
 if(g==='bar')poly(a,[[u-1.5,-gw],[u+1.5,-gw],[u+1.5,gw],[u-1.5,gw]]);
 else if(g==='bow')poly(a,[[u-1,-gw],[u+1.4,-gw*.7],[u+1.4,gw*.7],[u-1,gw]]),poly(a,[[u-1,gw],[u+2.5,gw-1],[u-3,gw+3]]);
 else if(g==='disc'){ell(a,u,0,2.2,gw);ell(dark(a,.3),u,0,1,gw*.55)}
 else if(g==='sun'){ell(a,u,0,3.4,3.4);for(let i=0;i<8;i++){const q=i*Math.PI/4;seg(a,u+Math.cos(q)*2,Math.sin(q)*2,u+Math.cos(q)*5.6,Math.sin(q)*5.6,1.6)}ell(lite(a,.5),u,0,1.6,1.6)}
 else if(g==='hook'){seg(a,u,-gw,u,gw,2);seg(a,u,gw,u-4,gw+1,1.6);seg(a,u,-gw,u+3,-gw-1,1.6)}
 else if(g==='wing')for(const d of[-1,1]){poly(a,[[u,d*1],[u-4,d*(gw+2)],[u-1,d*(gw+5)],[u+4,d*(gw+2)],[u+5,d*2]]);poly(lite(a,.5),[[u+1,d*2],[u-1,d*(gw+2)],[u+2,d*(gw+3)],[u+4,d*3]])}
 else if(g==='drag'){poly(a,[[u-3,-gw-1],[u+3,-gw+1],[u+6,-2],[u+6,2],[u+3,gw-1],[u-3,gw+1],[u-1,0]]);for(const d of[-1,1])poly(a,[[u-1,d*gw],[u-6,d*(gw+3)],[u+1,d*(gw-1)]]);dot('#ffe27a',u+3,-1.4);dot('#ffe27a',u+3,1.4)}
 else if(g==='bone'){for(const d of[-1,1]){seg('#e6dcc0',u,d*1,u,d*gw,2.2);ell('#e6dcc0',u,d*gw,1.8,1.8,'cloth')}}
 else if(g==='thorn')for(const d of[-1,1]){poly(a,[[u-1,d*1],[u-5,d*(gw+1)],[u-2,d*(gw+4)],[u+2,d*gw],[u+2,d*1]])}
 else if(g==='cross'){poly(a,[[u-1.2,-gw-1],[u+1.2,-gw-1],[u+1.2,gw+1],[u-1.2,gw+1]]);ell(a,u,-gw-1,1.6,1.6);ell(a,u,gw+1,1.6,1.6)}
 else if(g==='claw')for(const d of[-1,1]){poly(a,[[u-1,d*1],[u+1,d*gw],[u+5,d*(gw+2)],[u+3,d*(gw-1)],[u+2,d*1]])}
}
function pommelOf(T,p,u,z){const{poly,seg,ell,dot,gem}=T,a=z.a;
 if(p==='ball')ell(a,u,0,2.4,2.4);else if(p==='cap')poly(a,[[u,-2.4],[u-2.5,-1.6],[u-2.5,1.6],[u,2.4]]);
 else if(p==='ring'){ell(a,u-1,0,2.8,2.8);ell('#1a1218',u-1,0,1.3,1.3,'cloth')}
 else if(p==='tassel'){ell(a,u,0,1.8,1.8);seg('#c0392b',u-1,0,u-6,1.5,1.2);seg('#e8c050',u-6,1.5,u-8,2,1.8)}
 else if(p==='bone'){ell('#e6dcc0',u,-1.4,1.8,1.8,'cloth');ell('#e6dcc0',u,1.4,1.8,1.8,'cloth')}
 else if(p==='gem')gem(u-1,0,false);else if(p==='star'){for(let i=0;i<4;i++){const q=i*Math.PI/2+.4;seg(a,u,0,u+Math.cos(q)*3,Math.sin(q)*3,1.6)}ell(a,u,0,1.6,1.6)}
 else if(p==='fang')poly(a,[[u+1,-1.8],[u-5,0],[u+1,1.8]]);else if(p==='spike')poly(a,[[u+1,-1.6],[u-6,0],[u+1,1.6]])}
function fxOver(T,z,u0,L,w){const{poly,seg,ell,dot}=T,fx=z.fx,a=z.a;if(!fx||fx==='none')return;
 const n=Math.max(3,Math.round((L-u0)/3.4));
 for(let i=0;i<n;i++){const u=u0+5+(L-u0-9)*i/n,q=i%2?1:-1;
  if(fx==='rust'){dot('#a8582a',u,q*w*.5);if(i%3==0)dot('#5a3a22',u+1,-q*w*.4)}
  else if(fx==='rune')dot(a,u,q*.9,1,1);
  else if(fx==='bolt'){seg('#cfeeff',u,q*w*.6,u+2.4,-q*w*.6,1);if(i%2)dot('#ffffff',u+1,q*(w+1.5))}
  else if(fx==='fire'){dot(i%2?'#ffb040':'#ff5a28',u,q*w*.6,1,2);dot('#fff0a0',u+1,0)}
  else if(fx==='poison'){dot('#8dff6a',u,w*.7);if(i%3==0)dot('#54c832',u+1,w+1.5,1,2)}
  else if(fx==='void'){dot(i%2?'#c9a0ff':'#7a3ad0',u,q*w*.7);if(i%2)dot('#1a0830',u+1,0)}
  else if(fx==='holy'){dot('#ffffff',u,q*w*.5);if(i%2)dot('#fff2a0',u+1,q*(w+2))}
  else if(fx==='frost'){dot('#e8f8ff',u,q*w*.5);if(i%2)dot('#9fe0ff',u+1,w+1.5)}
  else if(fx==='blood'){dot('#b01828',u,q*w*.4,1,1)}
  else if(fx==='leaf'){dot('#7ad048',u,q*w*.6)}}}
function swordLike(T,dag){const{poly,seg,ell,dot,gem,wrap,z}=T,u0=dag?3:4,L=z.L,w=z.w;
 seg(z.h||'#5a3426',-5,0,u0,0,dag?2.2:2.6);wrap(-4,u0,z.hw||'#c79a62');
 const pts=bladePts(z.sh,u0,L,w,z.cv||0,z.j||0,z.js||0);
 poly(z.m,pts);
 /* долы и кромка */
 const mid=[];for(let i=0;i<=10;i++){const t=i/10,[c]=(BL[z.sh]||BL.str)(t);mid.push([u0+(L-u0)*t,c*(z.cv||0)])}
 poly(lite(z.m,.5),[...mid.slice(1,9).map(p=>[p[0],p[1]+w*.22]),...mid.slice(1,9).reverse().map(p=>[p[0],p[1]-w*.05])]);
 fxOver(T,z,u0,L,w);
 if(z.fl)for(let i=0;i<z.fl;i++)ell(z.a,u0+(L-u0)*(i+1)/(z.fl+1),0,.9,.9);
 guardOf(T,z.g,u0-1,z.gw||(dag?3.6:4.6),z);
 pommelOf(T,z.p,-5.5,z);
 if(z.gm)gem(u0+1,0,z.gm>1)}
/* ---------- топоры / молоты ---------- */
function axeBit(T,z,d,L,hw){const{poly,seg,dot}=T,m=z.m,sh=z.sh;
 if(sh==='hand')poly(m,[[L-10,d*1.6],[L-13,d*(hw*.7)],[L-9,d*hw],[L-1,d*(hw+1.5)],[L+3,d*(hw*.7)],[L-1,d*4],[L+1,d*1.6]]);
 else if(sh==='beard')poly(m,[[L-9,d*1.6],[L-14,d*(hw+3)],[L-6,d*(hw+1)],[L+2,d*(hw+2)],[L+4,d*(hw*.6)],[L,d*3],[L+1,d*1.6]]);
 else if(sh==='cres')poly(m,[[L-8,d*1.6],[L-9,d*(hw*.9)],[L-3,d*(hw+3)],[L+4,d*(hw+1)],[L+6,d*(hw*.4)],[L+3,d*(hw*.7)],[L+2,d*2],[L+1,d*1.6]]);
 else if(sh==='clv')poly(m,[[L-11,d*1.6],[L-12,d*(hw+1)],[L+4,d*(hw+1)],[L+3,d*1.6]]);
 else if(sh==='bone'){poly(m,[[L-9,d*1.6],[L-11,d*hw],[L-6,d*(hw-1)],[L-4,d*(hw+2)],[L,d*(hw-1)],[L+3,d*(hw+1)],[L+3,d*1.8]],'cloth')}
 else if(sh==='dbl'||sh==='rune'||sh==='flame'||sh==='frost')poly(m,[[L-9,d*1.6],[L-12,d*(hw*.8)],[L-8,d*(hw+1.5)],[L-1,d*(hw+3)],[L+4,d*(hw+1)],[L+2,d*(hw*.5)],[L+1,d*1.6]]);
 else poly(m,[[L-9,d*1.6],[L-11,d*hw],[L,d*(hw+1)],[L+3,d*1.6]]);
 poly(lite(m,.5),[[L-9,d*2.2],[L-10,d*(hw*.7)],[L-2,d*(hw+.2)],[L-1,d*2.4]]);}
function axeLike(T){const{poly,seg,ell,dot,gem,wrap,z}=T,L=z.L,hw=z.w;
 seg(z.h||'#6b4128',-9,0,L+1,0,z.t||2.8);wrap(-8,3,z.hw||'#c79a62');
 axeBit(T,z,1,L,hw);if(z.d)axeBit(T,z,-1,L,hw);else if(z.sh==='beard'||z.sh==='bone')poly(z.m,[[L-6,-1],[L-4,-5],[L-1,-1]]);
 poly(z.a,[[L-10,-2.4],[L+1,-2.4],[L+1,2.4],[L-10,2.4]]);
 poly(z.m,[[L+1,-1.6],[L+7+(z.sp||0),0],[L+1,1.6]]);
 if(z.fx==='fire')for(const d of z.d?[1,-1]:[1])for(let i=0;i<3;i++)dot(i%2?'#ffb040':'#ff5a28',L-8+i*3,d*(hw+1+i%2),1,2);
 if(z.fx==='frost')for(const d of z.d?[1,-1]:[1])for(let i=0;i<4;i++)dot(i%2?'#e8f8ff':'#9fe0ff',L-9+i*3,d*(hw+1),1,2);
 if(z.fx==='rune')for(const d of z.d?[1,-1]:[1])for(let i=0;i<3;i++)dot(z.a,L-7+i*3,d*(hw*.55));
 if(z.fx==='void')for(const d of z.d?[1,-1]:[1])for(let i=0;i<3;i++)dot(i%2?'#c9a0ff':'#7a3ad0',L-8+i*3,d*(hw*.6));
 if(z.fx==='poison')for(let i=0;i<3;i++)dot('#8dff6a',L-8+i*3,hw+1,1,2);
 if(z.fx==='rust')for(let i=0;i<4;i++)dot('#a8582a',L-9+i*3,(i%2?1:-1)*hw*.5);
 if(z.fx==='blood')for(let i=0;i<4;i++)dot('#b01828',L-9+i*3,hw*.5);
 if(z.gm)gem(L-4,0,z.gm>1);
 if(z.tr)for(let i=0;i<z.tr;i++){seg('#3a241c',L-12-i*3,0,L-14-i*3,-5,1);poly(i%2?z.a:'#efe2c2',[[L-14-i*3,-4],[L-19-i*3,-8],[L-20-i*3,-6],[L-15-i*3,-3]],'cloth')}
 pommelOf(T,z.p||'cap',-9,z)}
function hammerLike(T){const{poly,seg,ell,dot,gem,wrap,z}=T,L=z.L,w=z.w;
 seg(z.h||'#6b4128',-9,0,L,0,z.t||3);wrap(-8,3,z.hw||'#c79a62');const m=z.m;
 if(z.sh==='maul')poly(m,[[L-5,-w],[L-3,-w-1.5],[L+8,-w-1.5],[L+10,-w],[L+10,w],[L+8,w+1.5],[L-3,w+1.5],[L-5,w]]);
 else if(z.sh==='war'){poly(m,[[L-4,-w],[L+5,-w],[L+5,w],[L-4,w]]);poly(m,[[L+5,-3],[L+13,0],[L+5,3]]);poly(m,[[L-4,-3],[L-10,0],[L-4,3]])}
 else if(z.sh==='mace'){ell(m,L+3,0,w,w);for(let i=0;i<8;i++){const q=i*Math.PI/4;poly(lite(m,.2),[[L+3+Math.cos(q)*w-Math.sin(q),Math.sin(q)*w+Math.cos(q)],[L+3+Math.cos(q)*(w+4),Math.sin(q)*(w+4)],[L+3+Math.cos(q)*w+Math.sin(q),Math.sin(q)*w-Math.cos(q)]])}}
 else if(z.sh==='flange'){ell(m,L+2,0,w*.7,w*.7);for(let i=0;i<6;i++){const q=i*Math.PI/3;poly(m,[[L+2+Math.cos(q)*3-Math.sin(q)*1.6,Math.sin(q)*3+Math.cos(q)*1.6],[L+2+Math.cos(q)*(w+3),Math.sin(q)*(w+3)],[L+2+Math.cos(q)*3+Math.sin(q)*1.6,Math.sin(q)*3-Math.cos(q)*1.6]])}}
 else if(z.sh==='anvil'){poly(m,[[L-4,-w*.6],[L-4,w*.6],[L+4,w],[L+12,w*.7],[L+12,-w*.7],[L+4,-w]])}
 else if(z.sh==='sun'){ell(m,L+3,0,w,w);for(let i=0;i<10;i++){const q=i*Math.PI/5;seg(z.a,L+3+Math.cos(q)*w,Math.sin(q)*w,L+3+Math.cos(q)*(w+3.5),Math.sin(q)*(w+3.5),1.8)}ell(z.a,L+3,0,w*.45,w*.45)}
 else if(z.sh==='skull'){ell('#e6dcc0',L+3,0,w,w*.9,'cloth');poly('#e6dcc0',[[L-1,-w*.5],[L-3,-w*.5],[L-3,w*.5],[L-1,w*.5]],'cloth');dot('#1a1218',L+5,-2,2,2);dot('#1a1218',L+5,1.4,2,2);for(const d of[-1,1])poly('#d8c8a0',[[L+2,d*(w-1)],[L+6,d*(w+5)],[L+8,d*(w+2)],[L+5,d*(w-1)]],'cloth')}
 else if(z.sh==='star'){for(let i=0;i<5;i++){const q=i*Math.PI*.4-Math.PI/2;poly(m,[[L+3+Math.cos(q+.5)*3,Math.sin(q+.5)*3],[L+3+Math.cos(q)*(w+5),Math.sin(q)*(w+5)],[L+3+Math.cos(q-.5)*3,Math.sin(q-.5)*3]])}ell(m,L+3,0,w*.6,w*.6)}
 else poly(m,[[L-4,-w],[L+7,-w],[L+7,w],[L-4,w]]);
 seg(z.a,L-3,-w,L-3,w,2,'metal');if(z.sh==='maul'||z.sh==='war'||z.sh==='rune'||z.sh==='anvil')seg(z.a,L+6,-w,L+6,w,2,'metal');
 if(z.sh==='spk')for(const d of[-1,1])for(let i=0;i<2;i++)poly(m,[[L-1+i*6,d*w],[L+1+i*6,d*(w+4)],[L+3+i*6,d*w]]);
 if(z.fx==='rune'||z.fx==='holy')for(let i=0;i<3;i++)dot(z.a,L+i*3-1,(i%2?-1:1)*w*.4);
 if(z.fx==='fire')for(let i=0;i<4;i++)dot(i%2?'#ffb040':'#ff5a28',L-2+i*3,w+1,1,2);
 if(z.fx==='frost')for(let i=0;i<4;i++)dot(i%2?'#e8f8ff':'#9fe0ff',L-2+i*3,w+1,1,2);
 if(z.fx==='bolt')for(let i=0;i<3;i++)seg('#cfeeff',L-2+i*4,w*.7,L+i*4,-w*.7,1);
 if(z.fx==='rust')for(let i=0;i<4;i++)dot('#a8582a',L-2+i*3,(i%2?1:-1)*w*.5);
 if(z.fx==='void')for(let i=0;i<4;i++)dot(i%2?'#c9a0ff':'#7a3ad0',L-2+i*3,(i%2?1:-1)*w*.5);
 if(z.gm)gem(L+3,0,z.gm>1);pommelOf(T,z.p||'cap',-9,z)}
/* ---------- жезлы, посохи, тотемы ---------- */
function stickBase(T,len0,L,col,t=2.8){const{seg,wrap,z}=T;seg(col,len0,0,L,0,t);wrap(-3,6,z.hw||'#c79a62')}
function staffLike(T){const{poly,seg,ell,dot,gem,wrap,z}=T,L=z.L,a=z.a,wd=z.m,t=z.t||2.8;
 seg(wd,-14,0,L,0,t);wrap(-3,6,z.hw||'#c79a62');poly(z.a2||a,[[-14,-2],[-19,0],[-14,2]]);
 const top=L;
 switch(z.sh){
 case'gnarl':seg(wd,top,0,top+3,4,2.6);seg(wd,top+3,4,top+7,2,2);seg(wd,top,0,top+4,-4,2.4);gem(top+3,0);seg('#cfd6e0',top-3,3,top-3,8,.9);poly('#cfd6e0',[[top-4,8],[top-2,8],[top-3,11]]);break;
 case'orb':for(const d of[-1,1])seg(a,top-2,d,top+2,d*4,2);ell(lite(a,.2),top+4,0,5.2,5.2);ell(z.g||'#4ab8ff',top+4,0,4,4);dot('#ffffff',top+2.4,-1.6,2,2);seg(a,top-3,-3,top-3,3,2);break;
 case'crook':for(let i=0;i<5;i++){const q=i/4*Math.PI*1.1;seg(wd,top+Math.sin(q)*4,-Math.cos(q)*4+4,top+Math.sin(q+.25)*4,-Math.cos(q+.25)*4+4,2.4)}gem(top+1,-1);seg(a,top-2,-2.5,top-2,2.5,2,'metal');break;
 case'cres':poly(a,[[top-1,0],[top+2,-7],[top+9,-4],[top+5,-5],[top+3,-2]]);poly(a,[[top-1,0],[top+2,7],[top+9,4],[top+5,5],[top+3,2]]);gem(top+3,0,true);break;
 case'skull':ell('#e6dcc0',top+3,0,4.4,4,'cloth');poly('#e6dcc0',[[top-1,-2],[top-3,-2],[top-3,2],[top-1,2]],'cloth');dot('#1a1218',top+4,-2,2,2);dot('#1a1218',top+4,1,2,2);for(const d of[-1,1]){poly('#d8c8a0',[[top+2,d*3],[top+4,d*8],[top+9,d*10],[top+6,d*6]],'cloth')}gem(top+8,0);for(let i=0;i<3;i++){seg('#3a241c',top-4-i*4,0,top-6-i*4,-4,1);poly(i%2?'#efe2c2':a,[[top-6-i*4,-3],[top-11-i*4,-6],[top-12-i*4,-4]],'cloth')}break;
 case'rune':for(const d of[-1,1]){seg(a,top-2,d,top+3,d*5,2.2,'metal');seg(a,top+3,d*5,top+10,d*3,1.8,'metal')}poly(z.g||'#c070ff',[[top+1,0],[top+6,-3.6],[top+12,0],[top+6,3.6]]);gem(top+6,0,false,lite(z.g||'#c070ff',.2));for(let i=0;i<4;i++)dot(a,top-8-i*4,0,1,1);break;
 case'torch':seg('#2a1c14',top,0,top+3,0,5);for(let i=0;i<6;i++){const q=i/5;poly(i%2?'#ffb040':'#ff5a28',[[top+3,-3+q],[top+10+i,-1-q*3],[top+14+i*1.4,q*2-1],[top+10+i,2+q*3],[top+3,3]],'cloth')}ell('#fff0a0',top+6,0,2.6,2,'cloth');break;
 case'ice':poly('#bfe8ff',[[top-2,-3],[top+10,-1],[top+20,0],[top+10,1],[top-2,3]]);poly('#e8f8ff',[[top,-1],[top+12,-.4],[top+2,.8]]);for(const d of[-1,1])poly('#9fd8ff',[[top+2,d*1],[top+6,d*7],[top+8,d*1.5]]);dot('#ffffff',top+8,-2);break;
 case'snake':for(let i=0;i<8;i++)seg('#3f9a48',-2+i*(L/8),Math.sin(i*1.4)*2.6,-2+(i+1)*(L/8),Math.sin((i+1)*1.4)*2.6,2.6,'cloth');ell(z.g||'#7dff8a',top+4,0,4,4);for(const d of[-1,1]){seg('#3f9a48',top,d*2,top+4,d*6,2.4,'cloth');ell('#3f9a48',top+6,d*6,2.2,2,'cloth');dot('#ff4040',top+7,d*6)}break;
 case'eye':for(const d of[-1,1]){seg('#2a1c3a',top-2,d,top+3,d*5,2.2);poly('#2a1c3a',[[top+3,d*5],[top+8,d*8],[top+6,d*4]])}ell('#e8d8ff',top+6,0,5,3.6);ell(z.g||'#9a5aff',top+6,0,2.6,2.6);ell('#14081e',top+6,0,1.2,1.2);ring(T,top+6,0,7.2,'#7a3ad0');break;
 case'tree':for(const d of[-1,1]){seg(wd,top-3,0,top+5,d*5,2.2);seg(wd,top+5,d*5,top+12,d*7,1.6);seg(wd,top+5,d*5,top+10,d*2,1.4)}for(const[u,v]of[[top+10,7],[top+12,-6],[top+9,1],[top+4,-4],[top+7,8]])ell('#6ad048',u,v,2,1.4,'cloth');ell(z.g||'#aaff7a',top+7,0,3,3);break;
 case'ring':seg(a,top-2,0,top+4,0,2.2,'metal');ring(T,top+8,0,7,a);ring(T,top+8,0,5,lite(a,.3));ell('#fff6c0',top+8,0,3,3);for(const[u,v]of[[top+2,-8],[top+14,6],[top+13,-5],[top+3,8]])dot('#ffffff',u,v);break;
 default:gem(top+3,0,true)}
 if(z.fx==='holy')for(let i=0;i<4;i++)dot('#fff2a0',top+2+i*3,(i%2?1:-1)*6)}
function ring(T,u,v,r,col){const{seg}=T;for(let i=0;i<14;i++){const q=i*Math.PI/7,q2=(i+1)*Math.PI/7;seg(col,u+Math.cos(q)*r,v+Math.sin(q)*r*.9,u+Math.cos(q2)*r,v+Math.sin(q2)*r*.9,1.6,'metal')}}
function wandLike(T){const{poly,seg,ell,dot,gem,wrap,z}=T,L=z.L,a=z.a;
 seg(z.m,-5,0,L,0,z.t||2.4,z.mm||'cloth');seg(a,L-2,-3,L-2,3,1.8,'metal');
 switch(z.sh){
 case'twig':seg(z.m,L,0,L+4,3,2);seg(z.m,L+2,1,L+6,-2,1.6);gem(L+4,0,false,z.g);break;
 case'orb':ell(a,L+3,0,4.4,4.4);ell(z.g||'#7ad8ff',L+3,0,3.2,3.2);dot('#ffffff',L+1.6,-1.4,2,2);break;
 case'crys':poly(z.g||'#7ad8ff',[[L,0],[L+5,-3.4],[L+12,0],[L+5,3.4]]);poly(lite(z.g||'#7ad8ff',.5),[[L+2,0],[L+5,-1.6],[L+9,0]]);break;
 case'bone':ell('#e6dcc0',L+2,-1.6,2.2,2.2,'cloth');ell('#e6dcc0',L+2,1.6,2.2,2.2,'cloth');gem(L+6,0);break;
 case'wing':for(const d of[-1,1])poly(a,[[L,d*1],[L+1,d*(6+z.r*.4)],[L+8,d*(8+z.r*.4)],[L+5,d*4],[L+4,d*1]]);gem(L+3,0,true,z.g);break;
 case'flame':for(let i=0;i<5;i++)poly(i%2?'#ffb040':'#ff5a28',[[L,-2],[L+5+i,-1-i%2*2],[L+9+i*1.4,0],[L+5+i,1+i%2*2],[L,2]],'cloth');break;
 case'leaf':for(const d of[-1,1])poly('#6ad048',[[L,d],[L+4,d*5],[L+9,d*3],[L+5,d*1]],'cloth');gem(L+4,0,false,z.g);break;
 case'star':for(let i=0;i<5;i++){const q=i*Math.PI*.4-Math.PI/2+Math.PI/2;poly(a,[[L+5+Math.cos(q+.5)*2,Math.sin(q+.5)*2],[L+5+Math.cos(q)*6,Math.sin(q)*6],[L+5+Math.cos(q-.5)*2,Math.sin(q-.5)*2]])}ell(z.g||'#fff2a0',L+5,0,2.2,2.2);break;
 case'cross':poly(a,[[L,-1.2],[L+9,-1.2],[L+9,1.2],[L,1.2]]);poly(a,[[L+3,-4.5],[L+5.4,-4.5],[L+5.4,4.5],[L+3,4.5]]);gem(L+4.2,0,false,z.g);break;
 case'rod':for(const d of[-1,1])seg(a,L-1,d,L+3,d*4,1.8,'metal');gem(L+4,0,true,z.g);poly(a,[[L+9,0],[L+12,-2],[L+14,0],[L+12,2]]);break;
 default:gem(L+3,0,true,z.g)}
 if(z.fx==='holy'||z.fx==='sparks')for(let i=0;i<4;i++)dot('#fff6c0',L+2+i*2,(i%2?1:-1)*5);
 pommelOf(T,z.p||'ball',-5,z)}
function totemLike(T){const{poly,seg,ell,dot,gem,wrap,z}=T,L=z.L,a=z.a;
 seg(z.m,-14,0,L,0,3);wrap(-3,6,z.hw||'#c79a62');
 switch(z.sh){
 case'skull':staffLike(T);return;
 case'fish':poly('#efe9da',[[L,-1],[L+14,-.6],[L+14,.6],[L,1]],'cloth');for(let i=0;i<6;i++){seg('#efe9da',L+2+i*2,0,L+3+i*2,-5+i*.4,.9,'cloth');seg('#efe9da',L+2+i*2,0,L+3+i*2,5-i*.4,.9,'cloth')}ell('#efe9da',L+16,0,2.6,2,'cloth');dot('#1a1218',L+16,-.6);ell(z.g||'#3fa8d8',L-1,0,2.4,2.4);for(let i=0;i<3;i++){seg('#3f8a5a',L-3-i*3,0,L-6-i*3,5,1.4,'cloth')}ell('#f0e0d0',L-8,-3,2,2,'cloth');break;
 case'mask':poly(z.m2||'#9a7452',[[L-3,-4],[L+9,-6],[L+14,-2],[L+14,2],[L+9,6],[L-3,4]],'cloth');dot('#1a1218',L+5,-3,2,2);dot('#1a1218',L+5,1.4,2,2);poly('#1a1218',[[L+10,-1.4],[L+12,0],[L+10,1.4]]);for(const d of[-1,1])poly(a,[[L+6,d*5],[L+12,d*10],[L+10,d*5]],'cloth');for(let i=0;i<3;i++){seg('#3a241c',L-5-i*4,0,L-7-i*4,-4,1);poly(i%2?a:'#efe2c2',[[L-7-i*4,-3],[L-12-i*4,-6],[L-13-i*4,-4]],'cloth')}break;
 case'antler':for(const d of[-1,1]){seg('#d8c8a0',L,0,L+5,d*3,2,'cloth');seg('#d8c8a0',L+5,d*3,L+12,d*5,1.8,'cloth');seg('#d8c8a0',L+8,d*4,L+11,d*9,1.4,'cloth');seg('#d8c8a0',L+5,d*3,L+8,d*1,1.4,'cloth')}ell(z.g||'#7dff8a',L+4,0,3,3);break;
 case'bird':poly('#6a4a8a',[[L,-2],[L+6,-5],[L+12,-2],[L+14,0],[L+8,2],[L+2,3]],'cloth');poly(a,[[L+14,0],[L+18,.6],[L+14,1.6]]);dot('#ffffff',L+11,-1.4);for(const d of[-1,1])poly(a,[[L+4,d*2],[L-2,d*7],[L+9,d*4]],'cloth');break;
 case'stone':ell('#8a8a94',L+4,0,5,4.6);ell(lite('#8a8a94',.3),L+3,-1.4,2.6,2);gem(L+6,0,false,z.g);for(let i=0;i<3;i++){seg('#3a241c',L-4-i*3,0,L-4-i*3,5,1);ell('#cfd6e0',L-4-i*3,6,1.6,1.6,'cloth')}break;
 case'snake':staffLike(T);return;
 case'sun':ell(a,L+5,0,6,6);for(let i=0;i<12;i++){const q=i*Math.PI/6;seg(a,L+5+Math.cos(q)*6,Math.sin(q)*6,L+5+Math.cos(q)*10,Math.sin(q)*10,1.8)}ell(z.g||'#fff2a0',L+5,0,3.6,3.6);for(let i=0;i<3;i++){seg('#3a241c',L-4-i*4,0,L-6-i*4,-4,1);poly(i%2?'#d8553a':'#efe2c2',[[L-6-i*4,-3],[L-11-i*4,-6],[L-12-i*4,-4]],'cloth')}break;
 case'wolf':poly('#cfd6e0',[[L-2,-3],[L+5,-6],[L+10,-3],[L+16,-1],[L+16,1],[L+10,3],[L+5,6],[L-2,3]],'cloth');poly('#cfd6e0',[[L+3,-5],[L+4,-10],[L+7,-5]],'cloth');poly('#cfd6e0',[[L+3,5],[L+4,10],[L+7,5]],'cloth');dot(z.g||'#2aa0ff',L+9,-2,2,1);dot(z.g||'#2aa0ff',L+9,1,2,1);dot('#1a1218',L+16,0,1,1);break;
 case'spirit':ell(z.g||'#7affe0',L+6,0,6,6,'cloth');ell(lite(z.g||'#7affe0',.6),L+6,0,3.4,3.4,'cloth');for(const d of[-1,1])poly(z.g||'#7affe0',[[L+1,d*3],[L-6,d*9],[L+3,d*6]],'cloth');for(let i=0;i<3;i++)dot('#ffffff',L+2+i*4,(i%2?1:-1)*8);break;
 case'drum':ell('#9a7452',L+4,0,5,5,'cloth');ell('#e8d8b8',L+4,0,3.8,3.8,'cloth');for(let i=0;i<4;i++){const q=i*Math.PI/2+.4;dot(a,L+4+Math.cos(q)*5,Math.sin(q)*5,1,1)}for(let i=0;i<3;i++){seg('#3a241c',L-2-i*3,0,L-4-i*3,5,1);poly(i%2?a:'#efe2c2',[[L-4-i*3,4],[L-9-i*3,8],[L-10-i*3,6]],'cloth')}break;
 default:ell(z.g||'#7dff8a',L+5,0,5,5)}
 if(z.fx==='spirit')for(let i=0;i<5;i++)dot('#a8ffe8',L+2+i*2,(i%2?1:-1)*(5+i%3))}
/* ---------- лук ---------- */
function bowLike(T){const{poly,seg,ell,dot,gem,z}=T,H=z.L,a=z.a,w=z.m,curve=z.cu||1;
 const ex=(LP0=>0)(0);seg(z.st||'#f0ead6',H,-1,0,-5,.9);seg(z.st||'#f0ead6',0,-5,-H,-1,.9);
 const LP={short:[[0,3],[.35,7.5],[.78,6],[1,1.5]],long:[[0,3],[.4,5],[.8,4.4],[1,2.6]],comp:[[0,3],[.3,6.5],[.62,5],[.82,2.4],[1,5.5]],bone:[[0,3],[.3,6.5],[.7,5.5],[1,.5]],horn:[[0,3],[.28,8.5],[.7,9],[1,3.5]],elf:[[0,3],[.25,6.5],[.55,3.2],[.8,1.2],[1,4.8]],sun:[[0,3],[.3,6.5],[.7,5.5],[1,2]]};
 const limb=(d)=>{const p=(LP[z.sh]||LP.short).map(([f,v])=>[d*H*f,v*curve-(v>3?0:0)]);p[p.length-1][1]+=(z.tip||0)-3+3;
  for(let i=0;i<p.length-1;i++)seg(w,p[i][0],p[i][1],p[i+1][0],p[i+1][1],3.2-i*.45);
  if(z.sh==='elf'){poly(a,[[d*H*.45,4.6],[d*H*.6,10],[d*H*.78,3.4]],'metal');poly(a,[[d*H*.2,5],[d*H*.3,9],[d*H*.4,5.4]],'metal')}
  if(z.sh==='bone')for(let i=1;i<5;i++)dot('#e6dcc0',d*H*(.1+i*.18),5.4*curve,2,1);
  if(z.sh==='horn')poly('#e6dcc0',[[d*H*.78,8],[d*H*1.06,2.5],[d*H*.92,8.8]],'cloth');
  if(z.sh==='comp')poly(a,[[d*H*.82,2.4],[d*H*1.04,6],[d*H*.98,2]],'metal');
  seg(a,d*H*.3,6*curve,d*H*.4,6*curve,3.4,'metal')};
 limb(1);limb(-1);seg('#5a3426',-4,3,4,3,3.6);
 if(z.gm)gem(0,4.5,z.gm>1,z.g);
 if(z.sh==='sun')for(let i=0;i<6;i++){const q=i*Math.PI/3;seg(a,0,4.5,Math.cos(q)*4,4.5+Math.sin(q)*4,1.4)}
 if(z.fx==='fire')for(let i=0;i<5;i++)dot(i%2?'#ffb040':'#ff5a28',-H*.6+i*H*.3,6+(i%2)*2,1,2);
 if(z.fx==='frost')for(let i=0;i<5;i++)dot(i%2?'#e8f8ff':'#9fe0ff',-H*.6+i*H*.3,6+(i%2)*2,1,2);
 if(z.fx==='bolt')for(let i=0;i<4;i++)seg('#cfeeff',-H*.6+i*H*.35,5,-H*.6+i*H*.35+3,8,1);
 if(z.fx==='leaf')for(let i=0;i<6;i++)ell('#6ad048',-H*.7+i*H*.28,6.5+(i%2),1.6,1.2,'cloth');
 if(z.fx==='rune'||z.fx==='holy')for(let i=0;i<5;i++)dot(z.g||a,-H*.6+i*H*.3,5.6);
 if(z.fx==='void')for(let i=0;i<5;i++)dot(i%2?'#c9a0ff':'#7a3ad0',-H*.6+i*H*.3,6+(i%2)*2);
 if(z.tas){seg('#c0392b',0,2,-3,-2,1.2);seg('#e8c050',-3,-2,-4,-4,1.6)}}
const WFAM={s_sword:0,s_blade:0,s_dag:0,s_axe:0,s_hammer:0,s_staff:0,s_totem:0,s_wand:0,s_bow:0,sword:T=>swordLike(T,false),dagger:T=>swordLike(T,true),axe:axeLike,hammer:hammerLike,staff:staffLike,wand:wandLike,totem:totemLike,bow:bowLike};
/* ===== РАНГ S: уникальное PvP-оружие и щиты. Рисуется с нуля, крупнее обычного (z.S — масштаб) ===== */
const SG={gold:'#ffd45a',goldH:'#fff3b0',goldD:'#9a6a18',cr:'#d02a1c',crH:'#ff7a52',crD:'#5e0c10',iron:'#2e2630',ironH:'#8c8094',bone:'#f2e6c8',wood:'#4a2a1c',glow:'#fff0b8'};
const sym=h=>[...h,...h.slice().reverse().map(([u,v])=>[u,-v])];
const sgem=(T,u,v,r,col,big)=>{const{ell,dot}=T;ell(dark(col,.55),u,v,r+1.1,r+1.1);ell(col,u,v,r,r);ell(lite(col,.45),u-r*.25,v-r*.3,r*.5,r*.45);dot('#ffffff',u-r*.4,v-r*.5)};
const sring=(T,u,v,r,col,n=22,t=.9)=>{const{seg}=T;for(let i=0;i<n;i++){const q=i*Math.PI*2/n,q2=(i+1)*Math.PI*2/n;seg(col,u+Math.cos(q)*r,v+Math.sin(q)*r,u+Math.cos(q2)*r,v+Math.sin(q2)*r,t,'metal')}};
const sparks=(T,pts,col=SG.glow)=>{const{poly}=T;for(const[u,v,r]of pts)poly(col,[[u-r,v],[u,v+r*.6],[u+r,v],[u,v-r*.6]],'cloth')};
const wraps=(T,a,b,c1,c2)=>{const{dot}=T;for(let u=a,i=0;u<b;u+=1.2,i++){dot(i%2?c1:c2,u,-.6,1,1);dot(i%2?c2:c1,u+.6,.6,1,1)}};
/* ---- меч паладина: S-ранг в стиле Icarus Heavy Arms (Lineage 2) ---- */
WFAM.s_sword=T=>{const{poly,seg,ell,dot}=T;
 const BK='#16181e',IR='#2e323c',IRM='#5a626c',ST='#9aa8a6',STH='#d6e6e0',WH='#f4fffb';
 const MT='#a6c8bc',MT2='#7a9d92',MTD='#465956';
 const GD='#6e5422',GM='#c2a052',GL='#e8cf86',GH='#fff3c4';
 const RD='#6a0812',RM='#d81c28',RH='#ff6a60',RW='#ffe6e4';
 const SMV=h=>[...h,...h.slice().reverse().map(([u,v])=>[u,-v])];
 /* 1. Широкая шипастая стальная дуга-гарда (фирменная черта Icarus Heavy Arms) */
 poly(BK,[[4.5,3.2],[6.0,7.2],[2.0,10.6],[3.5,14.8],[-1.2,11.8],[-3.8,12.2],[-5.8,16.2],[-6.8,11.2],[-9.8,10.0],[-12.4,13.6],[-12.2,8.4],[-15.2,6.2],[-16.2,1.6],[-13.5,1.2],[-13.2,4.4],[-10.6,6.8],[-6.5,8.2],[-1.5,8.0],[2.6,6.2],[3.0,3.2]],'metal');
 poly(IR,[[3.8,4.0],[4.8,6.8],[1.2,9.8],[2.4,13.2],[-1.4,10.6],[-4.2,11.0],[-5.4,14.4],[-6.2,10.2],[-9.2,9.2],[-11.4,12.0],[-11.0,7.6],[-13.8,5.6],[-14.6,2.2],[-13.6,2.2],[-12.8,5.2],[-10.0,7.6],[-6.0,9.0],[-1.2,8.8],[2.8,7.0],[3.2,4.2]],'metal',true);
 poly(IRM,[[3.6,4.8],[3.0,7.4],[-1.2,9.4],[-6.2,9.4],[-10.2,8.0],[-13.4,5.4],[-13.0,6.6],[-9.4,9.2],[-5.2,10.5],[-.8,10.3],[3.6,8.2]],'metal',true);
 poly(STH,[[2.6,6.6],[-1.4,8.6],[-5.8,8.7],[-9.8,7.3],[-9.2,7.9],[-5.4,9.3],[-1.0,9.2],[2.8,7.4]],'metal',true);
 /* 2. Длинная рукоять и скульптурное золотое навершие */
 seg(BK,-16.8,0,4.6,0,2.7,'cloth');
 seg(IR,-15.8,0,3.6,0,1.9,'cloth');
 seg('#3e4648',-15.2,-.35,3.2,-.35,.7,'cloth',true);
 for(const u of[-12.2,-7.6,-2.4,1.8]){seg(GD,u,-1.4,u,1.4,1.0,'metal');seg(GL,u,-1.1,u,.3,.6,'metal',true)}
 /* золотое навершие-гребень */
 poly(BK,[[-19.2,0],[-17.6,-3.2],[-14.8,-2.8],[-14.0,0],[-14.8,2.8],[-17.6,3.2]],'metal');
 poly(GM,[[-18.4,0],[-17.2,-2.4],[-15.0,-2.0],[-14.5,0],[-15.0,2.0],[-17.2,2.4]],'metal');
 poly(GL,[[-17.8,-.4],[-16.8,-2.0],[-15.4,-1.4],[-15.8,0]],'metal',true);
 dot(GH,-17.0,-.8,.8,.8);
 /* 3. Мощный клинок с бледно-нефритовым стальным отливом и 3 парами острых шипов */
 poly(BK,SMV([[4.2,2.6],[8.2,6.4],[11.5,5.0],[15.2,7.0],[18.6,4.2],[21.2,4.2],[24.6,6.8],[27.6,3.8],[32.2,3.6],[35.6,6.0],[38.2,3.2],[46.0,2.6],[54.5,1.5],[62.0,0]]),'metal');
 /* основное стальное тело клинка (верх — светлее, низ — холоднее с нефритовым оттенком) */
 poly(MTD,SMV([[5.2,2.3],[8.6,5.5],[11.6,4.2],[15.1,6.0],[18.2,3.5],[21.2,3.5],[24.4,5.8],[27.2,3.2],[32.0,3.0],[35.3,5.0],[37.9,2.6],[45.8,2.0],[54.2,1.1],[60.6,0]]),'metal',true);
 poly(MT2,[[5.4,-2.2],[8.8,-5.2],[11.7,-4.0],[15.1,-5.6],[18.2,-3.3],[21.2,-3.3],[24.4,-5.4],[27.2,-2.9],[32.0,-2.8],[35.3,-4.7],[37.8,-2.4],[45.6,-1.8],[54.0,-1.0],[60.2,0],[46.0,-.4],[30.0,-.6],[12.0,-.9]],'metal',true);
 poly(MT,[[5.6,2.1],[8.8,4.9],[11.8,3.7],[15.1,5.2],[18.2,3.0],[21.2,3.0],[24.4,5.0],[27.2,2.7],[32.0,2.5],[35.3,4.3],[37.8,2.2],[45.6,1.6],[54.0,.88],[59.8,0],[45.6,.35],[30.0,.5],[12.0,.8]],'metal',true);
 /* сверкающая белая режущая кромка и блики на шипах */
 poly(STH,[[15.1,-5.2],[18.0,-3.1],[21.2,-3.1],[24.4,-4.9],[27.1,-2.7],[32.0,-2.6],[35.3,-4.3],[37.7,-2.2],[45.6,-1.6],[54.2,-.85],[59.8,0],[53.8,-.35],[45.6,-1.1],[37.2,-1.6],[35.0,-3.2],[31.8,-2.1],[24.2,-3.8],[15.1,-4.2]],'metal',true);
 poly(WH,[[42.0,-1.5],[48.0,-1.15],[54.5,-.62],[61.2,0],[54.2,-.2],[46.0,-.75]],'metal',true);
 seg(STH,38.8,2.1,58.8,.2,.42,'metal',true);
 /* центральный тёмный дол и светлая жила до самого острия */
 poly(BK,SMV([[12.2,.95],[42.0,.82],[53.5,.28],[55.8,0]]),'metal',true);
 seg(ST,14.0,-.3,51.0,-.1,.42,'metal',true);
 seg(IR,14.0,.38,51.0,.16,.38,'metal',true);
 /* тонкие серебряные заклёпки между шипами */
 for(const u of[16.0,25.2,35.6])dot(WH,u,-2.4,.9,.9);
 /* 4. Верхний скульптурный серебряный щиток-воротник у основания клинка */
 poly(BK,[[3.4,-2.0],[3.0,-7.4],[7.6,-11.2],[11.6,-9.4],[13.8,-5.2],[10.4,-2.6]],'metal');
 poly(IRM,[[4.0,-2.6],[3.8,-6.8],[7.8,-10.2],[10.8,-8.6],[12.8,-5.0],[9.8,-2.8]],'metal',true);
 poly(STH,[[4.8,-3.6],[4.8,-6.6],[7.8,-9.2],[9.8,-7.8],[8.6,-4.4]],'metal',true);
 seg(GL,3.8,-6.8,7.8,-10.2,.7,'metal',true);
 /* 5. Ажурная золотая клетка-филигрань у основания лезвия */
 poly(GD,SMV([[4.2,3.4],[7.8,5.6],[11.8,4.6],[15.8,3.6],[20.0,1.6],[22.8,0]]),'metal',true);
 poly(GM,SMV([[4.8,2.6],[8.0,4.8],[11.8,3.8],[15.6,2.8],[19.6,1.1],[22.0,0]]),'metal',true);
 for(const d of[-1,1]){
  seg(GL,5.2,d*3.0,9.4,d*4.8,.75,'metal',true);
  seg(GL,9.4,d*4.8,14.6,d*3.2,.7,'metal',true);
  seg(GH,7.2,d*2.0,11.6,d*3.8,.55,'metal',true);
  seg(GL,14.6,d*3.2,19.4,d*1.0,.55,'metal',true);
  /* золотые шипы-усы на гарде */
  poly(GL,[[4.8,d*3.2],[6.6,d*6.4],[8.2,d*4.4]],'metal',true);
  poly(GH,[[6.2,d*5.6],[7.0,d*4.4],[5.4,d*3.6]],'metal',true)}
 /* 6. Пылающее рубиновое ядро и тонкая алая нить вдоль дола */
 poly(RD,[[7.6,0],[11.0,-2.4],[15.2,0],[11.0,2.4]],'cloth',true);
 poly(RM,[[8.4,0],[11.0,-1.75],[14.2,0],[11.0,1.75]],'cloth',true);
 seg(RM,14.2,0,34.5,0,.78,'cloth',true);
 seg(RH,14.6,0,31.0,0,.38,'cloth',true);
 ell(RH,10.9,-.2,1.5,.95);
 dot(RW,10.4,-.45,.85,.7)};
/* ---- парные клинки танцора: S-ранг «Акаманахи» (Lineage 2 Blood Sword Akamanah) ---- */
WFAM.s_blade=T=>{const{poly,seg,ell,dot}=T;
 const BK='#140e12',IR='#322c34',IRM='#5a5560',IRH='#9a9ea8',ST='#d4d8e0';
 const GD='#4e3018',GM='#9a6b30',GL='#d8b060',GH='#f4dfaa',GW='#fff8dc';
 const RD='#520008',RM='#d20816',RB='#ff1c24',RH='#ff584e',RW='#ffe4e2';
 const SMV=h=>[...h,...h.slice().reverse().map(([u,v])=>[u,-v])];
 const rib=(col,pts,fl=false)=>{const L0=[],R0=[];
  for(let i=0;i<pts.length;i++){const[u,v,w]=pts[i],p0=pts[Math.max(0,i-1)],p1=pts[Math.min(pts.length-1,i+1)],du=p1[0]-p0[0],dv=p1[1]-p0[1],l=Math.hypot(du,dv)||1,nu=-dv/l*w,nv=du/l*w;
   L0.push([u+nu,v+nv]);R0.push([u-nu,v-nv])}
  poly(col,[...L0,...R0.reverse()],'metal',fl)};
 /* 1. Тёмно-стальная кованая основа и шипастые зазубренные лезвия (длиннее обычных мечей) */
 poly(BK,SMV([[3.5,2.2],[7.5,6.4],[11.5,5.0],[16.0,7.2],[19.2,4.4],[22.0,6.6],[25.5,3.8],[30.5,5.2],[34.0,3.2],[37.2,4.6],[41.5,2.8],[46.2,3.4],[51.5,2.1],[57.5,1.15],[64.0,0]]),'metal');
 /* внешние стальные скосы с холодным отливом обсидиана */
 poly(IR,SMV([[5.2,2.0],[8.0,5.5],[11.4,4.2],[15.8,6.2],[18.9,3.7],[21.8,5.7],[25.1,3.1],[30.3,4.4],[33.8,2.6],[36.9,3.9],[41.2,2.2],[46.0,2.8],[51.2,1.7],[57.2,.88],[62.8,0]]),'metal',true);
 /* верхняя и нижняя стальные кромки — чёткая металлическая фаска у острия */
 poly(IRM,[[11.0,-3.8],[15.8,-5.7],[18.8,-3.3],[21.8,-5.1],[25.1,-2.7],[30.3,-4.0],[33.7,-2.2],[36.8,-3.4],[41.2,-1.9],[46.0,-2.4],[51.2,-1.4],[57.0,-.72],[62.2,0],[51.0,-.4],[40.8,-.8],[25.0,-1.4],[11.0,-1.8]],'metal',true);
 poly(IRH,[[15.8,-5.3],[18.8,-3.2],[21.6,-4.6],[25.0,-2.5],[30.2,-3.6],[33.6,-2.1],[36.6,-3.0],[41.0,-1.7],[46.0,-2.1],[51.2,-1.2],[57.2,-.62],[61.8,0],[56.5,-.2],[46.0,-1.3],[30.2,-2.6],[15.8,-4.1]],'metal',true);
 poly(ST,[[41.5,-1.55],[46.2,-1.95],[51.5,-1.1],[57.8,-.5],[63.2,0],[57.2,-.15],[51.0,-.55],[46.0,-1.05]],'metal',true);
 /* лёгкий отблеск на обратной кромке острия */
 seg(IRH,42.5,1.65,61.8,.12,.42,'metal',true);
 /* 2. Античные золотые/бронзовые рёбра и шипы, обрамляющие кровавый канал */
 poly(GD,SMV([[4.2,2.6],[9.8,4.9],[13.8,3.6],[16.6,5.2],[19.5,2.9],[22.8,4.4],[26.4,2.4],[31.0,3.6],[34.5,2.1],[38.0,3.0],[42.5,1.8],[48.0,1.9],[53.2,.8],[56.4,0]]),'metal',true);
 poly(GM,SMV([[5.2,2.1],[9.8,4.0],[13.6,2.9],[16.4,4.2],[19.4,2.3],[22.6,3.5],[26.2,1.8],[30.8,2.8],[34.4,1.6],[37.8,2.3],[42.4,1.3],[47.8,1.35],[52.8,.45],[55.6,0]]),'metal',true);
 for(const d of[-1,1]){
  rib(d<0?GL:GM,[[9.6,d*2.9,.64],[15.8,d*3.5,.48],[19.2,d*2.25,.42],[22.4,d*3.0,.46],[26.2,d*1.85,.4],[30.8,d*2.4,.44],[34.2,d*1.55,.34],[37.6,d*2.05,.36],[42.4,d*1.25,.3],[47.6,d*1.12,.24],[52.8,d*.35,.16]],true);
  /* золотые засечки-крюки вдоль клинка */
  poly(GL,[[15.2,d*3.9],[16.9,d*5.1],[16.0,d*2.8]],'metal',true);
  poly(GL,[[21.2,d*3.3],[22.7,d*4.3],[22.1,d*2.3]],'metal',true);
  poly(GL,[[29.9,d*2.7],[31.2,d*3.5],[30.7,d*1.9]],'metal',true);
  poly(GH,[[10.2,d*2.75],[15.6,d*3.35],[14.8,d*2.45]],'metal',true);
  seg(GH,22.2,d*2.8,30.6,d*2.2,.26,'metal',true)}
 /* 3. Пылающий алый кровавый жёлоб — ярко читается и в иконке, и в руках танцора */
 poly(RD,SMV([[5.8,1.85],[10.4,2.45],[14.5,1.65],[20.0,1.75],[25.5,1.3],[31.0,1.4],[37.5,1.08],[43.8,.78],[49.8,.38],[54.0,0]]),'cloth',true);
 poly(RM,SMV([[6.8,1.5],[10.8,2.05],[14.8,1.28],[20.2,1.38],[25.8,1.0],[31.2,1.1],[37.5,.82],[43.8,.55],[49.4,.26],[53.0,0]]),'cloth',true);
 poly(RB,SMV([[7.6,1.12],[11.2,1.52],[15.2,.92],[20.4,1.02],[26.0,.7],[31.4,.78],[37.5,.55],[43.6,.36],[48.8,.16],[51.8,0]]),'cloth',true);
 seg(RH,8.4,0,49.8,0,.72,'cloth',true);
 seg(RW,9.2,0,44.8,0,.32,'cloth',true);
 /* тонкие багровые искорки/энергия вдоль жёлоба */
 for(const[u,v,w]of[[18,3.8,1.0],[27,-3.4,.9],[35,2.9,.85],[44,-2.4,.8]]){poly(RB,[[u-w,v],[u,v+.52],[u+w,v],[u,v-.52]],'cloth',true)}
 /* 4. Широкая демоническая крылатая гарда (чёрное железо + золотая филигрань) */
 for(const d of[-1,1]){
  /* внешние изогнутые тёмные крылья с шипами */
  poly(BK,[[3.2,d*2.0],[-.8,d*4.6],[-2.2,d*9.2],[-1.0,d*13.8],[1.6,d*15.6],[3.2,d*11.6],[6.4,d*13.6],[8.2,d*10.4],[6.4,d*7.4],[10.0,d*8.6],[11.8,d*5.6],[7.8,d*3.2]],'metal');
  poly(IR,[[3.4,d*2.4],[0,d*4.9],[-1.2,d*9.0],[-.2,d*12.8],[1.4,d*14.0],[2.8,d*10.5],[5.8,d*12.2],[7.1,d*9.8],[5.5,d*6.8],[8.9,d*7.6],[10.4,d*5.2],[7.0,d*3.0]],'metal',true);
  poly(IRM,[[1.2,d*5.8],[.3,d*9.0],[.8,d*12.0],[2.2,d*9.6],[4.8,d*11.2],[5.8,d*9.4],[3.6,d*7.2]],'metal',true);
  seg(IRH,-.8,d*9.0,1.4,d*13.8,.4,'metal',true);
  seg(IRH,3.0,d*10.6,5.8,d*12.1,.36,'metal',true);
  /* вырезы-прорези в крыльях гарды */
  poly(BK,[[2.0,d*5.8],[1.4,d*8.2],[3.0,d*8.0],[3.2,d*6.2]],'metal',true);
  /* золотые когтистые рёбра, обнимающие рубиновое сердце */
  rib(GD,[[1.8,d*2.1,1.15],[3.4,d*5.6,1.0],[7.0,d*5.4,.92],[10.8,d*3.4,.8]],true);
  rib(GL,[[2.0,d*2.2,.75],[3.6,d*5.2,.68],[6.8,d*4.9,.6],[10.4,d*3.1,.5]],true);
  seg(GH,2.4,d*3.2,6.4,d*4.7,.3,'metal',true);
  poly(GD,[[2.2,d*6.0],[4.2,d*9.0],[6.2,d*7.6],[4.8,d*5.2]],'metal',true);
  poly(GL,[[2.9,d*6.2],[4.2,d*8.2],[5.5,d*7.2],[4.6,d*5.6]],'metal',true);
  /* мелкие золотые акценты на шипах */
  dot(GL,1.4,d*14.2,.8,.8);dot(GH,10.6,d*5.3,.7,.7)}
 /* 5. Удлинённая рукоять и шипастое навершие-корона */
 poly(BK,[[-12.2,-1.55],[1.5,-1.55],[1.5,1.55],[-12.2,1.55]],'metal');
 poly('#36221c',[[-11.8,-1.1],[1.2,-1.1],[1.2,1.1],[-11.8,1.1]],'metal',true);
 for(let u=-10.8;u<0;u+=2.0){seg(GD,u,-.95,u+.9,.95,.62,'metal',true);seg(GL,u-.1,-.9,u+.7,.2,.38,'metal',true)}
 seg(GH,-11.2,-.75,.6,-.75,.28,'metal',true);
 /* золотые кольца-перехваты рукояти */
 for(const u of[-11.4,-1.0,.8]){
  poly(GD,SMV([[u-.75,1.85],[u,2.3],[u+.75,1.85]]),'metal');
  poly(GL,SMV([[u-.45,1.65],[u,2.0],[u+.45,1.65]]),'metal',true);
  seg(GW,u-.1,-1.5,u-.1,.2,.32,'metal',true)}
 /* шипастое бронзово-золотое навершие-корона */
 poly(GD,SMV([[-12.0,1.6],[-13.8,3.6],[-15.2,2.4],[-14.4,1.2],[-17.6,0]]),'metal');
 poly(GM,SMV([[-12.2,1.2],[-13.6,2.8],[-14.5,1.9],[-13.9,.9],[-16.8,0]]),'metal',true);
 poly(GL,[[-12.4,-.9],[-13.5,-2.3],[-14.2,-1.4],[-16.4,0],[-14.0,.1],[-12.4,-.3]],'metal',true);
 sgem(T,-13.8,0,1.15,RB);
 /* 6. Пылающий рубиновый кристалл-сердце в основании клинка */
 ell(GD,6.6,0,4.35,3.55);
 ell(BK,6.6,0,3.8,3.1);
 ell(RD,6.6,0,3.4,2.75,'cloth');
 ell(RM,6.4,0,2.95,2.32,'cloth');
 ell(RB,6.1,-.15,2.25,1.72,'cloth');
 ell(RH,5.6,-.45,1.25,.95,'cloth');
 dot(RW,5.2,-.7,.95,.75);
 /* золотые «зубцы» оправы поверх рубина */
 for(const d of[-1,1]){
  poly(GD,[[3.2,d*1.8],[5.4,d*3.4],[6.4,d*1.7]],'metal',true);
  poly(GL,[[3.6,d*1.9],[5.2,d*3.0],[6.0,d*1.8]],'metal',true);
  poly(GD,[[8.6,d*2.7],[10.4,d*1.3],[7.9,d*1.3]],'metal',true);
  poly(GH,[[8.7,d*2.3],[9.8,d*1.35],[8.2,d*1.3]],'metal',true)}
 dot(GW,3.6,-2.1,.6,.6)};
/* ---- кинжал: «Клык королевы гадюк» ---- */
WFAM.s_dag=T=>{const{poly,seg,ell,dot}=T,G=SG,L=28,w=4.2,pts=bladePts('fang',4,L,w,2.6,0,0);
 seg(G.wood,-6,0,3,0,2.4);wraps(T,-5,3,'#8be05a',G.iron);
 poly('#16301a',pts,'metal');
 const mid=[];for(let i=0;i<=10;i++){const t=i/10,[c]=BL.fang(t);mid.push([4+(L-4)*t,c*2.6])}
 poly('#b9f08a',[...mid.slice(1,9).map(p=>[p[0],p[1]+w*.3]),...mid.slice(1,9).reverse().map(p=>[p[0],p[1]-w*.05])]);
 poly('#4fb23a',[...mid.slice(2,9).map(p=>[p[0],p[1]-.4]),...mid.slice(2,9).reverse().map(p=>[p[0],p[1]-1.6])]);
 for(let i=2;i<9;i++)dot('#eaffd0',mid[i][0],mid[i][1]+w*.5,1,1);
 for(const d of[-1,1]){poly(G.gold,[[3.4,d*1.4],[1,d*3],[-.6,d*7.6],[2,d*10],[4,d*7],[5.6,d*4]],'metal');poly(G.goldH,[[3,d*2.4],[1,d*4],[.8,d*7]]);dot(G.cr,2.6,d*8.4,1,1)}
 for(let i=0;i<3;i++)poly('#58d040',[[L-3-i*5,-w*.3-1],[L-3.6-i*5,-w*.3-3.4],[L-5-i*5,-w*.3-1]],'cloth');
 sgem(T,3.6,0,2.4,'#58e048');ell(G.gold,-7.4,0,2.8,2.8);sgem(T,-7.4,0,1.5,G.cr);poly(G.gold,[[-9.6,-1],[-13,0],[-9.6,1]],'metal')};
/* ---- топор варвара: «Челюсть Бездны» ---- */
WFAM.s_axe=T=>{const{poly,seg,ell,dot}=T,G=SG,L=24;
 seg(G.iron,-13,0,L+2,0,3.2,'metal');seg(G.ironH,-13,-.8,L+2,-.8,.8,'metal');wraps(T,-12,4,G.cr,G.gold);for(const u of[5,11,17,22])seg(G.gold,u,-2.2,u,2.2,1.6,'metal');
 for(const d of[-1,1]){const o=[[L-10,d*2.4],[L-14,d*7],[L-13,d*14],[L-7,d*19],[L,d*21],[L+7,d*17],[L+10,d*9],[L+6,d*3.6]];
  poly(G.iron,o,'metal');
  poly('#c3c8d4',[[L-9,d*4],[L-12,d*8],[L-11,d*13.6],[L-6,d*18],[L,d*20],[L+6,d*16.4],[L+8,d*10],[L+4,d*8],[L-2,d*13],[L-6,d*11],[L-8,d*7]]);
  poly(G.cr,[[L-7,d*6],[L-5,d*11],[L-1,d*14],[L+4,d*11],[L+3,d*7],[L-1,d*9],[L-4,d*6.6]]);
  for(let i=0;i<4;i++)poly(G.goldH,[[L-9+i*4.6,d*(17-i*.3)],[L-8+i*4.6,d*(19.4-i*.2)],[L-7+i*4.6,d*(17-i*.3)]],'metal');
  for(let i=0;i<3;i++)dot(G.gold,L-8+i*4.8,d*(9+i*.6),1,1);
  poly(G.ironH,[[L+8,d*11],[L+16,d*13.6],[L+10,d*8]],'metal');poly(G.ironH,[[L-13,d*10],[L-19,d*12],[L-12,d*6.4]],'metal')}
 poly(G.gold,[[L-6,-3.6],[L+6,-3.6],[L+8,0],[L+6,3.6],[L-6,3.6],[L-8,0]],'metal');
 poly(G.iron,[[L+4,-2],[L+20,0],[L+4,2]],'metal');poly('#c3c8d4',[[L+5,-.6],[L+18,0],[L+5,.4]]);
 sgem(T,L,0,3.2,G.cr);sring(T,L,0,4.6,G.goldH,16,.8);
 poly(G.iron,[[-13,-2],[-19,0],[-13,2]],'metal');ell(G.gold,-13,0,2.2,2.2)};
/* ---- молот: «Падающая звезда» ---- */
WFAM.s_hammer=T=>{const{poly,seg,ell,dot}=T,G=SG,L=22;
 seg(G.wood,-12,0,L,0,3.6);wraps(T,-11,6,G.gold,G.cr);seg(G.gold,6,-2.4,6,2.4,1.8,'metal');seg(G.gold,13,-2.4,13,2.4,1.8,'metal');
 poly(G.iron,[[L-6,-11],[L+14,-11],[L+17,-8],[L+17,8],[L+14,11],[L-6,11],[L-9,8],[L-9,-8]],'metal');
 poly('#c3c8d4',[[L-5,-10],[L+13,-10],[L+15.6,-7.6],[L+15.6,-5],[L-7.6,-5],[L-7.6,-7.6]]);
 poly(G.cr,[[L-4,-4],[L+12,-4],[L+14,0],[L+12,4],[L-4,4],[L-6,0]]);
 poly(G.crH,[[L-3,-3.6],[L+11,-3.6],[L+12.4,-2],[L-4.4,-2]],'cloth');
 for(const d of[-1,1]){poly(G.gold,[[L-9,d*3],[L-9,d*9.6],[L-12,d*12],[L-12,d*3]],'metal');poly(G.gold,[[L+17,d*3],[L+17,d*9.6],[L+20,d*12],[L+20,d*3]],'metal')}
 for(const d of[-1,1])for(let i=0;i<3;i++){const u=L-3+i*7;poly(G.goldH,[[u-2,d*11],[u,d*17],[u+2,d*11]],'metal');poly(G.gold,[[u-2,d*11],[u+.4,d*15.6],[u+1,d*11]],'metal')}
 poly(G.goldH,[[L+17,-3],[L+27,0],[L+17,3]],'metal');poly(G.gold,[[L+17,0],[L+27,0],[L+17,3]],'metal');
 poly(G.goldH,[[L-9,-3],[L-17,0],[L-9,3]],'metal');
 for(const[u,v]of[[L-4,-8],[L+10,-8],[L-4,8],[L+10,8]])ell(G.goldH,u,v,1.2,1.2);
 sgem(T,L+4,0,4.2,'#ffcf48');sring(T,L+4,0,6.2,G.goldH,20,.9);sparks(T,[[L+4,-9,1.6],[L+4,9,1.6]],'#fff6c0');
 ell(G.gold,-13,0,3,3);sgem(T,-13,0,1.6,G.cr)};
/* ---- посох S-ранга для мага и шамана: в стиле Imperial Staff (тонкое древко с копьевидным подтоком, ажурный ромб с барочными завитками, лучами-иглами, тремя шпилями, вилочной оправой и аквамариновым кристаллом) ---- */
function drawImperialStaff(T){const{poly,seg,z}=T,L=z.sL||46,C=L+16.5;
 const BK='#20140e',GD='#5e4028',GM='#a67f52',GL='#dcc296',GH='#f5ebd6',GW='#fffdf4';
 const SD='#442c1d',SM='#825a38',SL='#c09666';
 const CD='#0b4b5c',CM='#209eb5',CB='#62e0ee',CL='#c2f8fc',CW='#f7ffff';
 const MIR=(pts,d)=>d>0?pts:pts.map(([u,v])=>[u,-v]);
 const SMV=half=>[...half,...half.slice().reverse().map(([u,v])=>[u,-v])];
 const tri=(col,u0,v0,w,u1,v1,fl=false)=>{const du=u1-u0,dv=v1-v0,l=Math.hypot(du,dv)||1,nu=-dv/l*w,nv=du/l*w;
  poly(col,[[u0+nu,v0+nv],[u1,v1],[u0-nu,v0-nv]],'metal',fl)};
 const rib=(col,pts,fl=false)=>{const L0=[],R0=[];
  for(let i=0;i<pts.length;i++){const[u,v,w]=pts[i],p0=pts[Math.max(0,i-1)],p1=pts[Math.min(pts.length-1,i+1)],du=p1[0]-p0[0],dv=p1[1]-p0[1],l=Math.hypot(du,dv)||1,nu=-dv/l*w,nv=du/l*w;
   L0.push([u+nu,v+nv]);R0.push([u-nu,v-nv])}
  poly(col,[...L0,...R0.reverse()],'metal',fl)};
 /* 1. Изящное слегка расширяющееся древко тёплой античной бронзы с золотым бликом и кольцами */
 poly(SD,[[-11,-1.1],[L-12,-1.4],[L-12,1.4],[-11,1.1]],'metal');
 poly(SM,[[-11,-.95],[L-12,-1.15],[L-12,.45],[-11,.35]],'metal',true);
 poly(SL,[[-10.8,-.85],[L-12,-.95],[L-12,-.15],[-10.8,-.15]],'metal',true);
 seg(GH,-10.5,-.6,L-12,-.7,.42,'metal',true);
 seg(BK,-10.5,.95,L-12,1.1,.45,'metal',true);
 for(let u=-7;u<L-14;u+=4.4){seg(BK,u,-.95,u+1.4,.95,.36,'metal',true);seg(GL,u+1.0,-.85,u+2.1,.15,.28,'metal',true)}
 for(const u of[-10.5,L*.36,L-12.5]){
  poly(GD,SMV([[u-1.1,1.6],[u,2.35],[u+1.1,1.6]]),'metal');
  poly(GL,SMV([[u-.75,1.5],[u,2.05],[u+.75,1.5]]),'metal',true);
  seg(GW,u-.15,-1.7,u-.15,.4,.42,'metal',true)}
 /* 2. Резной копьевидный подток (нижнее навершие) с барочными завитками */
 poly(GD,SMV([[-10.8,1.5],[-12.4,2.8],[-14.2,4.3],[-15.8,3.2],[-16.8,1.8],[-19.6,2.8],[-23.2,1.4],[-28.2,0]]),'metal');
 poly(GM,SMV([[-11.2,1.2],[-12.6,2.3],[-14.1,3.5],[-15.6,2.5],[-16.4,1.3],[-19.2,2.2],[-22.6,1.0],[-27.2,0]]),'metal',true);
 poly(GL,[[-11.4,-1.0],[-14.0,-3.0],[-15.6,-1.9],[-19.0,-1.8],[-26.6,0],[-22.0,.2],[-16.2,0],[-14.0,-1.0],[-11.4,-.3]],'metal',true);
 poly(BK,SMV([[-13.2,.7],[-14.2,1.6],[-15.4,.9],[-14.4,0]]),'metal',true);
 poly(BK,SMV([[-17.8,.5],[-19.4,1.1],[-21.0,.4],[-19.2,0]]),'metal',true);
 seg(GH,-12.0,-.2,-27.0,0,.46,'metal',true);
 seg(GW,-20.0,-.1,-27.6,0,.28,'metal',true);
 /* 3. Удлинённая резная барочная втулка-шейка, переходящая в оправу ромба */
 poly(GD,SMV([[L-13.4,1.9],[L-10.4,3.2],[L-6.0,2.75],[L-1.8,3.9],[L+1.4,4.9],[L+1.4,0]]),'metal');
 poly(GM,SMV([[L-12.8,1.5],[L-10.2,2.6],[L-6.0,2.2],[L-2.0,3.25],[L+1.0,4.2],[L+1.0,0]]),'metal',true);
 poly(GL,[[L-12.4,-1.3],[L-10.0,-2.25],[L-6.0,-1.9],[L-2.0,-2.85],[L+.6,-3.6],[L+.6,-.6],[L-6.0,-.4],[L-10.0,-.7],[L-12.4,-.3]],'metal',true);
 for(const d of[-1,1]){
  seg(BK,L-10.2,d*2.0,L-6.2,d*.75,.48,'metal',true);
  seg(BK,L-6.0,d*1.85,L-2.0,d*1.05,.48,'metal',true);
  seg(GH,L-9.7,d*2.05,L-5.9,d*1.0,.34,'metal',true);
  seg(GH,L-5.5,d*1.95,L-1.8,d*1.3,.34,'metal',true)}
 poly(GH,SMV([[L-11.0,1.4],[L-10.0,3.05],[L-9.0,1.4]]),'metal',true);
 seg(GW,L-11.8,-.5,L-.8,-.7,.38,'metal',true);
 /* 4. Изящные тонкие расходящиеся лучи-иглы (солнечное сияние позади 4 сторон ромба) */
 const rays=(su,sd)=>{
  const list=su>0
   ?[[C+11.2,4.4,.85,C+23.8,9.8],[C+8.2,7.6,1.08,C+22.4,21.2],[C+5.4,10.0,.82,C+13.4,23.2]]
   :[[C-10.6,4.5,.85,C-21.8,9.4],[C-7.6,7.8,1.02,C-19.8,19.2],[C-4.8,10.2,.78,C-11.6,21.6]];
  for(const[u0,v0,w,u1,v1]of list){
   tri(GD,u0,sd*v0,w,u1,sd*v1);
   tri(GL,u0,sd*v0,w*.66,u1,sd*v1,true);
   tri(GW,u0,sd*(v0-.1),w*.3,u1,sd*v1,true)}};
 for(const su of[-1,1])for(const sd of[-1,1])rays(su,sd);
 /* 5. Ажурные барочные завитки-филигрань (кружевные С-дуги и волюты) СНАРУЖИ всех 4 граней ромба */
 const lace=(su,sd)=>{
  const uA=C+su*15.4,vA=0,uB=C,vB=sd*13.6;
  const du=uB-uA,dv=vB-vA,len=Math.hypot(du,dv),nu=dv/len*su*sd,nv=-du/len*su*sd;
  const pt=(t,n)=>[uA+du*t+nu*n,vA+dv*t+nv*n];
  const curls=[[0.23,1.8,2.3],[0.49,2.8,3.5],[0.75,1.8,2.3]];
  for(const[t0,h0,r0]of curls){
   const base=Array.from({length:11},(_,i)=>{const a=Math.PI*(.06+.88*i/10),s=-Math.cos(a)*r0,n=Math.sin(a)*h0*1.38+.85;return[...pt(t0+s/len,n),.78-.16*Math.abs(i-5)/5]});
   rib(GD,base.map(([u,v,w])=>[u,v,w+.28]));
   rib(GL,base.map(([u,v,w])=>[u,v,w*.76]),true);
   rib(GH,base.slice(2,9).map(([u,v,w])=>[u,v,w*.32]),true);
   /* завивающиеся внутрь крошечные волюты по краям каждой дуги */
   for(const q of[-1,1]){
    const[su0,sv0]=pt(t0+q*(r0*.82)/len,1.35),[su1,sv1]=pt(t0+q*(r0*.42)/len,h0*.62+.65);
    seg(GL,su0,sv0,su1,sv1,.52,'metal',true)}}
  /* узорный центральный гребешок-корона поверх средней С-дуги */
  const[c0u,c0v]=pt(.37,3.5),[c1u,c1v]=pt(.49,5.0),[c2u,c2v]=pt(.61,3.5);
  seg(GD,c0u,c0v,c1u,c1v,.82,'metal');seg(GD,c1u,c1v,c2u,c2v,.82,'metal');
  seg(GL,c0u,c0v,c1u,c1v,.48,'metal',true);seg(GL,c1u,c1v,c2u,c2v,.48,'metal',true);
  poly(GW,[[c1u-.45,c1v],[c1u,c1v-.45],[c1u+.45,c1v],[c1u,c1v+.45]],'metal',true)};
 for(const su of[-1,1])for(const sd of[-1,1])lace(su,sd);
 /* 6. Три резных шпиля-флёр-де-лис на вершинах ромба (длинный верхний и два боковых) */
 /* верхний главный шпиль */
 poly(GD,SMV([[C+13.8,2.6],[C+16.2,1.8],[C+21.2,1.45],[C+27.2,.9],[C+36.2,0]]),'metal');
 poly(GL,SMV([[C+14.4,1.9],[C+16.6,1.2],[C+21.4,.95],[C+27.2,.58],[C+35.6,0]]),'metal',true);
 seg(GH,C+14.6,-.25,C+35.6,0,.55,'metal',true);seg(GW,C+18.5,-.1,C+36.0,0,.28,'metal',true);
 for(const d of[-1,1]){
  const f1=[[C+17.2,d*1.0,.82],[C+18.6,d*4.8,.68],[C+21.0,d*5.4,.52],[C+22.0,d*3.4,.4],[C+20.2,d*2.0,.32]];
  const f2=[[C+23.2,d*.8,.68],[C+24.6,d*3.3,.52],[C+26.2,d*3.0,.38],[C+25.4,d*1.3,.3]];
  rib(GD,f1.map(([u,v,w])=>[u,v,w+.28]));rib(GL,f1,true);rib(GH,f1.slice(0,4).map(([u,v,w])=>[u,v,w*.36]),true);
  rib(GD,f2.map(([u,v,w])=>[u,v,w+.22]));rib(GL,f2,true);
  tri(GL,C+29.0,d*.25,.52,C+29.8,d*2.5,true);tri(GW,C+29.1,d*.25,.2,C+29.8,d*2.4,true)}
 /* левый и правый боковые шпили */
 for(const d of[-1,1]){
  poly(GD,[[C-2.4,d*12.0],[C-1.5,d*14.6],[C-1.1,d*20.0],[C-.55,d*25.0],[C,d*30.6],[C+.55,d*25.0],[C+1.1,d*20.0],[C+1.5,d*14.6],[C+2.4,d*12.0]],'metal');
  poly(GL,[[C-1.7,d*12.4],[C-1.0,d*15.0],[C-.72,d*20.0],[C-.32,d*25.0],[C,d*30.0],[C+.32,d*25.0],[C+.72,d*20.0],[C+1.0,d*15.0],[C+1.7,d*12.4]],'metal',true);
  seg(GH,C-.2,d*13.0,C,d*30.0,.5,'metal',true);seg(GW,C-.08,d*17.5,C,d*30.4,.26,'metal',true);
  for(const s of[-1,1]){
   const sf=[[C+s*.9,d*15.6,.76],[C+s*4.2,d*17.2,.6],[C+s*4.4,d*19.8,.44],[C+s*2.3,d*20.0,.34]];
   rib(GD,sf.map(([u,v,w])=>[u,v,w+.26]));rib(GL,sf,true);rib(GH,sf.slice(0,3).map(([u,v,w])=>[u,v,w*.34]),true);
   tri(GL,C+s*.25,d*23.0,.48,C+s*2.3,d*23.8,true);tri(GW,C+s*.25,d*23.0,.18,C+s*2.3,d*23.7,true)}}
 /* 7. Рельефная скошенная сквозная рама ромба (4 отдельные грани — центр остаётся прозрачным!) */
 const O=[[C-16.8,0],[C,14.6],[C+16.8,0],[C,-14.6]];
 const I=[[C-12.0,0],[C,10.2],[C+12.0,0],[C,-10.2]];
 const M=[[C-14.4,0],[C,12.4],[C+14.4,0],[C,-12.4]];
 for(let k=0;k<4;k++){const n=(k+1)%4,lit=k===1||k===2;
  poly(GD,[O[k],O[n],I[n],I[k]],'metal');
  poly(lit?GL:GM,[O[k],O[n],M[n],M[k]],'metal',true);
  poly(lit?GM:GD,[M[k],M[n],I[n],I[k]],'metal',true);
  seg(lit?GH:GL,M[k][0],M[k][1],M[n][0],M[n][1],.86,'metal',true);
  if(lit)seg(GW,M[k][0],M[k][1],M[n][0],M[n][1],.34,'metal',true);
  seg(BK,I[k][0],I[k][1],I[n][0],I[n][1],.56,'metal',true);
  seg(GL,I[k][0],I[k][1],I[n][0],I[n][1],.26,'metal',true)}
 /* 8. Фирменные плавные вилочные рога-ветви (лира), вырастающие из шейки внутрь ромба и обнимающие кристалл */
 for(const d of[-1,1]){
  const mainProng=MIR([[L-2.0,1.65,1.25],[L+2.4,2.45,1.35],[L+8.0,3.4,1.25],[C-2.8,5.0,1.1],[C+2.0,4.9,.9],[C+6.6,3.0,.62],[C+10.6,.7,.28]],d);
  const sideBranch=MIR([[C-10.2,2.6,.82],[C-7.2,6.2,.72],[C-3.4,8.6,.56],[C-.8,9.4,.3]],d);
  rib(GD,sideBranch.map(([u,v,w])=>[u,v,w+.3]));rib(GL,sideBranch,true);rib(GH,sideBranch.slice(0,3).map(([u,v,w])=>[u,v,w*.36]),true);
  rib(GD,mainProng.map(([u,v,w])=>[u,v,w+.34]));
  rib(GM,mainProng,true);
  rib(GL,mainProng.map(([u,v,w])=>[u,v,w*.66]),true);
  rib(d<0?GW:GH,mainProng.map(([u,v,w])=>[u,v-d*.18,w*.28]),true);
  seg(BK,L+1.0,d*1.8,C-3.0,d*4.4,.38,'metal',true)}
 /* тонкая готическая арка-остриё сверху над кристаллом */
 poly(GL,SMV([[C+12.4,.95],[C+8.8,.62],[C+6.4,.32],[C+5.4,0]]),'metal',true);
 seg(GW,C+12.0,0,C+5.8,0,.3,'metal',true);
 /* 9. Сияющий аквамариновый каплевидный кристалл в центре ромба */
 const gC=C+1.3;
 poly(GD,SMV([[gC-4.8,0],[gC-3.8,2.9],[gC-1.0,4.2],[gC+2.2,3.4],[gC+4.8,1.3],[gC+5.9,0]]),'metal');
 poly(GL,SMV([[gC-4.3,0],[gC-3.4,2.5],[gC-.9,3.7],[gC+2.0,3.0],[gC+4.3,1.1],[gC+5.3,0]]),'metal',true);
 poly(CD,SMV([[gC-3.6,0],[gC-2.8,2.0],[gC-.8,3.05],[gC+1.6,2.45],[gC+3.6,.9],[gC+4.5,0]]),'cloth',true);
 poly(CM,SMV([[gC-3.1,0],[gC-2.4,1.7],[gC-.7,2.6],[gC+1.4,2.05],[gC+3.1,.75],[gC+3.9,0]]),'cloth',true);
 poly(CB,[[gC-2.5,-.2],[gC-1.9,-1.45],[gC-.4,-2.2],[gC+1.2,-1.65],[gC+3.1,-.1],[gC+1.3,1.45],[gC-.5,1.85],[gC-2.0,1.05]],'cloth',true);
 poly(CL,[[gC-1.7,-.3],[gC-1.0,-1.35],[gC+.3,-1.55],[gC+2.0,-.25],[gC+.5,.85],[gC-1.0,.8]],'cloth',true);
 poly(CW,[[gC-.9,-.6],[gC-.1,-1.3],[gC+1.2,-.95],[gC+.3,-.2]],'cloth',true);
 seg(CW,gC+1.7,-.35,gC+2.9,-.05,.4,'cloth',true);
 /* 4 крошечные золотые лапки-крапаны и угловые жемчужные блики ромба */
 for(const[cu,cv]of[[gC-3.9,0],[gC+4.7,0],[gC-.6,-3.2],[gC-.6,3.2]])poly(GH,[[cu-.55,cv],[cu,cv-.55],[cu+.55,cv],[cu,cv+.55]],'metal',true);
 for(const[cu,cv]of M)poly(GW,[[cu-.7,cv],[cu,cv-.7],[cu+.7,cv],[cu,cv+.7]],'metal',true)}
/* ---- посох мага: «Сердце кометы» (Imperial Staff) ---- */
WFAM.s_staff=T=>drawImperialStaff(T);
/* ---- тотем шамана: «Дух предков-громовержца» (Imperial Staff) ---- */
WFAM.s_totem=T=>drawImperialStaff(T);
/* ---- жезл жреца: «Жезл серафима» (в стиле Arcana Mace: медно-розовое древко, рифлёная втулка, изогнутые рога и резное костяно-золотое навершие) ---- */
WFAM.s_wand=T=>{const{poly,seg,dot}=T,CP='#b25d54',CPH='#f4b6ac',CPD='#5c2420',PW='#887a86',PWH='#f0e8ee',PWD='#443a44',GD='#6d4a26',GM='#ba8b50',GL='#ebd09b',GH='#fff5da',GW='#ffffff',AM='#d44d1e',AMH='#ffa652',AMD='#581608';
 /* тонкое медно-розовое древко */
 seg(CP,-12,0,12,0,2.5,'metal');seg(CPH,-11,-.65,11.5,-.65,.85,'metal',true);seg(CPD,-11,.85,11.5,.85,.6,'metal',true);
 /* шипастое костяно-золотое навершие рукояти (поммель) */
 poly(GL,[[-8.5,-1.8],[-11.5,-3.2],[-14.5,-1.9],[-18.2,0],[-14.5,1.9],[-11.5,3.2],[-8.5,1.8]],'metal');
 for(const d of[-1,1]){
  poly(GL,[[-9.4,d*1.6],[-12.6,d*5.6],[-12,d*2.4],[-15.6,d*4.8],[-14,d*1.5]],'metal');
  poly(GH,[[-10.4,d*1.9],[-12.4,d*4.9],[-12.1,d*2.3],[-14.8,d*4.1],[-13.7,d*1.4]],'metal',true)}
 poly(GW,[[-11.5,-.6],[-17.4,0],[-11.5,.5]],'metal',true);
 poly(GM,sym([[-9.2,2.5],[-7.2,2.5],[-6.8,0]]),'metal');poly(GH,[[-8.9,-2.1],[-7.6,-2.1],[-7.6,0],[-8.9,0]],'metal',true);
 /* удлинённая рифлёная втулка светлого чернёного серебра со скосами */
 poly(PW,sym([[9.8,1.9],[12,2.5],[17.5,3.2],[23,4],[25.8,3],[24.4,0]]),'metal');
 poly(PWH,[[10.6,-1.6],[17.5,-2.7],[22.8,-3.5],[24.8,-2.3],[22.5,-2.2],[17.2,-1.6],[10.8,-.7]],'metal',true);
 seg(PWD,12,1.1,22.5,1.8,.85,'metal',true);seg(PWD,12,0,23,0,.7,'metal',true);seg(GW,12.5,-1.6,22.4,-2.7,.45,'metal',true);
 poly(GM,sym([[9,2.6],[10.8,2.7],[11.2,0]]),'metal');poly(GH,[[9.4,-2.2],[10.5,-2.2],[10.5,0],[9.4,0]],'metal',true);
 /* симметричные резные крылья-пламя (с широкими просветами) и изогнутые назад клыки гарды */
 for(const d of[-1,1]){
  /* ажурный зубчатый гребень с 3 длинными заострёнными шипами вперёд и боковым клыком */
  poly(GM,[[25.2,d*2.4],[28.2,d*8.4],[27.6,d*11.4],[31.2,d*9.2],[34.2,d*10.4],[42.8,d*16.2],[37.4,d*9.2],[40.6,d*9.6],[51.2,d*12.4],[41.8,d*6.2],[45.6,d*5.8],[55.2,d*5.2],[44.2,d*2.8],[36.2,d*2.6],[30,d*2.2]],'metal');
  poly(GL,[[26.4,d*2.8],[29,d*7.8],[28.4,d*10.4],[31.6,d*8.2],[34.8,d*9.4],[41.6,d*15],[36.6,d*8],[40.2,d*8.5],[49.8,d*11.5],[41,d*5.4],[44.8,d*5.1],[53.8,d*4.7],[43.4,d*2.6],[35.6,d*2.5],[30.4,d*2.2]],'metal',true);
  /* яркие костяные блики по внешней режущей кромке каждого шипа */
  poly(GH,[[28.6,d*6.2],[34.8,d*9],[41.8,d*15.2],[38.2,d*10.6],[31.6,d*7.2]],'metal',true);
  poly(GH,[[34.2,d*5.2],[40.6,d*8],[50,d*11.6],[44.2,d*8],[36.8,d*5.2]],'metal',true);
  poly(GH,[[39.8,d*3.4],[45.6,d*4.8],[54.2,d*4.9],[47.2,d*4],[41.4,d*3.1]],'metal',true);
  /* выразительные тёмные прорези у основания лепестков */
  poly(GD,[[29.8,d*4.2],[33.2,d*6.6],[35.6,d*5.2],[32.2,d*3.4]],'metal',true);
  poly(GD,[[35.6,d*4.2],[39.2,d*6.4],[40.8,d*5],[37.2,d*3.6]],'metal',true);
  /* тонкий изогнутый назад рог-дуга, охватывающий рифлёную втулку */
  poly(GL,[[24.8,d*2.6],[28.2,d*6.8],[27.4,d*11.4],[23.8,d*13.8],[17.8,d*13.6],[22.8,d*12],[25.4,d*9.4],[25.4,d*5.8],[23.2,d*3]],'metal');
  poly(GH,[[24.8,d*3.2],[27.4,d*7],[26.6,d*10.8],[23.4,d*13],[19,d*13.2],[23,d*11.8],[25.4,d*9.4],[25.6,d*6],[23.6,d*3.2]],'metal',true);
  seg(GW,27,d*8.4,23.2,d*13,.5,'metal',true)}
 /* центральное копьевидное лезвие-стержень с янтарно-багровыми вставками */
 poly(GL,sym([[22.8,2.2],[25.8,3.4],[29,3.9],[33.6,5],[39.4,4.4],[46,3.6],[52.4,2.2],[56.4,1],[59.2,0]]),'metal');
 poly(GH,[[23.8,-1.8],[29,-3.3],[33.6,-4.3],[39.4,-3.8],[46,-3.1],[52.2,-1.8],[58.4,0],[52,-1],[45.6,-2],[39.2,-2.6],[33.4,-3.1],[28.8,-2.2]],'metal',true);
 poly(GM,[[24.4,1.6],[29.2,2.9],[33.8,3.9],[39.6,3.4],[46,2.8],[52.2,1.6],[58,0],[52,.9],[45.6,1.8],[39.2,2.3],[33.4,2.8],[28.8,2]],'metal',true);
 /* орнаментальная корона-застёжка на стыке втулки */
 poly(GH,sym([[22,2.8],[25.2,4.5],[28.4,2.9],[26,1.1],[23.2,1.3]]),'metal');
 poly(AMD,sym([[23.6,.8],[25.8,1.5],[27.6,0]]),'metal',true);dot(AMH,25.5,-.2,1,1);
 /* главная янтарно-багровая вставка (маркиз) */
 poly(AMD,sym([[28.2,0],[31,2.4],[34.4,2.7],[38.2,1.7],[40.4,0]]),'metal');
 poly(AM,sym([[29,0],[31.4,1.8],[34.4,2.05],[37.6,1.25],[39.4,0]]),'metal',true);
 poly(AMH,sym([[30.2,0],[32.2,1.1],[34.6,1.15],[36.6,.6],[37.6,0]]),'metal',true);
 poly(GW,[[31.6,-.6],[33.8,-.9],[34.4,-.2],[32.4,0]],'metal',true);
 /* перемычка-филигрань между вставками */
 poly(GH,sym([[39.4,1.9],[41.2,2.9],[43,1.7],[41.2,.3]]),'metal',true);poly(GD,sym([[40.2,1],[41.2,1.6],[42.2,1],[41.2,.2]]),'metal',true);
 /* передняя узорная багрово-янтарная панель и сияющее остриё */
 poly(AMD,sym([[42.4,0],[45.2,1.85],[49.8,1.4],[53.6,.45],[54.8,0]]),'metal');
 poly(AM,sym([[43.2,0],[45.4,1.25],[49.2,.9],[52.4,.25],[53.4,0]]),'metal',true);
 for(const u of[45,47.8,50.2])poly(GH,[[u-.75,0],[u,.85],[u+.75,0],[u,-.85]],'metal',true);
 poly(GW,[[51.8,-.85],[58.6,0],[53.4,.35]],'metal',true)};
/* ---- лук S-ранга: в стиле Draconic Bow (двойной рекурсивный изгиб, коралловая драконья чешуя, рифлёные стальные манжеты и клинки, мощные изогнутые рога, клыки и пылающее янтарное око) ---- */
WFAM.s_bow=T=>{const{poly,seg}=T;
 const BK='#110f16',ST='#22202c',SM='#3e3d4f',SL='#72738a',SV='#b4b8cc',SW='#eceefa';
 const CD='#4a1210',CR='#8e2620',CO='#d65b44',CL='#f29272',CH='#ffd0b6';
 const HD='#321f0e',HB='#6e4920',HM='#b2883e',HL='#e6ce90',HW='#fff8df';
 const ED='#460606',ER='#b81a12',EO='#ff680e',EY='#ffd826',EW='#fffab8';
 const MIR=(pts,d)=>d>0?pts:pts.map(([u,v])=>[-u,v]);
 const SMY=half=>[...half,...half.slice().reverse().map(([u,v])=>[-u,v])];
 const fang=(d,u0,v0,w,um,vm,ut,vt)=>{
  poly(HD,MIR([[u0-w,v0],[um-w*.46,vm],[ut,vt],[um+w*.46,vm],[u0+w,v0]],d),'metal');
  poly(HM,MIR([[u0-w*.72,v0-.2],[um-w*.26,vm],[ut,vt],[um+w*.28,vm],[u0+w*.48,v0-.2]],d),'metal',true);
  poly(HL,MIR([[u0-w*.42,v0-.6],[um-w*.08,vm],[ut,vt],[um+w*.14,vm],[u0+w*.08,v0-.6]],d),'metal',true);
  seg(HW,d*(u0-w*.12),v0-1.1,d*ut,vt,.34,'metal',true)};
 /* 1. Тонкая туго натянутая светлая тетива */
 seg('#e6dfd0',-44.6,-1.0,0,-4.4,.62,'cloth',true);
 seg('#e6dfd0',0,-4.4,44.6,-1.0,.62,'cloth',true);
 for(const d of[-1,1]){
  const M=pts=>MIR(pts,d);
  /* 2. Изогнутые костяно-золотые клыки/когти на внутренней (со стороны тетивы) грани */
  fang(d,9.2,.6,1.7,9.6,-4.8,10.6,-10.0);
  fang(d,13.0,1.2,1.25,13.8,-2.8,15.0,-6.8);
  poly(CR,M([[7.8,1.8],[10.8,2.0],[10.5,-.4],[8.0,-.6]]),'metal',true);
  poly(CR,M([[11.7,2.0],[14.4,2.2],[14.1,.2],[11.9,.0]]),'metal',true);
  poly(CO,M([[8.4,1.3],[10.2,1.4],[10.0,.2],[8.6,.1]]),'metal',true);
  /* 3 острых ступенчатых когтя-шипа вдоль нижней кромки стального клинкового наконечника */
  fang(d,31.2,5.6,1.3,33.4,1.4,35.6,-2.4);
  fang(d,35.4,3.4,1.05,37.8,.2,39.8,-2.6);
  fang(d,39.2,1.4,.8,41.2,-.8,42.8,-2.8);
  /* 3. Длинный узкий клинковый наконечник из тёмной рифлёной стали с зазубренным обухом */
  poly(ST,M([[27.4,5.4],[30.6,10.2],[35.2,7.8],[34.7,8.7],[39.8,5.0],[39.4,5.7],[44.2,1.6],[47.4,-1.8],[42.8,.2],[37.2,2.4],[31.8,4.0]]),'metal');
  poly(SM,M([[28.6,6.4],[31.0,9.5],[39.4,4.6],[46.6,-1.2],[40.0,3.2],[32.8,6.0]]),'metal',true);
  seg(SL,d*29.8,7.2,d*46.0,-1.0,.95,'metal',true);
  seg(SV,d*31.2,9.0,d*46.8,-1.5,.6,'metal',true);
  seg(SW,d*35.2,6.8,d*47.2,-1.65,.32,'metal',true);
  for(let i=0;i<6;i++){
   const u=31.2+i*2.55,v=8.8-i*1.7;
   seg(BK,d*(u-.5),v-.4,d*(u+1.4),v-2.1,.45,'metal',true);
   seg(SV,d*(u-.1),v-.2,d*(u+1.3),v-1.3,.3,'metal',true)}
  /* 4. Среднее плечо: органичная двухрядная коралловая драконья чешуя + 2 острых передних гребня */
  poly(CD,M([[13.8,1.8],[14.8,8.6],[19.0,9.8],[17.6,14.2],[22.6,10.6],[25.8,11.2],[29.4,15.8],[33.4,9.2],[30.6,5.4],[24.6,3.8],[18.6,2.0]]),'metal');
  /* два выразительных передних спинных плавника-гребня */
  poly(CR,M([[18.2,9.4],[17.8,13.8],[22.0,10.3],[20.0,8.6]]),'metal',true);
  poly(CO,M([[18.4,9.8],[18.0,13.4],[20.9,10.4],[19.6,9.2]]),'metal',true);
  poly(CL,M([[18.5,10.2],[18.1,13.2],[19.8,10.6]]),'metal',true);
  seg(CH,d*18.4,10.5,d*18.0,13.4,.36,'metal',true);
  poly(CR,M([[25.4,10.6],[29.2,15.4],[32.8,9.3],[28.6,8.4]]),'metal',true);
  poly(CO,M([[26.0,10.9],[29.2,15.0],[31.6,9.8],[28.6,9.2]]),'metal',true);
  poly(CL,M([[26.6,11.2],[29.2,14.8],[30.4,10.8]]),'metal',true);
  seg(CH,d*27.0,11.6,d*29.3,15.0,.4,'metal',true);
  /* нижний ряд тёмно-коралловых перекрывающихся остроконечных чешуек */
  for(let i=0;i<6;i++){
   const u=15.6+i*2.75,v=4.6+i*.68;
   poly(CR,M([[u-1.9,v-1.2],[u+.4,v-2.2],[u+2.4,v+.1],[u+.4,v+1.4],[u-1.6,v+.6]]),'metal',true);
   poly(CO,M([[u-1.1,v-.6],[u+.5,v-1.4],[u+1.9,v+.1],[u+.2,v+.9]]),'metal',true);
   seg(BK,d*(u-1.6),v-1.1,d*(u+.6),v-1.9,.42,'metal',true)}
  /* верхний ряд ярких заострённых кораллово-персиковых чешуй-лепестков */
  for(let i=0;i<6;i++){
   const u=16.2+i*2.75,v=6.8+i*.64;
   poly(CD,M([[u-2.1,v-1.4],[u+.6,v-1.8],[u+2.7,v+.6],[u+.2,v+2.3],[u-2.0,v+1.0]]),'metal',true);
   poly(CO,M([[u-1.6,v-1.0],[u+.5,v-1.4],[u+2.3,v+.5],[u+.1,v+1.8],[u-1.5,v+.8]]),'metal',true);
   poly(i%2?CH:CL,M([[u-.8,v-.2],[u+.8,v-.5],[u+2.0,v+.5],[u,v+1.5],[u-1.0,v+.6]]),'metal',true);
   seg(CH,d*(u-.4),v+.8,d*(u+1.8),v+.5,.3,'metal',true)}
  /* острый коралловый воротник на стыке со стальным клинком */
  poly(CO,M([[29.0,6.2],[33.2,8.0],[34.8,6.4],[30.8,4.8]]),'metal',true);
  poly(CL,M([[29.8,6.3],[33.0,7.7],[34.1,6.5],[31.2,5.4]]),'metal',true);
  /* 5. Широкая рифлёная тёмно-стальная веерная манжета-юбка у рукояти */
  poly(ST,M([[5.0,.4],[6.6,9.2],[12.8,9.6],[16.4,8.2],[15.6,1.6],[13.8,.0],[12.0,1.2],[10.0,-.8],[8.0,.8],[6.2,-.6]]),'metal');
  poly(SM,M([[6.0,1.8],[7.2,8.4],[12.4,8.8],[15.0,7.4],[14.6,2.2],[12.2,1.6],[10.0,.2],[8.0,1.4]]),'metal',true);
  for(const[u1,u2]of[[7.4,7.0],[9.4,9.8],[11.6,12.2],[13.6,14.4]]){
   seg(BK,d*u1,8.2,d*u2,.4,.55,'metal',true);
   seg(SL,d*(u1+.45),8.0,d*(u2+.45),1.0,.52,'metal',true);
   seg(SV,d*(u1+.62),5.8,d*(u2+.62),2.0,.32,'metal',true)}
  /* коралловая розетка-наплечник под основанием рога */
  poly(CD,M([[4.4,6.4],[8.2,11.2],[13.2,10.2],[12.8,6.6],[7.8,5.2]]),'metal',true);
  poly(CO,M([[5.2,6.8],[8.4,10.5],[12.4,9.6],[11.8,7.0],[8.0,5.8]]),'metal',true);
  poly(CL,M([[6.2,7.4],[8.6,9.9],[11.2,9.2],[10.0,7.4]]),'metal',true);
  /* 6. Два массивных изогнутых драконьих рога (расходятся у основания и хищно загибаются вперёд, как на референсе) */
  const hOut=[[4.6,8.0],[7.2,12.2],[9.2,16.2],[9.6,20.0],[9.2,23.2],[11.8,19.4],[12.8,15.0],[11.6,10.8],[9.6,7.4]];
  poly(HD,M(hOut),'metal');
  poly(HB,M([[5.2,8.4],[7.6,12.4],[9.5,16.2],[9.8,19.8],[9.4,22.8],[11.4,19.2],[12.2,15.0],[11.0,11.0],[9.0,7.8]]),'metal',true);
  poly(HM,M([[5.8,9.0],[8.0,12.8],[9.7,16.4],[9.9,19.8],[9.5,22.4],[11.0,19.0],[11.5,15.2],[10.3,11.4],[8.4,8.6]]),'metal',true);
  poly(HL,M([[6.4,9.8],[8.4,13.4],[9.9,16.8],[10.0,20.0],[9.6,22.0],[10.5,19.0],[10.8,15.4],[9.6,11.8],[7.8,9.4]]),'metal',true);
  seg(HW,d*7.2,10.8,d*9.8,16.8,.48,'metal',true);
  seg(HW,d*9.8,16.8,d*9.5,22.2,.38,'metal',true);
  for(const vv of[9.2,10.8,12.4,14.0])seg(HD,d*(5.4+(vv-8)*.62),vv,d*(9.6+(vv-8)*.38),vv-.6,.42,'metal',true);
  /* зубцы коралловой короны, сжимающие корень рога */
  poly(CR,M([[4.6,7.4],[6.4,11.4],[8.2,8.6],[9.8,11.0],[10.6,7.4]]),'metal',true);
  poly(CO,M([[5.0,7.6],[6.5,10.8],[8.0,8.6],[9.5,10.4],[10.0,7.6]]),'metal',true);
  poly(CL,M([[5.6,7.8],[6.6,10.2],[7.4,8.4]]),'metal',true)}
 /* 7. Центральная рукоять: острогранный рифлёный серебряный щиток-челюсть (со стороны тетивы) и драконья маска с оком */
 poly(ST,SMY([[0,-3.0],[2.0,-1.4],[4.2,-1.8],[6.4,.6],[6.8,3.6],[4.8,6.0],[0,4.8]]),'metal');
 poly(SL,SMY([[0,-2.3],[1.9,-.9],[3.8,-1.2],[5.7,1.0],[6.0,3.4],[4.2,5.2],[0,4.2]]),'metal',true);
 poly(SV,SMY([[0,-1.9],[1.6,-.6],[3.2,-.8],[4.8,1.1],[5.0,3.2],[3.4,4.4],[0,3.7]]),'metal',true);
 poly(SW,SMY([[0,-1.5],[1.1,-.4],[1.8,2.2],[0,3.2]]),'metal',true);
 seg(BK,0,-2.4,0,4.2,.52,'metal',true);
 for(const d of[-1,1]){
  seg(SM,d*2.0,-.9,d*3.4,3.8,.48,'metal',true);
  seg(SW,d*2.5,-.7,d*3.8,3.2,.32,'metal',true);
  seg(SM,d*3.9,-1.0,d*5.2,3.0,.42,'metal',true)}
 /* передняя бронированная драконья маска-гребень из тёмной стали и серебра */
 poly(BK,SMY([[0,3.0],[5.6,4.4],[7.2,8.8],[4.6,13.4],[0,15.4]]),'metal');
 poly(ST,SMY([[0,3.6],[4.9,4.8],[6.4,8.8],[4.0,12.8],[0,14.6]]),'metal',true);
 poly(SM,SMY([[0,4.2],[4.0,5.2],[5.2,8.8],[3.2,12.0],[0,13.6]]),'metal',true);
 for(const d of[-1,1]){
  poly(SV,MIR([[3.0,4.6],[5.2,5.8],[5.8,8.8],[3.8,12.2],[3.0,11.2],[4.4,8.8],[3.8,6.2]],d),'metal',true);
  seg(SW,d*5.0,6.0,d*4.0,11.8,.38,'metal',true)}
 /* кораллово-багровая резная оправа драконьего ока */
 poly(CD,SMY([[0,3.8],[3.6,6.6],[3.4,10.2],[0,13.2]]),'metal',true);
 poly(CR,SMY([[0,4.4],[3.1,6.8],[2.9,10.0],[0,12.6]]),'metal',true);
 poly(CO,SMY([[0,5.0],[2.5,7.0],[2.3,9.8],[0,12.0]]),'metal',true);
 for(const d of[-1,1]){seg(CL,0,5.0,d*2.4,7.0,.36,'metal',true);seg(CL,d*2.2,9.8,0,12.0,.36,'metal',true)}
 /* пылающее золотисто-янтарное драконье око с вертикальным зрачком-щёлкой */
 poly(ED,SMY([[0,5.4],[2.2,8.0],[2.0,9.6],[0,11.6]]),'cloth',true);
 poly(ER,SMY([[0,5.8],[1.85,8.0],[1.65,9.4],[0,11.2]]),'cloth',true);
 poly(EO,SMY([[0,6.2],[1.5,8.1],[1.3,9.3],[0,10.8]]),'cloth',true);
 poly(EY,SMY([[0,6.8],[1.15,8.2],[1.0,9.1],[0,10.2]]),'cloth',true);
 poly(EW,SMY([[0,7.3],[.76,8.2],[.62,8.9],[0,9.6]]),'cloth',true);
 poly(BK,SMY([[0,6.6],[.38,8.4],[0,10.4]]),'cloth',true);
 poly(SW,[[-.68,9.0],[-.26,9.5],[-.16,9.0],[-.52,8.6]],'cloth',true);
 poly(SV,SMY([[0,12.4],[.95,13.4],[0,15.0]]),'metal',true);
 seg(SW,0,12.8,0,14.9,.34,'metal',true)};
/* ---- щиты S-ранга: большой готический щит в стиле Nephilim Lord (тёмный обсидиан, массивные ажурные шипастые крылья, тонкий серебряный орнамент, багровый клин и око) ---- */
function drawShieldS(A,it,x,y,opt){
 const sc=opt?opt.sc||1:1.22,sx=opt?opt.sx||1:1,ang=opt?opt.ang||0:0,edge=opt?opt.edge||0:0;
 const cs=Math.cos(ang),sn=Math.sin(ang);
 const P=(u,v,du=0,dv=0)=>{const uu=(u*sx+du)*sc,vv=(v+dv)*sc;return[x+uu*cs-vv*sn,y+uu*sn+vv*cs]};
 const M=pts=>pts.map(p=>P(p[0],p[1]));
 const MO=(pts,du,dv)=>pts.map(p=>P(p[0],p[1],du,dv));
 const SM=half=>[...half,...half.slice().reverse().map(([u,v])=>[-u,v])];
 const MIR=(pts,d)=>d>0?pts:pts.map(([u,v])=>[-u,v]);
 const L=(c,f,fl=false,mat='metal')=>A.layer(c,f,fl,mat);
 const seg=(a,u1,v1,u2,v2,t,v=1)=>a.line(...P(u1,v1),...P(u2,v2),t*sc,v);
 const tap=(a,u1,v1,w1,u2,v2,w2,v=1)=>a.taper(...P(u1,v1),w1*sc,...P(u2,v2),w2*sc,v);
 const crv=(a,pts,t,v=1)=>{for(let i=0;i<pts.length-1;i++)seg(a,pts[i][0],pts[i][1],pts[i+1][0],pts[i+1][1],t,v)};
 const BK='#100f16',OB='#191822',DK='#262532',DM='#383746',GM='#58596c',SL='#868ca4',SH='#bcc4da',SW='#e6ecfc';
 const RD='#420a13',RM='#7e1422',RH='#c42432',RW='#ff6e68',MR='#251118';
 /* вытянутый готический силуэт капли с широкой трёхзубой короной и острым клиновидным низом */
 const K_OUT=SM([[0,-29.2],[4.6,-25.0],[11.8,-27.2],[15.2,-20.2],[15.8,-8.8],[13.8,1.8],[9.8,12.6],[5.0,23.2],[0,33.6]]);
 const K_IN=SM([[0,-24.6],[4.4,-22.0],[9.8,-23.0],[12.5,-17.8],[13.0,-8.2],[11.2,1.2],[7.8,11.2],[3.8,20.8],[0,30.0]]);
 /* сквозное верхнее окно вокруг ока и пара ажурных прорезей у нижнего острия */
 const H_TOP=SM([[0,-22.4],[8.2,-21.2],[10.8,-16.8],[10.0,-10.8],[5.4,-8.4],[0,-7.8]]);
 const H_BOT=[[1.3,17.4],[6.3,16.5],[4.4,22.8],[.9,28.4]];
 /* 1. Массивные фланговые готические шипастые крылья-ореол (как в Nephilim Lord) */
 for(const d of[-1,1]){
  const W=pts=>M(MIR(pts,d));
  const wingOuter=[
   [10.2,-21.8],[15.6,-21.4],[22.4,-26.6],[20.4,-17.8],
   [24.0,-15.6],[30.0,-11.0],[22.8,-7.4],
   [24.2,-2.2],[26.8,4.6],[19.6,2.0],
   [18.8,7.4],[18.6,13.6],[13.0,7.8],[10.8,2.0],[12.0,-15.0]];
  /* 3 чистых крупных сквозных готических окна между основным щитом и дугой шипов */
  const wh1=[[14.8,-18.6],[19.0,-20.0],[18.6,-13.2],[15.2,-12.2]];
  const wh2=[[15.0,-9.8],[21.2,-10.0],[19.8,-1.8],[13.8,-2.4]];
  const wh3=[[13.0,.0],[17.8,2.8],[15.8,7.8],[12.0,4.2]];
  L(BK,a=>{a.poly(W(wingOuter));a.poly(W(wh1),0);a.poly(W(wh2),0);a.poly(W(wh3),0)},true);
  L(DM,a=>{
   a.poly(W([[11,-21.2],[15.8,-20.6],[21.8,-25.8],[19.8,-17.6],[23.2,-15.2],[29.0,-11.0],[22.0,-7.4],[23.4,-2.4],[25.9,4.0],[19.0,1.6],[18.1,7.0],[17.9,12.6],[13.2,7.4],[11.2,2.0],[12.2,-14.8]]));
   a.poly(W(wh1),0);a.poly(W(wh2),0);a.poly(W(wh3),0)},false,'metal');
  /* чёткие продольные рёбра жёсткости на каждом массивном шипе */
  L(GM,a=>{
   tap(a,d*14.6,-19.8,1.8,d*21.8,-25.6,.35);
   tap(a,d*16.0,-11.0,2.2,d*29.0,-11.0,.35);
   tap(a,d*14.8,-2.2,1.9,d*25.9,4.0,.35);
   tap(a,d*12.8,5.4,1.6,d*18.0,12.6,.3);
   crv(a,MIR([[18.8,-18.0],[21.8,-14.2],[21.6,-7.6],[20.6,-.4],[17.8,5.8]],d),1.5)},true);
  L(SH,a=>{
   seg(a,d*16.2,-20.8,d*22.0,-26.0,.55);
   seg(a,d*18.4,-11.0,d*29.3,-11.0,.6);
   seg(a,d*17.2,-1.2,d*26.2,4.2,.55);
   seg(a,d*14.4,7.0,d*18.2,12.8,.45);
   crv(a,MIR([[19.2,-17.6],[22.0,-14.0],[21.8,-7.6]],d),.5)},true)}
 /* 2. Тёмная боковая грань толщины щита в 3/4 проекциях (со сквозными прорезями) */
 const cutHoles=a=>{a.poly(M(H_TOP),0);for(const d of[-1,1])a.poly(M(MIR(H_BOT,d)),0)};
 if(edge){L(BK,a=>{a.poly(MO(K_OUT,edge,1.2));a.poly(MO(H_TOP,edge,1.2),0)},true)}
 /* 3. Тяжёлая тёмно-стальная рама и глубокое обсидианово-чёрное полотно */
 L(DK,a=>{a.poly(M(K_OUT));cutHoles(a)},false,'metal');
 /* селективные грани фаски только по короне и верхним плечам */
 L(GM,a=>{
  for(const d of[-1,1]){
   crv(a,MIR([[0,-28.0],[4.6,-24.0],[11.2,-26.0],[14.2,-19.6],[14.8,-8.6]],d),1.15);
   crv(a,MIR([[14.8,-8.6],[12.9,1.6],[9.1,12.2],[4.6,22.4],[0,32.2]],d),.85)}},true);
 L(OB,a=>{a.poly(M(K_IN));cutHoles(a)},true,'cloth');
 /* лёгкий тёмный глянец на верхних плечах и глубокие тени по краям */
 for(const d of[-1,1]){
  L(BK,a=>a.poly(M(MIR([[1.0,-7.4],[12.2,-9.8],[12.6,-6.2],[9.4,-1.0],[3.0,-.2]],d))),true,'cloth');
  /* тёмно-багровые вогнутые чешуйчатые ниши вокруг нижнего багрового клина */
  const bays=[
   [[4.6,2.2],[10.4,-.2],[11.4,3.8],[9.6,7.0],[4.2,6.4]],
   [[4.0,7.2],[9.4,7.6],[8.4,11.0],[6.8,12.8],[3.0,11.4]],
   [[2.8,12.0],[6.8,13.2],[5.8,15.8],[2.0,16.4]]];
  L(MR,a=>{for(const b of bays)a.poly(M(MIR(b,d)))},true,'cloth');
  L(BK,a=>{for(const b of bays)a.poly(M(MIR([b[0],b[1],[b[1][0]*.88,b[1][1]+1.6],[b[0][0]+1.0,b[0][1]+2.2]],d)))},true,'cloth');
  /* тонкий изящный серебряный готический орнамент: плавная верхняя крыловидная дуга и ниспадающие фестоны */
  const swirls=[
   /* верхняя дуга-бровь под окном ока, спускающаяся к боковому краю */
   [[.8,-7.8],[5.4,-8.2],[9.8,-10.6],[12.4,-7.8],[11.8,-3.6],[8.6,-1.6],[5.6,-3.8]],
   /* изящный вертикальный завихряющийся завиток на гладкой обсидиановой пластине */
   [[4.8,-7.6],[6.8,-4.8],[5.0,-1.2],[3.0,.2]],
   /* 4 ниспадающие чешуйчатые дуги, изгибающиеся вниз к острию */
   [[4.4,2.0],[8.2,-.6],[11.2,1.6],[10.4,5.4]],
   [[4.0,6.2],[7.4,4.2],[9.8,6.6],[8.8,10.0]],
   [[3.2,10.4],[6.0,9.0],[8.0,11.4],[6.8,14.2]],
   [[2.0,14.6],[4.4,13.8],[6.0,16.0]]];
  L(SL,a=>{for(const s of swirls)crv(a,MIR(s,d),.78)},true);
  L(SH,a=>{for(const s of swirls)crv(a,MIR(s.slice(0,3),d),.42)},true);
  /* тонкая серебряная кайма вдоль внутреннего края рамы */
  L(GM,a=>crv(a,MIR([[12.2,-17.4],[12.7,-8.2],[10.9,1.2],[7.5,11.2],[3.6,20.8],[0,30.0]],d),.72),true);
  /* тонкие ветвящиеся серебряные жилы в нижнем сквозном окне у острия */
  L(SL,a=>{
   seg(a,d*1.4,18.8,d*5.2,19.4,.65);
   seg(a,d*1.2,22.2,d*3.9,23.2,.6)},true)}
 /* 4. Центральный серебряный хребет и вытянутый глубоко-багровый клин */
 L(GM,a=>{tap(a,0,-8.8,2.6,0,1.4,3.4);tap(a,0,19.0,1.8,0,31.6,.7)},true);
 L(SH,a=>{tap(a,0,-8.4,1.2,0,1.2,1.6);seg(a,0,19.4,0,32.0,.55)},true);
 const CR_R=SM([[0,-.2],[4.6,2.2],[3.8,9.2],[2.1,17.0],[0,23.4]]);
 const CR_O=SM([[0,.7],[3.8,2.8],[3.1,9.0],[1.6,16.2],[0,22.0]]);
 const CR_I=SM([[0,2.2],[2.5,3.8],[1.9,8.8],[.9,14.8],[0,19.6]]);
 L(SL,a=>a.poly(M(CR_R)),true);
 L(RD,a=>a.poly(M(CR_O)),true,'cloth');
 L(RM,a=>a.poly(M(CR_I)),true,'cloth');
 L(RH,a=>a.poly(M(SM([[0,4.0],[1.2,5.6],[.9,9.6],[.35,14.0],[0,17.2]]))),true,'cloth');
 L(RD,a=>{for(const vv of[5.4,8.6,11.8,14.8])seg(a,-1.6,vv,1.6,vv,.45)},true,'cloth');
 /* 5. Три пары тонких серебряных жил и пылающее багровое око в открытом верхнем окне */
 for(const d of[-1,1]){
  L(SL,a=>{
   seg(a,d*1.6,-18.8,d*3.8,-23.4,.85);
   seg(a,d*4.2,-14.4,d*12.2,-15.4,.9);
   seg(a,d*3.2,-10.8,d*9.8,-9.2,.8)},true);
  L(SH,a=>{seg(a,d*4.2,-14.6,d*12.0,-15.6,.42);seg(a,d*1.6,-19.0,d*3.8,-23.5,.4)},true)}
 const EYE_O=SM([[0,-19.8],[4.4,-14.6],[3.5,-10.6],[0,-7.8]]);
 const EYE_M=SM([[0,-18.2],[3.3,-14.4],[2.6,-11.3],[0,-9.2]]);
 L(SL,a=>a.poly(M(EYE_O)),false,'metal');
 L(SH,a=>{for(const d of[-1,1])crv(a,MIR([[0,-19.2],[4.0,-14.5],[3.2,-10.9]],d),.5)},true);
 L(RD,a=>a.poly(M(EYE_M)),true,'cloth');
 L(RM,a=>a.poly(M(SM([[0,-17.0],[2.5,-14.2],[1.9,-12.0],[0,-10.4]]))),true,'cloth');
 L(RH,a=>a.ell(...P(0,-14.1),1.85*sc*sx,2.05*sc),true,'cloth');
 /* чёткое светлое кольцо радужки и узкий тёмный вертикальный зрачок */
 L(SW,a=>{a.ell(...P(0,-14.1),1.55*sc*sx,1.7*sc);a.ell(...P(0,-14.1),1.05*sc*sx,1.2*sc,0)},true);
 L(BK,a=>a.poly(M([[0,-15.6],[.72,-14.1],[0,-12.5],[-.72,-14.1]])),true);
 L(RW,a=>a.ell(...P(-.5,-14.8),.35*sc,.35*sc),true);
 /* острые металлические блики на зубцах короны и нижнем острие */
 L(SH,a=>{
  for(const d of[-1,1]){seg(a,d*1.4,-27.4,0,-29.0,.55);seg(a,d*8.2,-25.4,d*11.6,-26.9,.6);seg(a,d*11.8,-26.6,d*13.8,-22.2,.5)}
  seg(a,0,29.6,0,33.2,.65)},true)}
/* ===== КЛАССЫ И УМЕНИЯ ===== */
/* weapon/armor/helm: какие семейства носит класс; grow: характеристики за уровень; magic: бьёт маг. атакой */
const CLASSES={
 barb:{name:'Варвар',role:'Танк / мили ДД',col:'#a8402c',desc:'Два топора или молота. Много здоровья и урон по площади.',weapon:['axe','hammer'],armor:['plate'],helm:['helm'],dual:1,range:26,cd:.85,grow:{str:2,vit:1}},
 pala:{name:'Паладин',role:'Танк',col:'#c99a2e',desc:'Щит и меч или молот. Самый живучий, защищается светом.',weapon:['sword','hammer'],armor:['plate'],helm:['helm'],shield:1,range:26,cd:1,grow:{str:1,vit:3}},
 dancer:{name:'Танцор с клинками',role:'Мили ДД / саппорт',col:'#9a3f5a',desc:'Тёмный эльф с двумя клинками. Быстрые удары и боевые танцы, усиливающие бой.',weapon:['sword'],armor:['leather'],helm:['hood'],dual:1,range:26,cd:.7,grow:{str:1,agi:2}},
 rogue:{name:'Убийца',role:'Мили ДД',col:'#6b3a8c',desc:'Два кинжала. Огромный урон по одной цели, яд и скрытность.',weapon:['dagger'],armor:['leather'],helm:['hood'],dual:1,range:26,cd:.65,grow:{str:1,agi:3}},
 mage:{name:'Маг',role:'Ренж ДД',col:'#3357b8',desc:'Двуручный посох. Огонь и лёд по площади, но хрупкий.',weapon:['staff'],armor:['robe'],helm:['hat'],two:1,range:80,cd:1.1,shot:'#ffa040',grow:{int:3,vit:1},magic:1},
 shaman:{name:'Шаман',role:'Ренж ДД / саппорт',col:'#3d7a3a',desc:'Двуручный посох. Молнии, тотемы и духи.',weapon:['totem'],armor:['robe','leather'],helm:['hat','hood'],two:1,range:74,cd:1.05,shot:'#8dff8d',grow:{int:2,vit:2},magic:1},
 priest:{name:'Жрец',role:'Саппорт',col:'#b9b1d8',desc:'Жезл и щит. Лечение, барьеры и благословения.',weapon:['wand'],armor:['robe'],helm:['hat'],shield:1,range:70,cd:1,shot:'#fff2a0',grow:{int:2,str:1,vit:2},magic:1},
 archer:{name:'Лучник',role:'Ренж ДД',col:'#77852c',desc:'Лук. Самая большая дальность, ловушки и залпы.',weapon:['bow'],armor:['leather'],helm:['hood'],range:110,cd:.85,shot:'#f0e0b0',grow:{str:1,agi:3}}};
/* вид умения: hit цель, blast вокруг цели, aoe вокруг себя, heal, buff, totem.
   m сила, stun/slow/dot секунды, leech доля лечения, hits число ударов, dash рывок */
const K=(n,g,d,k,mp,cd,o={})=>({n,g,d,k,mp,cd,...o});
const SKILLSET={
 barb:[K('Рассекающий удар','axe','Мощный удар по врагу.','hit',6,4,{m:2.2}),
  K('Боевой клич','roar','Атака и защита растут на 8 сек.','buff',10,18,{t:8,atk:.25,def:.3}),
  K('Землетряс','quake','Удар по земле: урон вокруг и оглушение.','aoe',14,10,{m:1.4,r:48,stun:1.5}),
  K('Жажда крови','drop','Часть урона возвращается здоровьем.','buff',12,22,{t:9,leech:.35,haste:.3}),
  K('Вихрь топоров','spin','Три оборота по всем рядом.','aoe',20,16,{m:1.1,r:46,hits:3})],
 pala:[K('Удар щитом','shield','Урон и оглушение цели.','hit',6,6,{m:1.5,stun:2}),
  K('Святой барьер','dome','Щит, поглощающий урон.','buff',12,16,{t:10,absorb:.35}),
  K('Возложение рук','hand','Восстанавливает здоровье.','heal',14,18,{m:.4}),
  K('Освящение','sun','Святая земля жжёт врагов вокруг.','totem',16,18,{t:6,m:.7,r:44,look:'holy'}),
  K('Неуязвимость','wings','Защита резко растёт, враги получают урон в ответ.','buff',20,40,{t:8,def:2,thorns:.8})],
 dancer:[K('Двойной разрез','cross2','Два быстрых удара.','hit',5,3,{m:1.1,hits:2}),
  K('Танец ветра','wind','Скорость бега и атаки растут на 12 сек.','buff',10,18,{t:12,spd:.4,haste:.35}),
  K('Веер клинков','fan','Урон всем вокруг, враги замедляются.','aoe',12,8,{m:1.3,r:48,slow:3}),
  K('Танец жизни','heart','Постепенно восстанавливает здоровье.','buff',14,22,{t:8,regen:.05}),
  K('Симфония стали','note','Массовый баф: атака растёт у тебя и у союзников рядом на 2 мин.','buff',24,30,{t:120,atk:.3,party:1,r:90})],
 rogue:[K('Удар в спину','dagger','Очень сильный удар.','hit',7,4,{m:2.6}),
  K('Отравленные клинки','poison','Урон и яд на 5 сек.','hit',9,8,{m:1,dot:5}),
  K('Шаг тени','shadow','Мгновенный рывок к врагу и удар.','hit',10,9,{m:1.8,dash:1,range:110}),
  K('Невидимость','eye','Враги тебя не видят, следующий удар усилен.','buff',14,24,{t:6,stealth:1,atk:.6,spd:.2}),
  K('Казнь','skull','Добивающий удар: втрое сильнее по раненым.','hit',22,18,{m:3,execute:1})],
 mage:[K('Огненный шар','fire','Взрыв огня по цели и рядом. Горение: 10 сек (раз в 2 сек).','blast',8,4,{m:1.8,r:28,range:90,dot:10,dotI:2,c:'#ff8a30'}),
  K('Ледяная нова','snow','Замораживает врагов рядом.','aoe',14,12,{m:1,r:56,stun:2.5,c:'#8fe0ff'}),
  K('Цепная молния','bolt','Бьёт по всем вокруг цели.','blast',16,9,{m:2,r:62,range:95,c:'#c9b0ff'}),
  K('Чародейский щит','orb','Магический щит и усиление атаки на 1 мин.','buff',14,20,{t:60,absorb:.3,atk:.2}),
  K('Метеор','meteor','Огромный урон по площади.','blast',34,28,{m:4.2,r:54,range:100,stun:1,c:'#ff5a30'})],
 shaman:[K('Разряд','bolt','Молния по врагу.','hit',7,3,{m:1.9,range:80,c:'#8dff8d'}),
  K('Целебный тотем','totemh','Лечит, пока стоишь рядом.','totem',16,20,{t:9,heal:.06,r:50,look:'heal'}),
  K('Огненный тотем','totemf','Жжёт врагов рядом с тотемом.','totem',14,14,{t:8,m:.8,r:56,look:'fire'}),
  K('Дух волка','wolf','Атака и скорость растут.','buff',14,22,{t:10,atk:.3,spd:.25,leech:.15}),
  K('Гнев бури','storm','Буря вокруг: урон и замедление.','aoe',30,28,{m:1.3,r:72,hits:3,slow:4,c:'#9fe8ff'})],
 priest:[K('Исцеление','cross','Быстрое лечение.','heal',9,5,{m:.3}),
  K('Кара света','ray','Луч света по врагу.','hit',7,3,{m:2,range:80,c:'#fff2a0'}),
  K('Барьер веры','dome','Сильный щит от урона.','buff',14,15,{t:10,absorb:.45}),
  K('Благословение','halo','Атака, защита и восстановление.','buff',18,26,{t:14,atk:.3,def:.4,regen:.03}),
  K('Божественный гимн','dove','Полное исцеление и урон врагам вокруг.','aoe',36,45,{m:1.6,r:70,stun:2,healSelf:1,c:'#fff2a0'})],
 archer:[K('Меткий выстрел','target','Сильный дальний выстрел.','hit',6,4,{m:2.3,range:138,c:'#ffe9a0'}),
  K('Тройной выстрел','arrows','Три стрелы подряд.','hit',10,7,{m:1,hits:3,range:115,c:'#f0e0b0'}),
  K('Капкан','trap','Ловушка ранит и держит врагов.','totem',12,14,{t:8,m:.6,r:26,stun:1,look:'trap'}),
  K('Отскок','boot','Скорость растёт, урон усилен.','buff',10,18,{t:6,spd:.5,atk:.25}),
  K('Дождь стрел','rain','Зажимаемый залп по площади вокруг цели. Каждую секунду тратит 50 маны, раз в 2 секунды наносит 50% атаки всем в зоне. Лучник стоит на месте, пока не нажать умение ещё раз.','chan',50,3,{m:.5,r:52,range:127,c:'#f0e0b0'})]};
const UNLOCK=[1,4,6,10,16,20],MAXR=5;

const ULT={
 barb:K('Берсерк','berserk','Ярость: атака и скорость резко растут на 12 сек.','buff',30,60,{t:12,atk:.5,haste:.4}),
 pala:K('Гнев небес','smite','Удар света по всем вокруг и оглушение.','aoe',32,45,{m:3,r:60,stun:2.5,c:'#fff2a0'}),
 dancer:K('Тысяча лезвий','blades','Шквал ударов по всем вокруг.','aoe',34,45,{m:.9,r:56,hits:6}),
 rogue:K('Тысяча порезов','slashes','Серия быстрых ударов и яд.','hit',30,40,{m:.8,hits:6,dot:5}),
 mage:K('Чёрная дыра','hole','Огромный взрыв, враги оглушены.','blast',45,55,{m:5,r:70,range:100,stun:2,c:'#9a5aff'}),
 shaman:K('Дух предков','spirit','Атака и защита растут, здоровье восстанавливается.','buff',35,55,{t:12,atk:.35,def:.35,regen:.04}),
 priest:K('Купол света','dome2','Мощный щит и восстановление здоровья.','buff',35,55,{t:12,absorb:.7,regen:.04}),
 archer:K('Выстрел в сердце','snipe','Сокрушительный выстрел издалека.','hit',30,40,{m:5.5,range:150,c:'#ffe9a0'})};
for(const c in ULT)SKILLSET[c].push(ULT[c]);

/* пассивные умения: с 30 уровня, у каждого класса по 2, ранги 1-5 (по очку за ранг) */
const PUNLOCK=30;
const PASS={
 barb:[{n:'Искусство битвы',k:'atk',v:[2,4,6,8,10],u:'% к атаке',g:'⚔',d:'Годы боёв делают каждый удар сильнее.'},{n:'Жажда',k:'vamp',v:[.1,.5,1,2,3],u:'% урона возвращается здоровьем',g:'♥',d:'Часть нанесённого урона лечит тебя.'}],
 pala:[{n:'Монолит',k:'def',v:[2,4,6,8,10],u:'% к защите',g:'▣',d:'Броня стоит несокрушимой стеной.'},{n:'Святыня',k:'day',v:[2,4,6,8,10],u:'% к урону днём',g:'☀',d:'Дневной свет наполняет оружие силой.'}],
 priest:[{n:'Свет',k:'day',v:[2,4,6,8,10],u:'% к урону днём',g:'☀',d:'Под солнцем твои заклинания бьют сильнее.'},{n:'Милосердие',k:'regen',v:[10,20,30,40,50],u:'% к восстановлению здоровья',g:'✚',d:'Раны затягиваются быстрее.'}],
 rogue:[{n:'Тёмная охота',k:'night',v:[2,4,6,8,10],u:'% к урону ночью',g:'☾',d:'Ночью ты бьёшь из тени сильнее.'},{n:'Хладнокровие',k:'crit',v:[1,2,3,4,5],u:'% к шансу крита',g:'✦',d:'Рука не дрожит в решающий миг.'}],
 archer:[{n:'Меткий глаз',k:'crit',v:[1,2,3,4,5],u:'% к шансу крита',g:'◎',d:'Стрела находит уязвимое место.'},{n:'Охотничий азарт',k:'atk',v:[2,4,6,8,10],u:'% к атаке',g:'➶',d:'Добыча не уйдёт.'}],
 mage:[{n:'Арканум',k:'mp',v:[2,4,6,8,10],u:'% к запасу маны',g:'✧',d:'Глубже источник магии.'},{n:'Концентрация',k:'atk',v:[2,4,6,8,10],u:'% к атаке',g:'◈',d:'Чистый разум усиливает чары.'}],
 shaman:[{n:'Дух леса',k:'hp',v:[2,4,6,8,10],u:'% к здоровью',g:'❦',d:'Сила древних деревьев в твоих жилах.'},{n:'Зов стихий',k:'atk',v:[2,4,6,8,10],u:'% к атаке',g:'⚡',d:'Стихии отвечают на зов.'}],
 dancer:[{n:'Вихрь клинков',k:'atk',v:[2,4,6,8,10],u:'% к атаке',g:'✺',d:'Танец превращается в шквал ударов.'},{n:'Грация',k:'crit',v:[1,2,3,4,5],u:'% к шансу крита',g:'✦',d:'Каждое движение точно и смертельно.'}]};
/* ===== ИКОНКИ УМЕНИЙ 128x128: рисованные, с объёмом и свечением ===== */
const skillCache={};
const SKILL_ROW={barb:0,pala:1,dancer:2,rogue:3,mage:4,shaman:5,priest:6,archer:7};
let skillAtlas=null,skillAtlasOk=false;const skillLive=[];
function blitSkillAtlas(c,col,row){const g=c.getContext('2d');g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.clearRect(0,0,c.width,c.height);g.drawImage(skillAtlas,col*128,row*128,128,128,0,0,c.width,c.height)}
if(typeof Image!=='undefined'){skillAtlas=new Image();skillAtlas.referrerPolicy='no-referrer';skillAtlas.onload=()=>{skillAtlasOk=true;for(const[c,col,row]of skillLive)blitSkillAtlas(c,col,row);skillLive.length=0;for(const k in skillCache)delete skillCache[k]};skillAtlas.onerror=()=>{skillAtlas=null;skillLive.length=0};skillAtlas.src='/assets/skill_icons.webp'}
function skillIcon(cls,i){
 const row=SKILL_ROW[cls],n=cv(128,128);n.className='si';
 if(row!=null&&skillAtlasOk){blitSkillAtlas(n,i,row);return n}
 const key=cls+i;if(!skillCache[key])skillCache[key]=paintSkill(cls,i);n.getContext('2d').drawImage(skillCache[key],0,0);
 if(row!=null&&skillAtlas)skillLive.push([n,i,row]);
 return n}
function paintSkill(cls,i){
 const s=SKILLSET[cls][i],S=128,c=cv(S,S),g=c.getContext('2d'),base=CLASSES[cls].col;
 const DK='#12080f',lerp=(a,b,t)=>a+(b-a)*t;
 const rgb=h=>{h=h.replace('#','');if(h.length==3)h=h.replace(/./g,'$&$&');return[parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]};
 const mix=(a,b,t)=>{const x=rgb(a),y=rgb(b);return'#'+[0,1,2].map(k=>Math.round(lerp(x[k],y[k],t)).toString(16).padStart(2,'0')).join('')};
 const rgba=(h,a)=>{const x=rgb(h);return`rgba(${x[0]},${x[1]},${x[2]},${a})`};
 const lg=(x1,y1,x2,y2,st)=>{const q=g.createLinearGradient(x1,y1,x2,y2);st.forEach(([t,col])=>q.addColorStop(t,col));return q};
 const rg=(x,y,r,st,x2=x,y2=y,r2=0)=>{const q=g.createRadialGradient(x2,y2,r2,x,y,r);st.forEach(([t,col])=>q.addColorStop(t,col));return q};
 /* контур + заливка пути */
 const fin=(fill,o={})=>{g.fillStyle=fill;if(o.glow){g.shadowColor=o.glow;g.shadowBlur=o.gb||12}g.fill();g.shadowBlur=0;g.shadowColor='transparent';if(o.ol!==0){g.lineJoin='round';g.lineWidth=o.lw||3;g.strokeStyle=o.ol||DK;g.stroke()}};
 const poly=(pts,fill,o)=>{g.beginPath();pts.forEach((p,k)=>k?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]));g.closePath();fin(fill,o)};
 const smooth=(pts,fill,o)=>{const n=pts.length;g.beginPath();const m=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];let p0=m(pts[n-1],pts[0]);g.moveTo(p0[0],p0[1]);for(let k=0;k<n;k++){const a=pts[k],b=m(a,pts[(k+1)%n]);g.quadraticCurveTo(a[0],a[1],b[0],b[1])}g.closePath();fin(fill,o)};
 const ell=(x,y,rx,ry,fill,o={})=>{g.beginPath();g.ellipse(x,y,rx,ry,o.rot||0,0,7);fin(fill,o)};
 const line=(x1,y1,x2,y2,w,col,cap='round')=>{g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.lineWidth=w;g.lineCap=cap;g.strokeStyle=col;g.stroke()};
 const glow=(x,y,r,col,a=.8)=>{g.fillStyle=rg(x,y,r,[[0,rgba(col,a)],[.45,rgba(col,a*.35)],[1,rgba(col,0)]]);g.fillRect(x-r,y-r,r*2,r*2)};
 const sphere=(x,y,r,col,o)=>{ell(x,y,r,r,rg(x,y,r*1.15,[[0,mix(col,'#ffffff',.55)],[.35,col],[1,mix(col,'#000000',.62)]],x-r*.35,y-r*.4,r*.08),o);g.fillStyle='rgba(255,255,255,.75)';g.beginPath();g.ellipse(x-r*.36,y-r*.42,r*.2,r*.12,-.6,0,7);g.fill()};
 const spark=(x,y,r,col='#ffffff')=>{g.save();g.translate(x,y);g.fillStyle=col;g.shadowColor=col;g.shadowBlur=r;g.beginPath();g.moveTo(0,-r);g.quadraticCurveTo(0,0,r,0);g.quadraticCurveTo(0,0,0,r);g.quadraticCurveTo(0,0,-r,0);g.quadraticCurveTo(0,0,0,-r);g.fill();g.restore()};
 const seeded=(n=1)=>{let z=(cls.length*977+i*131+n*7919)>>>0;return()=>((z=(z*1664525+1013904223)>>>0)/4294967296)};
 const sparks=(n,col,r0=2,r1=4,k=1)=>{const R=seeded(k);for(let q=0;q<n;q++)spark(8+R()*112,8+R()*112,r0+R()*(r1-r0),col)};
 const METAL=[[0,'#f4f8ff'],[.45,'#c4cee0'],[.75,'#8693ac'],[1,'#4d5872']];
 const GOLD=[[0,'#fff2b0'],[.4,'#f2c242'],[.8,'#a8731c'],[1,'#6a4410']];
 /* ---- детали ---- */
 const blade=(x1,y1,x2,y2,o={})=>{const w=o.w||7,dx=x2-x1,dy=y2-y1,l=Math.hypot(dx,dy),ux=dx/l,uy=dy/l,nx=-uy,ny=ux,gl=o.gl||l*.22;
  const bx=x1+ux*gl,by=y1+uy*gl,tx=x2-ux*w*1.6,ty=y2-uy*w*1.6;
  if(o.glow)glow((bx+x2)/2,(by+y2)/2,l*.55,o.glow,.45);
  line(x1-ux*9,y1-uy*9,x1+ux*3,y1+uy*3,6.5,'#5a3418');line(x1-ux*9,y1-uy*9,x1+ux*3,y1+uy*3,3.5,'#a2683a');
  ell(x1-ux*12,y1-uy*12,4.4,4.4,lg(x1-12,y1-12,x1-4,y1-4,GOLD));
  const col=o.col||METAL;
  g.beginPath();g.moveTo(bx+nx*w,by+ny*w);g.lineTo(tx+nx*w*.8,ty+ny*w*.8);g.lineTo(x2,y2);g.lineTo(tx-nx*w*.8,ty-ny*w*.8);g.lineTo(bx-nx*w,by-ny*w);g.closePath();
  fin(lg(bx+nx*w,by+ny*w,bx-nx*w,by-ny*w,[[0,col[0][1]],[.48,col[1][1]],[.5,col[2][1]],[1,col[3][1]]]),{glow:o.glow,gb:14});
  line(bx+ux*4,by+uy*4,x2-ux*w*2.2,y2-uy*w*2.2,1.4,'rgba(60,70,95,.55)');
  line(bx+nx*w*.8+ux*3,by+ny*w*.8+uy*3,x2-ux*w*2+nx*w*.4,y2-uy*w*2+ny*w*.4,1.2,'rgba(255,255,255,.85)');
  g.beginPath();g.moveTo(x1+nx*13,y1+ny*13);g.lineTo(x1-nx*13,y1-ny*13);g.lineTo(bx-nx*11+ux*5,by-ny*11+uy*5);g.lineTo(bx+nx*11+ux*5,by+ny*11+uy*5);g.closePath();
  fin(lg(x1+nx*13,y1+ny*13,x1-nx*13,y1-ny*13,GOLD),{lw:2.6})};
 const axeHead=(x,y,k=1,gl)=>{g.save();g.translate(x,y);g.scale(k,k);g.beginPath();g.moveTo(-4,-4);g.bezierCurveTo(-1,-24,16,-36,34,-30);g.bezierCurveTo(26,-15,27,15,34,30);g.bezierCurveTo(16,36,-1,24,-4,4);g.closePath();
  fin(lg(-4,0,34,0,[[0,'#6c778f'],[.4,'#aab6ca'],[.8,'#f2f6fc'],[1,'#ffffff']]),{glow:gl,gb:14,lw:3/k});
  g.beginPath();g.moveTo(2,-5);g.bezierCurveTo(6,-18,16,-24,26,-23);g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=1.6;g.stroke();
  g.beginPath();g.moveTo(2,5);g.bezierCurveTo(6,16,12,20,20,22);g.strokeStyle='rgba(60,70,95,.5)';g.lineWidth=1.4;g.stroke();
  g.restore()};
 const axe=(x,y,ang,k=1,gl)=>{g.save();g.translate(x,y);g.rotate(ang);g.scale(k,k);
  g.beginPath();g.roundRect(-52,-3.6,84,7.2,3);fin(lg(0,-4,0,4,[[0,'#d79a5c'],[.5,'#8a5530'],[1,'#4a2a16']]),{lw:2.6/k});
  for(let q=-46;q<-18;q+=6)line(q,-3.4,q+4,3.4,1.4,'rgba(30,16,8,.55)');
  ell(-54,0,5,5,lg(-58,-5,-50,5,GOLD),{lw:2.4/k});
  g.beginPath();g.roundRect(14,-5.4,9,10.8,2);fin(lg(14,0,23,0,GOLD),{lw:2.2/k});
  axeHead(18,0,1,gl);g.restore()};
 const hammer=(x,y,ang,k=1,gl)=>{g.save();g.translate(x,y);g.rotate(ang);g.scale(k,k);
  g.beginPath();g.roundRect(-52,-3.6,92,7.2,3);fin(lg(0,-4,0,4,[[0,'#d79a5c'],[.5,'#8a5530'],[1,'#4a2a16']]),{lw:2.6/k});
  ell(-54,0,5,5,lg(-58,-5,-50,5,GOLD),{lw:2.4/k});
  g.beginPath();g.roundRect(18,-19,34,38,5);fin(lg(18,-19,18,19,[[0,'#eef3fa'],[.35,'#b4bfd2'],[.7,'#7a869e'],[1,'#454f68']]),{glow:gl,gb:14,lw:3/k});
  g.beginPath();g.roundRect(18,-19,6,38,3);fin(lg(18,0,24,0,GOLD),{lw:2/k});g.beginPath();g.roundRect(46,-19,6,38,3);fin(lg(46,0,52,0,GOLD),{lw:2/k});
  line(28,-13,44,-13,1.6,'rgba(255,255,255,.7)');g.restore()};
 const flame=(x,y,k,cols=['#d8261a','#ff8a1e','#ffe27a','#fffbe0'],sw=0)=>{g.save();g.translate(x,y);g.scale(k,k);
  cols.forEach((col,q)=>{const w=26-q*6.5,h=44-q*10,s=sw*(1-q*.2);g.beginPath();g.moveTo(s,-h);g.bezierCurveTo(w*.15+s*.5,-h*.5,w,-h*.15,w,h*.2);g.bezierCurveTo(w,h*.62,-w,h*.62,-w,h*.2);g.bezierCurveTo(-w,-h*.15,-w*.25,-h*.45,s,-h);g.closePath();
   fin(col,q?{ol:0}:{glow:col,gb:16,lw:3/k})});g.restore()};
 const bolt=(x,y,k,rot=0,col='#fff3a0')=>{g.save();g.translate(x,y);g.rotate(rot);g.scale(k,k);
  poly([[9,-34],[-12,4],[-1,4],[-9,36],[15,-6],[3,-6],[14,-34]],lg(0,-34,0,36,[[0,'#ffffff'],[.5,col],[1,'#e8a820']]),{glow:col,gb:18,lw:3/k});g.restore()};
 const ring=(x,y,r,w,col,gl)=>{g.beginPath();g.arc(x,y,r,0,7);g.lineWidth=w+4;g.strokeStyle=DK;g.stroke();g.beginPath();g.arc(x,y,r,0,7);g.lineWidth=w;g.strokeStyle=col;if(gl){g.shadowColor=gl;g.shadowBlur=14}g.stroke();g.shadowBlur=0;g.shadowColor='transparent'};
 const heartP=(x,y,k)=>{g.beginPath();g.moveTo(x,y+30*k);g.bezierCurveTo(x-48*k,y-2*k,x-30*k,y-38*k,x,y-14*k);g.bezierCurveTo(x+30*k,y-38*k,x+48*k,y-2*k,x,y+30*k);g.closePath()};
 const shield=(x,y,k,face='#3a64c0',rim=GOLD)=>{g.save();g.translate(x,y);g.scale(k,k);
  const p=()=>{g.beginPath();g.moveTo(-30,-32);g.quadraticCurveTo(0,-42,30,-32);g.bezierCurveTo(34,0,24,22,0,40);g.bezierCurveTo(-24,22,-34,0,-30,-32);g.closePath()};
  p();fin(lg(-30,-30,30,40,rim),{glow:'#000',gb:6,lw:3.4/k});
  g.save();g.scale(.82,.82);p();g.restore();
  g.save();g.scale(.8,.8);g.translate(0,1);p();fin(lg(-24,-30,24,36,[[0,mix(face,'#ffffff',.35)],[.5,face],[1,mix(face,'#000000',.6)]]),{lw:2.4/k});g.restore();
  g.beginPath();g.roundRect(-4.5,-26,9,50,3);fin(lg(-4,0,4,0,GOLD),{lw:2/k});g.beginPath();g.roundRect(-20,-8,40,9,3);fin(lg(0,-8,0,1,GOLD),{lw:2/k});
  ell(0,-4,5.5,5.5,rg(0,-4,6,[[0,'#fff'],[1,'#e04a5a']],-1.5,-5.5,1),{lw:2/k});g.restore()};
 const feather=(x,y,len,ang,w,col=['#ffffff','#cfd9ec'])=>{g.save();g.translate(x,y);g.rotate(ang);g.beginPath();g.moveTo(0,0);g.bezierCurveTo(len*.3,-w,len*.85,-w*.8,len,0);g.bezierCurveTo(len*.85,w*.8,len*.3,w,0,0);g.closePath();fin(lg(0,-w,0,w,[[0,col[0]],[1,col[1]]]),{lw:2.2});line(4,0,len*.85,0,1,'rgba(120,135,170,.6)');g.restore()};
 const arrow=(x1,y1,x2,y2,o={})=>{const dx=x2-x1,dy=y2-y1,l=Math.hypot(dx,dy),ux=dx/l,uy=dy/l,nx=-uy,ny=ux;
  if(o.trail){g.beginPath();g.moveTo(x1,y1);g.lineTo(x1-ux*o.trail+nx*1,y1-uy*o.trail+ny*1);g.lineTo(x1-ux*o.trail-nx*1,y1-uy*o.trail-ny*1);g.closePath();g.fillStyle=lg(x1,y1,x1-ux*o.trail,y1-uy*o.trail,[[0,rgba(o.tc||'#fff',.7)],[1,rgba(o.tc||'#fff',0)]]);g.fill()}
  line(x1,y1,x2-ux*8,y2-uy*8,5.5,DK);line(x1,y1,x2-ux*8,y2-uy*8,3,'#d6a468');
  poly([[x2,y2],[x2-ux*13+nx*6,y2-uy*13+ny*6],[x2-ux*9,y2-uy*9],[x2-ux*13-nx*6,y2-uy*13-ny*6]],lg(x2,y2,x2-ux*13,y2-uy*13,[[0,'#ffffff'],[1,'#8e9ab2']]),{lw:2.4});
  for(const sd of[-1,1])poly([[x1+ux*2,y1+uy*2],[x1-ux*6+nx*7*sd,y1-uy*6+ny*7*sd],[x1+ux*10+nx*6*sd,y1+uy*10+ny*6*sd],[x1+ux*14,y1+uy*14]],o.fl||'#e8584a',{lw:2})};
 const totem=(accent,top)=>{
  glow(64,70,56,accent,.35);
  g.beginPath();g.moveTo(40,34);g.lineTo(88,34);g.lineTo(84,118);g.lineTo(44,118);g.closePath();fin(lg(40,0,88,0,[[0,'#b07a45'],[.5,'#8a5a32'],[1,'#4a2c18']]));
  for(const y of[52,78,100])line(41,y,87,y,2,'rgba(30,16,8,.55)');
  g.beginPath();g.moveTo(32,36);g.lineTo(96,36);g.lineTo(92,62);g.lineTo(36,62);g.closePath();fin(lg(0,36,0,62,[[0,'#e0b070'],[1,'#8a5a32']]),{lw:3});
  poly([[40,40],[56,46],[54,52],[40,50]],'#2a1410',{lw:1.5});poly([[88,40],[72,46],[74,52],[88,50]],'#2a1410',{lw:1.5});
  ell(50,50,5,3.5,accent,{glow:accent,gb:10,lw:1.5});ell(78,50,5,3.5,accent,{glow:accent,gb:10,lw:1.5});
  poly([[58,56],[70,56],[64,72]],'#2a1410',{lw:1.5});
  for(const[x,y]of[[50,86],[78,86],[64,96]])ell(x,y,4,4,accent,{glow:accent,gb:8,lw:1.5});
  g.beginPath();g.moveTo(34,118);g.lineTo(94,118);g.lineTo(98,126);g.lineTo(30,126);g.closePath();fin(lg(0,118,0,126,[[0,'#7a7060'],[1,'#3a342c']]));
  for(const sd of[-1,1]){feather(64+sd*28,38,26,sd>0?-.9:Math.PI+.9,6,['#ffd6a0','#d85a30'])}
  top()};
 const wolfHead=(x,y,k,col,eye)=>{g.save();g.translate(x,y);g.scale(k,k);
  smooth([[-30,-36],[-18,-14],[-8,-18],[0,-16],[8,-18],[18,-14],[30,-36],[34,-6],[30,6],[40,18],[24,16],[14,34],[0,44],[-14,34],[-24,16],[-40,18],[-30,6],[-34,-6]],lg(0,-30,0,44,[[0,mix(col,'#ffffff',.5)],[.5,col],[1,mix(col,'#304060',.5)]]),{glow:col,gb:16,lw:3/k});
  poly([[-26,-30],[-17,-14],[-24,-12]],rgba('#406080',.55),{ol:0});poly([[26,-30],[17,-14],[24,-12]],rgba('#406080',.55),{ol:0});
  poly([[-4,8],[4,8],[0,16]],'#1a2230',{lw:2});line(0,16,0,26,2,'#1a2230');
  g.beginPath();g.moveTo(-9,28);g.quadraticCurveTo(0,34,9,28);g.strokeStyle='#1a2230';g.lineWidth=2.2;g.stroke();
  for(const sd of[-1,1]){g.beginPath();g.moveTo(sd*5,-2);g.lineTo(sd*22,-8);g.lineTo(sd*18,5);g.closePath();fin(eye,{glow:eye,gb:12,lw:2});g.beginPath();g.moveTo(sd*5,-1);g.lineTo(sd*22,-8);g.strokeStyle='#fff';g.lineWidth=1.4;g.stroke()}
  g.restore()};
 const cloud=(x,y,k,col)=>{g.save();g.translate(x,y);g.scale(k,k);g.beginPath();g.arc(-24,8,16,Math.PI*.5,Math.PI*1.5);g.arc(-8,-8,20,Math.PI,Math.PI*1.9);g.arc(18,-4,17,Math.PI*1.2,Math.PI*2.2);g.arc(30,8,14,Math.PI*1.5,Math.PI*2.5);g.closePath();
  fin(lg(0,-28,0,24,[[0,mix(col,'#ffffff',.35)],[.55,col],[1,mix(col,'#000000',.55)]]),{lw:3/k});g.restore()};
 const hand=()=>{
  const sk=lg(0,20,0,110,[[0,'#ffe4c8'],[1,'#d79a78']]);
  const finger=(bx,by,tx,ty,w)=>{line(bx,by,tx,ty,w+5,DK);line(bx,by,tx,ty,w,sk)};
  finger(48,70,44,28,12);finger(60,66,60,16,12.5);finger(72,68,76,22,12);finger(83,76,92,38,11);finger(40,92,20,70,13);
  smooth([[40,70],[54,64],[70,64],[88,74],[90,96],[78,116],[54,118],[42,108],[36,92]],sk,{lw:3});
  for(const[x1,y1,x2,y2]of[[48,70,45,32],[60,66,60,20],[72,68,76,26],[83,76,91,42]])line(x1,y1,x2,y2,4,'rgba(255,255,255,.35)');
  line(52,100,74,106,2,'rgba(150,90,60,.5)')};
 /* ---- фон: цвет класса, виньетка, лёгкая фактура ---- */
 const dark=mix(base,'#0a0610',.82),mid=mix(base,'#0a0610',.45);
 g.fillStyle=rg(64,58,96,[[0,mix(base,'#ffffff',.08)],[.45,mid],[1,dark]],64,52,8);g.fillRect(0,0,S,S);
 g.fillStyle=rg(64,64,92,[[.55,'rgba(0,0,0,0)'],[1,'rgba(0,0,0,.6)']]);g.fillRect(0,0,S,S);
 g.save();g.globalAlpha=.07;g.strokeStyle='#fff';g.lineWidth=1;for(let q=-S;q<S*2;q+=10){g.beginPath();g.moveTo(q,0);g.lineTo(q-S,S);g.stroke()}g.restore();
 g.save();g.beginPath();g.roundRect(5,5,S-10,S-10,10);g.clip();
 g.translate(0,2);
 const G_={
  axe:()=>{g.beginPath();g.arc(64,66,48,Math.PI*1.02,Math.PI*1.72);g.lineWidth=14;g.lineCap='round';g.strokeStyle=lg(10,30,110,30,[[0,'rgba(255,90,60,0)'],[1,'rgba(255,200,160,.85)']]);g.stroke();axe(50,82,-.85,.98,'#ff7a50');sparks(5,'#ffd8a0',2,4)},
  roar:()=>{for(const sd of[-1,1])for(let q=0;q<3;q++){g.beginPath();g.arc(64+sd*8,70,36+q*13,sd>0?-.7:Math.PI-.7+.2,sd>0?.7:Math.PI+.7-.2+(sd>0?0:0));g.lineWidth=5-q;g.strokeStyle=rgba('#ffd45a',.85-q*.22);g.lineCap='round';g.stroke()}
   for(const sd of[-1,1]){g.beginPath();g.moveTo(64+sd*30,34);g.bezierCurveTo(64+sd*52,34,64+sd*62,18,64+sd*54,6);g.bezierCurveTo(64+sd*50,22,64+sd*42,26,64+sd*26,26);g.closePath();fin(lg(0,6,0,34,[[0,'#fff6dc'],[1,'#b9a074']]),{lw:2.6})}
   smooth([[-26,-4],[-30,-26],[-12,-40],[12,-40],[30,-26],[26,-4],[20,30],[0,40],[-20,30]].map(p=>[64+p[0]*1.05,66+p[1]*1.05]),lg(0,26,0,106,[[0,'#ffdcb8'],[1,'#c4845e']]),{lw:3});
   poly([[36,40],[92,40],[92,32],[78,24],[50,24],[36,32]],lg(0,24,0,40,[[0,'#d4dce8'],[1,'#6c7890']]),{lw:3});
   poly([[60,24],[68,24],[68,50],[60,50]],'#8c97ab',{lw:2});
   for(const sd of[-1,1]){poly([[64+sd*8,52],[64+sd*26,46],[64+sd*24,56],[64+sd*8,60]],'#fff',{lw:2.2});ell(64+sd*17,54,3,3,'#e02a3a',{glow:'#ff4040',gb:8,ol:0})}
   g.beginPath();g.ellipse(64,86,13,11,0,0,7);fin('#2a0a10',{lw:2.4});for(const x of[55,61,67,73])poly([[x,76],[x+6,76],[x+3,83]],'#fff',{lw:1.2});ell(64,92,6,4,'#c4343c',{ol:0});
   smooth([[-24,18],[-18,40],[-10,52],[0,56],[10,52],[18,40],[24,18],[16,40],[0,46],[-16,40]].map(p=>[64+p[0]*1.1,70+p[1]*1.1]),lg(0,70,0,130,[[0,'#e4782e'],[1,'#8a3410']]),{lw:2.6});
   sparks(4,'#ffe9a0',2,4)},
  quake:()=>{glow(64,100,56,'#ff7a30',.55);
   g.beginPath();g.ellipse(64,104,56,14,0,0,7);fin(lg(0,90,0,118,[[0,'#8a6a4c'],[1,'#3a2a20']]),{lw:3});
   for(const[x1,y1,x2,y2]of[[64,104,30,98],[64,104,96,100],[64,104,48,116],[64,104,82,118],[30,98,16,104],[96,100,112,96]]){line(x1,y1,x2,y2,6,DK);line(x1,y1,x2,y2,3.2,'#ff9a40')}
   g.beginPath();g.ellipse(64,104,48,10,0,Math.PI*1.05,Math.PI*1.95);g.lineWidth=5;g.strokeStyle='rgba(255,230,190,.65)';g.stroke();
   for(const[x,y,r]of[[24,84,6],[104,80,5],[40,70,4],[92,62,4]])smooth([[x-r,y],[x-r*.4,y-r],[x+r,y-r*.4],[x+r*.6,y+r*.8]],'#9a8070',{lw:2});
   hammer(50,76,-.8,.92,'#ffb070');sparks(4,'#ffd8a0',2,4)},
  drop:()=>{glow(64,70,58,'#ff2840',.6);
   g.beginPath();g.arc(64,72,50,Math.PI*.15,Math.PI*1.1);g.lineWidth=3;g.strokeStyle='rgba(255,90,110,.6)';g.stroke();
   g.beginPath();g.moveTo(64,8);g.bezierCurveTo(70,34,100,52,100,80);g.bezierCurveTo(100,104,84,120,64,120);g.bezierCurveTo(44,120,28,104,28,80);g.bezierCurveTo(28,52,58,34,64,8);g.closePath();
   fin(rg(64,80,52,[[0,'#ff6a78'],[.4,'#d81830'],[1,'#5a0612']],50,64,4),{glow:'#ff2040',gb:18,lw:3.4});
   g.beginPath();g.ellipse(48,82,6,16,.35,0,7);g.fillStyle='rgba(255,255,255,.7)';g.fill();ell(56,58,3,5,'rgba(255,255,255,.7)',{ol:0,rot:.5});
   for(const[x,y,r]of[[100,34,6],[22,40,5],[108,66,4]]){g.beginPath();g.moveTo(x,y-r*1.8);g.quadraticCurveTo(x+r*1.1,y,x,y+r);g.quadraticCurveTo(x-r*1.1,y,x,y-r*1.8);fin('#e02038',{lw:2})}},
  spin:()=>{glow(64,64,60,'#ffffff',.25);
   for(const[r,a0,a1,al]of[[44,.2,2.2,.9],[44,3.35,5.3,.9],[32,.6,2.4,.5],[32,3.8,5.6,.5]]){g.beginPath();g.arc(64,64,r,a0,a1);g.lineWidth=9;g.lineCap='round';g.strokeStyle=`rgba(255,235,210,${al})`;g.stroke()}
   axe(64,64,-.75,.82,'#ffb888');axe(64,64,Math.PI-.75,.82,'#ffb888');ell(64,64,8,8,lg(56,56,72,72,GOLD),{lw:2.6});sparks(3,'#fff',2,4)},
  shield:()=>{
   g.save();g.translate(64,62);for(let q=0;q<12;q++){const a=q*Math.PI/6,r1=q%2?42:58;poly([[0,0],[Math.cos(a-.13)*r1*.6,Math.sin(a-.13)*r1*.6],[Math.cos(a)*r1*1.12,Math.sin(a)*r1*1.12],[Math.cos(a+.13)*r1*.6,Math.sin(a+.13)*r1*.6]],lg(0,0,Math.cos(a)*60,Math.sin(a)*60,[[0,'#fff'],[1,'#ffb040']]),{ol:0})}g.restore();
   shield(60,66,1.05,'#3a64c0');for(const[x,y,x2,y2]of[[96,30,84,44],[100,46,88,52]])line(x,y,x2,y2,3,'#fff');sparks(4,'#fff',3,5)},
  dome:()=>{glow(64,70,60,'#7ae0ff',.4);
   g.beginPath();g.moveTo(10,104);g.bezierCurveTo(10,10,118,10,118,104);g.closePath();fin(rg(64,40,70,[[0,'rgba(190,245,255,.55)'],[.7,'rgba(70,170,230,.32)'],[1,'rgba(40,110,200,.5)']]),{ol:'#bff4ff',lw:3,glow:'#7ae0ff',gb:16});
   g.save();g.clip();g.strokeStyle='rgba(220,250,255,.35)';g.lineWidth=1.4;for(let q=-2;q<8;q++){g.beginPath();g.moveTo(10+q*20,0);g.lineTo(40+q*20,130);g.stroke();g.beginPath();g.moveTo(130-q*20,0);g.lineTo(100-q*20,130);g.stroke()}g.restore();
   g.beginPath();g.ellipse(64,104,54,9,0,0,7);fin('rgba(120,220,255,.5)',{ol:'#bff4ff',lw:2.4});shield(64,76,.68);
   g.beginPath();g.arc(64,104,66,Math.PI*1.2,Math.PI*1.45);g.lineWidth=5;g.strokeStyle='rgba(255,255,255,.75)';g.lineCap='round';g.stroke();sparks(4,'#e0fbff',2,4)},
  hand:()=>{glow(64,66,62,'#ffd45a',.7);
   for(let q=0;q<14;q++){const a=q*Math.PI/7;line(64+Math.cos(a)*44,64+Math.sin(a)*44,64+Math.cos(a)*(q%2?54:62),64+Math.sin(a)*(q%2?54:62),3,'rgba(255,235,150,.8)')}
   hand();glow(64,40,30,'#fff6c0',.9);for(const[x,y,r]of[[34,28,7],[96,26,6],[104,60,5],[24,62,5],[62,8,6]])spark(x,y,r,'#fff6c0')},
  sun:()=>{glow(64,64,64,'#ffd45a',.65);
   g.beginPath();g.ellipse(64,106,56,12,0,0,7);fin('rgba(255,210,90,.5)',{ol:'#ffe9a0',lw:2.4,glow:'#ffd45a'});g.beginPath();g.ellipse(64,106,36,7,0,0,7);g.strokeStyle='rgba(255,240,180,.8)';g.lineWidth=2;g.stroke();
   for(let q=0;q<16;q++){const a=q*Math.PI/8,L=q%2?44:58;poly([[64+Math.cos(a-.11)*26,56+Math.sin(a-.11)*26],[64+Math.cos(a)*L,56+Math.sin(a)*L],[64+Math.cos(a+.11)*26,56+Math.sin(a+.11)*26]],lg(64,56,64+Math.cos(a)*L,56+Math.sin(a)*L,[[0,'#fff2a0'],[1,'#f0a820']]),{lw:2})}
   sphere(64,56,24,'#ffcb3a',{glow:'#ffd45a',gb:20});ell(64,56,12,12,rg(64,56,12,[[0,'#ffffff'],[1,'rgba(255,255,255,0)']]),{ol:0})},
  wings:()=>{glow(64,64,64,'#fff2b0',.55);
   for(const sd of[-1,1]){for(let q=0;q<5;q++)feather(64+sd*10,66-q*3,58-q*5,sd>0?-.25-q*.26:Math.PI+.25+q*.26,9-q*.6);for(let q=0;q<4;q++)feather(64+sd*10,70+q*3,44-q*5,sd>0?.35+q*.3:Math.PI-.35-q*.3,8-q*.6,['#fff','#c8d6ec'])}
   smooth([[64,52],[84,62],[80,92],[64,116],[48,92],[44,62]],lg(0,52,0,116,GOLD),{lw:3.4,glow:'#ffd45a',gb:14});smooth([[64,60],[76,67],[73,90],[64,106],[55,90],[52,67]],lg(0,60,0,106,[[0,'#fff6d0'],[1,'#e8b030']]),{lw:2});
   line(64,64,64,102,5,'#a8731c');line(54,78,74,78,5,'#a8731c');
   g.beginPath();g.ellipse(64,22,18,6,0,0,7);g.lineWidth=7;g.strokeStyle=DK;g.stroke();g.lineWidth=4;g.strokeStyle='#ffe27a';g.shadowColor='#ffd45a';g.shadowBlur=14;g.stroke();g.shadowBlur=0;sparks(4,'#fff',2,4)},
  cross2:()=>{glow(64,64,56,'#bfe9ff',.3);blade(18,112,100,28,{w:7,gl:26});blade(110,112,28,28,{w:7,gl:26});
   for(const[x,y,x2,y2]of[[86,24,106,10],[100,38,118,30],[22,22,8,12]])line(x,y,x2,y2,3,'#fff');spark(64,64,12,'#fff');sparks(3,'#fff',2,4)},
  wind:()=>{glow(64,64,60,'#8ff0e0',.4);
   const rib=(pts,w,col)=>{for(let q=0;q<4;q++){g.beginPath();pts.forEach((p,k)=>k?g.bezierCurveTo(...p):g.moveTo(p[0],p[1]));g.lineWidth=w*(4-q)/4+(q?0:5);g.lineCap='round';g.strokeStyle=q?col[q-1]:DK;g.stroke()}};
   rib([[12,40],[40,16,86,18,104,34],[116,46,104,64,86,60]],10,['#6fd8cc','#a8f4ea','#ffffff']);
   rib([[16,72],[40,56,76,58,96,76],[108,88,100,106,80,102]],9,['#4cc0b8','#8eeadc','#f0fffc']);
   rib([[28,104],[50,92,70,96,84,108]],7,['#6fd8cc','#a8f4ea','#ffffff']);
   for(const[x,y,a]of[[100,18,.5],[22,56,-.4],[108,100,.9]]){g.save();g.translate(x,y);g.rotate(a);g.beginPath();g.ellipse(0,0,8,4,0,0,7);fin('#7cd88a',{lw:2});g.restore()}sparks(5,'#fff',2,4)},
  fan:()=>{glow(64,96,60,'#bfe9ff',.3);for(const a of[-1.15,-.58,0,.58,1.15]){const ex=64+Math.sin(a)*86,ey=108-Math.cos(a)*92;blade(64+Math.sin(a)*14,108-Math.cos(a)*14,ex,ey,{w:6.5,gl:18})}
   ell(64,108,11,11,lg(56,98,72,118,GOLD),{lw:3});ell(64,108,4,4,'#e04a5a',{ol:0});sparks(3,'#fff',2,4)},
  heart:()=>{glow(64,66,62,'#ff4a70',.65);heartP(64,60,1.45);fin(rg(64,68,70,[[0,'#ff8aa0'],[.45,'#e8284c'],[1,'#6a0820']],50,42,4),{glow:'#ff3a60',gb:20,lw:3.6});
   g.save();heartP(64,60,1.45);g.clip();g.beginPath();g.moveTo(22,72);g.lineTo(46,72);g.lineTo(54,52);g.lineTo(68,96);g.lineTo(78,66);g.lineTo(86,72);g.lineTo(108,72);g.lineWidth=7;g.lineJoin='round';g.strokeStyle='rgba(60,0,16,.7)';g.stroke();g.lineWidth=3.6;g.strokeStyle='#fff';g.shadowColor='#fff';g.shadowBlur=8;g.stroke();g.restore();
   ell(42,40,9,5,'rgba(255,255,255,.65)',{rot:-.6,ol:0});for(const[x,y]of[[102,24],[22,26],[108,92]]){line(x-6,y,x+6,y,3.4,'#7dff9a');line(x,y-6,x,y+6,3.4,'#7dff9a')}sparks(3,'#ffd6dc',2,4)},
  note:()=>{glow(64,64,60,'#ffd45a',.3);
   for(let q=0;q<3;q++){g.beginPath();g.moveTo(8,100-q*8);g.bezierCurveTo(30,86-q*8,38,112-q*8,60,98-q*8);g.strokeStyle=rgba('#cfe4ff',.5-q*.14);g.lineWidth=3;g.stroke()}
   for(const x of[40,92]){g.save();g.translate(x,92);g.rotate(-.35);ell(0,0,15,11,lg(-12,-10,12,10,GOLD),{lw:3,glow:'#ffd45a'});g.restore()}
   blade(52,96,52,16,{w:5,gl:0,col:METAL});blade(104,90,104,12,{w:5,gl:0,col:METAL});
   poly([[48,18],[108,6],[108,26],[48,38]],lg(0,10,0,38,GOLD),{lw:3,glow:'#ffd45a',gb:10});line(52,26,104,14,1.6,'rgba(255,255,255,.7)');sparks(5,'#fff',2,4)},
  dagger:()=>{glow(70,56,56,'#ff3a50',.4);ell(64,116,40,7,'rgba(0,0,0,.45)',{ol:0});
   blade(108,22,36,104,{w:7,gl:22});for(const[x,y,r]of[[30,112,5],[44,116,4],[22,100,4]]){g.beginPath();g.moveTo(x,y-r*1.8);g.quadraticCurveTo(x+r*1.1,y,x,y+r);g.quadraticCurveTo(x-r*1.1,y,x,y-r*1.8);fin('#e02038',{lw:2})}
   g.beginPath();g.moveTo(12,40);g.quadraticCurveTo(50,60,66,104);g.lineWidth=5;g.strokeStyle='rgba(255,90,100,.8)';g.lineCap='round';g.stroke();sparks(3,'#ffb0b8',2,4)},
  poison:()=>{glow(60,64,60,'#6cff3a',.5);
   for(const[x,y,r]of[[96,100,9],[108,82,6],[84,112,5],[26,94,7],[14,80,4]]){ell(x,y,r,r,rg(x,y,r,[[0,'rgba(220,255,200,.9)'],[1,'rgba(60,180,40,.6)']],x-r*.3,y-r*.3,1),{ol:'#2a7a1c',lw:2})}
   blade(106,20,34,96,{w:7,gl:22,col:[[0,'#e8ffd8'],[1,'#a8f080'],[2,'#4ca828'],[3,'#1c5a10']],glow:'#6cff3a'});
   for(const[x,y,r]of[[40,106,6],[52,112,5],[28,116,4]]){g.beginPath();g.moveTo(x,y-r*1.8);g.quadraticCurveTo(x+r*1.1,y,x,y+r);g.quadraticCurveTo(x-r*1.1,y,x,y-r*1.8);fin('#7cff48',{lw:2,glow:'#6cff3a'})}
   cloud(38,40,.62,'#4a8a2c');sparks(3,'#d8ffb0',2,4)},
  shadow:()=>{
   for(const[x,a]of[[20,.25],[44,.45],[68,.7]]){g.save();g.globalAlpha=a;g.translate(x,0);smooth([[0,34],[10,44],[12,70],[16,104],[0,96],[-14,104],[-12,70],[-10,44]].map(p=>[p[0]+22,p[1]+4]),'#8a5ad0',{ol:0,glow:'#8a5ad0',gb:14});g.restore()}
   glow(88,60,50,'#a070ff',.5);
   smooth([[88,20],[104,34],[106,52],[100,66],[110,100],[96,112],[88,98],[78,112],[66,100],[76,66],[70,52],[72,34]],lg(0,20,0,112,[[0,'#46286e'],[1,'#120820']]),{lw:3.2,glow:'#8a5ad0',gb:14});
   smooth([[88,30],[98,40],[96,56],[88,62],[80,56],[78,40]],'#05020a',{ol:0});
   for(const x of[83,93])poly([[x-5,44],[x+5,42],[x+4,48],[x-4,49]],'#ff4a70',{glow:'#ff4a70',gb:10,ol:0});
   line(70,70,100,84,3,'#e8e0ff');blade(86,90,112,60,{w:3,gl:0});sparks(4,'#d8c0ff',2,4)},
  eye:()=>{glow(64,64,62,'#a070ff',.55);
   for(let q=0;q<18;q++){const a=q*Math.PI/9;line(64+Math.cos(a)*50,64+Math.sin(a)*34,64+Math.cos(a)*58,64+Math.sin(a)*40,2.4,'rgba(200,170,255,.6)')}
   g.beginPath();g.moveTo(6,64);g.bezierCurveTo(28,20,100,20,122,64);g.bezierCurveTo(100,108,28,108,6,64);g.closePath();fin(lg(0,26,0,102,[[0,'#f4eeff'],[.5,'#d8ccf0'],[1,'#a898c8']]),{lw:3.6,glow:'#a070ff',gb:16});
   g.save();g.clip();sphere(64,64,28,'#8a4ad8',{ol:0});ell(64,64,22,22,rg(64,64,22,[[0,'rgba(255,255,255,0)'],[.55,'rgba(255,200,255,.4)'],[1,'rgba(20,0,40,.6)']]),{ol:0});ell(64,64,6,17,'#0a0214',{ol:0});ell(56,54,5,4,'rgba(255,255,255,.9)',{ol:0});g.restore();
   g.beginPath();g.moveTo(6,64);g.bezierCurveTo(28,20,100,20,122,64);g.lineWidth=5;g.strokeStyle=DK;g.stroke();
   for(const[x,y]of[[16,100],[112,98],[30,112],[100,112],[64,118]])ell(x,y,3,3,'rgba(190,150,255,.7)',{ol:0});sparks(3,'#fff',2,4)},
  skull:()=>{glow(64,64,60,'#e02840',.5);blade(64,128,64,8,{w:6,gl:18,col:METAL});
   for(const[x,y,r]of[[44,118,5],[88,116,6]]){g.beginPath();g.moveTo(x,y-r*1.8);g.quadraticCurveTo(x+r*1.1,y,x,y+r);g.quadraticCurveTo(x-r*1.1,y,x,y-r*1.8);fin('#e02038',{lw:2})}
   smooth([[64,22],[92,32],[100,56],[90,76],[86,92],[72,98],[56,98],[42,92],[38,76],[28,56],[36,32]],lg(0,22,0,98,[[0,'#fffaf0'],[.6,'#dcd2bc'],[1,'#8a7e68']]),{lw:3.4,glow:'#e02840',gb:14});
   for(const sd of[-1,1]){ell(64+sd*17,58,12,13,'#1a0408',{lw:2.4});ell(64+sd*17,60,6,7,'#ff3a50',{glow:'#ff3a50',gb:12,ol:0})}
   poly([[64,70],[71,84],[57,84]],'#2a1018',{lw:2});for(let x=48;x<82;x+=8)line(x,88,x,98,2.2,'#2a1018');line(48,94,80,94,2,'#2a1018');
   line(40,46,52,40,3,'rgba(255,255,255,.7)');sparks(3,'#ffb0b8',2,4)},
  fire:()=>{glow(64,64,64,'#ff7a28',.6);
   g.beginPath();g.moveTo(110,12);g.bezierCurveTo(88,18,60,36,36,64);g.lineTo(60,84);g.bezierCurveTo(80,60,98,40,110,12);g.closePath();fin(lg(110,12,40,76,[[0,'rgba(255,230,140,.2)'],[1,'rgba(255,100,30,.9)']]),{ol:0});
   flame(46,76,1.35,['#c81c14','#ff7a1c','#ffd84a','#fffbe0'],10);sphere(52,86,16,'#ffd070',{ol:0,glow:'#ffd070',gb:18});sparks(7,'#ffe9a0',2,5)},
  snow:()=>{glow(64,64,62,'#8fe0ff',.55);
   for(let q=0;q<6;q++){const a=q*Math.PI/3-Math.PI/2;g.save();g.translate(64,64);g.rotate(a);
    poly([[0,-4],[4,-30],[0,-54],[-4,-30]],lg(0,0,0,-54,[[0,'#ffffff'],[1,'#7ad4f8']]),{lw:2.6,glow:'#8fe0ff',gb:10});
    for(const[y,l]of[[-24,18],[-40,12]])for(const sd of[-1,1]){poly([[0,y],[sd*l*.5,y-l*.6],[sd*l,y-l*.9],[sd*l*.35,y+2]],lg(0,y,sd*l,y-l,[[0,'#e8fbff'],[1,'#6ac8f0']]),{lw:2})}g.restore()}
   sphere(64,64,11,'#d8f6ff',{glow:'#fff',gb:14});sparks(7,'#fff',2,4)},
  bolt:()=>{glow(64,64,64,'#ffe85a',.55);
   g.beginPath();g.moveTo(20,36);g.lineTo(42,40);g.lineTo(34,54);g.lineTo(60,52);g.lineTo(52,70);g.lineWidth=9;g.lineJoin='miter';g.strokeStyle=DK;g.stroke();g.lineWidth=4;g.strokeStyle='#fff3a0';g.shadowColor='#ffe85a';g.shadowBlur=10;g.stroke();g.shadowBlur=0;
   g.beginPath();g.moveTo(92,96);g.lineTo(104,78);g.lineTo(96,76);g.lineTo(112,56);g.lineWidth=9;g.strokeStyle=DK;g.stroke();g.lineWidth=4;g.strokeStyle='#fff3a0';g.stroke();
   bolt(64,62,1.35,.12);for(const[x,y]of[[22,36],[112,56],[40,70]])sphere(x,y,7,'#fff3a0',{glow:'#ffe85a',gb:14,lw:2});sparks(5,'#fff',2,4)},
  orb:()=>{glow(64,64,64,'#9a6aff',.6);
   sphere(64,64,38,'#7a4ae0',{glow:'#9a6aff',gb:22,lw:3.4});
   g.save();g.beginPath();g.arc(64,64,36,0,7);g.clip();g.strokeStyle='rgba(220,200,255,.45)';g.lineWidth=3;for(let q=0;q<3;q++){g.beginPath();g.ellipse(64,64,36,10+q*8,q*.6+.3,0,7);g.stroke()}g.restore();
   g.beginPath();g.ellipse(64,64,56,16,-.4,0,7);g.lineWidth=7;g.strokeStyle=DK;g.stroke();g.lineWidth=3.4;g.strokeStyle=lg(10,40,118,90,GOLD);g.shadowColor='#ffd45a';g.shadowBlur=8;g.stroke();g.shadowBlur=0;
   g.save();g.translate(64,64);g.rotate(-.4);g.font='bold 11px serif';g.fillStyle='#fff3b0';g.textAlign='center';['ᚠ','ᚦ','ᚱ','ᚲ','ᛉ'].forEach((r,q)=>{const a=q*1.26+.2;g.fillText(r,Math.cos(a)*52,Math.sin(a)*14+4)});g.restore();sparks(5,'#e8dcff',2,4)},
  meteor:()=>{glow(64,64,64,'#ff7a28',.5);
   g.beginPath();g.moveTo(124,4);g.bezierCurveTo(100,10,70,30,40,60);g.lineTo(62,86);g.bezierCurveTo(90,60,116,34,124,4);g.closePath();fin(lg(124,4,48,76,[[0,'rgba(255,220,120,.1)'],[.6,'rgba(255,130,30,.85)'],[1,'rgba(255,60,20,1)']]),{ol:0});
   flame(70,56,.9,['#d8261a','#ff8a1e','#ffe27a','#fffbe0'],14);
   smooth([[26,64],[40,48],[62,52],[78,66],[76,92],[56,108],[34,102],[22,84]],lg(20,50,80,110,[['0','#c47a5a'],[.5,'#6a3a30'],[1,'#2a1410']].map(a=>[+a[0],a[1]])),{lw:3.4,glow:'#ff7a28',gb:16});
   for(const[x,y,r]of[[40,76,6],[58,92,5],[56,66,4]])ell(x,y,r,r*.75,'#3a1c18',{lw:1.6});smooth([[30,66],[44,52],[58,56],[40,66]],'rgba(255,170,90,.6)',{ol:0});
   for(const[x,y]of[[100,80],[110,50],[92,104]])spark(x,y,5,'#ffc060');sparks(3,'#ffd8a0',2,4)},
  totemh:()=>totem('#6cff8a',()=>{glow(64,24,34,'#6cff8a',.8);for(const sd of[-1,1]){g.save();g.translate(64+sd*8,26);g.rotate(sd*.7);g.beginPath();g.ellipse(0,-10,7,13,0,0,7);fin(lg(0,-22,0,4,[[0,'#bfffc8'],[1,'#2e9a40']]),{lw:2.2,glow:'#6cff8a',gb:10});g.restore()}
   line(56,18,72,18,5,'#e8fff0');line(64,10,64,26,5,'#e8fff0');sparks(4,'#d8ffe0',2,4)}),
  totemf:()=>totem('#ff8a30',()=>{glow(64,22,40,'#ff7a28',.9);flame(64,26,.78,['#d8261a','#ff8a1e','#ffe27a','#fffbe0']);sparks(5,'#ffd8a0',2,4)}),
  wolf:()=>{glow(64,64,62,'#9fd8ff',.5);wolfHead(64,66,1.25,'#cfe0f2','#3ab4ff');sparks(5,'#e0f4ff',2,4)},
  storm:()=>{glow(64,50,60,'#8a9ad0',.4);
   for(const[x,y]of[[34,84],[54,92],[78,86],[96,94],[110,80],[24,102]]){line(x,y,x-5,y+14,2.6,'rgba(160,200,255,.8)')}
   bolt(40,70,.95,.15);bolt(88,68,.8,-.1);cloud(64,36,1.5,'#6a78a0');
   for(const[x,y]of[[40,84],[88,76]])glow(x,y,16,'#fff3a0',.7);sparks(3,'#fff',2,4)},
  cross:()=>{glow(64,64,64,'#7dff9a',.55);
   g.beginPath();g.roundRect(48,10,32,108,8);g.fillStyle='#000';const cr=()=>{g.beginPath();g.roundRect(46,12,36,104,9);g.roundRect(14,46,100,36,9)};
   cr();g.lineWidth=7;g.strokeStyle=DK;g.stroke();cr();g.fillStyle=lg(0,12,0,116,[[0,'#fffff0'],[.5,'#d4f4da'],[1,'#8cc89a']]);g.shadowColor='#7dff9a';g.shadowBlur=18;g.fill();g.shadowBlur=0;
   g.beginPath();g.roundRect(52,18,24,92,5);g.roundRect(20,52,88,24,5);g.fillStyle=lg(0,12,0,116,[[0,'#7ee89a'],[1,'#2e9a50']]);g.fill();
   ell(64,64,13,13,rg(64,64,13,[[0,'#fff'],[1,'#7dff9a']]),{lw:2});
   for(const[x,y]of[[22,22],[106,24],[104,106],[24,104]]){line(x-5,y,x+5,y,3,'#c8ffd4');line(x,y-5,x,y+5,3,'#c8ffd4')}sparks(3,'#fff',2,4)},
  ray:()=>{glow(64,100,60,'#ffd45a',.6);
   g.beginPath();g.moveTo(40,0);g.lineTo(88,0);g.lineTo(112,104);g.lineTo(16,104);g.closePath();g.fillStyle=lg(0,0,0,104,[[0,'rgba(255,248,200,.95)'],[1,'rgba(255,214,90,.25)']]);g.fill();
   g.beginPath();g.moveTo(54,0);g.lineTo(74,0);g.lineTo(84,104);g.lineTo(44,104);g.closePath();g.fillStyle=lg(0,0,0,104,[[0,'rgba(255,255,255,1)'],[1,'rgba(255,255,255,.35)']]);g.fill();
   g.beginPath();g.ellipse(64,106,50,12,0,0,7);fin('rgba(255,232,150,.7)',{ol:'#fff6c0',lw:2.4,glow:'#ffd45a',gb:16});g.beginPath();g.ellipse(64,106,28,6,0,0,7);g.fillStyle='#fff';g.fill();
   spark(64,14,14,'#fff');for(const[x,y]of[[30,60],[100,70],[44,90],[84,40],[70,80]])spark(x,y,4+((x+y)%3),'#fff6c0')},
  halo:()=>{glow(64,64,64,'#ffd45a',.5);
   for(let q=0;q<16;q++){const a=q*Math.PI/8;line(64+Math.cos(a)*34,40+Math.sin(a)*30,64+Math.cos(a)*(q%2?46:56),40+Math.sin(a)*(q%2?40:49),3.2,'rgba(255,235,150,.8)')}
   smooth([[64,66],[84,72],[104,92],[108,124],[20,124],[24,92],[44,72]],lg(0,66,0,124,[[0,'#f4f0ff'],[1,'#8a82b4']]),{lw:3.4});
   smooth([[64,38],[76,44],[78,58],[70,70],[58,70],[50,58],[52,44]],lg(0,40,0,70,[[0,'#ffe8cc'],[1,'#d4a07c']]),{lw:3});
   g.beginPath();g.ellipse(64,24,26,8,0,0,7);g.lineWidth=11;g.strokeStyle=DK;g.stroke();g.lineWidth=6.5;g.strokeStyle=lg(38,0,90,0,GOLD);g.shadowColor='#ffd45a';g.shadowBlur=18;g.stroke();g.shadowBlur=0;
   line(46,86,82,86,3,'rgba(255,214,90,.9)');sparks(5,'#fff6c0',2,4)},
  dove:()=>{glow(64,64,62,'#fff6c0',.55);
   for(let q=0;q<3;q++){g.beginPath();g.arc(64,66,48+q*9,Math.PI*1.1,Math.PI*1.9);g.lineWidth=2.4;g.strokeStyle=rgba('#ffe9a0',.65-q*.2);g.stroke()}
   for(let q=0;q<6;q++)feather(70,62,60-q*3,-1.7+q*.17,9-q*.5,['#ffffff','#d8e2f4']);
   smooth([[104,70],[96,56],[84,52],[76,60],[44,74],[24,100],[48,92],[72,92],[90,86],[100,82]],lg(0,52,0,100,[['0','#ffffff'],['1','#c8d6ec']].map(a=>[+a[0],a[1]])),{lw:3.2});
   for(let q=0;q<4;q++)feather(50,82,44-q*4,2.9-q*.14,6,['#ffffff','#c0cee6']);
   ell(100,60,9,8,'#fff',{lw:2.6});ell(103,58,2,2,DK,{ol:0});poly([[108,60],[120,64],[108,67]],'#f0a030',{lw:2});
   g.beginPath();g.moveTo(40,104);g.bezierCurveTo(58,112,86,110,112,100);g.lineWidth=3.4;g.strokeStyle='#4a9a3c';g.stroke();for(const[x,y,a]of[[60,110,.5],[78,110,-.6],[94,106,.4],[106,102,-.5]]){g.save();g.translate(x,y);g.rotate(a);g.beginPath();g.ellipse(0,-5,5,9,0,0,7);fin('#7cd88a',{lw:1.8});g.restore()}sparks(4,'#fff',2,4)},
  target:()=>{glow(64,64,62,'#ff5a4a',.35);
   ell(64,66,50,50,'#e0463a',{lw:3.4});ell(64,66,40,40,'#f4f0e8',{lw:2.4});ell(64,66,30,30,'#e0463a',{lw:2.4});ell(64,66,20,20,'#f4f0e8',{lw:2.4});ell(64,66,10,10,'#e0463a',{lw:2.4});
   g.beginPath();g.arc(64,66,50,Math.PI*1.05,Math.PI*1.4);g.lineWidth=4;g.strokeStyle='rgba(255,255,255,.6)';g.stroke();
   arrow(112,16,66,64,{fl:'#ffd45a',trail:24,tc:'#fff'});sparks(3,'#fff',2,4)},
  arrows:()=>{glow(64,64,60,'#ffe9a0',.3);arrow(16,120,50,16,{trail:30});arrow(42,122,102,38,{trail:30});arrow(64,126,122,84,{trail:30});sparks(4,'#fff',2,4)},
  trap:()=>{glow(64,86,60,'#cfd8e8',.3);
   g.beginPath();g.ellipse(64,98,54,18,0,0,7);fin(lg(0,80,0,116,[[0,'#8a94a8'],[1,'#3a4254']]),{lw:3.2});g.beginPath();g.ellipse(64,98,40,11,0,0,7);fin('#1a1e2a',{lw:2});
   for(const sd of[-1,1]){g.beginPath();g.ellipse(64,92,40,50,0,sd>0?Math.PI*1.5:Math.PI,sd>0?Math.PI*2:Math.PI*1.5);g.lineWidth=11;g.lineCap='butt';g.strokeStyle=DK;g.stroke();g.lineWidth=6;g.strokeStyle=lg(0,40,0,92,METAL);g.stroke();
    for(let q=0;q<5;q++){const a=(sd>0?1.55:1.05)*Math.PI+q*.1*Math.PI*(sd>0?1:1)+.04;const x=64+Math.cos(a)*40,y=92+Math.sin(a)*50;poly([[x-4,y+3],[x+(sd>0?-6:6)*0,y-13],[x+4,y+3]],'#f0f4fa',{lw:2})}}
   ell(64,98,9,5,lg(0,93,0,103,GOLD),{lw:2.4});line(64,103,64,120,3,'#5a6278');sparks(3,'#fff',2,4)},
  boot:()=>{glow(60,70,60,'#ffd45a',.35);
   for(const[y,l]of[[40,30],[58,40],[76,32]]){line(6,y,6+l,y,4,'rgba(255,255,255,.75)');}
   smooth([[44,16],[76,16],[78,70],[110,82],[116,104],[108,114],[40,114],[38,70]],lg(30,0,110,110,[[0,'#c88a52'],[.5,'#8a5430'],[1,'#3e2214']]),{lw:3.6});
   g.beginPath();g.roundRect(42,12,38,16,4);fin(lg(0,12,0,28,GOLD),{lw:2.6});line(46,44,76,44,2,'rgba(30,16,8,.6)');line(46,56,76,56,2,'rgba(30,16,8,.6)');
   for(const y of[36,48,60])line(48,y,74,y+4,2,'#e8d2a8');
   g.beginPath();g.moveTo(40,112);g.lineTo(112,112);g.lineWidth=7;g.strokeStyle='#2a1810';g.stroke();
   for(const sd of[0,1]){g.save();g.translate(46,38);g.rotate(-2.4-sd*.5);for(let q=0;q<4;q++)feather(0,0,38-q*5,-.2+q*.22,7-q*.6,['#ffffff','#cfd9ec']);g.restore()}sparks(3,'#fff',2,4)},
  berserk:()=>{glow(64,70,64,'#ff3a28',.65);flame(64,78,2.2,['#a8100c','#e83a1c','#ff8a30','#ffd070'],0);
   ell(64,60,22,22,rg(64,60,22,[[0,'rgba(255,255,255,.0)'],[1,'rgba(255,60,40,.0)']]),{ol:0});
   axe(52,86,-.9,1.05,'#ff6a40');
   for(const sd of[-1,1]){poly([[64+sd*10,16],[64+sd*26,12],[64+sd*22,22],[64+sd*10,24]],'#fff',{lw:2});ell(64+sd*18,18,2.6,2.6,'#e02a3a',{glow:'#ff3a28',gb:8,ol:0})}sparks(6,'#ffd0a0',2,5)},
  smite:()=>{glow(64,64,64,'#fff6c0',.65);
   cloud(64,22,1.6,'#d8d0a8');for(let q=0;q<12;q++){const a=q*Math.PI/6;line(64+Math.cos(a)*26,86+Math.sin(a)*26,64+Math.cos(a)*(q%2?36:48),86+Math.sin(a)*(q%2?36:48),3,'rgba(255,240,170,.8)')}
   ring(64,100,32,4,'#ffe27a','#ffd45a');bolt(64,60,1.6,0,'#fff6c0');ell(64,106,22,6,'rgba(255,255,255,.8)',{ol:0});sparks(5,'#fff',2,5)},
  blades:()=>{glow(64,64,62,'#ffffff',.3);
   for(let q=0;q<8;q++){const a=q*Math.PI/4+.2;g.save();g.translate(64,64);g.rotate(a);blade(20,0,56,0,{w:5.4,gl:6});g.restore()}
   g.beginPath();g.arc(64,64,34,0,7);g.lineWidth=3;g.strokeStyle='rgba(220,240,255,.55)';g.stroke();
   sphere(64,64,13,'#cfe0ff',{glow:'#fff',gb:18});sparks(5,'#fff',2,4)},
  slashes:()=>{glow(64,64,60,'#ff2a40',.45);
   for(const[o,a]of[[-26,.7],[0,1],[26,.7]]){g.save();g.translate(64+o,64);g.rotate(.5);g.beginPath();g.moveTo(-18,-62);g.bezierCurveTo(18,-36,30,30,-6,62);g.bezierCurveTo(10,28,2,-30,-18,-62);g.closePath();fin(lg(-18,0,20,0,[[0,'#ffffff'],[.5,'#ffd0d4'],[1,'#e02040']]),{glow:'#ff2a40',gb:16,lw:3});g.restore()}
   for(const[x,y]of[[22,24],[106,100],[100,26]]){g.beginPath();g.moveTo(x,y-5);g.quadraticCurveTo(x+4,y,x,y+6);g.quadraticCurveTo(x-4,y,x,y-5);fin('#e02038',{lw:1.6})}sparks(4,'#ffb0b8',2,4)},
  hole:()=>{glow(64,64,64,'#9a5aff',.55);
   for(let q=0;q<4;q++){g.beginPath();g.ellipse(64,64,58-q*10,22-q*3.5,-.4,0,7);g.lineWidth=7-q;g.strokeStyle=['rgba(255,150,60,.85)','rgba(220,110,230,.85)','rgba(150,100,255,.9)','rgba(200,170,255,.95)'][q];g.shadowColor='#9a5aff';g.shadowBlur=10;g.stroke()}g.shadowBlur=0;
   g.save();g.translate(64,64);for(let q=0;q<3;q++){g.rotate(2.1);g.beginPath();g.moveTo(0,0);g.bezierCurveTo(14,-26,40,-30,56,-16);g.lineWidth=5;g.strokeStyle='rgba(190,150,255,.5)';g.stroke()}g.restore();
   ell(64,64,26,26,rg(64,64,26,[[0,'#000'],[.75,'#06020e'],[1,'#3a1a6a']]),{ol:'#c9a0ff',lw:2.6,glow:'#c9a0ff',gb:14});
   g.beginPath();g.ellipse(64,64,58,22,-.4,Math.PI*.1,Math.PI*.9);g.lineWidth=5;g.strokeStyle='rgba(255,210,150,.9)';g.stroke();sparks(8,'#e8dcff',1.5,3.5)},
  spirit:()=>{glow(64,64,64,'#6cf0ff',.7);
   ring(64,64,52,3.6,'rgba(160,240,255,.9)','#6cf0ff');ring(64,64,44,2,'rgba(160,240,255,.5)');
   for(let q=0;q<8;q++){const a=q*Math.PI/4;ell(64+Math.cos(a)*52,64+Math.sin(a)*52,3.4,3.4,'#e0fbff',{ol:0,glow:'#6cf0ff',gb:8})}
   wolfHead(64,68,1.18,'#bfeaff','#7affff');
   for(const[x,y]of[[16,100],[112,98],[110,26],[18,28]]){g.beginPath();g.moveTo(x,y-9);g.quadraticCurveTo(x+7,y,x+3,y+9);g.quadraticCurveTo(x,y+4,x-3,y+9);g.quadraticCurveTo(x-7,y,x,y-9);g.fillStyle='rgba(190,250,255,.7)';g.fill()}sparks(4,'#fff',2,4)},
  dome2:()=>{glow(64,70,64,'#fff2a0',.7);
   g.beginPath();g.moveTo(6,108);g.bezierCurveTo(6,2,122,2,122,108);g.closePath();fin(rg(64,40,72,[[0,'rgba(255,252,220,.8)'],[.7,'rgba(255,224,120,.42)'],[1,'rgba(240,170,40,.6)']]),{ol:'#fff0b0',lw:3.4,glow:'#ffd45a',gb:20});
   g.save();g.clip();for(let q=0;q<16;q++){const a=Math.PI+q*Math.PI/15;line(64,108,64+Math.cos(a)*80,108+Math.sin(a)*80,1.4,'rgba(255,246,190,.5)')}g.restore();
   g.beginPath();g.ellipse(64,108,58,10,0,0,7);fin('rgba(255,224,120,.5)',{ol:'#fff0b0',lw:2.4});
   g.beginPath();g.roundRect(56,40,16,56,4);g.roundRect(40,56,48,16,4);fin(lg(0,40,0,96,GOLD),{lw:3,glow:'#fff6c0',gb:14});
   g.beginPath();g.arc(64,100,70,Math.PI*1.2,Math.PI*1.42);g.lineWidth=5;g.strokeStyle='rgba(255,255,255,.8)';g.lineCap='round';g.stroke();sparks(6,'#fff',2,5)},
  snipe:()=>{glow(64,64,62,'#ff4a3a',.5);
   ring(64,64,48,4,'#ff5a4a','#ff3a2a');ring(64,64,28,3,'rgba(255,226,200,.9)');
   for(const[x1,y1,x2,y2]of[[64,6,64,36],[64,92,64,122],[6,64,36,64],[92,64,122,64]])line(x1,y1,x2,y2,4,'#ffe9d0');
   ell(64,64,7,7,'#ff3a2a',{glow:'#ff3a2a',gb:14,lw:2});
   arrow(120,8,70,58,{fl:'#ffd45a',trail:34,tc:'#ffd8a0'});sparks(4,'#fff',2,4)},
  rain:()=>{glow(64,100,56,'#ffe9a0',.25);
   cloud(64,22,1.55,'#586088');
   arrow(30,44,18,96,{trail:26});arrow(52,48,44,108,{trail:26});arrow(76,44,70,104,{trail:26});arrow(98,48,96,98,{trail:26});
   g.beginPath();g.ellipse(64,114,52,8,0,0,7);fin('rgba(255,233,160,.3)',{ol:'rgba(255,233,160,.8)',lw:2});sparks(3,'#fff',2,4)}
 };
 (G_[s.g]||G_.axe)();
 g.restore();
 /* рамка: чем выше ранг умения, тем богаче */
 const ult=i===5,fr=ult?GOLD:[[0,'#e8d8a8'],[.4,'#b79a58'],[.8,'#7a5e2a'],[1,'#4a3414']];
 g.beginPath();g.roundRect(2,2,S-4,S-4,12);g.lineWidth=5;g.strokeStyle=lg(0,0,S,S,fr);g.stroke();
 g.beginPath();g.roundRect(5.5,5.5,S-11,S-11,9);g.lineWidth=1.6;g.strokeStyle='rgba(0,0,0,.65)';g.stroke();
 g.beginPath();g.roundRect(7,7,S-14,S-14,8);g.lineWidth=1;g.strokeStyle='rgba(255,240,200,.35)';g.stroke();
 for(const[x,y]of[[8,8],[S-8,8],[8,S-8],[S-8,S-8]]){g.beginPath();g.arc(x,y,ult?5:3.6,0,7);g.fillStyle=lg(x-4,y-4,x+4,y+4,GOLD);g.fill();g.lineWidth=1.4;g.strokeStyle=DK;g.stroke()}
 if(ult){g.beginPath();g.roundRect(2,2,S-4,S-4,12);g.lineWidth=2;g.strokeStyle='rgba(255,230,140,.9)';g.shadowColor='#ffd45a';g.shadowBlur=8;g.stroke();g.shadowBlur=0}
 return c}
/* ===== СНАРЯЖЕНИЕ: уровни, ранги, сеты, источники. Подключается после classes.js ===== */
const MAXLV=50,SIDE_LV=49;
const NOUN={sword:'Клинок',axe:'Секира',hammer:'Молот',dagger:'Кинжалы',wand:'Жезл',staff:'Посох',totem:'Тотем',bow:'Лук',plate:'Латы',leather:'Куртка',robe:'Мантия',helm:'Шлем',hat:'Шляпа',hood:'Капюшон',legs:'Поножи',boots:'Сапоги',shield:'Щит',cape:'Плащ',gloves:'Перчатки'};
const SLOT_OF={sword:'weapon',axe:'weapon',hammer:'weapon',dagger:'weapon',wand:'weapon',staff:'weapon',totem:'weapon',bow:'weapon',plate:'armor',leather:'armor',robe:'armor',helm:'helm',hat:'helm',hood:'helm',legs:'legs',boots:'boots',shield:'shield',cape:'cape',gloves:'hands'};
/* какая характеристика идёт на вещи */
const FAM_STAT={sword:'str',axe:'str',hammer:'str',dagger:'agi',bow:'agi',wand:'int',staff:'int',totem:'int',plate:'vit',leather:'agi',robe:'int',helm:'vit',hat:'int',hood:'agi',legs:'vit',boots:'agi',shield:'vit',cape:'vit',gloves:'agi'};
const WEIGHT={weapon:1,armor:1,legs:.6,helm:.55,shield:.8,boots:.35,cape:.3,hands:.3};
const QUALITY=[.5,.75,1,1.35,1.8,2.5,3.4],PRICE=[2,9,24,0,0,0,0];
const SRC=['Магазин и редкая добыча','Редкая добыча и магазин','Только магазин','Боссы и задания','Цепочки заданий и боссы','Рейд-босс и задание на него','Лавка PvP (1 осколок Ашгара)'];
const SETS={};
const ITEMS={};
function addItem(id,fam,r,lvl,name,x={}){const slot=SLOT_OF[fam],w=WEIGHT[slot],q=QUALITY[r];
 const v={fam,slot,r,lvl,name,atk:0,def:0,stats:{},price:Math.round(PRICE[r]*(10+lvl*5)*(.4+w)),...x};
 if(slot==='weapon')v.atk=Math.round((8+lvl*3)*q);else v.def=Math.round((6+lvl*3)*q*w)+1;
 if(r>0){const n=Math.max(1,Math.round((2+lvl*.4)*q*w));v.stats[x.stat||FAM_STAT[fam]]=n;if(slot!=='weapon')v.stats.vit=(v.stats.vit||0)+Math.max(1,Math.round(n*(r>=3?.45:.3)))}
 ITEMS[id]=v}
const FAMS=Object.keys(NOUN);
/* серые: 7 ступеней с 1 по 19 уровень; зелёные: 5, 10, 15, 20 */
const GREY=[[1,'новичка'],[4,'бродяги'],[7,'ополченца'],[10,'наёмника'],[13,'странника'],[16,'дозорного'],[19,'ветерана']];
const GREEN=[[5,'егеря'],[10,'следопыта'],[15,'сержанта'],[20,'рыцаря']];
const GREY_CLOTH=['#77706a','#7a6450','#6a7064','#6c6a7a','#80605a','#5e6a70','#70685a'];
for(const f of FAMS){GREY.forEach(([l,n],i)=>addItem(`${f}.0.${l}`,f,0,l,`${NOUN[f]} ${n}`,{pal:{...RANKS[0],cloth:GREY_CLOTH[i]}}));
 GREEN.forEach(([l,n])=>addItem(`${f}.1.${l}`,f,1,l,`${NOUN[f]} ${n}`))}
/* ступени сетов: синие 10/15/20, фиол 23/26/30, голд 32/38, мифик 40 */
const TIERS=[['b10',2,10,1],['b15',2,15,1.08],['b20',2,20,1.15],['p15',3,23,1.22],['p22',3,26,1.36],['p29',3,30,1.52],['g32',4,32,1.75],['g36',4,38,1.98],['m40',5,40,2.6]];
const SETNAME={
 barb:['Шкуры налётчика','Волчья стая','Северный ветер','Ярость вождя','Гнев ярла','Пламя берсерка','Громовой ярл','Кровь титанов','Рагнарёк'],
 pala:['Обет послушника','Гарнизон','Серебряный лев','Стража собора','Щит ордена','Святой караул','Длань света','Бастион небес','Завет архангела'],
 dancer:['Шаг тени','Сумеречный клинок','Ночной вихрь','Шёпот стали','Алый вихрь','Серебряный змей','Золотой шторм','Лунная сталь','Танец Бездны'],
 rogue:['Тихий след','Переулки','Чёрный кот','Ночная жатва','Паучий шёлк','Багровая луна','Шёпот смерти','Тень короля','Пустота'],
 mage:['Ученик башни','Морозный узор','Звёздная пыль','Круг астрологов','Арканум','Зеркало эфира','Ледяной венец','Буря эфира','Сердце кометы'],
 shaman:['Лесной странник','Мох и кора','Шёпот листвы','Дух оленя','Осенний хранитель','Лунная чаща','Совиный страж','Гнев пущи','Сердце леса'],
 priest:['Белый обет','Тихая молитва','Колокол надежды','Хор храма','Чаша милости','Венец смирения','Свет паломника','Нимб хранителя','Божественная песнь'],
 archer:['Егерская тропа','Лесной дозор','Меткий охотник','Соколиная охота','Стальное перо','Лунный стрелок','Ветер степей','Крылья грифона','Последний выстрел']};
/* расцветка ткани и камней по классу; золотые ступени отличаются отделкой */
const TINT={barb:['#8c2a1e','#ffb04a'],pala:['#2e4f9e','#8fe8ff'],dancer:['#4b505c','#d8403c'],rogue:['#43205e','#d07aff'],mage:['#24348e','#6fd8ff'],shaman:['#2c6a2e','#b8ff6a'],priest:['#b8b0d8','#fff2a0'],archer:['#5c6a22','#ffe27a']};
const TRIM={b15:'#e6c27a',b20:'#9ff0ff',p22:'#d8dcea',p29:'#ff9ad0',g32:'#ffe08a',g36:'#f6fbff'};
const ROLE={barb:'tank',pala:'tank',dancer:'dd',rogue:'dd',mage:'dd',shaman:'sup',priest:'sup',archer:'dd'};
const CLASS_STAT={barb:'str',pala:'vit',dancer:'agi',rogue:'agi',mage:'int',shaman:'int',priest:'int',archer:'agi'};
function bonuses(cls,m){const p=v=>Math.round(v*m);
 return ROLE[cls]==='tank'?{2:{hpP:p(8)},4:{defP:p(12)},6:{atkP:p(10),dr:p(6)}}
  :ROLE[cls]==='sup'?{2:{hpP:p(7)},4:{healP:p(14)},6:{cdr:p(8),atkP:p(6)}}
  :{2:{atkP:p(6)},4:{crit:p(4)},6:{atkP:p(10),hpP:p(6)}}}
for(const c in CLASSES){const C=CLASSES[c];
 TIERS.forEach(([key,r,lvl,m],i)=>{const id=`${c}.${key}`,[cloth,gem]=TINT[c],set=SETS[id]={id,cls:c,key,r,lvl,name:SETNAME[c][i],bonus:bonuses(c,m),pieces:{}};
  const pal={...RANKS[r],cloth,gem,...(TRIM[key]?{trim:TRIM[key]}:{}),...(r===5?{cloth}:{})};
  const fams=[...C.weapon,C.armor[0],C.helm[0],'legs','boots','cape','gloves',...(C.shield?['shield']:[])];
  for(const f of fams){const iid=`${id}.${f}`;addItem(iid,f,r,lvl,`${NOUN[f]} «${set.name}»`,{set:id,pal,cls:c,stat:SLOT_OF[f]==='weapon'||SLOT_OF[f]==='armor'?(C.magic?'int':CLASS_STAT[c]==='vit'?'str':CLASS_STAT[c]):CLASS_STAT[c]});
   (set.pieces[SLOT_OF[f]]=set.pieces[SLOT_OF[f]]||[]).push(iid)}})}
/* украшения: реликвия, кольцо, ожерелье; четыре варианта по характеристикам */
const JEW={relic:['Реликвия',1.4],ring:['Кольцо',1],neck:['Ожерелье',1.15]};
const JMAT=['Медное','Серебряное','Сапфировое','Аметистовое','Золотое','Мифическое'];
const JNAME={str:'силы',vit:'стойкости',agi:'ловкости',int:'мудрости'};
const JSTAT=cls=>CLASS_STAT[cls];
{const combos=new Set();for(const[l]of GREY)combos.add('0.'+l);for(const[l]of GREEN)combos.add('1.'+l);for(const[,r,l]of TIERS)combos.add(r+'.'+l);
 for(const slot in JEW)for(const c of combos){const[r,lvl]=c.split('.').map(Number);for(const st in JNAME){
  const id=`${slot}.${r}.${lvl}.${st}`,mul=JEW[slot][1],n=Math.max(1,Math.round((2+lvl*.4)*QUALITY[r]*mul));
  ITEMS[id]={fam:slot,slot,r,lvl,name:`${JMAT[r]} ${JEW[slot][0].toLowerCase()} ${JNAME[st]}`,atk:0,def:0,stats:{[st]:n},price:Math.round((PRICE[r]||0)*(10+lvl*5)*(.4+mul*.5)),jewel:1};
  if(r>=1&&st!=='vit')ITEMS[id].stats.vit=(ITEMS[id].stats.vit||0)+Math.max(1,Math.round(n*(r>=3?.45:.3)))}}}
const jewel=(slot,r,lvl,cls)=>{const id=`${slot}.${r}.${lvl}.${JSTAT(cls)}`;return ITEMS[id]?id:null};
const sellPrice=id=>{const v=ITEMS[id];return Math.max(1,Math.round((v.price||v.lvl*v.r*14)*.35))};
/* скрытые образцы внешнего вида для жителей и превью */
for(const f of FAMS)for(let r=0;r<6;r++)ITEMS[f+r]={fam:f,slot:SLOT_OF[f],r,lvl:1,name:NOUN[f],atk:0,def:0,stats:{},price:0,hidden:true};

const usable=(id,cls)=>{const v=ITEMS[id],C=CLASSES[cls];if(v.cls&&(Array.isArray(v.cls)?!v.cls.includes(cls):v.cls!==cls))return false;return v.slot==='weapon'||v.slot==='armor'||v.slot==='helm'?C[v.slot].includes(v.fam):v.slot==='shield'?!!C.shield:true};
/* ===== КАТАЛОГ ДИЗАЙНОВ ОРУЖИЯ: у каждой вещи свой облик и своё имя ===== */
const sw=(n,sh,L,w,g,p,m,a,h,o={})=>({n,k:'sword',sh,L,w,g,p,m,a,h,...o});
const dg=(n,sh,L,w,g,p,m,a,h,o={})=>({n,k:'dagger',sh,L,w,g,p,m,a,h,...o});
const ax=(n,sh,L,w,m,a,h,o={})=>({n,k:'axe',sh,L,w,m,a,h,...o});
const hm=(n,sh,L,w,m,a,h,o={})=>({n,k:'hammer',sh,L,w,m,a,h,...o});
const st=(n,sh,L,m,a,o={})=>({n,k:'staff',sh,L,m,a,...o});
const wn=(n,sh,L,m,a,o={})=>({n,k:'wand',sh,L,m,a,...o});
const tt=(n,sh,L,m,a,o={})=>({n,k:'totem',sh,L,m,a,...o});
const bw=(n,sh,L,m,a,o={})=>({n,k:'bow',sh,L,m,a,...o});
const WD={
 sword:[
  [sw('Ржавый гладиус','leaf',22,3,'bar','ball','#8a7e72','#8a5a3a','#7a5a3a',{fx:'rust'}),
   sw('Стальной меч','str',27,2.4,'bar','ball','#b4bcc8','#6a7078','#4a4a52'),
   sw('Грубый фальшион','falc',25,2.6,'bow','cap','#9a9288','#8a6a4a','#7a6a50',{fx:'rust'}),
   sw('Короткий клинок','str',20,2.2,'disc','cap','#a8a8a0','#7a6a58','#6a5038'),
   sw('Тесак ополчения','cleave',22,2.2,'bar','ring','#9aa0a8','#6a5a48','#5a4030'),
   sw('Солдатский палаш','kat',28,2,'hook','cap','#b8c0c8','#9a8a58','#5a3a2a',{cv:.8}),
   sw('Меч ветерана','great',30,2.2,'cross','ball','#c0c8d4','#8a8f98','#3a3a44')],
  [sw('Кривой скимитар','scim',28,2.4,'hook','tassel','#cfd8e0','#c8a040','#7a4a2a',{cv:1}),
   sw('Костяной клинок','bone',28,2.6,'bone','bone','#e6dcc0','#c8b890','#8a6a44',{cv:1,j:1.6,js:1}),
   sw('Тяжёлый полуторник','great',32,2.2,'cross','star','#b0b8c0','#6a7078','#3a3238'),
   sw('Рыцарский меч','str',30,2.3,'bar','ball','#dfe6ee','#d0a040','#5a2a2a',{gm:1})],
  [sw('Меч Солнца','wing',30,2.6,'sun','star','#f4d06a','#ffd45a','#5a3a1a',{fx:'rune'}),
   sw('Клинок Бури','zig',30,2.4,'cross','gem','#9ad8f8','#5ab8ff','#2a3a5a',{fx:'bolt',j:2}),
   sw('Ядовитый шип','thorn',30,2.2,'thorn','fang','#3a2a3a','#7ad048','#2a3a2a',{fx:'poison',cv:1.2}),
   sw('Ледяное жало','stil',31,1.8,'wing','gem','#cfeeff','#8ad8ff','#3a4a5a',{fx:'frost'}),
   sw('Серебряный дозор','str',30,2.5,'claw','ring','#e0e8f0','#9aa8bc','#3a3a48',{gm:1}),
   sw('Кровавый зубец','zig',30,2.6,'claw','fang','#8a2430','#c03040','#2a1418',{fx:'blood',j:1.6,js:2})],
  [sw('Рассекатель Бездны','wave',32,2.8,'claw','gem','#4a3a6a','#c070ff','#1e1630',{fx:'void',gm:2,cv:1}),
   sw('Тёмный палаш','kat',33,2.2,'hook','fang','#3a3448','#9a70d0','#1e1a28',{fx:'void',cv:1.6}),
   sw('Клинок Затмения','great',33,2.6,'disc','star','#2a2840','#ffd070','#1a1626',{fx:'rune'}),
   sw('Меч Грозовой ночи','zig',32,2.6,'wing','gem','#7a8ad8','#d0e0ff','#222a4a',{fx:'bolt',j:2.2}),
   sw('Аметистовый клинок','leaf',30,3.2,'cross','gem','#c8a0f0','#e8d0ff','#3a2a5a',{fx:'holy',gm:2}),
   sw('Призрачный меч','kris',31,2.2,'bone','tassel','#b8e8e0','#7affd8','#2a4a48',{fx:'frost',cv:1})],
  [sw('Небесный Рассвет','wing',36,3,'wing','star','#fff0b8','#ffe27a','#d8c8a0',{fx:'holy',gm:2}),
   sw('Золотой рассекатель','great',35,3,'sun','ball','#e8c050','#ffd45a','#5a3a1a',{fx:'rune'}),
   sw('Клинок Королей','str',36,2.6,'cross','gem','#f4e4a8','#d0a030','#4a1a22',{gm:2}),
   sw('Святой эспадон','great',38,2.8,'wing','cap','#fff6d8','#f0c050','#5a4a2a',{fx:'holy'}),
   sw('Солнечная катана','kat',36,2.2,'disc','tassel','#ffe0a0','#ff9a3a','#3a2418',{fx:'fire',cv:1.8}),
   sw('Меч Авроры','flame',35,2.8,'sun','star','#ffd0e8','#ff9ad0','#4a2a40',{fx:'holy'})],
  [sw('Меч Драконьей Крови','flame',38,3.4,'drag','spike','#c8341c','#ff8a3a','#2a1410',{fx:'fire',gm:2,j:1.4}),
   sw('Звёздный Клинок','wing',38,2.8,'wing','star','#5a4a9a','#ffe27a','#1e1a3a',{fx:'holy',gm:2})]],
 axe:[
  [ax('Ржавый топор','hand',22,7,'#8a7a6a','#6a5a48','#6b4128',{fx:'rust'}),
   ax('Колун дровосека','clv',22,7,'#9a9a9a','#5a4a3a','#7a5230'),
   ax('Бородатая секира','beard',24,8,'#9aa0a8','#6a6a6a','#5a3a28'),
   ax('Охотничий топорик','hand',20,6,'#a8a8a0','#7a5a3a','#6b4128'),
   ax('Боевой колун','clv',26,8,'#8a9098','#5a5a62','#4a3020'),
   ax('Двулезвийник новичка','hand',24,7,'#a0a0a8','#6a5a48','#5a3a28',{d:1}),
   ax('Секира дозорного','beard',26,8,'#b0b8c0','#7a7a82','#3a2a22',{d:1})],
  [ax('Костяной тесак','bone',24,8,'#e6dcc0','#b8a070','#8a6a44'),
   ax('Лунная секира','cres',26,8,'#cfd8e0','#8a6a40','#5a3a28',{d:1}),
   ax('Топор следопыта','beard',26,8,'#a0b0b8','#4a6a3a','#4a3a22',{tr:1}),
   ax('Рыцарская секира','hand',28,9,'#c0c8d0','#c8a040','#3a2a30',{d:1,gm:1})],
  [ax('Морозная секира','frost',28,9,'#bfe8ff','#6a8ab0','#3a4a5a',{d:1,fx:'frost'}),
   ax('Рунный топор','rune',28,9,'#a8b4c8','#ffd45a','#4a3a28',{d:1,fx:'rune',gm:1}),
   ax('Огненный колун','flame',28,9,'#b0583a','#ff8a3a','#3a2018',{d:1,fx:'fire'})],
  [ax('Пожиратель душ','dbl',30,10,'#3a2a4a','#c070ff','#1e1630',{d:1,fx:'void',gm:2}),
   ax('Чёрный палач','clv',30,10,'#2a2a34','#9a70d0','#1a1620',{fx:'void',sp:2}),
   ax('Клык титана','bone',30,10,'#d8c8a0','#9a70d0','#4a3a2a',{d:1,tr:2})],
  [ax('Секира ярла','dbl',32,11,'#e8c050','#ffd45a','#4a2a1a',{d:1,fx:'rune',gm:1}),
   ax('Секира королей','cres',32,11,'#f4e4a8','#d0a030','#3a1a22',{d:1,gm:2}),
   ax('Пламя берсерка','flame',32,11,'#ffb040','#ff7a3a','#2a1410',{d:1,fx:'fire'})],
  [ax('Рагнарёк','dbl',34,12,'#5a1c24','#ff7a3a','#1e0e10',{d:1,fx:'fire',gm:2,tr:3,sp:3})]],
 hammer:[
  [hm('Деревянная кувалда','maul',22,6,'#8a6a4a','#5a4030','#6b4128'),
   hm('Кузнечный молот','war',22,5,'#8a8f98','#5a5a62','#5a3a28'),
   hm('Булава','mace',20,4.2,'#8a7a6a','#6a5a48','#5a3a28'),
   hm('Тяжёлый молот','anvil',24,5,'#7a7e88','#4a4a52','#4a3020'),
   hm('Шипастая дубина','spk',22,5,'#7a5a3a','#5a4030','#4a3020'),
   hm('Молот стражника','war',24,5,'#a0a6b0','#6a6a72','#3a2a22'),
   hm('Молот ветерана','maul',26,7,'#9aa0a8','#6a5a48','#3a2a22')],
  [hm('Костяная дубина','skull',24,5,'#e6dcc0','#b8a070','#8a6a44'),
   hm('Звёздчатая булава','flange',24,5,'#a0b0b8','#6a7a82','#4a3a22'),
   hm('Рыцарский молот','war',26,5.5,'#c0c8d0','#c8a040','#3a2a30',{gm:1}),
   hm('Молот каменщика','anvil',24,5.5,'#9a948a','#6a5a48','#5a3a28')],
  [hm('Молот Рассвета','sun',26,5,'#f4d06a','#ffd45a','#5a3a1a',{fx:'holy'}),
   hm('Громовой маул','maul',26,7,'#7a8ad8','#d0e0ff','#2a3a5a',{fx:'bolt'}),
   hm('Морозный молот','war',26,5.5,'#bfe8ff','#6a8ab0','#3a4a5a',{fx:'frost'}),
   hm('Раскалывающий булыжник','anvil',26,6,'#8a8a94','#ffd45a','#4a3a28',{fx:'rune'}),
   hm('Шипастый цеп','star',24,5,'#a8b0b8','#6a6a72','#3a2a22'),
   hm('Молот Стражи','flange',26,5.5,'#e0e8f0','#9aa8bc','#3a3a48',{gm:1})],
  [hm('Крушитель Бездны','maul',28,7.5,'#4a3a6a','#c070ff','#1e1630',{fx:'void',gm:2}),
   hm('Тёмная булава','mace',26,5,'#3a3448','#9a70d0','#1e1a28',{fx:'void'}),
   hm('Молот Затмения','sun',28,5.5,'#2a2840','#ffd070','#1a1626',{fx:'rune'}),
   hm('Молот Гроз','war',28,6,'#7a8ad8','#d0e0ff','#222a4a',{fx:'bolt'}),
   hm('Аметистовый молот','anvil',28,6.5,'#c8a0f0','#e8d0ff','#3a2a5a',{fx:'holy',gm:1}),
   hm('Череполом','skull',27,5.5,'#d8c8e0','#9a70d0','#2a1c3a',{fx:'void'})],
  [hm('Молот Заката','sun',30,6,'#e8c050','#ffd45a','#4a2a1a',{fx:'rune'}),
   hm('Королевская булава','flange',30,6,'#f4e4a8','#d0a030','#3a1a22',{gm:2}),
   hm('Молот правосудия','war',30,6.5,'#fff6d8','#f0c050','#5a4a2a',{fx:'holy'}),
   hm('Золотой маул','maul',30,8,'#e0b040','#ffe27a','#2a1a10'),
   hm('Молот Титана','anvil',30,7,'#d8a838','#fff0a0','#3a2418',{gm:1}),
   hm('Рассветный цеп','star',28,5.5,'#ffd0e8','#ff9ad0','#4a2a40',{fx:'holy'})],
  [hm('Молот Архангела','sun',32,6.5,'#fff0b8','#ffe27a','#d8c8a0',{fx:'holy',gm:2}),
   hm('Кузница Богов','maul',32,8.5,'#c8341c','#ff8a3a','#2a1410',{fx:'fire',gm:2})]],
 dagger:[
  [dg('Ржавый нож','stil',15,1.8,'bar','cap','#8a7e72','#8a5a3a','#5a3a2a',{fx:'rust'}),
   dg('Охотничий кинжал','str',17,2,'bar','ball','#a8b0b8','#6a5a48','#4a2b22'),
   dg('Заточка','stil',14,1.4,'bar','ring','#9aa0a8','#6a6a6a','#3a3a3a'),
   dg('Тычковый кинжал','leaf',16,2.2,'disc','cap','#b0b8c0','#7a6a58','#5a3a2a'),
   dg('Стилет вора','stil',17,1.5,'bow','ball','#c0c8d0','#8a6a40','#2a2028'),
   dg('Нож контрабандиста','kat',17,1.8,'hook','cap','#a0a8b0','#6a5a48','#4a3a2a',{cv:.8}),
   dg('Кинжал ветерана','str',18,2.2,'cross','ball','#c0c8d4','#8a8f98','#3a3a44')],
  [dg('Костяной клык','fang',17,2.2,'bone','bone','#e6dcc0','#c8b890','#8a6a44',{cv:1}),
   dg('Кривой криз','kris',18,2,'claw','ring','#cfd8e0','#c8a040','#4a2a1a',{cv:1}),
   dg('Серповидный нож','kat',18,1.8,'hook','tassel','#b8c0c8','#9a8a58','#5a3a2a',{cv:1.6}),
   dg('Зазубренный кинжал','str',18,2.2,'bar','spike','#a8b0b8','#6a6a72','#3a2a28',{j:1.4,js:2})],
  [dg('Жало гадюки','thorn',19,2,'thorn','fang','#3a2a3a','#7ad048','#2a3a2a',{fx:'poison',cv:1.2}),
   dg('Ледяной клык','fang',19,2.2,'wing','gem','#cfeeff','#8ad8ff','#3a4a5a',{fx:'frost',cv:1}),
   dg('Кинжал бури','zig',19,2,'cross','gem','#9ad8f8','#5ab8ff','#2a3a5a',{fx:'bolt',j:1.6})],
  [dg('Жало тени','kris',20,2,'claw','gem','#3a2a5a','#c070ff','#1a1226',{fx:'void',cv:1,gm:1}),
   dg('Рассекатель вен','wave',20,2.2,'thorn','fang','#6a1c2a','#e04058','#2a0e14',{fx:'blood',cv:1}),
   dg('Лунный коготь','fang',20,2.4,'wing','star','#e0e8f8','#b0c8ff','#2a2a4a',{fx:'holy',cv:1.4})],
  [dg('Клык змея','kris',21,2.2,'claw','fang','#e8c050','#ffd45a','#3a2418',{cv:1.2,gm:1}),
   dg('Золотой стилет','stil',22,1.9,'sun','star','#f4e4a8','#d0a030','#4a1a22',{fx:'rune'}),
   dg('Пламя сумерек','flame',20,2.4,'claw','spike','#ffb040','#ff7a3a','#2a1410',{fx:'fire'})],
  [dg('Пустота','wave',22,2.4,'claw','gem','#2a1c3a','#c9a0ff','#14081e',{fx:'void',gm:2,cv:1.4})]],
 wand:[
  [wn('Прутик послушника','twig',14,'#9a7a52','#c79a62',{g:'#cfd6e0'}),
   wn('Костяной жезл','bone',14,'#e6dcc0','#b8a070',{g:'#8dd8ff'}),
   wn('Деревянный жезл','rod',16,'#8a5a38','#8a8f98',{g:'#ffd45a'}),
   wn('Жезл с бусиной','orb',15,'#7a5230','#9a8a58',{g:'#8dd8ff'}),
   wn('Жезл паломника','cross',16,'#8a6a48','#b8a070',{g:'#ffe27a'}),
   wn('Лиственный прут','leaf',15,'#6a5a30','#7a9a48',{g:'#aaff7a'}),
   wn('Тусклый кристалл','crys',15,'#6a5a48','#8a8f98',{g:'#9ab8d8'})],
  [wn('Жезл милосердия','cross',17,'#e0d4b0','#d0a040',{g:'#ffe27a'}),
   wn('Лунный жезл','orb',17,'#b0b8c8','#8a96b0',{g:'#e0e8ff'}),
   wn('Жезл-ветвь','twig',17,'#5a7a38','#8ab048',{g:'#aaff7a'}),
   wn('Серебряный прут','rod',18,'#cfd6e0','#9aa8bc',{g:'#7ad8ff'})],
  [wn('Жезл Рассвета','star',18,'#e8d8a0','#ffd45a',{g:'#fff2a0',fx:'holy'}),
   wn('Жезл тихой молитвы','cross',18,'#c8d0e0','#8aa0d0',{g:'#8dd8ff'}),
   wn('Колокольный жезл','orb',18,'#d0b878','#e8c050',{g:'#7affd8'})],
  [wn('Жезл Хранителя','wing',19,'#e8e0f4','#b0a0e0',{g:'#c070ff',fx:'holy',r:3}),
   wn('Жезл милости','crys',19,'#d8c8f0','#9a80d0',{g:'#ff9ad0'}),
   wn('Нимб паломника','rod',19,'#cfc4e8','#9a90c8',{g:'#fff2a0',fx:'holy'})],
  [wn('Скипетр Света','wing',21,'#fff0b8','#ffe27a',{g:'#ffffff',fx:'holy',r:4}),
   wn('Жезл Зари','star',21,'#ffd0b0','#ff9a6a',{g:'#fff2a0',fx:'holy'}),
   wn('Святой скипетр','cross',21,'#f4e4a8','#d0a030',{g:'#ffffff',fx:'holy'})],
  [wn('Божественная песнь','wing',23,'#ffffff','#ffe27a',{g:'#fff6c0',fx:'holy',r:5})]],
 staff:[
  [st('Посох странника','gnarl',30,'#8a5a38','#cfd6e0'),
   st('Посох ученика','orb',32,'#9a5a32','#d0a040',{g:'#4ab8ff'}),
   st('Суковатый шест','cres',30,'#7a5a3a','#d8c8a0'),
   st('Шест подмастерья','crook',30,'#6a4a2e','#c0a070'),
   st('Посох с кристаллом','rune',31,'#7a4e30','#8a8f98',{g:'#8dd8ff'}),
   st('Посох башенного стража','orb',33,'#5a4a3a','#9aa8bc',{g:'#9ab8ff'}),
   st('Дубовый посох','gnarl',31,'#6a4428','#b8a070')],
  [st('Рунический ясень','rune',33,'#6a4a8a','#d0a0ff',{g:'#c070ff'}),
   st('Ясеневый посох','crook',33,'#8a6a4a','#c8a040'),
   st('Посох древнего леса','tree',32,'#5a4a2a','#6ad048',{g:'#aaff7a'}),
   st('Посох пилигрима','cres',33,'#7a5a3a','#cfd6e0')],
  [st('Посох Пламени','torch',34,'#3a2a22','#ff8a3a'),
   st('Ледяной шип','ice',32,'#bfe8ff','#8ad8ff'),
   st('Змеиный посох','snake',34,'#3f6a38','#7dff8a',{g:'#7dff8a'})],
  [st('Око Пустоты','eye',35,'#2a1c3a','#9a5aff',{g:'#9a5aff'}),
   st('Посох Аметиста','rune',35,'#4a2a6a','#e0b0ff',{g:'#c070ff',fx:'holy'}),
   st('Зеркало эфира','ring',34,'#3a3a6a','#9ad8ff')],
  [st('Древо Жизни','tree',36,'#7a5a2a','#ffd45a',{g:'#aaff7a'}),
   st('Посох магистра','cres',36,'#5a3a1a','#e8c050',{fx:'holy'}),
   st('Посох Зари','orb',36,'#8a4a1a','#ffd45a',{g:'#ffb07a'})],
  [st('Небесный Раскол','ring',38,'#2a2a5a','#ffe27a',{fx:'holy'})]],
 totem:[
  [tt('Тотем костра','stone',28,'#6e4428','#cfd6e0',{g:'#ff9a3a'}),
   tt('Костяной жезл','skull',30,'#8a6a44','#efe2c2',{g:'#7dff8a'}),
   tt('Рыбацкий тотем','fish',29,'#5a4a3a','#c0a070',{g:'#3fa8d8'}),
   tt('Резной шест','mask',28,'#6a4a2a','#c8503a'),
   tt('Перьевой посох','bird',29,'#6e4428','#d8553a'),
   tt('Рогатый шест','antler',29,'#5a3a22','#d8c8a0',{g:'#7dff8a'}),
   tt('Барабанный посох','drum',28,'#6a4a2a','#c8a040')],
  [tt('Тотем волка','wolf',31,'#5a6a7a','#cfd6e0',{g:'#2aa0ff'}),
   tt('Тотем солнца','sun',32,'#8a5a2a','#e8c050',{g:'#fff2a0'}),
   tt('Змеиный тотем','snake',32,'#3f6a38','#7dff8a',{g:'#7dff8a'}),
   tt('Дух рощи','spirit',31,'#4a6a3a','#8ad88a',{g:'#a8ffb0',fx:'spirit'})],
  [tt('Громовой тотем','bird',33,'#3a4a8a','#9ad8ff'),
   tt('Речной тотем','fish',33,'#3a5a7a','#9fe0ff',{g:'#3fa8d8'}),
   tt('Лунный идол','mask',33,'#4a4a6a','#d0d8f0',{m2:'#8a96b0'})],
  [tt('Голос предков','skull',35,'#5a3a7a','#d8c8f0',{g:'#c070ff'}),
   tt('Дух бури','spirit',34,'#3a4a6a','#9ad8ff',{g:'#9fe8ff',fx:'spirit'}),
   tt('Тотем топей','snake',35,'#2a4a3a','#7a9a58',{g:'#8dff6a'})],
  [tt('Тотем мира','sun',36,'#8a5a1a','#ffd45a',{g:'#ffffff'}),
   tt('Корни мироздания','antler',36,'#5a4a22','#f0e0b0',{g:'#aaff7a'}),
   tt('Великий дух','wolf',36,'#6a5a2a','#ffe27a',{g:'#fff2a0'})],
  [tt('Дух мироздания','spirit',38,'#1a4a4a','#7affe0',{g:'#7affe0',fx:'spirit'})]],
 bow:[
  [bw('Охотничий лук','short',17,'#8a5a38','#8a8f98'),
   bw('Тисовый лук','long',22,'#7a4e30','#6a5a48'),
   bw('Простой лук','comp',19,'#9a6a40','#8a6a48'),
   bw('Лук новобранца','short',18,'#8a6238','#7a7a80'),
   bw('Лук следопыта','long',21,'#6a5a30','#7a9a48',{fx:'leaf'}),
   bw('Лук скитальца','comp',20,'#7a5a3a','#b8a070',{tas:1}),
   bw('Лук дозора','long',23,'#5a4a3a','#9aa8bc')],
  [bw('Костяной лук','bone',20,'#e6dcc0','#b8a070'),
   bw('Рогатый лук','horn',21,'#8a6a44','#d8c8a0',{cu:1.2}),
   bw('Лесной лук','elf',21,'#6a8a3a','#cfe8a0',{fx:'leaf',cu:1.1}),
   bw('Составной лук','comp',22,'#8a4a2a','#c8a040',{tas:1,gm:1,g:'#ff7a5a'})],
  [bw('Ледяной лук','elf',22,'#bfe8ff','#8ad8ff',{fx:'frost',st:'#e8f8ff'}),
   bw('Лук бури','comp',22,'#5a6aa8','#9ad8ff',{fx:'bolt',gm:1,g:'#9ad8ff'}),
   bw('Огненный лук','horn',22,'#8a3a22','#ff8a3a',{fx:'fire',cu:1.2})],
  [bw('Лук тени','comp',23,'#2a1c3a','#c070ff',{fx:'void',gm:2,g:'#c070ff'}),
   bw('Лунный лук','elf',24,'#d8e0f8','#b0c8ff',{fx:'holy',cu:1.2}),
   bw('Рунный лук','long',24,'#4a3a6a','#e0b0ff',{fx:'rune',g:'#c070ff'})],
  [bw('Лук сокола','sun',24,'#e8c050','#ffd45a',{fx:'rune',gm:2,g:'#fff2a0'}),
   bw('Лук грифона','horn',25,'#d8a838','#fff0a0',{cu:1.3,gm:1,g:'#ffe27a'}),
   bw('Лук ветра','elf',25,'#f4e4a8','#d0a030',{fx:'holy',cu:1.2})],
  [bw('Последний выстрел','sun',27,'#fff0b8','#ffe27a',{fx:'holy',gm:2,g:'#ffffff',cu:1.3})]]};
/* кто носит какое оружие: порядок классов даёт смещение внутри ступени */
function assignDesigns(){const weaponUsers={};
 for(const c in CLASSES)for(const f of CLASSES[c].weapon)(weaponUsers[f]=weaponUsers[f]||[]).push(c);
 GREY.forEach(([l],i)=>{for(const f in WD){const z=WD[f][0][i],id=`${f}.0.${l}`;if(ITEMS[id]){ITEMS[id].dz=z;ITEMS[id].name=z.n}}});
 GREEN.forEach(([l],i)=>{for(const f in WD){const z=WD[f][1][i],id=`${f}.1.${l}`;if(ITEMS[id]){ITEMS[id].dz=z;ITEMS[id].name=z.n}}});
 const fams=Object.keys(WD);
 for(const c in CLASSES)for(const f of CLASSES[c].weapon){const users=weaponUsers[f],ui=users.indexOf(c);
  TIERS.forEach(([key,r])=>{const ti=TIERS.filter(t=>t[1]===r).findIndex(t=>t[0]===key),z=WD[f][r][ti*users.length+ui],id=`${c}.${key}.${f}`;
   if(!z)throw new Error('нет дизайна '+id);ITEMS[id].dz=z;ITEMS[id].name=z.n})}}
assignDesigns();
/* ранг S: снаряжение за осколки Ашгара (1 осколок за вещь). Оружие и щиты S-ранга доступны с ур. 42, сеты брони — с ур. 50 */
const SIT=(id,fam,name,stat,k,S,cls)=>{addItem(id,fam,6,42,name,{pvp:1,price:1,stat,pal:{...RANKS[6]},dz:{k,S,L:30,w:4,a:'#ffd45a',m:'#c8321f'},cls});Object.assign(ITEMS[id],{atk:880,stats:{[stat]:240}})};
SIT('axe.6.42','axe','Челюсть Бездны','str','s_axe',.85,'barb');
SIT('hammer.6.42','hammer','Падающая звезда','str','s_hammer',.78);
SIT('sword.6.42','sword','Рассветный приговор','str','s_sword',.72,'pala');
SIT('sword.6.42b','sword','Акаманах','agi','s_blade',.72,'dancer');
SIT('dagger.6.42','dagger','Клык королевы гадюк','agi','s_dag',.95);
SIT('staff.6.42','staff','Сердце кометы','int','s_staff',.72);
SIT('totem.6.42','totem','Дух предков-громовержца','int','s_totem',.68);
SIT('wand.6.42','wand','Жезл серафима','int','s_wand',.72);
SIT('bow.6.42','bow','Крыло феникса','agi','s_bow',.78);
for(const[id,nm,sz]of[['shield.6.42','Бастион Рассвета','pala'],['shield.6.42b','Эгида серафима','pri']]){addItem(id,'shield',6,42,nm,{pvp:1,price:1,stat:'vit',pal:{...RANKS[6]},sz,cls:sz==='pri'?'priest':'pala'});Object.assign(ITEMS[id],{def:Math.round(ITEMS[id].def*1.35),stats:{vit:260}})}
/* мифик S-сет «Династия» (ур. 50, варвар и паладин, каждая вещь +100 Силы и +100 Выносливости, 1 монета в PvP-магазине) */
const DYN_PAL={name:'Мифик S',c:'#ff4d5e',main:'#e2e8f2',trim:'#d4ae64',cloth:'#8e1824',gem:'#28c4a0',acc:'#a82230',k:8,price:1};
const dynSet=SETS.dynasty={id:'dynasty',cls:'pala',key:'s50',r:6,lvl:50,name:'Династия',bonus:{2:{hpP:10,defP:10},4:{atkP:12,defP:15},6:{hpP:15,atkP:15,crit:5}},pieces:{}};
for(const[id,fam,nm,df]of[
 ['plate.6.50','plate','Кираса Династии',360],
 ['legs.6.50','legs','Поножи Династии',260],
 ['boots.6.50','boots','Сабатоны Династии',190],
 ['gloves.6.50','gloves','Рукавицы Династии',170],
 ['helm.6.50','helm','Венец Династии',220],
 ['cape.6.50','cape','Плащ Династии',160]]){
 addItem(id,fam,6,50,nm,{pvp:1,price:1,dyn:1,set:'dynasty',pal:{...DYN_PAL},cls:['barb','pala']});
 Object.assign(ITEMS[id],{stats:{str:100,vit:100},def:df});
 dynSet.pieces[SLOT_OF[fam]]=[id]}
/* мифик S-сет «Драконик» (ур. 50, убийца/танцор/лучник, каждая вещь +200 Ловкости, +50 Силы, +50 Выносливости, 1 монета в PvP-магазине) */
const DRAC_PAL={name:'Мифик S',c:'#ff4d5e',main:'#5e5a68',trim:'#d84828',cloth:'#252128',gem:'#ffae42',acc:'#b8311d',k:8,price:1};
const dracSet=SETS.draconic={id:'draconic',cls:'rogue',key:'s50d',r:6,lvl:50,name:'Драконик',bonus:{2:{atkP:10,crit:5},4:{atkP:12,cdr:8},6:{atkP:15,hpP:12,crit:8}},pieces:{}};
for(const[id,fam,nm,df]of[
 ['leather.6.50','leather','Кираса Драконика',270],
 ['legs.6.50d','legs','Поножи Драконика',195],
 ['boots.6.50d','boots','Сапоги Драконика',145],
 ['gloves.6.50d','gloves','Перчатки Драконика',135],
 ['hood.6.50d','hood','Диадема Драконика',160],
 ['cape.6.50d','cape','Плащ Драконика',130]]){
 addItem(id,fam,6,50,nm,{pvp:1,price:1,drac:1,set:'draconic',pal:{...DRAC_PAL},cls:['rogue','dancer','archer']});
 Object.assign(ITEMS[id],{stats:{agi:200,str:50,vit:50},def:df});
 dracSet.pieces[SLOT_OF[fam]]=[id]}
/* мифик S-сет «Аркана» (ур. 50, маг/шаман/жрец, каждая вещь +100 Интеллекта, +50 Выносливости, 1 монета в PvP-магазине) */
const ARC_PAL={name:'Мифик S',c:'#ff4d5e',main:'#ebe8f0',trim:'#d0a564',cloth:'#8b172c',gem:'#2daee6',acc:'#4f576a',k:8,price:1};
const arcSet=SETS.arcana={id:'arcana',cls:'mage',key:'s50a',r:6,lvl:50,name:'Аркана',bonus:{2:{hpP:10,healP:12},4:{atkP:12,cdr:8},6:{atkP:16,hpP:12,healP:18}},pieces:{}};
for(const[id,fam,nm,df]of[
 ['robe.6.50','robe','Мантия Арканы',190],
 ['legs.6.50a','legs','Брюки Арканы',145],
 ['boots.6.50a','boots','Сапоги Арканы',110],
 ['gloves.6.50a','gloves','Перчатки Арканы',105],
 ['hat.6.50a','hat','Диадема Арканы',130],
 ['cape.6.50a','cape','Плащ Арканы',105]]){
 addItem(id,fam,6,50,nm,{pvp:1,price:1,arc:1,set:'arcana',pal:{...ARC_PAL},cls:['mage','shaman','priest']});
 Object.assign(ITEMS[id],{stats:{int:100,vit:50},def:df});
 arcSet.pieces[SLOT_OF[fam]]=[id]}
/* ===== ВНЕШНОСТЬ СЕТОВ: у каждого сета своя палитра, вариант формы и названия вещей ===== */
function hsl(hx){let[r,g,b]=rgb(hx).map(v=>v/255);const mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2;let h=0,s=0;
 if(mx!==mn){const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}return[h,s,l]}
function fromHsl(h,s,l){h=((h%360)+360)%360;const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2;
 const[r,g,b]=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];return hex([r+m,g+m,b+m].map(v=>Math.round(v*255)))}
const TSCHEME={b10:[0,1,1,'#cfd6e0','#9ad8ff'],b15:[-14,.9,1.04,'#e6c27a','#ffb04a'],b20:[18,.95,1.1,'#9ff0ff','#6ad8ff'],
 p15:[26,1.05,.9,'#d8c8f0','#c070ff'],p22:[-24,1,.84,'#d8dcea','#ff7ad0'],p29:[10,1.1,.78,'#ff9ad0','#7affd8'],
 g29:[-8,.9,1.08,'#d9a066','#ff7a3a'],g32:[14,1,1.14,'#ffe08a','#4ab8ff'],g36:[-18,.85,1.2,'#f6fbff','#ff4a6a'],m40:[0,1.15,.8,null,null]};
const NOUNV={helm:['Шлем','Шишак','Бургиньот','Венец'],hat:['Шляпа','Колпак','Тиара','Тюрбан'],hood:['Капюшон','Маска','Платок','Накидка'],
 plate:['Латы','Кираса','Бригантина','Панцирь'],leather:['Куртка','Жилет','Камзол','Нагрудник'],robe:['Мантия','Ряса','Облачение','Туника'],
 legs:['Поножи','Наголенники','Штаны','Килт'],boots:['Сапоги','Башмаки','Ботфорты','Сандалии'],cape:['Плащ','Накидка','Шарф','Пелерина'],
 gloves:['Перчатки','Рукавицы','Наручи','Браслеты'],shield:['Щит','Баклер','Павеза','Тарч']};
const HELMV={barb:['Рогатый шлем','Волчья шапка','Бычьи рога','Шипастый обод'],pala:['Шлем рыцаря','Закрытый шлем','Венец защитника','Львиный шлем'],
 dancer:['Шипастый венец','Крылатый обод','Шлем-маска','Гребень клинка'],rogue:['Капюшон-маска','Капюшон с очками','Глубокий куколь','Тёмный платок'],
 mage:['Остроконечная шляпа','Широкополая шляпа','Капюшон мага','Венец чародея'],shaman:['Венец из рогов','Капюшон чащи','Маска зверя','Убор из перьев'],
 priest:['Митра','Покрывало и нимб','Венец веры','Высокая митра'],archer:['Капюшон стрелка','Капюшон с очками','Глубокий куколь','Лесной платок']};
/* Танцор с клинками: облик тёмного эльфа. Сталь, серебро и багрянец вместо общего бирюзового оттенка: [основа, отделка, камень, акцент] */
const DPAL={b10:['#4b505c','#c9ced8','#d8403c','#7a2a34'],b15:['#5a4034','#d9a066','#ff7a3a','#8a3020'],b20:['#2f3d5c','#9fd0ff','#6ad8ff','#5a2a5a'],
 p15:['#4a2f5e','#d8c8f0','#c070ff','#8a1f4a'],p22:['#6a2230','#e4e8f0','#ff4a5a','#2a2a3a'],p29:['#2a2c3a','#c8a8e8','#ff5a8a','#7a1a3a'],
 g29:['#5a3a24','#e8b068','#ff8a3a','#7a1c1c'],g32:['#26242c','#ffe08a','#ff3a3a','#8a1a2a'],g36:['#b4bac8','#f6fbff','#d82a3c','#8a1a2e'],m40:['#1e1630','#ff8a4a','#ffe066','#9a1834']};
/* Маг: сюртук-роба с мантией, как в Lineage 2. Чем выше ступень, тем богаче: [основа, отделка, камень, мантия и фартук] */
const MPAL={b10:['#5a607a','#b8bcd0','#9ac0ff','#7a7f98'],b15:['#33467e','#d0b070','#8fd0ff','#c8c0e0'],b20:['#2a5a88','#e8e0c0','#7affea','#d8e4ee'],
 p15:['#5a2f84','#f0d890','#ff8cf4','#d8c8f0'],p22:['#7a2a4a','#f0e0b0','#ffb0d0','#f4eadc'],p29:['#1e2552','#c8d8ff','#6fd8ff','#8a9ae0'],
 g29:['#9a3a22','#ffd070','#ffe27a','#f4e0b0'],g32:['#e8e2d4','#e0a830','#4ab8ff','#2a3a7a'],g36:['#1c1c28','#e8ecf8','#c8e0ff','#e8ecf8'],m40:['#2a1040','#ff7ad0','#ffe066','#5a2a80']};
/* Шаман-друид: лес, кора, мех, перья и рога. [основа, отделка, камень, мех и перья] */
const SPAL={b10:['#5f7a3a','#b8a070','#c8e870','#c9b88a'],b15:['#3f8a4a','#d8b868','#9affa0','#e8dcb8'],b20:['#2a7a72','#e0c878','#6affd8','#e8e4d0'],
 p15:['#8a5a2a','#e8b860','#ffb040','#7ac848'],p22:['#c0562a','#f0dca8','#ffe070','#78a850'],p29:['#2f8a5a','#e0c070','#7affc0','#bff070'],
 g29:['#6a3a9a','#f0d078','#ff90f0','#a0e0a0'],g32:['#a8283a','#f0d0a0','#ffb050','#3a3a48'],g36:['#2a8a7a','#e8f4ec','#7affea','#f4f8f4'],m40:['#1f5a40','#e0a850','#5aff8a','#a8f060']};
function styleSets(){const fixed=['helm','armor','hands','legs','boots','cape','shield'];
 for(const id in SETS){if(id==='dynasty'||id==='draconic'||id==='arcana')continue;const s=SETS[id],ti=TIERS.findIndex(t=>t[0]===s.key),sch=TSCHEME[s.key],cl=s.cls;
  const[h,sa,l]=hsl(TINT[cl][0]);const base=s.pieces.armor?ITEMS[s.pieces.armor[0]].pal:null;
  for(const slot in s.pieces)for(const pid of s.pieces[slot]){const v=ITEMS[pid],pal=v.pal;
   if(sch&&pal){pal.cloth=fromHsl(h+sch[0],Math.min(1,sa*sch[1]),Math.min(.7,l*sch[2]));if(sch[3])pal.trim=sch[3];if(sch[4])pal.gem=sch[4]}
   if(pal&&cl==='dancer'&&DPAL[s.key]){const[c,t,g,a]=DPAL[s.key];pal.cloth=c;pal.main=c;pal.trim=t;pal.gem=g;pal.acc=a}
   if(pal&&cl==='shaman'&&SPAL[s.key]){const[c,t,g,a]=SPAL[s.key];pal.cloth=c;pal.main=c;pal.trim=t;pal.gem=g;pal.acc=a}
   if(pal&&cl==='mage'&&MPAL[s.key]){const[c,t,g,a]=MPAL[s.key];pal.cloth=c;pal.main=c;pal.trim=t;pal.gem=g;pal.acc=a}
   v.ti=ti;
   if(slot!=='weapon'){const si=fixed.indexOf(slot)+1;v.sv=(ti*3+si+CLASS_IDX[cl])%4;
    const nv=NOUNV[v.fam]||[NOUN[v.fam]];let nm=slot==='helm'?(HELMV[cl]||nv)[v.sv]:nv[(v.sv+ti)%nv.length];
    v.name=`${nm} «${s.name}»`}}}}
const CLASS_IDX=Object.fromEntries(Object.keys(CLASSES).map((c,i)=>[c,i]));
styleSets();
/* ===== ЗОНЫ, БОССЫ, ЗАДАНИЯ ===== */
/* Карта мира. mobs: [имя, модель, уровень]; tp: цена открытия телепорта; biome: см. world.js */
const ZONES=[
 {id:'vil',name:'Говорящий Остров',town:1,lv:[1,1],biome:'village',w:64,h:60,tp:0,tint:null},
 {id:'l1',name:'Ольховая опушка',lv:[1,4],biome:'meadow',w:30,h:34,tp:100,tint:null,mt:null,mobs:[['Волк','wolf',2],['Бурый медведь','bear',4]],boss:['Вожак стаи',6]},
 {id:'l2',name:'Тихий бор',lv:[5,8],biome:'pine',w:30,h:34,tp:200,tint:null,mt:null,mobs:[['Бурый медведь','bear',6],['Орк-разведчик','orc',8]],boss:['Бурый хозяин',10]},
 {id:'l3',name:'Рыжая роща',lv:[9,12],biome:'autumn',w:30,h:34,tp:300,tint:'#ffcf8a',mt:null,mobs:[['Саблезубый тигр','tiger',10],['Орк-налётчик','orc',12]],boss:['Полосатый царь',14]},
 {id:'c1',name:'Каменный Брод',town:1,lv:[9,12],biome:'city',w:34,h:30,tp:250,tint:null},
 {id:'l4',name:'Вересковая пустошь',lv:[13,15],biome:'heath',w:34,h:30,tp:375,tint:'#e8d0f0',mt:null,mobs:[['Скелет-воин','skeleton',14],['Орк-берсерк','orc',16]],boss:['Костяной рыцарь',17]},
 {id:'l5',name:'Туманные топи',lv:[16,20],biome:'swamp',w:34,h:30,tp:500,tint:'#8fc2a8',mt:null,mobs:[['Болотный скелет','skeleton',18],['Гигантский скорпион','scorpion',20]],boss:['Гнилой панцирь',22]},
 {id:'l6',name:'Серые скалы',lv:[21,26],biome:'rock',w:30,h:34,tp:650,tint:'#c4c8d4',mt:null,mobs:[['Каменный голем','golem',23],['Скальный тигр','tiger',26]],boss:['Повелитель скал',28]},
 {id:'c2',name:'Златоград',town:1,lv:[21,26],biome:'capital',w:44,h:38,tp:600,tint:null},
 {id:'l7',name:'Янтарные дюны',lv:[27,30],biome:'dune',w:34,h:30,tp:750,tint:'#ffe6a8',mt:null,mobs:[['Пустынный скорпион','scorpion',28],['Песчаный голем','golem',30]],boss:['Песчаный тиран',32]},
 {id:'port',name:'Приливный причал',town:1,lv:[27,30],biome:'port',w:36,h:28,tp:900,tint:null},
 {id:'c3',name:'Бухта Чайки',town:1,island:1,lv:[32,35],biome:'isle',w:32,h:30,tp:1200,tint:null},
 {id:'l8',name:'Пиратский берег',island:1,lv:[32,35],biome:'coast',w:30,h:34,tp:875,tint:'#d8f4f0',mt:null,mobs:[['Пират-головорез','pirate',33],['Корсар залива','pirate',35]],boss:['Капитан пиратов',36]},
 {id:'l9',name:'Затопленный грот',island:1,lv:[35,37],biome:'seacave',w:34,h:30,tp:950,tint:'#90d8e8',mt:null,mobs:[['Тритон с трезубцем','triton',35],['Бронированный змей','serpent',37]],boss:['Страж грота',38]},
 {id:'l10',name:'Бездна Тризубцев',island:1,lv:[39,42],biome:'seacave',w:34,h:30,tp:980,tint:'#70c4e0',mt:null,mobs:[['Элитный тритон','triton',40],['Морской змей в броне','serpent',42]],boss:['Владыка глубин',42]},
 {id:'l11',name:'Логово Ашгара',island:1,lv:[43,49],biome:'sealair',w:32,h:34,tp:1050,tint:'#60c8e8',mt:null,raid:1,mobs:[['Глубинный тритон','triton',44],['Панцирный змей','serpent',46]],boss:['Водный дракон Ашгар',46]}];
/* связи: [откуда, куда, сторона выхода на карте «откуда»] */
const LINKS=[[0,1,'e'],[1,2,'e'],[2,3,'s'],[3,4,'s'],[4,5,'w'],[5,6,'w'],[6,7,'s'],[7,8,'e'],[8,9,'e'],[9,10,'e'],[11,12,'s'],[12,13,'w'],[13,14,'n'],[14,15,'e']];
const OPP={e:'w',w:'e',n:'s',s:'n'},SIDEN={e:'восток',w:'запад',n:'север',s:'юг'};
/* охотничьи локации крупнее: масштаб и простор для пачек */
ZONES.forEach(z=>{if(!z.town){z.w=Math.round(z.w*1.45);z.h=Math.round(z.h*1.45)}});
ZONES.forEach((z,i)=>{z.i=i;z.exits=[]});LINKS.forEach(([a,b,s])=>{ZONES[a].exits.push({to:b,side:s});ZONES[b].exits.push({to:a,side:OPP[s]})});
const ZV=ZONES.findIndex(z=>z.id==='port'),ZI=ZONES.findIndex(z=>z.id==='c3'),SHIP_PRICE=2500;
const piece=(c,key,slot)=>SETS[`${c}.${key}`].pieces[slot]?.[0];
const grn=(c,fam,lv)=>`${fam}.1.${lv}`;
const gAll=(c,lv,slots)=>{const C=CLASSES[c],m={weapon:C.weapon[0],armor:C.armor[0],helm:C.helm[0],legs:'legs',boots:'boots',hands:'gloves',cape:'cape',shield:C.shield?'shield':null};return slots.map(s=>m[s]?grn(c,m[s],lv):null).filter(Boolean)};
const sAll=(c,key,slots)=>slots.map(s=>piece(c,key,s)).filter(Boolean);
/* сюжетная цепочка заданий до 49 уровня и выбора Ада или Рая */
const Q=(lvl,z,kind,n,title,reward,meta={})=>({lvl,z,kind,n,title,...meta,reward:c=>[...new Set(reward(c).filter(Boolean))]});
const QUESTS=[
 /* Акт I — Зелёный рубеж (зелёнка до 10 ур.) */
 Q(1,1,'mob',3,'Волки у ограды',c=>[...gAll(c,5,['weapon','shield'])],{chapter:'Акт I · Зелёный рубеж',gold:180,
  intro:'Ночью у самого частокола снова выли волки — слишком смелые для обычной стаи. Отодвинь их от деревни, а я отдам тебе снаряжение старого егеря.',
  outro:'Хорошее начало! Деревня вздохнула свободнее. Скоро волки вернутся не одни.'}),
 Q(3,1,'mob',5,'Медвежьи тропы',c=>[...gAll(c,5,['boots','hands'])],{chapter:'Акт I · Зелёный рубеж',gold:320,
  intro:'Дровосеки нашли свежие следы прямо на тропе к реке. Говорят, в опушке что-то тревожит зверьё. Прореди хищников и принеси вести.',
  outro:'Теперь по тропе можно ходить без страха — но в чаще всё ещё слышен далёкий рык.'}),
 Q(5,1,'boss',1,'Хозяин опушки',c=>[...gAll(c,5,['armor','cape'])],{chapter:'Акт I · Зелёный рубеж',gold:520,
  intro:'Стаю гонит огромный Вожак с седой гривой. Пока он жив, Ольха не уснёт спокойно. Срази зверя и докажи, что долина обрела защитника!',
  outro:'Опушка спасена! Вот добротная егерская броня — она не раз спасёт тебе жизнь.'}),
 Q(7,2,'mob',6,'Тени Тихого бора',c=>[...gAll(c,10,['weapon']),jewel('ring',1,10,c)],{chapter:'Акт I · Зелёный рубеж',gold:800,
  intro:'За опушкой лежит Тихий бор — оттуда перестали возвращаться охотники. Между соснами мелькают орочьи факелы. Разведай лес и дай им отпор.',
  outro:'Орки действительно пришли с юга! Нам нужно укрепить дозор и заглянуть глубже.'}),
 Q(9,2,'boss',1,'Рёв древнего леса',c=>[...gAll(c,10,['armor','helm'])],{chapter:'Акт I · Зелёный рубеж',gold:1200,
  intro:'Бурый хозяин обезумел от чёрного дыма орков и крушит всё на своём пути. Останови его, пока бор не стал ловушкой для всей долины!',
  outro:'Великолепно! Возьми зелёную броню и шлем — остальное найдёшь у врагов или в лавке. Пора выдвигаться на юг.'}),

 /* Акт II — Синее знамя (синие вещи до 21 ур.) */
 Q(11,3,'mob',7,'Осенний набег',c=>[...sAll(c,'b10',['helm','boots'])],{chapter:'Акт II · Синее знамя',gold:1600,
  intro:'В Рыжей роще хозяйничают тигры и налётчики. Каменный Брод просит помощи: караваны с зерном не могут пройти через листву.',
  outro:'Дорога снова дышит! Возьми синие элементы доспеха — с ними тебе покорятся старые руины.'}),
 Q(13,3,'boss',1,'Клык Рыжей рощи',c=>[...sAll(c,'b10',['weapon','armor'])],{chapter:'Акт II · Синее знамя',gold:2200,
  intro:'Полосатый царь рвёт лошадей и пугает даже стражников. Победи хищника, и караванщики одарят тебя редкой синей сталью.',
  outro:'Рыжая роща затихла. Загляни в Каменный Брод — оттуда ведёт путь в вересковые земли.'}),
 Q(15,5,'mob',8,'Костяной рубеж',c=>[...sAll(c,'b15',['legs','hands'])],{chapter:'Акт II · Синее знамя',gold:2800,
  intro:'В Вересковой пустоши поднялись павшие воины. Старый курган гудит по ночам — кто-то снова зовёт мёртвых под знамёна.',
  outro:'Ты устоял против древней нежити. Осталось сразить того, кто её поднял.'}),
 Q(17,5,'boss',1,'Знамя мёртвого рыцаря',c=>[...sAll(c,'b15',['weapon','cape'])],{chapter:'Акт II · Синее знамя',gold:3600,
  intro:'Костяной рыцарь охраняет угасшую башню и держит путь в болота. Сотри его в пыль, чтобы сорвать проклятие с пустоши.',
  outro:'Прах развеян! Но на его щите был знак глубинного змея — тревожный след тянется к Туманным топям.'}),
 Q(19,6,'mob',9,'Шёпот болот',c=>[...sAll(c,'b20',['armor','helm'])],{chapter:'Акт II · Синее знамя',gold:4400,
  intro:'Над топями сгустился синий туман, а вода стала ледяной. Говорят, гигантские скорпионы и болотные скелеты боятся кого-то ещё более древнего.',
  outro:'Ты всё ближе к сердцу болот! Остался последний рывок.'}),
 Q(21,6,'boss',1,'Сердце топей',c=>[...sAll(c,'b20',['weapon']),jewel('neck',2,20,c)],{chapter:'Акт II · Синее знамя',gold:5200,
  intro:'Гнилой панцирь затопил старую гать. Одолей чудовище — и перед тобой откроется дорога в Серые скалы и столицу Златоград.',
  outro:'Редкая синяя награда твоя! Златоград уже ждёт героя, способного пройти сквозь камни и пески.'}),

 /* Акт III — Аметистовый закат (фиол вещи до 30 ур.) */
 Q(23,7,'mob',9,'Эхо Серых скал',c=>[...sAll(c,'p15',['boots','hands'])],{chapter:'Акт III · Аметистовый закат',gold:6000,
  intro:'Каменные големы проснулись в ущелье и завалили тракт в Златоград. Городские кузнецы пообещали аметистовую броню тому, кто очистит перевал.',
  outro:'Ущелье дрогнуло, но не устояло! Мастер уже заканчивает фиолетовые клинки и доспехи.'}),
 Q(25,7,'boss',1,'Каменная корона',c=>[...sAll(c,'p15',['weapon','armor'])],{chapter:'Акт III · Аметистовый закат',gold:7000,
  intro:'Повелитель скал высек себе трон прямо над дорогой. Обрушь каменного исполина, и столица встретит тебя с почестями.',
  outro:'Серые скалы свободны! Но за ними раскинулись Янтарные дюны — а там бушует золотая буря.'}),
 Q(27,9,'mob',10,'Пыль Янтарных дюн',c=>[...sAll(c,'p22',['helm','legs'])],{chapter:'Акт III · Аметистовый закат',gold:8000,
  intro:'В пустыне пропали разведчики из Приливного причала. Песчаные големы и скорпионы охраняют древние обломки, выброшенные морем.',
  outro:'На обломках те же водные руны, что и в топях! Кто-то зовёт бурю со стороны океана.'}),
 Q(28,9,'boss',1,'Жало пустыни',c=>[...sAll(c,'p22',['weapon']),jewel('ring',3,26,c)],{chapter:'Акт III · Аметистовый закат',gold:9200,
  intro:'Песчаный тиран сторожит путь к Приливному причалу. Сломи его панцирь, чтобы моряки снова смогли спускать корабли на воду.',
  outro:'Путь к морю открыт! У самого причала шепчут, что на дальнем острове проснулся дракон.'}),
 Q(29,9,'mob',12,'Печать бури',c=>[...sAll(c,'p29',['armor','cape'])],{chapter:'Акт III · Аметистовый закат',gold:10500,
  intro:'Перед отплытием нужно закалить волю и добыть аметистовую эгиду заката. Срази сильнейших тварей дюн и докажи свою стойкость.',
  outro:'Почти готово! Ещё один бой с тираном — и закатная реликвия будет твоей.'}),
 Q(30,9,'boss',1,'Оковы заката',c=>[...sAll(c,'p29',['weapon']),jewel('relic',3,30,c)],{chapter:'Акт III · Аметистовый закат',gold:12000,
  intro:'Последний раз сойдись с Песчаным тираном, чтобы вырвать у пустыни фиолетовое оружие и древнюю реликвию. Потом — курс на остров!',
  outro:'Награда заката твоя! Пора в Приливный причал — капитан ждёт тебя у пирса.'}),

 /* Акт IV — Золотой флот (голд сеты 32 и 38) */
 Q(32,12,'mob',10,'Проклятый берег',c=>[...sAll(c,'g32',['helm','boots'])],{chapter:'Акт IV · Золотой флот',gold:14000,
  intro:'Добро пожаловать на остров! Пираты Бухты Чайки продали душу морскому дракону и грабят суда. Пробей их линию на Пиратском берегу.',
  outro:'Корсары бегут к воде! Возьми первые части легендарного золотого сета.'}),
 Q(34,12,'mob',12,'Порох и паруса',c=>[...sAll(c,'g32',['legs','cape'])],{chapter:'Акт IV · Золотой флот',gold:15500,
  intro:'В бухте нашлась карта затопленного грота, но капитан разорвал её между своими отрядами. Выбей остатки шайки с берега!',
  outro:'Карта собрана! Теперь у нас есть вход в логово слуг Ашгара.'}),
 Q(35,12,'boss',1,'Кодекс капитана',c=>[...sAll(c,'g32',['weapon','armor'])],{chapter:'Акт IV · Золотой флот',gold:18000,
  intro:'Капитан пиратов хранит ключ от врат Затопленного грота. Победи морского разбойника и забери легендарное золото!',
  outro:'Легендарное золото 32 уровня твоё! Впереди — холодные глубины и тритоны.'}),
 Q(36,13,'mob',12,'Соль и железо',c=>[...sAll(c,'g36',['helm','hands'])],{chapter:'Акт IV · Золотой флот',gold:20000,
  intro:'Затопленный грот звенит от трезубцев тритонов и чешуи морских змеев. Они не пускают смертных к нижней бездне. Прорвись глубже!',
  outro:'Ты выдерживаешь давление глубин. Пора добыть легендарный доспех 38 уровня.'}),
 Q(37,13,'mob',12,'Доспех глубин',c=>[...sAll(c,'g36',['legs','cape'])],{chapter:'Акт IV · Золотой флот',gold:22000,
  intro:'Элитные змеи стерегут коралловую кузню. Отбери у них слитки и сокруши стражу прохода.',
  outro:'Ещё один удар — и сам Страж грота падёт перед тобой.'}),
 Q(38,13,'boss',1,'Печать грота',c=>[...sAll(c,'g36',['weapon','armor'])],{chapter:'Акт IV · Золотой флот',gold:25000,
  intro:'Страж грота не пропустил ни одного героя за сто лет. Срази его, чтобы добыть легендарную экипировку 38 уровня и открыть спуск в Бездну!',
  outro:'Печать грота сломана! За ней клубится синяя тьма Бездны Тризубцев.'}),

 /* Акт V — Миф и бездна (мифик 40, S-оружие с 42) */
 Q(40,14,'mob',14,'Трезубцы Бездны',c=>[...sAll(c,'m40',['helm','legs'])],{chapter:'Акт V · Миф и бездна',gold:28000,
  intro:'Бездна Тризубцев — последний рубеж перед Логовом Ашгара. В этих стенах рождаются мифические доспехи. Покажи глубинному воинству свою ярость!',
  outro:'Даже элитные тритоны шепчут твоё имя со страхом. Впереди ждёт Владыка глубин.'}),
 Q(42,14,'boss',1,'Сердце океана',c=>[...sAll(c,'m40',['weapon','armor'])],{chapter:'Акт V · Миф и бездна',gold:32000,
  intro:'Владыка глубин держит врата в самое Логово Ашгара. Сокруши его и прими мифическое оружие и броню 40 уровня. С 42 уровня тебе также под силу оружие ранга S!',
  outro:'Мифическая награда твоя! Помни: за каждый бой с Ашгаром падает 1 осколок — за него у торговца берут оружие и броню ранга S.'}),
 Q(44,15,'mob',15,'Шёпот у чешуи',()=>[],{chapter:'Акт V · Миф и бездна',gold:36000,
  intro:'Стены Логова Ашгара дрожат от дыхания дракона. Сначала выбей глубинных тритонов и панцирных змеев вокруг его алтаря — не дай им ударить в спину.',
  outro:'Алтарь свободен. Теперь ничто не стоит между тобой и древним водным драконом.'}),
 Q(46,15,'boss',1,'Первая кровь дракона',()=>[],{chapter:'Акт V · Миф и бездна',gold:42000,
  intro:'Испытай сталь против самого Водного дракона Ашгара! Забери первый Осколок Ашгара и покажи, что смертные способны ранить легенду.',
  outro:'Ашгар отступил в пучину, но его сердце снова бьётся… Осколок твой! Достигни 49 уровня — тогда откроется последнее испытание.'}),

 /* Акт VI — Выбор судьбы (ур. 49 — финальный квест, открывающий Ад или Рай навсегда) */
 Q(49,15,'boss',10,'Десять печатей Ашгара',()=>[],{chapter:'Акт VI · Выбор судьбы',gold:60000,unlockSide:1,
  intro:'Небо и Бездна услышали о твоей славе! Чтобы доказать право на великий дар, срази Водного дракона Ашгара 10 раз и разбей все десять его печатей. После этого откроется единственный выбор: Рай или Ад — навсегда.',
  outro:'Десять печатей пали! Отныне тебе открыт выбор стороны — Рай или Ад. Открой Меню → Фракция и прими судьбу. Этот выбор делается только один раз!'})];
const xpNeed=l=>30+l*l*8;
const qXp=Qq=>Math.round(xpNeed(Qq.lvl)*(Qq.kind==='boss'?.15:.12));
/* ===== МИР: у каждой локации своя карта (см. zones.js), строится по требованию ===== */
const T=16;
let MW=30,MH=34,solid=[],ground=[],objs=[];
let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
const pk=a=>a[rnd()*a.length|0];
/* объекты рисуются в 4 раза плотнее мира (2x Retina поверх 2x спрайтов); ns: проходимый декор */
const PR=1.5,pArt=(w,h,s=1,ox=0,oy=0,r=PR)=>{const a=new Art(Math.ceil(w*r),Math.ceil(h*r),s*r,ox,oy);a.res=r;return a};
function obj(img,tx,ty,w,h,ns){const k=img.k||1,iw=img.width/2/k,ih=img.height/2/k,o={img,x:tx*T+w*T/2-iw/2,y:(ty+h)*T-ih,by:(ty+h)*T};objs.push(o);
 if(!ns)for(let j=ty;j<ty+h;j++)for(let i=tx;i<tx+w;i++)if(solid[j]&&i>=0&&i<MW)solid[j][i]=1;return o}
const _pr=s=>()=>{s=(s*16807)%2147483647;return(s-1)/2147483646};
const _lush=(c,t,to=[238,255,155])=>hex(mix(rgb(c),to,t));
const _deep=(c,t,to=[10,24,48])=>hex(mix(rgb(c),to,t));
function _leafCluster(A,cx,cy,rx,ry,col,hi,lo,r,n=7){
 A.layer(col,a=>{a.ell(cx,cy,rx,ry);for(let i=0;i<n;i++){const q=i/n*6.283+r()*.35;a.ell(cx+Math.cos(q)*rx*.8,cy+Math.sin(q)*ry*.72,rx*.34+r()*rx*.12,ry*.3+r()*ry*.1)}},false);
 if(hi)for(let i=0;i<Math.max(2,Math.round(rx*.45));i++){const q=Math.PI+0.15+r()*1.75;A.dot(hi,cx+Math.cos(q)*rx*(.2+r()*.52),cy+Math.sin(q)*ry*(.25+r()*.48),2,1)}
 if(lo)for(let i=0;i<Math.max(2,Math.round(rx*.4));i++){const q=0.2+r()*2.2;A.dot(lo,cx+Math.cos(q)*rx*(.25+r()*.55),cy+Math.sin(q)*ry*(.45+r()*.35),2,1)}}
function pine(tone){const r=_pr((rgb(tone)[0]*131+rgb(tone)[1]*37+rgb(tone)[2])|1),W=68,H=104,cx=34,A=pArt(W,H);
 /* grounding shadow + gnarled buttressed trunk */
 A.layer('#18241e',a=>a.ell(cx,H-5,18,5),true);
 A.layer('#5a3420',a=>{a.taper(cx,58,8,cx,H-5,13);a.poly([[cx-7,H-13],[cx-15,H-4],[cx-6,H-6],[cx,H-3],[cx+6,H-6],[cx+16,H-4],[cx+8,H-13]])});
 A.layer('#7c4c30',a=>a.taper(cx-2,60,3,cx-3,H-8,4),true);
 A.layer('#3a2016',a=>{a.line(cx+2,64,cx+3,H-8,1.5);a.line(cx-1,72,cx-2,H-7,1)},true);
 A.dot('#4a7a38',cx-10,H-7,4,2);A.dot('#5e9640',cx-9,H-8,2,1);A.dot('#4a7a38',cx+6,H-6,4,2);
 /* 6 layered drooping bough tiers with deep AO underside & feathery needle tips */
 const tiers=6;
 for(let i=tiers-1;i>=0;i--){
  const y=4+i*12.5,h=21+i*2.2,half=8.5+i*4.6,sw=(r()-.5)*1.8,
   base=_deep(tone,i*.06,[10,30,48]),
   sh=_deep(base,.4,[8,22,42]),
   mid=i===0?_lush(base,.12):base,
   hi=_lush(base,.34,[215,252,165]),
   tip=_lush(base,.46,[236,255,190]);
  /* deep dark hanging underside bough fringe */
  const uPts=[[cx+sw,y+4]];
  for(let j=1;j<=5;j++){const f=j/5;uPts.push([cx+sw+half*f,y+h*(.6+f*.42)+2],[cx+sw+half*f-3,y+h*(.6+f*.42)-1])}
  uPts.push([cx+sw,y+h+4]);
  for(let j=5;j>=1;j--){const f=j/5;uPts.push([cx+sw-half*f+3,y+h*(.6+f*.42)-1],[cx+sw-half*f,y+h*(.6+f*.42)+2])}
  A.layer(sh,a=>a.poly(uPts));
  /* main jagged organic spruce canopy */
  const pts=[[cx+sw,y]];
  for(let j=1;j<=5;j++){const f=j/5,ex=half*f+(r()-.5)*2.2,ey=y+h*(.12+f*.82);pts.push([cx+sw+ex,ey],[cx+sw+ex-3.5-f,ey-2.5])}
  pts.push([cx+sw,y+h-1]);
  for(let j=5;j>=1;j--){const f=j/5,ex=half*f+(r()-.5)*2.2,ey=y+h*(.12+f*.82);pts.push([cx+sw-ex+3.5+f,ey-2.5],[cx+sw-ex,ey])}
  A.layer(mid,a=>a.poly(pts));
  /* individual needle sprays & sunlit upper-left clusters */
  const nCnt=14+i*5;
  for(let n=0;n<nCnt;n++){
   const fy=.18+r()*.76,ny=y+fy*h,nx=cx+sw+(r()*2-1)*half*fy*.82;
   const lit=nx<cx+sw+2&&fy<.72;
   A.layer(lit?(r()>.45?hi:tip):sh,a=>a.poly([[nx,ny-1],[nx-2.6,ny+3.5],[nx,ny+1.6],[nx+2.6,ny+3.5]]),true)}
  /* pine-cone accents on lower boughs */
  if(i>=2&&i<=4)for(let k=0;k<2;k++){const px=cx+sw+(k?1:-1)*half*(.38+r()*.28),py=y+h*.78+r()*2;A.dot('#462414',px,py,2,3);A.dot('#6e3e22',px,py,1,2)}
 }
 A.dot(tipCol(tone),cx-1,3,2,4);
 return A.done()}
function tipCol(tone){return _lush(tone,.5,[235,255,195])}
function oak(tone){const r=_pr((rgb(tone)[0]*97+rgb(tone)[1]*53+rgb(tone)[2]*7)|1),W=96,H=104,cx=48,A=pArt(W,H);
 const rgbT=rgb(tone),isAut=rgbT[0]>rgbT[1]+18,isSwamp=rgbT[0]<82&&rgbT[1]<108,isHeath=rgbT[2]>rgbT[1]+6;
 const shCol=_deep(tone,.42,[12,30,52]),deepCol=_deep(tone,.56,[10,20,38]),hiCol=_lush(tone,.32,isAut?[255,232,120]:isHeath?[225,212,250]:[228,252,138]),topCol=_lush(tone,.5,isAut?[255,244,165]:[244,255,180]);
 /* soft base ground shadow + spreading mossy roots */
 A.layer('#18221c',a=>a.ell(cx,H-6,26,6),true);
 A.layer('#5e3824',a=>{
  a.taper(cx,48,13,cx,H-10,16);
  a.taper(cx-3,56,7,25,40,4);a.taper(cx+4,54,7,71,38,4);a.taper(cx,50,5,44,32,3);
  a.poly([[cx-10,H-18],[cx-24,H-5],[cx-14,H-8],[cx-8,H-3],[cx-2,H-7],[cx+5,H-3],[cx+12,H-8],[cx+25,H-5],[cx+11,H-18]])});
 /* bark ridges, sunlit left side & dark hollow knot */
 A.layer('#855436',a=>{a.taper(cx-4,56,4,cx-6,H-12,5);a.line(cx-8,H-14,cx-19,H-6,2.5);a.line(cx-4,58,28,42,2)},true);
 A.layer('#3b2218',a=>{a.line(cx+3,56,cx+4,H-11,2);a.line(cx-1,64,cx-2,H-12,1.5);a.line(cx+8,H-15,cx+19,H-6,2);a.ell(cx-1,68,2.5,3.5)},true);
 /* root moss tufts */
 const moss=isAut?'#8a7a2c':'#447a34';
 for(const[mx,my]of[[cx-16,H-8],[cx+12,H-7],[cx-5,H-6]]){A.dot(moss,mx,my,4,2);A.dot(_lush(moss,.35),mx,my-1,2,1)}
 /* deep inner foliage cavity & under-crown shadow lobes */
 [[cx,36,29,22],[26,46,19,14],[70,46,19,14],[34,26,18,14],[63,26,18,14],[48,51,21,13]].forEach(([x,y,rx,ry])=>_leafCluster(A,x,y,rx,ry,deepCol,null,null,r,10));
 /* shadow-side dense lower foliage */
 [[cx+12,42,17,13],[cx-14,44,16,12],[68,38,16,12],[48,46,18,12],[22,42,15,12]].forEach(([x,y,rx,ry])=>_leafCluster(A,x,y,rx,ry,shCol,tone,deepCol,r,8));
 /* mid-tone sculpted crown lobes (asymmetric organic canopy) */
 [[cx-4,31,24,18],[24,38,15,12],[70,36,15,12],[58,21,15,12],[34,20,16,12],[48,38,16,12],[31,42,12,10]].forEach(([x,y,rx,ry])=>_leafCluster(A,x,y,rx,ry,tone,hiCol,shCol,r,9));
 /* sunlit upper-left leafy domes & dappled highlights */
 [[32,17,12,9],[48,11,11,8],[61,25,10,8],[21,31,9,7],[41,24,11,8]].forEach(([x,y,rx,ry])=>_leafCluster(A,x,y,rx,ry,hiCol,topCol,tone,r,7));
 /* fine crisp leaf-cluster stipple & subtle biome accents */
 for(let i=0;i<220;i++){const x=10+r()*76,y=5+r()*56;if(A.has(x,y)){const dSun=(x*.85+y)<76,c=dSun?(r()>.5?topCol:hiCol):(r()>.45?shCol:deepCol);A.dot(c,x,y,r()>.6?2:1,1)}}
 /* golden highlights / berries / acorns / hanging moss */
 if(isSwamp)for(const[mx,my,ml]of[[24,50,12],[34,54,10],[62,52,13],[71,48,10],[48,57,9]]){A.layer('#566e3c',a=>a.taper(mx,my,2.5,mx+(r()-.5)*2,my+ml,1),true);A.dot('#789450',mx,my+1,1,ml*.6)}
 if(isAut)for(let i=0;i<18;i++){const x=18+r()*60,y=10+r()*42;if(A.has(x,y))A.dot(r()>.5?'#ffda58':'#ff8a28',x,y,2,2)}
 if(!isAut&&!isSwamp&&!isHeath)for(let i=0;i<10;i++){const x=20+r()*56,y=12+r()*36;if(A.has(x,y))A.dot(r()>.5?'#f0e8a8':'#c86048',x,y,1,1)}
 return A.done()}
function house(w,roof,wall){
 const W=w*T*2,H=154,A=pArt(W,H,1,0,4,1.25),M=W/2,r=_pr((W*37+rgb(roof)[0]*17+rgb(wall)[1]*11)|1);
 const stDk='#30323e',stMd='#4e5160',stHi='#747888',stRim='#9498a8';
 const oakDk='#261b18',oakMd='#3c2a22',oakHi='#5a4234',iron='#23242c',ironHi='#4c5060';
 const wSh=wshade(wall,.24,[20,20,34]),wHi=wlite(wall,.14);
 const rDk=wshade(roof,.46,[14,14,28]),rMid=roof,rHi=wlite(roof,.18);
 const glow=r()>.25?'#e8a846':'#c88438',glowHi=r()>.25?'#ffe292':'#ffd070';
 /* мягкая тень у цоколя */
 A.layer('#14141c',a=>a.ell(M,H-3,W*.47,5),true);
 /* высокий каменный цоколь с тёсаными блоками и отдушиной */
 A.layer(stMd,a=>a.rect(11,126,W-22,22));
 for(let y=128;y<147;y+=5)for(let x=12+((y/5|0)%2)*6;x<W-16;x+=12){
  const bw=Math.min(11,W-12-x),st=r()>.5?'#585b6a':r()>.5?'#484b58':'#626574';
  A.layer(st,a=>a.rect(x,y,bw,4),true);A.dot(stHi,x,y,bw-1,1);A.dot(stDk,x,y+4,bw,1)}
 /* карниз цоколя и подвальная решётка */
 A.layer(stHi,a=>a.rect(9,123,W-18,4));A.dot(stDk,9,126,W-18,1);
 if(W>=140){A.layer('#16161e',a=>a.poly([[22,143],[22,135],[27,131],[32,135],[32,143]]),true);
  for(const gx of[25,29])A.dot(ironHi,gx,133,1,10)}
 /* стены нижнего яруса (тёплый старый камень/штукатурка) */
 A.layer(wall,a=>a.rect(14,80,W-28,44));
 A.layer(wSh,a=>a.rect(14,80,W-28,7),true);
 /* выступающий второй готический ярус (фахверк-джетти) на резных кронштейнах */
 A.layer(wSh,a=>a.rect(9,56,W-18,26));
 A.layer(wall,a=>a.rect(10,56,W-20,24),true);
 A.layer(wHi,a=>a.rect(11,57,W-22,5),true);
 /* резные деревянные кронштейны под выступом */
 A.layer(oakDk,a=>a.rect(8,79,W-16,4),true);
 for(let x=14;x<=W-18;x+=16)A.layer(oakMd,a=>a.poly([[x,82],[x+5,82],[x+3,89],[x,89]]),true);
 /* угловые каменные контрфорсы с фасками */
 for(const d of[0,1]){const bx=d?W-21:11;
  A.layer(stMd,a=>a.poly([[bx,147],[bx+10,147],[bx+10,80],[bx+7,60],[bx+3,60],[bx,80]]));
  for(let y=66;y<145;y+=10)A.layer(y%20?stHi:stDk,a=>a.rect(bx+(d?1:1),y,8,3),true);
  A.layer(stRim,a=>a.poly([[bx,80],[bx+5,72],[bx+10,80]]),true)}
 /* тёмный готический фахверк (балки и раскосы) */
 A.layer(oakMd,a=>{
  for(const x of[10,Math.round(W*.3),Math.round(W*.7)-4,W-14])a.rect(x,56,4,25);
  a.rect(10,56,W-20,4);a.rect(14,119,W-28,4);
  a.line(14,79,28,59,2.8);a.line(W-14,79,W-28,59,2.8);
  for(const x of[18,W-22])a.rect(x,83,4,36);
  a.line(21,119,35,84,2.4);a.line(W-21,119,W-35,84,2.4)});
 A.layer(oakDk,a=>{a.rect(10,59,W-20,1);a.rect(14,122,W-28,1)});
 /* высокая готическая стрельчатая дверь в каменном портале */
 A.layer(stDk,a=>a.rect(M-19,141,38,6));A.layer(stHi,a=>a.rect(M-21,144,42,4));
 A.layer(stMd,a=>a.poly([[M-16,143],[M-16,108],[M-11,96],[M,88],[M+11,96],[M+16,108],[M+16,143]]));
 A.layer(stHi,a=>a.poly([[M-15,108],[M-10,97],[M,90],[M+10,97],[M+15,108],[M+11,108],[M,95],[M-11,108]]),true);
 A.layer('#1c1416',a=>a.poly([[M-11,143],[M-11,110],[M-7,100],[M,94],[M+7,100],[M+11,110],[M+11,143]]),true);
 A.layer(oakMd,a=>a.poly([[M-9.5,143],[M-9.5,111],[M-6,102],[M,96.5],[M+6,102],[M+9.5,111],[M+9.5,143]]),true);
 for(const x of[M-5,M,M+5])A.dot(oakDk,x,100,1,42);
 /* кованые петли и кольцо двери */
 A.layer(iron,a=>{a.rect(M-9,116,12,2);a.rect(M-9,130,12,2);a.ell(M+5,123,2.2,2.2)},true,'metal');
 A.dot(ironHi,M-8,116,8,1);A.dot('#d4a84c',M+4,122,1.5,1.5);
 /* кованый настенный фонарь рядом с дверью */
 const lx=M+21;A.layer(iron,a=>{a.line(lx-4,102,lx+3,102,1.6);a.rect(lx,103,6,8);a.poly([[lx-1,103],[lx+3,98],[lx+7,103]])},true,'metal');
 A.dot('#ffcf62',lx+1,104,4,6);A.dot('#fff4c4',lx+2,105,2,3);
 /* высокие стрельчатые окна (с переплётом и витражным тёплым светом) */
 const drawLancet=(wx,wy,ww,wh)=>{
  A.layer(stDk,a=>a.poly([[wx-2,wy+wh+2],[wx-2,wy+8],[wx+ww/2,wy-3],[wx+ww+2,wy+8],[wx+ww+2,wy+wh+2]]),true);
  A.layer(stHi,a=>a.poly([[wx-3,wy+wh+1],[wx+ww+3,wy+wh+1],[wx+ww+3,wy+wh+4],[wx-3,wy+wh+4]]),true);
  A.layer(glow,a=>a.poly([[wx,wy+wh],[wx,wy+8],[wx+ww/2,wy],[wx+ww,wy+8],[wx+ww,wy+wh]]),true,'metal');
  A.layer(glowHi,a=>a.poly([[wx+2,wy+wh-3],[wx+2,wy+9],[wx+ww/2,wy+3],[wx+ww/2+1,wy+wh-3]]),true,'metal');
  /* каменный крестовой переплёт */
  A.dot(iron,wx+ww/2-.5,wy+1,1.6,wh-1);A.dot(iron,wx,wy+Math.round(wh*.46),ww,1.5);
  A.dot(iron,wx,wy+Math.round(wh*.76),ww,1.2)};
 if(W>=140){
  drawLancet(25,94,13,22);drawLancet(W-38,94,13,22);
  drawLancet(24,62,11,15);drawLancet(W-35,62,11,15);
  if(W>=160)drawLancet(M-5,61,10,16)}
 else{drawLancet(20,94,12,20);drawLancet(W-32,94,12,20);drawLancet(M-6,61,12,16)}
 /* высокая каменная труба с короной */
 A.layer(stMd,a=>a.rect(W-42,6,15,44));
 for(let y=10;y<46;y+=7)A.dot(stDk,W-42,y,15,1);
 A.layer(stDk,a=>a.rect(W-45,4,21,5));A.layer(stHi,a=>a.rect(W-46,2,23,3));
 A.layer(iron,a=>a.poly([[W-42,2],[W-34.5,-2],[W-27,2]]),true,'metal');
 /* крутая готическая сланцевая двускатная крыша */
 A.layer(rDk,a=>a.poly([[0,61],[20,14],[W-20,14],[W,61]]));
 /* ряды черепицы с прохладным сланцевым оттенком */
 for(let row=0;row<9;row++){
  const y=14+row*5.2,ins=20*(1-(row+.4)/9.4);
  for(let x=ins+((row%2)*4.5);x<W-ins-7;x+=9){
   const shade=r()>.55?rHi:r()>.4?rMid:rDk;
   A.layer(shade,a=>a.poly([[x,y],[x+9,y],[x+9,y+4.4],[x+4.5,y+6.2],[x,y+4.4]]),true);
   A.dot(oakDk,x,y+5,9,1)}}
 /* карниз крыши и тёмные щипцы */
 A.layer(oakDk,a=>{a.line(-1,61,20,14,4.2);a.line(W+1,61,W-20,14,4.2);a.rect(18,11,W-36,4.5)});
 A.layer(iron,a=>{
  for(let x=26;x<W-24;x+=12)a.poly([[x,11],[x+2,5],[x+4,11]]);
  /* острые пики-флюгеры на концах конька */
  for(const fx of[20,W-20]){a.rect(fx-1,2,2,12);a.poly([[fx-3,7],[fx,1],[fx+3,7]])}},true,'metal');
 /* центральная готическая слуховая башенка-дормер */
 A.layer(wSh,a=>a.poly([[M-14,46],[M-14,32],[M,15],[M+14,32],[M+14,46]]));
 A.layer(rDk,a=>a.poly([[M-19,35],[M,10],[M+19,35],[M+15,36],[M,16],[M-15,36]]));
 A.layer(oakHi,a=>{a.line(M-17,34,M,12,2.2);a.line(M+17,34,M,12,2.2)},true);
 A.layer(iron,a=>{a.rect(M-.8,2,1.6,12);a.poly([[M-2.5,6],[M,1],[M+2.5,6]])},true,'metal');
 drawLancet(M-5,26,10,16);
 /* тёмный кованый флюгер-кронштейн или маленький герб у фасада */
 if(r()>.4){A.layer('#6e1e26',a=>a.poly([[20,82],[28,82],[28,96],[24,91],[20,96]]),true);
  A.dot('#c8a252',21,83,6,1);A.dot('#c8a252',23.5,85,1,5)}
 return A.done()}
function fence(){const A=pArt(34,38,1,1,2);
 /* кованая готическая ограда с пиками и каменным столбом */
 A.layer('#1a1c24',a=>{a.rect(0,15,32,2.5);a.rect(0,26,32,2.5)});
 for(let x=4;x<30;x+=6){
  A.layer('#252834',a=>a.rect(x,10,2.5,24));
  A.layer('#5c6070',a=>a.poly([[x-1,11],[x+1.25,4],[x+3.5,11]]),true,'metal');
  A.dot('#787e92',x+1,12,1,12)}
 /* угловой каменный столбик с острым навершием */
 A.layer('#525564',a=>a.rect(0,11,7,23));A.layer('#7a7e90',a=>a.poly([[-1,11],[3.5,5],[8,11]]),true);
 A.dot('#30323e',0,19,7,1);A.dot('#30323e',0,27,7,1);return A.done()}
function statue(){const W=64,H=124,A=pArt(W,H,1,0,0,1.25),cx=32;
 const stDk='#2d303c',stMd='#535766',stHi='#808596';
 const mbDk='#828694',mbMd='#b6bac8',mbHi='#e4e8f4';
 const brDk='#5c4528',brMd='#a07f46',brHi='#d4b26e';
 /* тень и ступенчатый восьмигранный пьедестал из тёмного гранита */
 A.layer('#12131b',a=>a.ell(cx,H-4,25,6),true);
 A.layer(stDk,a=>a.poly([[5,H-4],[9,H-14],[55,H-14],[59,H-4]]));
 A.layer(stMd,a=>a.poly([[10,H-14],[14,H-36],[50,H-36],[54,H-14]]));
 /* стрельчатые ниши на постаменте */
 for(const nx of[19,cx,45]){A.layer('#242632',a=>a.poly([[nx-4,H-16],[nx-4,H-28],[nx,H-33],[nx+4,H-28],[nx+4,H-16]]),true);
  A.dot(stHi,nx-4,H-16,8,1)}
 A.layer(stHi,a=>a.rect(9,H-41,46,6));A.layer(stDk,a=>a.rect(9,H-36,46,2));
 A.layer(brMd,a=>a.rect(18,H-39,28,3),true,'metal');
 /* готическая стрельчатая арка-ореол за спиной ангела */
 A.layer(brDk,a=>a.poly([[16,H-41],[15,44],[21,22],[cx,6],[43,22],[49,44],[48,H-41]]));
 A.layer('#1a1e2e',a=>a.poly([[20,H-41],[19,46],[24,26],[cx,12],[40,26],[45,46],[44,H-41]]),true);
 A.layer(brHi,a=>a.poly([[21,22],[cx,6],[43,22],[41,25],[cx,11],[23,25]]),true,'metal');
 /* крылья ангела (мрамор + состаренная бронза на кромках) */
 for(const d of[-1,1]){
  A.layer(mbDk,a=>a.poly([[cx+d*5,42],[cx+d*15,18],[cx+d*28,10],[cx+d*26,28],[cx+d*30,31],[cx+d*23,44],[cx+d*25,52],[cx+d*16,60],[cx+d*18,67],[cx+d*7,64]]),false,'metal');
  A.layer(mbHi,a=>a.poly([[cx+d*6,42],[cx+d*14,22],[cx+d*24,14],[cx+d*21,30],[cx+d*14,44]]),true,'metal');
  for(const[a1,b1]of[[14,26],[18,38],[14,50]])A.layer(stDk,a=>a.line(cx+d*7,44,cx+d*(a1+8),b1,1),true)}
 /* фигура крылатой богини/стража (светлый мрамор в складках) */
 A.layer(mbMd,a=>a.poly([[cx-7,42],[cx+7,42],[cx+10,60],[cx+14,H-41],[cx-14,H-41],[cx-10,60]]),false,'metal');
 A.layer(mbHi,a=>a.poly([[cx-5,44],[cx-1,44],[cx-4,H-42],[cx-10,H-42]]),true,'metal');
 for(const x of[27,32,37])A.layer(mbDk,a=>a.line(cx+(x-cx)*.45,56,x+(x-cx)*1.1,H-42,1.2),true);
 /* голова, капюшон/венец и сложенные на мече руки */
 A.layer(mbMd,a=>a.ell(cx,32,6,7),false,'metal');
 A.layer(brHi,a=>{a.ell(cx,19,7.5,3);a.ell(cx,19,5,1.5,0)},true,'metal');
 A.layer(mbHi,a=>{a.taper(cx-6,46,4,cx-1,56,2.8);a.taper(cx+6,46,4,cx+1,56,2.8)},true,'metal');
 /* двуручный меч стража, упёртый в постамент */
 A.layer('#cfd8e8',a=>a.poly([[cx-2,48],[cx+2,48],[cx+1.6,H-42],[cx-1.6,H-42]]),true,'metal');
 A.layer(brHi,a=>{a.rect(cx-7,47,14,2.6);a.ell(cx,40,2.4,2.4)},true,'metal');
 /* голубая руна света */
 A.layer('#52c8ff',a=>a.poly([[cx,53],[cx+3.5,58],[cx,63],[cx-3.5,58]]),false,'metal');
 A.dot('#d8f8ff',cx-.8,55.5,1.6,2.5);
 return A.done()}
/* ---- новые спрайты ---- */
const SPR={};const spr=(k,f)=>SPR[k]||(SPR[k]=f());
const wshade=(c,t,to=[10,24,50])=>hex(mix(rgb(c),to,t)),wlite=(c,t)=>hex(mix(rgb(c),[255,245,205],t));
function rock(tone,w=44,h=38){const r=_pr((rgb(tone)[0]*61+w*17+h)|1),A=pArt(w,h),rt=rgb(tone),isSand=rt[0]>rt[2]+40,isDark=rt[0]<75;
 /* ambient shadow under boulder cluster */
 A.layer('#1a161a',a=>a.ell(w/2,h-5,w/2-2,5),true);
 /* main sculpted multi-facet boulder with stepped cliff silhouette */
 A.layer(wshade(tone,.38,[14,18,32]),a=>a.poly([[3,h-6],[3,h*.58],[w*.14,h*.3],[w*.28,h*.14],[w*.56,3],[w*.74,h*.14],[w*.87,h*.36],[w-4,h-6],[w*.52,h-2]]));
 /* center stepped ridge plane */
 A.layer(tone,a=>a.poly([[4,h-7],[6,h*.56],[w*.18,h*.28],[w*.32,h*.16],[w*.55,4],[w*.64,h*.34],[w*.56,h*.58],[w*.68,h-6],[w*.28,h-4]]),true);
 /* deep shaded right cliff face */
 A.layer(wshade(tone,.26,[14,18,32]),a=>a.poly([[w*.55,4],[w*.73,h*.15],[w*.85,h*.37],[w-5,h-7],[w*.64,h-6],[w*.55,h*.56],[w*.63,h*.33]]),true);
 /* crisp sunlit upper-left bevel facet + ridge edge */
 A.layer(wlite(tone,.32),a=>a.poly([[w*.2,h*.28],[w*.32,h*.16],[w*.54,5],[w*.58,h*.28],[w*.4,h*.42],[w*.14,h*.46]]),true);
 A.layer(wlite(tone,.5),a=>a.poly([[w*.28,h*.16],[w*.5,6],[w*.46,h*.2],[w*.24,h*.3]]),true);
 /* rounded organic companion side stone */
 const cx2=w-Math.max(8,w*.17),crx=Math.max(5,w*.14),cry=Math.max(5,h*.18);
 A.layer(wshade(tone,.3,[14,18,32]),a=>a.ell(cx2,h-cry-3,crx,cry));
 A.layer(wlite(tone,.2),a=>a.ell(cx2-crx*.2,h-cry*1.25-3,crx*.62,cry*.52),true);
 /* etched horizontal strata shelves & fracture cracks */
 A.layer(wshade(tone,.54,[10,12,24]),a=>{
  a.line(w*.12,h*.54,w*.56,h*.48,1.2);a.line(w*.45,h*.42,w*.56,h*.78,1.1);
  a.line(w*.45,h*.42,w*.26,h*.64,1);a.line(w*.62,h*.32,w*.79,h*.5,1.1);a.line(w*.22,h*.76,w*.48,h*.73,1)},true);
 A.layer(wlite(tone,.26),a=>{a.line(w*.14,h*.56,w*.52,h*.5,1);a.line(w*.24,h*.78,w*.45,h*.75,1)},true);
 for(let i=0;i<Math.round(w*.75);i++){const sx=6+r()*(w-14),sy=7+r()*(h-14);if(A.has(sx,sy))A.dot(r()>.5?wlite(tone,.36):wshade(tone,.46),sx,sy,2,1)}
 /* biome-matched moss / sand dust on top ledges */
 if(!isDark){const mc=isSand?'#efe0b0':'#52883a';for(let i=0;i<4;i++){const mx=w*(.22+i*.1)+r()*3,my=h*(.18+(i%2)*.26)+r()*2;A.dot(mc,mx,my,3+r()*3|0,2);A.dot(wlite(mc,.35),mx,my-1,2,1)}}
 else for(let i=0;i<4;i++){const mx=w*(.22+i*.14),my=h*.52+r()*10;A.dot('#7a6258',mx,my,2,1)}
 return A.done()}
function deadTree(tone='#5c4838'){const r=_pr((rgb(tone)[0]*43+rgb(tone)[1]*19)|1),W=72,H=96,cx=36,A=pArt(W,H);
 const rt=rgb(tone),isChar=rt[0]<68&&rt[1]<58,isDesert=rt[0]>120,isSwamp=!isChar&&rt[0]<90&&rt[2]<62;
 const hi=wlite(tone,isDesert?.32:.22),sh=wshade(tone,.45,[14,16,28]);
 /* base shadow & clutching gnarled roots */
 A.layer('#181418',a=>a.ell(cx,H-5,19,5),true);
 A.layer(tone,a=>{
  a.taper(cx-1,38,7,cx+1,62,10);a.taper(cx+1,62,10,cx,H-8,13);
  a.poly([[cx-7,H-16],[cx-21,H-4],[cx-11,H-7],[cx-5,H-3],[cx+1,H-6],[cx+8,H-3],[cx+13,H-8],[cx+23,H-4],[cx+7,H-16]]);
  /* crooked multi-segment limbs with organic bends */
  a.taper(cx-1,51,5.5,21,40,4);a.taper(21,40,4,13,26,2.6);a.taper(13,26,2.6,6,12,1);a.taper(13,26,2,20,10,1);
  a.taper(cx+1,45,5,50,34,3.8);a.taper(50,34,3.8,59,21,2.4);a.taper(59,21,2.4,66,7,1);a.taper(59,21,1.8,51,6,1);
  a.taper(cx-1,38,4.6,34,24,3);a.taper(34,24,3,29,11,1.8);a.taper(29,11,1.8,24,3,1);a.taper(34,24,2,42,10,1);
  /* jagged snapped lower stub */
  a.taper(cx+4,62,3.5,53,53,1.5);
  /* wispy secondary twigs */
  a.taper(21,40,2.1,9,39,1);a.taper(50,34,2,63,34,1);a.taper(31,20,1.5,43,21,1)});
 /* weathered bark planes, cracks & hollow knot */
 A.layer(hi,a=>{a.taper(cx-3,40,2.5,cx-3,H-11,3.5);a.line(cx-3,48,20,39,1.5);a.line(20,39,13,26,1.3);a.line(cx-2,38,33,24,1.2);a.line(cx-6,H-13,cx-17,H-6,1.6)},true);
 A.layer(sh,a=>{a.line(cx+2,44,cx+4,H-11,1.8);a.line(cx-1,58,cx-1,H-14,1.2);a.line(cx+4,46,50,34,1.2);a.ell(cx,65,2.6,3.8)},true);
 /* biome accents: hanging swamp moss ONLY on swamp trees, glowing embers on volcanic charred trees */
 if(isSwamp)for(const[mx,my,ml]of[[13,28,14],[20,41,11],[57,24,15],[62,35,10],[33,19,12]]){A.layer('#4d6638',a=>a.taper(mx,my,2.5,mx+(r()-.5)*2,my+ml,1),true);A.dot('#749052',mx,my+1,1,ml*.55)}
 if(isChar){for(let i=0;i<7;i++){const ex=cx-4+r()*8,ey=42+r()*40;A.dot(r()>.4?'#ff7a28':'#ffc860',ex,ey,1,2)}for(let i=0;i<5;i++)A.dot('#6e626c',cx-16+r()*32,12+r()*22,2,1)}
 if(isDesert)for(let i=0;i<5;i++)A.dot('#c8b896',cx-13+r()*26,H-7,2,1);
 return A.done()}
function palm(){const r=_pr(7717),W=88,H=112,A=pArt(W,H),tx=48,ty=26;
 /* soft sandy shadow & dune grass tuft at root */
 A.layer('#5c4c34',a=>a.ell(37,H-5,16,5),true);
 /* graceful curved trunk built in overlapping ringed segments */
 const segs=13;let px=36,py=H-7;
 A.layer('#6e4c2e',a=>{
  for(let i=0;i<segs;i++){const t=i/(segs-1),nx=36+Math.sin(t*1.25)*12+t*3,ny=H-7-t*77,wd=11-t*4.5;
   a.taper(px,py,wd+1,nx,ny,wd);px=nx;py=ny}
  a.ell(36,H-7,8,4)});
 /* overlapping bark diamond ring scales + sunlit curve highlight */
 for(let i=0;i<segs;i++){const t=i/(segs-1),sx=36+Math.sin(t*1.25)*12+t*3,sy=H-7-t*77,wd=9.5-t*3.8;
  A.dot('#482f1c',sx-wd/2,sy,wd,1.8);A.dot('#9c7246',sx-wd/2+1,sy-3.2,Math.max(2,wd*.52),2.6);A.dot('#be9462',sx-wd/2+1,sy-3.5,Math.max(1,wd*.28),2)}
 /* base beachgrass blades */
 for(let i=0;i<5;i++){const gx=29+i*3.4;A.layer(i%2?'#4c8838':'#68a846',a=>a.taper(gx,H-5,2,gx+(i-2)*3.5,H-16-r()*5,1),true)}
 /* 11 lush arching pinnate fronds with curved spine & serrated leaflets */
 const frond=(ang,len,droop,col,hiCol,shCol)=>{
  const steps=9,pts=[];
  for(let i=0;i<=steps;i++){const f=i/steps,fx=tx+Math.cos(ang)*len*f,fy=ty+Math.sin(ang)*len*.42*f-Math.sin(f*Math.PI)*len*.25+f*f*droop;pts.push([fx,fy])}
  A.layer(shCol,a=>{for(let i=0;i<steps;i++)a.taper(pts[i][0],pts[i][1],2.4-i*.14,pts[i+1][0],pts[i+1][1],2.1-i*.14)},true);
  for(let i=1;i<steps;i++){const f=i/steps,[fx,fy]=pts[i],[nx,ny]=pts[i+1],dx=nx-fx,dy=ny-fy,lfLen=(8+Math.sin(f*Math.PI)*12)*(1-f*.18);
   A.layer(f<.55?hiCol:col,a=>{a.poly([[fx,fy],[fx+dx*.55,fy+dy*.5-1.5],[fx+dx*1.2-1,fy+lfLen],[fx-dx*.15,fy+lfLen*.78]])},true);
   if(i%2===0)A.dot(shCol,fx+dx*.2,fy+lfLen*.5,1,Math.max(2,lfLen*.4))}
  A.layer(hiCol,a=>{for(let i=0;i<steps;i++)a.line(pts[i][0],pts[i][1]-1,pts[i+1][0],pts[i+1][1]-1,1)},true)};
 /* back depth fronds */
 [[-2.4,31,18],[2.6,30,16],[-.6,30,17],[.25,29,18],[-1.1,26,10],[-2.05,27,10]].forEach(([a,l,d])=>frond(a,l,d,'#246a34','#3c8a42','#1a4a24'));
 /* clustered textured coconuts */
 A.layer('#4c2e16',a=>{a.ell(tx-4,ty+4,3.4,3.6);a.ell(tx+3,ty+5,3.4,3.6);a.ell(tx,ty+8,3.2,3.4);a.ell(tx+6,ty+2,2.8,3)});
 A.dot('#7a4e2a',tx-5,ty+2,2,2);A.dot('#7a4e2a',tx+2,ty+3,2,2);A.dot('#7a4e2a',tx-1,ty+6,2,2);
 /* foreground arching lush sunlit fronds */
 [[Math.PI+.08,35,25],[-.06,36,25],[Math.PI-.42,31,22],[.45,31,22],[-1.55,24,6]].forEach(([a,l,d],i)=>frond(a,l,d,i%2?'#369644':'#44aa4e','#76cc58','#226430'));
 return A.done()}
function cactus(){const r=_pr(4423),W=44,H=72,cx=22,A=pArt(W,H);
 /* sandy base shadow & desert pebbles */
 A.layer('#7c6848',a=>a.ell(cx,H-5,14,4),true);
 A.dot('#a89470',cx-10,H-5,3,2);A.dot('#c4b08a',cx+7,H-4,3,2);
 /* sculpted main trunk + 2 classic staggered arms + cute low bud */
 A.layer('#2a6c36',a=>{
  a.taper(cx,H-6,13,cx,12,11.5);a.ell(cx,12,5.8,5.5);
  a.taper(cx-3,44,5,7,40,4.5);a.ell(7,40,3.2,3.2);a.taper(7,40,6.5,7,23,6);a.ell(7,23,3,3);
  a.taper(cx+3,36,4.8,36,32,4.2);a.ell(36,32,3,3);a.taper(36,32,6,36,16,5.5);a.ell(36,16,2.8,2.8);
  a.taper(cx+4,53,3.8,33,49,3.4);a.ell(33,46,2.4,3.2)});
 /* vertical pleated 3D ribs on trunk and arms */
 A.layer('#1c4a26',a=>{a.line(cx+3,14,cx+4,H-8,1.5);a.line(cx-3,14,cx-3,H-8,1.2);a.line(8,25,8,41,1.1);a.line(37,18,37,33,1.1);a.line(34,44,34,50,1)},true);
 A.layer('#52aa54',a=>{a.line(cx-1,13,cx-1,H-9,2);a.line(cx-4.5,16,cx-4.8,H-9,1.3);a.line(5.5,24,5.5,39,1.3);a.line(34.5,17,34.5,31,1.2);a.line(32,44,32,49,1.2)},true);
 A.layer('#86d268',a=>{a.line(cx-2,14,cx-2,H-18,1);a.line(5,25,5,34,1);a.line(34,18,34,26,1)},true);
 /* neat spine tufts aligned along the vertical ribs */
 for(let y=16;y<H-10;y+=5.5){A.dot('#eef6c8',cx-5,y,1,1);A.dot('#eef6c8',cx,y+2,1,1);A.dot('#dcecb0',cx+4,y,1,1)}
 for(let y=26;y<39;y+=5){A.dot('#eef6c8',4,y,1,1);A.dot('#eef6c8',8,y+2,1,1)}
 for(let y=19;y<31;y+=5){A.dot('#eef6c8',33,y,1,1);A.dot('#eef6c8',37,y+2,1,1)}
 /* layered blooming cactus flowers on top and side arms */
 const flower=(fx,fy,s=1)=>{A.layer('#d83a7a',a=>{a.ell(fx-2.5*s,fy,2.3*s,1.8*s);a.ell(fx+2.5*s,fy,2.3*s,1.8*s);a.ell(fx,fy-2*s,2*s,2.2*s)},true);A.dot('#ff98c4',fx-1,fy-2,2,1);A.dot('#ffe260',fx-0.5,fy-1,2,2)};
 flower(cx,8,1.1);flower(36,13,.85);
 if(r()>.3)flower(7,20,.72);
 return A.done()}
function spire(tone='#3a3238',glow='#ff7a2a'){const r=_pr((rgb(tone)[0]*31+rgb(glow)[0]*13)|1),W=52,H=86,cx=26,A=pArt(W,H);
 const isLava=rgb(glow)[0]>200&&rgb(glow)[1]<170;
 /* base shadow */
 A.layer('#18141a',a=>a.ell(cx,H-6,21,5),true);
 /* jagged stepped volcanic basalt monolith + twin crystal shards */
 A.layer(wshade(tone,.3,[10,8,18]),a=>{
  a.poly([[4,H-6],[6,60],[11,54],[9,42],[16,32],[15,20],[23,14],[26,2],[30,15],[35,24],[34,38],[42,46],[40,62],[47,H-6],[cx,H-3]]);
  a.poly([[2,H-6],[5,56],[12,38],[17,H-6]]);
  a.poly([[36,H-6],[42,42],[48,54],[49,H-6]])});
 A.layer(tone,a=>a.poly([[6,H-7],[8,60],[13,52],[11,42],[18,30],[17,21],[24,14],[26,4],[29,34],[26,H-6]]),true);
 /* crisp faceted sunlit bevels */
 A.layer(wlite(tone,.24),a=>a.poly([[18,30],[17,21],[24,14],[26,5],[27,32],[19,52]]),true);
 A.layer(wlite(tone,.42),a=>a.poly([[21,18],[26,6],[26,24],[20,34]]),true);
 A.layer(wlite(tone,.2),a=>a.poly([[6,56],[12,39],[13,58],[7,68]]),true);
 /* etched horizontal strata fractures */
 A.layer(wshade(tone,.55,[8,6,14]),a=>{a.line(10,48,37,43,1.2);a.line(16,30,32,27,1);a.line(8,64,41,61,1.2)},true);
 /* glowing branching magma fissures (with hot core) */
 const crack=(pts,w1)=>{A.layer(glow,a=>{for(let i=0;i<pts.length-1;i++)a.taper(pts[i][0],pts[i][1],w1,pts[i+1][0],pts[i+1][1],Math.max(1,w1-.5))},true);
  if(isLava)A.layer('#fff090',a=>{for(let i=0;i<pts.length-1;i++)a.line(pts[i][0],pts[i][1],pts[i+1][0],pts[i+1][1],1)},true)};
 crack([[cx-1,16],[cx-3,34],[cx+4,50],[cx+1,70],[cx+3,79]],2.4);
 crack([[cx-3,34],[14,44],[11,56]],1.5);
 crack([[cx+4,50],[38,58],[41,72]],1.5);
 if(isLava)for(let i=0;i<6;i++)A.dot(r()>.5?'#ffaa40':'#ffe480',14+r()*24,H-10-r()*16,1,1);
 return A.done()}
function bush(tone){const r=_pr((rgb(tone)[0]*73+rgb(tone)[1]*29+rgb(tone)[2]*11)|1),W=42,H=32,cx=21,A=pArt(W,H);
 const rt=rgb(tone),isAut=rt[0]>rt[1]+20,isHeath=rt[2]>rt[1]+10,isSand=rt[0]>130&&rt[1]>120&&rt[2]<100;
 const sh=wshade(tone,.42,[12,26,46]),hi=wlite(tone,.3),top=wlite(tone,.48);
 /* grounded shadow + woody stems peeking below foliage */
 A.layer('#18201a',a=>a.ell(cx,H-5,17,5),true);
 A.layer('#5a3822',a=>{a.taper(cx-3,H-5,3,cx-5,H-12,2);a.taper(cx+2,H-5,3,cx+4,H-12,2)},true);
 /* dense layered leafy shrub rosettes */
 _leafCluster(A,cx,19,17,9,sh,null,null,r,9);
 _leafCluster(A,13,16,10,8,sh,tone,null,r,7);
 _leafCluster(A,29,16,10,8,sh,tone,null,r,7);
 _leafCluster(A,cx,13,12,8.5,tone,hi,sh,r,8);
 _leafCluster(A,12,13,8,6.5,tone,hi,sh,r,6);
 _leafCluster(A,29,14,8,6,tone,hi,sh,r,6);
 _leafCluster(A,16,9,7,5,hi,top,tone,r,5);
 _leafCluster(A,25,11,6,4.5,hi,top,tone,r,5);
 for(let i=0;i<55;i++){const x=5+r()*32,y=4+r()*21;if(A.has(x,y))A.dot(x+y<28?(r()>.5?top:hi):sh,x,y,1,1)}
 /* delicate berries / blossoms matching biome */
 const dotC=isAut?['#ffda50','#e85c28']:isHeath?['#d8a0f8','#f2dcf8']:isSand?['#e8d488','#c8a858']:['#e84a58','#fff0c0'];
 if(r()>.18)for(let i=0;i<5;i++){const bx=9+r()*24,by=8+r()*13;if(A.has(bx,by)){A.dot(dotC[i%2],bx,by,2,2);A.dot('#fff8e0',bx,by,1,1)}}
 return A.done()}
function reeds(){const r=_pr(9137),W=36,H=46,A=pArt(W,H);
 /* wet murky base ripple shadow */
 A.layer('#1e2c20',a=>a.ell(18,H-5,14,4),true);
 /* arcing varied blade leaves bending gently in breeze */
 for(let i=0;i<11;i++){
  const bx=5+i*2.6+(r()-.5)*1.5,tipH=10+r()*22,bend=(i-5)*1.4+(r()-.5)*6,lit=i%2===0;
  const col=lit?'#6ea242':i%3===0?'#3a6428':'#4c7e34';
  const mx=bx+bend*.45,my=(H-5+tipH)/2-2;
  A.layer(col,a=>{a.taper(bx,H-5,2.4,mx,my,1.8);a.taper(mx,my,1.8,bx+bend,tipH,0.7)},true);
  if(lit)A.dot('#9fd060',mx,my-2,1,4)}
 /* 5 velvety dark-brown cattail spikes */
 [[8,16],[14,10],[20,14],[25,9],[29,18]].forEach(([cx,cy])=>{
  const bend=(cx-18)*.16;
  A.layer('#466e2c',a=>a.taper(cx,H-5,1.5,cx+bend,cy-3,1),true);
  A.layer('#5a321a',a=>a.taper(cx+bend*.8,cy+6,3.4,cx+bend*.95,cy-1,3.2),true);
  A.dot('#8e5630',cx+bend*.8-1,cy,1,5);
  A.dot('#d8be80',cx+bend,cy-4,1,3)});
 return A.done()}
/* объекты подводных пещер */
function coral(tone='#e05a7a'){const r=_pr((rgb(tone)[0]*41+rgb(tone)[1]*17)|1),W=44,H=48,cx=22,A=pArt(W,H);
 const dk=_deep(tone,.38,[18,22,42]),hi=_lush(tone,.35,[255,220,235]);
 A.layer('#142434',a=>a.ell(cx,H-5,15,4),true);
 [[-11,22,-5,30],[-5,12,-2,28],[0,8,0,28],[6,14,3,28],[12,24,7,32]].forEach(([dx,top,mx,my],i)=>{
  A.layer(i%2?tone:dk,a=>{a.taper(cx+mx*.3,H-5,3.2,cx+mx,my,2.6);a.taper(cx+mx,my,2.6,cx+dx,top,2.2);a.ell(cx+dx,top,2.4,2.4)});
  A.dot(hi,cx+dx-1,top-1,2,2);A.dot(hi,cx+mx,my,1,3)});
 return A.done()}
function kelp(){const r=_pr(6217),W=38,H=68,A=pArt(W,H);
 A.layer('#0c202c',a=>a.ell(19,H-5,13,4),true);
 for(let i=0;i<5;i++){const bx=10+i*4.5+(r()-.5)*2,top=10+r()*22,ph=i*1.3;
  const col=i%2?'#2c8870':'#1b5c54',hi='#5ce0b0';
  let px=bx,py=H-5;for(let s=1;s<=6;s++){const nx=bx+Math.sin(s*.9+ph)*4.5,ny=H-5-(H-5-top)*(s/6);
   A.layer(col,a=>{a.taper(px,py,3-s*.25,nx,ny,2.5-s*.25);a.ell(nx+Math.sin(ph+s)*2,ny,3.2,1.6)},true);
   if(s%2===0)A.dot(hi,nx-1,ny,1.5,2);px=nx;py=ny}}
 return A.done()}
function seaCrystal(glow='#4ce8ff'){const r=_pr((rgb(glow)[0]*29+rgb(glow)[2]*19)|1),W=48,H=64,cx=24,A=pArt(W,H);
 const dk=_deep(glow,.52,[10,20,44]),mid=_deep(glow,.22,[24,48,82]);
 A.layer('#182436',a=>a.ell(cx,H-6,17,5),true);
 [[-11,28,-5,56,4.5],[0,6,0,58,6.5],[10,22,6,56,5],[-17,40,-10,56,3],[15,38,10,56,3.2]].forEach(([tx,ty,bx,by,w],i)=>{
  A.layer(i===1?glow:i%2?mid:dk,a=>a.poly([[cx+bx-w,by],[cx+tx-w*.3,ty+7],[cx+tx,ty],[cx+tx+w*.4,ty+8],[cx+bx+w,by]]),false,'metal');
  A.layer('#d8ffff',a=>a.poly([[cx+tx,ty],[cx+tx-w*.2,ty+14],[cx+bx-w*.3,by-6]]),true)});
 A.dot('#ffffff',cx,12,2,4);A.dot('#ffffff',cx+10,26,2,3);
 return A.done()}
function sunkPillar(){const W=46,H=82,cx=23,A=pArt(W,H);
 A.layer('#122434',a=>a.ell(cx,H-5,18,5),true);
 A.layer('#526c7c',a=>{a.rect(cx-14,H-14,28,9);a.poly([[cx-10,H-14],[cx+10,H-14],[cx+9,22],[cx-9,22]]);a.poly([[cx-10,22],[cx-3,14],[cx+4,20],[cx+9,12],[cx+9,22]])},false,'metal');
 for(const dx of[-6,-1,4])A.layer('#364c5c',a=>a.line(cx+dx,24,cx+dx,H-15,1.4),true);
 A.layer('#7c9cb0',a=>a.rect(cx-13,H-14,26,2),true);
 A.layer('#2c8c78',a=>{a.poly([[cx-10,24],[cx-3,22],[cx-6,38],[cx-11,32]]);a.poly([[cx+4,H-24],[cx+11,H-18],[cx+9,H-10],[cx+2,H-12]])},true);
 A.dot('#4ce8ff',cx-2,42,2,2);A.dot('#4ce8ff',cx+3,52,2,2);
 return A.done()}
function lamp(){const A=pArt(24,72),cx=12;
 /* каменное основание и кованый готический фонарный столб */
 A.layer('#12131a',a=>a.ell(cx,69,8,2.5),true);
 A.layer('#4c5060',a=>a.poly([[cx-6,69],[cx-4,64],[cx+4,64],[cx+6,69]]));
 A.layer('#22242e',a=>{
  a.taper(cx,65,4.2,cx,20,2.4);
  a.poly([[cx-5,64],[cx,56],[cx+5,64]]);
  a.rect(cx-6,22,12,2.5);a.rect(cx-4,40,8,2);
  /* фигурные завитки у кронштейна */
  a.line(cx,28,cx-5,22,1.3);a.line(cx,28,cx+5,22,1.3)});
 A.layer('#4e5468',a=>a.line(cx-.5,24,cx-.5,60,1),true);
 /* шестигранная кованая клетка с тёплым пламенем внутри */
 A.layer('#ffbc48',a=>a.poly([[cx-4.5,11],[cx+4.5,11],[cx+5.5,21],[cx-5.5,21]]),true,'metal');
 A.layer('#fff0b0',a=>a.poly([[cx-2,13],[cx+2,13],[cx+2.5,19],[cx-2.5,19]]),true,'metal');
 A.layer('#1e2028',a=>{
  a.rect(cx-5.5,10,11,1.6);a.rect(cx-6,20.5,12,2);
  a.dot('#1e2028',cx-2,11,1,10);a.dot('#1e2028',cx+1.5,11,1,10);
  a.poly([[cx-7,11],[cx,3],[cx+7,11]]);
  a.rect(cx-.6,0,1.2,4)},true,'metal');
 A.dot('#586074',cx-2,9,4,1);return A.done()}
function crates(){const A=pArt(44,40);
 for(const[x,y,w,h]of[[3,16,22,22],[22,22,18,16],[10,3,18,16]]){
  A.layer('#523928',a=>a.rect(x,y,w,h));
  A.dot('#281b14',x,y,w,1);A.dot('#281b14',x,y+h-1,w,1);A.dot('#281b14',x,y,1,h);A.dot('#281b14',x+w-1,y,1,h);
  A.dot('#6e4e38',x+2,y+2,w-4,1);A.dot('#34241a',x+2,y+(h>>1),w-4,1);
  A.layer('#252832',a=>{a.rect(x,y,4,2);a.rect(x+w-4,y,4,2);a.rect(x,y+h-2,4,2);a.rect(x+w-4,y+h-2,4,2)},true,'metal')}
 return A.done()}
function barrel(){const A=pArt(26,34);
 A.layer('#4c3526',a=>a.ell(13,18,10,14));
 A.layer('#684a34',a=>a.ell(11,17,5,12),true);
 A.layer('#242732',a=>{a.rect(3,10,20,2.2);a.rect(3,23,20,2.2)},true,'metal');
 A.dot('#62687c',5,10,6,1);A.dot('#62687c',5,23,6,1);
 A.layer('#2c1d14',a=>a.ell(13,6,8,3),true);return A.done()}
function wallP(){const A=pArt(32,68);
 /* готическая крепостная стена с машикулями, бойницей и острыми зубцами */
 A.layer('#4a4d5c',a=>{a.rect(0,22,32,46);a.rect(0,18,32,5)});
 /* тёсаная кладка и мрачный мох у подножия */
 for(let y=25;y<66;y+=8)for(let x=((y/8|0)%2)*6-3;x<32;x+=12){
  const bw=Math.min(11,32-Math.max(0,x)),sx=Math.max(0,x);
  A.layer((x+y)%3?'#585c6c':'#444756',a=>a.rect(sx,y,bw,7),true);
  A.dot('#787c8e',sx,y,bw-1,1);A.dot('#282a36',sx,y+7,bw,1)}
 for(let x=0;x<32;x+=6)A.dot('#2e4430',x,64,4,4);
 /* каменные кронштейны машикулей */
 A.layer('#383b48',a=>a.rect(0,22,32,2),true);
 for(let x=1;x<32;x+=8)A.layer('#666a7c',a=>a.poly([[x,18],[x+5,18],[x+4,26],[x+1,26]]),true);
 /* стрельчатые зубцы с тёмными сланцевыми шапками */
 for(const x of[0,11,22]){
  A.layer('#5a5e70',a=>a.rect(x,8,9,10));
  A.layer('#2d3748',a=>a.poly([[x-1,9],[x+4.5,3],[x+10,9]]),true);
  A.dot('#7a8094',x+1,9,7,1)}
 /* узкая бойница */
 A.layer('#14141d',a=>a.rect(15,34,2.5,14),true);A.dot('#14141d',12,40,8,2);
 return A.done()}
function tower(roof='#2b3c54'){const W=88,H=176,A=pArt(W,H,1,2,8,1.25),cx=42;
 const stDk='#2a2c38',stMd='#505464',stHi='#787c90';
 const rDk=wshade(roof,.48,[12,14,28]),rHi=wlite(roof,.22);
 /* основание и сужающийся готический корпус с контрфорсами */
 A.layer('#12131b',a=>a.ell(cx,H-4,34,6),true);
 A.layer(stMd,a=>a.poly([[12,H-4],[15,68],[69,68],[72,H-4]]));
 for(const d of[-1,1])A.layer(stDk,a=>a.poly([[cx+d*24,H-4],[cx+d*31,H-4],[cx+d*28,96],[cx+d*24,84]]));
 /* каменные пояса и кладка */
 for(let y=74;y<H-8;y+=9){A.dot(stDk,15,y,54,1);A.dot(stHi,16,y+1,22,1)}
 A.layer(stHi,a=>{a.rect(13,108,58,3);a.rect(12,84,60,3)});
 /* готическая стрельчатая дверь в башню */
 A.layer('#1b141a',a=>a.poly([[cx-10,H-4],[cx-10,H-30],[cx-6,H-40],[cx,H-45],[cx+6,H-40],[cx+10,H-30],[cx+10,H-4]]),true);
 A.layer('#3a271f',a=>a.poly([[cx-8,H-4],[cx-8,H-29],[cx-5,H-37],[cx,H-41],[cx+5,H-37],[cx+8,H-29],[cx+8,H-4]]),true);
 A.dot('#22242c',cx-7,H-20,14,2);A.dot('#22242c',cx-7,H-10,14,2);
 /* стрельчатые бойницы (в верхней тёплый огонь факела) */
 for(const[wx,wy,lit]of[[cx-3,94,1],[cx-16,120,0],[cx+11,120,0]]){
  A.layer(lit?'#e8a846':'#14151e',a=>a.poly([[wx,wy+15],[wx,wy+4],[wx+3,wy],[wx+6,wy+4],[wx+6,wy+15]]),true);
  if(lit)A.dot('#ffe290',wx+2,wy+5,2,8)}
 /* нависающая галерея с машикулями и зубцами */
 A.layer(stDk,a=>a.rect(9,62,66,7));
 for(let x=11;x<73;x+=10)A.layer(stHi,a=>a.poly([[x,62],[x+5,62],[x+4,73],[x+1,73]]),true);
 A.layer(stMd,a=>a.rect(6,52,72,11));
 for(let x=8;x<76;x+=13){A.layer(stHi,a=>a.rect(x,44,9,9));A.layer(rDk,a=>a.poly([[x-1,45],[x+4.5,40],[x+10,45]]),true)}
 /* высокий готический конический шпиль с окном-люкарной */
 A.layer(rDk,a=>a.poly([[4,48],[cx,4],[80,48]]));
 A.layer(roof,a=>a.poly([[10,47],[cx,7],[56,47]]),true);
 A.layer(rHi,a=>a.poly([[20,45],[cx,9],[cx-4,45]]),true);
 for(let y=18;y<46;y+=7)A.dot('#1e2230',14+(46-y)*.55,y,56-(46-y)*1.1,1);
 A.layer(stMd,a=>a.poly([[cx-6,38],[cx-6,28],[cx,21],[cx+6,28],[cx+6,38]]));
 A.layer('#e8a846',a=>a.poly([[cx-3,36],[cx-3,29],[cx,25],[cx+3,29],[cx+3,36]]),true);
 /* позолоченный шпиль и маленький алый флажок */
 A.layer('#252834',a=>{a.rect(cx-1,0,2,10);a.poly([[cx-4,5],[cx,0],[cx+4,5]])},true,'metal');
 A.layer('#d4b058',a=>a.ell(cx,1,2,2),true,'metal');
 A.layer('#7c1d26',a=>a.poly([[cx+1,1],[cx+16,5],[cx+12,8],[cx+16,11],[cx+1,12]]),true);
 return A.done()}
function castle(){const W=512,H=214,A=pArt(W,H+30,1,0,30,1.0),cx=256;
 const stDk='#282b37',stMd='#4d5162',stHi='#74798c',stRim='#949ab0';
 const rf='#2a3b52',rfDk='#192230',rfHi='#466080',iron='#1e2028',gold='#cca64e',ban='#781a24';
 /* тень и монументальные стены готической цитадели */
 A.layer('#10111a',a=>a.ell(cx,H-4,244,8),true);
 /* боковые крылья крепости */
 A.layer(stMd,a=>{a.rect(58,98,396,114);a.rect(20,66,94,146);a.rect(398,66,94,146)});
 /* центральный соборный донжон (высокий готический корпус) */
 A.layer(stMd,a=>a.rect(192,38,128,174));
 A.layer(stHi,a=>{a.rect(192,38,24,174);a.rect(20,66,22,146);a.rect(398,66,22,146)},true);
 /* каменные пояса и фактура кладки */
 for(let y=104;y<H-8;y+=10)A.dot(stDk,60,y,392,1);
 for(let y=46;y<100;y+=10)A.dot(stDk,194,y,124,1);
 A.layer(stRim,a=>{a.rect(56,144,400,3);a.rect(188,88,136,3)});
 /* мощные боковые контрфорсы с готическими пинаклями */
 for(const bx of[118,162,334,378]){
  A.layer(stDk,a=>a.rect(bx,88,16,124));A.layer(stHi,a=>a.rect(bx,88,6,124),true);
  A.layer(stRim,a=>a.poly([[bx-2,90],[bx+8,70],[bx+18,90]]),true)}
 /* машикули и стрельчатые зубцы по всей стене */
 A.layer(stDk,a=>a.rect(58,94,396,6));
 for(let x=60;x<450;x+=16){
  A.layer(stHi,a=>a.poly([[x,94],[x+6,94],[x+5,104],[x+1,104]]),true);
  if(x<186||x>316){A.layer(stMd,a=>a.rect(x,82,12,13));A.layer(rfDk,a=>a.poly([[x-1,83],[x+6,77],[x+13,83]]),true)}}
 /* верхние галереи башен и донжона */
 for(const[tx,tw,ty]of[[16,102,60],[394,102,60],[186,140,34]]){
  A.layer(stDk,a=>a.rect(tx,ty+4,tw,7));
  for(let x=tx+2;x<tx+tw-6;x+=13)A.layer(stHi,a=>a.poly([[x,ty+4],[x+6,ty+4],[x+5,ty+14],[x+1,ty+14]]),true)}
 /* крутые готические сланцевые шпили боковых башен и центрального донжона */
 for(const x of[20,398]){
  A.layer(rfDk,a=>a.poly([[x-10,64],[x+47,2],[x+104,64]]));
  A.layer(rf,a=>a.poly([[x-2,62],[x+47,6],[x+66,62]]),true);
  A.layer(rfHi,a=>a.poly([[x+14,60],[x+47,10],[x+42,60]]),true);
  A.layer(iron,a=>{a.rect(x+46,0,2,8);a.poly([[x+43,4],[x+47,-2],[x+51,4]])},true,'metal')}
 A.layer(rfDk,a=>a.poly([[180,38],[cx,-4],[332,38]]));
 A.layer(rf,a=>a.poly([[192,36],[cx,0],[286,36]]),true);
 A.layer(rfHi,a=>a.poly([[208,34],[cx,3],[252,34]]),true);
 /* игольчатые угловые башенки донжона */
 for(const tx of[188,312]){
  A.layer(stMd,a=>a.rect(tx,18,12,26));A.layer(rfDk,a=>a.poly([[tx-3,20],[tx+6,-6],[tx+15,20]]));
  A.dot(gold,tx+5,-8,2,4)}
 /* витражное готическое окно-роза над главными воротами */
 A.layer(stDk,a=>a.ell(cx,72,22,22),true);
 A.layer(stRim,a=>a.ell(cx,72,19,19),true);
 A.layer('#1c1828',a=>a.ell(cx,72,15,15),true);
 for(let i=0;i<8;i++){const an=i*Math.PI/4;
  A.layer(i%2?'#d85848':'#4c9be8',a=>a.ell(cx+Math.cos(an)*9,72+Math.sin(an)*9,3.5,3.5),true,'metal')}
 A.layer('#ffe078',a=>a.ell(cx,72,4.5,4.5),true,'metal');
 /* стрельчатые окна-бойницы с тёплым факельным светом */
 for(const[wx,wy,lit]of[[56,104,1],[82,104,0],[426,104,0],[452,104,1],[138,126,1],[176,126,0],[330,126,0],[368,126,1],[214,48,1],[290,48,1],[56,144,0],[446,144,0]]){
  A.layer(stDk,a=>a.poly([[wx-2,wy+28],[wx-2,wy+8],[wx+6,wy-2],[wx+14,wy+8],[wx+14,wy+28]]),true);
  A.layer(lit?'#e8a846':'#14151e',a=>a.poly([[wx,wy+26],[wx,wy+8],[wx+6,wy+1],[wx+12,wy+8],[wx+12,wy+26]]),true);
  if(lit)A.dot('#ffe698',wx+3,wy+9,3,12)}
 /* величественный стрельчатый портал ворот и опущенная решётка */
 A.layer(stDk,a=>a.poly([[cx-42,H-2],[cx-42,146],[cx-28,118],[cx,104],[cx+28,118],[cx+42,146],[cx+42,H-2]]));
 A.layer(stHi,a=>a.poly([[cx-38,146],[cx-25,121],[cx,109],[cx+25,121],[cx+38,146],[cx+32,146],[cx,116],[cx-32,146]]),true);
 A.layer('#12101a',a=>a.poly([[cx-30,H-2],[cx-30,148],[cx-20,128],[cx,118],[cx+20,128],[cx+30,148],[cx+30,H-2]]),true);
 for(let x=cx-24;x<=cx+24;x+=8)A.dot('#464a58',x,122,2,88);
 for(let y=132;y<H-10;y+=12)A.dot('#383c48',cx-28,y,56,2);
 /* горящие жаровни по обе стороны ворот */
 for(const fx of[cx-49,cx+49]){
  A.layer(iron,a=>{a.rect(fx-4,174,8,38);a.poly([[fx-9,174],[fx+9,174],[fx+6,184],[fx-6,184]])},true,'metal');
  A.layer('#ff8a28',a=>a.poly([[fx-6,174],[fx-3,162],[fx,156],[fx+4,163],[fx+6,174]]),true,'metal');
  A.layer('#ffe884',a=>a.poly([[fx-3,174],[fx,162],[fx+3,174]]),true,'metal')}
 /* длинные багряно-золотые готические знамёна */
 for(const bx of[204,292]){
  A.layer(ban,a=>a.poly([[bx,118],[bx+16,118],[bx+16,172],[bx+8,162],[bx,172]]),true);
  A.layer(gold,a=>{a.rect(bx,118,16,3);a.poly([[bx+8,132],[bx+13,142],[bx+8,152],[bx+3,142]])},true,'metal');
  A.dot('#f4e2a0',bx+7,140,2,4)}
 /* флагшток и знамя на вершине цитадели */
 A.layer(gold,a=>{a.rect(cx-1.5,-22,3,20);a.poly([[cx+1.5,-22],[cx+26,-15],[cx+18,-10],[cx+26,-5],[cx+1.5,-4]])},true);
 A.layer(ban,a=>a.poly([[cx+2,-20],[cx+22,-15],[cx+15,-10],[cx+22,-6],[cx+2,-5]]),true);
 return A.done()}
function ship(){const A=pArt(188,144,1,2,8,1.25);
 /* тёмный средневековый галеон с кормовой надстройкой и алым крестом */
 A.layer('#2c1d16',a=>a.poly([[8,78],[172,78],[154,116],[30,116]]));
 A.layer('#463024',a=>a.poly([[6,70],[174,70],[172,82],[10,82]]));
 /* высокая кормовая башня и светящиеся иллюминаторы */
 A.layer('#3a261c',a=>a.poly([[12,48],[56,52],[54,74],[10,74]]));
 A.layer('#242630',a=>a.rect(8,46,50,4));
 for(const wx of[18,30,42])A.dot('#ffcf62',wx,58,6,8);
 for(let x=64;x<156;x+=15)A.dot('#161014',x,92,6,3);
 /* бушприт, мачта и снасти */
 A.layer('#261a14',a=>{a.line(166,70,180,58,3);a.taper(92,76,5.5,92,4,4);a.line(92,8,38,56,1.2);a.line(92,8,150,68,1.2)});
 /* состаренные паруса с багряным готическим крестом */
 A.layer('#d8ceb8',a=>a.poly([[98,10],[154,54],[98,64]]));
 A.layer('#c4b89c',a=>a.poly([[86,16],[42,56],[86,66]]));
 A.layer('#7c1e26',a=>{a.rect(114,28,6,26);a.rect(104,39,26,5)},true);
 A.layer('#781a24',a=>a.poly([[92,0],[116,5],[92,12]]),true);
 A.layer('#252730',a=>a.rect(24,72,132,3),true);A.dot('#cca64e',20,84,5,5);return A.done()}
function fountain(){const W=108,H=92,A=pArt(W,H,1,0,0,1.25),cx=54;
 const stDk='#2c2f3c',stMd='#535768',stHi='#808598';
 /* готический восьмигранный фонтан из резного гранита */
 A.layer('#12131c',a=>a.ell(cx,70,50,20),true);
 A.layer(stMd,a=>a.ell(cx,65,47,19));
 A.layer(stDk,a=>a.ell(cx,70,47,17),true);
 /* стрельчатые рельефные арки по борту бассейна */
 for(const ax of[22,38,54,70,86])A.layer('#262936',a=>a.poly([[ax-4,76],[ax-4,68],[ax,64],[ax+4,68],[ax+4,76]]),true);
 A.layer(stHi,a=>a.ell(cx,62,47,18),true);
 /* глубокая стальная лазурная вода */
 A.layer('#163c5e',a=>a.ell(cx,61,39,13),true);
 A.layer('#255c88',a=>a.ell(cx,60,31,10),true);
 /* центральная готическая колонна и чаша */
 A.layer(stMd,a=>a.taper(cx,62,14,cx,28,9));
 A.layer(stDk,a=>a.rect(cx-12,56,24,4),true);
 A.layer(stHi,a=>a.ell(cx,29,18,6.5));
 A.layer('#1f5680',a=>a.ell(cx,28,14,4.5),true);
 /* шпиль и изящные дуги падающей воды */
 A.layer(stMd,a=>a.poly([[cx-5,27],[cx,7],[cx+5,27]]));
 A.layer('#8cd4f4',a=>{a.taper(cx,27,2.6,cx-14,44,1.6);a.taper(cx,27,2.6,cx+14,44,1.6);a.taper(cx,14,2,cx,4,1.4)},true);
 for(let i=0;i<12;i++)A.dot('#d8f4ff',32+rnd()*44,34+rnd()*26,2,1);return A.done()}
function stall(c1,c2){const A=pArt(72,68);
 /* средневековая торговая лавка с тёмным дубовым навесом */
 A.layer('#3a271e',a=>{a.rect(5,26,5,39);a.rect(62,26,5,39);a.rect(5,48,62,16);a.line(9,36,19,26,3);a.line(63,36,53,26,3)});
 A.layer('#523a2c',a=>a.rect(4,46,64,4),true);
 A.layer(c1,a=>a.rect(12,50,48,10),true);
 /* полосатый готический навес с фестонами */
 for(let i=0;i<6;i++){const cc=i%2?c1:c2;
  A.layer(cc,a=>a.poly([[2+i*11.3,12],[13.3+i*11.3,12],[15+i*11.3,30],[0+i*11.3,30]]));
  A.layer(cc,a=>a.poly([[0+i*11.3,30],[15+i*11.3,30],[7.5+i*11.3,35]]),true)}
 A.layer(wshade(c1,.32,[14,14,24]),a=>a.poly([[2,12],[36,0],[70,12]]));
 /* товары на прилавке: склянки, свитки, ткани */
 for(const[x,col]of[[13,'#9e322e'],[26,'#c8a048'],[40,'#468854'],[53,'#5878a8']])A.dot(col,x,41,8,5);
 A.dot('#22242c',35,34,2,6);A.dot('#ffc858',34,39,4,4);return A.done()}
function pier(){const A=pArt(32,32);A.layer('#463226',a=>a.rect(0,0,32,32),true);
 for(let y=0;y<32;y+=8){A.dot('#221610',0,y+7,32,1);A.dot('#5c4434',0,y,32,1);A.dot('#1c1e26',4+(y%16),y+3,1,1);A.dot('#1c1e26',22,y+3,1,1)}return A.done()}

/* ===== ГОВОРЯЩИЙ ОСТРОВ (Talking Island Village, Lineage 2) ===== */
function tiTree(s){const r=_pr(s|1),W=92,H=96,cx=46,A=pArt(W,H,1,0,0,1.25);
 const cols=['#3c5a24','#4b6b2b','#5d7e34','#324c1f'];const base=cols[r()*cols.length|0],hi=_lush(base,.28,[226,232,130]),lo=_deep(base,.36,[16,24,14]);
 A.layer('#182212',a=>a.ell(cx,H-5,21,5.5),true);
 A.layer('#4c3824',a=>{a.taper(cx,50,10,cx,H-6,15);a.poly([[cx-8,H-13],[cx-15,H-5],[cx,H-3],[cx+15,H-5],[cx+8,H-13]])});
 A.layer('#6d5236',a=>a.taper(cx-2,52,3,cx-3,H-8,4),true);
 A.layer('#2c1f14',a=>{a.line(cx+2,55,cx+3,H-9,1.8);a.line(cx-1,64,cx-2,H-7,1.4)},true);
 const p=[[cx,34,26,21],[cx-18,39,18,16],[cx+19,38,18,15],[cx-10,20,20,17],[cx+12,21,19,16],[cx,14,16,13]];
 for(const[x,y,rx,ry]of p)_leafCluster(A,x+(r()-.5)*4,y+(r()-.5)*3,rx,ry,base,hi,lo,r,8);
 return A.done()}

function tiObelisk(){const W=84,B=152,H=166,A=pArt(W,H,1,0,6,1.35),cx=42;
 const stDk='#443832',stMd='#6a5a4d',stHi='#968270',stRim='#bca892';
 const brDk='#2c221d',brMd='#584638',ochre='#b88e66',ochreDk='#7e5c3e';
 /* мягкая тень и ступенчатый восьмигранный пьедестал из тёплого камня */
 A.layer('#1a1612',a=>a.ell(cx,B-5,34,8.5),true);
 A.layer(stDk,a=>a.ell(cx,B-8,31,8));
 A.layer(stMd,a=>a.ell(cx,B-10,27,7));
 A.layer(stHi,a=>a.ell(cx,B-13,22,5.6));
 /* 4 угловых контрфорса основания */
 for(const sx of[-1,1]){
  A.layer(stDk,a=>a.poly([[cx+sx*13,B-12],[cx+sx*24,B-12],[cx+sx*20,B-28],[cx+sx*12,B-30]]));
  A.layer(stRim,a=>a.poly([[cx+sx*12,B-30],[cx+sx*20,B-28],[cx+sx*18,B-34],[cx+sx*12,B-35]]),true)}
 /* массивная квадратная тумба с карнизами */
 A.layer(stMd,a=>a.rect(cx-16,B-34,32,20));
 A.layer(stDk,a=>a.rect(cx-19,B-36,38,4));
 A.layer(stRim,a=>a.rect(cx-18,B-39,36,3.5));
 A.layer(brMd,a=>a.rect(cx-11,B-30,22,12),true);
 /* высокий сужающийся ствол обелиска с глубокой аркой-нишей */
 A.layer(stMd,a=>a.poly([[cx-13,B-39],[cx+13,B-39],[cx+10,48],[cx-10,48]]));
 A.layer(stHi,a=>a.poly([[cx-12,B-40],[cx-5,B-40],[cx-4,49],[cx-9,49]]),true);
 /* глубокая ниша и рельефный столп/меч внутри (узнаваемая деталь из La2!) */
 A.layer(brDk,a=>a.poly([[cx-6.5,B-45],[cx-6.5,64],[cx,58],[cx+6.5,64],[cx+6.5,B-45]]),true);
 A.layer('#685c4e',a=>{a.rect(cx-1.6,66,3.2,40);a.rect(cx-4.5,73,9,2.4)},true,'metal');
 A.layer('#c8b89a',a=>a.rect(cx-.6,66,1.2,38),true,'metal');
 /* верхний резной карниз-фриз с зубцами */
 A.layer(stDk,a=>a.rect(cx-13,44,26,5));
 A.layer(stRim,a=>a.rect(cx-15,40,30,4.5));
 for(let x=cx-12;x<=cx+10;x+=4.5)A.dot(brDk,x,45,2.2,2.4);
 /* крутая пирамидальная каменная крыша (характерный охристо-терракотовый оттенок) */
 A.layer(ochreDk,a=>a.poly([[cx-14,40],[cx+14,40],[cx+5.5,14],[cx-5.5,14]]));
 A.layer(ochre,a=>a.poly([[cx-13,39],[cx+2,39],[cx+1,15],[cx-5,15]]),true);
 /* верхний фонарь и высокий тонкий шпиль */
 A.layer(stMd,a=>a.rect(cx-5.5,11,11,4));
 A.layer(stHi,a=>a.poly([[cx-4,11],[cx+4,11],[cx+2,4],[cx-2,4]]));
 A.layer('#3a322e',a=>a.poly([[cx-1.8,5],[cx,-3],[cx+1.8,5]]),true,'metal');
 return A.done()}

function tiTemple(){const W=216,B=204,H=258,A=pArt(W,H,1,0,42,1.15),cx=108;
 const stDk='#3c342e',stMd='#60544b',stHi='#86776a',stRim='#a69686';
 const rfDk='#1c1717',rfMd='#2e2624',rfHi='#483c36',oak='#2a1d16',iron='#242228';
 /* тень и каменная терраса-лестница храма Эйнхасад */
 A.layer('#161312',a=>a.ell(cx,B-10,98,12),true);
 A.layer(stDk,a=>a.rect(18,B-22,180,14));A.layer(stMd,a=>a.rect(24,B-26,168,6));
 A.layer(stHi,a=>a.rect(cx-26,B-18,52,5));A.layer(stRim,a=>a.rect(cx-28,B-13,56,4));
 /* высокий основной корпус храма с контрфорсами */
 A.layer(stMd,a=>a.rect(20,98,176,84));
 for(let y=104;y<178;y+=8)for(let x=22+((y/8|0)%2)*8;x<192;x+=16){A.dot(stDk,x,y+7,14,1);A.dot(stHi,x,y,10,1)}
 for(const bx of[20,56,156,184]){
  A.layer(stDk,a=>a.poly([[bx,182],[bx+12,182],[bx+10,92],[bx+2,92]]));
  A.layer(stHi,a=>a.poly([[bx,92],[bx+6,82],[bx+12,92]]),true)}
 /* витражные стрельчатые окна храма */
 const lanc=(x,y,ww,wh)=>{
  A.layer(stDk,a=>a.poly([[x-2,y+wh],[x-2,y+8],[x+ww/2,y-2],[x+ww+2,y+8],[x+ww+2,y+wh]]),true);
  A.layer('#f0b65a',a=>a.poly([[x,y+wh-1],[x,y+8],[x+ww/2,y+1],[x+ww,y+8],[x+ww,y+wh-1]]),true,'metal');
  A.layer('#ffe8a0',a=>a.poly([[x+2,y+wh-3],[x+2,y+9],[x+ww/2,y+3],[x+ww/2+1,y+wh-3]]),true,'metal');
  A.dot(iron,x+ww/2-.5,y+2,1.4,wh-3);A.dot(iron,x,y+wh*.5,ww,1.2)};
 lanc(38,116,12,28);lanc(166,116,12,28);lanc(74,118,10,24);lanc(132,118,10,24);
 /* грандиозная двускатная тёмно-сланцевая крыша (точно как на скриншотах!) */
 A.layer(rfDk,a=>a.poly([[6,104],[44,48],[172,48],[210,104]]));
 for(let row=0;row<10;row++){const y=48+row*5.6,ins=38*(1-(row+.4)/10.4);
  for(let x=ins+((row%2)*6);x<W-ins-8;x+=12)A.layer((row+x/12|0)%2?rfMd:rfHi,a=>a.poly([[x,y],[x+11,y],[x+11,y+4.6],[x+5.5,y+6],[x,y+4.6]]),true)}
 A.layer(oak,a=>{a.line(5,104,44,48,5);a.line(211,104,172,48,5);a.rect(42,45,132,5)});
 /* центральная передняя щипцовая стена + входной портал */
 A.layer(stMd,a=>a.poly([[cx-34,182],[cx-34,104],[cx,58],[cx+34,104],[cx+34,182]]));
 A.layer(rfDk,a=>a.poly([[cx-40,108],[cx,50],[cx+40,108],[cx+34,110],[cx,59],[cx-34,110]]),true);
 /* круглое окно-роза над входом */
 A.layer(stDk,a=>a.ell(cx,104,12,12),true);A.layer('#e8ac4e',a=>a.ell(cx,104,9,9),true,'metal');
 A.layer('#fff0a8',a=>a.ell(cx-1,102,4.5,4.5),true,'metal');
 A.dot(iron,cx-1,95,2,18);A.dot(iron,cx-9,103,18,2);
 /* арочный главный портал */
 A.layer(stDk,a=>a.poly([[cx-20,182],[cx-20,140],[cx-13,127],[cx,121],[cx+13,127],[cx+20,140],[cx+20,182]]));
 A.layer('#1d1412',a=>a.poly([[cx-14,182],[cx-14,143],[cx-8,132],[cx,128],[cx+8,132],[cx+14,143],[cx+14,182]]),true);
 A.layer('#4c3020',a=>a.poly([[cx-12,182],[cx-12,144],[cx-7,134],[cx,130],[cx+7,134],[cx+12,144],[cx+12,182]]),true);
 A.dot('#281810',cx-.8,130,1.6,52);
 /* тёплые настенные фонари у входа */
 for(const lx of[cx-25,cx+20]){A.layer(iron,a=>a.rect(lx,146,5,7),true,'metal');A.dot('#ffda76',lx+1,147,3,5)}
 /* высокая квадратная колокольня и острый тёмный шпиль храма */
 A.layer(stMd,a=>a.rect(cx-18,16,36,42));
 A.layer(stHi,a=>a.rect(cx-17,18,10,38),true);
 A.layer(stDk,a=>a.rect(cx-21,13,42,4));
 A.layer('#1e1818',a=>a.poly([[cx-6,44],[cx-6,26],[cx,21],[cx+6,26],[cx+6,44]]),true);
 A.layer(rfDk,a=>a.poly([[cx-22,14],[cx+22,14],[cx+3,-18],[cx-3,-18]]));
 A.layer(rfHi,a=>a.poly([[cx-20,13],[cx-1,13],[cx-1,-16],[cx-3,-16]]),true);
 A.layer(iron,a=>a.rect(cx-1,-38,2,22),true,'metal');
 return A.done()}

function tiHouse(w,kind='cottage'){
 const W=w*T*2,B=140,H=152,A=pArt(W,H,1,0,6,1.25),M=W/2,r=_pr((W*43+kind.length*97+kind.charCodeAt(0)*19)|1);
 const stDk='#403832',stMd='#685b4f',stHi='#8d7e6f';
 const plas='#d8cbb2',plasSh='#b4a48a',plasHi='#ece2ce';
 const oakDk='#2c1e16',oakMd='#463122',oakHi='#634732';
 /* фирменная тёплая терракотово-оранжевая черепица Talking Island */
 const rfDk=kind==='smith'?'#5c2818':'#6e3018',rfMid=kind==='smith'?'#8a3c20':'#a84e26',rfHi=kind==='smith'?'#b2582c':'#ce6c36';
 const isGuild=kind==='guild',isSmith=kind==='smith',isShop=kind==='shop',isArm=kind==='armory',isWh=kind==='warehouse';
 A.layer('#181410',a=>a.ell(M,B-5,W*.47,5.5),true);
 /* нижний ярус из грубого тёплого серо-бурого камня */
 A.layer(stMd,a=>a.rect(10,88,W-20,46));
 for(let y=90;y<132;y+=6)for(let x=12+((y/6|0)%2)*6;x<W-15;x+=12){
  const bw=Math.min(11,W-12-x),st=r()>.55?stHi:r()>.4?stMd:stDk;
  A.layer(st,a=>a.rect(x,y,bw,4.8),true);A.dot(stDk,x,y+5,bw,1)}
 /* верхний выступающий фахверковый этаж со светлой штукатуркой и тёмным дубом */
 A.layer(plasSh,a=>a.rect(7,56,W-14,34));
 A.layer(plas,a=>a.rect(8,56,W-16,32),true);
 A.layer(plasHi,a=>a.rect(9,57,W-18,5),true);
 /* кронштейны и дубовые балки (характерный крест-накрест фахверк) */
 A.layer(oakDk,a=>a.rect(6,87,W-12,4),true);
 for(let x=12;x<=W-14;x+=14)A.layer(oakMd,a=>a.poly([[x,90],[x+4,90],[x+2.5,96],[x,96]]),true);
 A.layer(oakMd,a=>{
  a.rect(8,56,W-16,3.5);a.rect(8,72,W-16,2.8);
  const cols=W>=140?[8,Math.round(W*.28),M-2,Math.round(W*.72)-2,W-12]:[8,M-2,W-12];
  for(const x of cols)a.rect(x,56,3.5,32);
  a.line(10,86,28,58,2.5);a.line(W-10,86,W-28,58,2.5);
  if(W>=120){a.line(10,58,28,86,2.2);a.line(W-10,58,W-28,86,2.2)}});
 /* дверь и крыльцо */
 const dw=isWh?28:20,dx=isSmith?M-20:M-dw/2;
 A.layer(stDk,a=>a.rect(dx-3,128,dw+6,6));
 A.layer(oakDk,a=>a.rect(dx-2,98,dw+4,34));
 A.layer(oakMd,a=>a.rect(dx,100,dw,32),true);
 for(let x=dx+5;x<dx+dw-2;x+=5)A.dot(oakDk,x,100,1,32);
 if(isWh){A.layer('#3a281e',a=>a.rect(dx-4,94,dw+8,5),true);A.dot('#c8a248',dx+dw/2-2,115,4,3)}
 else{A.dot('#d4aa4c',dx+dw-5,115,2,2)}
 /* кузнечный горн с тёплым сиянием углей */
 if(isSmith){
  const fx=M+8;
  A.layer(stDk,a=>a.rect(fx,106,24,26));
  A.layer('#281410',a=>a.poly([[fx+3,128],[fx+3,115],[fx+12,110],[fx+21,115],[fx+21,128]]),true);
  A.layer('#ff6822',a=>a.rect(fx+6,118,12,8),true,'metal');
  A.layer('#ffd85c',a=>a.rect(fx+9,120,6,4),true,'metal')}
 /* тёплые окна в деревянных наличниках */
 const win=(x,y,ww,wh)=>{
  A.layer(oakDk,a=>a.rect(x-2,y-2,ww+4,wh+4),true);
  A.layer('#e4a84c',a=>a.rect(x,y,ww,wh),true,'metal');
  A.layer('#ffe498',a=>a.rect(x+1,y+1,ww*.5,wh*.5),true,'metal');
  A.dot(oakDk,x+ww/2-.5,y,1.2,wh);A.dot(oakDk,x,y+wh/2-.5,ww,1.2)};
 if(W>=140){win(22,102,12,14);win(W-34,102,12,14);win(22,62,10,10);win(W-32,62,10,10)}
 else{win(18,103,10,12);win(W-28,103,10,12);win(M-5,62,10,10)}
 /* массивная каменная труба */
 const chx=W-38;
 A.layer(stMd,a=>a.rect(chx,2,14,48));A.dot(stDk,chx,12,14,1);A.dot(stDk,chx,22,14,1);
 A.layer(stDk,a=>a.rect(chx-2,0,18,5));A.layer(stHi,a=>a.rect(chx-3,-2,20,3));
 /* крутая терракотово-оранжевая черепичная крыша */
 A.layer(rfDk,a=>a.poly([[-2,60],[16,12],[W-16,12],[W+2,60]]));
 for(let row=0;row<9;row++){const y=12+row*5.3,ins=16*(1-(row+.4)/9.4);
  for(let x=ins+((row%2)*4.5);x<W-ins-6;x+=9){
   const sh=r()>.55?rfHi:r()>.35?rfMid:rfDk;
   A.layer(sh,a=>a.poly([[x,y],[x+9,y],[x+9,y+4.4],[x+4.5,y+6],[x,y+4.4]]),true);
   A.dot(rfDk,x,y+4.8,9,1)}}
 A.layer(oakDk,a=>{a.line(-2,60,16,12,4);a.line(W+2,60,W-16,12,4);a.rect(14,10,W-28,4)});
 /* дормер / слуховое окошко или гильдейский конёк */
 if(isGuild||kind==='cottageL'){
  A.layer(plasSh,a=>a.poly([[M-16,46],[M-16,28],[M,12],[M+16,28],[M+16,46]]));
  A.layer(rfDk,a=>a.poly([[M-22,32],[M,7],[M+22,32],[M+16,33],[M,14],[M-16,33]]),true);
  win(M-5,26,10,12)}
 /* вывеска/знамя по назначению здания */
 if(isGuild){A.layer('#8c1e24',a=>a.poly([[M-26,88],[M-14,88],[M-14,108],[M-20,102],[M-26,108]]),true);A.dot('#e4c064',M-22,92,4,8)}
 else if(isShop){A.layer('#2c6a42',a=>a.rect(dx+dw+6,100,10,9),true);A.dot('#f0e088',dx+dw+8,102,6,5)}
 else if(isArm){A.layer('#2c446a',a=>a.rect(dx-16,100,10,11),true);A.dot('#d8e2ee',dx-13,102,4,7)}
 return A.done()}

function tiWall(dir='\\'){
 /* Точная геометрия 1:1 к шагу тайла (T=16 мир = 32 арт-пикс). Низ тайла на y=96, центр на (32,80).
    Стыки соседей совпадают с точностью до 0 пикс — без разрывов, пил и обрезанных крыш! */
 const W=64,H=96,A=pArt(W,H,1,0,0,1.25);
 const stDk='#3c322b',stMd='#6a5b4d',stHi='#8b7b6a';
 const plas='#d6c8ae',plasSh='#b3a388';
 const oakDk='#2c1e15',oakMd='#4a3424';
 const rfDk='#682d16',rfMd='#a24923',rfHi='#c96635';
 const yL=dir==='\\'?62:96,yR=dir==='\\'?96:62;
 const xL=dir==='\\'?14:15,xR=dir==='\\'?50:49;
 /* лёгкое удлинение по касательной для идеальной бесшовной спайки сегментов */
 const x0=xL,y0=yL,x1=xR,y1=yR;
 /* мягкая тень вдоль подножия */
 A.layer('#18130e',a=>a.poly([[x0-2,y0+1],[x1+2,y1+1],[x1+2,y1-6],[x0-2,y0-6]]),true);
 /* нижний каменный цоколь (высота 15 арт-пикс) */
 A.layer(stDk,a=>a.poly([[x0,y0],[x1,y1],[x1,y1-15],[x0,y0-15]]));
 A.layer(stMd,a=>a.poly([[x0,y0-2],[x1,y1-2],[x1,y1-14],[x0,y0-14]]),true);
 A.layer(stHi,a=>a.line(x0,y0-13,x1,y1-13,2),true);
 /* средний светлый фахверковый пояс (высота 22 арт-пикс) */
 A.layer(plasSh,a=>a.poly([[x0,y0-15],[x1,y1-15],[x1,y1-37],[x0,y0-37]]));
 A.layer(plas,a=>a.poly([[x0,y0-16],[x1,y1-16],[x1,y1-36],[x0,y0-36]]),true);
 /* дубовые вертикальные стойки */
 const xm=(x0+x1)/2,ym=(y0+y1)/2;
 A.layer(oakMd,a=>{a.rect(x0+7,(y0*.75+y1*.25)-36,2.8,22);a.rect(xm-1.4,ym-36,2.8,22);a.rect(x1-9,(y0*.25+y1*.75)-36,2.8,22)});
 A.layer(oakDk,a=>a.line(x0,y0-15,x1,y1-15,2.4),true);
 /* скатная терракотовая черепичная крыша (высота 14 арт-пикс, строго >= y=10) */
 A.layer(rfDk,a=>a.poly([[x0,y0-35],[x1,y1-35],[x1,y1-49],[x0,y0-49]]));
 A.layer(rfMd,a=>a.poly([[x0,y0-37],[x1,y1-37],[x1,y1-48],[x0,y0-48]]),true);
 A.layer(rfHi,a=>a.line(x0,y0-46,x1,y1-46,2.6),true);
 A.layer(oakDk,a=>a.line(x0,y0-35,x1,y1-35,2.2),true);
 return A.done()}

function tiTurret(){
 /* Угловая сторожевая башня: стыкует 2 диагональные стены в вершинах ромба без щелей */
 const W=56,B=96,H=98,A=pArt(W,H,1,0,0,1.25),cx=28;
 A.layer('#18130e',a=>a.ell(cx,B-5,22,7),true);
 A.layer('#40362e',a=>a.rect(cx-15,48,30,44));
 A.layer('#68594c',a=>a.rect(cx-14,50,28,40),true);
 A.layer('#8b7a69',a=>a.rect(cx-12,51,10,38),true);
 A.layer('#cfc2aa',a=>a.rect(cx-16,32,32,17));
 A.layer('#e4d7be',a=>a.rect(cx-14,34,11,13),true);
 A.layer('#3a2719',a=>a.rect(cx-17,47,34,3.5),true);
 A.layer('#221814',a=>a.poly([[cx-3,68],[cx-3,57],[cx,54],[cx+3,57],[cx+3,68]]),true);
 A.layer('#682d16',a=>a.poly([[cx-22,35],[cx,4],[cx+22,35]]));
 A.layer('#b25228',a=>a.poly([[cx-19,34],[cx,6],[cx-1,34]]),true);
 A.layer('#d2703a',a=>a.line(cx-18,33,cx,7,2.2),true);
 A.layer('#3e2b1d',a=>a.rect(cx-1,1,2,6),true,'metal');
 return A.done()}

function tiGate(dir='\\'){
 /* Проходимые крытые надвратные мосты Talking Island на проёме 3x3 тайла.
    Высота 180 даёт запас сверху под шпиль задней башни без обрезки.
    Башни стоят ровно на концах соседних диагональных стен. */
 const W=144,H=180,A=pArt(W,H,1,0,0,1.15);
 const tA=dir==='\\'?[24,90]:[24,174];
 const tB=dir==='\\'?[120,174]:[120,90];
 const drawTw=([x,by])=>{
  A.layer('#18130e',a=>a.ell(x,by-5,18,6),true);
  A.layer('#42372f',a=>a.rect(x-13,by-48,26,44));
  A.layer('#6b5c4e',a=>a.rect(x-12,by-46,24,40),true);
  A.layer('#8e7e6c',a=>a.rect(x-10,by-44,8,38),true);
  A.layer('#d4c7ae',a=>a.rect(x-14,by-62,28,15));
  A.layer('#3b281a',a=>a.rect(x-15,by-49,30,3.2),true);
  A.dot('#221814',x-2,by-32,4,9);
  A.layer('#682d16',a=>a.poly([[x-19,by-60],[x,by-84],[x+19,by-60]]));
  A.layer('#b25228',a=>a.poly([[x-16,by-61],[x,by-82],[x-1,by-61]]),true)};
 /* задняя башня первой для правильного перекрытия */
 if(dir==='\\'){drawTw(tA)}else{drawTw(tB)}
 /* высоко приподнятый деревянный крытый мост над проходом (арка полностью открыта!) */
 const x1=tA[0]+6,y1=tA[1]-52,x2=tB[0]-6,y2=tB[1]-52;
 A.layer('#3a261a',a=>a.poly([[x1,y1-14],[x2,y2-14],[x2,y2+6],[x1,y1+6]]));
 A.layer('#d4c7ae',a=>a.poly([[x1,y1-12],[x2,y2-12],[x2,y2+2],[x1,y1+2]]),true);
 for(let i=1;i<6;i++){const q=i/6,px=x1+(x2-x1)*q,py=y1+(y2-y1)*q;A.layer('#463021',a=>a.rect(px-1.4,py-13,2.8,16),true)}
 A.layer('#682d16',a=>a.poly([[x1-3,y1-12],[x2+3,y2-12],[x2+1,y2-24],[x1-1,y1-24]]));
 A.layer('#b4542a',a=>a.poly([[x1-1,y1-13],[x2+1,y2-13],[x2,y2-22],[x1,y1-22]]),true);
 A.layer('#2c1e15',a=>a.line(x1,y1+6,x2,y2+6,3.2),true);
 /* передняя башня поверх края моста */
 if(dir==='\\'){drawTw(tB)}else{drawTw(tA)}
 return A.done()}

function tiLighthouse(){const W=116,B=192,H=214,A=pArt(W,H,1,0,10,1.15),cx=58;
 const stDk='#5c5c62',stMd='#8d8e94',stHi='#bcc0c6',stRim='#dce0e6';
 /* скалистый травянистый мыс у подножия маяка Talking Island */
 A.layer('#2a3620',a=>a.ell(cx,B-14,52,18));
 A.layer('#485832',a=>a.ell(cx,B-19,44,12));
 A.layer('#606066',a=>a.poly([[18,B-14],[34,B-36],[82,B-36],[98,B-14]]));
 A.layer('#7e8086',a=>a.poly([[26,B-18],[38,B-38],[68,B-38],[74,B-18]]),true);
 /* высокий стройный светло-серый каменный ствол маяка */
 A.layer(stMd,a=>a.poly([[cx-20,B-34],[cx+20,B-34],[cx+11,54],[cx-11,54]]));
 A.layer(stHi,a=>a.poly([[cx-18,B-35],[cx-2,B-35],[cx-1,55],[cx-10,55]]),true);
 for(let y=74;y<B-36;y+=16)A.dot(stDk,cx-14,y,28,1.5);
 A.layer('#2c2d34',a=>a.poly([[cx-5,B-36],[cx-5,B-54],[cx,B-58],[cx+5,B-54],[cx+5,B-36]]),true);
 /* расклешённая готическая галерея с 4 башенками (узнаваемый силуэт с фото!) */
 A.layer(stMd,a=>a.poly([[cx-12,56],[cx+12,56],[cx+23,36],[cx-23,36]]));
 A.layer(stRim,a=>a.rect(cx-25,32,50,5));
 for(const sx of[-1,1]){
  A.layer(stHi,a=>a.poly([[cx+sx*19,36],[cx+sx*25,36],[cx+sx*22,18]]));
  A.layer(stDk,a=>a.poly([[cx+sx*8,34],[cx+sx*14,34],[cx+sx*11,16]]))}
 /* центральный фонарный ярус и шпиль */
 A.layer(stMd,a=>a.rect(cx-10,18,20,16));
 A.layer('#ffe89a',a=>a.rect(cx-4,22,8,7),true,'metal');
 A.layer(stHi,a=>a.poly([[cx-12,18],[cx,2],[cx+12,18]]));
 A.layer('#4c5058',a=>a.rect(cx-1,-4,2,8),true,'metal');
 return A.done()}

/* ---- земля (приглушённая готическая палитра Lineage 2) ---- */
const PAL0={g:['#203727','#28422b','#345231','#426136','#51703e'],p:['#4c3a32','#5c463b','#6d5346','#7d6051','#8e6f5d'],s:['#424552','#505362','#5f6272','#707384','#838697'],w:['#122e4c','#183c60','#1e4b74','#265d88','#3272a0'],
 d:['#9e885a','#ad9666','#bca474','#cab282','#d8c292'],m:['#232a21','#2d3527','#38412d','#444e33','#525c39'],a:['#1d1c22','#27252c','#33303a','#3f3b47','#4e4956'],
 l:['#5a1006','#9a2a0a','#d24a10','#f2801c','#ffc23c'],r:['#363640','#454550','#565662','#686874','#7b7b88'],b:['#2f221a','#3c2c21','#4b3729','#5c4332','#6e513c'],h:['#302c40','#3d3852','#4c4666','#5d567a','#716890']};
const PALX={village:{g:['#384a26','#485c30','#596d3a','#6b7f44','#7d9150'],p:['#6d5a40','#7f694a','#937a56','#a68d64','#b89e74'],s:['#6e6254','#7e7162','#908271','#a29381','#b5a694'],d:['#a89872','#b8a880','#c8b88e','#d6c8a0','#e4d8b2'],w:['#20506e','#2c6484','#3b7b9a','#5094b2','#6eb0c8']},
 pine:{g:['#1c382e','#224433','#2c5238','#3a623c','#497044']},autumn:{g:['#3d4826','#4e582a','#66622c','#7f6e30','#987e38']},heath:{g:['#2e3a32','#3b483b','#4b5a45','#5e6c54','#738064']},
 swamp:{g:['#223024','#2a3b2a','#354630','#415336','#4f613e'],w:['#1e3428','#264230','#2f5038','#3b6140','#4c7448']},rock:{g:PAL0.r},volcano:{g:PAL0.a},lair:{g:['#17141a','#201c24','#2a262f','#35303b','#413b48']},
 seacave:{a:['#102438','#163048','#1e3e58','#284e68','#34607a'],w:['#125a7a','#1a789c','#2498ba','#3cc0d8','#78ecf4'],r:['#2a4456','#36566a','#44687e','#547c94','#6894aa']},
 sealair:{a:['#0c1e34','#122a44','#183856','#224868','#2e5a7c'],w:['#105880','#1a7ca8','#28a4cc','#48d0ec','#8cf8ff'],r:['#24465c','#305a74','#3e708e','#4e88a6','#64a2c0']},
 dune:{g:PAL0.d},coast:{w:['#14527a','#1b6890','#2882a6','#449eb8','#6bb8c8']},isle:{w:['#14527a','#1b6890','#2882a6','#449eb8','#6bb8c8']}};
const TUFT={village:['#7a8d42','#364622'],autumn:['#b88230','#4e381c'],pine:['#4a7644','#172c22'],heath:['#7c6c98','#2c2a3a'],swamp:['#5d7844','#192418']};
const hash=(x,y)=>{const v=Math.sin(x*127.1+y*311.7)*43758.5453;return v-Math.floor(v)};
const noise=(x,y)=>{const i=Math.floor(x),j=Math.floor(y),f=x-i,q=y-j,s=t=>t*t*(3-2*t);return(hash(i,j)*(1-s(f))+hash(i+1,j)*s(f))*(1-s(q))+(hash(i,j+1)*(1-s(f))+hash(i+1,j+1)*s(f))*s(q)};
function makeBase(m,bio){const{w:MW_,h:MH_,ground:G}=m,N=T*2,W2=MW_*N,H2=MH_*N,base=cv(W2,H2),g=base.getContext('2d');
 const pal={...PAL0,...(PALX[bio]||{})},cols={};for(const k in pal)cols[k]=pal[k].map(rgb);
 const tile=(x,y)=>G[clamp(y,0,MH_-1)][clamp(x,0,MW_-1)],HARD=/[sb]/;
 const img=g.createImageData(W2,H2),d=img.data,ty_=new Uint8Array(W2*H2),hgt=new Float32Array(W2*H2);
 const sc=N/32,sea=/^sea/.test(bio);
 /* 1. многооктавный рельеф + альбедо + карта высот для истинного 3D bump-освещения земли */
 for(let y=0;y<H2;y++)for(let x=0;x<W2;x++){
  const u=x/sc,v=y/sc;
  const jx=u+(noise(u/12,v/12)-.5)*15,jy=v+(noise(u/12+40,v/12)-.5)*15;
  let t=tile(Math.floor(jx/32),Math.floor(jy/32));const own=tile(Math.floor(u/32),Math.floor(v/32));
  if(HARD.test(t)||HARD.test(own))t=own;
  const n1=noise(u/48,v/48),n2=noise(u/16,v/16),n3=noise(u/5.5,v/5.5),n4=noise(u/2.2,v/2.2);
  const n=n1*.56+n2*.26+n3*.12+n4*.06;
  const f=clamp(n*4,0,3.999),ci=f|0,ft=f-ci,fs=ft*ft*(3-2*ft),cA=cols[t][ci],cB=cols[t][ci+1],k=y*W2+x;
  let r=cA[0]+(cB[0]-cA[0])*fs,gg=cA[1]+(cB[1]-cA[1])*fs,bb=cA[2]+(cB[2]-cA[2])*fs;
  let hv=n1*.45+n2*.32+n3*.16+n4*.07;
  if(t==='s'){
   const row=(v/11)|0,st=u+(((Math.floor(v/32)*3+row)&1)*6),bx=st%12,by=v%11;
   const ex=Math.min(bx,12-bx)/3.2,ey=Math.min(by,11-by)/3.0;
   const bevel=Math.min(1,Math.min(ex,ey));
   const stoneVar=hash((st/12)|0,row)*.18-.09;
   hv=.22+Math.sqrt(Math.max(0,bevel))*.72+stoneVar+(n4-.5)*.08;
   if(bevel<.18){r*=.46;gg*=.48;bb*=.54}
   else{const sv=1+stoneVar*.9;r*=sv;gg*=sv;bb*=sv}
  }else if(t==='b'){
   const py=v%8,bevel=Math.min(1,Math.min(py,8-py)/1.6);
   const grain=Math.sin(u*.42+noise(u/14,v/3)*3.5)*.05;
   const seam=(Math.floor((u+((v/8|0)%2)*17)%32)<1)?0:1;
   hv=.2+bevel*.65+grain;
   if(py<.7||!seam){r*=.45;gg*=.42;bb*=.42}
   else{r*=1+grain*1.8;gg*=1+grain*1.6;bb*=1+grain*1.2}
  }else if(t==='w'){
   const rip=Math.sin(u*.22+n2*5)*Math.cos(v*.25-n2*4)*.08;
   hv=-.55+rip;
   const depth=clamp(n1*.8+n2*.2,0,1);
   r=r*(.72+depth*.34);gg=gg*(.78+depth*.28);bb=bb*(.86+depth*.2);
  }else if(t==='l'){
   const crack=Math.abs(noise(u/8,v/8)-.5)*2;
   const melt=clamp(1-crack*3.2,0,1);
   hv=-.4+crack*.35;
   r=r*(1-melt)+255*melt;gg=gg*(1-melt)+218*melt;bb=bb*(1-melt)+72*melt;
  }else if(t==='d'){
   hv=Math.sin(u*.18+v*.09+n1*4)*.32+n2*.25+n3*.12;
  }else if(t==='p'){
   hv=-.14+n2*.32+n3*.24+n4*.12;
  }else if(t==='r'||t==='a'){
   const rv=n1*.55+n2*.3+n3*.15;
   hv=rv*Math.sqrt(Math.sqrt(rv>0?rv:0))*1.25+n4*.1;
  }else{
   hv=n1*.45+n2*.32+n3*.18+n4*.10;
  }
  const p=k*4;d[p]=clamp(Math.round(r),0,255);d[p+1]=clamp(Math.round(gg),0,255);d[p+2]=clamp(Math.round(bb),0,255);d[p+3]=255;
  ty_[k]=t.charCodeAt(0);hgt[k]=hv}
 /* 2. плавный двойной переход между разными типами земли (один переиспользуемый буфер) */
 const mbO=new Uint8ClampedArray(d.length);
 for(let pass=0;pass<2;pass++){mbO.set(d);for(let y=1;y<H2-1;y++)for(let x=1;x<W2-1;x++){const k=y*W2+x,t=ty_[k];let r=0,gg=0,bb=0,n=0;for(const q of[k-1,k+1,k-W2,k+W2])if(pass>0||ty_[q]!==t){const qq=q*4;r+=mbO[qq];gg+=mbO[qq+1];bb+=mbO[qq+2];n++}
  if(n){const p=k*4,m2=pass===0?Math.min(.58,.86*n/(n+1)):.22;d[p]=mbO[p]+(r/n-mbO[p])*m2;d[p+1]=mbO[p+1]+(gg/n-mbO[p+1])*m2;d[p+2]=mbO[p+2]+(bb/n-mbO[p+2])*m2}}}
 /* 3. 3D-затенение рельефа по нормалям высоты (тёплое солнце + холодная тень + влажный блик) */
 for(let y=1;y<H2-1;y++)for(let x=1;x<W2-1;x++){
  const k=y*W2+x,tc=ty_[k];
  const isLava=tc===108,isWater=tc===119,isStone=tc===115||tc===114||tc===97;
  const amp=isStone?4.6:tc===98?4.2:isWater?1.8:tc===100?3.4:2.8;
  const dx=(hgt[k+1]-hgt[k-1])*amp,dy=(hgt[k+W2]-hgt[k-W2])*amp;
  const invNl=1/Math.sqrt(dx*dx+dy*dy+1),nx=-dx*invNl,ny=-dy*invNl,nz=invNl;
  const ndotl=nx*_L1x+ny*_L1y+nz*_L1z;
  const lit=clamp((ndotl+.38)/1.38,0,1.25);
  const ndothR=nx*_H1x+ny*_H1y+nz*_H1z,ndoth=ndothR>0?ndothR:0;
  const p=k*4;let r=d[p],gg=d[p+1],bb=d[p+2];
  if(!isLava){
   const sh=clamp((1-lit)*.52,0,.46);
   r+=(16-r)*sh;gg+=(20-gg)*sh;bb+=(40-bb)*sh;
   const hi=clamp((lit-.58)*.55,0,.32);
   r+=(255-r)*hi;gg+=(242-gg)*hi;bb+=(210-bb)*hi;
   if(isWater){const n2=ndoth*ndoth,n4=n2*n2,sp=n4*n4*n4*n2*.38;r+=(200-r)*sp;gg+=(242-gg)*sp;bb+=(255-bb)*sp}
   else if(isStone){const n2=ndoth*ndoth,n4=n2*n2,sp=n4*n4*n2*.18;r+=(245-r)*sp;gg+=(242-gg)*sp;bb+=(232-bb)*sp}
  }
  d[p]=clamp(Math.round(r),0,255);d[p+1]=clamp(Math.round(gg),0,255);d[p+2]=clamp(Math.round(bb),0,255)}
 g.putImageData(img,0,0);
 /* 4. чёткие высокодетализированные микродетали (трава с тенью, цветы, галька, лилии, пена, гвозди на досках) */
 const RS=(c,x,y,rx,ry)=>{g.fillStyle=c;g.beginPath();g.ellipse(x,y,rx,ry,0,0,7);g.fill()},
  blade=(x,y,h,bend,c)=>{g.strokeStyle=c;g.lineWidth=1.1*sc;g.lineCap='round';g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+bend*.5,y-h*.6,x+bend,y-h);g.stroke()},
  tf=TUFT[bio]||['#6d964c','#1e3422'],flw=/^(meadow|village|city|capital|isle|port)$/.test(bio);
 for(let ty=0;ty<MH_;ty++)for(let tx=0;tx<MW_;tx++){const t=G[ty][tx],X=tx*N,Y=ty*N;
  if(t==='g'||t==='h'){
   const hi=t==='h'?'rgba(176,144,218,.72)':tf[0],lo=t==='h'?'rgba(72,50,104,.55)':tf[1];
   for(let i=0;i<8;i++){const x=X+(2+rnd()*28)*sc,y=Y+(4+rnd()*26)*sc;
    RS('rgba(12,18,16,.28)',x+1*sc,y+0.5*sc,2.6*sc,1.1*sc);
    blade(x,y,(4+rnd()*3.5)*sc,(rnd()-.5)*4*sc,lo);
    blade(x-.6*sc,y,(3.6+rnd()*3)*sc,(rnd()-.5)*3.4*sc,hi);
    if(rnd()>.55)blade(x+.8*sc,y,(2.8+rnd()*2.5)*sc,(rnd()-.5)*3*sc,hi)}
   if(bio==='rock'||bio==='volcano'||bio==='lair')for(let i=0;i<3;i++){const px=X+rnd()*26*sc,py=Y+rnd()*26*sc;RS('rgba(18,18,28,.34)',px+1*sc,py+1*sc,3.6*sc,1.6*sc);RS('rgba(104,102,116,.55)',px,py,3*sc,1.5*sc);RS('rgba(180,178,196,.3)',px-.8*sc,py-.5*sc,1.4*sc,.7*sc)}
   if(flw&&rnd()>.87){const x=X+(5+rnd()*22)*sc,y=Y+(5+rnd()*22)*sc,pc=['#f0d990','#f2eef8','#c8a2ea','#e8c2aa'][rnd()*4|0];
    for(const[a,b]of[[0,0],[7.5,4],[2.5,8.5]]){const fx=x+a*sc,fy=y+b*sc;RS('rgba(14,22,14,.32)',fx+.8*sc,fy+2*sc,2.4*sc,1.2*sc);blade(fx,fy+2*sc,3*sc,0,'#3b6a38');for(let p=0;p<5;p++){const an=p*1.256;RS(pc,fx+Math.cos(an)*1.6*sc,fy+Math.sin(an)*1.2*sc,1.15*sc,.95*sc)}RS('#f8cf68',fx,fy,.9*sc,.75*sc)}}}
  if(t==='d'){for(let i=0;i<3;i++){const x=X+rnd()*22*sc,y=Y+rnd()*28*sc;RS('rgba(246,228,182,.38)',x,y,7*sc,1.3*sc);RS('rgba(118,90,48,.28)',x+1*sc,y+1.6*sc,6*sc,1.2*sc)}}
  if(t==='m'){for(let i=0;i<3;i++){const x=X+rnd()*22*sc,y=Y+rnd()*26*sc;RS('rgba(16,24,18,.34)',x,y,5.5*sc,2.5*sc);RS('rgba(92,118,74,.38)',x+1*sc,y-.5*sc,3.6*sc,1.4*sc)}}
  if(t==='a'||t==='r'){for(let i=0;i<4;i++){const x=X+rnd()*28*sc,y=Y+rnd()*28*sc;RS(sea?'rgba(10,28,44,.32)':'rgba(18,16,26,.32)',x+.8*sc,y+.8*sc,3.2*sc,1.4*sc);RS(sea?'rgba(96,174,198,.38)':'rgba(138,134,152,.3)',x,y,2.4*sc,1.1*sc)}
   if(t==='a'&&rnd()>.9){const x=X+rnd()*24*sc,y=Y+rnd()*24*sc,gl=sea?'80,238,255':'255,134,54',gr=g.createRadialGradient(x,y,0,x,y,5.5*sc);gr.addColorStop(0,`rgba(${gl},.68)`);gr.addColorStop(1,`rgba(${gl},0)`);g.fillStyle=gr;g.beginPath();g.arc(x,y,5.5*sc,0,7);g.fill()}}
  if(t==='p')for(let i=0;i<5;i++){const x=X+rnd()*26*sc,y=Y+rnd()*26*sc,s=(1.8+rnd()*2.6)*sc;RS('rgba(34,24,20,.36)',x+.8*sc,y+1*sc,s+1*sc,s*.68);RS(rnd()>.5?'rgba(156,130,110,.55)':'rgba(116,96,82,.52)',x,y,s,s*.65);RS('rgba(220,198,172,.28)',x-s*.3,y-s*.2,s*.4,s*.25)}
  if(t==='b')for(let row=0;row<4;row++){const y=Y+row*8*sc,nx=X+(((ty*4+row)%2*9+(tx%3)*3)%32)*sc;RS('rgba(24,24,32,.62)',nx+2*sc,y+3*sc,1*sc,1*sc);RS('rgba(160,168,184,.48)',nx+1.7*sc,y+2.7*sc,.45*sc,.45*sc)}
  if(t==='s')for(let row=0;row<3;row++){const y=Y+row*11*sc,x=X+((ty*3+row)%2)*5*sc;if(rnd()>.78&&bio!=='capital')RS('rgba(56,96,52,.38)',x+3*sc,y+9*sc,3.8*sc,1.6*sc)}
  if(t==='w'||t==='l'){const lava=t==='l',land=(dx,dy)=>((G[ty+dy]||[])[tx+dx]||'w')!==t&&(G[ty+dy]||[])[tx+dx]!==undefined,fo=lava?'rgba(255,216,120,.42)':'rgba(210,240,255,.52)';
   for(let i=0;i<N;i+=5*sc){const q=rnd()*2.6*sc;
    if(land(0,-1)){const gr=g.createLinearGradient(0,Y,0,Y+9*sc+q);gr.addColorStop(0,lava?'rgba(42,16,12,.52)':'rgba(16,28,44,.42)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(X+i,Y,5.5*sc,9*sc+q);RS(fo,X+i+2.5*sc,Y+4.5*sc+q,3.4*sc,1.4*sc)}
    if(land(0,1))RS(fo,X+i+2.5*sc,Y+N-3*sc-q,3.2*sc,1.4*sc);
    if(land(-1,0))RS(fo,X+3*sc+q,Y+i+2.5*sc,1.4*sc,3.2*sc);
    if(land(1,0))RS(fo,X+N-3*sc-q,Y+i+2.5*sc,1.4*sc,3.2*sc)}
   if(!lava&&rnd()>.89&&(bio==='meadow'||bio==='village'||bio==='swamp'||bio==='pine'||bio==='autumn')){const x=X+(10+rnd()*12)*sc,y=Y+(10+rnd()*12)*sc;
    RS('rgba(10,26,28,.38)',x+1*sc,y+1.4*sc,6.4*sc,3.8*sc);RS('rgba(42,102,64,.82)',x,y,5.8*sc,3.4*sc);RS('rgba(92,158,88,.72)',x-1*sc,y-.5*sc,3.8*sc,2.2*sc);
    g.strokeStyle='rgba(24,52,32,.48)';g.lineWidth=.8*sc;g.beginPath();g.moveTo(x,y);g.lineTo(x+5.4*sc,y+1*sc);g.stroke();
    if(rnd()>.45&&bio!=='swamp'){for(let p=0;p<6;p++){const an=p*1.047;RS('rgba(244,200,218,.88)',x+Math.cos(an)*1.8*sc,y-1*sc+Math.sin(an)*1.2*sc,1.2*sc,.9*sc)}RS('#ffd868',x,y-1*sc,.8*sc,.65*sc)}}}}
 return base}
/* мини-карта: 1 пиксель на клетку */
function makeMini(m){const c=cv(m.w,m.h),g=c.getContext('2d'),pal={...PAL0,...(PALX[m.bio]||{})};
 for(let y=0;y<m.h;y++)for(let x=0;x<m.w;x++){const t=m.ground[y][x];g.fillStyle=pal[t]?pal[t][2]:'#000';g.fillRect(x,y,1,1)}
 g.fillStyle='#10200ccc';for(const o of m.objs)if(!o.ns){const k=o.img.k||1,x=Math.floor((o.x+o.img.width/4/k)/T),y=Math.floor((o.by-1)/T);if(m.ground[y]&&'wl'.indexOf(m.ground[y][x])<0)g.fillRect(x,y,1,1)}
 return c}
/* ---- генерация карт ---- */
const PINES=[pine('#24543d'),pine('#1c4844'),pine('#2f5a38')],OAKS=[oak('#315b33'),oak('#3f6230'),oak('#245242')],FENCE=fence();
const AOAKS=[oak('#9e6426'),oak('#8a3e24'),oak('#b48636'),oak('#6e4a24')],DOAKS=[oak('#2a422b'),oak('#344a2e')],HOAKS=[oak('#4a563a'),oak('#564a6a')];
const PICK=()=>(rnd()>.45?PINES:OAKS)[rnd()*3|0];
const rk=(c,w,h)=>spr('rk'+c+w,()=>rock(c,w,h));
const O=(a,f=2,g=2,ns)=>[pk(a),f,g,ns];
/* биомы: pal-ключ в PALX, base земля, obs набор препятствий, edge рамка, dens редкость, feat особенности */
const BIOS={
 meadow:{dens:20,pond:2,obs:()=>{const r=rnd();return r<.45?O(PINES):r<.8?O(OAKS):r<.9?[spr('bm',()=>bush('#4a8a3a')),1,1,1]:[rk('#8a8690'),1,1]}},
 pine:{dens:15,pond:1,obs:()=>{const r=rnd();return r<.72?O(PINES):r<.86?[rk('#7a7a86'),1,1]:[spr('bp',()=>bush('#2c6a48')),1,1,1]}},
 autumn:{dens:17,pond:1,obs:()=>{const r=rnd();return r<.6?O(AOAKS):r<.75?O(PINES):[spr('ba',()=>bush('#c88a30')),1,1,1]}},
 heath:{dens:24,patch:['h',6],obs:()=>{const r=rnd();return r<.35?[spr('bh',()=>bush('#7a5a96')),1,1,1]:r<.65?[rk('#8a8294'),1,1]:r<.85?O(HOAKS):O(PINES)}},
 swamp:{dens:15,pond:6,patch:['m',7],obs:()=>{const r=rnd();return r<.3?[spr('dt',()=>deadTree('#4a4034')),1,1]:r<.5?O(DOAKS):r<.75?[spr('rd',()=>reeds()),1,1,1]:r<.9?[spr('bs',()=>bush('#3c5a34')),1,1,1]:[rk('#5a6a58'),1,1]}},
 rock:{dens:12,patch:['r',7],edge:'rock',obs:()=>{const r=rnd();return r<.35?[rk('#7e7a82'),1,1]:r<.6?[rk('#6a666e',72,64),2,2]:r<.8?[spr('sp',()=>spire('#5a565e','#7a7a8a')),1,1]:[spr('dt2',()=>deadTree('#5a5248')),1,1]}},
 dune:{base:'d',dens:18,pond:1,edge:'rockd',obs:()=>{const r=rnd();return r<.3?[spr('ca',()=>cactus()),1,1]:r<.5?[spr('pa',()=>palm()),1,1]:r<.78?[rk('#b89868'),1,1]:r<.9?[spr('dt3',()=>deadTree('#8a7458')),1,1]:[spr('bd',()=>bush('#a09050')),1,1,1]}},
 coast:{base:'d',sea:1,dens:20,patch:['g',4],edge:'palm',obs:()=>{const r=rnd();return r<.4?[spr('pa',()=>palm()),1,1]:r<.6?[rk('#9a96a0'),1,1]:r<.85?[spr('bm',()=>bush('#4a8a3a')),1,1,1]:[rk('#8a8690',72,64),2,2]}},
 volcano:{base:'a',lava:5,dens:14,edge:'rockb',obs:()=>{const r=rnd();return r<.3?[spr('sv',()=>spire()),1,1]:r<.6?[rk('#3c343c'),1,1]:r<.8?[rk('#3c343c',72,64),2,2]:[spr('dt4',()=>deadTree('#3a3036')),1,1]}},
 lair:{base:'a',pool:5,dens:14,edge:'rockb',road:'r',obs:()=>{const r=rnd();return r<.45?[spr('sv',()=>spire()),1,1]:r<.75?[rk('#3c343c'),1,1]:[spr('dt4',()=>deadTree('#3a3036')),1,1]}},
 seacave:{base:'a',pond:5,dens:15,edge:'rockc',road:'r',obs:()=>{const r=rnd();return r<.24?[spr('sc1',()=>seaCrystal('#4ce8ff')),1,1]:r<.42?[spr('sc2',()=>seaCrystal('#9c78ff')),1,1]:r<.6?[spr('co1',()=>coral('#e05a7a')),1,1]:r<.74?[spr('kl',()=>kelp()),1,1,1]:r<.88?[spr('spil',()=>sunkPillar()),1,1]:[rk('#2e4c60'),1,1]}},
 sealair:{base:'a',pond:6,dens:15,edge:'rockc',road:'r',obs:()=>{const r=rnd();return r<.34?[spr('sc1',()=>seaCrystal('#4ce8ff')),1,1]:r<.58?[spr('spil',()=>sunkPillar()),1,1]:r<.76?[spr('co2',()=>coral('#48b8d0')),1,1]:r<.88?[spr('kl',()=>kelp()),1,1,1]:[rk('#243e52'),1,1]}}};
const EDGE=b=>{const e=BIOS[b].edge;if(e==='rock')return[rk('#6a666e',72,64),2,2];if(e==='rockd')return[rk('#b89868',72,64),2,2];if(e==='rockb')return[rk('#3c343c',72,64),2,2];if(e==='rockc')return rnd()>.35?[rk('#264458',72,64),2,2]:[spr('sc1',()=>seaCrystal('#4ce8ff')),2,2];if(e==='palm')return rnd()>.5?[spr('pa',()=>palm()),2,2]:[rk('#9a96a0',72,64),2,2];
 return rnd()>.45?O(PINES):b==='autumn'?O(AOAKS):b==='swamp'?O(DOAKS):b==='heath'?O(HOAKS):O(OAKS)};
const EDGE_B=b=>b==='pine'?[pk(PINES),2,2]:EDGE(b);

const exitRect=(side,pos,w,h)=>side==='e'?{x:w-1,y:pos,w:1,h:4}:side==='w'?{x:0,y:pos,w:1,h:4}:side==='n'?{x:pos,y:0,w:4,h:1}:{x:pos,y:h-1,w:4,h:1};
const entryPos=(m,e,k=3)=>{const c=(a,l)=>(a+l/2)*T;return e.side==='e'?{x:(m.w-1-k+.5)*T,y:c(e.y,e.h)}:e.side==='w'?{x:(k+.5)*T,y:c(e.y,e.h)}:e.side==='n'?{x:c(e.x,e.w),y:(k+.5)*T}:{x:c(e.x,e.w),y:(m.h-1-k+.5)*T}};
const MAPS=[];let CUR=null;
function newMap(z){const Z=ZONES[z];MW=Z.w;MH=Z.h;solid=[...Array(MH)].map(()=>Array(MW).fill(0));ground=[...Array(MH)].map(()=>Array(MW).fill(Z.biome==='dune'||Z.biome==='coast'?'d':/^(volcano|lair|seacave|sealair)$/.test(Z.biome)?'a':'g'));objs=[];
 return{i:z,w:MW,h:MH,bio:Z.biome,ground,solid,objs,exits:[],spawns:[],npcs:[],spawn:null,dock:null}}
const paint=(t,x,y,w,h)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(j>=0&&i>=0&&j<MH&&i<MW)ground[j][i]=t};
function reach(m,sx,sy){const seen=new Uint8Array(m.w*m.h),q=[[sx,sy]];if(m.solid[sy][sx])return seen;seen[sy*m.w+sx]=1;
 while(q.length){const[x,y]=q.pop();for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=m.w||b>=m.h||seen[b*m.w+a]||m.solid[b][a])continue;seen[b*m.w+a]=1;q.push([a,b])}}return seen}
const snap=(m,x,y)=>{for(let r=0;r<12;r++)for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){const a=x+i,b=y+j;if(a>0&&b>0&&a<m.w-1&&b<m.h-1&&!m.solid[b][a]&&(Math.abs(i)===r||Math.abs(j)===r))return[a,b]}return[x,y]};

function genWild(z,att){const Z=ZONES[z],B=BIOS[Z.biome],m=newMap(z),w=m.w,h=m.h;seed=1000+z*77+att*131;
 const keep=new Uint8Array(w*h),occ=new Uint8Array(w*h),K=(x,y,r)=>{for(let j=y-r;j<=y+r;j++)for(let i=x-r;i<=x+r;i++)if(i>=0&&j>=0&&i<w&&j<h)keep[j*w+i]=1};
 const blob=(t,cx,cy,rx,ry)=>{for(let j=Math.floor(cy-ry-1);j<=cy+ry+1;j++)for(let i=Math.floor(cx-rx-1);i<=cx+rx+1;i++){if(i<2||j<2||i>=w-2||j>=h-2||keep[j*w+i])continue;const a=(i-cx)/rx,b=(j-cy)/ry;if(a*a+b*b<=1+(noise(i/2,j/2)-.5)*.7)ground[j][i]=t}};
 let sea=null;if(B.sea){sea=['e','s','w','n'].find(s=>!Z.exits.some(e=>e.side===s));const D=5;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){const d=sea==='e'?w-1-i:sea==='w'?i:sea==='s'?h-1-j:j;if(d<D-2+Math.round(noise(i/3,j/3)*3))ground[j][i]='w'}}
 m.exits=Z.exits.map(e=>{const len=e.side==='e'||e.side==='w'?h:w;return{...exitRect(e.side,2*(2+(rnd()*((len-12)/2)|0)),w,h),side:e.side,to:e.to}});
 const edge=e=>({x:e.side==='e'?w-1:e.side==='w'?0:e.x+2,y:e.side==='n'?0:e.side==='s'?h-1:e.y+2});
 const road=(ax,ay,bx,by,t=B.road||'p',wd=3)=>{const mx=(ax+bx)/2+(rnd()-.5)*10,my=(ay+by)/2+(rnd()-.5)*10;
  for(let s=0;s<=1;s+=.008){const x=(1-s)*(1-s)*ax+2*s*(1-s)*mx+s*s*bx,y=(1-s)*(1-s)*ay+2*s*(1-s)*my+s*s*by;paint(t,Math.round(x-1),Math.round(y-1),wd,wd);K(Math.round(x),Math.round(y),2)}};
 const raid=!!Z.raid,hub=[Math.round(w/2+(rnd()-.5)*8),Math.round(h/2+(rnd()-.5)*8)];
 if(raid){hub[0]=w>>1;hub[1]=Math.round(h*.6)}
 const ent=m.exits.map(e=>{const p=entryPos(m,e);return[p.x/T,p.y/T]});
 m.exits.forEach(e=>{const p=edge(e);road(p.x,p.y,hub[0],hub[1])});
 const far=(x,y)=>Math.min(...ent.map(([a,b])=>Math.hypot(a-x,b-y)));
 /* особенности */
 for(let i=0;i<(B.pond||0);i++)blob('w',6+rnd()*(w-12),6+rnd()*(h-12),2.5+rnd()*2.5,2+rnd()*2);
 if(B.patch)for(let i=0;i<B.patch[1];i++)blob(B.patch[0],4+rnd()*(w-8),4+rnd()*(h-8),3+rnd()*3,2.5+rnd()*2.5);
 for(let i=0;i<(B.pool||0);i++)blob('l',5+rnd()*(w-10),5+rnd()*(h*.7-4),2+rnd()*2,2+rnd()*1.5);
 for(let i=0;i<(B.lava||0);i++){let x=4+rnd()*(w-8),y=4+rnd()*(h-8),an=rnd()*6.28;for(let s=0;s<16;s++){an+=(rnd()-.5)*1.2;x+=Math.cos(an)*1.6;y+=Math.sin(an)*1.6;blob('l',x,y,1.4,1.4)}}
 const okT=(x,y)=>x>=5&&y>=5&&x<w-5&&y<h-5&&!keep[y*w+x]&&ground[y][x]!=='w'&&ground[y][x]!=='l';
 /* босс и моби */
 let boss=null,bs=-1;if(raid)boss=[w>>1,Math.round(h*.36)];else for(let t=0;t<500;t++){const x=5+rnd()*(w-10)|0,y=5+rnd()*(h-10)|0;if(okT(x,y)&&far(x,y)>bs){bs=far(x,y);boss=[x,y]}}
 if(!boss)boss=[w>>1,h>>1];
 for(let j=-3;j<=3;j++)for(let i=-3;i<=3;i++)if(i*i+j*j<=11&&ground[boss[1]+j]){ground[boss[1]+j][boss[0]+i]=raid?'r':'p'}K(boss[0],boss[1],4);
 road(hub[0],hub[1],boss[0],boss[1]);
 /* пачки: центры групп по 3-5 мобов, чтобы можно было фармить по площади */
 const sp=[],packs=[];const NP=Math.round(w*h/170);
 for(let t=0;t<2500&&packs.length<NP;t++){const x=5+rnd()*(w-10)|0,y=5+rnd()*(h-10)|0;if(okT(x,y)&&far(x,y)>10&&Math.hypot(x-boss[0],y-boss[1])>8&&packs.every(q=>Math.hypot(q[0]-x,q[1]-y)>9)){packs.push([x,y,packs.length%2])}}
 packs.forEach(([px,py,kd])=>{const cnt=3+(rnd()*3|0);let got=0;for(let t=0;t<60&&got<cnt;t++){const x=Math.round(px+(rnd()-.5)*7),y=Math.round(py+(rnd()-.5)*6);if(okT(x,y)&&sp.every(q=>Math.hypot(q[1]-x,q[2]-y)>1.6)){sp.push([kd,x,y]);got++}}K(px,py,3)});
 /* рамка */
 const hit=(x,y)=>m.exits.some(e=>x<e.x+e.w&&x+2>e.x&&y<e.y+e.h&&y+2>e.y);
 const eb=EDGE_B(Z.biome);
 for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){if(x>0&&x<w-2&&y>0&&y<h-2)continue;if(hit(x,y))continue;if(sea&&((sea==='e'&&x>=w-2)||(sea==='w'&&x<=0)||(sea==='s'&&y>=h-2)||(sea==='n'&&y<=0)))continue;
  const[im,fw,fh,ns]=EDGE_B(Z.biome);obj(im,x,y,2,2,ns);for(let j=y;j<y+2;j++)for(let i=x;i<x+2;i++)occ[j*w+i]=1}
 /* препятствия */
 const n=Math.round(w*h/B.dens);let placed=0;
 for(let t=0;t<n*8&&placed<n;t++){const[im,fw,fh,ns]=B.obs(),x=2+rnd()*(w-4-fw)|0,y=2+rnd()*(h-4-fh)|0;let ok=true;
  for(let j=y;j<y+fh&&ok;j++)for(let i=x;i<x+fw;i++){const g=ground[j][i];if(keep[j*w+i]||occ[j*w+i]||g==='w'||g==='l'){ok=false;break}}
  if(!ok)continue;obj(im,x,y,fw,fh,ns);for(let j=y;j<y+fh;j++)for(let i=x;i<x+fw;i++)occ[j*w+i]=1;placed++}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ground[y][x]==='w'||ground[y][x]==='l')solid[y][x]=1;
 m.spawns=sp.map(q=>[q[0],q[1],q[2]]);m.spawns.push(['b',boss[0],boss[1]]);m.spawn=ent[0]?[ent[0][0]|0,ent[0][1]|0]:[hub[0],hub[1]];
 /* проверка проходимости */
 const r=reach(m,m.spawn[0],m.spawn[1]);
 if(!ent.every(([a,b])=>r[(b|0)*w+(a|0)]))return null;
 if(!r[boss[1]*w+boss[0]])return null;
 m.spawns=m.spawns.filter(q=>r[q[2]*w+q[1]]);if(m.spawns.length<12)return null;return m}

/* ---- города ---- */
const LOOK={
 quest:(s,h,st,b)=>[s,h,st,b,{armor:'robe3',boots:'boots1',weapon:'staff2'},'quest',1],
 shop:(s,h,st,b)=>[s,h,st,b,{armor:'robe1',boots:'boots1',cape:'cape2',helm:'hat1'},'shop'],
 smith:(s,h,st,b)=>[s,h,st,b,{armor:'plate1',legs:'legs1',boots:'boots1',weapon:'hammer1'},'smith'],
 guard:(s,h,st,b)=>[s,h,st,b,{armor:'plate2',legs:'legs2',boots:'boots2',weapon:'sword2',shield:'shield2',helm:'helm2',cape:'cape2'},'guard'],
 tp:(s,h,st,b)=>[s,h,st,b,{armor:'robe3',boots:'boots1',weapon:'staff2',helm:'hat1',cape:'cape4'},'tp',1],
 supply:(s,h,st,b)=>[s,h,st,b,{armor:'leather2',legs:'legs2',boots:'boots2',cape:'cape3'},'supply'],
 pvp:(s,h,st,b)=>[s,h,st,b,{armor:'plate2',legs:'legs2',boots:'boots2',helm:'helm2',cape:'cape4',weapon:'sword2',shield:'shield2'},'pvp'],
 inn:(s,h,st,b)=>[s,h,st,b,{armor:'leather4',legs:'legs4',boots:'boots4',cape:'cape2'},'inn'],
 ship:(s,h,st,b)=>[s,h,st,b,{armor:'leather4',legs:'legs4',boots:'boots4',helm:'hood4',weapon:'sword4',cape:'cape4'},'ship'],
 hero:(s,h,st,b)=>[s,h,st,b,{armor:'leather4',legs:'legs4',boots:'boots4',weapon:'sword4',helm:'hood4',cape:'cape4'},'hero',0,1]};
const TOWNNPC={
 vil:{supply:['Оружейная · Ярин',1,3,0,1],quest:['Храм Эйнхасад · Бран',1,4,1,1],shop:['Бакалея · Мила',0,3,2,0],smith:['Кузнец · Торв',2,2,0,1],guard:['Страж · Ивар',0,1,0,0],tp:['Хранитель · Лиан',1,0,1,1],inn:['Склад · Рута',0,3,2,0],hero:['Гильдия · Эйра',0,1,1,0]},
 c1:{supply:['Купец Гром',1,3,0,1],quest:['Староста Дорн',2,4,0,1],shop:['Торговец Ульф',1,2,0,1],smith:['Кузнец Харальд',2,1,0,1],guard:['Страж Берт',1,0,0,0],tp:['Мастер порталов Сайра',0,2,1,0],inn:['Трактирщик Олаф',1,4,0,1]},
 c2:{supply:['Купчиха Дана',1,3,0,1],quest:['Канцлер Аурелий',0,1,1,1],shop:['Торговка Ливия',0,3,2,0],smith:['Мастер Бор',2,2,0,1],guard:['Капитан Вальд',1,1,0,0],tp:['Мастер порталов Эльмир',1,4,1,1],inn:['Трактирщица Зара',0,0,2,0]},
 port:{supply:['Купец Сабо',1,3,0,1],quest:['Староста Ренн',1,2,0,1],shop:['Торговец Марко',0,4,0,1],smith:['Кузнец Йен',2,1,0,0],guard:['Страж Тео',0,2,0,0],tp:['Мастер порталов Нила',0,3,1,0],inn:['Трактирщик Пим',1,0,0,1],ship:['Капитан Морган',2,1,0,1]},
 c3:{supply:['Купчиха Тея',1,3,0,1],pvp:['Воитель Рейн',2,0,0,1],quest:['Староста Кай',1,3,1,1],shop:['Торговка Нэй',0,2,2,0],smith:['Кузнец Тор',2,2,0,1],guard:['Страж Лоа',0,1,0,0],tp:['Мастер порталов Мири',0,4,1,0],inn:['Трактирщик Бо',1,1,0,1],ship:['Капитан Морган',2,1,0,1]}};
const FENCEL=()=>FENCE;
function townNpcs(m,Z,pos){m.npcs=[];for(const role in pos){const d=TOWNNPC[Z.id][role];if(!d)continue;const[x,y]=snap(m,pos[role][0],pos[role][1]);
  m.npcs.push({name:d[0],tx:x,ty:y,look:LOOK[role](d[1],d[2],d[3],d[4])})}}
function lamps(list){for(const[x,y]of list)obj(spr('lamp',lamp),x,y,1,1).lamp=1}
function ringWall(m,gates,corner){const w=m.w,h=m.h,W=spr('wall',wallP),hit=(x,y)=>m.exits.some(e=>x>=e.x&&x<e.x+e.w&&y>=e.y&&y<e.y+e.h);
 for(let x=0;x<w;x++)for(const y of[0,h-1])if(!hit(x,y))obj(W,x,y,1,1);for(let y=1;y<h-1;y++)for(const x of[0,w-1])if(!hit(x,y))obj(W,x,y,1,1);
 if(corner)for(const[x,y]of[[1,1],[w-3,1],[1,h-3],[w-3,h-3]])obj(spr('tw',()=>tower()),x,y,2,2)}
const ex=(m,side,pos)=>{const Z=ZONES[m.i],e=Z.exits.find(q=>q.side===side);m.exits.push({...exitRect(side,pos,m.w,m.h),side,to:e.to})};
const HC=['#2e3f56','#5e282a','#2a473f','#3c314a','#5a3b2a'],HW=['#9a948a','#8a8a94','#a09585','#7e808a'];
const hs=(x,y,wd,i)=>obj(house(wd,HC[i%5],HW[i%4]),x,y,wd,4);
/* Просторная 100% планировка Talking Island Village (64x60, R=22): ровные бесшовные стены, 4 крытых ворот, широкие проспекты, Обелиск и Храм Эйнхасад */
function genVillage(){const m=newMap(0);seed=1007;const w=64,h=60,CX=31,CY=30,R=22;
 ex(m,'e',28);
 /* береговая линия и море на северо-востоке + северная бухта за маяком */
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const cd=x*.82-y*1.02+(noise(x/5.5,y/5.5)-.5)*2.6;
  if(cd>33.5)ground[y][x]='w';
  else if(cd>29.8)ground[y][x]='d';
  if(y<6&&x<24){const nc=y+(noise(x/3,y/3)-.5)*1.6;if(nc<2.8)ground[y][x]='w';else if(nc<4.4&&ground[y][x]!=='w')ground[y][x]='d'}}
 /* каменистый холм под легендарный маяк Говорящего Острова (СЗ) */
 for(let y=5;y<=13;y++)for(let x=2;x<=12;x++){const a=(x-7)/4.8,b=(y-9)/3.4;if(a*a+b*b<=1)ground[y][x]='r'}
 /* широкие диагональные дороги X-перекрёстка через все 4 ворот */
 const diag=(ax,ay,bx,by,wd=2.5)=>{const st=Math.max(Math.abs(bx-ax),Math.abs(by-ay))*4;
  for(let i=0;i<=st;i++){const t=i/st,px=ax+(bx-ax)*t,py=ay+(by-ay)*t;
   for(let j=Math.floor(py-wd);j<=Math.ceil(py+wd);j++)for(let k=Math.floor(px-wd);k<=Math.ceil(px+wd);k++){
    if(j>=0&&k>=0&&j<h&&k<w&&ground[j][k]!=='w'&&Math.hypot(k-px,j-py)<=wd)ground[j][k]='p'}}};
 diag(8,10,20,19,2.2);diag(20,19,CX,CY,2.4);    /* СЗ дорога к маяку */
 diag(CX,CY,42,41,2.4);diag(42,41,53,53,2.2);  /* ЮВ главная дорога */
 diag(8,50,20,41,2.2);diag(20,41,CX,CY,2.4);   /* ЮЗ дорога */
 diag(CX,CY,42,19,2.4);diag(42,19,63,29,2.5);  /* СВ дорога к выходу в опушку */
 diag(CX,CY,53,30,2.2);diag(53,30,63,29,2.4);  /* прямая восточная дорога к выходу */
 /* большая мощёная площадь у Обелиска и просторный двор Храма Эйнхасад */
 for(let j=CY-4;j<=CY+4;j++)for(let i=CX-5;i<=CX+5;i++)if(Math.hypot((i-CX)*.9,j-CY)<=4.5)ground[j][i]='s';
 for(let j=40;j<=46;j++)for(let i=26;i<=35;i++)ground[j][i]='s';
 /* ровная мощёная дорожка к магазинам */
 diag(CX,CY,CX,18,1.8);diag(CX,CY,23,27,1.8);diag(CX,CY,40,27,1.8);diag(CX,CY,CX,42,2.1);
 /* ромбовидный бесшовный периметр стен (точный шаг 1:1) */
 const wSL=spr('tiwSL2',()=>tiWall('\\')),wFR=spr('tiwFR2',()=>tiWall('/')),tur=spr('titur2',tiTurret);
 const isGate=(x,y)=>{
  if(x+y===39&&x>=19&&x<=21)return true; /* NW */
  if(x-y===23&&x>=41&&x<=43)return true; /* NE */
  if(y-x===21&&x>=19&&x<=21)return true; /* SW */
  if(x+y===83&&x>=41&&x<=43)return true; /* SE */
  return false};
 /* восток оставляем с удобным проходом возле ворот */
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if(Math.abs(x-CX)+Math.abs(y-CY)!==R)continue;
  if(isGate(x,y))continue;
  if((x===CX&&Math.abs(y-CY)===R)||(y===CY&&Math.abs(x-CX)===R)){obj(tur,x,y,1,1);continue}
  const slash=((x<CX&&y<CY)||(x>CX&&y>CY))?'/':'\\';
  obj(slash==='\\'?wSL:wFR,x,y,1,1)}
 /* крытые деревянные надвратные мосты (строго по центрам 3-тайловых проёмов, проходимые!) */
 const gSL=spr('tigSL2',()=>tiGate('\\')),gFR=spr('tigFR2',()=>tiGate('/'));
 obj(gFR,19,18,3,3,1);obj(gSL,41,18,3,3,1);obj(gSL,19,40,3,3,1);obj(gFR,41,40,3,3,1);
 /* легендарный маяк на СЗ мысе */
 obj(spr('tilh',tiLighthouse),6,7,3,2);
 /* центральный Обелиск / Монумент Говорящего Острова */
 obj(spr('tiob',tiObelisk),30,28,2,2);
 /* 10 просторно расставленных фахверковых домов с большим запасом до стен (3-7 тайлов!) */
 const placeH=(kind,x,y,wd,hasSmoke)=>{const o=obj(spr('tih_'+kind+wd,()=>tiHouse(wd,kind)),x,y,wd,2);if(hasSmoke)o.smoke=[wd*16-15.5,2];return o};
 placeH('shop',29,15,4,1);          /* Grocery Store (Север) */
 placeH('cottage',22,20,3,1);       /* NW жилой дом */
 placeH('cottageL',37,20,3,1);      /* NE жилой дом */
 placeH('smith',20,25,4,1);         /* Blacksmith Shop (Центр-Запад) */
 placeH('armory',14,29,4,1);        /* Weapons & Armor (Запад) */
 placeH('guild',38,25,5,1);         /* Warrior Guild (Центр-Восток) */
 placeH('warehouse',43,30,4,0);     /* Warehouse (Восток) */
 placeH('cottage',19,34,4,1);       /* SW жилой дом */
 placeH('cottage',38,34,4,1);       /* SE жилой дом */
 /* грандиозный Храм Эйнхасад (Юг) с огромным двором */
 obj(spr('titemp',tiTemple),28,39,5,3);
 /* пышные оливково-зелёные деревья вокруг и по краям кварталов */
 const T_=[tiTree(101),tiTree(209),tiTree(317),tiTree(431)],TR=()=>T_[rnd()*T_.length|0];
 const trees=[
  [14,9],[20,6],[36,6],[45,12],[52,18],[57,26],[56,36],[52,44],[45,51],[37,55],[24,54],[14,49],[8,42],[4,34],[4,22],[6,15],
  [26,48],[35,48],[12,24],[49,24],[26,11],[36,11],[17,39],[44,39],[23,16],[39,16],[15,34],[46,35],[18,45],[44,46],
  [28,4],[42,8],[58,20],[58,41],[49,54],[10,51],[3,42],[3,18]
 ];
 for(const[tx,ty]of trees){if(tx<1||ty<1||tx>=w-2||ty>=h-2)continue;
  if(ground[ty][tx]==='w'||ground[ty][tx]==='p'||solid[ty][tx]||Math.abs(tx-CX)+Math.abs(ty-CY)===R)continue;
  if(Math.abs(tx-CX)+Math.abs(ty-CY)<=R+1&&ground[ty][tx]==='s')continue;
  obj(TR(),tx,ty,1,1)}
 /* фонари, бочки и ящики у лавок, кузницы, склада и храма */
 lamps([[27,27],[35,27],[27,33],[35,33],[29,43],[33,43],[30,18],[18,32],[40,29],[44,33],[22,28],[38,28]]);
 obj(spr('cr',crates),43,32,2,1);obj(spr('bar',barrel),46,32,1,1);
 obj(spr('cr',crates),28,17,2,1);obj(spr('bar',barrel),20,27,1,1);obj(spr('bar',barrel),14,31,1,1);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ground[y][x]==='w')solid[y][x]=1;
 townNpcs(m,ZONES[0],{
  shop:[31,18],      /* Grocery Store */
  supply:[16,32],    /* Weapons and Armor */
  smith:[22,28],     /* Blacksmith Shop */
  hero:[40,28],      /* Warrior Guild */
  guard:[36,30],     /* Warrior Guild Courtyard */
  inn:[44,33],       /* Warehouse */
  quest:[31,44],     /* Einhasad Temple */
  tp:[35,39]         /* Gatekeeper */
 });
 m.spawn=[31,32];return m}
function genC1(){const m=newMap(4),w=34,h=30;seed=1400;ex(m,'n',16);ex(m,'w',12);
 paint('s',16,0,4,14);paint('s',0,12,12,4);paint('s',8,12,18,8);paint('s',2,7,30,3);paint('s',2,19,30,2);paint('s',16,12,4,16);
 ringWall(m,0,true);[[4,3],[10,3],[21,3],[27,3]].forEach(([x,y],i)=>hs(x,y,5,i));[[4,22],[10,22],[22,22],[27,22]].forEach(([x,y],i)=>hs(x,y,5,i+2));
 obj(spr('fo',fountain),15,14,3,2);lamps([[15,9],[19,9],[14,17],[19,17],[2,11],[2,16]]);
 obj(spr('st1',()=>stall('#6e2226','#c8baa0')),24,14,2,1);obj(spr('st2',()=>stall('#2a425e','#c8baa0')),8,17,2,1);obj(spr('cr',crates),26,18,2,1);obj(spr('bar',barrel),6,12,1,1);
 [[2,25],[30,25],[14,25],[18,26],[2,3]].forEach(([x,y])=>obj(PICK(),x,y,2,2));
 townNpcs(m,ZONES[4],{supply:[23,19],quest:[12,17],shop:[21,17],smith:[9,11],guard:[14,9],tp:[13,13],inn:[22,13]});m.spawn=[17,18];return m}
function genC2(){const m=newMap(8),w=44,h=38;seed=1800;ex(m,'w',18);ex(m,'e',18);
 paint('s',19,7,6,31);paint('s',0,18,44,4);paint('s',12,16,20,8);paint('s',2,13,40,2);paint('s',2,30,40,2);
 ringWall(m,0,true);obj(spr('cas',castle),14,2,16,3).castle=1;
 [[4,9],[10,9],[29,9],[35,9]].forEach(([x,y],i)=>hs(x,y,5,i));[[4,24],[10,24],[29,24],[35,24]].forEach(([x,y],i)=>hs(x,y,5,i+1));[[4,33],[10,33],[29,33],[35,33]].forEach(([x,y],i)=>{if(y+4<=h-1)hs(x,y,5,i+3)});
 obj(spr('fo',fountain),20,19,3,2);obj(spr('fo',fountain),20,25,3,2);lamps([[18,8],[25,8],[18,16],[25,16],[18,23],[25,23],[11,17],[32,17],[11,22],[32,22]]);
 obj(spr('st1',()=>stall('#6e2226','#c8baa0')),14,22,2,1);obj(spr('st2',()=>stall('#2a4e42','#c8baa0')),28,22,2,1);obj(spr('cr',crates),27,15,2,1);obj(spr('bar',barrel),15,15,1,1);
 townNpcs(m,ZONES[8],{supply:[28,18],quest:[18,15],shop:[26,16],smith:[16,23],guard:[21,8],tp:[27,26],inn:[17,26]});m.spawn=[21,17];return m}
function genPort(){const m=newMap(10),w=36,h=28;seed=2200;ex(m,'w',10);
 paint('w',24,0,12,28);paint('s',0,9,24,4);paint('s',8,9,5,19);paint('b',2,13,22,15);paint('s',0,0,24,9);paint('s',14,9,10,10);
 for(const y of[5,14,21])paint('b',22,y,10,3);
 ringWall(m,0,false);[[3,2],[9,2],[15,2]].forEach(([x,y],i)=>hs(x,y,5,i+1));
 obj(spr('sh',ship),30,8,5,2,1);obj(spr('sh',ship),30,17,5,2,1);
 lamps([[22,4],[22,13],[22,20],[7,10],[12,10],[20,10]]);obj(spr('cr',crates),19,22,2,1);obj(spr('cr',crates),16,23,2,1);obj(spr('bar',barrel),18,20,1,1);obj(spr('bar',barrel),14,24,1,1);obj(spr('cr',crates),24,15,2,1,1);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ground[y][x]==='w')solid[y][x]=1;
 townNpcs(m,ZONES[10],{supply:[16,18],quest:[10,11],shop:[14,16],smith:[6,18],guard:[4,10],tp:[12,20],inn:[17,6],ship:[30,15]});m.spawn=[12,11];m.dock=[28,15];return m}
function genC3(){const m=newMap(11),w=32,h=30;seed=2500;ex(m,'s',14);
 paint('w',0,0,w,h);const blob=(cx,cy,rx,ry)=>{for(let j=0;j<h;j++)for(let i=0;i<w;i++){const a=(i-cx)/rx,b=(j-cy)/ry;if(a*a+b*b<=1+(noise(i/2,j/2)-.5)*.5)ground[j][i]='g'}};
 blob(15,13,12,10);paint('g',14,20,4,10);paint('s',12,12,8,6);paint('s',15,17,3,13);
 for(let j=0;j<h;j++)for(let i=0;i<w;i++)if(ground[j][i]==='g'){const wn=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]].some(([a,b])=>(ground[j+b]||[])[i+a]==='w');if(wn)ground[j][i]='d'}
 paint('b',22,13,8,3);[[4,6],[10,3],[17,4],[22,7]].forEach(([x,y],i)=>hs(x,y,4,i+2));
 [[6,13],[7,17],[21,18],[9,20],[24,10]].forEach(([x,y])=>{if(ground[y][x]!=='w')obj(spr('pa',palm),x,y,1,1)});obj(spr('sh',ship),26,10,5,2,1);
 lamps([[11,11],[20,11],[11,18],[20,18]]);obj(spr('cr',crates),9,15,2,1);obj(spr('bar',barrel),22,17,1,1);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ground[y][x]==='w')solid[y][x]=1;
 townNpcs(m,ZONES[11],{supply:[20,16],pvp:[12,16],quest:[13,14],shop:[18,14],smith:[9,12],guard:[15,19],tp:[16,10],inn:[18,7],ship:[28,14]});m.spawn=[15,13];m.dock=[25,14];return m}
const GEN={0:genVillage,4:genC1,8:genC2,10:genPort,11:genC3};
function buildMap(z){if(MAPS[z])return MAPS[z];const prev=CUR;let m=null;
 if(GEN[z])m=GEN[z]();else for(let a=0;a<12&&!m;a++)m=genWild(z,a);
 if(!m)throw new Error('map '+z);
 seed=500+z;m.base=makeBase(m,ZONES[z].biome);m.mini=makeMini(m);MAPS[z]=m;
 if(prev)useMap(prev);return m}
function useMap(m){CUR=m;MW=m.w;MH=m.h;solid=m.solid;ground=m.ground;objs=m.objs;return m}
/* ===== ЗАТОЧКА И ОБЪЁМНЫЕ ЭФФЕКТЫ ОРУЖИЯ ===== */
const MAXUP=12;
const UP_CHANCE=[100,100,100,90,80,70,60,50,45,40,35,30]; /* шанс перейти с +n на +n+1 */
const UP_COST=[100,200,300,400,500,1000,2000]; /* цена попытки по грейду: серый, зелёный, синий, фиол, голд, мифик, S */
const SCROLL_RANGES=['1–9 ур.','10–16 ур.','17–25 ур.','26–33 ур.','34–39 ур.','40–44 ур.','45+ ур. (рейд)'];
const SCROLL_NAME=['Серый свиток','Зелёный свиток','Синий свиток','Фиолетовый свиток','Золотой свиток','Мифический свиток','Свиток S-ранга'];
const scrollRankForBoss=w=>w.raid||w.lv>=45?6:w.lv>=40?5:w.lv>=34?4:w.lv>=26?3:w.lv>=17?2:w.lv>=10?1:0;
const upCost=id=>UP_COST[ITEMS[id]?.r??0]??100;
const upAtk=(id,n)=>Math.round(ITEMS[id].atk*(1+.08*n))+n*2;
/* цвет свечения в стиле Lineage 2: серебро-лёд (+1..+6) → насыщенный кобальт (+7..+9) → индиго-фиолет (+10..+11) → пылающий алый (+12) */
const GLOW=[
 '',
 '#d8e6f4','#c4dcf6','#a8cdfb',
 '#82b6ff','#5fa0ff','#3f8bff',
 '#226eff','#1654ff','#3c44ff',
 '#7834ff','#bf28ff','#ff1f2d'
];
const GLOW_OUT=[
 '',
 '#9cbcd8','#7faedf','#629af2',
 '#3f84f0','#246de8','#1658e0',
 '#0a46e8','#0830df','#2228ea',
 '#4b1ce0','#8d14db','#c40812'
];
const GLOW_CORE=[
 '',
 '#ffffff','#f2f8ff','#eaf4ff',
 '#e2f2ff','#d8ecff','#d4e8ff',
 '#d8e8ff','#e2ecff','#e8e6ff',
 '#f0e2ff','#ffdcfb','#ffe4cc'
];
/* ранг S: более яркая и насыщенная градация с тем же максимумом +12 */
const GLOWS=[
 '',
 '#e6f0ff','#cde2ff','#accfff',
 '#78b4ff','#4f94ff','#2b78ff',
 '#1b5aff','#3b46ff','#7532ff',
 '#b424ff','#e61e8c','#ff101e'
];
const GLOWS_OUT=[
 '',
 '#a0c4f0','#7aaef0','#5592ea',
 '#2d74e8','#1656e0','#0c42d8',
 '#0830d6','#2022de','#4e16d8',
 '#860cd0','#b00c58','#b8040e'
];
const GLOWS_CORE=[
 '',
 '#ffffff','#f4f9ff','#edf5ff',
 '#e4f2ff','#dceeff','#e0f0ff',
 '#e6efff','#eeeaff','#f6e4ff',
 '#ffe0f8','#ffe0ec','#fff0c4'
];
const glowPal=sp=>sp?GLOWS:GLOW;
const glowOut=sp=>sp?GLOWS_OUT:GLOW_OUT;
const glowCore=sp=>sp?GLOWS_CORE:GLOW_CORE;
/* клинок в локальных координатах оружия: начало, конец, полуширина */
const SPAN={s_sword:[5,62,9],s_blade:[5,64,7],s_dag:[4,28,5],s_axe:[6,44,21],s_hammer:[8,50,14],s_staff:[10,82,16],s_totem:[10,82,16],s_wand:[14,58,12],s_bow:[-47,47,13]};
function bladeSpan(it){const r=it.r;if(it.dz&&SPAN[it.dz.k]){const q=SPAN[it.dz.k],S=it.dz.S||1;return[q[0]*S,q[1]*S,q[2]*S]}switch(it.fam){
 case'sword':return[5,(25+r*1.4),4];case'axe':return[10,(24+r*2),9];case'hammer':return[15,(30+r*1.6),8];
 case'dagger':return[4,(15+r*1.3),3];case'wand':return[8,(23+r),5];case'staff':return[20,(53+r*1.5),6];case'totem':return[20,(53+r*1.3),7];
 default:return[-(17+r*1.6),(17+r*1.6),5]}}
const glowCache=new WeakMap();
function glowOf(mask,n,sp){const GL=glowPal(sp),GO=glowOut(sp);let m=glowCache.get(mask);if(!m)glowCache.set(mask,m={});const key=sp?'s'+n:n;if(m[key])return m[key];
 const pad=22,mw=mask.width,mh=mask.height,c=cv(mw+pad*2,mh+pad*2),g=c.getContext('2d'),tint=cv(mw,mh),q=tint.getContext('2d'),tintOut=cv(mw,mh),qo=tintOut.getContext('2d');
 q.drawImage(mask,0,0);q.globalCompositeOperation='source-in';q.fillStyle=GL[n];q.fillRect(0,0,mw,mh);
 qo.drawImage(mask,0,0);qo.globalCompositeOperation='source-in';qo.fillStyle=GO[n];qo.fillRect(0,0,mw,mh);
 /* многослойный мягкий ореол: глубокий внешний цвет + насыщенный средний + резкий светлый кант */
 g.shadowOffsetX=1000;
 g.shadowColor=GO[n];
 for(const blur of n<4?[6]:n<7?[10,5]:n<10?[15,9,4]:[20,13,7,3]){g.shadowBlur=blur;g.drawImage(tintOut,pad-1000,pad)}
 g.shadowColor=GL[n];
 for(const blur of n<4?[3]:n<7?[6,2.5]:n<10?[9,4.5]:[12,6,2.5]){g.shadowBlur=blur;g.drawImage(tint,pad-1000,pad)}
 return m[key]={halo:c,tint,pad}}
/* g уже переведён в координаты кадра спрайта; front: false за персонажем, true поверх */
function weaponFx(g,fr,n,t,front){if(!n||!fr.wp||!fr.wp.length)return;
 const fp=fr.pad||0,sp=fr.wp[0].it.r===6,gl=glowOf(fr.halo,n,sp),vis=glowOf(fr.vis,n,sp),col=glowPal(sp)[n],out=glowOut(sp)[n],core=glowCore(sp)[n],pulse=.5+.5*Math.sin(t*(2.4+n*.32));
 const isRed=n>=12,isViolet=n>=10&&n<12,flameCol=isRed?'#ff5a1f':isViolet?'#e058ff':col;
 g.save();g.globalCompositeOperation='lighter';
 if(!front){
  g.globalAlpha=Math.min(1,.38+n*.052+pulse*.16);
  g.drawImage(gl.halo,-gl.pad-fp,-gl.pad-fp);
  if(n>=7){g.globalAlpha=Math.min(.9,.18+(n-6)*.09+pulse*.2);g.drawImage(gl.halo,-gl.pad-fp,-gl.pad-fp)}
  if(n>=10){g.globalAlpha=.28+pulse*.26;g.drawImage(gl.halo,-gl.pad-fp,-gl.pad-fp)}
 }else{
  g.globalAlpha=.14+n*.032+pulse*.14;
  g.drawImage(vis.tint,-fp,-fp);
  if(n>=9){g.globalAlpha=.1+pulse*.14;g.drawImage(gl.halo,-gl.pad-fp,-gl.pad-fp)}
 }
 const dot=(x,y,s,c,a)=>{g.globalAlpha=Math.max(0,Math.min(1,a));g.fillStyle=c;g.fillRect(x-s/2,y-s/2,s,s)};
 const orb=(x,y,r,c,a)=>{g.globalAlpha=Math.max(0,Math.min(1,a));const gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,c);gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.beginPath();g.arc(x,y,r,0,7);g.fill()};
 for(const w of fr.wp){
  const[u0,u1,half]=w.span||bladeSpan(w.it),s=Math.sin(w.ang),c=Math.cos(w.ang),L=u1-u0;
  const at=(u,v)=>[w.x+u*1.08*s+v*c,w.y-u*1.08*c+v*s];
  /* раскалённая сердцевина вдоль всего клинка (как на +7..+19 в Lineage 2) */
  if(front&&n>=4){
   const [x0,y0]=at(u0+L*.04,0),[x1,y1]=at(u1,0);
   g.lineCap='round';
   g.globalAlpha=.22+n*.04+pulse*.14;
   g.strokeStyle=out;g.lineWidth=Math.max(2.2,half*(n>=10?1.35:n>=7?1.05:.7));
   g.beginPath();g.moveTo(x0,y0);g.lineTo(x1,y1);g.stroke();
   g.globalAlpha=.38+n*.045+pulse*.18;
   g.strokeStyle=col;g.lineWidth=Math.max(1.4,half*(n>=10?.75:.5));
   g.beginPath();g.moveTo(x0,y0);g.lineTo(x1,y1);g.stroke();
   g.globalAlpha=.48+n*.04+pulse*.2;
   g.strokeStyle=core;g.lineWidth=Math.max(.8,n>=10?1.8:1.15);
   g.beginPath();g.moveTo(x0,y0);g.lineTo(x1,y1);g.stroke();
  }
  /* языки энергетического пламени / ауры вдоль лезвия */
  const wisps=n>=12?18:n>=10?13:n>=7?9:n>=4?5:0;
  for(let i=0;i<wisps;i++){
   const cyc=(t*(1.05+(i%4)*.28)+i*.317)%1,u=u0+L*(.05+.9*cyc),side=(i%2?1:-1),z=Math.sin(i*1.9+t*3.2);
   if((z>0)!==front)continue;
   const spread=(half*.55+(n>=10?5.5:n>=7?3.8:2.2))*(.5+.5*Math.sin(cyc*3.14));
   const sway=Math.sin(t*5.5+i*2.1)*(n>=10?3.4:2),rad=(n>=12?5.6:n>=10?4.6:n>=7?3.8:2.8)*Math.sin(cyc*3.14)+1.2;
   const [x,y]=at(u,side*(spread*.7+Math.abs(sway)*.4));
   orb(x,y-cyc*(n>=10?7:4),rad,i%3===0?flameCol:col,(.34+n*.03)*Math.sin(cyc*3.14));
   if(n>=10&&i%3===0)orb(x,y-cyc*5,rad*.46,core,.42*Math.sin(cyc*3.14));
  }
  /* 3D-спирали: точка обходит клинок по кругу, глубина z решает, спереди она или сзади */
  const helix=n>=11?3:n>=7?2:n>=4?1:0;
  for(let h=0;h<helix;h++)for(let i=0;i<10;i++){
   const ph=t*(3.2+n*.2)+h*6.283/helix-i*.32,z=Math.sin(ph);if((z>0)!==front)continue;
   const u=u0+L*(.5+.5*Math.sin(t*1.35+h*2.1-i*.09)),rad=half+3.8+(n>=10?2.6:0),[x,y]=at(u+z*3.5,Math.cos(ph)*rad);
   const size=(3+z*1.3)*(1-i/12);dot(x,y,size,i?col:core,(.7+z*.3)*(1-i/11))
  }
  /* объёмные кольца, бегущие вдоль клинка */
  const rings=n>=12?3:n>=10?2:n>=8?1:0;
  for(let k=0;k<rings;k++){
   const p=(t*.6+k/rings)%1,u=u0+L*p,rad=half+5+2.5*Math.sin(p*3.14);
   for(let i=0;i<24;i++){const a=i/24*6.283+t*2.4,z=Math.sin(a);if((z>0)!==front)continue;const[x,y]=at(u+z*rad*.38,Math.cos(a)*rad);dot(x,y,1.5+z*.7,i%6?col:core,(.58+z*.4)*Math.sin(p*3.14))}
  }
  if(!front)continue;
  /* скользящий блик по лезвию */
  if(n>=3){const p=(t*.95)%1.6;if(p<1){const[x,y]=at(u0+L*p,0);orb(x,y,6+n*.35,col,.42);dot(x,y,4,core,.82)}}
  /* поднимающиеся искры / угли */
  for(let i=0;i<Math.max(0,n-3)*2;i++){
   const p=(t*(.55+(i%3)*.19)+i*.618)%1,[x,y]=at(u0+L*((i*.377)%1),Math.sin(i*5+t*2.4)*half*1.5);
   dot(x,y-p*(n>=10?20:15),2.4*(1-p)+.6,i%3===0?core:i%2?flameCol:col,1-p)
  }
  /* молнии и энергетические разряды с +8, усиливаются на +10..+12 */
  if(n>=8){
   const bolts=n>=12?4:n>=10?3:1;
   for(let k=0;k<bolts;k++){
    const seed=Math.floor(t*(n>=11?13:9))+k*7,rnd2=i=>{const v=Math.sin(seed*12.9+i*78.2)*43758.5;return v-Math.floor(v)};
    if(rnd2(9)<(n>=11?.24:.48))continue;
    const a=u0+L*rnd2(0)*.52,pts=[at(a,0)];
    for(let i=1;i<=5;i++)pts.push(at(a+i*L*.095,(rnd2(i)-.5)*half*(n>=11?5.6:4.2)));
    g.strokeStyle=flameCol;g.lineWidth=n>=12?2.2:1.6;g.globalAlpha=.55;
    g.beginPath();g.moveTo(...pts[0]);for(let i=1;i<pts.length;i++)g.lineTo(...pts[i]);g.stroke();
    g.strokeStyle=core;g.lineWidth=.9;g.globalAlpha=.96;
    g.beginPath();g.moveTo(...pts[0]);for(let i=1;i<pts.length;i++)g.lineTo(...pts[i]);g.stroke();
   }
  }
  /* сияющая звезда на острие с +10 (взрывная алая на +12) */
  if(n>=10){
   const[x,y]=at(u1+1,0),R=(n>=12?10:n>=11?8:6)+pulse*(n>=12?6:4);
   orb(x,y,R*1.15,flameCol,n>=12?.55:.38);
   for(let k=0;k<4;k++){const a=t*.9+k*1.571;for(let i=1;i<R;i+=1.5)dot(x+Math.cos(a)*i,y+Math.sin(a)*i,1.8*(1-i/R)+.5,core,1-i/R)}
   dot(x,y,n>=12?5:3.8,'#ffffff',1)
  }
 }
 g.restore()}
/* рунный круг под ногами на +10..+12 в цвете заточки */
function upCircle(g,x,y,n,t,sp){if(n<10)return;const col=glowPal(sp)[n],core=glowCore(sp)[n];g.save();g.globalCompositeOperation='lighter';g.strokeStyle=col;g.lineWidth=n>=12?1.2:.9;
 g.globalAlpha=.62;g.beginPath();g.ellipse(x,y,15,6,0,0,7);g.stroke();if(n>=11){g.globalAlpha=.42;g.beginPath();g.ellipse(x,y,18.5,7.4,0,0,7);g.stroke()}
 if(n>=12){g.strokeStyle='#ff6a2c';g.lineWidth=.7;g.globalAlpha=.5;g.beginPath();g.ellipse(x,y,21.5,8.6,0,0,7);g.stroke();
  for(let i=0;i<10;i++){const a=t*1.1+i*.628;g.globalAlpha=.65+.35*Math.sin(t*3.5+i);g.fillStyle=i%2?core:'#ff6030';g.fillRect(x+Math.cos(a)*18-1,y+Math.sin(a)*7.2-1,2,2)}}g.restore()}
/* ===== 3D / HDR ЭФФЕКТЫ УМЕНИЙ, АУРЫ И ТОТЕМЫ (см. vfxCore / vfxAuras / vfxSkills) ===== */
const VFX=createVfxSystem();
const vfx=(kind,o)=>VFX.spawn(kind,o);
const skillFx=(s,t,list)=>VFX.skillFx(s,t,list,P,S.cls);
const attackFx=(t,ranged)=>VFX.attackFx(t,ranged,P,S.cls);
const vfxHit=(x,y,c,crit)=>VFX.hitFx(x,y,c,crit);
const vfxUpdate=(dt)=>VFX.update(dt);
const shakeOff=()=>VFX.shakeOff();
let _shx=0,_shy=0;
const drawVfx=(front,t)=>VFX.draw(ctx,front,t,{P,clsKey:S.cls,skills:SKILLSET[S.cls]||[],totems,cam,Z,shx:_shx,shy:_shy,night:LIGHT.on?LIGHT.n:0,lite:LIGHT.lite});
const drawVfxPost=()=>VFX.drawPost(ctx,C.width,C.height);
const drawTotemBody=(o,t,front)=>VFX.drawTotemBody(ctx,o,t,front);
/* ===== ОКРУЖЕНИЕ: единый источник света, день и ночь, дымка, лучи, блики ===== */
const LIGHT={h:9,on:true,sv:0,clk:0};
try{const t=parseFloat(localStorage.getItem('alder_t'));if(t>=0&&t<24)LIGHT.h=t;if(localStorage.getItem('alder_fx')==='0')LIGHT.on=false}catch(e){}
const DAYLEN=720; /* сутки в игре = 12 минут */
/* цвет освещения по часам: умножается на картинку мира */
const KF=[[0,[68,84,142]],[4.5,[82,98,154]],[5.6,[188,136,142]],[7,[248,208,170]],[9,[250,244,234]],[12,[255,252,248]],[15,[248,242,228]],[17.4,[246,196,152]],[19,[208,128,122]],[20.6,[98,108,162]],[22,[68,84,142]],[24,[68,84,142]]];
function kfAt(h){for(let i=1;i<KF.length;i++)if(h<=KF[i][0]){const a=KF[i-1],b=KF[i],t=(h-a[0])/(b[0]-a[0]);return a[1].map((v,j)=>v+(b[1][j]-v)*t)}return KF[KF.length-1][1]}
const sstep=(a,b,x)=>{x=Math.min(1,Math.max(0,(x-a)/(b-a)));return x*x*(3-2*x)};
const BIO={village:{fog:.32,ray:1.0,hz:[208,220,236]},meadow:{fog:.35,ray:.9,hz:[206,216,222]},pine:{fog:.62,ray:1.2,hz:[196,212,216]},autumn:{fog:.4,ray:1.05,hz:[234,208,176]},city:{fog:.28,ray:.75,hz:[196,204,220]},heath:{fog:.58,ray:.8,hz:[212,202,228]},
 swamp:{fog:1,ray:.7,hz:[172,204,182]},rock:{fog:.45,ray:.7,hz:[196,202,216]},capital:{fog:.26,ray:.8,hz:[192,200,218]},coast:{fog:.35,ray:.9,hz:[204,220,228]},dune:{fog:.2,ray:1,hz:[240,218,180]},port:{fog:.42,ray:.85,hz:[192,208,224]},isle:{fog:.4,ray:.95,hz:[198,216,226]},volcano:{fog:.55,ray:.3,hz:[214,150,120]},lair:{fog:.65,ray:.2,hz:[150,132,168]},seacave:{fog:.7,ray:.95,hz:[96,196,220]},sealair:{fog:.75,ray:1.1,hz:[76,204,232]}};
const LIVE=['meadow','pine','autumn','swamp','village','heath','isle'];
function lightCalc(){const h=LIGHT.h,f=Math.min(1,Math.max(0,(h-6)/12)),el=(h>=6&&h<=18)?Math.sin(f*Math.PI):0,n=1-sstep(0,.28,el),edge=Math.exp(-Math.pow((el-.2)/.2,2))*(el>0?1:0);
 LIGHT.f=f;LIGHT.el=el;LIGHT.n=n;LIGHT.edge=edge;LIGHT.amb=kfAt(h);
 LIGHT.vx=(1-2*f)*(1-n)+.45*n;LIGHT.vy=.5;LIGHT.len=n>.6?.9:Math.min(2.1,.2+1.9*(1-el));LIGHT.sha=(.46*(.5+.5*el))*(1-n)+.15*n}
lightCalc();
LIGHT.ema=16;LIGHT.slow=0;LIGHT.lite=false;
function lightTick(dt){LIGHT.ema+=(dt*1000-LIGHT.ema)*.05;if(!LIGHT.lite){if(LIGHT.ema>30){LIGHT.slow+=dt;if(LIGHT.slow>3)LIGHT.lite=true}else LIGHT.slow=0}LIGHT.h=(LIGHT.h+dt*24/DAYLEN)%24;lightCalc();LIGHT.sv+=dt;
 if(LIGHT.sv>3){LIGHT.sv=0;try{localStorage.setItem('alder_t',LIGHT.h.toFixed(3))}catch(e){}}
 LIGHT.clk-=dt;if(LIGHT.clk<=0){LIGHT.clk=1;const e=document.getElementById('clock');
  if(e){const hh=Math.floor(LIGHT.h),mm=Math.floor((LIGHT.h-hh)*60);e.textContent=(LIGHT.n>.5?'☾ ':'☀ ')+String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0');e.hidden=!LIGHT.on}}}
/* предпросчитанные спрайты теней, контактного AO, свечений, 3D-сундука, луча и HP-полос (ноль аллокаций градиентов за кадр) */
const _mkRad=(sz,stops)=>{const c=cv(sz,sz),g=c.getContext('2d'),h=sz/2,r=g.createRadialGradient(h,h,0,h,h,h);for(const[t,col]of stops)r.addColorStop(t,col);g.fillStyle=r;g.fillRect(0,0,sz,sz);return c};
const SH_SPR=_mkRad(64,[[0,'rgba(12,14,28,1)'],[.52,'rgba(12,14,28,.46)'],[1,'rgba(12,14,28,0)']]);
const AO_SPR=_mkRad(64,[[0,'rgba(8,10,22,1)'],[1,'rgba(8,10,22,0)']]);
const _glowCache={};
const glowSpr=col=>_glowCache[col]||(_glowCache[col]=_mkRad(64,[[0,'#ffffff'],[.36,col],[1,'rgba(0,0,0,0)']]));
const BEAM_SPR=(()=>{const c=cv(16,64),g=c.getContext('2d'),bg=g.createLinearGradient(0,64,0,0);bg.addColorStop(0,'rgba(255,74,44,.52)');bg.addColorStop(.5,'rgba(255,202,96,.24)');bg.addColorStop(1,'rgba(255,90,40,0)');g.fillStyle=bg;g.fillRect(0,0,16,64);return c})();
const CHEST_SPR=(()=>{const S=4,c=cv(16*S,16*S),g=c.getContext('2d');g.scale(S,S);g.translate(8,14);
 const bg=g.createLinearGradient(-6,-8,6,0);bg.addColorStop(0,'#a26c3a');bg.addColorStop(.5,'#754822');bg.addColorStop(1,'#3e2412');g.fillStyle=bg;g.beginPath();g.roundRect(-6,-7,12,6.5,1.4);g.fill();
 const lg=g.createLinearGradient(0,-11.5,0,-6.5);lg.addColorStop(0,'#d09a5e');lg.addColorStop(.5,'#9a6432');lg.addColorStop(1,'#58361a');g.fillStyle=lg;g.beginPath();g.roundRect(-6.3,-11,12.6,4.8,[3,3,1,1]);g.fill();
 g.fillStyle='#d8ae4e';g.fillRect(-4.2,-10.8,1.5,10.2);g.fillRect(2.7,-10.8,1.5,10.2);g.fillRect(-6.3,-6.8,12.6,1.1);
 g.fillStyle='#ffe896';g.beginPath();g.roundRect(-1.6,-7.8,3.2,3.4,.8);g.fill();g.fillStyle='#4a2c0c';g.fillRect(-.5,-6.5,1,1.3);return c})();
const _mkBar=(a,b,c)=>{const cv0=cv(64,4),g=cv0.getContext('2d'),hg=g.createLinearGradient(0,0,64,0);hg.addColorStop(0,a);hg.addColorStop(.5,b);hg.addColorStop(1,c);g.fillStyle=hg;g.fillRect(0,0,64,4);return cv0};
const HP_MOB_SPR=_mkBar('#b22a24','#e24c3a','#ff8c64'),HP_RAID_SPR=_mkBar('#1ea0d8','#52e4ff','#b8ffff');
const lightSpr={};
function fogSpr(c){const k=c.join();if(lightSpr[k])return lightSpr[k];return lightSpr[k]=_mkRad(128,[[0,`rgba(${c},1)`],[.5,`rgba(${c},.45)`],[1,`rgba(${c},0)`]])}
const FOG_CL=fogSpr([12,18,36]),FOG_LAVA=fogSpr([255,140,50]),FOG_LAVA_GL=fogSpr([255,198,92]),FOG_GL_DAY=fogSpr([255,250,230]),FOG_GL_NGT=fogSpr([208,228,255]),FOG_GL_LV=fogSpr([255,220,120]),FOG_LMP=fogSpr([255,196,98]),FOG_BUB=fogSpr([92,238,255]),FOG_BUB_C=fogSpr([232,255,255]),FOG_FF=fogSpr([216,255,112]),FOG_FF_C=fogSpr([255,255,220]),FOG_DUST=fogSpr([255,244,200]),FOG_QST=fogSpr([255,212,72]);
/* двухслойные 2.5D-тени через кэш-спрайты: плотное контактное AO + мягкая направленная тень */
function sunShadow(x,y,r){const prevA=ctx.globalAlpha;
 const L=LIGHT.on?LIGHT.len:.6,sx=LIGHT.on?x+r*(.26+LIGHT.vx*.38):x+r*.12,sy=LIGHT.on?y+r*.08:y+1,rx=r*(LIGHT.on?1.08+L*.22:1.08),ry=rx*.34;
 const a1=LIGHT.on?clamp(.34+.1*LIGHT.el,.24,.44):.32,ang=LIGHT.on?LIGHT.vx*.14:0;
 ctx.globalAlpha=prevA*a1;
 if(Math.abs(ang)>.01){ctx.save();ctx.translate(sx,sy);ctx.rotate(ang);ctx.drawImage(SH_SPR,-rx,-ry,rx*2,ry*2);ctx.restore()}
 else ctx.drawImage(SH_SPR,sx-rx,sy-ry,rx*2,ry*2);
 const cr=r*.68,cry=cr*.38;ctx.globalAlpha=prevA*.46;ctx.drawImage(AO_SPR,x-cr,y+.5-cry,cr*2,cry*2);ctx.globalAlpha=prevA}
function castShadow(bx,by,w,h){if(!LIGHT.on)return;const prevA=ctx.globalAlpha;
 const L=Math.min(h,54)*(.26+LIGHT.len*.22),ox=LIGHT.vx*L*.95+L*.25,oy=L*.26+2;
 const rx=w*.42+L*.38,ry=w*.15+L*.16+2,ang=Math.atan2(oy,ox)*.25;
 const cx=bx+ox*.55,cy=by+oy*.42,sa=clamp(.34*(1-LIGHT.n*.42),.18,.38);
 ctx.globalAlpha=prevA*sa;
 if(Math.abs(ang)>.01){ctx.save();ctx.translate(cx,cy);ctx.rotate(ang);ctx.drawImage(SH_SPR,-rx,-ry,rx*2,ry*2);ctx.restore()}
 else ctx.drawImage(SH_SPR,cx-rx,cy-ry,rx*2,ry*2);
 const cr=Math.min(w*.46,24),cry=cr*.34;ctx.globalAlpha=prevA*.34;ctx.drawImage(AO_SPR,bx-cr,by+1-cry,cr*2,cry*2);ctx.globalAlpha=prevA}
/* мягкие блики на воде и лаве (в мировых координатах, без аллокаций градиентов) */
function drawGlints(t){if(!LIGHT.on)return;const day=1-LIGHT.n,moon=LIGHT.n>.5?LIGHT.n*.8:0,pw=Math.max(day*(.4+LIGHT.el*.6),moon),prevA=ctx.globalAlpha;
 const wSp=day>.5?FOG_GL_DAY:FOG_GL_NGT;
 const y0=Math.max(0,cam.y/T|0),y1=Math.min(MH-1,(cam.y+H)/T|0),x0=Math.max(0,cam.x/T|0),x1=Math.min(MW-1,(cam.x+W)/T|0);
 for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const g=ground[y][x];if(g!=='w'&&g!=='l')continue;
  const hs=(x*7349+y*5413)%97;if(hs%3)continue;const ph=((t*(.5+(hs%5)*.1)+hs/97)%1);if(ph>.26)continue;const a=Math.sin(ph/.26*Math.PI)*(g==='l'?.78:pw*.72);if(a<.05)continue;
  const px=x*T+3+hs%9,py=y*T+3+(hs*3)%9;ctx.globalAlpha=prevA*a;ctx.drawImage(g==='l'?FOG_GL_LV:wSp,px-5.5,py-2.4,11,4.8)}
 ctx.globalAlpha=prevA}
let LC=null,lcT=-9,lcK='';
const LS=4;
function lightLayers(t,Cw,Ch,bi){const L=LIGHT,n=L.n,el=L.el,w=Math.ceil(Cw/LS),h=Math.ceil(Ch/LS),key=w+'x'+h+(L.lite?'l':'');
 if(!LC||lcK!==key){lcK=key;LC={m:cv(w,h),a:cv(w,h)};lcT=-9}
 if(t-lcT<.33)return;lcT=t;const mix2=(a,b,k)=>a.map((v,i)=>v+(b[i]-v)*k);
 /* множитель: мягкий цвет + лёгкая виньетка */
 let g=LC.m.getContext('2d');g.globalCompositeOperation='source-over';g.globalAlpha=1;g.fillStyle=`rgb(${L.amb.map(Math.round)})`;g.fillRect(0,0,w,h);
 const r=g.createRadialGradient(w/2,h/2,Math.min(w,h)*.38,w/2,h/2,Math.hypot(w,h)*.58),va=(.5+.4*n);r.addColorStop(0,'rgba(0,0,0,0)');r.addColorStop(1,`rgba(18,16,28,${(.32*va).toFixed(3)})`);g.fillStyle=r;g.fillRect(0,0,w,h);
 /* добавка: атмосферная дымка сверху, солнце, лучи */
 g=LC.a.getContext('2d');g.clearRect(0,0,w,h);g.globalCompositeOperation='source-over';
 const warm=mix2([255,250,225],[255,190,120],Math.min(1,L.edge*1.2)),sunX=(-.1+1.2*L.f)*w,hz=bi.hz||[232,238,242],hc=mix2(hz,[255,214,170],L.edge*.7);
 const hg=g.createLinearGradient(0,0,0,h*.5);hg.addColorStop(0,`rgba(${hc.map(Math.round)},${(.34*(1-n*.85)).toFixed(3)})`);hg.addColorStop(1,`rgba(${hc.map(Math.round)},0)`);g.fillStyle=hg;g.fillRect(0,0,w,h*.5);
 if(L.lite)return;
 if(el>.02){const q=g.createRadialGradient(sunX,-.05*h,0,sunX,-.05*h,w*.95);q.addColorStop(0,`rgba(${warm.map(Math.round)},${(.2*el+.12*L.edge).toFixed(3)})`);q.addColorStop(1,`rgba(${warm.map(Math.round)},0)`);g.fillStyle=q;g.fillRect(0,0,w,h)}
 const ra=(.8*L.edge+.42*el)*(1-n)*bi.ray,nr=n>.5?.05*(n-.5)*2:0,rs=ra+nr;
 if(rs>.01){const col=nr>ra?[170,196,255]:warm,sx=nr>ra?.72*w:sunX,slant=(.5*w-sx)*.8;
  for(let i=0;i<6;i++){const x0=sx+(i-3)*w*.19+Math.sin(t*.15+i)*2,wd=w*(.05+.045*((i*37)%3)/3),w2=wd*2.3,y2=h*.9,a=rs*.55*(.62+.38*Math.sin(t*.42+i*1.9))*(i%2?.72:1);
   const q=g.createLinearGradient(x0,0,x0+slant,y2);q.addColorStop(0,`rgba(${col.map(Math.round)},${a.toFixed(3)})`);q.addColorStop(.7,`rgba(${col.map(Math.round)},${(a*.35).toFixed(3)})`);q.addColorStop(1,`rgba(${col.map(Math.round)},0)`);
   g.fillStyle=q;g.beginPath();g.moveTo(x0-wd/2,-2);g.lineTo(x0+wd/2,-2);g.lineTo(x0+slant+w2/2,y2);g.lineTo(x0+slant-w2/2,y2);g.fill()}}}
let lant=null;
function drawLight(t){if(!LIGHT.on)return;const Cw=C.width,Ch=C.height,zn=ZONES[S.zone],bi=BIO[zn&&zn.biome]||BIO.meadow,L=LIGHT,n=L.n,el=L.el;
 ctx.setTransform(1,0,0,1,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='medium';
 lightLayers(t,Cw,Ch,bi);
 const seaBio=/^sea/.test(zn&&zn.biome||''),live=LIVE.includes(zn&&zn.biome);
 /* 1. плывущие мягкие тени облаков (2 широких облака для плавного FPS) */
 if(!L.lite&&!seaBio&&zn&&zn.biome!=='lair'){
  ctx.globalCompositeOperation='multiply';const clA=.11*(1-n*.72);
  for(let i=0;i<2;i++){const R=(175+i*50)*Z,span=Cw+2.2*R,px=(((i*593+t*(10+i*3.5)*Z-cam.x*Z*.82)%span)+span)%span-R,py=(.22+i*.44)*Ch+Math.sin(t*.09+i*2)*24*Z;
   ctx.globalAlpha=clA;ctx.drawImage(FOG_CL,px-R,py-R*.48,R*2,R*.96)}}
 /* 2. клочья атмосферного тумана (дымка сверху запечена в LC.a) */
 if(!L.lite){const tf=.5+1.1*Math.max(0,1-Math.abs(L.h-6.5)/2.5)+.6*n,fa=Math.min(.22,.08*bi.fog*tf),fs=fogSpr(bi.hz||[232,238,242]);ctx.globalCompositeOperation='source-over';
  for(let i=0;i<4;i++){const R=(120+i*24)*Z,span=Cw+2*R,px=(((i*517+t*(5+i*1.3)*Z-cam.x*Z*(.5+.05*i))%span)+span)%span-R,py=(.15+((i*.37)%.72))*Ch+Math.sin(t*.12+i)*14*Z;ctx.globalAlpha=fa*(.7+.3*Math.sin(t*.2+i*2));ctx.drawImage(fs,px-R,py-R*.6,R*2,R*1.2)}}
 /* 3. цвет освещения + мягкая виньетка (кэш, 1/4 разрешения) */
 ctx.globalAlpha=1;ctx.globalCompositeOperation='multiply';ctx.drawImage(LC.m,0,0,Cw,Ch);
 /* 4. свечение, лучи, дымка сверху (кэш) */
 ctx.globalCompositeOperation='lighter';ctx.drawImage(LC.a,0,0,Cw,Ch);
 /* 5. фонарь героя ночью */
 if(n>.12){if(!lant)lant=_mkRad(128,[[0,'rgba(255,204,132,1)'],[.5,'rgba(255,164,82,.38)'],[1,'rgba(255,140,60,0)']]);
  const hx=(P.x-cam.x)*Z,hy=(P.y-cam.y-16)*Z,rd=(74+5*Math.sin(t*4.3))*Z;ctx.globalAlpha=.42*n;ctx.drawImage(lant,hx-rd,hy-rd,rd*2,rd*2)}
 if(!L.lite){let cnt=0;const Rl=34*Z,R=26*Z,la=.22+.62*n;
  for(const o of objs){const ok=o.img.k||1;if(o.lamp){const lx=(o.x+o.img.width/4/ok-cam.x)*Z,ly=(o.by-28-cam.y)*Z;if(lx<-Rl||lx>Cw+Rl||ly<-Rl||ly>Ch+Rl)continue;
    ctx.globalAlpha=la*(.88+.12*Math.sin(t*3.7+o.x));ctx.drawImage(FOG_LMP,lx-Rl,ly-Rl,Rl*2,Rl*2)}
   else if(o.castle){const cw=o.img.width/2/ok,cx0=o.x+cw/2,cy0=o.by-14;for(const dx of[-24,24]){const lx=(cx0+dx-cam.x)*Z,ly=(cy0-cam.y)*Z;
    ctx.globalAlpha=(.22+.52*n)*(.86+.14*Math.sin(t*5.1+dx));ctx.drawImage(FOG_LAVA,lx-R*1.1,ly-R*1.1,R*2.2,R*2.2)}}}
  const y0=Math.max(0,cam.y/T|0),y1=Math.min(MH-1,(cam.y+H)/T|0),x0=Math.max(0,cam.x/T|0),x1=Math.min(MW-1,(cam.x+W)/T|0);
  for(let y=y0;y<=y1&&cnt<12;y++)for(let x=x0;x<=x1&&cnt<12;x++)if(ground[y][x]==='l'&&(x+y)%3===0){cnt++;ctx.globalAlpha=.32+.12*Math.sin(t*2+x*3+y);ctx.drawImage(FOG_LAVA,(x*T+8-cam.x)*Z-R,(y*T+8-cam.y)*Z-R,R*2,R*2)}
  ctx.globalAlpha=1;
  /* 6. мягкие светящиеся пылинки, светлячки и биолюминесцентные пузырьки */
  const orb=(sp,x,y,r,al)=>{ctx.globalAlpha=al;ctx.drawImage(sp,x-r,y-r,r*2,r*2)};
  if(seaBio){for(let i=0;i<14;i++){const bx=(((i*137.5)+Math.sin(t*.7+i*1.7)*16*Z)%Cw+Cw)%Cw,by=((Ch-(((t*(12+i%5*4)*Z+i*83)%Ch)+Ch)%Ch)),bl=.38+.55*Math.sin(t*1.6+i*2.1),R2=(5+i%3*2.4)*Z;
   orb(FOG_BUB,bx,by,R2,.46*bl);orb(FOG_BUB_C,bx,by,R2*.34,.75*bl)}}
  else for(let i=0;i<12;i++){const x=((i*173.3+t*(4+i%5)*Z*.6)%Cw+Cw)%Cw,y=(((i*97.1)%1)*.8+.1)*Ch+Math.sin(t*.6+i)*18*Z,bl=.5+.5*Math.sin(t*(1.3+i%4*.4)+i);
   if(n>.5&&live&&i%2===0){const R2=6*Z;orb(FOG_FF,x,y,R2,.85*bl*n);orb(FOG_FF_C,x,y,R2*.28,.95*bl*n)}
   else if(el>.1){const R2=3.6*Z;orb(FOG_DUST,x,y,R2,.42*bl*el)}}}
 ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over'}
/* ===== ПЕРСОНАЖИ ===== */
const starter=cls=>{const C=CLASSES[cls],e={armor:C.armor[0]+'.0.1',legs:'legs.0.1',boots:'boots.0.1',weapon:C.weapon[0]+'.0.1',helm:C.helm[0]+'.0.1',cape:'cape.0.1',hands:'gloves.0.1'};if(C.shield)e.shield='shield.0.1';return e};
/* до 3 героев; у каждого свой класс, уровень, золото, вещи, умения и задания */
const FRESH=()=>({up:{},skin:0,hair:0,style:0,cls:null,name:'',eqs:{},sk:{},q:{},bags:{},gold:200,shards:0,scrolls:[0,0,0,0,0,0,0],stone:0,xpStone:0,xpBuff:0,sideUnlock:{},lvl:1,xp:0,zone:0,home:0,seen:[0],tp:[0],ship:0,side:null,v:10});
const KEY='alder2';let DB={slots:[null,null,null]},slot=-1;
try{const d=JSON.parse(localStorage.getItem(KEY));if(d&&Array.isArray(d.slots))DB.slots=[0,1,2].map(i=>d.slots[i]||null)}catch(e){}
function norm(s){if(!s||!CLASSES[s.cls])return null;const o=Object.assign(FRESH(),s);for(const k of['eqs','up','sk','q','bags','sideUnlock'])o[k]=o[k]||{};o.zone=ZONES[o.zone]?o.zone:0;o.lvl=Math.min(MAXLV,o.lvl);o.shards=Math.max(0,o.shards|0);o.scrolls=[0,1,2,3,4,5,6].map(r=>Math.max(0,(Array.isArray(o.scrolls)?o.scrolls[r]:0)|0));o.stone=Math.max(0,o.stone|0);o.xpStone=Math.max(0,o.xpStone|0);o.xpBuff=Math.max(0,Number(o.xpBuff)||0);o.side=(o.side==='hell'||o.side==='heaven')?o.side:null;
 if(!Array.isArray(o.seen))o.seen=[0];if(!Array.isArray(o.tp))o.tp=[0];if(!ZONES[o.home])o.home=0;
 for(const k in o.bags)o.bags[k]=o.bags[k].map(i=>ITEMS[i]&&!ITEMS[i].hidden?i:null);return o}
DB.slots=DB.slots.map(norm);
let S=FRESH();
const padBag=b=>{while(b.length<30||b.length%6)b.push(null);return b};
function setClass(k){const C=CLASSES[k];S.cls=k;S.dual=C.dual;S.two=C.two;
 const bg=S.bags[k]||(S.bags[k]=C.weapon.slice(1).map(f=>f+'.0.1'));padBag(bg);
 const e=S.eqs[k]||(S.eqs[k]=starter(k));
 for(const slot in e){const id=e[slot],v=ITEMS[id];if(!v||v.hidden||!usable(id,k)){delete e[slot]}else if(v.lvl>S.lvl){const j=bg.indexOf(null);if(j>=0){bg[j]=id;delete e[slot]}}}
 S.eq=e;const a=S.sk[k]||[1,0,0,0,0];while(a.length<6)a.push(0);S.sk[k]=a;S.ps=S.ps||{};S.ps[k]=S.ps[k]||[0,0];S.q[k]=S.q[k]||{i:0,n:0,on:0}}
setClass('barb');
const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(DB))}catch(e){}try{if(onlineHooks.onSave)onlineHooks.onSave(DB.slots)}catch(e){}};
const save=()=>{if(slot<0)return;DB.slots[slot]=S;persist()};
_on(window,'pagehide',save);
const cls=()=>CLASSES[S.cls],ranks=()=>S.sk[S.cls],points=()=>Math.max(0,S.lvl-ranks().reduce((a,b)=>a+b,0)-pRanks().reduce((a,b)=>a+b,0));
const pRanks=()=>(S.ps&&S.ps[S.cls])||[0,0];
const pv=k=>{const r=pRanks();return PASS[S.cls].reduce((a,p,i)=>a+(p.k===k&&r[i]?p.v[r[i]-1]:0),0)};
const weapon=()=>ITEMS[S.eq.weapon];
const sum=k=>Object.values(S.eq).reduce((a,i)=>a+(ITEMS[i]?.[k]||0),0);
const gearStat=k=>Object.values(S.eq).reduce((a,i)=>a+(ITEMS[i]?.stats[k]||0),0);
const P={x:14.5*T,y:17.5*T,dir:'d',flip:false,anim:0,swing:0,swingSeq:0,vx:0,vy:0,path:[],target:null,talk:null,hp:1,mp:1,cd:0,buffs:[],shield:0};
const buff=k=>P.buffs.reduce((a,b)=>a+(b[k]||0),0);
/* сколько частей каждого сета надето и какие бонусы включены */
const worn=()=>{const n={};for(const i of Object.values(S.eq)){const s=ITEMS[i]?.set;if(s)n[s]=(n[s]||0)+1}return n};
const bonus=k=>{let v=0;const n=worn();for(const s in n)for(const need in SETS[s].bonus)if(n[s]>=need)v+=SETS[s].bonus[need][k]||0;return v/100};
/* характеристики: рост по классу с уровнем плюс вещи */
const STATS={str:'Сила',vit:'Выносливость',agi:'Ловкость',int:'Интеллект'};
const stat=k=>(cls().grow[k]||0)*(S.lvl-1)+gearStat(k);
const MAG_PER_INT=4;
const HP_LV=12,MP_LV=6;
const SIDE_NAME={heaven:'Рай',hell:'Ад'};
const sideUnlocked=()=>!!(S.side||(S.sideUnlock&&S.sideUnlock[S.cls])||(S.q[S.cls]&&S.q[S.cls].i>=QUESTS.length));
const canPickSide=()=>!S.side&&S.lvl>=SIDE_LV&&sideUnlocked();
const sideSk=()=>S.side==='heaven'?1.1:1;
const skillCd=s=>Math.max(.5,+((Math.max(0,s.cd-(S.side==='hell'?1:0))*(1-bonus('cdr'))).toFixed(2)));
const maxHp=()=>Math.round((100+(S.lvl-1)*HP_LV+stat('vit')*10)*(1+bonus('hpP'))*(1+pv('hp')/100)*(S.side==='heaven'?1.1:1)),maxMp=()=>Math.round((100+(S.lvl-1)*MP_LV+stat('int')*5)*(1+pv('mp')/100));
/* снижение урона бронёй против врага уровня lv */
const mitig=(d,lv)=>d/(d+50*lv+150);
const mpCost=s=>s.k==='chan'?s.mp:Math.round(s.mp*(1+S.lvl*.08));
const physAtk=()=>10+stat('str')*3+stat('agi')*2,magAtk=()=>10+stat('int')*MAG_PER_INT;
const upOf=id=>S.up[id]||0;
const weaponAtk=()=>S.eq.weapon?upAtk(S.eq.weapon,upOf(S.eq.weapon)):0;
const atk=()=>Math.round(((cls().magic?magAtk():physAtk())+sum('atk')-(weapon()?.atk||0)+weaponAtk())*(1+buff('atk')+bonus('atkP'))*(1+pv('atk')/100)*(S.side==='hell'?1.1:1));
const def=()=>Math.round((stat('str')*5+sum('def'))*(1+buff('def')+bonus('defP'))*(1+pv('def')/100));
const crit=()=>stat('agi')*.005+bonus('crit')+pv('crit')/100;
P.hp=maxHp();P.mp=maxMp();
const npc=(name,tx,ty,skin,hair,style,beard,eq,role,two,dual)=>({name,x:(tx+.5)*T,y:(ty+.7)*T,role,look:{skin,hair,style,beard,eq,two,dual}});
let NPCS=[];
const mobs=[];
function tinted(img,c){if(!c)return img;const o=cv(img.width,img.height),g=o.getContext('2d');g.drawImage(img,0,0);g.globalCompositeOperation='multiply';g.fillStyle=c;g.fillRect(0,0,o.width,o.height);g.globalCompositeOperation='destination-in';g.drawImage(img,0,0);if(img.k)o.k=img.k;return o}
const RAW={};
function getMobImg(model,boss,c){
 const k=model+(boss?'_b':'');
 const cnt=model==='dragon'?[0,1,2,3,4,5,6,7]:[0,1,2,3];
 if(!RAW[k])RAW[k]=cnt.map(f=>beast(model,f,boss));
 return (!c||model==='dragon')?RAW[k]:(MTINT[k+c]||(MTINT[k+c]=RAW[k].map(im=>tinted(im,c))));
}
const MTINT={};
/* загрузка карты локации; at: точка появления в пикселях, иначе стандартная */
function loadZone(z,at){const m=useMap(buildMap(z)),Z0=ZONES[z];S.zone=z;if(!S.seen.includes(z))S.seen.push(z);
 mobs.length=0;loot.length=0;totems.length=0;fx.length=0;VFX.clear();P.target=null;P.path=[];P.talk=null;P.lootGo=null;
 NPCS=m.npcs.map(n=>npc(n.name,n.tx,n.ty,...n.look));NPCS.forEach(n=>solid[n.y/T|0][n.x/T|0]=1);
 (m.spawns||[]).forEach(([k,x,y])=>{const boss=k==='b',raid=boss&&Z0.raid,def=Z0.mobs[boss?0:k],kind=def[1],model=raid?'dragon':kind,lv=boss?Z0.boss[1]:def[2];
  const heavy=/^(boar|bear|golem|serpent)$/.test(kind);
  const hp=Math.round((40*lv+5.2*lv*lv+20)*(heavy?1.22:1)*(raid?45:boss?9:1)*1.1*(Z0.island?1.1:1)),dmg=Math.round((6+lv*1.1+lv*lv*.04)*(heavy?1.12:1)*(raid?1.5:boss?1.5:1));
  mobs.push({k:model,boss,raid,lv,name:boss?Z0.boss[0]:def[0],dmg,xp:Math.round((8+lv*6)*(raid?40:boss?10:1)*.8),r:raid?34:boss?17:heavy?12:10,
   img:getMobImg(model,boss&&!raid,Z0.mt),hx:(x+.5)*T,hy:(y+.5)*T,x:(x+.5)*T,y:(y+.5)*T,hp,max:hp,dead:0,cd:0,flip:false,t:rnd()*9,stun:0,slow:0,dot:0,dotT:0,dotD:0})});
 const sp=at||{x:(m.spawn[0]+.5)*T,y:(m.spawn[1]+.5)*T};P.x=sp.x;P.y=sp.y;bossMusicHold=0;_miniT=-1;AUDIO.setTheme(zoneTheme(z));if(BOTS)BOTS.onZoneLoaded(z,m.spawn);if(onlineHooks.onZoneChange)onlineHooks.onZoneChange(z)}
let fade=null;
/* переход в другую локацию с затемнением */
function goTo(z,how){if(fade)return;AUDIO.sfxTeleport();fade={t:0,done:0,go:()=>{const prev=S.zone;let at;
  if(how==='ship'){const d=buildMap(z).dock;at={x:(d[0]+.5)*T,y:(d[1]+.5)*T}}
  else if(how==='exit'){const m2=buildMap(z),e=m2.exits.find(e=>e.to===prev);if(e)at=entryPos(m2,e)}
  loadZone(z,at);save();toast(ZONES[z].name)}}}
/* добыча: что может выпасть с этого моба */
const bag=()=>S.bags[S.cls],has=id=>bag().includes(id)||Object.values(S.eq).includes(id);
const all=f=>Object.keys(ITEMS).filter(i=>{const v=ITEMS[i];return !v.hidden&&!has(i)&&usable(i,S.cls)&&f(v,i)});
const one=a=>a[Math.random()*a.length|0];
const near=(v,l,d)=>v.lvl<=l&&v.lvl>l-d;
/* шансы дропа вещей (за убийство выпадает не больше одной вещи):
   серые: мобы до 10 ур. - 20%; зелёные и синие: мобы 10-20 ур. - 5%;
   боссы 20-27 ур.: фиолетовые - 2%;
   боссы 28+ ур.: золотые - 20%, фиолетовые - 60%;
   Ашгар (рейд): мифик - 30%, золотые - 50% */
function drop(w){const l=w.lv,x=Math.random();
 if(w.raid)return x<.3?(one(all(v=>v.r===5))||one(all(v=>v.r===4))||null):x<.8?(one(all(v=>v.r===4))||null):null;
 if(l<10)return x<.2?one(all(v=>v.r===0&&near(v,l,6))):null;
 if(w.boss?l<20:l<=20)return x<.05?one(all(v=>(v.r===1||v.r===2)&&near(v,l,8))):null;
 if(!w.boss)return null;
 if(l>=28)return x<.2?(one(all(v=>v.r===4))||null):x<.8?(one(all(v=>v.r===3))||null):null;
 return x<.02?one(all(v=>v.r===3)):null}

/* мешочек с добычей: золото всегда, осколок с Ашгара, свиток заточки с боссов (50%, 1–2 шт.), затем до 1 вещи */
const loot=[];
const scrollsOf=r=>(Array.isArray(S.scrolls)?S.scrolls[r]|0:0);
const addScroll=(r,n=1)=>{if(!Array.isArray(S.scrolls))S.scrolls=[0,0,0,0,0,0,0];S.scrolls[r]=Math.max(0,(S.scrolls[r]|0)+n)};
function lootRoll(w,gold){const cells=[{gold}];if(w.raid)cells.push({shard:1});if(w.boss&&Math.random()<.5)cells.push({scroll:scrollRankForBoss(w),n:Math.random()<.5?1:2});const id=drop(w);if(id)cells.push({id});return cells}
let lootMsg='';
const SHARD_SVG='<svg class="shard" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,0.5 10.5,4.2 8.5,11.2 3.5,11.2 1.5,4.2" fill="#ff3b4a" stroke="#3a080e" stroke-width=".9"/><polygon points="6,1.8 8.4,4.4 6,9.5 3.6,4.4" fill="#ffc4b0" fill-opacity=".65"/></svg>';
function coinCell(parent,g,fn){const c=el('button',{className:'cell',onclick:fn},parent),k=el('canvas',{width:144,height:144},c),x=k.getContext('2d');x.scale(3,3);const gr=x.createRadialGradient(20,18,3,24,24,16);gr.addColorStop(0,'#fff0a0');gr.addColorStop(1,'#c88a18');x.fillStyle=gr;x.beginPath();x.arc(24,20,13,0,7);x.fill();x.strokeStyle='#7a4e0c';x.lineWidth=2;x.stroke();x.strokeStyle='#e0a830';x.lineWidth=1.5;x.beginPath();x.arc(24,20,8,0,7);x.stroke();x.textAlign='center';
 x.font='bold 11px sans-serif';x.fillStyle='#fff';x.strokeStyle='#000';x.lineWidth=3;x.strokeText(g,24,45);x.fillText(g,24,45);c.style.borderColor=RANKS[4].c;c.style.setProperty('--rc',RANKS[4].c);return c}
function shardCell(parent,n,fn){const c=el('button',{className:'cell is-s',onclick:fn},parent),k=el('canvas',{width:144,height:144},c),x=k.getContext('2d');x.scale(3,3);
 const bg=x.createRadialGradient(24,22,2,24,22,19);bg.addColorStop(0,'rgba(255,90,100,.55)');bg.addColorStop(1,'rgba(90,10,20,0)');x.fillStyle=bg;x.fillRect(0,0,48,48);
 x.beginPath();x.moveTo(24,4);x.lineTo(38,16);x.lineTo(32,37);x.lineTo(16,37);x.lineTo(10,16);x.closePath();
 const gr=x.createLinearGradient(12,6,36,36);gr.addColorStop(0,'#ffe0c8');gr.addColorStop(.35,'#ff3848');gr.addColorStop(1,'#700c1e');x.fillStyle=gr;x.fill();x.strokeStyle='#24050a';x.lineWidth=2;x.stroke();
 x.beginPath();x.moveTo(24,8);x.lineTo(31,17);x.lineTo(24,33);x.lineTo(17,17);x.closePath();x.fillStyle='rgba(255,240,220,.5)';x.fill();
 x.textAlign='center';x.font='bold 11px sans-serif';x.fillStyle='#fff';x.strokeStyle='#000';x.lineWidth=3;x.strokeText('×'+n,24,45);x.fillText('×'+n,24,45);
 c.style.borderColor=RANKS[6].c;c.style.setProperty('--rc',RANKS[6].c);return c}
function scrollIcon(r,size=96){const R=RANKS[r]||RANKS[0],k=el('canvas',{width:size,height:size}),x=k.getContext('2d');x.scale(size/48,size/48);
 const halo=x.createRadialGradient(24,23,2,24,23,20);halo.addColorStop(0,R.c+'55');halo.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=halo;x.fillRect(0,0,48,48);
 x.save();x.translate(24,23);x.rotate(-.34);
 /* основа свитка (сглаженный пергамент в градиенте) */
 const pg=x.createLinearGradient(-13,-12,13,12);pg.addColorStop(0,'#f7ebd0');pg.addColorStop(.55,'#d9c193');pg.addColorStop(1,'#967b52');
 x.fillStyle=pg;x.beginPath();x.roundRect(-10,-14,20,28,3);x.fill();
 /* верхний и нижний валики */
 const rg=x.createLinearGradient(-13,0,13,0);rg.addColorStop(0,'#7c613e');rg.addColorStop(.35,'#f4e4c1');rg.addColorStop(1,'#6f5334');
 x.fillStyle=rg;x.beginPath();x.roundRect(-13,-17,26,6,3);x.fill();
 x.beginPath();x.roundRect(-13,11,26,6,3);x.fill();
 /* цветные магические руны-полосы грейда */
 x.strokeStyle=R.c;x.lineWidth=1.5;x.lineCap='round';
 x.beginPath();x.moveTo(-6,-7);x.lineTo(6,-7);x.moveTo(-6,7);x.lineTo(6,7);x.stroke();
 /* лента и сургучная печать цвета грейда */
 const sg=x.createLinearGradient(-10,-3,10,3);sg.addColorStop(0,R.main);sg.addColorStop(.5,R.c);sg.addColorStop(1,R.main);
 x.fillStyle=sg;x.beginPath();x.roundRect(-10.5,-2.5,21,5,1.5);x.fill();
 const wax=x.createRadialGradient(-1.5,-1.5,1,0,0,5.2);wax.addColorStop(0,R.gem);wax.addColorStop(.45,R.c);wax.addColorStop(1,R.main);
 x.fillStyle=wax;x.beginPath();x.arc(0,0,4.8,0,7);x.fill();
 x.restore();return k}
function scrollCell(parent,r,n,fn){const R=RANKS[r]||RANKS[0],c=el('button',{className:'cell'+(r===6?' is-s':r===5?' is-myth':''),onclick:fn},parent),k=scrollIcon(r,144);c.append(k);
 if(n>0)el('span',{textContent:'×'+n},c);
 c.style.borderColor=R.c;c.style.setProperty('--rc',R.c);c.title=SCROLL_NAME[r];return c}
function openLoot(l){const b=sheet('Добыча');el('p',{className:'hint',textContent:lootMsg||'Нажми на предмет, чтобы забрать его.'},b);lootMsg='';
 const grid=el('div',{className:'lootg'},b);
 const done=()=>{if(!l.cells.length){const i=loot.indexOf(l);if(i>=0)loot.splice(i,1);shut()}else openLoot(l)};
 const take=c=>{if(c.gold){S.gold+=c.gold;l.cells.splice(l.cells.indexOf(c),1);AUDIO.sfxCoin();return true}
  if(c.shard){S.shards=(S.shards|0)+c.shard;l.cells.splice(l.cells.indexOf(c),1);lootMsg=`Получен осколок Ашгара (всего: ${S.shards})`;AUDIO.sfxShard();return true}
  if(c.scroll!=null){addScroll(c.scroll,c.n||1);l.cells.splice(l.cells.indexOf(c),1);lootMsg=`Получено: ${SCROLL_NAME[c.scroll]} ×${c.n||1} (всего: ${scrollsOf(c.scroll)})`;AUDIO.sfxItem();return true}
  if(give(c.id)){l.cells.splice(l.cells.indexOf(c),1);lootMsg=`Получено: ${ITEMS[c.id].name}`;AUDIO.sfxItem();return true}lootMsg='Сумка полна';return false};
 l.cells.forEach(c=>{const w=el('div',{className:'lw'},grid),fn=()=>{take(c);save();done()};
  if(c.gold){coinCell(w,c.gold,fn);el('small',{textContent:'Золото'},w)}
  else if(c.shard){shardCell(w,c.shard,fn);el('span',{textContent:'Осколок Ашгара'},w).style.color=RANKS[6].c;el('small',{textContent:'Ранг S'},w)}
  else if(c.scroll!=null){scrollCell(w,c.scroll,c.n||1,fn);el('span',{textContent:SCROLL_NAME[c.scroll]},w).style.color=RANKS[c.scroll].c;el('small',{textContent:`Заточка · ${RANKS[c.scroll].name}`},w)}
  else{const v=ITEMS[c.id];cell(w,c.id,'',false,fn);const n=el('span',{textContent:v.name},w);n.style.color=RANKS[v.r].c;el('small',{textContent:`${RANKS[v.r].name} · ур. ${v.lvl}`},w)}});
 el('button',{className:'big pri',textContent:'Забрать всё',onclick:()=>{for(const c of[...l.cells])take(c);save();done()}},b)}
/* поиск пути: быстрый 8-направленный A* с обходом зон агро мобов, сглаживанием и точной конечной точкой */
function path(sx,sy,tx,ty,near,opts){
 const W0=MW,H0=MH,sz=W0*H0;
 if(sx<0||sy<0||sx>=W0||sy>=H0||tx<0||ty<0||tx>=W0||ty>=H0)return[];
 const avoid=opts&&opts.avoidMobs,ign=opts&&opts.ignoreMob;
 let risk=null;
 if(avoid&&mobs.length){
  risk=new Float32Array(sz);
  for(let i=0;i<mobs.length;i++){
   const w=mobs[i];if(w.dead||w===ign||w.angry)continue;
   const mx=w.x/T,my=w.y/T;
   const x0=Math.max(0,Math.floor(mx-4.2)),x1=Math.min(W0-1,Math.ceil(mx+4.2));
   const y0=Math.max(0,Math.floor(my-4.2)),y1=Math.min(H0-1,Math.ceil(my+4.2));
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const dp=Math.hypot((x+.5)*T-w.x,(y+.5)*T-w.y);
    if(dp<44){const p=15+(44-dp)*.25,idx=x+y*W0;if(p>risk[idx])risk[idx]=p}
    else if(dp<64){const p=2.5+(64-dp)*.16,idx=x+y*W0;if(p>risk[idx])risk[idx]=p}}}}
 const DIRS=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.4142],[-1,1,1.4142],[1,-1,1.4142],[-1,-1,1.4142]];
 const sk=sx+sy*W0,tk=tx+ty*W0;
 const gScore=new Float32Array(sz);gScore.fill(1e9);gScore[sk]=0;
 const parent=new Int32Array(sz);parent.fill(-1);
 const closed=new Uint8Array(sz);
 const heur=(x,y)=>{const dx=Math.abs(x-tx),dy=Math.abs(y-ty);return dx+dy+(1.4142-2)*Math.min(dx,dy)};
 /* компактная двоичная мин-куча */
 const hK=[sk],hF=[heur(sx,sy)];
 const hPush=(k,f)=>{let i=hK.length;hK.push(k);hF.push(f);while(i>0){const p=(i-1)>>1;if(hF[p]<=f)break;hK[i]=hK[p];hF[i]=hF[p];i=p}hK[i]=k;hF[i]=f};
 const hPop=()=>{const top=hK[0],lk=hK.pop(),lf=hF.pop();if(hK.length){let i=0;const len=hK.length;
  while(true){let l=i*2+1,r=l+1,m=i;if(l<len&&hF[l]<hF[m])m=l;if(r<len&&hF[r]<hF[m])m=r;if(m===i)break;
   hK[i]=hK[m];hF[i]=hF[m];i=m}hK[i]=lk;hF[i]=lf}return top};
 let best=sk,bd=1e9,iters=0,reached=false;
 while(hK.length&&iters++<2400){
  const k=hPop();if(closed[k])continue;closed[k]=1;
  const x=k%W0,y=(k/W0)|0,d=Math.hypot(x-tx,y-ty);
  if(d<bd){bd=d;best=k}
  if(near?d<=1.15:k===tk){best=k;reached=true;break}
  const gk=gScore[k];
  for(let di=0;di<8;di++){
   const[dx,dy,cost]=DIRS[di],a=x+dx,b=y+dy;
   if(a<0||b<0||a>=W0||b>=H0||solid[b][a])continue;
   /* не срезаем углы стен и домов */
   if(dx&&dy&&(solid[y][a]||solid[b][x]))continue;
   const n=a+b*W0;if(closed[n])continue;
   const ng=gk+cost+(risk?risk[n]:0);
   if(ng<gScore[n]){gScore[n]=ng;parent[n]=k;hPush(n,ng+heur(a,b))}}}
 const raw=[];for(let k=best;k!==sk&&k>=0;k=parent[k])raw.unshift({x:(k%W0+.5)*T,y:((k/W0|0)+.6)*T});
 if(reached&&!near&&opts&&opts.endPos&&free(opts.endPos.x,opts.endPos.y)){
  if(raw.length)raw[raw.length-1]={x:opts.endPos.x,y:opts.endPos.y};else raw.push({x:opts.endPos.x,y:opts.endPos.y})}
 if(raw.length<=1)return raw;
 /* безопасное сглаживание прямой видимости: убираем «лесенку», не заходя в зоны риска мобов */
 const segRisk=(x1,y1,x2,y2)=>{
  const len=Math.hypot(x2-x1,y2-y1),steps=Math.max(1,Math.ceil(len/7));
  let mx=0;
  for(let i=0;i<=steps;i++){const q=i/steps,px=x1+(x2-x1)*q,py=y1+(y2-y1)*q;
   const tx0=px/T|0,ty0=py/T|0;
   if(tx0<0||ty0<0||tx0>=W0||ty0>=H0||solid[ty0][tx0])return 1e9;
   if(risk){const r=risk[tx0+ty0*W0];if(r>mx)mx=r}}
  return mx};
 const out=[];let cur={x:P.x,y:P.y},i=0;
 if(opts&&opts.from){cur=opts.from}
 while(i<raw.length){
  let far=i;
  for(let j=Math.min(raw.length-1,i+10);j>i;j--){
   /* не позволяем срезке заходить в зону агро, если сам путь её обходит */
   let maxOnPath=0;
   if(risk)for(let m=i;m<=j;m++){const rx=raw[m].x/T|0,ry=raw[m].y/T|0;const rv=risk[rx+ry*W0];if(rv>maxOnPath)maxOnPath=rv}
   const sr=segRisk(cur.x,cur.y,raw[j].x,raw[j].y);
   if(sr<1e8&&(!risk||sr<=maxOnPath+.5)){far=j;break}}
  out.push(raw[far]);cur=raw[far];i=far+1}
 return out}

/* ===== БОЙ ===== */
const fx=[],totems=[];
const num=(x,y,t,c,kind)=>{const s=String(t),k=kind||(c==='#ffd23c'||s.endsWith('!')?'crit':c==='#8f8'||s[0]==='+'?'heal':c==='#8fe0ff'||s==='щит'?'shield':c==='#ff7a6a'?'hurt':'dmg');
 const maxLife=k==='crit'?1.18:k==='heal'?1.05:.92,vy=k==='crit'?-42:k==='heal'?-28:k==='hurt'?-22:-30,vx=(Math.random()-.5)*(k==='crit'?22:k==='hurt'?20:14);
 fx.push({x,y,t:s,c,kind:k,life:maxLife,maxLife,vx,vy})};
let toastT=0;function toast(t,c){const e=$('toast');e.textContent=t;e.style.color=c||'';toastT=3.5}
const $=id=>document.getElementById(id);
function give(i,force){if(!i||has(i))return true;const b=bag();let j=b.indexOf(null);if(j<0){if(!force)return false;for(let n=0;n<6;n++)b.push(null);j=b.length-6}b[j]=i;return true}
function levelUp(){let up=false;while(S.lvl<MAXLV&&S.xp>=xpNeed(S.lvl)){S.xp-=xpNeed(S.lvl);S.lvl++;up=true}if(S.lvl>=MAXLV)S.xp=0;if(up){P.hp=maxHp();P.mp=maxMp()}return up}
function hurt(w,d,c){if(w.dead||w.ret)return;const wasCrit=isCrit;d*=1+(pv('day')*(1-LIGHT.n)+pv('night')*LIGHT.n)/100;d=Math.max(1,Math.round(d));const vp=pv('vamp');if(vp&&P.hp>0)P.hp=Math.min(maxHp(),P.hp+d*vp/100);w.hp-=d;w.angry=1;vfxHit(w.x+(Math.random()*6-3),w.y-Math.max(10,w.r*.9),c,wasCrit);AUDIO.sfxHit(wasCrit,w.boss||w.raid);num(w.x+(Math.random()*10-5),w.y-18,wasCrit?d+'!':d,c||'#fff');isCrit=false;
 if(w.hp<=0){Object.assign(w,{dead:w.raid?120:w.boss?45:20,stun:0,slow:0,dot:0,ret:0,retT:0,angry:0});if(P.target===w)P.target=null;AUDIO.sfxKill(!!w.boss,!!w.raid);const gold=Math.round((4+w.lv*2+Math.random()*9)*(w.raid?40:w.boss?10:1));S.xp+=Math.round(w.xp*(S.xpBuff>0?XP_BUFF_MULT:1));
  let msg=w.raid?`${w.name} повержен! Выпал Осколок Ашгара`:`${w.name} повержен`,col=w.raid?RANKS[6].c:'';
  const q=S.q[S.cls],Qq=QUESTS[q.i];if(Qq&&q.on&&Qq.z===S.zone&&(Qq.kind==='boss')===w.boss&&q.n<Qq.n)q.n++;
  loot.push({x:w.x,y:w.y,life:30,cells:lootRoll(w,gold)});
  if(levelUp()){AUDIO.sfxLevelUp();msg=S.lvl===SIDE_LV&&!S.side&&!sideUnlocked()?`Уровень ${S.lvl}! Возьми у старосты финальный квест на Ашгара`:canPickSide()?`Уровень ${S.lvl}! Доступен выбор: Ад или Рай`:`Уровень ${S.lvl}! Есть очко умений`;col=''}
  toast(msg,col);save()}}
function heal(v){v=Math.min(Math.round(v*(1+bonus('healP'))),Math.round(maxHp()-P.hp));if(v>0){P.hp+=v;num(P.x,P.y-30,'+'+v,'#8f8')}}
const face=(tx,ty)=>{const dx=tx-P.x,dy=ty-P.y,od=P.dir,of=P.flip;if(Math.abs(dx)>Math.abs(dy)){P.dir='s';P.flip=dx<0}else{P.dir=dy<0?'u':'d';P.flip=false}if(od!==P.dir||of!==P.flip)P.turn=.16};
const roll=m=>atk()*m*(.85+Math.random()*.3);
let isCrit=false;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const nearest=r=>mobs.filter(w=>!w.dead&&dist(w,P)<r+w.r-10).sort((a,b)=>dist(a,P)-dist(b,P))[0];
const bolt=(t,c,arrow)=>attackFx(t,true);
/* один удар по мобу со всеми эффектами */
function strike(w,m,s){let d=roll(m);isCrit=Math.random()<crit();if(isCrit)d*=1.5;if(s.execute&&w.hp<w.max*.4)d*=3;
 if(s.stun)w.stun=Math.max(w.stun,w.raid?0:w.boss?s.stun*.4:s.stun);if(s.slow)w.slow=s.slow;if(s.dot){const iv=s.dotI||1;w.dot=s.dot+(s.dotI?.05:0);w.dotI=iv;w.dotT=iv;w.dotC=s.c||'#9fe85a';w.dotD=atk()*.45}
 hurt(w,d,isCrit?'#ffd23c':s.c);if(buff('leech'))heal(d*buff('leech'));reveal()}
const reveal=()=>{P.buffs=P.buffs.filter(b=>!b.stealth)};
function addBuff(id,s,mul){P.buffs=P.buffs.filter(b=>b.id!==id);const b={id,t:s.t,col:s.c||'#ffe58a'};
 for(const k of['atk','def','spd','haste','regen','leech','thorns','stealth'])if(s[k])b[k]=k==='stealth'?1:s[k]*mul;
 P.buffs.push(b);if(s.absorb){P.shield=Math.round(maxHp()*s.absorb*mul);b.absorb=1}}
/* атакующие умения бьют строго выбранную цель */
function pickT(range){const t=P.target;if(!t||t.dead){toast('Сначала выбери цель');return null}if(dist(t,P)>range+t.r-4){toast(range>30?'Цель слишком далеко':'Подойди к врагу ближе');return null}return t}
function stopChan(){const c=P.chan;if(!c)return;P.chan=null;const b=slotEls[c.i];b.left=b.max=skillCd(c.s)}
function cast(i){const s=SKILLSET[S.cls][i],rk=ranks()[i],btn=slotEls[i];
 if(P.chan&&P.chan.i===i)return stopChan();
 if(!rk)return openSkills();if(btn.left>0)return;if(P.mp<mpCost(s))return toast('Не хватает маны');
 const mul=(1+.2*(rk-1))*sideSk(),C=cls(),range=s.range||C.range,c=s.c||C.shot;
 if(s.k==='chan'){const t=pickT(range);if(!t)return;
  P.path=[];P.talk=null;P.lootGo=null;face(t.x,t.y);AUDIO.sfxSkill('chan',S.cls);P.chan={i,s,mul,x:t.x,y:t.y,t:0,hit:2,fx:1};P.mp-=mpCost(s);P.swing=P.swingMax=.5;return}
 if(s.k==='hit'||s.k==='blast'){const t=pickT(range);if(!t)return;
  if(s.dash){s._x0=P.x;s._y0=P.y;const sd=t.x>P.x?-18:18;if(free(t.x+sd,t.y))Object.assign(P,{x:t.x+sd,y:t.y,path:[]});else if(free(t.x-sd,t.y))Object.assign(P,{x:t.x-sd,y:t.y,path:[]})}
  P.target=t;face(t.x,t.y);AUDIO.sfxSkill(s.k,S.cls);
  const list=s.k==='blast'?mobs.filter(w=>!w.dead&&dist(w,t)<=s.r):[t];
  skillFx(s,t,list);list.forEach(w=>{for(let h=0;h<(s.hits||1);h++)strike(w,s.m*mul,s)})}
 else if(s.k==='aoe'){const list=mobs.filter(w=>!w.dead&&dist(w,P)<=s.r);
  if(!list.length&&!s.healSelf&&!s.self)return toast('Рядом нет врагов');
  AUDIO.sfxSkill('aoe',S.cls);skillFx(s,null,list);
  if(s.healSelf)heal(maxHp());if(s.self)addBuff(s.n,s.self,mul);
  list.forEach(w=>{for(let h=0;h<(s.hits||1);h++)strike(w,s.m*mul,s)})}
 else if(s.k==='heal'){if(P.hp>=maxHp())return toast('Здоровье уже полное');AUDIO.sfxSkill('heal',S.cls);heal(maxHp()*s.m*mul);skillFx(s,null)}
 else if(s.k==='buff'){AUDIO.sfxSkill('buff',S.cls);addBuff(s.n,s,mul);skillFx(s,null)}
 else if(s.k==='totem'){const tx=P.target&&s.look==='trap'&&dist(P.target,P)<90?P.target.x:P.x+(s.look==='holy'?0:P.flip?-16:16),ty=P.target&&s.look==='trap'&&dist(P.target,P)<90?P.target.y:P.y;AUDIO.sfxSkill('totem',S.cls);skillFx(s,{x:tx,y:ty});totems.push({x:tx,y:ty,t:s.t,tick:0,s,mul})}
 P.swing=P.swingMax=.5;P.swingSeq=(P.swingSeq||0)+1;if(onlineHooks.onImmediateAction)onlineHooks.onImmediateAction();P.mp-=mpCost(s);btn.left=btn.max=skillCd(s)}
$('slots').innerHTML='';const slotEls=[...Array(6)].map((_,i)=>{const b=document.createElement('button');b.className='skill';b.left=0;b.onclick=()=>cast(i);$('slots').append(b);return b});
const fmtGold=n=>{n=Math.floor(+n||0);const a=Math.abs(n),sg=n<0?'-':'';if(a<1000)return sg+a;if(a<1000000){const k=Math.floor(a/100)/10;return sg+(k%1?k.toFixed(1):k.toFixed(0))+'к'}const m=Math.floor(a/100000)/10;return sg+(m%1?m.toFixed(1):m.toFixed(0))+'м'};
const COIN_SVG='<svg class="coin" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="#d8b44c" stroke="#4a3812" stroke-width="1"/><circle cx="6" cy="6" r="2.8" fill="none" stroke="#fff2b0" stroke-width=".8"/></svg>';
const syncSideCls=el0=>{if(!el0)return;el0.classList.toggle('side-hell',S.side==='hell');el0.classList.toggle('side-heaven',S.side==='heaven')};
function refreshSlots(){slotEls.forEach((b,i)=>{const s=SKILLSET[S.cls][i],r=ranks()[i];b.innerHTML='';b.append(skillIcon(S.cls,i));b.insertAdjacentHTML('beforeend',`<i></i><em class="cd"></em><span>${r?r:'ур.'+UNLOCK[i]}</span>`);b.classList.toggle('lock',!r);b.title=s.n;b.setAttribute('aria-label',s.n)});
 syncSideCls($('slots'));syncSideCls($('buffs'));
 menuBadge()}
const menuBadge=()=>{const p=points(),mb=$('menub'),bd=$('mpts');mb.classList.toggle('has-pts',p>0);if(bd){bd.hidden=p<=0;const s=p>9?'9+':String(p);if(bd.textContent!==s)bd.textContent=s}};
const _tclose=$('tclose');if(_tclose)_tclose.onclick=()=>{P.target=null};

/* ===== ОКНА ===== */
let tab='weapon',dollDir=0,dollHit=0,open=null,dolls=[];
const MENUT=['Инвентарь','Умения','Характеристики','Выбор','Карта','Фракция','Звук'];
function sheet(title,size){$('back').hidden=!MENUT.some(t=>title.startsWith(t));open=title;dolls=[];$('sheet').hidden=false;$('sheet').dataset.size=size||(/^(Меню|Добыча)/.test(title)?'sm':'md');$('stitle').textContent=title;const sb=$('sbody');sb.innerHTML='';sb.classList.remove('side-hell','side-heaven');$('sfoot').hidden=true;$('sfoot').innerHTML='';return sb}
const shut=()=>{open=null;dolls=[];$('sheet').hidden=true};$('close').onclick=shut;$('back').onclick=()=>openMenu();
_on($('sheet'),'pointerdown',e=>{if(e.target===$('sheet')){shut();smithMsg='';smithColor=''}});
function el(tag,props,parent){const e=Object.assign(document.createElement(tag),props);parent&&parent.append(e);return e}
/* служебная: временный герой выбранного класса без сохранения (для проверок) */
function pickClass(k){slot=-1;S=FRESH();setClass(k);sel=null;P.buffs=[];P.chan=null;P.shield=0;P.target=null;totems.length=0;VFX.clear();P.hp=maxHp();P.mp=maxMp();slotEls.forEach(b=>b.left=0);refreshSlots();hideSelect()}
/* ===== ВЫБОР ГЕРОЯ ===== */
let selMode='list',newCls=null,newSlot=0,newLook={skin:0,hair:0,style:0},newName='',newGearLv=1,delArm=-1;
const S_PREVIEW={
 barb:{armor:'plate.6.50',legs:'legs.6.50',boots:'boots.6.50',hands:'gloves.6.50',helm:'helm.6.50',cape:'cape.6.50',weapon:'axe.6.42',set:'Династия'},
 pala:{armor:'plate.6.50',legs:'legs.6.50',boots:'boots.6.50',hands:'gloves.6.50',helm:'helm.6.50',cape:'cape.6.50',weapon:'sword.6.42',shield:'shield.6.42',set:'Династия'},
 dancer:{armor:'leather.6.50',legs:'legs.6.50d',boots:'boots.6.50d',hands:'gloves.6.50d',helm:'hood.6.50d',cape:'cape.6.50d',weapon:'sword.6.42b',set:'Драконик'},
 rogue:{armor:'leather.6.50',legs:'legs.6.50d',boots:'boots.6.50d',hands:'gloves.6.50d',helm:'hood.6.50d',cape:'cape.6.50d',weapon:'dagger.6.42',set:'Драконик'},
 archer:{armor:'leather.6.50',legs:'legs.6.50d',boots:'boots.6.50d',hands:'gloves.6.50d',helm:'hood.6.50d',cape:'cape.6.50d',weapon:'bow.6.42',set:'Драконик'},
 mage:{armor:'robe.6.50',legs:'legs.6.50a',boots:'boots.6.50a',hands:'gloves.6.50a',helm:'hat.6.50a',cape:'cape.6.50a',weapon:'staff.6.42',set:'Аркана'},
 shaman:{armor:'robe.6.50',legs:'legs.6.50a',boots:'boots.6.50a',hands:'gloves.6.50a',helm:'hat.6.50a',cape:'cape.6.50a',weapon:'totem.6.42',set:'Аркана'},
 priest:{armor:'robe.6.50',legs:'legs.6.50a',boots:'boots.6.50a',hands:'gloves.6.50a',helm:'hat.6.50a',cape:'cape.6.50a',weapon:'wand.6.42',shield:'shield.6.42b',set:'Аркана'}};
const previewEq=k=>{if(newGearLv===50&&S_PREVIEW[k]){const {set:_s,...eq}=S_PREVIEW[k];return eq}return starter(k)};
const hero=()=>S.name||cls().name;
function enterGame(i){S=DB.slots[i];slot=i;setClass(S.cls);sel=null;P.buffs=[];P.chan=null;P.shield=0;P.target=null;P.hitQ=null;totems.length=0;slotEls.forEach(b=>b.left=0);
 loadZone(S.zone);P.hp=maxHp();P.mp=maxMp();refreshSlots();save();hideSelect();AUDIO.unlock();AUDIO.sfxUi();toast('Нажми на землю, чтобы идти. На врага, чтобы атаковать')}
function showSelect(){slot=-1;selMode='list';delArm=-1;$('select').hidden=false;AUDIO.setTheme('menu');renderSelect();if(onlineHooks.onSelectToggle)onlineHooks.onSelectToggle(true)}
function hideSelect(){$('select').hidden=true;dolls=[];if(onlineHooks.onSelectToggle)onlineHooks.onSelectToggle(false)}
const SHORT_CLS={dancer:'Танцор'};
function renderSelect(){const r=$('select'),prev=r.querySelector('.sel-scroll'),y=prev?prev.scrollTop:0;r.innerHTML='';dolls=[];const isNew=selMode==='new';r.classList.toggle('sel-compact',isNew);
 el('div',{className:'sel-bg'},r);
 const sc=el('div',{className:'sel-scroll'},r);setTimeout(()=>sc.scrollTop=y,0);
 const wrap=el('div',{className:'selw'+(isNew?' selw-new':'')},sc);
 const ab=el('button',{className:'sel-audio',title:'Музыка и звуки',onclick:()=>{AUDIO.toggle();renderSelect()}},wrap);
 ab.innerHTML=`<svg viewBox="0 0 24 24">${AUDIO.cfg.on?IC.vol:IC.mute}</svg>`;
 el('h1',{textContent:'Осиновая долина'},wrap);
 if(selMode==='list'){el('p',{textContent:'Выбери героя или создай нового. Героев не больше трёх, класс у героя навсегда.'},wrap);
  DB.slots.forEach((n,i)=>{const card=el('div',{className:'hcard'},wrap);
   if(!n){el('div',{className:'hempty',textContent:'Свободное место'},card);el('button',{className:'big',textContent:'Создать героя',onclick:()=>{selMode='new';newSlot=i;newCls=null;newName='';newGearLv=1;newLook={skin:0,hair:0,style:0};renderSelect()}},card);return}
   const C=CLASSES[n.cls],cnv=el('canvas',{width:FW*2,height:FH*2},card);dolls.push({cnv,look:{skin:n.skin,hair:n.hair,style:n.style,eq:n.eqs[n.cls]||{},dual:C.dual,two:C.two,cls:n.cls}});
   const d=el('div',{className:'hinfo'},card);el('b',{textContent:n.name||C.name},d);el('small',{textContent:`${C.name} · ур. ${n.lvl}`},d);el('small',{textContent:`${ZONES[n.zone].name} · ${fmtGold(n.gold)} зол.`},d);
   const bt=el('div',{className:'hbtn'},d);
   if(delArm===i){el('button',{textContent:'Точно удалить',onclick:()=>{DB.slots[i]=null;delArm=-1;persist();renderSelect()}},bt).style.color='var(--hp)';el('button',{textContent:'Отмена',onclick:()=>{delArm=-1;renderSelect()}},bt)}
   else{el('button',{className:'big',textContent:'Играть',onclick:()=>enterGame(i)},bt);el('button',{textContent:'Удалить',onclick:()=>{delArm=i;renderSelect()}},bt)}});return}
 const g=el('div',{className:'cards cards-4'+(newGearLv===50?' s-prev':'')},wrap);
 for(const k in CLASSES){const C=CLASSES[k],card=el('button',{className:'card card-mini',onclick:()=>{newName=($('nm')||{}).value||newName;newCls=k;renderSelect()}},g);if(k===newCls)card.setAttribute('aria-pressed','true');
  const cnv=el('canvas',{width:FW*2,height:FH*2},card);dolls.push({cnv,look:{...newLook,eq:previewEq(k),dual:C.dual,two:C.two,cls:k}});
  el('b',{textContent:SHORT_CLS[k]||C.name},card);el('small',{textContent:C.role.split(' / ')[0]},card)}
 const info=el('div',{className:'cls-info'},wrap);
 if(newCls){const C=CLASSES[newCls];
  el('div',{className:'cls-info-top',innerHTML:`<b>${C.name}</b><span>${C.role}</span>`},info);
  el('small',{textContent:C.desc},info);
  el('em',{textContent:`За уровень: ${Object.entries(C.grow).map(([s,v])=>`+${v} ${STATS[s].toLowerCase()}`).join(', ')}${newGearLv===50?` · S-сет: «${S_PREVIEW[newCls].set}»`:''}`},info)}
 else el('small',{className:'cls-hint',textContent:newGearLv===50?'Предпросмотр S-грейда (ур. 50). Нажми на героя выше, чтобы выбрать класс.':'Нажми на одного из 8 героев выше, чтобы выбрать класс (сменить его потом нельзя).'},info);
 const re=()=>{newName=($('nm')||{}).value||newName;renderSelect()};
 const rowEq=el('div',{className:'sel-row'},wrap);
 el('span',{className:'sel-lbl',textContent:'Экипировка'},rowEq);
 const eqT=el('div',{className:'tabs tabs-tight'},rowEq);
 const b1=el('button',{textContent:'Ур. 1',onclick:()=>{newGearLv=1;re()}},eqT);b1.setAttribute('aria-pressed',newGearLv===1);
 const b50=el('button',{className:'s-tier-btn',textContent:'Ур. 50 (S)',onclick:()=>{newGearLv=50;re()}},eqT);b50.setAttribute('aria-pressed',newGearLv===50);
 const rowLook=el('div',{className:'sel-row'},wrap);
 el('span',{className:'sel-lbl',textContent:'Внешность'},rowLook);
 const lk=el('div',{className:'tabs tabs-tight'},rowLook);
 el('button',{textContent:'Волосы',onclick:()=>{newLook.hair=(newLook.hair+1)%HAIRS.length;re()}},lk);
 el('button',{textContent:'Причёска',onclick:()=>{newLook.style=(newLook.style+1)%3;re()}},lk);
 el('button',{textContent:'Кожа',onclick:()=>{newLook.skin=(newLook.skin+1)%SKINS.length;re()}},lk);
 const rowNm=el('div',{className:'sel-row'},wrap);
 el('span',{className:'sel-lbl',textContent:'Имя'},rowNm);
 el('input',{id:'nm',maxLength:14,placeholder:newCls?CLASSES[newCls].name:'Имя героя',value:newName,autocomplete:'off'},rowNm);
 const bt=el('div',{className:'tabs tabs-tight sel-btns'},wrap);
 el('button',{className:'big pri',textContent:newCls?'Создать героя':'Выбери класс',disabled:!newCls,onclick:()=>{const nm=(($('nm').value||'').trim()||CLASSES[newCls].name).slice(0,14);
  S=Object.assign(FRESH(),{cls:newCls,name:nm,...newLook});setClass(newCls);DB.slots[newSlot]=S;slot=newSlot;persist();enterGame(newSlot)}},bt);
 el('button',{textContent:'Назад',onclick:()=>{selMode='list';renderSelect()}},bt)}
let skTab=0;
function passIcon(p,cKey=S.cls,i=0){
 const c=cv(128,128);c.className='si';const row=SKILL_ROW[cKey];
 if(row!=null&&skillAtlasOk){blitSkillAtlas(c,6+i,row);return c}
 const x=c.getContext('2d'),col=cls().col||'#8d7a4b',gr=x.createRadialGradient(64,52,6,64,64,80);gr.addColorStop(0,'#fff6');gr.addColorStop(.35,col);gr.addColorStop(1,'#10140e');x.fillStyle=gr;x.fillRect(0,0,128,128);x.strokeStyle='#f6e2a455';x.lineWidth=4;x.strokeRect(10,10,108,108);x.font='68px serif';x.textAlign='center';x.textBaseline='middle';x.fillStyle='#fff8dc';x.shadowColor='#000';x.shadowBlur=8;x.fillText(p.g,64,68);
 if(row!=null&&skillAtlas)skillLive.push([c,6+i,row]);
 return c}
function openSkills(){const y=$('sbody').scrollTop,b=sheet('Умения: '+cls().name),pts=points();syncSideCls(b);
 const hd=el('div',{className:'skhead'},b);hd.innerHTML=`<div><b>Очки умений</b><small>+1 за каждый уровень${S.side?` · ${SIDE_NAME[S.side]}`:''}</small></div><span class="pill${pts?' on':''}">${pts}</span>`;
 const tb=el('div',{className:'tabs'},b);[['Активные'],['Пассивные']].forEach(([t],k)=>{const q=el('button',{textContent:t,onclick:()=>{skTab=k;openSkills()}},tb);q.setAttribute('aria-pressed',k===skTab)});
 if(skTab===0)SKILLSET[S.cls].forEach((s,i)=>{const r=ranks()[i],locked=S.lvl<UNLOCK[i],row=el('div',{className:'sk'+(locked?' lock':'')+(r?' got':'')},b),ic=el('div',{className:'skic'},row);ic.append(skillIcon(S.cls,i));
  const d=el('div',{className:'skd'},row),top=el('div',{className:'sktop'},d);el('b',{textContent:s.n},top);const pips=el('span',{className:'pips',title:`Ранг ${r} из ${MAXR}`},top);for(let k=1;k<=MAXR;k++)el('i',{className:k<=r?'on':''},pips);
  el('small',{textContent:s.d},d);const ch=el('div',{className:'chips'},d);const pwr=(r>1?(r-1)*20:0)+(S.side==='heaven'?10:0);ch.innerHTML=`<span>Мана ${mpCost(s)}</span><span>Перезарядка ${skillCd(s)} с</span>${pwr?`<span class="up">Сила +${pwr}%</span>`:''}`;
  const can=!locked&&r<MAXR&&pts>0;
  el('button',{className:can?'pri':'',textContent:locked?`С уровня ${UNLOCK[i]}`:r>=MAXR?'Максимум':r?'Улучшить':'Изучить',disabled:!can,onclick:()=>{ranks()[i]++;save();refreshSlots();openSkills()}},d)});
 else{const lk=S.lvl<PUNLOCK;if(lk)el('small',{className:'pnote',textContent:`Пассивные умения открываются с ${PUNLOCK} уровня.`},b);
  PASS[S.cls].forEach((p,i)=>{const r=pRanks()[i],row=el('div',{className:'sk'+(lk?' lock':'')+(r?' got':'')},b),ic=el('div',{className:'skic'},row);ic.append(passIcon(p,S.cls,i));
   const d=el('div',{className:'skd'},row),top=el('div',{className:'sktop'},d);el('b',{textContent:p.n},top);const pips=el('span',{className:'pips',title:`Ранг ${r} из ${MAXR}`},top);for(let k=1;k<=MAXR;k++)el('i',{className:k<=r?'on':''},pips);
   el('small',{textContent:p.d},d);const ch=el('div',{className:'chips'},d),fm=n=>'+'+n+p.u;ch.innerHTML=`<span class="${r?'up':''}">Сейчас: ${r?fm(p.v[r-1]):'нет'}</span>${r<MAXR?`<span>След.: ${fm(p.v[r])}</span>`:''}`;
   const can=!lk&&r<MAXR&&pts>0;
   el('button',{className:can?'pri':'',textContent:lk?`С уровня ${PUNLOCK}`:r>=MAXR?'Максимум':r?'Улучшить':'Изучить',disabled:!can,onclick:()=>{pRanks()[i]++;P.hp=Math.min(P.hp,maxHp());save();openSkills()}},d)})}
 const f=$('sfoot');f.hidden=false;el('button',{textContent:'Сбросить умения',onclick:()=>{S.sk[S.cls]=[1,0,0,0,0,0];S.ps[S.cls]=[0,0];P.hp=Math.min(P.hp,maxHp());P.mp=Math.min(P.mp,maxMp());save();refreshSlots();openSkills()}},f);
 b.scrollTop=y}
const statLine=v=>[v.atk&&`атака +${v.atk}`,v.def&&`защита +${v.def}`,...Object.entries(v.stats).map(([k,n])=>`${STATS[k].toLowerCase()} +${n}`)].filter(Boolean).join(', ');
const BON={hpP:'здоровье +N%',defP:'защита +N%',atkP:'атака +N%',dr:'урон по тебе −N%',crit:'крит +N%',healP:'лечение +N%',cdr:'перезарядка −N%'};
const bonusLine=b=>Object.entries(b).map(([k,n])=>BON[k].replace('N',n)).join(', ');
const itemName=(v,id)=>(v.slot==='weapon'&&cls().dual&&v.fam!=='dagger'?'Пара: '+v.name:v.name)+(S.up[id]?` +${S.up[id]}`:'');
function itemRow(parent,id,label,onclick,dis){const v=ITEMS[id],R=RANKS[v.r],r=el('div',{className:'item'+(v.r===6?' is-s':v.r===5?' is-myth':'')},parent),c=icon(id);r.style.borderColor=R.c;r.style.setProperty('--rc',R.c);r.append(c);
 el('div',{innerHTML:`<span style="color:${R.c}">${itemName(v,id)}</span><small${v.lvl>S.lvl?' style="color:var(--hp)"':''}>${R.name} · ур. ${v.lvl}</small><small>${statLine(v.slot==='weapon'?{...v,atk:upAtk(id,upOf(id))}:v)}</small>`},r);el('button',{textContent:label,onclick,disabled:!!dis},r)}
const SLOT_NAME={helm:'Голова',armor:'Тело',hands:'Руки',legs:'Ноги',boots:'Обувь',cape:'Плащ',weapon:'Оружие',shield:'Щит',relic:'Реликвия',ring:'Кольцо',neck:'Ожерелье'};
const EQ=['helm','armor','hands','legs','boots','cape','weapon','shield','relic','ring','neck'],EQL=['helm','armor','hands','legs','boots','cape'];
const slotsOf=()=>EQ.filter(s=>s!=='shield'||cls().shield);
function slotTabs(b,again){const tabs=el('div',{className:'tabs'},b);for(const k of slotsOf()){const t=el('button',{textContent:SLOT_NAME[k],onclick:()=>{tab=k;again()}},tabs);t.setAttribute('aria-pressed',k===tab)}}
let sel=null,invMsg='';
const selId=()=>!sel?null:sel.k==='e'?S.eq[sel.slot]:bag()[sel.i];
function equipFrom(i){const b=bag(),id=b[i],v=ITEMS[id];if(!id||v.lvl>S.lvl)return;const old=S.eq[v.slot];S.eq[v.slot]=id;b[i]=old||null;sel={k:'e',slot:v.slot};P.hp=Math.min(P.hp,maxHp());AUDIO.sfxEquip();save()}
function unequip(slot){const b=bag(),j=b.indexOf(null);if(j<0){invMsg='Сумка полна. Продай что-нибудь';return}b[j]=S.eq[slot];delete S.eq[slot];sel={k:'b',i:j};P.hp=Math.min(P.hp,maxHp());AUDIO.sfxEquip();save()}
function sellAt(i){const b=bag(),id=b[i],p=sellPrice(id);S.gold+=p;b[i]=null;sel=null;invMsg=`Продано: ${ITEMS[id].name} за ${fmtGold(p)} зол.`;AUDIO.sfxCoin();save()}
function cell(parent,id,label,on,fn){const c=el('button',{className:'cell',onclick:fn},parent);c.setAttribute('aria-pressed',!!on);
 if(id){const v=ITEMS[id];c.style.borderColor=RANKS[v.r].c;c.style.setProperty('--rc',RANKS[v.r].c);if(v.r===6)c.classList.add('is-s');else if(v.r===5)c.classList.add('is-myth');c.append(icon(id));c.title=v.name;if(S.up[id]&&v.slot==='weapon')el('span',{textContent:'+'+S.up[id]},c);if(v.lvl>S.lvl)c.classList.add('low')}else el('small',{textContent:label||''},c);return c}
function inventory(){const y=$('sbody').scrollTop,b=sheet('Инвентарь: '+cls().name,'inv'),stage=el('div',{id:'stage'},b),paper=el('div',{id:'paper'},stage),L=el('div',{className:'col'},paper),mid=el('div',{id:'mid'},paper),Rr=el('div',{className:'col'},paper);
 const pick=(s,col)=>cell(col,S.eq[s],SLOT_NAME[s],sel&&sel.k==='e'&&sel.slot===s,()=>{sel=S.eq[s]?{k:'e',slot:s}:null;inventory()});
 EQL.forEach(s=>pick(s,L));slotsOf().filter(s=>!EQL.includes(s)).forEach(s=>pick(s,Rr));
 const dc=el('canvas',{id:'doll',width:FW*2,height:FH*2,title:'Нажми, чтобы повернуть',onclick:()=>dollDir=(dollDir+1)%4},mid);dolls.push({cnv:dc,look:S,turn:1});
 const t=el('div',{className:'tabs'},mid);t.style.margin='0';el('button',{textContent:'Повернуть',onclick:()=>dollDir=(dollDir+1)%4},t);el('button',{textContent:'Удар',onclick:()=>dollHit=performance.now()},t);
 el('div',{className:'chips',innerHTML:`<span>Атака ${atk()}</span><span>Защита ${def()}</span><span>Здоровье ${maxHp()}</span>`},stage);
 const id=selId(),sf=$('sfoot'),card=(sf.hidden=false,el('div',{id:'detail'},sf));
 if(!id){card.className='hint';card.textContent=invMsg||'Нажми на вещь, чтобы рассмотреть, надеть или продать.'}
 else{const v=ITEMS[id],R=RANKS[v.r],row=el('div',{className:'row'+(v.r===6?' is-s':v.r===5?' is-myth':'')},card);row.append(icon(id));
  const old=sel.k==='b'&&S.eq[v.slot]?`<small>Сейчас надето: ${itemName(ITEMS[S.eq[v.slot]],S.eq[v.slot])}</small>`:'';
  el('div',{innerHTML:`<span style="color:${R.c}">${itemName(v,id)}</span><small${v.lvl>S.lvl?' style="color:var(--hp)"':''}>${R.name} · ${SLOT_NAME[v.slot]} · ур. ${v.lvl}</small><small>${statLine(v.slot==='weapon'?{...v,atk:upAtk(id,upOf(id))}:v)}</small>${old}`},row);
  if(v.set){const s=SETS[v.set],n=worn()[v.set]||0,d=el('div',{},card);d.style.marginTop='6px';el('b',{textContent:`Сет «${s.name}» ${n}/${Object.keys(s.pieces).length}`},d).style.color=RANKS[s.r].c;for(const need in s.bonus)el('small',{textContent:`${n>=need?'✓':'○'} ${need} части: ${bonusLine(s.bonus[need])}`},d).style.color=n>=need?'var(--ink)':''}
  if(invMsg)el('small',{textContent:invMsg},card);
  const bt=el('div',{className:'tabs'},card);
  if(sel.k==='e')el('button',{textContent:'Снять',onclick:()=>{unequip(sel.slot);inventory()}},bt);
  else{const i=sel.i;el('button',{textContent:v.lvl>S.lvl?`Надеть с ур. ${v.lvl}`:'Надеть',disabled:v.lvl>S.lvl,onclick:()=>{equipFrom(i);inventory()}},bt);el('button',{textContent:`Продать за ${fmtGold(sellPrice(id))}`,onclick:()=>{sellAt(i);inventory()}},bt)}}
 invMsg='';
 const bg=padBag(bag());el('div',{className:'bagh',innerHTML:`<span>Сумка ${bg.filter(Boolean).length}/${bg.length}</span><span class="goldp">${COIN_SVG}${fmtGold(S.gold)}</span>`},b);
 const grid=el('div',{id:'bagg'},b);bg.forEach((id,i)=>cell(grid,id,'',sel&&sel.k==='b'&&sel.i===i,()=>{sel=id?{k:'b',i}:null;inventory()}));
 const ownedScrolls=[0,1,2,3,4,5,6].filter(r=>scrollsOf(r)>0);
 if(ownedScrolls.length){const sr=el('div',{className:'scrolls-bar'},b);ownedScrolls.forEach(r=>{const p=el('span',{className:'sc-pill',title:`${SCROLL_NAME[r]} (боссы ${SCROLL_RANGES[r]})`},sr);p.style.borderColor=RANKS[r].c;p.style.color=RANKS[r].c;p.append(scrollIcon(r,48));el('b',{textContent:'×'+scrollsOf(r)},p)})}
 b.scrollTop=y}
function openStats(){const y=$('sbody').scrollTop,b=sheet('Характеристики: '+cls().name),C=cls();
 const need=S.lvl>=MAXLV?'максимум':`${S.xp}/${xpNeed(S.lvl)}`;
 el('p',{innerHTML:`<b>${C.name}</b> · ${C.role}<br><small>Уровень ${S.lvl} из ${MAXLV} · опыт ${need} · золото ${fmtGold(S.gold)}${(S.shards|0)?` · осколки Ашгара ${S.shards|0}`:''}</small>`},b);
 const row=(k,v,s)=>el('div',{className:'srow',innerHTML:`<span>${k}${s?`<small>${s}</small>`:''}</span><b>${v}</b>`},b);
 el('h3',{textContent:'Бой'},b);
 row('Здоровье',maxHp(),`100 + ${HP_LV} за уровень + 10 за выносливость${S.side==='heaven'?' · +10% Рай':''}`);row('Мана',maxMp(),`100 + ${MP_LV} за уровень + 5 за интеллект`);
 row(C.magic?'Магическая атака':'Физическая атака',atk(),(C.magic?'4 за интеллект':'3 за силу, 2 за ловкость')+(S.side==='hell'?' · +10% Ад':''));
 row('Защита',def(),'5 за силу плюс броня');row('Снижение урона',(mitig(def(),S.lvl)*100).toFixed(0)+'%','от врага твоего уровня');row('Шанс крита',(crit()*100).toFixed(1)+'%','0,5% за ловкость');
 if(S.lvl>=SIDE_LV||S.side||sideUnlocked()){el('h3',{textContent:'Фракция'},b);const fb=el('div',{className:'item'},b),fd=el('div',{},fb);
  if(S.side){fb.style.borderColor=S.side==='heaven'?'#7bd8ff':'#b66bff';el('b',{textContent:`${SIDE_NAME[S.side]} (навсегда)`},fd).style.color=S.side==='heaven'?'#9ee6ff':'#d4a0ff';
   el('small',{textContent:S.side==='heaven'?'+10% к силе умений · +10% HP · голубые рамки':'−1 с к перезарядке · +10% атаки · фиолетовые рамки'},fd)}
  else if(sideUnlocked())el('small',{textContent:'Печати Ашгара пали! Доступен единственный выбор: Ад или Рай.'},fd);
  else el('small',{textContent:'Сначала заверши финальный квест 49 ур. — убей Ашгара 10 раз.'},fd);
  el('button',{textContent:S.side?'Открыть':sideUnlocked()?'Выбрать':'Подробнее',onclick:openFaction},fb)}
 el('h3',{textContent:'Характеристики'},b);
 for(const k in STATS){const g=(C.grow[k]||0)*(S.lvl-1),w=gearStat(k);row(STATS[k],g+w,`за уровни ${g}, от вещей ${w}${C.grow[k]?` · +${C.grow[k]} за уровень`:''}`)}
 const n=worn();if(Object.keys(n).length){el('h3',{textContent:'Бонусы сетов'},b);
  for(const id in n){const s=SETS[id],box=el('div',{className:'item'},b),d=el('div',{},box);box.style.borderColor=RANKS[s.r].c;el('b',{textContent:`Сет «${s.name}» ${n[id]}/${Object.keys(s.pieces).length}`},d).style.color=RANKS[s.r].c;
   for(const need in s.bonus)el('small',{textContent:`${n[id]>=need?'✓':'○'} ${need} части: ${bonusLine(s.bonus[need])}`},d).style.color=n[id]>=need?'var(--ink)':''}}
 el('h3',{textContent:'Внешность'},b);const look=el('div',{className:'tabs'},b);
 el('button',{textContent:'Волосы',onclick:()=>{S.hair=(S.hair+1)%HAIRS.length;save();openStats()}},look);
 el('button',{textContent:'Причёска',onclick:()=>{S.style=((S.style||0)+1)%3;save();openStats()}},look);
 el('button',{textContent:'Кожа',onclick:()=>{S.skin=(S.skin+1)%SKINS.length;save();openStats()}},look);
 b.scrollTop=y}
/* ===== ФРАКЦИИ: РАЙ (ФЕЯ) И АД (БЕСЁНОК) ===== */
function drawSidePet(g,side,x,y,t,sc=1){
 g.save();g.translate(x,y);g.scale(sc,sc);
 if(side==='heaven'){
  const fl=Math.sin(t*13)*.22;
  /* мягкое бело-голубое сияние вокруг феи */
  const gr=g.createRadialGradient(0,-1,0,0,-1,7.5);
  gr.addColorStop(0,'rgba(255,255,220,.88)');gr.addColorStop(.45,'rgba(170,238,255,.42)');gr.addColorStop(1,'rgba(110,200,255,0)');
  g.fillStyle=gr;g.beginPath();g.arc(0,-1,7.5,0,7);g.fill();
  /* два голубых полупрозрачных крыла */
  for(const d of[-1,1]){
   g.save();g.translate(d*.6,-2.2);g.rotate(d*(fl-.18));
   g.fillStyle='rgba(36,184,242,.88)';g.beginPath();
   g.moveTo(0,0);g.quadraticCurveTo(d*3.4,-3.6,d*6.0,-2.4);g.quadraticCurveTo(d*5.2,.8,d*2.0,1.2);g.closePath();g.fill();
   g.fillStyle='rgba(175,246,255,.85)';g.beginPath();
   g.moveTo(0,.1);g.quadraticCurveTo(d*2.6,-2.4,d*4.6,-1.6);g.quadraticCurveTo(d*3.6,.3,d*1.4,.6);g.closePath();g.fill();
   g.restore()}
  /* вытянутое светящееся бело-жёлтое тело феи */
  g.fillStyle='#f8f99a';g.beginPath();
  g.moveTo(-.9,-2.4);g.quadraticCurveTo(-1.3,.6,-.3,4.2);g.quadraticCurveTo(0,5.1,.3,4.2);g.quadraticCurveTo(1.3,.6,.9,-2.4);g.closePath();g.fill();
  g.fillStyle='#ffffff';g.beginPath();g.ellipse(0,-1.0,.55,1.8,0,0,7);g.fill();
  /* крошечная головка с тёплым румянцем */
  g.fillStyle='#ffe8dc';g.beginPath();g.arc(0,-3.4,1.02,0,7);g.fill();
  g.fillStyle='#f8e2b8';g.beginPath();g.arc(0,-3.75,1.04,Math.PI,0);g.fill();
  g.fillStyle='#6c8aa0';g.fillRect(-.48,-3.38,.28,.28);g.fillRect(.2,-3.38,.28,.28);
  /* звёздная пыльца под феей */
  for(let i=0;i<4;i++){const ph=(t*1.6+i*.25)%1,sx=Math.sin(t*3+i*2.1)*(1.6+ph*1.2),sy=1.8+ph*4.2;
   g.globalAlpha=(1-ph)*.9;g.fillStyle=i%2?'#ffffff':'#b8f4ff';g.fillRect(sx-.4,sy-.4,.85,.85)}
 }else if(side==='hell'){
  const bob=Math.sin(t*9)*.22;
  /* мягкое тёплое огненно-красное сияние */
  const gr=g.createRadialGradient(0,-.8,0,0,-.8,6.8);
  gr.addColorStop(0,'rgba(255,165,115,.62)');gr.addColorStop(.5,'rgba(255,68,68,.26)');gr.addColorStop(1,'rgba(160,20,20,0)');
  g.fillStyle=gr;g.beginPath();g.arc(0,-.8,6.8,0,7);g.fill();
  /* маленькое пузатое тельце, ручки и ножки с копытцами */
  g.fillStyle='#d94a3f';g.beginPath();g.ellipse(0,1.7+bob*.4,1.65,1.85,0,0,7);g.fill();
  g.fillStyle='#ff8a66';g.beginPath();g.ellipse(0,1.8+bob*.4,.85,1.0,0,0,7);g.fill();
  g.strokeStyle='#b82e28';g.lineWidth=.85;g.lineCap='round';
  g.beginPath();g.moveTo(-1.3,1.2);g.lineTo(-2.7,2.1+bob);g.moveTo(1.3,1.2);g.lineTo(2.7,2.1-bob);g.stroke();
  g.beginPath();g.moveTo(-.9,3.2);g.lineTo(-1.2,4.7);g.moveTo(.9,3.2);g.lineTo(1.2,4.7);g.stroke();
  g.fillStyle='#4a1414';g.fillRect(-1.55,4.45,.75,.6);g.fillRect(.8,4.45,.75,.6);
  /* большая милая красно-розовая голова-шлем как на скрине */
  g.fillStyle='#b82c32';g.beginPath();g.ellipse(0,-1.8,3.6,2.75,0,0,7);g.fill();
  g.fillStyle='#ff5e68';g.beginPath();g.ellipse(0,-1.95,3.25,2.4,0,0,7);g.fill();
  g.fillStyle='#ff8e8c';g.beginPath();g.ellipse(-.5,-2.85,1.9,.95,-.15,0,7);g.fill();
  /* боковые щитки-ушки и знак V на лбу */
  for(const d of[-1,1]){g.fillStyle='#c93b44';g.fillRect(d>0?2.6:-3.6,-2.35,1.0,1.95)}
  g.strokeStyle='#a82832';g.lineWidth=.38;g.beginPath();g.moveTo(-1.1,-3.6);g.lineTo(0,-2.75);g.lineTo(1.1,-3.6);g.stroke();
  /* прищуренные хитрые глазки и аккуратная улыбка */
  g.strokeStyle='#3d0d14';g.lineWidth=.44;g.lineCap='round';g.beginPath();
  g.moveTo(-2.2,-1.85);g.lineTo(-.95,-1.35);g.moveTo(2.2,-1.85);g.lineTo(.95,-1.35);g.stroke();
  g.lineWidth=.38;g.beginPath();g.moveTo(-.95,-.58);g.quadraticCurveTo(0,-.15,.95,-.58);g.stroke();
  /* искра рядом с бесёнком */
  const ph=(t*1.9)%1;g.globalAlpha=(1-ph)*.9;g.fillStyle='#ff9a52';
  g.fillRect(Math.sin(t*5)*3.4-0.35,-3.5-ph*3,.7,.7)}
 g.restore()}
function pickSide(side){
 if(S.side){toast('Фракцию можно выбрать только один раз');return}
 if(S.lvl<SIDE_LV||!sideUnlocked()){toast('Сначала выполни квест 49 ур.: убей Ашгара 10 раз');return}
 S.side=side;P.hp=maxHp();P.mp=maxMp();save();refreshSlots();AUDIO.sfxFaction(side);
 toast(side==='heaven'?'Путь выбран навсегда: Рай':'Путь выбран навсегда: Ад');openFaction()}
function openFaction(){const b=sheet('Фракция: Ад и Рай');
 if(!S.side&&S.lvl<SIDE_LV){el('p',{textContent:`Выбор стороны открывается после финального квеста ${SIDE_LV} уровня — «Десять печатей Ашгара» (убить Ашгара 10 раз). Сейчас у тебя ${S.lvl} уровень.`},b);return}
 if(!S.side&&!sideUnlocked()){
  const q=S.q[S.cls],Qq=QUESTS[q.i],isLast=Qq&&Qq.unlockSide;
  el('p',{textContent:`Чтобы выбрать Рай или Ад, выполни у старосты финальный квест ${SIDE_LV} уровня «Десять печатей Ашгара» — победи Водного дракона Ашгара 10 раз.`},b);
  if(isLast&&q.on)el('p',{textContent:`Текущий прогресс: ${q.n} из ${Qq.n}.`,className:'qnote'},b);
  else if(isLast)el('p',{textContent:'Квест уже ждёт тебя у старосты в любом городе!'},b);
  else el('p',{textContent:'Сначала заверши предыдущие задания цепочки у старосты.'},b);
  return}
 el('p',{textContent:S.side?`Твоя сторона: ${SIDE_NAME[S.side]}. Выбор сделан навсегда и изменить его нельзя. Спутник летает справа возле ника героя.`:'Выбери сторону — Рай или Ад. Внимание: выбор делается ТОЛЬКО ОДИН РАЗ и навсегда!'},b);
 const g=el('div',{className:'fcards'},b);
 [['heaven','Рай','Белая фея с голубыми крыльями',['Светло-голубые рамки умений','+10% к силе умений','+10% к здоровью']],
  ['hell','Ад','Красный бесёнок',['Фиолетовые рамки умений','−1 с к перезарядке всех умений','+10% к атаке']]].forEach(([k,title,sub,perks])=>{
  const on=S.side===k,locked=!!S.side&&!on,card=el('button',{className:'fcard f-'+k+(on?' on':'')+(locked?' locked':''),disabled:!!S.side,onclick:()=>pickSide(k)},g);
  const cnv=el('canvas',{width:128,height:128,className:'fpet'},card);dolls.push({cnv,side:k});
  el('b',{textContent:title},card);el('small',{textContent:sub},card);
  const ul=el('div',{className:'fperks'},card);perks.forEach(p=>el('span',{textContent:p},ul));
  el('em',{className:'fbtn',textContent:on?'Выбрано навсегда':locked?'Недоступно':'Выбрать навсегда'},card)})}
const IC={bag:'<path d="M6 8h12l1 12H5L6 8zM9 8V6a3 3 0 016 0v2"/>',star:'<path d="M12 3l2.5 6 6.5.5-5 4.2 1.7 6.3L12 16.5 6.3 20l1.7-6.3-5-4.2 6.5-.5z"/>',shield:'<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',map:'<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',vol:'<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 010 7"/><path d="M19 6a8.5 8.5 0 010 12"/>',mute:'<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9l5 6M21 9l-5 6"/>'};
function openAudio(){const b=sheet('Звук и музыка','sm'),c=AUDIO.cfg;
 el('p',{textContent:'Готическая музыка подстраивается под города, поля и битвы с боссами.'},b);
 const row=el('div',{className:'aud-row'},b);
 el('span',{textContent:c.on?'Состояние: включено':'Состояние: выключено'},row);
 el('button',{className:c.on?'pri':'',textContent:c.on?'Выключить всё':'Включить всё',onclick:()=>{AUDIO.toggle();openAudio()}},row);
 const slider=(lbl,val,onCh)=>{const w=el('label',{className:'aud-sl'},b),h=el('div',{className:'aud-slh'},w);el('span',{textContent:lbl},h);const v=el('b',{textContent:Math.round(val*100)+'%'},h);const r=el('input',{type:'range',min:0,max:100,value:Math.round(val*100)},w);r.oninput=()=>{const nv=Number(r.value)/100;v.textContent=r.value+'%';onCh(nv)};return r};
 slider('Музыка',c.music,v=>AUDIO.setMusicVol(v));
 slider('Звуки боя и эффекты',c.sfx,v=>AUDIO.setSfxVol(v));
 el('button',{className:'big',textContent:'Проверить звук боя',onclick:()=>{AUDIO.unlock();AUDIO.sfxHit(true,true)}},b)}
function openMenu(){const b=sheet('Меню'),C=cls();
 const hd=el('div',{className:'hero'},b);el('b',{textContent:hero()},hd);el('small',{innerHTML:`${C.name} · ур. ${S.lvl}${S.side?` · ${SIDE_NAME[S.side]}`:''} · <span class="goldi">${COIN_SVG}${fmtGold(S.gold)}</span>${(S.shards|0)||S.lvl>=38?` · <span class="shardi">${SHARD_SVG}${S.shards|0}</span>`:''}`},hd);
 const xb=el('div',{className:'bar'},hd);el('i',{style:`background:var(--gold);width:${S.lvl>=MAXLV?100:S.xp/xpNeed(S.lvl)*100}%`},xb);
 const g=el('div',{className:'tiles'},b),pts=points(),
 tile=(ic,t,s,fn,cl,badge)=>{const x=el('button',{className:'tile '+(cl||''),onclick:fn},g);x.innerHTML=`<svg viewBox="0 0 24 24">${IC[ic]}</svg><b>${t}</b>${s?`<small>${s}</small>`:''}${badge?`<span class="pill on">${badge}</span>`:''}`};
 tile('bag','Инвентарь','Снаряжение и сумка',inventory);
 tile('star','Умения','Изучай навыки',openSkills,'',pts>0?pts:0);
 tile('shield','Герой','Характеристики',openStats);
 tile('map','Карта','Мир и города',()=>{mapSel=null;openMap()});
 if(S.lvl>=SIDE_LV||S.side||sideUnlocked())tile('star',S.side?`Фракция: ${SIDE_NAME[S.side]}`:'Фракция: Ад / Рай',S.side?(S.side==='heaven'?'Навсегда · фея':'Навсегда · бесёнок'):sideUnlocked()?'Выбери раз и навсегда':'Квест: Ашгар 10 раз',openFaction,S.side?'side-t-'+S.side:'side-t-pick',canPickSide()?'!':0);
 if(S.stone|0)tile('map','Камень телепорта','Осталось: '+S.stone,stoneUse);
 if((S.xpStone|0)||(S.xpBuff||0)>0){const x=el('button',{className:'tile tile-xpstone',onclick:xpStoneUse},g);x.innerHTML=`<img class="xp-stone-tile" src="${XP_STONE_IMG}" alt=""><b>Камень познания</b><small>${S.xpBuff>0?`Активен: ${fmtT(S.xpBuff)} · В сумке: ${S.xpStone|0}`:`Осталось: ${S.xpStone|0}`}</small>`}
 tile(AUDIO.cfg.on?'vol':'mute','Звук и музыка',AUDIO.cfg.on?`Муз. ${Math.round(AUDIO.cfg.music*100)}% · Эфф. ${Math.round(AUDIO.cfg.sfx*100)}%`:'Выключено',openAudio);
 tile('star','Свет и погода',LIGHT.on?'Включено':'Выключено',()=>{LIGHT.on=!LIGHT.on;try{localStorage.setItem('alder_fx',LIGHT.on?'1':'0')}catch(e){}shut();openMenu()});
 tile('user','Аккаунт',onlineHooks.getAccountLabel?onlineHooks.getAccountLabel():'Онлайн и облако',()=>{shut();if(onlineHooks.onOpenAccount)onlineHooks.onOpenAccount()});
 tile('user','Выбор героя','',()=>{save();shut();showSelect()},'wide')}
let shopRank=0;
let shopMsg='';
function shop(){const y=$('sbody').scrollTop,b=sheet((curNpc?curNpc.name:'Лавка')+': лавка');if(tab==='shield'&&!cls().shield)tab='weapon';
 el('p',{textContent:shopMsg||`Твоё золото: ${fmtGold(S.gold)}. Свободно в сумке: ${bag().filter(i=>!i).length}. Фиолетовое и выше здесь не продаётся.`},b);const rt=el('div',{className:'tabs'},b);
 ['Серое','Зелёное','Синие сеты'].forEach((n,r)=>{const t=el('button',{textContent:n,onclick:()=>{shopRank=r;shopMsg='';shop()}},rt);t.style.color=RANKS[r].c;t.setAttribute('aria-pressed',r===shopRank)});slotTabs(b,()=>{shopMsg='';shop()});
 const list=all(v=>v.r===shopRank&&v.slot===tab).sort((a,c)=>ITEMS[a].lvl-ITEMS[c].lvl);
 if(!list.length)el('p',{textContent:'Всё из этого раздела уже у тебя.'},b);
 list.forEach(id=>{const p=ITEMS[id].price;itemRow(b,id,`${fmtGold(p)} зол.`,()=>{if(!give(id)){shopMsg='Сумка полна. Продай что-нибудь в инвентаре.';return shop()}S.gold-=p;shopMsg='Куплено: '+ITEMS[id].name;save();shop()},S.gold<p)});b.scrollTop=y}
const STONE_PRICE=5000,XP_STONE_PRICE=1000,XP_BUFF_SEC=1800,XP_BUFF_MULT=1.5,XP_STONE_IMG='/assets/aistudio/images__21__2ae616c2.jpeg';
let xpSaveT=0;
function supplyShop(){const b=sheet((curNpc?curNpc.name:'Торговец')+': припасы');
 el('p',{textContent:shopMsg||`Золото: ${fmtGold(S.gold)}. Камней телепорта: ${S.stone|0}. Камней познания: ${S.xpStone|0}.${S.xpBuff>0?` Бафф опыта: ${fmtT(S.xpBuff)}.`:''}`},b);shopMsg='';
 const row=el('div',{className:'item'},b),ic=cv(48,48),g=ic.getContext('2d');const gr=g.createRadialGradient(20,18,2,24,24,26);gr.addColorStop(0,'#d8f6ff');gr.addColorStop(.35,'#4aa8ff');gr.addColorStop(1,'#10246a');g.fillStyle=gr;g.beginPath();g.moveTo(24,3);g.lineTo(40,16);g.lineTo(36,40);g.lineTo(24,46);g.lineTo(11,40);g.lineTo(8,16);g.closePath();g.fill();g.strokeStyle='#0a1238';g.lineWidth=2;g.stroke();g.strokeStyle='#ffffff99';g.beginPath();g.moveTo(24,6);g.lineTo(24,44);g.moveTo(10,18);g.lineTo(38,18);g.stroke();
 ic.style.cssText='width:44px;height:44px;flex:none';row.append(ic);
 el('div',{innerHTML:'Камень телепорта<small>Одноразово переносит в любую открытую локацию. Использовать: Меню → Камень телепорта.</small>'},row);
 el('button',{textContent:`${fmtGold(STONE_PRICE)} зол.`,disabled:S.gold<STONE_PRICE,onclick:()=>{S.gold-=STONE_PRICE;S.stone=(S.stone|0)+1;shopMsg='Куплен камень телепорта';save();supplyShop()}},row);
 const xrow=el('div',{className:'item'},b);
 el('img',{className:'xp-stone-ic',src:XP_STONE_IMG,alt:'Камень познания'},xrow);
 el('div',{innerHTML:'Камень познания<small>Даёт эффект на 30 минут: +50% к получаемому опыту. Использовать: Меню → Камень познания.</small>'},xrow);
 el('button',{textContent:`${fmtGold(XP_STONE_PRICE)} зол.`,disabled:S.gold<XP_STONE_PRICE,onclick:()=>{S.gold-=XP_STONE_PRICE;S.xpStone=(S.xpStone|0)+1;shopMsg='Куплен камень познания';save();supplyShop()}},xrow)}
function stoneUse(){const b=sheet('Камень телепорта');el('p',{textContent:`Камней: ${S.stone|0}. Один камень переносит в любую локацию, где ты уже бывал.`},b);
 if(!(S.stone|0)){el('p',{textContent:'Камни продают торговцы припасами в городах.'},b);return}
 ZONES.forEach((z,i)=>{if(!S.seen.includes(i))return;const row=el('div',{className:'item'},b);el('div',{innerHTML:`${z.name}<small>${z.town?'Город':'Враги '+zlv(z)} ур.</small>`},row);
  if(i===S.zone)el('button',{textContent:'Ты здесь',disabled:true},row);else el('button',{textContent:'Телепорт',onclick:()=>{S.stone--;save();shut();P.buffs=[];P.shield=0;goTo(i)}},row)})}
function xpStoneUse(){const b=sheet('Камень познания');
 const top=el('div',{className:'item'},b);
 el('img',{className:'xp-stone-ic',src:XP_STONE_IMG,alt:'Камень познания'},top);
 el('div',{innerHTML:`Камней: ${S.xpStone|0}<small>${S.xpBuff>0?`Эффект активен: +50% опыта (осталось ${fmtT(S.xpBuff)})`:'Эффект не активен.'}</small>`},top);
 el('p',{textContent:'На 30 минут увеличивает весь получаемый опыт на 50%. Эффект сохраняется при телепортации и перезаходе.'},b);
 if(!(S.xpStone|0)){el('p',{textContent:'Камни познания продают торговцы припасами в городах.'},b);return}
 el('button',{className:'big pri',textContent:S.xpBuff>0?'Обновить до 30 мин. (+50% опыта)':'Активировать (+50% опыта, 30 мин.)',onclick:()=>{S.xpStone--;S.xpBuff=XP_BUFF_SEC;xpSaveT=0;AUDIO.sfxXpStone();save();shut();toast('Камень познания: +50% опыта на 30 мин.','#ff96a8')}},b)}
function pvpShop(){const b=sheet((curNpc?curNpc.name:'Торговец')+': снаряжение ранга S');
 const sh=S.shards|0;
 el('p',{innerHTML:shopMsg||`<span class="shardi">${SHARD_SVG}<b>Осколки Ашгара: ${sh}</b></span> · Каждая вещь ранга S стоит <b>1 осколок</b>. Осколки падают с Водного дракона Ашгара по 1 за убийство.`},b);shopMsg='';
 const list=all(v=>v.pvp).sort((a,c)=>ITEMS[a].lvl-ITEMS[c].lvl);if(!list.length)el('p',{textContent:'Для твоего класса пока ничего нет или всё уже куплено.'},b);
 list.forEach(id=>{itemRow(b,id,'1 осколок',()=>{if(!give(id)){shopMsg='Сумка полна. Продай что-нибудь в инвентаре.';return pvpShop()}S.shards=Math.max(0,(S.shards|0)-1);shopMsg='Куплено: '+ITEMS[id].name;save();pvpShop()},sh<1)})}
let questOutro='';
function questDialog(){const q=S.q[S.cls],Qq=QUESTS[q.i],b=sheet(curNpc?curNpc.name:'Староста'),say=t=>el('p',{textContent:t},b);
 if(questOutro){el('div',{className:'qstory',textContent:questOutro},b);questOutro=''}
 if(!Qq){
  if(!S.side&&sideUnlocked()){
   say('Ты разбил все десять печатей Ашгара! Посланец Рая и вестник Ада уже ждут твоего решения. Помни: сторону можно выбрать только один раз.');
   el('button',{className:'big pri',textContent:'Выбрать сторону: Ад или Рай',onclick:openFaction},b);
   return}
  say(S.side?`Легенда о твоём пути под знаменем «${SIDE_NAME[S.side]}» звучит по всей Осиновой долине. Ашгар ещё вернётся — добывай с него осколки для снаряжения ранга S!`:'Ты прошёл всю цепочку. Ашгар ещё вернётся — с него падают осколки для снаряжения ранга S.');
  return}
 if(Qq.chapter)el('div',{className:'qchap',textContent:Qq.chapter},b);
 el('h3',{textContent:`Задание ${q.i+1} из ${QUESTS.length}: ${Qq.title}`},b);
 if(Qq.intro)el('div',{className:'qstory',textContent:Qq.intro},b);
 const z=ZONES[Qq.z];say(`Локация «${z.name}». ${Qq.kind==='boss'?(Qq.n>1?`Победи: ${z.boss[0]} (${Qq.n} раз).`:`Победи: ${z.boss[0]}.`):`Победи врагов: ${Qq.n}.`} Нужен уровень ${Qq.lvl}.`);
 const rw=Qq.reward(S.cls),rg=Qq.gold||Qq.lvl*40,rxp=Math.round(qXp(Qq)*(S.xpBuff>0?XP_BUFF_MULT:1));
 say('Награда:');
 rw.forEach(i=>itemRow(b,i,'Награда',()=>{},true));
 el('div',{className:'chips',innerHTML:`<span class="up">+${fmtGold(rg)} зол.</span><span class="up">+${rxp} опыта${S.xpBuff>0?' (+50%)':''}</span>${Qq.unlockSide?'<span class="qside">Открывает выбор: Ад / Рай (навсегда)</span>':''}`},b);
 if(S.lvl<Qq.lvl)say(`Возвращайся, когда достигнешь уровня ${Qq.lvl}.`);
 else if(!q.on)el('button',{className:'big pri',textContent:'Взять задание',onclick:()=>{q.on=1;q.n=0;AUDIO.sfxQuest(false);save();shut()}},b);
 else if(q.n<Qq.n)say(`Выполнено ${q.n} из ${Qq.n}.`);
 else el('button',{className:'big pri',textContent:'Получить награду',onclick:()=>{rw.forEach(i=>give(i,true));S.gold+=rg;S.xp+=rxp;const lvUp=levelUp();questOutro=Qq.outro||'';if(Qq.unlockSide){S.sideUnlock=S.sideUnlock||{};S.sideUnlock[S.cls]=1}q.i++;q.on=0;q.n=0;AUDIO.sfxQuest(true);if(lvUp)AUDIO.sfxLevelUp();save();refreshSlots();toast(Qq.unlockSide?'Выбор Ада и Рая открыт!':lvUp?`Новый уровень: ${S.lvl}!`:`+${rxp} опыта и награда в сумке`);questDialog()}},b)}
let smithMsg='',smithColor='';
function smithy(){const y=$('sbody').scrollTop,b=sheet((curNpc?curNpc.name:'Кузнец')+': заточка'),id=S.eq.weapon;
 if(!id){el('p',{textContent:'Надень оружие, и я им займусь.'},b);return}
 const v=ITEMS[id],r=v.r,R=RANKS[r],n=upOf(id),top=el('div',{id:'smithrow'},b);
 dolls.push({cnv:el('canvas',{id:'forge',width:(FW+32)*2,height:(FH+32)*2},top),look:S,up:true});
 itemRow(b,id,'В руках',()=>{},true);
 el('p',{textContent:smithMsg||'Заточка усиливает оружие и зажигает клинок: синий → фиолетовый → пылающий алый (+12).'},b).style.color=smithColor;
 if(n>=MAXUP)el('p',{textContent:`Оружие заточено на +${MAXUP}. Выше некуда.`},b);
 else{const cost=upCost(id),ch=UP_CHANCE[n],sc=scrollsOf(r),okGold=S.gold>=cost,okScr=sc>=1;
  const req=el('div',{className:'smith-req'},b);
  req.append(scrollIcon(r,64));
  const ri=el('div',{},req);
  el('b',{textContent:`+${n} → +${n+1} · атака ${upAtk(id,n)} → ${upAtk(id,n+1)}`},ri);
  el('small',{innerHTML:`Нужен: <span style="color:${R.c}">${SCROLL_NAME[r]}</span> (есть <b style="color:${okScr?'#80f09e':'var(--hp)'}">${sc}</b>)`},ri);
  el('small',{innerHTML:`Цена: <b style="color:${okGold?'#f5dc96':'var(--hp)'}">${fmtGold(cost)}</b> монет (есть ${fmtGold(S.gold)}) · шанс ${ch}%`},ri);
  el('small',{textContent:n>=6?'При неудаче заточка упадёт на 1.':'При неудаче заточка сохранится.'},ri);
  el('button',{id:'sharpen',textContent:!okScr?`Нет свитка (${R.name})`:!okGold?'Не хватает монет':'Заточить',disabled:!okGold||!okScr,onclick:()=>{
   if(scrollsOf(r)<1||S.gold<cost)return;
   S.gold-=cost;addScroll(r,-1);
   if(Math.random()*100<ch){S.up[id]=n+1;smithMsg=`Успех: теперь +${n+1}`;smithColor=glowPal(r===6)[n+1];AUDIO.sfxForge(true)}
   else{S.up[id]=n>=6?n-1:n;smithMsg=n>=6?`Неудача: заточка упала до +${n-1}`:'Неудача: свиток и монеты потрачены';smithColor='var(--hp)';AUDIO.sfxForge(false)}
   save();smithy()}},b)}
 /* краткая таблица своих свитков и откуда падают */
 el('h3',{textContent:'Свитки заточки (50% с боссов, 1–2 шт.)'},b);
 const st=el('div',{className:'scroll-list'},b);
 for(let i=0;i<7;i++){const Ri=RANKS[i],row=el('div',{className:'sc-row'+(i===r?' cur':'')},st);
  row.append(scrollIcon(i,48));
  const inf=el('div',{},row);
  el('span',{textContent:SCROLL_NAME[i]},inf).style.color=Ri.c;
  el('small',{textContent:`Боссы ${SCROLL_RANGES[i]} · ${UP_COST[i]} монет`},inf);
  el('b',{textContent:scrollsOf(i)+' шт.'},row).style.color=scrollsOf(i)>0?Ri.c:'#7c7162'}
 b.scrollTop=y}
/* ===== МИР: карта, телепорты, привязка, корабль ===== */
const zlv=z=>z.lv[0]===z.lv[1]?`${z.lv[0]}`:`${z.lv[0]}–${z.lv[1]}`;
const isTown=z=>!!ZONES[z].town;
const NODES={0:[12,10],1:[31,10],2:[50,10],3:[50,28],4:[50,46],5:[31,46],6:[12,46],7:[12,64],8:[28,82],9:[54,82],10:[80,82],11:[88,20],12:[88,42],13:[70,42],14:[70,22],15:[88,10]};
const SEA=[[ZV,ZI]];let mapSel=null;
function openMap(){const b=sheet('Карта'),sel=mapSel!=null?mapSel:S.zone;
 el('p',{textContent:'Нажми на место, чтобы узнать о нём. Телепорты открывает Мастер порталов в любом городе.'},b);
 const wrap=el('div',{id:'wmap'},b),lines=[...LINKS.map(([x,y])=>[x,y,0]),...SEA.map(([x,y])=>[x,y,1])];
 wrap.insertAdjacentHTML('beforeend',`<svg viewBox="0 0 100 100" preserveAspectRatio="none">${lines.map(([x,y,d])=>`<line x1="${NODES[x][0]}" y1="${NODES[x][1]}" x2="${NODES[y][0]}" y2="${NODES[y][1]}" ${d?'stroke-dasharray="3 2.5" class="sea"':''}/>`).join('')}</svg>`);
 ZONES.forEach((z,i)=>{const seen=S.seen.includes(i),n=el('button',{className:'node'+(isTown(i)?' town':'')+(i===S.zone?' here':'')+(seen?'':' unk')+(i===sel?' sel':''),onclick:()=>{mapSel=i;openMap()}},wrap);
  n.style.left=NODES[i][0]+'%';n.style.top=NODES[i][1]+'%';
  n.innerHTML=`<b>${i===0?'Старт':isTown(i)?'Город':zlv(z)}</b><small>${seen?z.name:'???'}</small>${i===S.home?'<i class="flag">⚑</i>':''}`;
  n.setAttribute('aria-label',seen?z.name:'неизвестное место')});
 const z=ZONES[sel],seen=S.seen.includes(sel),box=el('div',{id:'detail'},b);
 if(!seen){box.textContent='Ты ещё не был здесь. Дойди до этого места пешком.';return}
 const row=(t)=>el('small',{textContent:t},box);
 el('div',{textContent:z.name+(sel===S.zone?' · ты здесь':'')},box);
 row(z.town?`Город · ${z.island?'остров':'материк'}`:`Враги ${z.mobs[0][2]}–${z.mobs[1][2]} · ${z.raid?'рейд-босс':'босс'}: ${z.boss[0]}, ур. ${z.boss[1]}`);
 if(!z.town)row(`Качаться: уровни ${zlv(z)}`);
 row(`Портал: ${S.tp.includes(sel)?'открыт':z.tp?`закрыт, открытие ${z.tp} зол.`:'открыт'}`);
 if(sel===S.home)row('Здесь ты воскреснешь после смерти');
 if(z.island&&!S.ship)row('Остров откроет капитан в Приливном причале');
 el('p',{textContent:'⚑ место воскрешения · золотая рамка: ты здесь'},b).style.fontSize='12px'}
function tpMaster(){const b=sheet('Мастер порталов'),msg=el('p',{textContent:tpMsg||`Золото: ${fmtGold(S.gold)}. Открой портал за монеты, и потом он твой навсегда. Перенесу только туда, где ты уже бывал.`},b);tpMsg='';
 ZONES.forEach((z,i)=>{if(!S.seen.includes(i))return;const open=S.tp.includes(i),row=el('div',{className:'item'},b);
  el('div',{innerHTML:`${z.name}<small>${z.town?'Город':'Враги '+zlv(z)} ур.</small>`},row);
  const go=()=>{if(i===S.zone)return;shut();P.buffs=[];P.shield=0;goTo(i)};
  if(i===S.zone)el('button',{textContent:'Ты здесь',disabled:true},row);
  else if(open)el('button',{textContent:'Телепорт',onclick:go},row);
  else el('button',{textContent:`Открыть ${fmtGold(z.tp)}`,disabled:S.gold<z.tp,onclick:()=>{S.gold-=z.tp;S.tp.push(i);tpMsg=`Портал «${z.name}» открыт`;save();tpMaster()}},row);
  if(i===S.zone&&!open)el('button',{textContent:`Открыть ${fmtGold(z.tp)}`,disabled:S.gold<z.tp,onclick:()=>{S.gold-=z.tp;S.tp.push(i);tpMsg=`Портал «${z.name}» открыт`;save();tpMaster()}},row)})}
let tpMsg='';
function innkeeper(n){const b=sheet(n.name),z=ZONES[S.zone];
 el('p',{textContent:S.home===S.zone?`Ты уже живёшь в «${z.name}». Здесь ты очнёшься после смерти.`:`Могу записать тебя в «${z.name}». После смерти ты очнёшься здесь, а не в далёкой деревне. Сейчас ты привязан к: «${ZONES[S.home].name}».`},b);
 el('button',{textContent:S.home===S.zone?'Уже привязан':'Привязаться к этому городу',disabled:S.home===S.zone,onclick:()=>{S.home=S.zone;save();toast('Теперь ты воскреснешь здесь');innkeeper(n)}},b)}
function captain(n){const b=sheet(n.name);
 if(S.zone===ZV){
  if(!S.ship){el('p',{textContent:`За морем лежит остров с Бухтой Чайки и логовом дракона. Проход на корабле стоит ${fmtGold(SHIP_PRICE)} золота, один раз и навсегда. У тебя ${fmtGold(S.gold)}.`},b);
   el('button',{textContent:`Купить проход · ${fmtGold(SHIP_PRICE)} зол.`,disabled:S.gold<SHIP_PRICE,onclick:()=>{S.gold-=SHIP_PRICE;S.ship=1;save();toast('Остров открыт');captain(n)}},b)}
  else{el('p',{textContent:'Корабль готов. Плывём на остров?'},b);el('button',{textContent:'Плыть на остров',onclick:()=>{shut();goTo(ZI,'ship')}},b)}}
 else{el('p',{textContent:'Вернуться в Приливный причал?'},b);el('button',{textContent:'Плыть назад',onclick:()=>{shut();goTo(ZV,'ship')}},b)}}
function dialog(n){curNpc=n;
 if(n.role==='shop')return shop();
 if(n.role==='quest')return questDialog();
 if(n.role==='smith')return smithy();
 if(n.role==='tp')return tpMaster();
 if(n.role==='supply')return supplyShop();
 if(n.role==='pvp')return pvpShop();
 if(n.role==='inn')return innkeeper(n);
 if(n.role==='ship')return captain(n);
 const b=sheet(n.name),say=t=>el('p',{textContent:t},b);
 if(n.role==='hero')say('Цепочка старосты ведёт с Говорящего Острова до самого 49 уровня. С Ашгара падают осколки — по 1 за каждый бой, и любая вещь ранга S стоит 1 осколок.');
 else{const z=ZONES[S.zone];say(`Ты в «${z.name}».`);
  for(const e of z.exits)say(`${SIDEN[e.side][0].toUpperCase()+SIDEN[e.side].slice(1)}: ${ZONES[e.to].name} (${ZONES[e.to].town?'город':'ур. '+zlv(ZONES[e.to])}).`);
  if(z.id==='port')say('Корабль на остров отходит с пирса. Спроси капитана.');
  say('Боссы стоят в глубине каждой локации. После смерти ты очнёшься в городе, к которому привязан у трактирщика.')}}
let curNpc=null;
const toggle=(name,fn)=>open&&open.startsWith(name)?shut():fn();
_on($('close'),'click',()=>{smithMsg='';smithColor=''});
$('menub').onclick=()=>open&&open.startsWith('Меню')?shut():openMenu();

/* ===== УПРАВЛЕНИЕ ===== */
const C=$('game'),ctx=C.getContext('2d');let Z=2,cam={x:0,y:0},W=200,H=300,dpr=1;
function resize(){dpr=Math.min(devicePixelRatio||1,2);const r=C.getBoundingClientRect();if(!r.width||!r.height)return;C.width=Math.max(1,Math.round(r.width*dpr));C.height=Math.max(1,Math.round(r.height*dpr));Z=Math.max(2,2*Math.round(C.width/440));W=C.width/Z;H=C.height/Z}
const _ro=new ResizeObserver(resize);_ro.observe(C);_cleanups.push(()=>_ro.disconnect());
_on(C,'pointerdown',e=>{const r=C.getBoundingClientRect(),x=(e.clientX-r.left)*dpr/Z+cam.x,y=(e.clientY-r.top)*dpr/Z+cam.y;
 P.target=null;P.talk=null;P.lootGo=null;const sx=P.x/T|0,sy=P.y/T|0;
 const w=mobs.find(w=>!w.dead&&Math.abs(w.x-x)<w.r+7&&Math.abs(w.y-w.r-y)<w.r+6),n=NPCS.find(n=>Math.abs(n.x-x)<13&&y>n.y-42&&y<n.y+6);
 if(w){P.target=w;P.path=[];return}
 const lb=loot.find(l=>Math.abs(l.x-x)<12&&y>l.y-16&&y<l.y+8);
 if(lb){if(dist(lb,P)<34)openLoot(lb);else{P.lootGo=lb;P.path=path(sx,sy,lb.x/T|0,lb.y/T|0,true,{avoidMobs:true,from:{x:P.x,y:P.y}})}return}
 if(n){P.talk=n;P.path=path(sx,sy,n.x/T|0,n.y/T|0,true,{avoidMobs:true,from:{x:P.x,y:P.y}});return}
 const tx=Math.max(0,Math.min(MW-1,x/T|0)),ty=Math.max(0,Math.min(MH-1,y/T|0));
 const endPos=free(x,y)?{x,y}:null;
 P.path=path(sx,sy,tx,ty,false,{avoidMobs:true,from:{x:P.x,y:P.y},endPos});
 fx.push({mark:1,x:endPos?endPos.x:(tx+.5)*T,y:endPos?endPos.y:(ty+.5)*T,life:.5})});
const keys={};_on(window,'keydown',e=>{if(e.target&&(e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'))return;if(!$('select').hidden)return;keys[e.code]=1;if(/^Digit[1-6]$/.test(e.code)&&!open)cast(+e.code[5]-1);if(e.code==='KeyI')toggle('Инвентарь',inventory);if(e.code==='Escape')shut()});
_on(window,'keyup',e=>{keys[e.code]=0});_on(window,'blur',()=>{for(const k in keys)keys[k]=0});

const free=(x,y)=>x>0&&y>0&&x<MW*T&&y<MH*T&&!solid[y/T|0][x/T|0];
function update(dt){
 toastT-=dt;if(toastT<0)$('toast').textContent='';lightTick(dt);
 if(fade){fade.t+=dt;if(!fade.done&&fade.t>=.28){fade.done=1;fade.go()}if(fade.t>=.56)fade=null;return}
 if(open||!$('select').hidden)return;
 slotEls.forEach(b=>b.left=Math.max(0,b.left-dt));
 for(let i=loot.length-1;i>=0;i--)if((loot[i].life-=dt)<=0)loot.splice(i,1);
 for(const b of P.buffs){b.t-=dt}if(P.buffs.some(b=>b.t<=0&&b.absorb))P.shield=0;P.buffs=P.buffs.filter(b=>b.t>0);
 if(S.xpBuff>0){S.xpBuff=Math.max(0,S.xpBuff-dt);xpSaveT+=dt;if(!S.xpBuff){xpSaveT=0;save();toast('Эффект Камня познания закончился')}else if(xpSaveT>=5){xpSaveT=0;save()}}
 P.mp=Math.min(maxMp(),P.mp+dt*(3+maxMp()*.012));P.cd-=dt;vfxUpdate(dt);P.swing-=dt;P.turn=Math.max(0,(P.turn||0)-dt);if(P.hitQ&&(P.hitQ.at-=dt)<=0){const q=P.hitQ;P.hitQ=null;if(q.t&&!q.t.dead)q.fn()}
 if(buff('regen'))P.hp=Math.min(maxHp(),P.hp+maxHp()*buff('regen')*dt*(1+pv('regen')/100));
 if(!mobs.some(w=>w.angry&&!w.dead))P.hp=Math.min(maxHp(),P.hp+dt*(4+maxHp()*.025)*(1+pv('regen')/100));
 let vx=(keys.KeyD||keys.ArrowRight||0)-(keys.KeyA||keys.ArrowLeft||0),vy=(keys.KeyS||keys.ArrowDown||0)-(keys.KeyW||keys.ArrowUp||0),moving=false;
 if(P.chan){const c=P.chan;vx=vy=0;P.path=[];P.talk=null;P.lootGo=null;c.t+=dt;c.hit+=dt;c.fx+=dt;P.swing=Math.max(P.swing,.2);
  if(c.fx>=1){c.fx=0;if(P.mp<mpCost(c.s)){toast('Не хватает маны');stopChan()}else{if(c.t>1.01)P.mp-=mpCost(c.s);skillFx(c.s,{x:c.x,y:c.y},mobs.filter(w=>!w.dead&&dist(w,c)<=c.s.r))}}
  if(P.chan&&c.hit>=2){c.hit=0;mobs.filter(w=>!w.dead&&dist(w,c)<=c.s.r).forEach(w=>strike(w,c.s.m*c.mul,c.s))}}
 const sp=62*dt*(1+buff('spd'));
 const px0=P.x,py0=P.y;
 if(vx||vy){P.path=[];P.target=null;P.talk=null;const l=Math.hypot(vx,vy);vx/=l;vy/=l;
  if(free(P.x+vx*sp+Math.sign(vx)*4,P.y))P.x+=vx*sp;if(free(P.x,P.y+vy*sp+Math.sign(vy)*3))P.y+=vy*sp;face(P.x+vx,P.y+vy);moving=true}
 else if(!P.chan){const t=P.target;
  if(t&&!t.dead){const d=dist(t,P),range=cls().range;
   if(d<range+t.r-10){P.path=[];face(t.x,t.y);if(P.cd<=0){P.cd=cls().cd/(1+buff('haste'));P.swing=P.swingMax=.5;P.swingSeq=(P.swingSeq||0)+1;if(onlineHooks.onImmediateAction)onlineHooks.onImmediateAction();P.hitQ={t,at:.5*.46,fn:()=>{AUDIO.sfxAttack(S.cls,range>30);if(range>30)attackFx(t,true);else attackFx(t,false);strike(t,1,{})}}}}
   else if(!P.path.length||(P.re=(P.re||0)-dt)<0){P.re=.4;P.path=path(P.x/T|0,P.y/T|0,t.x/T|0,t.y/T|0,true,{avoidMobs:true,ignoreMob:t,from:{x:P.x,y:P.y}});if(!P.path.length)P.path=[{x:t.x,y:t.y}]}}
  if(P.path.length){const n=P.path[0],dx=n.x-P.x,dy=n.y-P.y,d=Math.hypot(dx,dy);
   if(d<=sp){if(free(n.x,n.y)){P.x=n.x;P.y=n.y}P.path.shift()}
   else{const nx=P.x+dx/d*sp,ny=P.y+dy/d*sp;
    if(free(nx,P.y))P.x=nx;if(free(P.x,ny))P.y=ny;
    if(Math.hypot(P.x-px0,P.y-py0)<sp*.15)P.path.shift();
    face(n.x,n.y)}moving=true}
  else if(P.talk){const n=P.talk;P.talk=null;if(dist(n,P)<30){face(n.x,n.y);dialog(n)}}
  else if(P.lootGo){const l=P.lootGo;P.lootGo=null;if(loot.includes(l)&&dist(l,P)<40)openLoot(l)}}
 P.vx=dt>0?(P.x-px0)/dt:0;P.vy=dt>0?(P.y-py0)/dt:0;
 P.anim=moving?(P.anim||.001)+dt*16.5*(1+buff('spd')):0;
 for(const t of totems){t.t-=dt;t.tick-=dt;if(t.tick>0)continue;t.tick=1;const s=t.s;
  if(s.heal&&dist(t,P)<s.r)heal(maxHp()*s.heal*t.mul);
  if(s.m)mobs.forEach(w=>{if(!w.dead&&dist(w,t)<s.r){if(s.stun)w.stun=Math.max(w.stun,.6);hurt(w,roll(s.m*t.mul),'#ffd080')}})}
 for(let i=totems.length-1;i>=0;i--)if(totems[i].t<=0)totems.splice(i,1);
 const hidden=buff('stealth')>0;
 for(const w of mobs){w.t+=dt;w.cd-=dt;
  if(w.dead){w.dead-=dt;if(w.dead<=0){Object.assign(w,{dead:0,hp:w.max,x:w.hx,y:w.hy,angry:0,ret:0,retT:0,dot:0,stun:0,slow:0})}continue}
  w.stun-=dt;w.slow-=dt;w.moving=false;
  const d=dist(P,w),home=Math.hypot(w.hx-w.x,w.hy-w.y),leash=w.raid?160:130;
  if(w.ret){w.angry=0;w.dot=0;w.retT=(w.retT||0)+dt;
   if(w.hp<w.max)w.hp=Math.min(w.max,w.hp+w.max*.1*dt);
   const dx=w.hx-w.x,dy=w.hy-w.y,l=Math.hypot(dx,dy),rv=48*dt;
   if(l<=10||w.retT>5){w.x=w.hx;w.y=w.hy;w.hp=w.max;w.ret=0;w.retT=0}
   else{const nx=w.x+dx/l*rv,ny=w.y+dy/l*rv;if(free(nx,w.y)){w.x=nx;w.moving=true}if(free(w.x,ny)){w.y=ny;w.moving=true}w.flip=w.hx<w.x}
   continue}
  if(w.dot>0){w.dot-=dt;w.dotT-=dt;if(w.dotT<=0){w.dotT=w.dotI||1;hurt(w,w.dotD,w.dotC||'#9fe85a');if(w.dead)continue}}
  if(w.stun>0)continue;
  if(d<40&&!hidden)w.angry=1;
  if(w.angry&&(hidden||home>leash||d>leash+45)){w.angry=0;if(home>18||!hidden){w.ret=1;w.retT=0;w.dot=0;if(P.target===w)P.target=null;continue}}
  if(!w.angry&&w.hp<w.max)w.hp=Math.min(w.max,w.hp+w.max*.02*dt);
  let tx=w.hx+Math.sin(w.t*.4)*14,ty=w.hy+Math.cos(w.t*.3)*8,v=14;
  if(w.angry){tx=P.x+(w.x<P.x?-w.r-8:w.r+8);ty=P.y;v=38}
  if(w.slow>0)v*=.45;
  const dx=tx-w.x,dy=ty-w.y,l=Math.hypot(dx,dy);
  if(l>3){const nx=w.x+dx/l*v*dt,ny=w.y+dy/l*v*dt;if(free(nx,w.y)){w.x=nx;w.moving=true}if(free(w.x,ny)){w.y=ny;w.moving=true}}
  w.flip=(w.angry?P.x:tx)<w.x;
  if(w.angry&&d<w.r+14&&w.cd<=0){w.cd=w.raid?2:1.4;if(w.raid)fx.push({ring:1,x:P.x,y:P.y-8,r:28,c:'#ff8a30',life:.45});let dmg=Math.max(2,Math.round(w.dmg*(1-mitig(def(),w.lv))*(1-bonus('dr'))));
   let blocked=false;if(P.shield>0){const a=Math.min(P.shield,dmg);P.shield-=a;dmg-=a;blocked=true;num(P.x,P.y-30,'щит','#8fe0ff')}
   if(dmg){P.hp-=dmg;num(P.x,P.y-30,dmg,'#ff7a6a')}AUDIO.sfxPlayerHit(blocked&&!dmg);if(buff('thorns'))hurt(w,atk()*buff('thorns'),'#ffd45a')}}
 if(mobs.some(w=>!w.dead&&w.boss&&w.angry)){bossMusicHold=3.5;AUDIO.setTheme('boss')}
 else if(bossMusicHold>0){bossMusicHold=Math.max(0,bossMusicHold-dt);if(!bossMusicHold)AUDIO.setTheme(zoneTheme(S.zone))}
 if(P.hp<=0){AUDIO.sfxDeath();P.chan=null;Object.assign(P,{hp:maxHp(),mp:maxMp(),path:[],target:null,buffs:[],shield:0});loadZone(S.home);toast(`Ты очнулся в «${ZONES[S.home].name}»`);save();return}
 const ptx=P.x/T|0,pty=P.y/T|0,xe=CUR.exits.find(e=>ptx>=e.x&&ptx<e.x+e.w&&pty>=e.y&&pty<e.y+e.h);if(xe){P.path=[];P.target=null;goTo(xe.to,'exit')}
 for(const f of fx){f.life-=dt;if(f.t!==undefined){f.x+=f.vx*dt;f.y+=f.vy*dt;f.vy+=(f.kind==='heal'?18:f.kind==='crit'?54:38)*dt}}
 for(let i=fx.length-1;i>=0;i--)if(fx[i].life<=0)fx.splice(i,1);
 if(BOTS)BOTS.update(dt);
 for(const rp of remotePlayers){
  if(rp.swingT>0)rp.swingT=Math.max(0,rp.swingT-dt);
  if(rp.moving&&(rp.vx||rp.vy)){rp.tx+=rp.vx*dt;rp.ty+=rp.vy*dt}
  const dx=rp.tx-rp.rx,dy=rp.ty-rp.ry,d=Math.hypot(dx,dy);
  if(d>96){rp.rx=rp.x;rp.ry=rp.y;rp.tx=rp.x;rp.ty=rp.y}
  else if(d>0.8){const k=Math.min(1,dt*12);rp.rx+=dx*k;rp.ry+=dy*k}
  if(rp.moving||d>1.6)rp.anim=(rp.anim||0)+dt*16;
 }}

function label(t,x,y,c){ctx.font='7px Pangolin, system-ui';ctx.textAlign='center';ctx.lineWidth=2.2;ctx.lineJoin='round';ctx.strokeStyle='rgba(20,18,28,.54)';ctx.strokeText(t,x,y);ctx.fillStyle=c;ctx.fillText(t,x,y)}
function sprite(img,x,y,flip,sx=1){const k=img.k||1,w=img.width/2/k,h=img.height/2/k;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='medium';if(flip||sx!==1){ctx.save();ctx.translate(x+w/2,y);ctx.scale(flip?-sx:sx,1);ctx.drawImage(img,-w/2,0,w,h);ctx.restore()}else ctx.drawImage(img,x,y,w,h)}
const shadow=(x,y,r)=>sunShadow(x,y,r);
const oval=(x,y,rx,ry,c,fill)=>{ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,7);if(fill){ctx.fillStyle=c;ctx.fill()}else{ctx.strokeStyle=c;ctx.stroke()}};
function glowDot(x,y,r,c,al=1){ctx.globalAlpha=al;ctx.drawImage(glowSpr(c),x-r,y-r,r*2,r*2)}
function aura(look,x,y,t,front){const top=Math.max(-1,...Object.values(look.eq).map(i=>ITEMS[i]?.r??-1));if(top<3)return;const c=RANKS[top].c;
 ctx.save();ctx.globalCompositeOperation='lighter';
 if(!front){ctx.globalAlpha=.28+.1*Math.sin(t*3);ctx.drawImage(glowSpr(c),x-14,y-5.4,28,10.8);ctx.globalAlpha=.72;ctx.lineWidth=.7;oval(x,y,11+Math.sin(t*3),4.2,c);ctx.restore();return}
 for(let i=0;i<(top-2)*4;i++){const p=(t*.55+i*.37)%1,px=x+Math.sin(i*2.4+t)*(9+i%3*3),py=y-p*34;glowDot(px,py,i%3===0?2.4:1.6,c,(1-p)*.85)}ctx.restore()}
function fxPass(fr,x,y,flip,n,t,front){if(!n)return;ctx.save();ctx.translate(x-FW/4+(flip?FW/2:0),y-44);ctx.scale(flip?-.5:.5,.5);weaponFx(ctx,fr,n,t,front);ctx.restore()}
/* прогресс атаки 0..1 -> кадр 0..5: замах дольше, удар короткий */
function atkIdx(p){return p<.16?0:p<.36?1:p<.5?2:p<.62?3:p<.8?4:5}
const ASC=.87;/* герои и мобы чуть мельче: больше ощущение простора */
function actor(look,x,y,dir,f,flip,t,n=0,sx=1){const fr=frame(look,dir,f),fp=fr.pad||0;ctx.save();ctx.translate(x,y);ctx.scale(ASC,ASC);ctx.translate(-x,-y);shadow(x,y,9);upCircle(ctx,x,y,n,t,ITEMS[look.eq&&look.eq.weapon]?.r===6);aura(look,x,y,t,false);fxPass(fr,x,y,flip,n,t,false);sprite(fr,x-FW/4-fp/2,y-44-fp/2,flip,sx);fxPass(fr,x,y,flip,n,t,true);aura(look,x,y,t,true);ctx.restore()}
function drawTotem(o,t){const k=o.s.look,x=o.x,y=o.y,c={heal:'#7dff8a',fire:'#ff8a30',holy:'#ffe58a',trap:'#c9ced6'}[k];
 ctx.globalAlpha=.18+.08*Math.sin(t*5);oval(x,y,o.s.r,o.s.r*.5,c,1);ctx.globalAlpha=1;ctx.lineWidth=.6;oval(x,y,o.s.r,o.s.r*.5,c);
 if(k==='trap'){for(let i=-6;i<=6;i+=4)box(ctx,c,x+i,y-4,1.5,4);box(ctx,'#5a6070',x-8,y,17,2)}
 else if(k!=='holy'){box(ctx,'#1c1410',x-4,y-19,9,20);box(ctx,'#8a5a32',x-3,y-18,7,18);box(ctx,'#b07a45',x-5,y-14,11,5);box(ctx,'#1c1014',x-3,y-12.5,2,1.5);box(ctx,'#1c1014',x+2,y-12.5,2,1.5);box(ctx,c,x-2,y-23-Math.sin(t*6),5,5);box(ctx,'#fff',x-1,y-22-Math.sin(t*6),2,2)}}
/* задание выполнено: куда идти, чтобы сдать (староста в этой локации или выход к ближайшему городу) */
function questDone(){const q=S.q[S.cls],Qq=QUESTS[q.i];return!!(Qq&&q.on&&q.n>=Qq.n)}
function questTarget(){if(!questDone())return null;const n=NPCS.find(n=>n.role==='quest');if(n)return{x:n.x,y:n.y-6};
 const from=S.zone,prev=new Map([[from,null]]),qu=[from];let goal=null;
 while(qu.length){const z=qu.shift();if(z!==from&&ZONES[z].town){goal=z;break}for(const e of ZONES[z].exits)if(!prev.has(e.to)){prev.set(e.to,z);qu.push(e.to)}}
 if(goal==null)return null;let z=goal;while(prev.get(z)!==from&&prev.get(z)!==null)z=prev.get(z);
 const e=CUR.exits.find(e=>e.to===z);return e?{x:(e.x+e.w/2)*T,y:(e.y+e.h/2)*T,exit:ZONES[goal].name}:null}
function questRing(t){const p=.5+.5*Math.sin(t*4);ctx.globalAlpha=.3+.2*p;oval(P.x,P.y,13+p*2,5.5+p,'#ffd23c',1);ctx.globalAlpha=1;ctx.lineWidth=1.2;oval(P.x,P.y,13+p*2,5.5+p,'#fff2a0')}
function questArrow(q,t){const dx=q.x-P.x,dy=q.y-P.y,d=Math.hypot(dx,dy);if(d<26)return;const a=Math.atan2(dy,dx),r=24+Math.sin(t*5)*2,cx=P.x+Math.cos(a)*r,cy=P.y-8+Math.sin(a)*r*.6;
 ctx.save();ctx.translate(cx,cy);ctx.rotate(a);ctx.fillStyle='#ffd23c';ctx.strokeStyle='#4a3200';ctx.lineWidth=1.4;ctx.lineJoin='round';
 ctx.beginPath();ctx.moveTo(7,0);ctx.lineTo(-2,-5.5);ctx.lineTo(-2,-2);ctx.lineTo(-7,-2);ctx.lineTo(-7,2);ctx.lineTo(-2,2);ctx.lineTo(-2,5.5);ctx.closePath();ctx.stroke();ctx.fill();ctx.restore()}
function drawMobAura(w,t,front){
 if(!w.boss&&!w.raid)return;
 ctx.save();ctx.globalCompositeOperation='lighter';
 const p=.5+.5*Math.sin(t*(w.raid?2.8:3.6)+w.hx);
 if(w.raid){
  const rx=w.r*(1.12+p*.08),ry=rx*.34;
  if(!front){
   ctx.globalAlpha=.36;ctx.drawImage(fogSpr([70,235,255]),w.x-rx*1.35,w.y-ry*1.5,rx*2.7,ry*3);
   ctx.strokeStyle='#48e8ff';ctx.lineWidth=1.1;ctx.globalAlpha=.55+.25*p;oval(w.x,w.y,rx,ry,'#48e8ff');
   ctx.strokeStyle='#a8ffff';ctx.lineWidth=.7;ctx.globalAlpha=.45;oval(w.x,w.y,rx*.76,ry*.76,'#a8ffff');
   for(let i=0;i<8;i++){const a=t*.65+i*.785;glowDot(w.x+Math.cos(a)*rx*.95,w.y+Math.sin(a)*ry*.95,2.6,i%2?'#c8ffff':'#38c8ff',.55+.4*Math.sin(t*4+i))}
  }else{
   for(let i=0;i<10;i++){const q=(t*.42+i*.1)%1,a=i*1.9+t*1.15,px=w.x+Math.cos(a)*(w.r*.78+Math.sin(q*6)*5),py=w.y-4-q*46;
    glowDot(px,py,i%3===0?3.2:2.2,i%2?'#78f8ff':'#30b8ff',(1-q)*(w.angry?.9:.66))}
   if(w.angry){const rr=w.r*1.15;ctx.globalAlpha=(.68+.3*p)*.28;ctx.drawImage(FOG_BUB,w.x-rr,w.y-24-rr,rr*2,rr*2)}
  }
 }else{
  const rx=w.r*(1.18+p*.08),ry=rx*.38,col=w.angry?'#ff4432':'#d84838';
  if(!front){
   ctx.globalAlpha=w.angry?.42:.3;ctx.drawImage(glowSpr(w.angry?'#ff5030':'#d23a2a'),w.x-rx*1.25,w.y-ry*1.4,rx*2.5,ry*2.8);
   ctx.lineWidth=.9;ctx.globalAlpha=.5+.3*p;oval(w.x,w.y,rx,ry,col);
   for(let i=0;i<6;i++){const a=-t*.8+i*1.047;glowDot(w.x+Math.cos(a)*rx*.95,w.y+Math.sin(a)*ry*.95,2.2,i%2?'#ffd268':col,.55+.38*Math.sin(t*4+i))}
  }else{
   for(let i=0;i<(w.angry?7:4);i++){const q=(t*.55+i*.23)%1,px=w.x+Math.sin(i*2.7+t*1.4)*(w.r*.65),py=w.y-6-q*30;
    glowDot(px,py,2.2,i%2?'#ff7038':'#ffd668',(1-q)*(w.angry?.85:.58))}
  }
 }
 ctx.restore()
}
function drawLootGlow(l,t){
 const hasShard=l.cells.some(c=>c.shard);
 const maxR=l.cells.reduce((m,c)=>c.id?Math.max(m,ITEMS[c.id]?.r??0):c.scroll!=null?Math.max(m,c.scroll):m,-1);
 if(maxR<3&&!hasShard)return;
 const isS=maxR===6||hasShard,col=isS?'#ff3b2f':RANKS[maxR].c,p=.5+.5*Math.sin(t*(isS?4.2:2.8)+l.x);
 ctx.save();ctx.globalCompositeOperation='lighter';
 if(isS){
  const bh=38+p*12;ctx.globalAlpha=1;ctx.drawImage(BEAM_SPR,l.x-7,l.y-bh,14,bh);
  ctx.globalAlpha=.56;ctx.drawImage(glowSpr('#ff784c'),l.x-17,l.y-9.5,34,15);
  ctx.lineWidth=.9;ctx.globalAlpha=.65+.32*p;oval(l.x,l.y,11+p*2.5,4.2+p,col);
  for(let i=0;i<5;i++){const q=(t*.7+i*.2)%1,a=t*2.4+i*1.25;glowDot(l.x+Math.cos(a)*(5+q*4),l.y-4-q*28,2.2,i%2?'#ffe898':'#ff5a48',1-q)}
 }else{
  ctx.globalAlpha=.34+.12*p;ctx.drawImage(glowSpr(col),l.x-13,l.y-7.5,26,11);
  for(let i=0;i<3;i++){const q=(t*.6+i*.33)%1;glowDot(l.x+Math.sin(t*2+i*2.1)*6,l.y-6-q*16,1.8,col,(1-q)*.88)}
 }
 ctx.restore()
}
function drawFloatText(f){
 const k=f.kind||'dmg',p=Math.max(0,Math.min(1,1-f.life/(f.maxLife||.9)));
 const alpha=p<.65?1:(1-p)/.35;
 let sc=1;
 if(k==='crit')sc=p<.16?1.1+p*3.8:p<.32?1.7-(p-.16)*3.1:1.2;
 else if(k==='heal')sc=p<.18?.85+p*1.6:1.12;
 else if(k==='hurt')sc=p<.15?1.0+p*2:1.05;
 else sc=p<.14?.9+p*2.1:1.0;
 ctx.save();ctx.translate(f.x,f.y);ctx.scale(sc,sc);ctx.globalAlpha=Math.max(0,alpha);
 ctx.font=(k==='crit'?'700 8.5px':k==='heal'?'700 7.5px':'700 7px')+' Pangolin, system-ui';
 ctx.textAlign='center';ctx.lineJoin='round';
 if(k==='crit'||k==='heal'){ctx.lineWidth=3.6;ctx.strokeStyle=k==='crit'?'rgba(255,168,54,.46)':'rgba(104,255,146,.4)';ctx.strokeText(f.t,0,0)}
 ctx.lineWidth=2;ctx.strokeStyle='rgba(22,18,28,.56)';ctx.strokeText(f.t,0,0);
 ctx.fillStyle=f.c||'#fff';ctx.fillText(f.t,0,0);
 ctx.restore()
}
function draw(t){
 if(!C.width||!C.height)return;
 cam.x=Math.round(Math.max(0,Math.min(MW*T-W,P.x-W/2))*Z)/Z;cam.y=Math.round(Math.max(0,Math.min(MH*T-H,P.y-H/2))*Z)/Z;
 ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#191f1e';ctx.fillRect(0,0,C.width,C.height);
 const[shx,shy]=shakeOff();_shx=shx;_shy=shy;ctx.setTransform(Z,0,0,Z,-cam.x*Z+shx*Z,-cam.y*Z+shy*Z);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='medium';
 const sxC=CUR.base.width/(MW*T),syC=CUR.base.height/(MH*T);
 const vx0=Math.max(0,cam.x-shx-2),vy0=Math.max(0,cam.y-shy-2),vx1=Math.min(MW*T,cam.x-shx+W+2),vy1=Math.min(MH*T,cam.y-shy+H+2);
 if(vx1>vx0&&vy1>vy0)ctx.drawImage(CUR.base,vx0*sxC,vy0*syC,(vx1-vx0)*sxC,(vy1-vy0)*syC,vx0,vy0,vx1-vx0,vy1-vy0);
 /* живые 2.5D-каустики на воде и мерцающие прожилки на лаве (через кэш-спрайт) */
 ctx.save();ctx.globalCompositeOperation='lighter';
 const wy0=Math.max(0,cam.y/T|0),wy1=Math.min(MH-1,(cam.y+H)/T|0),wx0=Math.max(0,cam.x/T|0),wx1=Math.min(MW-1,(cam.x+W)/T|0);
 for(let y=wy0;y<=wy1;y++)for(let x=wx0;x<=wx1;x++){const g=ground[y][x];if(g!=='w'&&g!=='l')continue;
  const cx=x*T+T*.5,cy=y*T+T*.5,ph=t*(g==='l'?1.2:1.6)+x*.9+y*1.3,sh=Math.sin(ph)*1.8,a=(g==='l'?.28:.18)+.08*Math.sin(ph*1.4);
  if(g==='l'){ctx.globalAlpha=a;ctx.drawImage(FOG_LAVA_GL,cx+sh-7.5,cy-4.2,15,8.4)}
  else{const rx=5.2+Math.sin(ph*.7)*1.4,ry=1.6+Math.cos(ph*.9)*.5;ctx.globalAlpha=1;ctx.strokeStyle=`rgba(164,234,255,${a.toFixed(3)})`;ctx.lineWidth=.7;ctx.beginPath();ctx.ellipse(cx+sh,cy+Math.cos(ph*.6)*1.4,rx,ry,Math.sin(ph*.3)*.2,0,7);ctx.stroke()}}
 ctx.restore();
 drawGlints(t);
 for(const f of fx)if(f.mark){ctx.lineWidth=1;oval(f.x,f.y+3,f.life*14,f.life*6,'#ffe58a')}
 const list=[];for(const o of objs){const ok=o.img.k||1,iw=o.img.width/2/ok,ih=o.img.height/2/ok;if(o.x>cam.x+W+4||o.x+iw<cam.x-4||o.y>cam.y+H+4||o.y+ih<cam.y-4)continue;if(ih>=20)list.push({y:o.by-.5,d:()=>castShadow(o.x+iw/2,o.by,iw,ih)});list.push({y:o.by,d:()=>{ctx.drawImage(o.img,o.x,o.y,iw,ih);if(o.smoke){const sx=o.x+o.smoke[0],sy=o.y+o.smoke[1];for(let i=0;i<3;i++){const q=(t*.35+i*.33)%1,r=3.5+q*5.5;ctx.globalAlpha=(1-q)*.32;ctx.drawImage(FOG_DUST,sx+Math.sin(t*.9+i*2)*3*q-r,sy-q*22-r,r*2,r*2)}ctx.globalAlpha=1}}})}
 for(const o of totems)list.push({y:o.y-1,d:()=>drawTotemBody(o,t,false)});
 for(const n of NPCS)list.push({y:n.y,d:()=>{actor(n.look,n.x,n.y,'d',F_IDLE+((t*2+n.x)|0)%4,false,t);label(n.name,n.x,n.y-36,n.role==='hero'?RANKS[4].c:'#ffd45a');
   const q=S.q[S.cls],Qq=QUESTS[q.i];if(n.role==='quest'&&Qq&&S.lvl>=Qq.lvl&&(!q.on||q.n>=Qq.n)){const b=Math.sin(t*4);ctx.globalAlpha=.48;ctx.drawImage(FOG_QST,n.x-9,n.y-58+b,18,18);ctx.globalAlpha=1;ctx.fillStyle='rgba(255,248,220,.96)';ctx.beginPath();ctx.roundRect(n.x-4.2,n.y-55+b,8.4,11.5,3);ctx.fill();ctx.strokeStyle='#c99324';ctx.lineWidth=.8;ctx.stroke();label('!',n.x,n.y-46+b,'#d48a10')}}});
 /* предрендеренный 3D-сундук добычи с анимированным бликом */
 for(const l of loot)list.push({y:l.y-2,d:()=>{if(l.life<8&&(t*4|0)%2)return;const b=Math.sin(t*3+l.x)*.7,lx=l.x,ly=l.y-1+b*.3;drawLootGlow(l,t);shadow(l.x,l.y,6.5);
   ctx.drawImage(CHEST_SPR,lx-8,ly-14,16,16);
   ctx.save();ctx.globalCompositeOperation='lighter';glowDot(lx+3.5,ly-12-((t*8)%6),2.8,'#ffe896',.9);ctx.restore()}});
 for(const w of mobs)if(!w.dead)list.push({y:w.y,d:()=>{
   const img=w.img[w.raid?(w.t*6.5|0)%w.img.length:w.moving?(w.t*8|0)%w.img.length:0];
   const ik=img.k||1,iw=img.width/2/ik,ih=img.height/2/ik;
   const hover=w.raid?Math.sin(t*2.1)*2.4:0;
   const br=w.moving?1:1+Math.sin(t*(w.raid?2.1:w.boss?2.4:2.8)+w.hx)*(w.raid?.032:w.boss?.03:.022);
   const bx=1/Math.sqrt(br);
   ctx.save();ctx.translate(w.x,w.y);ctx.scale(ASC,ASC);ctx.translate(-w.x,-w.y);
   shadow(w.x,w.y,(w.r+4)*(w.raid?1-hover*.025:1));
   drawMobAura(w,t,false);
   ctx.save();ctx.translate(w.x,w.y-hover);ctx.scale(bx,br);sprite(img,-iw/2,-ih+2,w.flip);ctx.restore();
   drawMobAura(w,t,true);
   ctx.restore();
   if(P.target===w){ctx.lineWidth=1;oval(w.x,w.y,w.r+5,6,'#ff6a50')}
   const top=w.y-(ih-2+hover)*ASC;label(w.raid?`♛ ${w.name} · ${w.lv}`:w.boss?`✦ ${w.name} · ${w.lv}`:`ур. ${w.lv}`,w.x,top-3,w.raid?'#7ef8ff':w.boss?RANKS[5].c:w.lv>S.lvl+3?'#ff8a70':'#e8e4d0');
   if(w.stun>0)for(let i=0;i<3;i++){const sx=w.x+Math.cos(t*6+i*2.1)*8,sy=top+3+Math.sin(t*6+i*2.1)*2;ctx.fillStyle='#ffe58a';ctx.beginPath();ctx.arc(sx,sy,1.4,0,7);ctx.fill()}
   if(w.dot>0){const dx=w.x+Math.sin(t*9)*6,dy=w.y-8-(t*20)%10;ctx.fillStyle=w.dotC||'#9fe85a';ctx.beginPath();ctx.arc(dx,dy,1.4,0,7);ctx.fill()}
   if(w.hp<w.max||P.target===w){const bw=w.raid?48:w.boss?40:24,hpw=Math.max(0,bw*Math.max(0,w.hp)/w.max);ctx.fillStyle='rgba(12,12,20,.78)';ctx.beginPath();ctx.roundRect(w.x-bw/2-1,top,bw+2,4.2,2.1);ctx.fill();ctx.strokeStyle='rgba(255,236,196,.24)';ctx.lineWidth=.5;ctx.stroke();if(hpw>0){ctx.drawImage(w.raid?HP_RAID_SPR:HP_MOB_SPR,0,0,64,4,w.x-bw/2,top+.6,hpw,3);ctx.fillStyle='rgba(255,255,255,.28)';ctx.fillRect(w.x-bw/2+.5,top+.9,Math.max(0,hpw-1),.9)}}}});
 list.push({y:P.y,d:()=>{const qt=questTarget();if(qt)questRing(t);const f=P.swing>0?F_ATK+atkIdx(1-P.swing/P.swingMax):P.anim>0?F_WALK+(P.anim|0)%8:F_IDLE+(t*2.2|0)%4;if(buff('stealth'))ctx.globalAlpha=.4;actor(S,P.x,P.y,P.dir,f,P.flip,t,upOf(S.eq.weapon),P.turn>0?.72+.28*(1-P.turn/.16):1);ctx.globalAlpha=1;
   const hnm=hero();label(hnm,P.x,P.y-38,'#9fe870');
   if(S.side){ctx.font='7px Pangolin, system-ui';const hw=ctx.measureText(hnm).width;drawSidePet(ctx,S.side,P.x+hw/2+6.5,P.y-40+Math.sin(t*4.5)*1.2,t,1)}
   if(qt)questArrow(qt,t)}});
 for(const rp of remotePlayers)if(rp.zone===S.zone)list.push({y:rp.ry,d:()=>{const f=rp.swingT>0?F_ATK+atkIdx(1-rp.swingT/.46):rp.moving?F_WALK+(rp.anim|0)%8:F_IDLE+((t*2+rp.rx)|0)%4;actor(rp.look,rp.rx,rp.ry,rp.dir,f,rp.flip,t,rp.up||0,1);
   const rnm=`${rp.name} · ${rp.lvl}`;label(rnm,rp.rx,rp.ry-38,'#7de6ff');
   if(rp.side){ctx.font='7px Pangolin, system-ui';const rw=ctx.measureText(rnm).width;drawSidePet(ctx,rp.side,rp.rx+rw/2+6.5,rp.ry-40+Math.sin(t*4.5+rp.rx)*1.2,t,1)}}});
 if(BOTS)for(const bt of BOTS.getRenderList(S.zone))list.push({y:bt.y,d:()=>{const f=bt.swing>0?F_ATK+atkIdx(1-bt.swing/bt.swingMax):bt.moving?F_WALK+(bt.anim|0)%8:F_IDLE+((t*2.1+bt.x)|0)%4;actor(bt.look,bt.x,bt.y,bt.dir,f,bt.flip,t,bt.up||0,bt.turn>0?.75+.25*(1-bt.turn/.14):1);
   const bnm=`${bt.name} · ${bt.lvl}`;label(bnm,bt.x,bt.y-38,'#80ffd0');
   if(bt.hp<bt.maxHp){const bw=20,hw=Math.max(0,bw*Math.max(0,bt.hp)/bt.maxHp);ctx.fillStyle='rgba(12,12,20,.75)';ctx.fillRect(bt.x-bw/2-1,bt.y-35,bw+2,3);ctx.fillStyle='#4ee296';ctx.fillRect(bt.x-bw/2,bt.y-34.5,hw,2)}
   if(bt.side){ctx.font='7px Pangolin, system-ui';const bw2=ctx.measureText(bnm).width;drawSidePet(ctx,bt.side,bt.x+bw2/2+6.5,bt.y-40+Math.sin(t*4.5+bt.x)*1.2,t,1)}}});
 drawVfx(false,t);list.sort((a,b)=>a.y-b.y).forEach(o=>o.d());drawVfx(true,t);
 for(const f of fx){if(f.ring){ctx.lineWidth=2;ctx.globalAlpha=Math.min(1,f.life*3);const p=1-f.life/.45;oval(f.x,f.y,f.r*(.25+p*.75),f.r*(.25+p*.75)*.65,f.c);ctx.globalAlpha=1}
  else if(f.bolt){const p=1-f.life/.2,x=f.x+(f.tx-f.x)*p,y=f.y+(f.ty-f.y)*p;
   if(f.arrow){const a=Math.atan2(f.ty-f.y,f.tx-f.x);ctx.save();ctx.translate(x,y);ctx.rotate(a);box(ctx,'#c89858',-7,-.5,9,1);box(ctx,'#eef2f8',2,-1.5,3,3);box(ctx,'#e8584a',-9,-1.5,2.5,3);ctx.restore()}
   else{for(let i=0;i<4;i++){const q=Math.max(0,p-i*.08);ctx.globalAlpha=1-i*.22;oval(f.x+(f.tx-f.x)*q,f.y+(f.ty-f.y)*q,3-i*.5,3-i*.5,f.c,1)}ctx.globalAlpha=1;oval(x,y,1.2,1.2,'#fff',1)}}
  else if(f.t!==undefined)drawFloatText(f)}
 drawLight(t);drawVfxPost();
 if(fade){ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=Math.min(1,fade.t<.28?fade.t/.28:(.56-fade.t)/.28);ctx.fillStyle='#000';ctx.fillRect(0,0,C.width,C.height);ctx.globalAlpha=1}}
/* мини-карта */
const MC=$('mini'),mg=MC.getContext('2d');MC.onclick=()=>{mapSel=null;openMap()};
let _miniT=-1,_buffT=-1;
function drawMini(){const m=CUR,Wd=MC.width,s=Math.min((Wd-4)/m.w,(Wd-4)/m.h),ox=(Wd-m.w*s)/2,oy=(Wd-m.h*s)/2;mg.clearRect(0,0,Wd,Wd);mg.imageSmoothingEnabled=true;mg.imageSmoothingQuality='medium';mg.drawImage(m.mini,ox,oy,m.w*s,m.h*s);
 const dot=(x,y,c,r)=>{mg.fillStyle=c;mg.fillRect(ox+x/T*s-r/2,oy+y/T*s-r/2,r,r)};
 for(const e of m.exits){mg.fillStyle='#ffe58a';mg.fillRect(ox+e.x*s,oy+e.y*s,Math.max(2,e.w*s),Math.max(2,e.h*s))}
 for(const n of NPCS)dot(n.x,n.y,n.role==='quest'?'#ffd23c':'#6ac0ff',3);for(const w of mobs)if(!w.dead)dot(w.x,w.y,w.boss?'#c040ff':'#ff4a3a',w.boss?4:3);
  for(const rp of remotePlayers)if(rp.zone===S.zone)dot(rp.rx,rp.ry,'#52dcff',3.5);
  if(BOTS)for(const bt of BOTS.getBotsInZone(S.zone))dot(bt.x,bt.y,'#38f5b8',3.5);
  dot(P.x,P.y,'#fff',5);dot(P.x,P.y,'#3cff5a',3);mg.font='700 9px "PT Sans", system-ui, sans-serif';const nm=ZONES[S.zone].name;mg.textAlign='left';mg.fillStyle='rgba(10,8,6,.68)';mg.fillRect(0,0,Wd,12);mg.fillStyle='#ece4d3';mg.fillText(nm,3,9)}

let buffKey='';
const _hc={};
const _txt=(id,v)=>{if(_hc[id]!==v){_hc[id]=v;const e=$(id);if(e)e.textContent=v}};
const _w=(id,v)=>{const k='w_'+id;if(_hc[k]!==v){_hc[k]=v;const e=$(id);if(e)e.style.width=v}};
const fmtT=t=>t>=3600?Math.ceil(t/3600)+'ч':t>60?Math.ceil(t/60)+'м':Math.ceil(t);
function buffHud(now){const box=$('buffs'),k=P.buffs.map(b=>b.id).join('|')+(S.xpBuff>0?'|__xpstone':'');
 const changed=k!==buffKey;
 if(changed){buffKey=k;box.innerHTML='';for(const b of P.buffs){const i=SKILLSET[S.cls].findIndex(s=>s.n===b.id);if(i<0)continue;const d=el('div',{className:'bf',title:b.id},box);d.dataset.id=b.id;d.append(skillIcon(S.cls,i));el('b',{},d)}
  if(S.xpBuff>0){const d=el('div',{className:'bf bf-xpstone',title:'Камень познания: +50% опыта'},box);d.dataset.id='__xpstone';el('img',{src:XP_STONE_IMG,alt:'Камень познания'},d);el('b',{},d)}}
 if(changed||now-_buffT>250){_buffT=now;for(const d of box.children){if(d.dataset.id==='__xpstone'){d.classList.toggle('blink',S.xpBuff<=10);d.lastChild.textContent=fmtT(S.xpBuff);continue}const b=P.buffs.find(x=>x.id===d.dataset.id);if(!b)continue;d.classList.toggle('blink',b.t<=10);d.lastChild.textContent=fmtT(b.t)}}}
function hud(now=performance.now()){buffHud(now);if(_miniT<0||now-_miniT>100){_miniT=now;drawMini()}
 _txt('lvl',String(S.lvl));_txt('hname',hero());_txt('goldt',fmtGold(S.gold));
 const mhp=maxHp(),mmp=maxMp(),xpPct=S.lvl>=MAXLV?100:Math.min(100,S.xp/xpNeed(S.lvl)*100);
 _w('hp',Math.max(0,P.hp/mhp*100)+'%');_w('mp',Math.max(0,P.mp/mmp*100)+'%');_w('xp',xpPct+'%');
 _txt('hpt',Math.ceil(P.hp)+(P.shield>0?` +${P.shield}`:'')+' / '+mhp);
 _txt('mpt',(P.mp|0)+' / '+mmp);
 _txt('xpt',S.lvl>=MAXLV?'MAX':xpPct.toFixed(2)+'%');
 const tf=$('tframe'),tg=P.target&&!P.target.dead?P.target:null;
 if(tf){tf.hidden=!tg;if(tg){tf.classList.toggle('boss',!!tg.boss);tf.classList.toggle('raid',!!tg.raid);_txt('tlvl',String(tg.lv));_txt('tname',tg.name);_w('thp',Math.max(0,tg.hp/tg.max*100)+'%');_txt('thpt',Math.max(0,Math.ceil(tg.hp))+' / '+tg.max)}}
 const q=S.q[S.cls],Qq=QUESTS[q.i],txt=!Qq?(!S.side&&sideUnlocked()?'Выбери: Ад / Рай':S.side?`Путь: ${SIDE_NAME[S.side]}`:'Цепочка пройдена'):S.lvl<Qq.lvl?`Задание с ур. ${Qq.lvl}`:!q.on?'К старосте':q.n<Qq.n?`${Qq.title}: ${q.n}/${Qq.n}`:(()=>{const t=questTarget();return t&&t.exit?`Сдай: ${t.exit}`:'Сдай старосте'})();
 _txt('quest',txt);
 slotEls.forEach((b,i)=>{const hp=(b.left>0?b.left/(b.max||1)*100:0).toFixed(1)+'%';if(b._hp!==hp){b._hp=hp;const e=b.querySelector('i');if(e)e.style.height=hp}const s=b.left>0.05?String(Math.ceil(b.left)):'';if(b._cd!==s){b._cd=s;const cd=b.querySelector('em.cd');if(cd)cd.textContent=s;b.classList.toggle('on-cd',b.left>0.05)}const ch=!!(P.chan&&P.chan.i===i);if(b._ch!==ch){b._ch=ch;b.classList.toggle('chan',ch)}});
 menuBadge()}
let last=performance.now();
const BOTS=createBotSystem({
 T,CLASSES,ITEMS,QUESTS,ZONES,MAXLV,SIDE_LV,starter,usable,xpNeed,qXp,upAtk,free,path,dist,
 getState:()=>({zone:S.zone,mobs,npcs:NPCS,spawn:CUR&&CUR.spawn}),
 onBotChat:(msg)=>{if(onlineHooks.onBotChat)onlineHooks.onBotChat(msg)},
 spawnFxNum:(x,y,t,c)=>num(x,y,t,c),
 spawnAttackFx:(b,tgt,ranged,col)=>{fx.push({bolt:1,arrow:!CLASSES[b.cls].magic&&ranged,x:b.x,y:b.y-12,tx:tgt.x,ty:tgt.y-10,c:col,life:.2})},
 spawnHitVfx:(x,y,col)=>vfxHit(x,y,col,false),
 killMobByBot:(w)=>{Object.assign(w,{dead:w.raid?120:w.boss?45:20,stun:0,slow:0,dot:0,ret:0,retT:0,angry:0});if(P.target===w)P.target=null},
});
function loop(now){const dt=Math.min(.05,(now-last)/1000);last=now;update(dt);draw(now/1000);hud(now);
 const hit=now-dollHit;
 for(const d of dolls){const g=d.cnv.getContext('2d'),turn=d.turn?dollDir:0,k=['d','s','u','s'][turn];g.clearRect(0,0,d.cnv.width,d.cnv.height);
  if(d.side){drawSidePet(g,d.side,64,62+Math.sin(now/240)*3,now/1000,7.2);continue}
  if(d.up){const n=upOf(S.eq.weapon),fr=frame(S,'d',F_IDLE),fp=fr.pad||0,t=now/1000;g.save();g.scale(2,2);g.translate(16,16);if(fp>40){g.translate(48,48);g.scale(.78,.78);g.translate(-59,-41)}else if(fp){g.translate(48,48);g.scale(.82,.82);g.translate(-48,-48)}g.imageSmoothingEnabled=true;weaponFx(g,fr,n,t,false);g.drawImage(fr,-fp,-fp,FW+fp*2,FH+fp*2);weaponFx(g,fr,n,t,true);g.restore();continue}
  g.save();g.scale(2,2);g.imageSmoothingEnabled=true;if(turn===3){g.translate(FW,0);g.scale(-1,1)}g.translate(0,2);const fr=frame(d.look,k,d.turn&&hit<200?F_ATK+1:d.turn&&hit<450?F_ATK+3:d.turn?F_WALK+(now/60|0)%8:F_IDLE+(now/450|0)%4),fp=fr.pad||0,n=d.look===S?upOf(S.eq.weapon):0;
  if(fp>40){g.translate(48,48);g.scale(.74,.74);g.translate(k==='u'?-37:k==='s'?-58:-60,-40)}else if(fp){g.translate(48,48);g.scale(.82,.82);g.translate(-48,-48)}
  weaponFx(g,fr,n,now/1000,false);g.drawImage(fr,-fp,-fp,FW+fp*2,FH+fp*2);weaponFx(g,fr,n,now/1000,true);g.restore()}
 if(!_stopped)_raf=requestAnimationFrame(loop)}
loadZone(S.zone);refreshSlots();resize();_raf=requestAnimationFrame(loop);
if(opts&&opts.startAtLogin){AUDIO.setTheme('menu');$('select').hidden=true}else showSelect();

  const destroy = () => {
    _stopped = true;
    AUDIO.destroy();
    if (_raf) cancelAnimationFrame(_raf);
    for (const fn of _cleanups) fn();
    const slots = document.getElementById('slots');
    if (slots) slots.innerHTML = '';
    _started = false;
  };

  return {
    destroy,
    unlockAudio: () => AUDIO.unlock(),
    toggleAudio: () => AUDIO.toggle(),
    setMusicVol: (v) => AUDIO.setMusicVol(v),
    setSfxVol: (v) => AUDIO.setSfxVol(v),
    getAudioCfg: () => AUDIO.cfg,
    enterSelect: () => { AUDIO.unlock(); AUDIO.sfxUi(); showSelect(); },
    getSlotsSnapshot: () => DB.slots.map(s => (s ? JSON.parse(JSON.stringify(s)) : null)),
    applyCloudSlots: (incomingSlots) => {
      if (!Array.isArray(incomingSlots)) return;
      DB.slots = [0, 1, 2].map(i => norm(incomingSlots[i]));
      try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) {}
      if (!$('select').hidden && selMode === 'list') renderSelect();
    },
    setOnlineHooks: (hooks) => { onlineHooks = hooks || {}; },
    getPlayerState: () => ({
      active: slot >= 0 && $('select').hidden && !_stopped,
      zone: S.zone,
      x: P.x,
      y: P.y,
      dir: P.dir || 'd',
      flip: !!P.flip,
      moving: P.anim > 0,
      swing: P.swingSeq || 0,
      vx: P.vx || 0,
      vy: P.vy || 0,
      name: hero(),
      cls: S.cls,
      lvl: S.lvl,
      skin: S.skin | 0,
      hair: S.hair | 0,
      style: S.style | 0,
      up: S.eq && S.eq.weapon ? upOf(S.eq.weapon) : 0,
      side: S.side || '',
      eq: S.eq ? Object.fromEntries(Object.entries(S.eq).filter(([, v]) => typeof v === 'string')) : {},
    }),
    setRemotePlayers: (players) => {
      const prev = new Map(remotePlayers.map(p => [p.uid, p]));
      remotePlayers.length = 0;
      if (!Array.isArray(players)) return;
      for (const p of players) {
        if (!p || !p.uid || !CLASSES[p.cls]) continue;
        const old = prev.get(p.uid);
        const C = CLASSES[p.cls];
        const eq = (p.eq && typeof p.eq === 'object' && Object.keys(p.eq).length) ? p.eq : starter(p.cls);
        const sameZone = old && old.zone === (p.zone | 0);
        const swingSeq = p.swing | 0;
        const triggeredSwing = sameZone && swingSeq > (old.swing || 0);
        remotePlayers.push({
          uid: p.uid,
          name: p.name || C.name,
          cls: p.cls,
          lvl: p.lvl || 1,
          zone: p.zone | 0,
          x: p.x || 0,
          y: p.y || 0,
          tx: p.x || 0,
          ty: p.y || 0,
          rx: sameZone ? old.rx : (p.x || 0),
          ry: sameZone ? old.ry : (p.y || 0),
          dir: p.dir || 'd',
          flip: !!p.flip,
          moving: !!p.moving,
          vx: p.vx || 0,
          vy: p.vy || 0,
          swing: swingSeq,
          swingT: triggeredSwing ? 0.46 : (sameZone ? (old.swingT || 0) : 0),
          anim: sameZone ? (old.anim || 0) : 0,
          up: p.up | 0,
          side: p.side || '',
          look: { skin: p.skin | 0, hair: p.hair | 0, style: p.style | 0, eq, dual: C.dual, two: C.two, cls: p.cls },
        });
      }
    },
    getBotsInZoneCount: (z) => (BOTS ? BOTS.getBotsInZone(z).length : 0),
    getTotalBotsCount: () => (BOTS ? BOTS.getBots().length : 0),
    getBotsSummary: () => (BOTS ? BOTS.getSummary() : []),
    getZoneName: (z) => (ZONES[z] ? ZONES[z].name : ''),
    showToast: (text, color) => toast(text, color),
  };
}
