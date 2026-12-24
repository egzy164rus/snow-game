import * as THREE from 'three';
import { LX, LZ, HX, HZ, G, GLSL_COMMON, GLSL_ATMO, GLSL_SNOWLIT } from './common.js';

const lightU = () => Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.lights), G);

/* за окном точной физики снег берётся из городской карты 12 см: те же высоты, плотность и влага. За краем города — ровное поле */
const FAR = `uniform sampler2D sCity,uMask; uniform float uOuterH,uOuterD; vec4 cityS(vec2 p){ vec2 q=p/CXZ+.5, d=max(abs(p)-CXZ*.5,0.); vec4 s=textureLod(sCity,q,0.); float o=smoothstep(.5,5.,max(d.x,d.y)); if(o>0.){ float h=uOuterH*driftNoise(p); if(textureLod(uMask,q,0.).b<.5) s=mix(s,vec4(h,h*uOuterD,0.,0.),o); } return s; }`;

/* ================= Поверхность снега ================= */
export function snowSurfaceMaterial(sim) {
  const uniforms = Object.assign(lightU(), {
    sMap: { value: sim.map.textures[0] }, sNrm: { value: sim.map.textures[1] },
    sCity: { value: sim.C.texture }, uAlbD: { value: null }, uDR: { value: new THREE.Vector4(0, 0, 0, 0) }, uZR: { value: new THREE.Vector2(1e4, 0) }, uOuterH: { value: .3 }, uOuterD: { value: .1 }, uView: { value: 0 }, uAlb: { value: null }, uMask: { value: null }, uZoneA: { value: 0 }, uDirt: { value: .3 },
  });
  return new THREE.ShaderMaterial({
    uniforms, lights: true,
    vertexShader: /* glsl */`
      #include <common>
      #include <shadowmap_pars_vertex>
      ${GLSL_COMMON}
      uniform sampler2D sMap; varying vec3 vP; ${FAR}
      void main(){
        vec2 l=position.xz, p=l+uWin; vec2 ed=HXZ-abs(l); float e=1.-smoothstep(.15,1.,min(ed.x,ed.y));
        float h=textureLod(sMap,clamp(l/LXZ+.5,0.,1.),0.).x; if(e>0.) h=mix(h,cityS(p).x,e);
        vP=vec3(p.x,ground(p)+h+position.y,p.y);
        vec4 worldPosition=vec4(vP,1.); vec3 transformedNormal=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;
        #include <shadowmap_vertex>
        gl_Position=projectionMatrix*viewMatrix*worldPosition;
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${GLSL_COMMON}
      ${GLSL_ATMO}
      ${GLSL_SNOWLIT}
      uniform sampler2D sMap,sNrm,uAlb,uAlbD; uniform float uZoneA,uDirt; uniform vec4 uDR; uniform vec2 uZR; uniform int uView; uniform vec4 uVeh,uTrk; uniform vec3 uVehS,uTrkS;
      float boxAO(vec2 p,vec4 v,vec3 s){ vec2 q=p-v.xy; q=abs(vec2(q.x*v.z-q.y*v.w,q.x*v.w+q.y*v.z))-s.xy+.35; float d=length(max(q,0.))+min(max(q.x,q.y),0.); return 1.-s.z*smoothstep(.95,-.25,d); } uniform vec4 uCar[4]; uniform vec3 uCarS[4]; ${FAR} varying vec3 vP;
      vec3 heat(float t){ t=clamp(t,0.,1.)*4.; vec3 a=vec3(.10,.20,.52),b=vec3(.05,.50,.62),c=vec3(.38,.72,.36),d=vec3(.98,.78,.18),e=vec3(.86,.18,.10); return t<1.?mix(a,b,t):t<2.?mix(b,c,t-1.):t<3.?mix(c,d,t-2.):mix(d,e,t-3.); }
      void main(){
        vec2 p=vP.xz, l=p-uWin; vec2 ed=HXZ-abs(l); float e=1.-smoothstep(.15,1.,min(ed.x,ed.y));
        vec2 uv=l/LXZ+.5, cv=p/CXZ+.5; vec4 s=vec4(0.),n=vec4(0.);
        s=texture2D(sMap,uv); n=texture2D(sNrm,uv);
        /* на отвесных стенках следа — сглаженная нормаль и шум, спроецированный сбоку */
        float steep=smoothstep(.55,.85,length(n.xy)); vec4 nb=texture2D(sNrm,uv,2.2); n=mix(n,vec4(nb.xy*min(1.25,.97/max(length(nb.xy),1e-3)),mix(n.z,nb.z,.7),nb.w),steep*.85);
        if(e>0.){ vec4 c=cityS(p), cx=cityS(p+vec2(.12,0.)), cz=cityS(p+vec2(0.,.12)), dx=cityS(p-vec2(.12,0.)), dz=cityS(p-vec2(0.,.12)); vec2 on=-vec2(ground(p+vec2(.12,0.))+cx.x-ground(p-vec2(.12,0.))-dx.x,ground(p+vec2(0.,.12))+cz.x-ground(p-vec2(0.,.12))-dz.x)/.24; on/=sqrt(1.+dot(on,on));
          float cu=clamp(1.-(cx.x+cz.x+dx.x+dz.x-4.*c.x)*1.6,.62,1.); s=mix(s,vec4(c.x,c.x>1e-4?c.y/c.x:uOuterD,c.z,c.w),e); n=mix(n,vec4(on,cu,1.),e); steep*=1.-e; }
        float dist=length(cameraPosition-vP), px=max(length(dFdx(p)),length(dFdy(p)));
        float near=1./(1.+px*px*2500.);
        /* микрорельеф: зерно, наст, рыхлая крошка */
        vec4 t1=texture2D(uNoise,p*.55),t2=texture2D(uNoise,p*2.3+.31),t3=texture2D(uNoise,p*7.1+.17);
        vec2 wq=mix(p,vec2(p.x+p.y,vP.y*1.15),steep); if(steep>.01){ t1=mix(t1,textureLod(uNoise,wq*.8,1.),steep); t2=mix(t2,textureLod(uNoise,wq*2.3,1.),steep); t3=mix(t3,textureLod(uNoise,wq*6.,1.),steep); }
        float loose=mix(s.z,.75,steep), pack=smoothstep(.15,.45,s.y);
        vec2 dn=(t1.rg-.5)*.10*(1.-.6*pack)+(t2.rg-.5)*(.10+.42*loose)*near+(t3.rg-.5)*(.16+.30*loose)*near*(1.-.5*pack);
        vec3 N; N.xz=n.xy+dn; N.y=sqrt(max(1.-dot(n.xy,n.xy),.02)); N=normalize(N);
        float ao=n.z*(1.-.22*loose*(1.-t2.b)*near)*boxAO(p,uVeh,uVehS)*boxAO(p,uTrk,uTrkS); for(int i=0;i<4;i++) if(uCarS[i].z>0.) ao*=boxAO(p,uCar[i],uCarS[i]);
        vec4 mk=texture2D(uMask,cv); { vec2 zq=abs(p-uZR)-HXZ; if(max(zq.x,zq.y)>0.) mk.r=0.; }
        float vis=n.w*getShadowMask();
        vec3 c=snowLit(vP,N,ao,vis,s.y,s.w*(1.-mk.g),loose,px);
        c*=mix(vec3(1.),vec3(.80,.765,.72),uDirt*loose*smoothstep(.13,.3,s.y)*smoothstep(.25,.7,t2.b));
        /* позёмка — струи переносимого снега над поверхностью */
        if(uDrift>.01){
          vec2 w=normalize(uWind+1e-4), q=vec2(dot(p-uDriftOff,w),dot(p,vec2(-w.y,w.x)));
          float st=texture2D(uNoise,vec2(q.x*.055,q.y*.22)).b*texture2D(uNoise,vec2(q.x*.11+.4,q.y*.5)).b;
          float d=smoothstep(.24,.62,st)*uDrift*smoothstep(1.,14.,dist*1.2);
          c=mix(c,(uSunCol*vis*.55+uAmbSky*.9)*.31831,d*.65);
        }
        /* проталины: мёрзлая земля и трава под тонким слоем */
        float cover=smoothstep(.002,.028,s.x-(1.-t2.b)*.030*(1.-smoothstep(.0,.06,s.x))-(t1.b)*.012*(1.-smoothstep(0.,.05,s.x))+.004);
        float icy=smoothstep(.62,.76,s.y)*(1.-smoothstep(.045,.075,s.x))*smoothstep(.0015,.004,s.x)*(1.-mk.g)*(1.-s.w*.8), wetA=smoothstep(.25,.8,s.w)*(1.-smoothstep(.004,.02,s.x))*(1.-mk.g);
        cover*=1.-icy*.88; cover=mix(cover,cover*.15,wetA);
        if(cover<.999){
          vec3 soil=texture2D(uAlb,cv).rgb; { vec2 dq=abs(p-uDR.xy)-HXZ; if(uDR.z>.5&&max(dq.x,dq.y)<0.) soil=texture2D(uAlbD,(p-uDR.xy)/LXZ+.5).rgb; } float ice=mk.g; vec3 Vv=normalize(cameraPosition-vP);
          soil*=mix(.72+.56*t3.b,1.,ice)*mix(.84+.32*t1.b,1.,ice);
          vec3 Ng=normalize(vec3(n.xy*(1.-ice)+(t2.rg-.5)*mix(.5,.05,ice)+(t3.rg-.5)*mix(.7,.06,ice)*(1.-ice*s.w),1.).xzy);
          float polish=mix(.19,mix(.32,1.,s.w),ice);
          soil=mix(soil,soil*.80+vec3(.10,.12,.13),ice*(1.-s.w)*(.35+.65*t2.b));
          soil*=1.-wetA*.42; soil=mix(soil,soil*.72+vec3(.055,.075,.09),icy*(.55+.45*t2.b)); polish=max(polish,max(wetA*.8,icy*(.55+.35*t1.b))); Ng=normalize(mix(Ng,vec3(n.x*.3,1.,n.y*.3),max(wetA*.9,icy*.8)));
          vec3 gc=soil*(uSunCol*max(dot(Ng,uSunDir),0.)*vis+mix(uAmbGnd,uAmbSky,.8)*ao+lampsN(vP,Ng,0.))*.31831;
          float Fr=.035+.965*pow(1.-max(dot(Vv,Ng),0.),5.); vec3 R=reflect(-Vv,Ng); R.y=abs(R.y);
          gc+=skyCol(R)*Fr*polish*ao*mix(mix(.35,.85,max(wetA,icy)),.9,ice);
          float sh=mix(60.,900.,polish*max(ice,max(wetA,icy)*.7)); vec3 sp=uSunCol*vis*pow(max(dot(normalize(Vv+uSunDir),Ng),0.),sh)*sh*.004;
          for(int i=0;i<4;i++){ vec3 l=uLampPos[i]-vP; float d2=dot(l,l); sp+=uLampCol/(d2+1.)*pow(max(dot(normalize(Vv+l*inversesqrt(d2)),Ng),0.),sh)*sh*.012; }
          gc+=sp*polish*(.04+Fr);
          c=mix(gc,c,cover);
        }
        /* разметка задания: штриховая граница и подсветка неубранного */
        if(uZoneA>.001){
          float fw=max(fwidth(mk.r),.002), ln=smoothstep(.5+fw*.5,.5,abs(mk.r-.5)/max(fw*1.6,.16)); float ds=step(.45,fract((p.x+p.y)*.55));
          float un=mk.r*smoothstep(.02,.07,s.x); vec3 oc=vec3(1.,.42,.06)*(.45+.55*clamp(dot(uAmbSky+uSunCol*.3,vec3(.33)),.35,1.4));
          c=mix(c,c*.55+oc*.42,un*uZoneA*.55); c=mix(c,oc*1.3,ln*ds*min(uZoneA+.35,1.)*.85);
        }
        c=applyFog(c,vP);
        if(uView>0){
          float sh=.12+1.05*pow(max(dot(N,normalize(vec3(uSunDir.x,.75,uSunDir.z))),0.),1.6)*ao;
          vec3 k=uView==1?heat(.05+s.x/.9*.9):heat(.08+(s.y-.05)/.55*.9);
          c=mix(k*sh*.8,c,e*.8);
        }
        gl_FragColor=vec4(c,1.);
      }`
  });
}

