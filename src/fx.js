import * as THREE from 'three';
import { G, LX, LZ, HX, HZ, GLSL_COMMON, GLSL_ATMO, ground } from './common.js';
import { patchStd } from './materials.js';

/* ================= Комья и снежная пыль ================= */
export class FX {
  constructor(scene, sim) {
    this.sim = sim; const N = this.N = 1600; this.n = 0; this.p = new Float32Array(N * 12); // x y z vx vy vz r vol rho rad spin alive
    const g = new THREE.IcosahedronGeometry(1, 1), q = g.attributes.position; const seen = {}; for (let i = 0; i < q.count; i++) { const k = [q.getX(i), q.getY(i), q.getZ(i)].map(v => v.toFixed(2)).join(); const s = seen[k] ?? (seen[k] = .72 + Math.random() * .5); q.setXYZ(i, q.getX(i) * s, q.getY(i) * s, q.getZ(i) * s); } g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, patchStd(new THREE.MeshStandardMaterial({ color: 0xeaf0f7, roughness: .9 })), N); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.count = 0; scene.add(this.mesh);
    const M = this.M = 420; this.pf = []; this.pi = 0; for (let i = 0; i < M; i++) this.pf.push({ l: 0, L: 1, p: [0, 0, 0], v: [0, 0, 0], s: 1, a: 0 });
    const qg = new THREE.InstancedBufferGeometry(); qg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); qg.setIndex([0, 1, 2, 0, 2, 3]);
    this.iA = new THREE.InstancedBufferAttribute(new Float32Array(M * 4), 4); this.iB = new THREE.InstancedBufferAttribute(new Float32Array(M * 2), 2); qg.setAttribute('a', this.iA); qg.setAttribute('b', this.iB);
    this.puffs = new THREE.Mesh(qg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: G,
      vertexShader: `attribute vec4 a; attribute vec2 b; varying vec2 vQ; varying vec3 vP; varying float vA,vS; void main(){ vec4 c=viewMatrix*vec4(a.xyz,1.); float an=b.y; vec2 q=mat2(cos(an),-sin(an),sin(an),cos(an))*position.xy; c.xy+=q*a.w; vQ=position.xy; vA=b.x; vS=b.y; vP=a.xyz; gl_Position=projectionMatrix*c; }`,
      fragmentShader: `${GLSL_ATMO} varying vec2 vQ; varying vec3 vP; varying float vA,vS; void main(){ float r=length(vQ); if(r>1.) discard; float n=texture2D(uNoise,vQ*.16+vS*3.7).b*.65+texture2D(uNoise,vQ*.45+vS*1.3).b*.35; float f=pow(1.-r,1.3)*smoothstep(.25,.75,n+.25*(1.-r)); vec3 v=normalize(vP-cameraPosition); float ph=.16+.85*pow(max(dot(v,uSunDir),0.),4.);
        vec3 c=(uSunCol*ph+uAmbSky*1.05+lampsV(vP)*.8)*.31831*.95; gl_FragColor=vec4(applyFog(c,vP),f*vA); }`
    })); this.puffs.frustumCulled = false; this.puffs.renderOrder = 5; scene.add(this.puffs);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.v = new THREE.Vector3(); this.sc = new THREE.Vector3(); this.out = {}; this.zones = [];
  }
  clod(x, y, z, vx, vy, vz, r, vol, rho, rad) { rad = Math.max(rad, .09); if (this.n >= this.N) { this.sim.deposit(x, z, rad, vol, rho); return; } this.p.set([x, y, z, vx, vy, vz, r, vol, rho, rad, Math.random() * 6.28, 0], this.n++ * 12); }
  /* зона активного осыпания: здесь релаксация идёт каждый кадр */
  zone(x, z, r, t) { this.zones.push({ x, z, r, t, it: 6, wide: 1 }); }
  puff(x, y, z, vx, vy, vz, s, life, a) { const q = this.pf[this.pi = (this.pi + 1) % this.M]; q.l = q.L = life; q.p[0] = x; q.p[1] = y; q.p[2] = z; q.v[0] = vx; q.v[1] = vy; q.v[2] = vz; q.s = s; q.a = a; q.r = Math.random() * 6.28; }
  update(dt) {
    this.zones = this.zones.filter(q => (q.t -= dt) > 0);
    const p = this.p, S = this.sim, w = S.p.wind;
    for (let i = 0; i < this.n; i++) {
      const o = i * 12; p[o + 4] -= 9.81 * dt; const dr = Math.exp(-dt * .012 / p[o + 6]); p[o + 3] = p[o + 3] * dr + w.x * .2 * (1 - dr); p[o + 4] *= dr; p[o + 5] = p[o + 5] * dr + w.y * .2 * (1 - dr);
      p[o] += p[o + 3] * dt; p[o + 1] += p[o + 4] * dt; p[o + 2] += p[o + 5] * dt;
      if (this.catcher && this.catcher(p[o], p[o + 1], p[o + 2], p[o + 7], p[o + 8])) { this.n--; p.copyWithin(o, this.n * 12, this.n * 12 + 12); i--; continue; }
      if (p[o + 4] < 0 && p[o + 1] < ground(p[o], p[o + 2]) + S.sample(p[o], p[o + 2], this.out).h) {
        S.deposit(p[o], p[o + 2], p[o + 9], p[o + 7], p[o + 8]); if (p[o + 6] > .05 && Math.random() < .25) this.puff(p[o], p[o + 1] + .05, p[o + 2], 0, .3, 0, .25 + p[o + 6] * 3, 1.2, .2);
        this.n--; p.copyWithin(o, this.n * 12, this.n * 12 + 12); i--;
      }
    }
    this.mesh.count = this.n;
    for (let i = 0; i < this.n; i++) { const o = i * 12; this.e.set(p[o + 10] + p[o] * 9, p[o + 10] * 2, p[o + 1] * 7); this.q.setFromEuler(this.e); this.v.set(p[o], p[o + 1], p[o + 2]); const k = Math.sin(p[o + 10] * 5.3) * .3; this.sc.set(p[o + 6] * (1 + k), p[o + 6] * (.85 - k * .5), p[o + 6] * (1.1 - k)); this.mesh.setMatrixAt(i, this.m4.compose(this.v, this.q, this.sc)); } this.mesh.instanceMatrix.needsUpdate = true;
    this.pf.forEach((q, i) => {
      if (q.l > 0) { q.l -= dt; const k = Math.exp(-dt * 2.2); for (let j = 0; j < 3; j++) { const wv = j === 0 ? w.x * .35 : j === 2 ? w.y * .35 : -.12; q.v[j] = q.v[j] * k + wv * (1 - k); q.p[j] += q.v[j] * dt; } }
      const t = Math.max(0, q.l / q.L); this.iA.array.set([q.p[0], q.p[1], q.p[2], q.l > 0 ? q.s * (1 + (1 - t) * 1.6) : 0], i * 4); this.iB.array[i * 2] = q.a * Math.min(1, (1 - t) * 8) * t * t; this.iB.array[i * 2 + 1] = q.r || 0;
    }); this.iA.needsUpdate = this.iB.needsUpdate = true;
  }
}

