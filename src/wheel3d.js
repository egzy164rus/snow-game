/* Объёмный руль: своя маленькая сцена, рисуется прямо в кадр на место экранного руля */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTex } from './procgeo.js';
import { ENV } from './parts.js';

const RT = 384;
function build() {
  const g = new THREE.Group(), mats = [], mk = (color, roughness, metalness, o = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: .7, ...o }); mats.push(m); return m; };
  const grain = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#808080'; x.fillRect(0, 0, w, h); for (let i = 0; i < 5200; i++) { const v = 96 + Math.random() * 74 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.4, 0, 7); x.fill(); } }, false); grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(26, 3);
  const perf = canvasTex(64, 64, (x) => { x.fillStyle = '#b0b0b0'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#101010'; for (const [a, b] of [[16, 16], [48, 48]]) { x.beginPath(); x.arc(a, b, 7, 0, 7); x.fill(); } }, false); perf.wrapS = perf.wrapT = THREE.RepeatWrapping; perf.repeat.set(20, 8);
  const leather = mk(0x1d1f22, .52, .05, { bumpMap: grain, bumpScale: 1.6 }), grip = mk(0x141618, .72, .02, { bumpMap: perf, bumpScale: 2.4 }), metal = mk(0x9ba3ab, .28, .95), dark = mk(0x202327, .46, .35), gloss = mk(0x0c0e10, .16, .3), orange = mk(0xff8a1e, .42, .1, { emissive: 0xff6a00, emissiveIntensity: .35 }), thread = mk(0xd9812a, .8, 0), key = mk(0xdfe6ee, .4, 0, { emissive: 0xdfe6ee, emissiveIntensity: .25 });
  const add = (geo, m, x = 0, y = 0, z = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.z = rz; g.add(o); return o; };
  const R = 1, t = .118, arc = (r, tube, a0, a1, n = 60) => new THREE.TorusGeometry(r, tube, 20, n, a1 - a0).rotateZ(a0);
  add(new THREE.TorusGeometry(R, t, 22, 120), leather); for (const [a, b] of [[.12, .98], [2.16, 3.02], [3.75, 4.35], [5.07, 5.67]]) add(arc(R, t * 1.075, a, b, 34), grip); for (const a of [.10, 1.0, 2.14, 3.04, 3.73, 4.37, 5.05, 5.69]) add(arc(R, t * 1.10, a - .012, a + .012, 3), metal); add(arc(R, t * 1.09, Math.PI / 2 - .055, Math.PI / 2 + .055, 6), orange);
  /* строчка по внутренней стороне обода */ { const L = []; for (let i = 0; i < 132; i++) { const a = i / 132 * Math.PI * 2, q = new THREE.CapsuleGeometry(.0065, .024, 2, 5); q.rotateZ(.5); q.translate(R - t * .86, 0, t * .56); q.rotateZ(a); L.push(q); } add(mergeGeometries(L), thread); }
  /* спицы: фрезерованный металл с прорезью */ const spoke = (w0, w1) => { const s = new THREE.Shape(); s.moveTo(.24, -w0); s.lineTo(.90, -w1); s.lineTo(.90, w1); s.lineTo(.24, w0); s.closePath(); const h = new THREE.Path(), k = .36; h.moveTo(.50, -w0 * k); h.lineTo(.80, -w1 * k); h.lineTo(.80, w1 * k); h.lineTo(.50, w0 * k); h.closePath(); s.holes.push(h); return new THREE.ExtrudeGeometry(s, { depth: .035, bevelEnabled: true, bevelSize: .014, bevelThickness: .018, bevelSegments: 3 }); };
  for (const [a, w0, w1] of [[.10, .15, .085], [Math.PI - .10, .15, .085], [-Math.PI / 2, .17, .11]]) add(spoke(w0, w1), metal, 0, 0, -.05, a);
  /* ступица */ const dome = new THREE.LatheGeometry([[0, .135], [.16, .128], [.27, .100], [.335, .055], [.355, 0], [.34, -.06], [0, -.06]].map(p => new THREE.Vector2(...p)), 56).rotateX(Math.PI / 2); add(dome, dark); add(new THREE.TorusGeometry(.345, .017, 10, 60), metal, 0, 0, .022); add(new THREE.CylinderGeometry(.185, .20, .03, 40).rotateX(Math.PI / 2), gloss, 0, 0, .128); add(new THREE.TorusGeometry(.19, .010, 8, 48), orange, 0, 0, .142);
  { const L = []; for (let i = 0; i < 6; i++) { const p = [new THREE.BoxGeometry(.016, .125, .012).translate(0, .070, 0)]; for (const s of [-1, 1]) for (const y of [.068, .100]) p.push(new THREE.BoxGeometry(.012, .042, .012).translate(0, .020, 0).rotateZ(s * .9).translate(0, y, 0)); for (const q of p) L.push(q.rotateZ(i * Math.PI / 3)); } add(mergeGeometries(L), key, 0, 0, .150); }
  /* кнопки на спицах */ for (const s of [-1, 1]) for (const k of [0, 1]) { add(new THREE.CylinderGeometry(.042, .046, .03, 20).rotateX(Math.PI / 2), gloss, s * (.455 + k * .002), .115 - k * .125, .035); add(new THREE.TorusGeometry(.018, .0045, 6, 16), k ? key : orange, s * .456, .115 - k * .125, .052); }
  return { g, mats };
}
export class Wheel3D {
  constructor(r) {
    this.r = r; this.s = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(26, 1, 1, 12); this.cam.position.set(0, .06, 5.35); this.cam.lookAt(0, .0, 0); const { g, mats } = build(); this.g = g; this.mats = mats; const tilt = this.tilt = new THREE.Group(); tilt.rotation.x = -.40; tilt.add(g); this.s.add(tilt);
    this.hemi = new THREE.HemisphereLight(0xdfeaf6, 0x3a2f28, 1.25); const a = new THREE.DirectionalLight(0xffffff, 3.1), b = new THREE.DirectionalLight(0xffb070, 1.1); a.position.set(-2, 4, 4); b.position.set(3, -1.5, 2.5); this.s.add(this.hemi, a, b);
    this.t = new THREE.WebGLRenderTarget(RT, RT, { samples: 4, type: THREE.HalfFloatType }); this.t.texture.generateMipmaps = false; this.a = 0;
    this.m = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { t: { value: this.t.texture }, op: { value: 1 } }, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; uniform float op; void main(){ vec4 c=texture2D(t,u); vec3 k=c.rgb/max(c.a,.001); k=k*(2.51*k+.03)/(k*(2.43*k+.59)+.14); k=pow(clamp(k,0.,1.),vec3(1./2.2)); float s=0.; for(int i=0;i<12;i++){ float a=float(i)*2.4,r=.012+.0042*float(i); s+=texture2D(t,clamp(u+vec2(0.,.035)+vec2(cos(a),sin(a))*r,0.,1.)).a; } s=s/12.*.42*(1.-c.a); gl_FragColor=vec4(k*c.a,c.a+s)*op; }` });
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.m); this.q.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.q); this.qc = new THREE.Camera();
  }
  draw(ctl) {
    const b = ctl.wheelRect(); if (!b) return; const r = this.r; this.g.rotation.z = -ctl.vis * Math.PI / 180; for (const m of this.mats) if (m.envMap !== ENV.value) { const f = !m.envMap; m.envMap = ENV.value; if (f) m.needsUpdate = true; } this.m.uniforms.op.value = ctl.o.wop;
    const ac = r.autoClear; r.setRenderTarget(this.t); r.setClearColor(0, 0); r.autoClear = true; r.render(this.s, this.cam); r.setRenderTarget(null); r.autoClear = false; r.setViewport(b.x, innerHeight - b.y - b.h, b.w, b.h); r.render(this.qs, this.qc); r.setViewport(0, 0, innerWidth, innerHeight); r.setClearColor(0, 1); r.autoClear = ac;
  }
}
