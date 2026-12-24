import * as THREE from 'three';

/* ---------- Общие константы ---------- */
export const LX = 61.44, LZ = 30.72;   // окно точной физики снега, м: едет по городу вместе с машиной
export const HX = LX / 2, HZ = LZ / 2;
export const CX = 307.2, CZ = 215.04;  // весь город, м: его снег хранится клетками по 12 см
export const WIN = { x: 0, z: 0 };     // где сейчас центр окна

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);

/* Детерминированный генератор — чтобы лес всегда был одинаковым */
export function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/* ---------- Рельеф города: функция в town.js, на GPU лежит текстурой uGT ---------- */
let groundFn = () => 0;
export const setGround = f => { groundFn = f; };
export const ground = (x, z) => groundFn(x, z);

export const GLSL_COMMON = /* glsl */`
#define LXZ vec2(${LX.toFixed(3)},${LZ.toFixed(3)})
#define HXZ vec2(${HX.toFixed(3)},${HZ.toFixed(3)})
#define CXZ vec2(${CX.toFixed(3)},${CZ.toFixed(3)})
uniform sampler2D uGT; uniform vec2 uWin;
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 hash32(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yzz)*p3.zyx); }
float ground(vec2 p){ return textureLod(uGT,p/CXZ+.5,0.).x; }
float driftNoise(vec2 p){
  return 1.+.12*sin(p.x*.41+1.3*sin(p.y*.35))*cos(p.y*.47+.6)+.06*sin(p.x*1.1+p.y*.9)+.03*sin(p.x*2.7-p.y*3.1+sin(p.x*1.2));
}
`;

/* ---------- Тайловый шум: RG — градиент, B — fbm, A — белый ---------- */
export function makeNoiseTexture(N = 256) {
  const R = rng(7);
  const layer = (freq) => {
    const g = new Float32Array(freq * freq).map(() => R());
    return (x, y) => {
      const fx = x * freq, fy = y * freq, ix = Math.floor(fx), iy = Math.floor(fy);
      let u = fx - ix, v = fy - iy; u = u * u * u * (u * (u * 6 - 15) + 10); v = v * v * v * (v * (v * 6 - 15) + 10);
      const a = (i, j) => g[((iy + j) % freq) * freq + (ix + i) % freq];
      return lerp(lerp(a(0, 0), a(1, 0), u), lerp(a(0, 1), a(1, 1), u), v);
    };
  };
  const oct = [[8, .5], [16, .26], [32, .14], [64, .08], [128, .04]].map(([f, a]) => [layer(f), a]);
  const h = new Float32Array(N * N);
  let mn = 9, mx = -9;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0; for (const [f, a] of oct) s += a * f(x / N, y / N);
    h[y * N + x] = s; mn = Math.min(mn, s); mx = Math.max(mx, s);
  }
  for (let i = 0; i < h.length; i++) h[i] = (h[i] - mn) / (mx - mn);
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const at = (i, j) => h[((y + j + N) % N) * N + (x + i + N) % N];
    const o = (y * N + x) * 4;
    d[o] = clamp(128 + (at(1, 0) - at(-1, 0)) * 900, 0, 255);
    d[o + 1] = clamp(128 + (at(0, 1) - at(0, -1)) * 900, 0, 255);
    d[o + 2] = h[y * N + x] * 255; d[o + 3] = R() * 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/* ---------- Глобальные uniform'ы освещения/погоды (общие ссылки для всех материалов) ---------- */
