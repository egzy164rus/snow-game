import * as THREE from 'three';
import { LX, LZ, HX, HZ, CX, CZ, WIN, G, GLSL_COMMON, pass, passMat, clamp, ground } from './common.js';
import { ROOF } from './materials.js';
const STEP = 3.84, CW = 2560, CH = 1792, CD = CX / CW, BH = 128, KW = 320, KH = 224, KD = CX / KW;  // шаг окна; клетки города; полоса; грубая сетка для процессора

/* =====================================================================
   СИМУЛЯЦИЯ СНЕГА
   Состояние ячейки (RGBA32F):  R h    — толщина снега, м
                                G m    — масса столба, т/м² (плотность = m/h)
                                B dist — разрыхлённость поверхности 0..1 (комья, крошка)
                                A wet  — влажность 0..1
   Контакт (RGBA16F):           R b    — высота самой низкой точки тела над ячейкой
                                GB dir — куда тело выталкивает снег
                                A ρeq  — плотность, при которой снег держит давление тела;
                                         отрицательная = снег налипает на тело (ком)
   ===================================================================== */

/* Плотность свежего снега от температуры, т/м³ (Hedstrom & Pomeroy, 1998) */
export const freshDensity = T => (T <= 0 ? 67.92 + 51.25 * Math.exp(T / 2.59) : Math.min(119.2 + 20 * T, 200)) / 1000;
/* Прочность снега σ = C·(ρ/ρльда)^4.3  →  плотность, при которой он выдерживает давление p (Па) */
export const bearingDensity = (p, T) => { const C = 1.2e6 * clamp(1 - T * .02, .6, 1.5); return clamp(.917 * Math.pow(p / C, 1 / 4.3), .12, .82); };
/* 0 — сухая пудра, 1 — липкий, лепится */
export const stickiness = T => clamp(1 - (-T - .5) / 7, 0, 1);

const FLOW = /* glsl */`
uniform sampler2D sState,sGround,sContact,sExpo,uNoise;
uniform ivec2 uRes; uniform float uDx,uSticky; uniform sampler2D uMask;
#define WP(q) ((vec2(q)+.5)*uDx-HXZ+uWin)
bool iced(vec2 w){ return textureLod(uMask,w/CXZ+.5,0.).g>.5; }
ivec2 cl(ivec2 p){ return clamp(p,ivec2(0),uRes-1); }
vec4 S(ivec2 p){ return texelFetch(sState,cl(p),0); }
float Gd(ivec2 p){ return texelFetch(sGround,cl(p),0).x; }
vec4 C(ivec2 p){ return texelFetch(sContact,cl(p),0); }
float rhoOf(vec4 s){ return s.x>1e-5? s.y/s.x : .1; }
/* предельный уклон: спёкшийся снег держит почти вертикальную стенку, рыхлый сыплется под 35-45° */
float tanRep(vec4 s,ivec2 p){
  float r=rhoOf(s);
  float und=4.6+4.*smoothstep(.07,.30,r)+4.*uSticky;
  float loose=.74+.45*uSticky;
  float t=mix(und,loose,clamp(s.z*s.z,0.,1.)*.93);
  t=mix(t,.35,smoothstep(.75,1.,s.w)*.6);
  return t*mix(.55+.9*textureLod(uNoise,(vec2(p)*uDx+uWin)*.9,0.).b,1.,s.z*.8);
}
/* куда уходит вытесненный снег: |dir|→1 — отвал, снег идёт только вперёд; иначе почти во все стороны.
   Обе развёртки в сумме по 8 соседям дают ровно 1, поэтому масса не теряется */
float W8(vec2 d,vec2 dir){ float l=length(dir); float a=max(0.,dot(d,dir/max(l,1e-4))); return mix((1.+.95*dot(d,dir))*.125,a*a*.5,smoothstep(.85,.98,l)); }
#define WALL .35
/* сжатие столба под телом: часть уплотняется, остальное выдавливается (ex = объём, масса) */
void press(inout vec4 s,vec4 c,float g,out vec2 ex){
  ex=vec2(0.);
  if(c.x>1e3||s.x<1e-4) return;
  float target=max(c.x-g,.002), sq=s.x-target;
  if(s.x<.06&&s.y>s.x*.70&&s.w<.5) return;          /* наледь: ни отвал, ни колесо её не берут, только реагент и тепло */
  if(sq<=0.) return;
  float rho=s.y/s.x, rq=max(abs(c.w),rho);
  float v1=sq*.26; ex+=vec2(v1,v1*rho);            /* сдвиг в стороны */
  float m1=s.y-v1*rho, hc=m1/rq;                    /* уплотнение до несущей способности */
  if(hc>target){ float e=hc-target; ex+=vec2(e,e*rq); m1-=e*rq; }
  if(c.w<0.) ex=vec2(0.);                           /* налипло на ком */
  s.x=target; s.y=max(m1,target*.03); s.z=mix(s.z,.22,.5);
}
`;

const OFFS = `const ivec2 O[8]=ivec2[8](ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1),ivec2(1,1),ivec2(-1,1),ivec2(1,-1),ivec2(-1,-1));`;