/* Плотная сетка на площадке + расширяющиеся прямоугольные кольца до горизонта */
export function snowGeometry(seg) {
  const g = new THREE.PlaneGeometry(LX, LZ, seg, seg / 2); g.rotateX(-Math.PI / 2); g.deleteAttribute('uv'); return g;
}
export function outerGeometry() {
  const A = 120, B = 60, K = 46, pos = [], idx = [], per = [];
  for (let i = 0; i < A; i++) per.push([i / A * 2 - 1, -1]); for (let i = 0; i < B; i++) per.push([1, i / B * 2 - 1]);
  for (let i = 0; i < A; i++) per.push([1 - i / A * 2, 1]); for (let i = 0; i < B; i++) per.push([-1, 1 - i / B * 2]);
  for (let k = 0; k <= K; k++) { const D = .22 * (Math.pow(1.17, k) - 1) / .17 - .06; for (const [x, z] of per) pos.push(x * (HX + D), k === 0 ? -.02 : 0, z * (HZ + D)); }
  const W = per.length;
  for (let k = 0; k < K; k++) for (let i = 0; i < W; i++) { const a = k * W + i, b = k * W + (i + 1) % W, c = a + W, d = b + W; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}

/* ================= Снежные шапки на предметах =================
   aF — доля толщины в вершине (0 на краю, 1 в середине), uT — текущая толщина, м */
export function capMaterial({ roof = false, shell = false, T = { value: 0 } } = {}) {
  const uniforms = Object.assign(lightU(), { uT: T, uSlide: { value: 0 }, uLen: { value: 1 }, uFloor: { value: -10 }, uRag: { value: 0 } });
  return new THREE.ShaderMaterial({
    uniforms, lights: true, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      #include <common>
      #include <shadowmap_pars_vertex>
      ${GLSL_COMMON}
      attribute float aF; uniform float uT,uSlide,uLen,uRag; uniform sampler2D uNoise; varying vec3 vP,vNw; varying float vH,vO;
      void main(){
        vec3 p=position; vec3 n=normal; float over=0.;
        ${roof ? 'p.z+=uSlide; over=max(p.z-uLen,0.); p.z=min(p.z,uLen+over*.45);' : ''}
        mat4 M=modelMatrix;
        #ifdef USE_INSTANCING
        M=M*instanceMatrix;
        #endif
        vec4 w=M*vec4(p,1.); vec3 nb=normalize(mat3(M)*n);
        float lump=textureLod(uNoise,w.xz*.55+w.y*.13,0.).b, lump2=textureLod(uNoise,w.xz*1.9,0.).b;
        float f=aF; vH=uT*f*(.72+.45*lump+.14*lump2);
        ${shell ? 'float k=smoothstep(.15,.7,nb.y+(lump-.5)*.35); vH=uT*k*(.8+.4*lump); nb=normalize(nb+vec3(0.,vH*3.,0.));' : ''}
        w.y+=vH;
        ${roof ? 'w.y-=over*over*2.4; if(over>0.) nb=normalize(nb+vec3(lump-.5,0.,lump2-.5)*over);' : ''}
        vP=w.xyz; vNw=nb; vO=over;
        vec4 worldPosition=w; vec3 transformedNormal=(viewMatrix*vec4(nb,0.)).xyz;
        #include <shadowmap_vertex>
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${GLSL_COMMON}
      ${GLSL_ATMO}
      ${GLSL_SNOWLIT}
      uniform float uT,uFloor,uRag; varying vec3 vP,vNw; varying float vH,vO;
      void main(){
        vec2 q=vec2(vP.x+vP.y*.9,vP.z-vP.y*.8); vec4 t1=texture2D(uNoise,q*1.3),t2=texture2D(uNoise,q*5.3);
        if(vH<.004+.022*t2.b*uRag||vP.y<uFloor) discard;
        if(vO>0.&&t1.b*.75+t2.b*.35<.25+vO*1.5) discard;
        vec3 N=normalize(vNw); if(!gl_FrontFacing&&N.y<0.) N=-N;
        float px=max(length(dFdx(vP)),length(dFdy(vP))), near=1./(1.+px*px*2500.);
        N=normalize(N+vec3(t1.r-.5,0.,t1.g-.5)*.22+vec3(t2.r-.5,0.,t2.g-.5)*.3*near);
        vec3 c=snowLit(vP,N,mix(.55,1.,clamp(N.y*.6+.5,0.,1.)),getShadowMask(),.12,0.,.2,px);
        gl_FragColor=vec4(applyFog(c,vP),1.);
      }`
  });
}

/* ================= Обычные материалы + припорошенность + общий туман ================= */
/* крытые места базы [x0, z0, x1, z1]: на вещах под крышей снег не лежит */
export const ROOF = { value: [new THREE.Vector4(0, 0, -1, -1), new THREE.Vector4(0, 0, -1, -1)] };
export function patchStd(m, { snow = null, boots = null, grime = null, y0 = null, cut = false } = {}) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G); s.uniforms.uSnow = snow || { value: 0 }; s.uniforms.uBoot = boots || { value: -99 }; s.uniforms.uGrime = grime || { value: 0 }; s.uniforms.uY0 = y0 || { value: 0 }; s.uniforms.uRoof = ROOF;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying vec3 vDP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 w_=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        w_=instanceMatrix*w_;
        #endif
        vWP=(modelMatrix*w_).xyz; vWN=inverseTransformDirection(transformedNormal,viewMatrix); vDP=${grime ? 'position' : 'vWP'}; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying vec3 vDP; uniform float uSnow,uBoot,uGrime,uY0; uniform vec4 uRoof[2];${cut ? ' uniform vec4 uCut;' : ''} float gGr=0.;\n${GLSL_ATMO}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${cut ? `
        /* то, что стоит между камерой и машиной, растворяется сеткой */
        if(uCut.w>0.){ vec3 ax=uCut.xyz-cameraPosition; float L=length(ax); ax/=L; vec3 r=vWP-cameraPosition; float t=dot(r,ax), a=smoothstep(uCut.w*.7,uCut.w,length(r-ax*t))+smoothstep(L-2.6,L-1.6,t); if(a<.99&&a<=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))) discard; }` : ''}
        { vec2 q=vDP.xz*1.7+vDP.y*vec2(1.1,.7); float n=texture2D(uNoise,q).b, n2=texture2D(uNoise,q*4.1).b;
          float up=normalize(vWN).y; float nf=texture2D(uNoise,q*11.).b; float k=smoothstep(.60,1.06,up*.62+uSnow*.80+(n-.5)*.26+(n2-.5)*.24+(nf-.5)*.30)*smoothstep(.05,.5,up)*step(.001,uSnow);${grime ? '' : ' for(int i=0;i<2;i++) if(vWP.x>uRoof[i].x&&vWP.z>uRoof[i].y&&vWP.x<uRoof[i].z&&vWP.z<uRoof[i].w&&vWP.y<5.2) k=0.;'}
          float n3=texture2D(uNoise,vec2(vWP.x+vWP.y*.9,vWP.z-vWP.y*.8)*3.3).b; float bt=smoothstep(.05,-.12,vWP.y-uBoot-(n3-.5)*.22)*smoothstep(.12,.85,n3)*.7;
          /* соль и грязь: снизу вверх, подтёками */ if(uGrime>.002){ float gy=vWP.y-uY0; vec2 gq=vec2(vDP.x+vDP.z,vDP.y); float nn=texture2D(uNoise,gq*vec2(.55,.16)).b*.55+texture2D(uNoise,gq*1.3).b*.30+texture2D(uNoise,gq*5.7).b*.15; gGr=clamp(uGrime*1.2*smoothstep(2.6,.2,gy+(nn-.5)*1.5)*smoothstep(.10,.75,nn+uGrime*.32),0.,.9); diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.12,.10,.085),vec3(.36,.34,.31),smoothstep(.40,.95,nn+gy*.05)*.7),gGr); }
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.90,.93,.97),max(k,bt)); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.96,gGr);`)
      .replace('#include <fog_fragment>', `gl_FragColor.rgb=applyFog(gl_FragColor.rgb,vWP);`);
  };
  m.customProgramCacheKey = () => 'snowpatch4' + !!grime + !!cut;
  return m;
}

