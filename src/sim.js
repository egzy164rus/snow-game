import * as THREE from 'three';
import { LX, LZ, HX, HZ, G, GLSL_COMMON, pass, passMat, clamp, ground } from './common.js';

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
uniform ivec2 uRes; uniform float uDx,uSticky;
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
  return t*mix(.55+.9*textureLod(uNoise,vec2(p)*uDx*.9,0.).b,1.,s.z*.8);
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
uniform vec4 uTool,uToolB; uniform ivec4 uRect; uniform int uStride; uniform float uIce; uniform float uFall,uRain,uRhoNew,uDtS,uTemp,uWindK,uSoft,uDepthMax; uniform vec2 uWDir; uniform ivec2 uHop;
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
    vec2 q=(vec2(p)+.5)*uDx-HXZ-uTool.xy; q=vec2(q.x*uTool.z-q.y*uTool.w,q.x*uTool.w+q.y*uTool.z);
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
  if(uRain>0.&&g-ground((vec2(p)+.5)*uDx-HXZ)<.3){
    if(uTemp<=0.){ s.y+=uRain; s.x+=uRain/.88; }
    else { float dry=1.-smoothstep(.004,.02,s.x); s.y+=uRain*.6*(1.-dry); s.w=min(1.,s.w+uRain*(120.+900.*dry)); if(s.x<.002){ s.x=.002; s.y=.0018; } }
  }
  /* --- таяние / замерзание --- */
  if(uTemp>0.&&s.x>1e-4){
    float melt=min(uTemp*5.2e-8*uDtS*(1.+1.5*(1.-ex0)),s.y*.5), rho=s.y/s.x;
    s.y-=melt; s.x=s.y/rho; s.w=min(1.,s.w+melt*60.+uTemp*uDtS*2e-6);
    if(s.x<.004&&uRain<=0.){ float k=exp(-uDtS/7000.); s.x*=k; s.y*=k; }
  }else if(uIce<.5&&s.w>.001){ /* мокрое схватывается: каша превращается в лёд */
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
  ivec2 p=ivec2(gl_FragCoord.xy); vec4 s=texelFetch(sState,p,0); float g=ground((vec2(p)+.5)*uDx-HXZ);
  vec2 w=(vec2(p)+.5)*uDx;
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
    this.cam = new THREE.OrthographicCamera(-60, 60, 60, -60, -200, 200);
    this.p = { snowRate: 0, temp: -6, wind: new THREE.Vector2(), accel: 60, depthMax: 1.6, rain: 0 };
    this.outer = { h: .3, m: .03 };
    this._build();
  }
  rt(res, opts) { return new THREE.WebGLRenderTarget(res, res / 2, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, ...opts }); }
  _build() {
    const res = this.res, HF = THREE.HalfFloatType, Lin = THREE.LinearFilter;
    this.A = this.rt(res); this.B = this.rt(res);
    this.gTex = this.physTex(res);
    this.contact = this.rt(res, { type: HF, depthBuffer: true });
    this.surf = this.rt(res, { format: THREE.RGFormat });
    this.map = this.rt(res, { type: HF, count: 2, magFilter: Lin, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.map.textures.forEach(t => { t.anisotropy = 8; });
    this.expo = this.expo || this.rt(512, { type: HF, magFilter: Lin, minFilter: Lin });
    this.occ = this.occ || this.rt(512, { type: HF, format: THREE.RGBAFormat, depthBuffer: true });
    this.occMain = this.occMain || this.rt(512, { type: HF, format: THREE.RGBAFormat, depthBuffer: true });
    this.dep = this.dep || this.rt(1024, { type: HF, magFilter: Lin, minFilter: Lin });
    this.back = this.back || this.rt(256);
    const uRes = { value: new THREE.Vector2(res, res / 2) }, uDx = { value: this.dx };
    const U = this.U = {
      sState: { value: null }, sGround: { value: this.gTex }, sContact: { value: this.contact.texture }, sExpo: { value: this.expo.texture },
      uRes, uDx, uSticky: { value: 0 }, uFall: { value: 0 }, uRhoNew: { value: .1 }, uDtS: { value: 0 }, uTemp: { value: -6 }, uWindK: { value: 0 }, uSoft: { value: 0 },
      uWDir: { value: new THREE.Vector2(1, 0) }, uHop: { value: new THREE.Vector2() }, uDepthMax: { value: 1.6 }, uRain: { value: 0 }, sSurf: { value: this.surf.texture }, uNoise: G.uNoise, uSunDir: G.uSunDir, uGT: G.uGT, uTool: { value: new THREE.Vector4() }, uToolB: { value: new THREE.Vector4() }, uRect: { value: new THREE.Vector4() }, uStride: { value: 1 }, uIce: { value: 0 },
    };
    const pick = (...k) => Object.fromEntries(k.map(n => [n, U[n]]));
    const flowU = ['sState', 'sGround', 'sContact', 'sExpo', 'uNoise', 'uRes', 'uDx', 'uSticky', 'uFall', 'uRain', 'uRhoNew', 'uDtS', 'uTemp', 'uWindK', 'uSoft', 'uWDir', 'uHop', 'uDepthMax', 'uGT', 'uTool', 'uToolB', 'uRect', 'uStride', 'uIce'];
    this.mLocal = passMat(stepFrag(false), pick(...flowU));
    this.mGlobal = passMat(stepFrag(true), pick(...flowU));
    this.mSurf = passMat(surfFrag, pick('sState', 'uNoise', 'uDx', 'uGT'));
    this.mDerive = passMat(deriveFrag, pick('sSurf', 'sState', 'uRes', 'uDx', 'uSunDir'));
    this.mCopy = passMat(`uniform sampler2D t; out vec4 o; void main(){ o=texelFetch(t,ivec2(gl_FragCoord.xy),0); }`, { t: { value: null } });
    this.mResample = passMat(`uniform sampler2D t; uniform vec2 r; out vec4 o; void main(){ vec2 sz=vec2(textureSize(t,0)); vec2 q=gl_FragCoord.xy/r*sz-.5; ivec2 i=ivec2(floor(q)); vec2 f=fract(q); ivec2 m=ivec2(sz)-1;
      #define T(a,b) texelFetch(t,clamp(i+ivec2(a,b),ivec2(0),m),0)
      o=mix(mix(T(0,0),T(1,0),f.x),mix(T(0,1),T(1,1),f.x),f.y); }`, { t: { value: null }, r: { value: new THREE.Vector2(res, res / 2) } });
    this.mInit = passMat(GLSL_COMMON + `uniform sampler2D sGround; uniform float uDx,uH,uM; out vec4 o; void main(){ vec2 p=gl_FragCoord.xy*uDx-HXZ; float h=uH*driftNoise(p)*step(texelFetch(sGround,ivec2(gl_FragCoord.xy),0).x-ground(p),.3); o=vec4(h,h*uM,0.,0.); }`, { uDx, uGT: G.uGT, sGround: U.sGround, uH: { value: 0 }, uM: { value: 0 } });
    this.mExpo = passMat(GLSL_COMMON + `uniform sampler2D sOcc; uniform vec3 uD; uniform float uA; out vec4 o;
      void main(){ vec2 p=gl_FragCoord.xy/vec2(512.,256.)*LXZ-HXZ; float y=ground(p)+.12; vec2 q=p-uD.xz/uD.y*y; float t=texture(sOcc,q/(HXZ*1.3)*.5+.5).x;
      o=vec4(t>y+.12?.04:1.,0.,0.,uA); }`, { uGT: G.uGT, sOcc: { value: this.occ.texture }, uD: { value: new THREE.Vector3(0, -1, 0) }, uA: { value: 1 } }, { transparent: true, blending: THREE.NormalBlending });
    this.mAddDep = passMat(`uniform sampler2D sState,sDep; uniform vec2 uRes; out vec4 o; void main(){ vec4 s=texelFetch(sState,ivec2(gl_FragCoord.xy),0); vec4 d=texture(sDep,gl_FragCoord.xy/uRes);
      s.x+=d.x; s.y+=d.y; s.z=clamp(s.z+(1.-s.z)*clamp(d.x/.03,0.,1.)*.9,0.,1.); o=s; }`, { sState: U.sState, sDep: { value: this.dep.texture }, uRes });
    /* «прожитое без игрока»: осадки, оседание, оттепель, мороз и работа бригады одной порцией погоды */
    this.mAge = passMat(GLSL_COMMON + `uniform sampler2D sState,sGround,uMask,uNoise; uniform float uDx,uIce,uRho; uniform vec4 uE,uF; uniform vec2 uWDir; out vec4 o; /* uE: снег м, часы, градусо-часы тепла, мороза; uF: дождь м, бригада, ветер */
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec2 w=gl_FragCoord.xy*uDx-HXZ; vec4 s=texelFetch(sState,p,0); float g=texelFetch(sGround,p,0).x, g0=ground(w); if(g-g0>.3){ o=s; return; }
        if(uF.y>0.){ float z=texture(uMask,gl_FragCoord.xy/vec2(textureSize(sState,0))).r; if(z>.5&&texture(uNoise,w*.045+uF.w).b<uF.y*.95){ float k=min(1.,.012/max(s.x,1e-4)); s.x*=k; s.y*=k; s.z=.3; s.w=max(s.w,.0); } }
        if(uE.x>0.){ float lee=0.; if(uF.z>.5) for(int i=1;i<6;i++){ float d=float(i)*1.1; vec2 q=(w-uWDir*d+HXZ)/uDx; lee=max(lee,smoothstep(.3,1.2,texelFetch(sGround,clamp(ivec2(q),ivec2(0),textureSize(sGround,0)-1),0).x-g0)*(1.-float(i)*.15)); }
          float a=uE.x*driftNoise(w)*(1.+lee*1.3)*(uF.z>.5?.75+.7*texture(uNoise,w*.06+.2).b:1.)*(1.-smoothstep(1.3,1.6,s.x)); s.x+=a; s.y+=a*uRho; s.z*=exp(-a/.014); if(uIce>.5) s.w*=exp(-a/.012); }
        if(s.x>1e-4){ float r=s.y/s.x; if(r<.27){ r=mix(r,.27,1.-exp(-uE.y/45.*(1.+s.y*8.))); s.x=s.y/r; } }
        if(uF.x>0.){ if(uE.z<=0.){ s.y+=uF.x; s.x+=uF.x/.88; } else { float dry=1.-smoothstep(.004,.02,s.x); s.y+=uF.x*.6*(1.-dry); s.w=min(1.,s.w+uF.x*(120.+900.*dry)); if(s.x<.002){ s.x=.002; s.y=.0018; } } }
        if(uE.z>0.&&s.x>1e-4){ float r=s.y/s.x, m=min(uE.z*1.87e-4,s.y); s.y-=m; s.x=s.y/r; s.w=min(1.,s.w+m*60.+uE.z*.0072); if(s.x<.004&&uF.x<=0.){ float k=exp(-uE.y*.5); s.x*=k; s.y*=k; } }
        else if(uIce<.5&&s.w>.001&&s.x>1e-5){ float k=exp(-uE.y*.72-uE.w*.072), dw=s.w*(1.-k), r=s.y/s.x; s.w*=k; if(r<.87) r=mix(r,.87,clamp(dw*1.4,0.,1.)); s.x=s.y/r; }
        s.x=max(s.x,0.); s.y=clamp(s.y,s.x*.03,s.x*.9); o=clamp(s,vec4(0.),vec4(4.,4.,1.,1.)); }`, { sState: U.sState, sGround: U.sGround, uMask: { value: null }, uNoise: G.uNoise, uGT: G.uGT, uDx, uIce: U.uIce, uRho: { value: .1 }, uE: { value: new THREE.Vector4() }, uF: { value: new THREE.Vector4() }, uWDir: { value: new THREE.Vector2(1, 0) } });
    this.mBack = passMat(`uniform sampler2D sState; uniform vec2 uRes; out vec4 o; void main(){ int k=int(uRes.x)/256; ivec2 b=ivec2(gl_FragCoord.xy)*k; vec4 a=vec4(0.); for(int j=0;j<k;j++) for(int i=0;i<k;i++) a+=texelFetch(sState,b+ivec2(i,j),0); o=a/float(k*k); }`, { sState: U.sState, uRes });
    if (!this.splat) this._buildSplats();
    if (!this.occMat) this.occMat = new THREE.ShaderMaterial({
      uniforms: { uD: { value: new THREE.Vector3(0, -1, 0) } }, side: THREE.DoubleSide,
      vertexShader: `uniform vec3 uD; varying float vY; void main(){ vec4 w=vec4(position,1.);
        #ifdef USE_INSTANCING
        w=instanceMatrix*w;
        #endif
        w=modelMatrix*w; vY=w.y; vec2 q=w.xz-uD.xz/uD.y*w.y; gl_Position=vec4(q/vec2(${(HX * 1.3).toFixed(3)},${(HZ * 1.3).toFixed(3)}),-w.y*.03,1.); }`,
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
      vertexShader: `attribute vec4 a; attribute float rho; varying vec2 vP; varying vec3 vD; void main(){ vP=position.xy; vD=vec3(a.w,rho,a.x*17.+a.y*31.); gl_Position=vec4((a.xy+position.xy*a.z)/vec2(${HX.toFixed(3)},${HZ.toFixed(3)}),0.,1.); }`,
      fragmentShader: `varying vec2 vP; varying vec3 vD; void main(){ float r=length(vP); float an=atan(vP.y,vP.x); r*=1.+.22*sin(an*3.+vD.z)+.12*sin(an*7.+vD.z*2.); float f=max(0.,1.-r*r); f*=f; gl_FragColor=vec4(vD.x*f,vD.x*f*vD.y,0.,1.); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true
    });
    this.splat = new THREE.Mesh(g, m); this.splat.frustumCulled = false; this.splatScene = new THREE.Scene(); this.splatScene.add(this.splat);
    this.nSplat = 0; this.sRect = null; this.depDirty = false;
  }
  /* Высыпать объём vol (м³) снега в точку */
  deposit(x, z, r, vol, rho = .15) {
    if (!(vol > 0 && r > 0 && rho > 0) || !(Math.abs(x) <= HX - .1 && Math.abs(z) <= HZ - .1) || this.nSplat >= this.maxSplat) return;
    r = Math.max(r, .03);
    const dh = Math.min(vol / (Math.PI * r * r / 3) / 1.078, .3)   /* 1,078 — поправка на неровный край комка */, i = this.nSplat++;
    this.sA.array.set([x, z, r, dh], i * 4); this.sB.array[i] = rho;
    const s = this.sRect || (this.sRect = [1e9, 1e9, -1e9, -1e9]);
    s[0] = Math.min(s[0], x - r * 1.1); s[1] = Math.min(s[1], z - r * 1.1); s[2] = Math.max(s[2], x + r * 1.1); s[3] = Math.max(s[3], z + r * 1.1);
  }
  toRect(x0, z0, x1, z1) {
    const n = this.res, m = this.rz, fx = v => clamp(Math.floor((v / LX + .5) * n), 0, n), fz = v => clamp(Math.floor((v / LZ + .5) * m), 0, m);
    const a = fx(x0), b = fz(z0), c = fx(x1) + 1, d = fz(z1) + 1;
    return [a, b, Math.min(c, n) - a, Math.min(d, m) - b];
  }
  reset(h, rho = freshDensity(this.p.temp)) {
    this.mInit.uniforms.uH.value = h; this.mInit.uniforms.uM.value = rho;
    pass(this.r, this.mInit, this.A); pass(this.r, this.mInit, this.B);
    this.outer.h = h; this.outer.m = h * rho; this.full = true; this.gen = (this.gen || 0) + 1;
    for (let i = 0; i < 256 * 128; i++) { this.cpu[i * 4] = h; this.cpu[i * 4 + 1] = h * rho; }
  }
  /* применить накопленную погоду (порции из world.js) к каждой клетке */
  age(list, mask, wdir) {
    const u = this.mAge.uniforms; u.uMask.value = mask; if (wdir) u.uWDir.value.copy(wdir).normalize(); list.forEach((e, i) => { u.uE.value.set(e.f, e.h, e.d, e.z); u.uF.value.set(e.rn, e.c, e.w, (i * .37 + e.c * 7.1) % 1); u.uRho.value = e.f > 0 ? e.m / e.f : .1; this.U.sState.value = this.A.texture; pass(this.r, this.mAge, this.B); [this.A, this.B] = [this.B, this.A];
      const o = this.outer; o.h += e.f; o.m += e.m; if (o.h > 1e-4) { let r = o.m / o.h; r = Math.max(r, r + (.27 - r) * (1 - Math.exp(-e.h / 45))); o.m = Math.max(0, o.m - e.d * 1.87e-4); o.h = Math.min(1.5, o.m / r); o.m = o.h * r; } });
    this.mCopy.uniforms.t.value = this.A.texture; pass(this.r, this.mCopy, this.B); this.full = true; this.expoAge = Math.min(this.expoAge, 60);
  }
  /* снимок всего поля 1024×512 для сохранения; читается без остановки кадра */
  snapshot() {
    const t = this._snap ||= new THREE.WebGLRenderTarget(1024, 512, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }), u = this.mResample.uniforms, r = u.r.value.clone(), buf = new Float32Array(1024 * 512 * 4);
    u.t.value = this.A.texture; u.r.value.set(1024, 512); pass(this.r, this.mResample, t); u.r.value.copy(r); this.r.setRenderTarget(null); return this.r.readRenderTargetPixelsAsync(t, 0, 0, 1024, 512, buf).then(() => buf);
  }
  restore(f, outer) {
    const t = new THREE.DataTexture(f, 1024, 512, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; this.mResample.uniforms.t.value = t; pass(this.r, this.mResample, this.A); pass(this.r, this.mResample, this.B); t.dispose(); if (outer) Object.assign(this.outer, outer); this.full = true; this.gen = (this.gen || 0) + 1;
    for (let j = 0; j < 128; j++) for (let i = 0; i < 256; i++) for (let k = 0; k < 4; k++) { let a = 0; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) a += f[((j * 4 + y) * 1024 + i * 4 + x) * 4 + k]; this.cpu[(j * 256 + i) * 4 + k] = a / 16; }
  }
  /* учётная сетка 256×128 сразу, без ожидания кадра */
  readNow() { this.U.sState.value = this.A.texture; pass(this.r, this.mBack, this.back); this.gen = (this.gen || 0) + 1; return this.r.readRenderTargetPixelsAsync(this.back, 0, 0, 256, 128, new Float32Array(256 * 128 * 4)); }
  resize(res) {
    const old = this.A, dead = [this.B, this.gTex, this.contact, this.surf, this.map];
    this.res = res; this.rz = res / 2; this.dx = LX / res; this._build();
    this.mResample.uniforms.t.value = old.texture;
    pass(this.r, this.mResample, this.A); pass(this.r, this.mResample, this.B);
    old.dispose(); dead.forEach(t => t.dispose()); this.full = true;
  }
  /* физический рельеф: земля + «стены» (борта, машины, дома), через которые снег не проходит */
  physTex(res) {
    const rz = res / 2, dx = LX / res, d = new Float32Array(res * rz), lv = this.level;
    for (let j = 0; j < rz; j++) { const z = (j + .5) * dx - HZ; for (let i = 0; i < res; i++) d[j * res + i] = ground((i + .5) * dx - HX, z); }
    if (lv) for (const o of lv.solids) { if (o.soft) continue;
      const R = Math.hypot(o.hx, o.hz), c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0);
      const i0 = Math.max(0, Math.floor((o.x - R + HX) / dx)), i1 = Math.min(res - 1, Math.ceil((o.x + R + HX) / dx)), j0 = Math.max(0, Math.floor((o.z - R + HZ) / dx)), j1 = Math.min(rz - 1, Math.ceil((o.z + R + HZ) / dx));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = (i + .5) * dx - HX - o.x, z = (j + .5) * dx - HZ - o.z; if (Math.abs(x * c - z * s) <= Math.max(o.hx, dx * .75) && Math.abs(x * s + z * c) <= Math.max(o.hz, dx * .75)) d[j * res + i] = ground(o.x, o.z) + (o.h || 1); }
    }
    const t = new THREE.DataTexture(d, res, rz, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t;
  }
  setLevel(lv) { this.level = lv; this.gTex.dispose(); this.gTex = this.physTex(this.res); this.U.sGround.value = this.gTex; this.expoAge = 0; this.expoInit = false; }
  /* предмет повален или убран: заново считаем рельеф только вокруг него */
  reground(b) {
    const res = this.res, rz = res / 2, dx = LX / res, d = this.gTex.image.data, lv = this.level; for (const h of b.hits) { if (!h.hx) continue; const R = Math.hypot(h.hx, h.hz) + .3, I = v => clamp(Math.floor((v + HX) / dx), 0, res - 1), J = v => clamp(Math.floor((v + HZ) / dx), 0, rz - 1), near = lv.solids.filter(o => !o.soft && Math.hypot(o.x - h.x, o.z - h.z) < R + Math.hypot(o.hx, o.hz));
      for (let j = J(h.z - R); j <= J(h.z + R); j++) for (let i = I(h.x - R); i <= I(h.x + R); i++) { const X = (i + .5) * dx - HX, Z = (j + .5) * dx - HZ; let g = ground(X, Z); for (const o of near) { const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0), x = X - o.x, z = Z - o.z; if (Math.abs(x * c - z * s) <= Math.max(o.hx, dx * .75) && Math.abs(x * s + z * c) <= Math.max(o.hz, dx * .75)) g = ground(o.x, o.z) + (o.h || 1); } d[j * res + i] = g; } }
    this.gTex.needsUpdate = true;
  }
  /* под крышами снега нет: прямоугольники [x0, z0, x1, z1] */
  clearRects(list) { const r = this.r, k = this.res / LX, col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha(); r.setClearColor(0, 0); for (const t of [this.A, this.B]) { t.scissorTest = true; for (const [a, b, c, d] of list) { t.scissor.set(Math.round((a + HX) * k), Math.round((b + HZ) * k), Math.round((c - a) * k), Math.round((d - b) * k)); r.setRenderTarget(t); r.clear(true, false, false); } t.scissorTest = false; t.scissor.set(0, 0, this.res, this.res / 2); } r.setRenderTarget(null); r.setClearColor(col, al); this.full = true; }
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
    const r = this.r, U = this.U, P = this.p, auto = r.autoClear;
    r.autoClear = false;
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
    if (scene && this.expoAge < 260) {
      const D = this.occMat.uniforms.uD.value, mask = this.cam.layers.mask;
      const draw = (rt) => {
        const om = scene.overrideMaterial, bg = scene.background; scene.overrideMaterial = this.occMat; scene.background = null; this.cam.layers.set(1);
        r.setRenderTarget(rt); r.setClearColor(new THREE.Color(-100, 0, 0), 1); r.clear(true, true, false); r.render(scene, this.cam);
        scene.overrideMaterial = om; scene.background = bg; this.cam.layers.mask = mask;
      };
      if (this.expoAge % 12 === 0) { this.fallDir(D); draw(this.occMain); this.mainDir = D.clone(); }
      this.fallDir(D); const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * .42; D.x += Math.cos(a) * q; D.z += Math.sin(a) * q; D.normalize();
      draw(this.occ); this.mExpo.uniforms.uD.value.copy(D); this.mExpo.uniforms.uA.value = this.expoAge < 1 && !this.expoInit ? 1 : Math.max(.03, this.expoInit ? 0 : 1 / (this.expoAge + 1));
      pass(r, this.mExpo, this.expo); this.expoAge++; if (this.expoAge === 60) this.expoInit = true;
    }

    /* 7. асинхронное чтение на CPU — для физики ступней и комьев */
    if (!this.pending && (this.frame = (this.frame || 0) + 1) % 3 === 0) {
      U.sState.value = this.A.texture; pass(r, this.mBack, this.back); this.pending = true; this.buf = this.buf || new Float32Array(256 * 128 * 4); const gen = this.gen || 0;
      r.readRenderTargetPixelsAsync(this.back, 0, 0, 256, 128, this.buf).then(() => { if (gen === (this.gen || 0)) { [this.cpu, this.buf] = [this.buf, this.cpu]; this.fresh = true; } this.pending = false; }).catch(() => { this.pending = false; });
    }
    r.setRenderTarget(null); r.autoClear = auto;
  }
  windChanged() { this.expoAge = 0; }
  /* толщина и масса снега в точке (CPU) */
  sample(x, z, out = {}) {
    const u = (x / LX + .5) * 256 - .5, v = (z / LZ + .5) * 128 - .5;
    if (u < 1 || v < 1 || u > 253 || v > 125) { out.h = this.outer.h; out.m = this.outer.m; return out; }
    const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, c = this.cpu, k = (j * 256 + i) * 4, k2 = k + 1024;
    const w0 = (1 - f) * (1 - g), w1 = f * (1 - g), w2 = (1 - f) * g, w3 = f * g;
    out.h = c[k] * w0 + c[k + 4] * w1 + c[k2] * w2 + c[k2 + 4] * w3; out.m = c[k + 1] * w0 + c[k + 5] * w1 + c[k2 + 1] * w2 + c[k2 + 5] * w3; return out;
  }
  /* сцепление с тем, что под колёсами: коэффициент трения и доля наледи */
  grip(x, z, out = {}) {
    const i = clamp(Math.floor((x / LX + .5) * 256), 0, 255), j = clamp(Math.floor((z / LZ + .5) * 128), 0, 127), k = (j * 256 + i) * 4, c = this.cpu, h = c[k], r = h > 1e-5 ? c[k + 1] / h : .1, w = c[k + 3];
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
    uniforms: { uVel: { value: new THREE.Vector3() }, uRho: { value: .4 }, uPush: { value: o.push ?? .7 }, uBlade: { value: 0 }, uDir: { value: new THREE.Vector2(0, 1) }, uCup: { value: 0 }, uHW: { value: 1 }, uLug: { value: 0 }, uPitch: { value: .2 }, uChev: { value: 0 }, uRoll: { value: 0 } },
    vertexShader: `varying float vY; varying vec3 vN,vL; void main(){ vec4 w=modelMatrix*vec4(position,1.); vY=w.y; vL=position; vN=mat3(modelMatrix)*normal; gl_Position=vec4(w.xz/vec2(${HX.toFixed(3)},${HZ.toFixed(3)}),w.y*.05,1.); }`,
    fragmentShader: `uniform vec3 uVel; uniform vec2 uDir; uniform float uRho,uPush,uBlade,uCup,uHW,uLug,uPitch,uChev,uRoll; varying float vY; varying vec3 vN,vL;
      void main(){ vec2 d; float y=vY;
        if(uBlade>.5){ vec2 side=vec2(uDir.y,-uDir.x); d=normalize(uDir-side*uCup*pow(abs(vL.x)/uHW,3.)*sign(vL.x)); }
        else { vec3 n=normalize(vN); d=n.xz*uPush+uVel.xz*.5; float l=length(d); d*=.8/max(.8,l); 
          if(uLug>0.) y+=uLug*step(.55,fract((vL.z+uRoll)/uPitch+abs(vL.x)*uChev)); }
        gl_FragColor=vec4(y,d,uRho); }`
  });
}