/* Один шаг: контакт + выталкивание + осыпание. Все потоки антисимметричны → масса сохраняется */
const stepFrag = (GLOBAL) => /* glsl */`
${GLOBAL ? '#define GLOBAL' : ''}
${GLSL_COMMON}
${FLOW}
${OFFS}
out vec4 o;
uniform vec4 uTool,uToolB; uniform ivec4 uRect; uniform int uStride; uniform float uFall,uRain,uRhoNew,uDtS,uTemp,uWindK,uSoft,uDepthMax; uniform vec2 uWDir; uniform ivec2 uHop;
#ifdef GLOBAL
/* ветровая тень: насколько рельеф с наветренной стороны выше точки */
float shelter(ivec2 p,float y){
  float m=-.2; 
  for(int k=0;k<4;k++){ float d=k==0?3.:k==1?8.:k==2?18.:42.; ivec2 q=p-ivec2(round(uWDir*d)); m=max(m,(Gd(q)+S(q).x-y)/(d*uDx)); }
  return m;
}
float emitW(ivec2 p,out float rho){
  vec4 s=S(p); rho=rhoOf(s); float y=Gd(p)+s.x; float sh=shelter(p,y);
  float hard=1.-smoothstep(.16,.34,rho);
  return min(uWindK*clamp(1.-6.*sh,0.,2.)*smoothstep(.01,.08,s.x)*hard*(1.-smoothstep(.1,.5,s.w)),s.x*.2);
}
#endif
#ifdef GLOBAL
#define STRIDE 1
#else
#define STRIDE uStride
#endif
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec4 s=S(p); float g=Gd(p);
  vec2 ex=vec2(0.);
  float dv=0.,dm=0.,inflow=0.;
#ifndef GLOBAL
  vec4 c=C(p); if(uStride<2) press(s,c,g,ex);
#endif
  float t0=g+s.x, tan0=tanRep(s,p), r0=rhoOf(s);
  for(int i=0;i<8;i++){
    ivec2 q=p+O[i]*STRIDE; vec2 od=normalize(vec2(O[i]));
#ifndef GLOBAL
    /* за границу обрабатываемого прямоугольника снег не ходит: соседа там никто не пересчитает */
    if(any(lessThan(q,uRect.xy))||any(greaterThanEqual(q,uRect.xy+uRect.zw))){ float w=W8(od,c.yz); dv+=ex.x*w; dm+=ex.y*w; continue; }
#else
    if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,uRes))) continue;
#endif
    vec4 n=S(q); float gn=Gd(q); float ds=uDx*float(STRIDE)*(i<4?1.:1.41421);
#ifndef GLOBAL
    vec4 cn=C(q); vec2 en=vec2(0.);
    if(uStride<2) press(n,cn,gn,en);
    else { /* крупный шаг осыпания: не перепрыгивать через борта и железо */ float gm=max(g,gn)+WALL, tm=max(t0,gn+n.x); bool bl=false; for(int k=1;k<uStride;k++){ ivec2 m=p+O[i]*k; if(Gd(m)>gm||C(m).x<tm) { bl=true; break; } } if(bl) continue; }
    if(g-gn<WALL){ float w=W8(-od,cn.yz); dv+=en.x*w; dm+=en.y*w; inflow+=en.x*w; }
    if(gn-g>WALL){ float w=W8(od,c.yz); dv+=ex.x*w; dm+=ex.y*w; }   /* упёрлись в стену — снег остаётся */
#endif
    float tn=gn+n.x, df=tn-t0;
    if(df>0.){
      float f=max(df-tanRep(n,q)*ds,0.)*.11;
#ifdef GLOBAL
      f+=df*uSoft;
#else
      if(c.x<t0+.02) f=0.;
#endif
      f=min(f,n.x*.11); dv+=f; dm+=f*rhoOf(n); inflow+=f*2.;
    }else{
      float f=max(-df-tan0*ds,0.)*.11;
#ifdef GLOBAL
      f+=-df*uSoft;
#else
      if(cn.x<tn+.02) f=0.;
#endif
      f=min(f,s.x*.11); dv-=f; dm-=f*r0;
    }
  }
  s.x+=dv; s.y+=dm;
  s.z+=(1.-s.z)*clamp(inflow/.035,0.,1.);
#ifndef GLOBAL
  if(uToolB.z>0.){   /* заливка льда (1) или реагент (2) в повёрнутом прямоугольнике */
    vec2 q=WP(p)-uTool.xy; q=vec2(q.x*uTool.z-q.y*uTool.w,q.x*uTool.w+q.y*uTool.z);
    if(abs(q.x)<uToolB.x&&abs(q.y)<uToolB.y){
      if(uToolB.z<1.5){ if(s.x<.05){ s.x*=.4; s.y*=.4; s.w=1.; } }
      else { s.w=max(s.w,.7); float k=s.x<.06?.93:.9985; s.x*=k; s.y*=k; }
    }
  }
#endif
#ifdef GLOBAL
  /* --- снегопад: осадки × видимость неба × ветровая тень --- */
  vec2 uv=(vec2(p)+.5)/vec2(uRes);
  float ex0=texture(sExpo,uv).x;
  if(uFall>0.){
    float sh=shelter(p,g+s.x), wk=min(length(uWDir)*uWindK*2000.+.35,1.5);
    float add=uFall*ex0*clamp(1.+3.5*sh*wk,.25,2.2)*(1.-smoothstep(uDepthMax*.8,uDepthMax,s.x));
    s.x+=add; s.y+=add*uRhoNew; s.z*=exp(-add/.014);
  }
  /* --- метель: выдувание и отложение, перенос прыжком uHop (масса сохраняется) --- */
  if(uWindK>0.){
    float ra,rb; float ea=emitW(p,ra), eb=emitW(p-uHop,rb);
    s.x+=eb-ea; s.y+=eb*rb-ea*ra; s.z*=exp(-(ea+eb)/.02);
  }
  /* --- оседание под собственным весом (вязкость Андерсона) + метаморфизм --- */
  if(s.x>1e-4){
    float rho=s.y/s.x, rk=rho*1000.;
    float sig=.5*s.y*1000.*9.81, Tn=max(-uTemp,0.);
    float eta=3.6e6*exp(.08*Tn+.021*rk);
    float rate=sig/eta+2.78e-6*exp(-.04*Tn)*(rk<150.?1.:exp(-.046*(rk-150.)))+s.w*2.5e-5;
    rho=min(rho*(1.+min(rate*uDtS,.2)),max(rho,.45));
    s.x=s.y/rho;
  }
  /* --- дождь: по снегу впитывается, по голому покрытию — плёнка воды, на морозе — наледь --- */
  if(uRain>0.&&g-ground(WP(p))<.3){
    if(uTemp<=0.){ s.y+=uRain; s.x+=uRain/.88; }
    else { float dry=1.-smoothstep(.004,.02,s.x); s.y+=uRain*.6*(1.-dry); s.w=min(1.,s.w+uRain*(120.+900.*dry)); if(s.x<.002){ s.x=.002; s.y=.0018; } }
  }
  /* --- таяние / замерзание --- */
  if(uTemp>0.&&s.x>1e-4){
    float melt=min(uTemp*5.2e-8*uDtS*(1.+1.5*(1.-ex0)),s.y*.5), rho=s.y/s.x;
    s.y-=melt; s.x=s.y/rho; s.w=min(1.,s.w+melt*60.+uTemp*uDtS*2e-6);
    if(s.x<.004&&uRain<=0.){ float k=exp(-uDtS/7000.); s.x*=k; s.y*=k; }
  }else if(s.w>.001&&!iced(WP(p))){ /* мокрое схватывается: каша превращается в лёд */
    float k=exp(-uDtS*2.e-4*(1.-min(uTemp,0.)*.1)), dw=s.w*(1.-k), rh=rhoOf(s); s.w*=k; rh=mix(rh,.87,clamp(dw*1.4,0.,1.)*step(rh,.87)); s.x=s.x>1e-5?s.y/rh:s.x; }
#endif
  s.x=max(s.x,0.); s.y=clamp(s.y,s.x*.03,s.x*.9); s.z=clamp(s.z,0.,1.);
  o=s;
}`;

/* Высота поверхности с комьями — основа для нормалей */
const surfFrag = /* glsl */`
${GLSL_COMMON}
uniform sampler2D sState,uNoise; uniform float uDx; out vec4 o;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec4 s=texelFetch(sState,p,0); vec2 w=(vec2(p)+.5)*uDx-HXZ+uWin; float g=ground(w);
  float n1=textureLod(uNoise,w*1.15,0.).b, n2=textureLod(uNoise,w*.21+.37,0.).b, n3=textureLod(uNoise,w*2.7+.11,0.).b;
  float cl=(smoothstep(.35,.75,n1)*.65+smoothstep(.4,.8,n3)*.35-.08);
  float amp=smoothstep(.005,.07,s.x);
  float y=s.x+amp*(s.z*s.z*cl*.034+(n2-.5)*.022*(1.-.7*smoothstep(.2,.4,s.y/max(s.x,1e-4))));
  y=max(y,0.);
  o=vec4(g+y,y,0.,0.);
}`;

/* Нормаль, AO по горизонту и мягкая тень от солнца внутри самого рельефа */
const deriveFrag = /* glsl */`
uniform sampler2D sSurf,sState; uniform ivec2 uRes; uniform float uDx; uniform vec3 uSunDir;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
float Y(ivec2 p){ return texelFetch(sSurf,clamp(p,ivec2(0),uRes-1),0).x; }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec2 yh=texelFetch(sSurf,p,0).xy; float y=yh.x; vec4 s=texelFetch(sState,p,0);
  float a=Y(p+ivec2(-1,-1)),b=Y(p+ivec2(0,-1)),c=Y(p+ivec2(1,-1)),d=Y(p+ivec2(-1,0)),e=Y(p+ivec2(1,0)),f=Y(p+ivec2(-1,1)),g=Y(p+ivec2(0,1)),h=Y(p+ivec2(1,1));
  float gx=(3.*(c-a)+10.*(e-d)+3.*(h-f))/(32.*uDx), gz=(3.*(f-a)+10.*(g-b)+3.*(h-c))/(32.*uDx);
  vec3 n=normalize(vec3(-gx,1.,-gz));
  float occ=0.;
  for(int i=0;i<8;i++){
    float an=float(i)*.7854+.3; vec2 dr=vec2(cos(an),sin(an)); float m=0.;
    for(int j=0;j<3;j++){ float r=(j==0?.022:j==1?.075:.21)/uDx; float v=(Y(p+ivec2(round(dr*r)))-y)/(r*uDx); m=max(m,v); }
    occ+=m/sqrt(1.+m*m);
  }
  float ao=1.-occ/8.;
  float sh=1.; vec2 hd=normalize(uSunDir.xz); float te=uSunDir.y/max(length(uSunDir.xz),1e-3);
  float st=.018;
  for(int i=0;i<18;i++){
    vec2 q=vec2(p)+.5+hd*st/uDx; float yy=Y(ivec2(floor(q)));
    float over=(yy-(y+st*te+.003))/(.004+st*.07);
    sh=min(sh,1.-over); st*=1.32; }
  o0=vec4(yh.y,s.y/max(s.x,1e-4),s.z,s.w);
  o1=vec4(n.x,n.z,ao,clamp(sh,0.,1.));
}`;