/* ================= Небо: градиент, облака, дальние хребты ================= */
export function skyMesh() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: G,
    vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `${GLSL_ATMO}
      varying vec3 vD;
      float ridge(float a,float f,float s){ return texture2D(uNoise,vec2(a*f,s)).b*.6+texture2D(uNoise,vec2(a*f*3.1,s+.37)).b*.28+texture2D(uNoise,vec2(a*f*9.,s+.71)).b*.12; }
      void main(){
        vec3 d=normalize(vD); vec3 c=skyCol(d);
        float sd=max(dot(d,uSunDir),0.);
        c+=uSunCol*(smoothstep(.99955,.99985,sd)*9.+pow(sd,700.)*1.2)*(1.-smoothstep(.15,.7,uCloud));
        if(d.y>0.){
          vec2 q=d.xz/(d.y+.18); vec2 o=uWind*uTime*.0006;
          float n=texture2D(uNoise,q*.10+o).b*.55+texture2D(uNoise,q*.27+o*1.7).b*.3+texture2D(uNoise,q*.71+o*2.4).b*.15;
          float cv=smoothstep(.62-uCloud*.62,.86-uCloud*.45,n)*smoothstep(0.,.14,d.y);
          vec3 cc=mix(uHor*1.04+uGlow*pow(sd,3.)*.5,uZen*.75+uHor*.35,smoothstep(.35,.9,n));
          c=mix(c,cc,cv*(.55+.4*uCloud));
        }
        float a=atan(d.x,d.z)/6.28318+.5;
        for(int i=0;i<2;i++){
          float hh=i==0?.035+.15*pow(ridge(a,3.,.13),1.5):.02+.085*ridge(a,5.,.63);
          float k=smoothstep(hh+.0015,hh-.0015,d.y);
          float rel=clamp((hh-d.y)/hh,0.,1.);
          float sn=texture2D(uNoise,vec2(a*(i==0?46.:70.),d.y*9.)).b;
          vec3 mc=mix(uHor*.86+uZen*.12,uZen*.55+uHor*.18,(i==0?.30:.55)*(1.-rel*.75)*(.75+.5*sn));
          c=mix(c,mc,k*(1.-uCloud*(i==0?.9:.7)));
        }
        gl_FragColor=vec4(c,1.);
      }`
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), m); s.frustumCulled = false; s.renderOrder = -10; return s;
}