export const G = {
  uTime: { value: 0 }, uCut: { value: new THREE.Vector4() },
  uSunDir: { value: new THREE.Vector3(.8, .3, -.4).normalize() },
  uSunCol: { value: new THREE.Color() },
  uZen: { value: new THREE.Color() },
  uHor: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uAmbSky: { value: new THREE.Color() },
  uAmbGnd: { value: new THREE.Color() },
  uCloud: { value: 0 },
  uFog: { value: .012 },
  uLampPos: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 50, 0)) },
  uLampCol: { value: new THREE.Color() }, uLampW: { value: [1, 1, 1, 1] }, uWin: { value: new THREE.Vector2() },
  uSpotP: { value: new THREE.Vector3() }, uSpotD: { value: new THREE.Vector3(0, 0, 1) }, uSpotC: { value: new THREE.Color(0, 0, 0) },
  uBeaP: { value: new THREE.Vector3() }, uBeaC: { value: new THREE.Color(0, 0, 0) },
  uVeh: { value: new THREE.Vector4(0, 0, 1, 0) }, uVehS: { value: new THREE.Vector3(1, 1, 0) },
  uCar: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(999, 0, 1, 0)) }, uCarS: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1, 1, 0)) }, 
  uTrk: { value: new THREE.Vector4(0, 0, 1, 0) }, uTrkS: { value: new THREE.Vector3(1, 1, 0) },
  uGT: { value: null },
  uNoise: { value: null },
  uWind: { value: new THREE.Vector2(1, 0) },   // м/с
  uDrift: { value: 0 },                         // сила позёмки
  uDriftOff: { value: new THREE.Vector2() },
};

export const GLSL_ATMO = /* glsl */`
uniform float uTime,uCloud,uFog,uDrift;
uniform vec3 uSunDir,uSunCol,uZen,uHor,uGlow,uAmbSky,uAmbGnd,uLampPos[4],uLampCol,uSpotP,uSpotD,uSpotC,uBeaP,uBeaC;
uniform vec2 uWind,uDriftOff; uniform float uLampW[4];
uniform sampler2D uNoise;
vec3 skyCol(vec3 d){
  float h=max(d.y,0.);
  vec3 c=mix(uHor,uZen,1.-exp(-h*3.4));
  float s=max(dot(d,uSunDir),0.);
  c+=uGlow*(pow(s,5.)*.22+pow(s,40.)*.45)*(1.-uCloud*.75);
  return c;
}
/* фонари/прожекторы, фары и маячок: облучённость поверхности (w — «заворот» света за терминатор) */
vec3 lampsN(vec3 P,vec3 N,float w){
  vec3 r=vec3(0.);
  for(int i=0;i<4;i++){ vec3 l=uLampPos[i]-P; float d2=dot(l,l); r+=uLampW[i]*uLampCol*max(0.,(dot(N,l*inversesqrt(d2))+w)/(1.+w))/(d2+.35); }
  vec3 l=uSpotP-P; float d2=dot(l,l); vec3 u=l*inversesqrt(d2); r+=uSpotC*smoothstep(.80,.95,dot(-u,uSpotD))*max(0.,(dot(N,u)+w+.12)/(1.+w))/(d2+1.);
  l=uBeaP-P; d2=dot(l,l); r+=uBeaC*max(0.,(dot(N,l*inversesqrt(d2))+w)/(1.+w))/(d2+1.);
  return r;
}
vec3 lampsV(vec3 P){
  vec3 r=vec3(0.); for(int i=0;i<4;i++){ vec3 l=uLampPos[i]-P; r+=uLampW[i]*uLampCol/(dot(l,l)+.6); }
  vec3 l=uSpotP-P; float d2=dot(l,l); r+=uSpotC*smoothstep(.80,.95,dot(-l*inversesqrt(d2),uSpotD))/(d2+1.); l=uBeaP-P; r+=uBeaC/(dot(l,l)+1.); return r;
}
vec3 applyFog(vec3 c, vec3 P){
  vec3 v=P-cameraPosition; float d=length(v);
  float f=1.-exp(-pow(d*uFog,1.35));
  vec3 dir=normalize(vec3(v.x,max(v.y,0.)*.4+d*.03,v.z));
  return mix(c,skyCol(dir),clamp(f,0.,1.));
}
`;