export class SnowSim {
  constructor(renderer, res) {
    this.r = renderer; this.res = res; this.rz = res / 2; this.dx = LX / res;
    this.bands = 4; this.band = 0; this.bandAcc = new Float32Array(4);
    this.contactScene = new THREE.Scene(); this.contactScene.matrixWorldAutoUpdate = true;
    this.cam = new THREE.OrthographicCamera(-46, 46, 32, -32, -200, 400); this.cam.rotation.x = -Math.PI / 2;
    this.p = { snowRate: 0, temp: -6, wind: new THREE.Vector2(), accel: 60, depthMax: 1.6, rain: 0 };
    this.outer = { h: .3, m: .03 }; this.wx = this.wz = 0; this.T = new Float64Array(CH / BH); this.dirty = new Set(); this.nWall = 0;
    this.cc = new Float32Array(KW * KH * 4); this._city(); this._build();
  }
  rt(res, opts) { return new THREE.WebGLRenderTarget(res, res / 2, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, ...opts }); }
  _build() {
    const res = this.res, HF = THREE.HalfFloatType, Lin = THREE.LinearFilter;
    this.A = this.rt(res); this.B = this.rt(res);
    this.gTex = this.rt(res, { format: THREE.RedFormat });
    this.contact = this.rt(res, { type: HF, depthBuffer: true });
    this.surf = this.rt(res, { format: THREE.RGFormat });
    this.map = this.rt(res, { type: HF, count: 2, magFilter: Lin, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.map.textures.forEach(t => { t.anisotropy = 8; });
    this.expo = this.expo || this.rt(512, { type: HF, magFilter: Lin, minFilter: Lin }); this.expo2 = this.expo2 || this.rt(512, { type: HF });
    this.occ = this.occ || this.rt(512, { type: HF, format: THREE.RGBAFormat, depthBuffer: true });
    this.occMain = this.occMain || this.rt(512, { type: HF, format: THREE.RGBAFormat, depthBuffer: true });
    this.dep = this.dep || this.rt(1024, { type: HF, magFilter: Lin, minFilter: Lin });
    this.back = this.back || this.rt(256);
    const uRes = { value: new THREE.Vector2(res, res / 2) }, uDx = { value: this.dx };
    const U = this.U = {
      sState: { value: null }, sGround: { value: this.gTex.texture }, uMask: this.uMask, uWin: G.uWin, sContact: { value: this.contact.texture }, sExpo: { value: this.expo.texture },
      uRes, uDx, uSticky: { value: 0 }, uFall: { value: 0 }, uRhoNew: { value: .1 }, uDtS: { value: 0 }, uTemp: { value: -6 }, uWindK: { value: 0 }, uSoft: { value: 0 },
      uWDir: { value: new THREE.Vector2(1, 0) }, uHop: { value: new THREE.Vector2() }, uDepthMax: { value: 1.6 }, uRain: { value: 0 }, sSurf: { value: this.surf.texture }, uNoise: G.uNoise, uSunDir: G.uSunDir, uGT: G.uGT, uTool: { value: new THREE.Vector4() }, uToolB: { value: new THREE.Vector4() }, uRect: { value: new THREE.Vector4() }, uStride: { value: 1 }
    };
    const pick = (...k) => Object.fromEntries(k.map(n => [n, U[n]]));
    const flowU = ['sState', 'sGround', 'sContact', 'sExpo', 'uNoise', 'uRes', 'uDx', 'uSticky', 'uFall', 'uRain', 'uRhoNew', 'uDtS', 'uTemp', 'uWindK', 'uSoft', 'uWDir', 'uHop', 'uDepthMax', 'uGT', 'uTool', 'uToolB', 'uRect', 'uStride', 'uMask', 'uWin'];
    this.mLocal = passMat(stepFrag(false), pick(...flowU));
    this.mGlobal = passMat(stepFrag(true), pick(...flowU));
    this.mSurf = passMat(surfFrag, pick('sState', 'uNoise', 'uDx', 'uGT', 'uWin'));
    this.mDerive = passMat(deriveFrag, pick('sSurf', 'sState', 'uRes', 'uDx', 'uSunDir'));
    this.mCopy = passMat(`uniform sampler2D t; out vec4 o; void main(){ o=texelFetch(t,ivec2(gl_FragCoord.xy),0); }`, { t: { value: null } });
    this.mResample = passMat(`uniform sampler2D t; uniform vec2 r; out vec4 o; void main(){ vec2 sz=vec2(textureSize(t,0)); vec2 q=gl_FragCoord.xy/r*sz-.5; ivec2 i=ivec2(floor(q)); vec2 f=fract(q); ivec2 m=ivec2(sz)-1;
      #define T(a,b) texelFetch(t,clamp(i+ivec2(a,b),ivec2(0),m),0)
      o=mix(mix(T(0,0),T(1,0),f.x),mix(T(0,1),T(1,1),f.x),f.y); }`, { t: { value: null }, r: { value: new THREE.Vector2(res, res / 2) } });
    /* окно: своя картинка со сдвигом, а где её нет — снег города; внутри стен снега нет */
    this.mUp = passMat(GLSL_COMMON + `uniform sampler2D sState,sGround,sCity; uniform ivec2 uSh; uniform float uUse,uDx; out vec4 o; void main(){ ivec2 p=ivec2(gl_FragCoord.xy), q=p+uSh, m=textureSize(sState,0); vec2 w=gl_FragCoord.xy*uDx-HXZ+uWin;
      if(uUse>.5&&all(greaterThanEqual(q,ivec2(0)))&&all(lessThan(q,m))) o=texelFetch(sState,q,0); else { o=texture(sCity,w/CXZ+.5); if(texelFetch(sGround,p,0).x-ground(w)>.3) o=vec4(0.); } }`, { sState: U.sState, sGround: U.sGround, sCity: { value: this.C.texture }, uDx, uGT: G.uGT, uWin: G.uWin, uSh: { value: new THREE.Vector2() }, uUse: { value: 0 } });
    this.mDown = passMat(GLSL_COMMON + `uniform sampler2D sState; uniform float uDx; out vec4 o; void main(){ vec2 a=((gl_FragCoord.xy-.5)*${CD.toFixed(3)}-CXZ*.5-uWin+HXZ)/uDx, b=a+${CD.toFixed(3)}/uDx; ivec2 i0=ivec2(floor(a+.01)), i1=ivec2(ceil(b-.01)); vec4 s=vec4(0.); float n=0.;
      for(int j=i0.y;j<i1.y;j++) for(int i=i0.x;i<i1.x;i++){ vec2 k=min(b,vec2(i,j)+1.)-max(a,vec2(i,j)); float w=max(k.x,0.)*max(k.y,0.); s+=texelFetch(sState,ivec2(i,j),0)*w; n+=w; } o=s/max(n,1e-5); }`, { sState: U.sState, uDx, uGT: G.uGT, uWin: G.uWin });
    this.mGround = passMat(GLSL_COMMON + `uniform float uDx; out vec4 o; void main(){ o=vec4(ground(gl_FragCoord.xy*uDx-HXZ+uWin)); }`, { uDx, uGT: G.uGT, uWin: G.uWin });
    this.mExpo = passMat(GLSL_COMMON + `uniform sampler2D sOcc; uniform vec3 uD; uniform float uA; out vec4 o;
      void main(){ vec2 p=gl_FragCoord.xy/vec2(512.,256.)*LXZ-HXZ; float y=ground(p+uWin)+.12; vec2 q=p-uD.xz/uD.y*y; float t=texture(sOcc,q/(HXZ*1.3)*.5+.5).x;
      o=vec4(t>y+.12?.04:1.,0.,0.,uA); }`, { uGT: G.uGT, uWin: G.uWin, sOcc: { value: this.occ.texture }, uD: { value: new THREE.Vector3(0, -1, 0) }, uA: { value: 1 } }, { transparent: true, blending: THREE.NormalBlending });
    this.mAddDep = passMat(`uniform sampler2D sState,sDep; uniform vec2 uRes; out vec4 o; void main(){ vec4 s=texelFetch(sState,ivec2(gl_FragCoord.xy),0); vec4 d=texture(sDep,gl_FragCoord.xy/uRes);
      s.x+=d.x; s.y+=d.y; s.z=clamp(s.z+(1.-s.z)*clamp(d.x/.03,0.,1.)*.9,0.,1.); o=s; }`, { sState: U.sState, sDep: { value: this.dep.texture }, uRes });
    this.mBack = passMat(`uniform sampler2D sState; uniform vec2 uRes; out vec4 o; void main(){ int k=int(uRes.x)/256; ivec2 b=ivec2(gl_FragCoord.xy)*k; vec4 a=vec4(0.); for(int j=0;j<k;j++) for(int i=0;i<k;i++) a+=texelFetch(sState,b+ivec2(i,j),0); o=a/float(k*k); }`, { sState: U.sState, uRes });
    if (!this.splat) this._buildSplats();
    if (!this.occMat) this.occMat = new THREE.ShaderMaterial({
      uniforms: { uD: { value: new THREE.Vector3(0, -1, 0) }, uWin: G.uWin }, side: THREE.DoubleSide,
      vertexShader: `uniform vec3 uD; uniform vec2 uWin; varying float vY; void main(){ vec4 w=vec4(position,1.);
        #ifdef USE_INSTANCING
        w=instanceMatrix*w;
        #endif
        w=modelMatrix*w; vY=w.y; vec2 q=w.xz-uWin-uD.xz/uD.y*w.y; gl_Position=vec4(q/vec2(${(HX * 1.3).toFixed(3)},${(HZ * 1.3).toFixed(3)}),-w.y*.03,1.); }`,
      fragmentShader: `varying float vY; void main(){ gl_FragColor=vec4(vY); }`
    });
    if (!this.cpu) this.cpu = new Float32Array(256 * 128 * 4);
    this.expoAge = 0;
  }
  _buildSplats() {
    const N = this.maxSplat = 400;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.sA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.sB = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
    g.setAttribute('a', this.sA); g.setAttribute('rho', this.sB); g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      uniforms: { uWin: G.uWin },
      vertexShader: `uniform vec2 uWin; attribute vec4 a; attribute float rho; varying vec2 vP; varying vec3 vD; void main(){ vP=position.xy; vD=vec3(a.w,rho,a.x*17.+a.y*31.); gl_Position=vec4((a.xy-uWin+position.xy*a.z)/vec2(${HX.toFixed(3)},${HZ.toFixed(3)}),0.,1.); }`,
      fragmentShader: `varying vec2 vP; varying vec3 vD; void main(){ float r=length(vP); float an=atan(vP.y,vP.x); r*=1.+.22*sin(an*3.+vD.z)+.12*sin(an*7.+vD.z*2.); float f=max(0.,1.-r*r); f*=f; gl_FragColor=vec4(vD.x*f,vD.x*f*vD.y,0.,1.); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true
    });
    this.splat = new THREE.Mesh(g, m); this.splat.frustumCulled = false; this.splatScene = new THREE.Scene(); this.splatScene.add(this.splat);
    this.nSplat = 0; this.sRect = null; this.depDirty = false;
  }
  /* Высыпать объём vol (м³) снега в точку */
  deposit(x, z, r, vol, rho = .15) {
    if (!(vol > 0 && r > 0 && rho > 0) || !(Math.abs(x - this.wx) <= HX - .1 && Math.abs(z - this.wz) <= HZ - .1) || this.nSplat >= this.maxSplat) return;
    r = Math.max(r, .03);
    const dh = Math.min(vol / (Math.PI * r * r / 3) / 1.078, .3)   /* 1,078 — поправка на неровный край комка */, i = this.nSplat++;
    this.sA.array.set([x, z, r, dh], i * 4); this.sB.array[i] = rho;
    const s = this.sRect || (this.sRect = [1e9, 1e9, -1e9, -1e9]);
    s[0] = Math.min(s[0], x - r * 1.1); s[1] = Math.min(s[1], z - r * 1.1); s[2] = Math.max(s[2], x + r * 1.1); s[3] = Math.max(s[3], z + r * 1.1);
  }
  toRect(x0, z0, x1, z1) {
    const n = this.res, m = this.rz, fx = v => clamp(Math.floor(((v - this.wx) / LX + .5) * n), 0, n), fz = v => clamp(Math.floor(((v - this.wz) / LZ + .5) * m), 0, m);
    const a = fx(x0), b = fz(z0), c = fx(x1) + 1, d = fz(z1) + 1;
    return [a, b, Math.min(c, n) - a, Math.min(d, m) - b];
  }
  /* ================= Снег всего города: 2560×1792 клеток по 12 см =================
     Окно точной физики каждые полсекунды пишет сюда свой снег, а сдвигаясь, забирает отсюда новую полосу. */
  _city() {
    const HF = THREE.HalfFloatType, Lin = THREE.LinearFilter, mk = (w, h, o) => new THREE.WebGLRenderTarget(w, h, { type: HF, format: THREE.RGBAFormat, minFilter: Lin, magFilter: Lin, depthBuffer: false, stencilBuffer: false, ...o }), F = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.C = mk(CW, CH); this.C.scissorTest = false; this.band_ = mk(CW, BH, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.pk = mk(CW, BH, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.sb = mk(256, 128, F); this.kb = mk(KW, KH, F); this.uMask = { value: null };
    const T = { value: null }, uY = { value: 0 }, base = { t: T, uY };
    this.mBandBack = passMat(`uniform sampler2D t; uniform float uY; out vec4 o; void main(){ o=texelFetch(t,ivec2(gl_FragCoord.xy)-ivec2(0,int(uY)),0); }`, base);
    this.mPack = passMat(`uniform sampler2D t; uniform float uY; out vec4 o; void main(){ vec4 s=texelFetch(t,ivec2(gl_FragCoord.xy)+ivec2(0,int(uY)),0); float q=floor(clamp(s.x/2.5,0.,1.)*65535.+.5), r=s.x>1e-5?s.y/s.x:.1, a=floor(q/256.); o=vec4(a,q-a*256.,floor(sqrt(clamp(r/.95,0.,1.))*255.+.5),floor(clamp(s.z,0.,1.)*15.+.5)*16.+floor(clamp(s.w,0.,1.)*15.+.5))/255.; }`, base);
    this.mUnpack = passMat(`uniform sampler2D t; uniform float uY; out vec4 o; void main(){ vec4 c=floor(texelFetch(t,ivec2(gl_FragCoord.xy)-ivec2(0,int(uY)),0)*255.+.5); float h=(c.x*256.+c.y)/65535.*2.5, r=c.z/255.; r=r*r*.95; float z=floor(c.w/16.); o=vec4(h,h*r,z/15.,(c.w-z*16.)/15.); }`, base);
    this.mBox = passMat(`uniform sampler2D t; uniform vec2 uO; uniform float uK; out vec4 o; void main(){ int k=int(uK); ivec2 b=ivec2(uO)+ivec2(gl_FragCoord.xy)*k, m=textureSize(t,0)-1; vec4 a=vec4(0.); for(int j=0;j<k;j++) for(int i=0;i<k;i++) a+=texelFetch(t,clamp(b+ivec2(i,j),ivec2(0),m),0); o=a/float(k*k); }`, { t: { value: this.C.texture }, uO: { value: new THREE.Vector2() }, uK: { value: 2 } });
    /* начальный снег: ровный покров, на улицах накатанные колеи, под крышами пусто. uS: центр объекта, толщина, полуглубина */
    const HEAD = GLSL_COMMON + `uniform sampler2D uMask,uNoise; uniform vec4 uRoof[2]; bool roof(vec2 w){ for(int i=0;i<2;i++) if(w.x>uRoof[i].x&&w.y>uRoof[i].y&&w.x<uRoof[i].z&&w.y<uRoof[i].w) return true; return false; }
      float lane(vec2 w){ float a=abs(w.y), b=abs(abs(w.x)-46.08); a=a<b?a:b; float l=abs(abs(a-3.5)-1.75), t=abs(l-.78); return 1.-smoothstep(.12,.42,t); }\n`, hu = { uMask: this.uMask, uNoise: G.uNoise, uRoof: ROOF, uGT: G.uGT, uWin: G.uWin };
    this.mCity = passMat(HEAD + `uniform vec4 uS[5]; uniform float uLawn,uRho; out vec4 o; void main(){ vec2 w=gl_FragCoord.xy*${CD.toFixed(3)}-CXZ*.5; vec4 mk=texture(uMask,w/CXZ+.5); float h=uLawn, r=uRho; if(mk.a>.9||roof(w)){ o=vec4(0.); return; }
        if(mk.b>.5){ float t=lane(w); h=mix(.16,.035,t); r=mix(.24,.52,t); } for(int i=0;i<5;i++){ vec2 q=abs(w-uS[i].xy); if(q.x<HXZ.x&&q.y<uS[i].w){ h=uS[i].z; r=uRho; } }
        h*=driftNoise(w); o=vec4(h,h*r,0.,0.); }`, { ...hu, uS: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector4(1e4, 1e4, 0, 0)) }, uLawn: { value: .3 }, uRho: { value: .1 } });
    /* «прожитое без игрока»: осадки, оседание, накат машинами на улицах, оттепель, мороз и работа бригады одной порцией погоды */
    this.mAge = passMat(HEAD + `uniform sampler2D t; uniform float uRho,uY; uniform vec4 uE,uF,uCrew; uniform vec2 uWDir; out vec4 o; /* uE: снег м, часы, градусо-часы тепла, мороза; uF: дождь м, бригада, ветер */
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy)+ivec2(0,int(uY)); vec2 w=(vec2(p)+.5)*${CD.toFixed(3)}-CXZ*.5; vec4 s=texelFetch(t,p,0), mk=texelFetch(uMask,p/2,0); if(mk.a>.9){ o=s; return; } if(roof(w)){ o=vec4(0.); return; } bool ice=mk.g>.5;
        if(uF.y>0.){ vec2 c=abs(w-uCrew.xy); if(c.x<uCrew.z&&c.y<uCrew.w&&mk.r>.5&&texture(uNoise,w*.045+uF.w).b<uF.y*.95){ float k=min(1.,.012/max(s.x,1e-4)); s.x*=k; s.y*=k; s.z=.3; s.w=max(s.w,.0); } }
        if(uE.x>0.){ float lee=0.; if(uF.z>.5) for(int i=1;i<6;i++){ float d=float(i)*1.1; lee=max(lee,smoothstep(.5,1.,textureLod(uMask,(w-uWDir*d)/CXZ+.5,0.).a)*(1.-float(i)*.15)); }
          float a=uE.x*driftNoise(w)*(1.+lee*1.3)*(uF.z>.5?.75+.7*texture(uNoise,w*.06+.2).b:1.)*(1.-smoothstep(1.3,1.6,s.x)); s.x+=a; s.y+=a*uRho; s.z*=exp(-a/.014); if(ice) s.w*=exp(-a/.012); }
        if(s.x>1e-4){ float r=s.y/s.x; if(r<.27) r=mix(r,.27,1.-exp(-uE.y/45.*(1.+s.y*8.))); if(mk.b>.5&&mk.r<.5&&r<.56) r=mix(r,.56,1.-exp(-uE.y*(.10+.9*lane(w)))); s.x=s.y/r; }
        if(uF.x>0.){ if(uE.z<=0.){ s.y+=uF.x; s.x+=uF.x/.88; } else { float dry=1.-smoothstep(.004,.02,s.x); s.y+=uF.x*.6*(1.-dry); s.w=min(1.,s.w+uF.x*(120.+900.*dry)); if(s.x<.002){ s.x=.002; s.y=.0018; } } }
        if(uE.z>0.&&s.x>1e-4){ float r=s.y/s.x, m=min(uE.z*1.87e-4,s.y); s.y-=m; s.x=s.y/r; s.w=min(1.,s.w+m*60.+uE.z*.0072); if(s.x<.004&&uF.x<=0.){ float k=exp(-uE.y*.5); s.x*=k; s.y*=k; } }
        else if(!ice&&s.w>.001&&s.x>1e-5){ float k=exp(-uE.y*.72-uE.w*.072), dw=s.w*(1.-k), r=s.y/s.x; s.w*=k; if(r<.87) r=mix(r,.87,clamp(dw*1.4,0.,1.)); s.x=s.y/r; }
        s.x=max(s.x,0.); s.y=clamp(s.y,s.x*.03,s.x*.9); o=clamp(s,vec4(0.),vec4(4.,4.,1.,1.)); }`, { ...hu, t: T, uY, uRho: { value: .1 }, uE: { value: new THREE.Vector4() }, uF: { value: new THREE.Vector4() }, uCrew: { value: new THREE.Vector4() }, uWDir: { value: new THREE.Vector2(1, 0) } });
    /* старый снимок объекта 61×31 м → на своё место в городе */
    this.mPut = passMat(`uniform sampler2D t; uniform vec2 uO; out vec4 o; void main(){ ivec2 b=(ivec2(gl_FragCoord.xy)-ivec2(uO))*2; vec4 a=vec4(0.); for(int j=0;j<2;j++) for(int i=0;i<2;i++) a+=texelFetch(t,b+ivec2(i,j),0); o=a*.25; }`, { t: T, uO: { value: new THREE.Vector2() } });
    this.mShift = passMat(`uniform sampler2D t; uniform vec2 uO; out vec4 o; void main(){ ivec2 q=ivec2(gl_FragCoord.xy)+ivec2(uO); o=all(greaterThanEqual(q,ivec2(0)))&&all(lessThan(q,ivec2(512,256)))?texelFetch(t,q,0):vec4(1.); }`, { t: T, uO: { value: new THREE.Vector2() } });
    /* «стены» — борта, машины, дома: снег сквозь них не проходит */
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.wA = null; this.wall = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uWin: G.uWin }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, vertexShader: `uniform vec2 uWin; attribute vec4 a; attribute vec3 b; varying float vH; void main(){ vec2 q=position.xy*a.zw; vH=b.z; gl_Position=vec4((a.xy-uWin+vec2(q.x*b.x+q.y*b.y,-q.x*b.y+q.y*b.x))/vec2(${HX.toFixed(3)},${HZ.toFixed(3)}),0.,1.); }`, fragmentShader: 'varying float vH; void main(){ gl_FragColor=vec4(vH); }' })); this.wall.frustumCulled = false; this.wallScene = new THREE.Scene(); this.wallScene.add(this.wall);
  }
  setTown(town) { this.town = town; this.uMask.value = town.mask; this.walls(); }
  /* список стен изменился (повалили забор, починили) */
  walls() { const L = this.town.solids.filter(o => !o.soft && !o.off), n = L.length, g = this.wall.geometry, m = this.dx * .75; if (!this.wA || this.wA.count < n) { g.setAttribute('a', this.wA = new THREE.InstancedBufferAttribute(new Float32Array((n + 40) * 4), 4)); g.setAttribute('b', this.wB = new THREE.InstancedBufferAttribute(new Float32Array((n + 40) * 3), 3)); } L.forEach((o, i) => { this.wA.array.set([o.x, o.z, Math.max(o.hx, m), Math.max(o.hz, m)], i * 4); this.wB.array.set([Math.cos(o.yaw || 0), Math.sin(o.yaw || 0), ground(o.x, o.z) + (o.h || 1)], i * 3); }); g.instanceCount = n; this.wA.needsUpdate = this.wB.needsUpdate = true; this._ground(); }
  _ground() { const r = this.r, a = r.autoClear; pass(r, this.mGround, this.gTex); r.autoClear = false; r.render(this.wallScene, this.cam); r.autoClear = a; r.setRenderTarget(null); }
  inside(x, z, m = 0) { return Math.abs(x - this.wx) < HX - m && Math.abs(z - this.wz) < HZ - m; }
  /* прямоугольник города в клетках */
  _cr(x, z, hx = HX, hz = HZ) { const a = Math.round((x - hx + CX / 2) / CD), b = Math.round((z - hz + CZ / 2) / CD); return [a, b, Math.round(hx * 2 / CD), Math.round(hz * 2 / CD)]; }
  /* снег окна → в город */
  down() { if (!this.live) return; this.U.sState.value = this.A.texture; const q = this._cr(this.wx, this.wz); pass(this.r, this.mDown, this.C, q); this.C.scissorTest = false; for (let j = Math.max(0, Math.floor(q[1] / BH)); j <= Math.min(CH / BH - 1, Math.floor((q[1] + q[3] - 1) / BH)); j++) this.dirty.add(j); }
  /* снег города → в окно; keep — сколько клеток своей картинки сохранить со сдвигом */
  up(sx = 0, sz = 0, keep = false) { const u = this.mUp.uniforms; u.uSh.value.set(sx, sz); u.uUse.value = keep ? 1 : 0; this.U.sState.value = this.A.texture; pass(this.r, this.mUp, this.B); [this.A, this.B] = [this.B, this.A]; this.mCopy.uniforms.t.value = this.A.texture; pass(this.r, this.mCopy, this.B); this.full = true; this.live = true; }
  /* передвинуть окно; центр кратен 3,84 м, чтобы клетки совпадали */
  moveTo(x, z) {
    x = clamp(Math.round(x / STEP) * STEP, -CX / 2 + HX, CX / 2 - HX); z = clamp(Math.round(z / STEP) * STEP, -CZ / 2 + HZ, CZ / 2 - HZ); const dx = x - this.wx, dz = z - this.wz; if (this.live && Math.abs(dx) < .01 && Math.abs(dz) < .01) return false;
    const keep = !!this.live && Math.abs(dx) < LX && Math.abs(dz) < LZ, auto = this.r.autoClear; this.r.autoClear = false; this.down(); this.wx = WIN.x = x; this.wz = WIN.z = z; G.uWin.value.set(x, z); this._ground(); this.up(Math.round(dx / this.dx), Math.round(dz / this.dx), keep);
    this.mShift.uniforms.t.value = this.expo.texture; this.mShift.uniforms.uO.value.set(keep ? Math.round(dx / .12) : 9e3, Math.round(dz / .12)); pass(this.r, this.mShift, this.expo2); [this.expo, this.expo2] = [this.expo2, this.expo]; this.U.sExpo.value = this.expo.texture; if (keep) this.expoAge = Math.min(this.expoAge, 100); else { this.expoAge = 0; this.expoInit = false; }
    this._shiftCpu(this.cpu, x - dx, z - dz); this.gen = (this.gen || 0) + 1; this.moved = true; this.r.autoClear = auto; this.r.setRenderTarget(null); return true;
  }
  /* учётная сетка окна (24 см), снятая при центре (ox, oz), переезжает на нынешнее место */
  _shiftCpu(src, ox, oz) { const n = this.cpuB ||= new Float32Array(256 * 128 * 4), di = Math.round((this.wx - ox) / .24), dj = Math.round((this.wz - oz) / .24), q = this._t2 ||= {}; for (let j = 0; j < 128; j++) for (let i = 0; i < 256; i++) { const a = i + di, b = j + dj, k = (j * 256 + i) * 4; if (a >= 0 && b >= 0 && a < 256 && b < 128) { const m = (b * 256 + a) * 4; n[k] = src[m]; n[k + 1] = src[m + 1]; n[k + 2] = src[m + 2]; n[k + 3] = src[m + 3]; } else { this.far(this.wx - HX + (i + .5) * .24, this.wz - HZ + (j + .5) * .24, q); n[k] = q.h; n[k + 1] = q.m; n[k + 2] = 0; n[k + 3] = q.w; } } if (src === this.cpu) { this.cpuB = this.cpu; } this.cpu = n; if (this.cpuB === n) this.cpuB = null; }
  /* грубый снег города для процессора: чужие машины и карта */
  far(x, z, out) { const i = Math.floor((x + CX / 2) / KD), j = Math.floor((z + CZ / 2) / KD); if (i < 0 || j < 0 || i >= KW || j >= KH) { out.h = this.outer.h; out.m = this.outer.m; out.w = 0; return out; } const k = (j * KW + i) * 4; out.h = this.cc[k]; out.m = this.cc[k + 1]; out.w = this.cc[k + 3]; return out; }
  cityInit(sites, lawn) { const u = this.mCity.uniforms, rho = freshDensity(this.p.temp); u.uLawn.value = lawn; u.uRho.value = rho; u.uS.value.forEach((v, i) => { const q = sites[i]; q ? v.set(q.x, q.z, q.h, q.hz ?? HZ) : v.set(1e4, 1e4, 0, 0); }); pass(this.r, this.mCity, this.C); this.C.scissorTest = false; Object.assign(this.outer, { h: lawn, m: lawn * rho }); this.live = false; }
  putRect(f, x, z) { const t = new THREE.DataTexture(f, 1024, 512, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; const q = this._cr(x, z); this.mPut.uniforms.t.value = t; this.mPut.uniforms.uO.value.set(q[0], q[1]); pass(this.r, this.mPut, this.C, q); this.C.scissorTest = false; t.dispose(); }
  /* полоса j проживает порции погоды list */
  ageBand(j, list, sites) {
    const u = this.mAge.uniforms, wn = this.p.wind, l = Math.hypot(wn.x, wn.y) || 1; u.uWDir.value.set(wn.x / l, wn.y / l); u.uY.value = j * BH; const auto = this.r.autoClear; this.r.autoClear = false;
    list.forEach((e, i) => { u.uE.value.set(e.f, e.h, e.d, e.z); u.uF.value.set(e.rn, e.c, e.w, (i * .37 + e.c * 7.1) % 1); u.uRho.value = e.f > 0 ? e.m / e.f : .1; const o = e.c && sites?.[e.site]?.o; if (o) u.uCrew.value.set(o[0], o[1], HX, HZ); else u.uCrew.value.set(0, 0, e.c ? 1e4 : 0, e.c ? 1e4 : 0); u.t.value = this.C.texture; pass(this.r, this.mAge, this.band_); u.t.value = this.band_.texture; this.mBandBack.uniforms.uY.value = j * BH; pass(this.r, this.mBandBack, this.C, [0, j * BH, CW, BH]); this.C.scissorTest = false; }); this.r.autoClear = auto; this.r.setRenderTarget(null);
  }
  packBand(j) { const u = this.mPack.uniforms, b = new Uint8Array(CW * BH * 4), a = this.r.autoClear; this.r.autoClear = false; u.t.value = this.C.texture; u.uY.value = j * BH; pass(this.r, this.mPack, this.pk); this.r.autoClear = a; this.r.setRenderTarget(null); return this.r.readRenderTargetPixelsAsync(this.pk, 0, 0, CW, BH, b).then(() => b); }
  unpackBand(j, b) { const t = new THREE.DataTexture(b, CW, BH, THREE.RGBAFormat, THREE.UnsignedByteType), u = this.mUnpack.uniforms; t.needsUpdate = true; u.t.value = t; u.uY.value = j * BH; pass(this.r, this.mUnpack, this.C, [0, j * BH, CW, BH]); this.C.scissorTest = false; t.dispose(); }
  /* учётная сетка объекта 256×128 клеток по 24 см прямо из снега города */
  readSite(x, z) { this.down(); const u = this.mBox.uniforms, q = this._cr(x, z), a = this.r.autoClear; this.r.autoClear = false; u.uO.value.set(q[0], q[1]); u.uK.value = 2; pass(this.r, this.mBox, this.sb); this.r.autoClear = a; this.r.setRenderTarget(null); const f = new Float32Array(256 * 128 * 4); return this.r.readRenderTargetPixelsAsync(this.sb, 0, 0, 256, 128, f).then(() => f); }
  readFar() { if (this.farP) return this.farP; const u = this.mBox.uniforms, a = this.r.autoClear; this.r.autoClear = false; u.uO.value.set(0, 0); u.uK.value = 8; pass(this.r, this.mBox, this.kb); this.r.autoClear = a; this.r.setRenderTarget(null); const f = this.ccB || new Float32Array(KW * KH * 4); return this.farP = this.r.readRenderTargetPixelsAsync(this.kb, 0, 0, KW, KH, f).then(() => { this.ccB = this.cc; this.cc = f; }).finally(() => { this.farP = null; }); }
  resize(res) { this.down(); const dead = [this.A, this.B, this.gTex, this.contact, this.surf, this.map]; this.res = res; this.rz = res / 2; this.dx = LX / res; this._build(); dead.forEach(t => t.dispose()); this.walls(); this.up(); this.r.setRenderTarget(null); }
  _runLocal(rect, iters, wide) {
    const W = Math.max(2, Math.round(3 * this.res / 1024));
    if (rect[2] <= 0 || rect[3] <= 0) return;
    iters += iters & 1; this.U.uRect.value.set(...rect);   /* чётное число проходов: полный кадр всегда остаётся в A */
    for (let i = 0; i < iters; i++) {
      this.U.uStride.value = wide && i & 1 ? (i & 2 ? W * 2 : W) : 1; this.U.sState.value = this.A.texture; pass(this.r, this.mLocal, this.B, rect);
      [this.A, this.B] = [this.B, this.A];
    }
  }
  /* после прохода A→B в прямоугольнике вернуть результат в A */
  _back(rect) { this.mCopy.uniforms.t.value = this.B.texture; pass(this.r, this.mCopy, this.A, rect); }
  _derive(rect) {
    this.U.sState.value = this.A.texture;
    pass(this.r, this.mSurf, this.surf, rect); pass(this.r, this.mDerive, this.map, rect);
  }
  fallDir(out, k = .35) { const w = this.p.wind; return out.set(w.x * k, -1.15, w.y * k).normalize(); }

  step(dt, bodies, scene) {
    const r = this.r, U = this.U, P = this.p, auto = r.autoClear; if (!this.live) return;
    r.autoClear = false; this.cam.position.set(this.wx, 150, this.wz);
    const sun = Math.hypot(P.wind.x, P.wind.y);
    U.uSticky.value = stickiness(P.temp); U.uRhoNew.value = freshDensity(P.temp); U.uTemp.value = P.temp; U.uDepthMax.value = P.depthMax;

    /* 1. контактная карта */
    r.setRenderTarget(this.contact); this.contact.scissorTest = false;
    r.setClearColor(new THREE.Color(1e4, 0, 0), 1); r.clear(true, true, false);
    r.render(this.contactScene, this.cam);

    /* 2. сжатие/выталкивание/осыпание вокруг тел */
    const rects = [];
    for (const b of bodies) { const q = this.toRect(b.x - b.r, b.z - b.r, b.x + b.r, b.z + b.r); rects.push(q); const T = b.tool; if (T) { U.uTool.value.set(T.x, T.z, T.c, T.s); U.uToolB.value.set(T.hx, T.hz, T.mode, 0); } else U.uToolB.value.z = 0; this._runLocal(q, b.it || 8, b.wide); }

    /* 3. осыпавшиеся комья */
    if (this.nSplat) {
      this.splat.geometry.instanceCount = this.nSplat; this.sA.needsUpdate = this.sB.needsUpdate = true;
      r.setRenderTarget(this.dep); r.setClearColor(0x000000, 0); r.clear(true, false, false); r.render(this.splatScene, this.cam);
      const q = this.toRect(...this.sRect); U.sState.value = this.A.texture;
      pass(r, this.mAddDep, this.B, q); this._back(q); if (q[2] * q[3] < this.res * this.rz * .25) rects.push(q);
      this.nSplat = 0; this.sRect = null;
    }

    /* 4. глобальный шаг — полосами, чтобы размазать стоимость по кадрам */
    for (let i = 0; i < 4; i++) this.bandAcc[i] += dt;
    const bh = Math.ceil(this.rz / this.bands), b = this.band, rect = [0, b * bh, this.res, Math.min(bh, this.rz - b * bh)];
    const bdt = Math.min(this.bandAcc[b], 1); this.bandAcc[b] = 0;
    const ds = bdt * P.accel, fall = P.snowRate / 100 / 3600 * ds;
    U.uFall.value = fall; U.uRain.value = P.rain / 1000 / 3600 * ds; U.uDtS.value = ds; U.uSoft.value = Math.min(.05, fall * 40);
    const u2 = Math.max(0, sun * sun - 36); U.uWindK.value = Math.min(u2 * 1.2e-7 * ds, .004);
    if (sun > .01) U.uWDir.value.set(P.wind.x / sun, P.wind.y / sun);
    const hop = (.06 + Math.random() * .28) / this.dx, ja = (Math.random() - .5) * .5, wd = U.uWDir.value;
    U.uHop.value.set(Math.round((wd.x * Math.cos(ja) - wd.y * Math.sin(ja)) * hop), Math.round((wd.y * Math.cos(ja) + wd.x * Math.sin(ja)) * hop));
    U.sState.value = this.A.texture; pass(r, this.mGlobal, this.B, rect); this._back(rect);
    this.band = (b + 1) % this.bands;

    /* равнина за пределами площадки: та же физика, но один столб */
    const o = this.outer, dsF = dt * P.accel;
    let add = P.snowRate / 360000 * dsF * (1 - clamp((o.h - P.depthMax * .8) / (P.depthMax * .2), 0, 1));
    o.h += add; o.m += add * U.uRhoNew.value;
    if (o.h > 1e-4) {
      let rk = o.m / o.h * 1000; const Tn = Math.max(-P.temp, 0);
      const rate = .5 * o.m * 9810 / (3.6e6 * Math.exp(.08 * Tn + .021 * rk)) + 2.78e-6 * Math.exp(-.04 * Tn) * (rk < 150 ? 1 : Math.exp(-.046 * (rk - 150)));
      rk = Math.min(rk * (1 + Math.min(rate * dsF, .2)), Math.max(rk, 450));
      if (P.temp > 0) o.m = Math.max(o.m - P.temp * 5.2e-8 * dsF, 0);
      o.h = o.m / rk * 1000;
    }

    /* 5. нормали/AO/тени: вокруг тел каждый кадр, остальное — полосами */
    this.map.texture.generateMipmaps = false; this.map.textures.forEach(t => t.generateMipmaps = false);
    if (this.full) { this.map.textures.forEach(t => t.generateMipmaps = true); this._derive(null); this.full = false; }
    else {
      for (const q of rects) if (q[2] > 0 && q[3] > 0) this._derive(q);
      if (this.band === 0) this.map.textures.forEach(t => t.generateMipmaps = true);
      this._derive(rect);
    }

    /* 6. карта «видимости неба» вдоль направления падения снега */
    /* пока окно едет, видимость неба досчитывается не в каждом кадре */
    this.eF = (this.eF || 0) + 1; if (scene && this.expoAge < 260 && (!this.expoInit && this.expoAge < 6 || this.eF % (this.expoAge < 60 ? 3 : 8) === 0)) {
      const D = this.occMat.uniforms.uD.value, mask = this.cam.layers.mask;
      const draw = (rt) => {
        const om = scene.overrideMaterial, bg = scene.background; scene.overrideMaterial = this.occMat; scene.background = null; this.cam.layers.set(1);
        r.setRenderTarget(rt); r.setClearColor(new THREE.Color(-100, 0, 0), 1); r.clear(true, true, false); r.render(scene, this.cam);
        scene.overrideMaterial = om; scene.background = bg; this.cam.layers.mask = mask;
      };
      if (this.expoAge % 12 === 0 || this.moved) { this.moved = false; this.fallDir(D); draw(this.occMain); this.mainDir = D.clone(); this.occX = this.wx; this.occZ = this.wz; }
      this.fallDir(D); const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * .42; D.x += Math.cos(a) * q; D.z += Math.sin(a) * q; D.normalize();
      draw(this.occ); this.mExpo.uniforms.uD.value.copy(D); this.mExpo.uniforms.uA.value = this.expoAge < 1 && !this.expoInit ? 1 : Math.max(.03, this.expoInit ? 0 : 1 / (this.expoAge + 1));
      pass(r, this.mExpo, this.expo); this.expoAge++; if (this.expoAge === 60) this.expoInit = true;
    }

    /* 7. асинхронное чтение на CPU — для физики ступней и комьев */
    if (!this.pending && (this.frame = (this.frame || 0) + 1) % 3 === 0) {
      U.sState.value = this.A.texture; pass(r, this.mBack, this.back); this.pending = true; this.buf = this.buf || new Float32Array(256 * 128 * 4); const ox = this.wx, oz = this.wz;
      r.readRenderTargetPixelsAsync(this.back, 0, 0, 256, 128, this.buf).then(() => { if (ox === this.wx && oz === this.wz) [this.cpu, this.buf] = [this.buf, this.cpu]; else this._shiftCpu(this.buf, ox, oz); this.fresh = true; this.pending = false; }).catch(() => { this.pending = false; });
    }
    if ((this.tD = (this.tD || 0) + dt) > .5) { this.tD = 0; this.down(); } if ((this.tK = (this.tK || 0) + dt) > 2) { this.tK = 0; this.readFar(); }
    r.setRenderTarget(null); r.autoClear = auto;
  }
  windChanged() { this.expoAge = 0; }
  /* толщина и масса снега в точке (CPU) */
  sample(x, z, out = {}) {
    const u = ((x - this.wx) / LX + .5) * 256 - .5, v = ((z - this.wz) / LZ + .5) * 128 - .5;
    if (u < 1 || v < 1 || u > 253 || v > 125) return this.far(x, z, out);
    const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, c = this.cpu, k = (j * 256 + i) * 4, k2 = k + 1024;
    const w0 = (1 - f) * (1 - g), w1 = f * (1 - g), w2 = (1 - f) * g, w3 = f * g;
    out.h = c[k] * w0 + c[k + 4] * w1 + c[k2] * w2 + c[k2 + 4] * w3; out.m = c[k + 1] * w0 + c[k + 5] * w1 + c[k2 + 1] * w2 + c[k2 + 5] * w3; return out;
  }
  /* сцепление с тем, что под колёсами: коэффициент трения и доля наледи */
  grip(x, z, out = {}) {
    let i = Math.floor(((x - this.wx) / LX + .5) * 256), j = Math.floor(((z - this.wz) / LZ + .5) * 128), k = (j * 256 + i) * 4, c = this.cpu; if (i < 0 || j < 0 || i > 255 || j > 127) { i = clamp(Math.floor((x + CX / 2) / KD), 0, KW - 1); j = clamp(Math.floor((z + CZ / 2) / KD), 0, KH - 1); k = (j * KW + i) * 4; c = this.cc; } const h = c[k], r = h > 1e-5 ? c[k + 1] / h : .1, w = c[k + 3];
    out.ice = h > .0015 && h < .07 && r > .6 && w < .5 ? 1 : 0; out.mu = out.ice ? .13 : h < .012 ? (w > .45 ? .5 : .68) : w > .45 ? .24 : .30 + .10 * clamp((r - .1) / .3, 0, 1); return out;
  }
  surfaceY(x, z) { return ground(x, z) + this.sample(x, z, this._t || (this._t = {})).h; }
}

/* Материал тела для контактной карты: рендер «снизу», минимальная высота побеждает.
   uBlade>0 — отвал: выталкивает строго вдоль uDir, края загнуты внутрь на uCup.
   uLug>0 — протектор/грунтозацепы, рисунок неподвижен относительно земли (uRoll — пройденный путь) */
export function contactMaterial(o = {}) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uWin: G.uWin, uVel: { value: new THREE.Vector3() }, uRho: { value: .4 }, uPush: { value: o.push ?? .7 }, uBlade: { value: 0 }, uDir: { value: new THREE.Vector2(0, 1) }, uCup: { value: 0 }, uHW: { value: 1 }, uLug: { value: 0 }, uPitch: { value: .2 }, uChev: { value: 0 }, uRoll: { value: 0 } },
    vertexShader: `uniform vec2 uWin; varying float vY; varying vec3 vN,vL; void main(){ vec4 w=modelMatrix*vec4(position,1.); vY=w.y; vL=position; vN=mat3(modelMatrix)*normal; gl_Position=vec4((w.xz-uWin)/vec2(${HX.toFixed(3)},${HZ.toFixed(3)}),w.y*.05,1.); }`,
    fragmentShader: `uniform vec3 uVel; uniform vec2 uDir; uniform float uRho,uPush,uBlade,uCup,uHW,uLug,uPitch,uChev,uRoll; varying float vY; varying vec3 vN,vL;
      void main(){ vec2 d; float y=vY;
        if(uBlade>.5){ vec2 side=vec2(uDir.y,-uDir.x); d=normalize(uDir-side*uCup*pow(abs(vL.x)/uHW,3.)*sign(vL.x)); }
        else { vec3 n=normalize(vN); d=n.xz*uPush+uVel.xz*.5; float l=length(d); d*=.8/max(.8,l); 
          if(uLug>0.) y+=uLug*step(.55,fract((vL.z+uRoll)/uPitch+abs(vL.x)*uChev)); }
        gl_FragColor=vec4(y,d,uRho); }`
  });
}