/* ================= Падающий снег ================= */
export class Flakes {
  constructor(scene, sim, max = 60000) {
    this.max = max; this.sim = sim; this.off = new THREE.Vector3(); const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const s = new Float32Array(max * 4); for (let i = 0; i < s.length; i++) s[i] = Math.random(); g.setAttribute('sd', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = 0;
    this.u = Object.assign({ uOff: { value: this.off }, uC: { value: new THREE.Vector3() }, uSize: { value: .006 }, uVel: { value: new THREE.Vector3() }, sMap: { value: null }, uOW: { value: new THREE.Vector2() }, sCity: { value: sim.C.texture }, sOcc: { value: sim.occMain.texture }, uD: { value: new THREE.Vector3(0, -1, 0) }, uOuterH: { value: 0 }, uPx: { value: 1e-3 }, uNear: { value: .25 }, uTurb: { value: 1 } }, G);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: `${GLSL_COMMON}${GLSL_ATMO}
        attribute vec4 sd; uniform vec2 uOW; uniform sampler2D sCity; uniform vec3 uOff,uC,uVel,uD; uniform float uSize,uOuterH,uPx,uTurb,uNear; uniform sampler2D sMap,sOcc; varying vec2 vQ; varying float vA,vB; varying vec3 vCol;
        void main(){
          vec3 B=vec3(30.,14.,30.); float sf=.75+.5*sd.w;
          vec3 p=fract(sd.xyz+uOff*vec3(.8+.4*sd.w,sf,.8+.4*sd.w)/B+vec3(0.,0.,0.));
          p=(p-uC/B); p=fract(p)*B+uC-B*.5+vec3(0.,B.y*.22,0.);
          float ph=sd.w*40.+sd.x*20.; float T=uTime;
          p.x+=sin(T*(1.1+sd.y)+ph)*.16*uTurb+sin(p.y*.7+T*.6+p.z*.4)*.35*uTurb; p.z+=cos(T*(1.3+sd.x)+ph*1.3)*.16*uTurb+cos(p.y*.6-T*.5+p.x*.35)*.35*uTurb;
          vec2 lw=p.xz-uWin; float hs=all(lessThan(abs(lw),HXZ))?textureLod(sMap,lw/LXZ+.5,0.).x:textureLod(sCity,p.xz/CXZ+.5,0.).x; float y0=ground(p.xz)+hs;
          vec2 oq=p.xz-uOW-uD.xz/uD.y*p.y; float oc=textureLod(sOcc,oq/(HXZ*1.3)*.5+.5,0.).x; vec2 ob=abs(oq)/(HXZ*1.3);
          float ok=step(y0,p.y)*(max(ob.x,ob.y)<1.&&oc>p.y+.1?0.:1.);
          vec4 mv=viewMatrix*vec4(p,1.); float d=-mv.z; float sz=uSize*(.55+.9*sd.z*sd.z);
          /* боке у самых близких, минимум ~1px у дальних с сохранением энергии */
          float coc=abs(1./max(d,.1)-1./5.)*.010*d; float s2=max(sz+coc,uPx*d*.62); vA=min(1.,(sz*sz)/(s2*s2)*2.6)*smoothstep(uNear,uNear*1.4+.35,d)*smoothstep(15.,10.,length(p.xz-uC.xz))*ok; vB=clamp(coc/sz*.4,0.,1.);
          vec3 vv=(viewMatrix*vec4(uVel,0.)).xyz; float vl=length(vv.xy); vec2 dir=vl>1e-3?vv.xy/vl:vec2(0.,1.); float st=1.+min(vl*.014/(s2*2.),5.);
          vec2 q=position.xy; vec2 o=(dir*q.y*st+vec2(dir.y,-dir.x)*q.x)*s2; mv.xy+=o; vA/=sqrt(st); vQ=q;
          vec3 v=normalize(p-cameraPosition); float phs=.55+1.5*pow(max(dot(v,uSunDir),0.),6.); float tw=.7+.6*pow(abs(sin(T*3.*(sd.x+.4)+ph)),8.);
          vCol=(uSunCol*phs*tw+uAmbSky*1.7+lampsV(p)*1.8)*.31831;
          gl_Position=vA<.004?vec4(2.,2.,2.,1.):projectionMatrix*mv;
        }`,
      fragmentShader: `varying vec2 vQ; varying float vA,vB; varying vec3 vCol; void main(){ float r=length(vQ); float f=mix(exp(-r*r*3.2)*smoothstep(1.,.8,r),smoothstep(1.,.75,r)*.55,vB); if(f*vA<.004) discard; gl_FragColor=vec4(vCol,f*vA); }`
    })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; scene.add(this.mesh);
  }
  update(dt, cam) {
    const P = this.sim.p, T = P.temp, warm = Math.min(1, Math.max(0, (T + 14) / 14)), wet = Math.min(1, (P.rain || 0) / .4), vf = (.75 + .55 * warm) * (1 - wet) + 7.5 * wet;
    const w = P.wind; this.u.uVel.value.set(w.x * .42, -vf, w.y * .42); this.off.addScaledVector(this.u.uVel.value, dt); this.u.uC.value.copy(cam.position); this.u.uSize.value = (.0050 + .0070 * warm * warm) * (1 - wet) + .0026 * wet; this.u.uTurb.value = 1 + Math.hypot(w.x, w.y) * .06;
    this.sim.fallDir(this.u.uD.value); this.u.uOW.value.set(this.sim.occX || 0, this.sim.occZ || 0); this.u.sMap.value = this.sim.map.textures[0]; this.u.uOuterH.value = this.sim.outer.h;
    const k = Math.min(1, Math.max(P.snowRate > .02 ? Math.pow(P.snowRate / 5, .75) : wet * .5, 0) + G.uDrift.value * .45); this.g.instanceCount = Math.round(this.max * k); this.mesh.visible = this.g.instanceCount > 0;
  }
}