/* Освещение снега: общее для площадки, снежных шапок, комьев */
export const GLSL_SNOWLIT = /* glsl */`
float glint(vec2 p,vec3 N,vec3 H,float px){
  /* зеркальные грани кристаллов: каждая ячейка — своя случайная ориентация */
  float lod=max(0.,log2(px*2.2/.0045)); float l0=floor(lod), res=0.;
  for(int k=0;k<2;k++){
    float cs=.0045*exp2(l0+float(k)); float w=k==0?1.-fract(lod):fract(lod);
    vec2 g=p/cs, id=floor(g); vec3 r=hash32(id+float(k)*17.+l0*31.);
    vec2 o=fract(g)-.5-(r.xy-.5)*.5;
    vec3 r2=hash32(id*1.7+91.);
    vec3 m=normalize(N+(r2-.5)*1.7);
    float s=pow(max(dot(m,H),0.),700.);
    res+=w*s*smoothstep(.28,.05,length(o))*step(.35,r.z);
  }
  return res*exp(-lod*.55);
}
/* ao — открытость, vis — видимость солнца, dens — плотность т/м3, wet — влажность, dist — разрыхлённость */
vec3 snowLit(vec3 P,vec3 N,float ao,float vis,float dens,float wet,float dist,float px){
  vec3 V=normalize(cameraPosition-P), Ls=uSunDir, H=normalize(V+Ls);
  float pack=smoothstep(.12,.45,dens);
  vec3 alb=mix(vec3(.94,.955,.97),vec3(.84,.885,.93),pack);
  alb*=mix(1.,.80,wet);
  float nl=dot(N,Ls);
  /* подповерхностное рассеяние: свет «протекает» за терминатор, красный гаснет быстрее синего */
  vec3 wrap=vec3(.12,.17,.26)*(1.-.4*pack);
  vec3 dif=max(vec3(0.),(nl+wrap)/(1.+wrap)); dif*=dif*.35+.65;
  vec3 visc=pow(vec3(vis),vec3(1.15,1.,.82));
  vec3 sun=uSunCol*dif*visc;
  float up=N.y*.5+.5;
  vec3 aoc=pow(vec3(clamp(ao,0.,1.)),vec3(1.75,1.35,1.0));   /* глубина ямок уходит в синеву */
  vec3 amb=mix(uAmbGnd,uAmbSky,up)*aoc;
  vec3 lamp=lampsN(P,N,.2)*mix(.45,1.,ao);
  vec3 c=alb*(sun+amb+lamp)*.31831;
  /* скользящий блик и прямое рассеяние против солнца */
  float fr=pow(1.-max(dot(N,V),0.),5.);
  float back=pow(max(dot(-V,Ls),0.),4.);
  c+=uSunCol*vis*fr*(.05+.22*back)*(1.-.5*dist);
  float gl=pow(max(dot(N,H),0.),mix(18.,140.,wet))*mix(.012,.30,wet);
  c+=uSunCol*vis*gl;
  float sp=glint(vec2(P.x+P.y*.9,P.z-P.y*.8),N,H,px)*(1.-.75*pack)*(1.-wet)*(1.-uCloud*.75);
  c+=uSunCol*vis*sp*7.;
  vec3 ls=uSpotP-P; float d2=dot(ls,ls); vec3 lp=ls*inversesqrt(d2);
  c+=uSpotC*smoothstep(.80,.95,dot(-lp,uSpotD))/(d2+1.)*glint(vec2(P.x+P.y*.9,P.z-P.y*.8)+3.1,N,normalize(V+lp),px)*(1.-.75*pack)*3.;
  return c;
}
`;

export const FS_VERT = `void main(){ gl_Position=vec4(position.xy,0.,1.); }`;
const fsGeo = new THREE.BufferGeometry();
fsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const fsMesh = new THREE.Mesh(fsGeo); fsMesh.frustumCulled = false;
const fsScene = new THREE.Scene(); fsScene.add(fsMesh);
const fsCam = new THREE.Camera();
/* полноэкранный проход, rect — [x,y,w,h] в текселях либо null */
export function pass(renderer, mat, rt, rect) {
  fsMesh.material = mat;
  if (rt) {
    if (rect) { rt.scissorTest = true; rt.scissor.set(rect[0], rect[1], rect[2], rect[3]); }
    else rt.scissorTest = false;
  }
  renderer.setRenderTarget(rt);
  renderer.render(fsScene, fsCam);
}
export function passMat(frag, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS_VERT, fragmentShader: 'precision highp float; precision highp int; precision highp sampler2D;\n' + frag, uniforms, depthTest: false, depthWrite: false, ...extra });
}
