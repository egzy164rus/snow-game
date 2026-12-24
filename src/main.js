import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { G, LX, LZ, HX, HZ, clamp, lerp, ground, makeNoiseTexture, pass, passMat } from './common.js';
import { SnowSim } from './sim.js';
import { snowSurfaceMaterial, snowGeometry, outerGeometry, skyMesh } from './materials.js';
import { LEVELS, buildLevel } from './level.js';
import { Machine, Truck, SPEC } from './vehicle.js';
import { mats, setEnv } from './machines.js';
import { FX, Flakes } from './fx.js';
import { Sound } from './audio.js';
import { buildUI } from './ui.js';

const Q = new URLSearchParams(location.search), TEST = Q.has('test');
const canvas = document.getElementById('c'); let renderer;
function fail(t) { const d = document.getElementById('fail'); d.textContent = t; d.style.display = 'grid'; }
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch (e) { fail('Браузер не дал создать контекст WebGL 2. Включите аппаратное ускорение и перезагрузите страницу.'); throw e; }
if (!renderer.extensions.get('EXT_color_buffer_float')) { fail('Видеокарта не поддерживает рендер во float-текстуры (EXT_color_buffer_float), без них снег не рассчитать.'); throw new Error('no float rt'); }
renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;

const QUAL = { low: { sim: 1024, seg: 512, dpr: 1, shadow: 2048, msaa: 2, name: 'Экономно' }, mid: { sim: 1536, seg: 768, dpr: 1.25, shadow: 3072, msaa: 4, name: 'Высоко' }, high: { sim: 2048, seg: 1024, dpr: 1.75, shadow: 4096, msaa: 4, name: 'Ультра' } };
const coarse = matchMedia('(pointer:coarse)').matches; let qual = QUAL[Q.get('q')] ? Q.get('q') : (coarse ? 'low' : 'mid'), scale = 1; const q0 = QUAL[qual];
G.uNoise.value = makeNoiseTexture();
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(46, 1, .2, 500); const sky = skyMesh(); scene.add(sky);
const store = { get() { try { return JSON.parse(localStorage.getItem('snow-game') || '{}'); } catch { return {}; } }, set(v) { try { localStorage.setItem('snow-game', JSON.stringify(v)); } catch { /* приватный режим */ } } };

/* ---------- свет ---------- */
const sunL = new THREE.DirectionalLight(0xffffff, 1); sunL.castShadow = true; sunL.shadow.mapSize.set(q0.shadow, q0.shadow); { const c = sunL.shadow.camera; c.left = -37; c.right = 37; c.top = 25; c.bottom = -25; c.near = 1; c.far = 190; } sunL.shadow.bias = -.0008; sunL.shadow.normalBias = .05; sunL.shadow.radius = 1.8; scene.add(sunL, sunL.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); scene.add(hemi); const lampL = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0xffffff, 1, 0, 2); scene.add(l); return l; });
const C = (r, g, b) => new THREE.Color(r, g, b);
const TIMES = {
  gold: { el: 21, az: -12, sun: C(7.4, 5.0, 2.95), zen: C(.17, .34, .66), hor: C(.90, .75, .62), glow: C(1.0, .58, .28), sky: C(.74, 1.0, 1.52), gnd: C(1.0, .94, .92), lamp: C(8, 4.6, 2.2), exp: 1.18, win: .55, hl: 0 },
  day: { el: 34, az: 118, sun: C(4.0, 3.72, 3.3), zen: C(.14, .33, .72), hor: C(.62, .76, .92), glow: C(.5, .44, .34), sky: C(.80, 1.04, 1.52), gnd: C(1.0, 1.04, 1.12), lamp: C(0, 0, 0), exp: .84, win: .1, hl: 0 },
  dusk: { el: 6, az: -8, sun: C(.85, .36, .24), zen: C(.035, .07, .19), hor: C(.30, .24, .34), glow: C(.62, .22, .10), sky: C(.22, .32, .68), gnd: C(.18, .22, .38), lamp: C(105, 62, 28), exp: 1.45, win: 1.1, hl: 34 },
  night: { el: 38, az: 128, sun: C(.20, .27, .46), zen: C(.006, .012, .035), hor: C(.030, .045, .085), glow: C(.02, .03, .05), sky: C(.055, .085, .19), gnd: C(.04, .055, .11), lamp: C(330, 345, 370), exp: 1.35, win: 1.3, hl: 26 },
};
let T0 = TIMES.gold, wind = { speed: 2, dir: 200 }, windTgt = 2; const grey = v => (v.r + v.g + v.b) / 3;
function applyLight(dt) {
  const T = T0, cloud = lerp(G.uCloud.value, clamp(sim.p.snowRate / 9, 0, 1), 1 - Math.exp(-dt * 1.2)); G.uCloud.value = cloud; const el = T.el * Math.PI / 180, az = T.az * Math.PI / 180; G.uSunDir.value.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
  const mix = (dst, src, k2, m) => { const g = grey(src) * m; dst.setRGB(lerp(src.r, g * .97, k2), lerp(src.g, g, k2), lerp(src.b, g * 1.06, k2)); };
  G.uSunCol.value.copy(T.sun).multiplyScalar(1 - .74 * cloud); mix(G.uZen.value, T.zen, cloud * .85, 1.35); mix(G.uHor.value, T.hor, cloud * .75, .98); G.uGlow.value.copy(T.glow); mix(G.uAmbSky.value, T.sky, cloud * .55, 1.35); mix(G.uAmbGnd.value, T.gnd, cloud * .4, 1);
  G.uFog.value = .0052 + .012 * cloud + .02 * clamp((wind.speed - 6) / 14, 0, 1); G.uLampCol.value.copy(T.lamp);
  sunL.color.copy(G.uSunCol.value); hemi.color.copy(G.uAmbSky.value); hemi.groundColor.copy(G.uAmbGnd.value).multiplyScalar(.8); lampL.forEach((l, i) => { l.color.copy(T.lamp); l.position.copy(G.uLampPos.value[i]); }); sunL.position.copy(G.uSunDir.value).multiplyScalar(95);
}
const sim = new SnowSim(renderer, Q.has('sim') ? +Q.get('sim') : q0.sim), fx = new FX(scene, sim), snd = new Sound(), flakes = new Flakes(scene, sim);
const snowMat = snowSurfaceMaterial(sim), outMat = snowSurfaceMaterial(sim), M2 = [snowMat, outMat]; const snowMesh = new THREE.Mesh(snowGeometry(Q.has('seg') ? +Q.get('seg') : q0.seg), snowMat); snowMesh.frustumCulled = false; snowMesh.receiveShadow = true; scene.add(snowMesh); const outMesh = new THREE.Mesh(outerGeometry(), outMat); outMesh.frustumCulled = false; outMesh.receiveShadow = true; scene.add(outMesh);
/* куда ляжет снег из трубы ротора */
const aim = new THREE.Mesh(new THREE.RingGeometry(.62, .82, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb25a, transparent: true, opacity: .8, depthTest: false })); aim.renderOrder = 7; aim.visible = false; scene.add(aim);

/* ---------- партия ---------- */
const st = { mode: 'menu', time: 0, pct: 0, ice: 0, haul: 0, trips: 0, fines: 0, hits: 0, view: 0, zone: 1, cam: 0, userQ: false, done: false, front: 0 };
let site = null, def = null, fleet = [], hero = null, truck = null, shake = 0; const pmrem = new THREE.PMREMGenerator(renderer), skyS = new THREE.Scene(); skyS.add(sky.clone()); let envRT = null;
const ctx = { scene, sim, fx, snd, get site() { return site; }, toast: t => ui.toast(t), dynSolids: () => { const r = fleet.filter(m => m !== hero).map(m => ({ x: m.x, z: m.z, hx: m.s.wid / 2, hz: m.s.len / 2, yaw: m.yaw, name: 'своя техника', own: 1 })); if (truck && Math.abs(truck.x) < HX + 5) r.push(truck.solid()); return r; },
  hauled: t => { st.haul += t; st.trips++; ui.toast(`Самосвал увёз ${t.toFixed(1).replace('.', ',')} т снега. Вернётся через полминуты.`); snd.cash(); },
  bump: (v, o, x, z) => { snd.hit(v); shake = Math.min(1, .3 + v * .25); fx.puff(x, ground(x, z) + .6, z, 0, .6, 0, .3, .8, .3); if (o.car) { const f = Math.round((1500 + v * 1800) / 100) * 100; if (o.car.alarm <= 0) snd.alarm(); o.car.alarm = 5; st.fines += f; st.hits++; ui.toast(`Задет припаркованный автомобиль: штраф ${f.toLocaleString('ru-RU')} ₽`); } else if (!o.own && !o.over && v > .9) { const f = Math.round((300 + v * 350) / 100) * 100; st.fines += f; st.hits++; ui.toast(`Удар: ${o.name || 'ограждение'}. Штраф ${f.toLocaleString('ru-RU')} ₽`); } } };
fx.catcher = (x, y, z, v, r) => truck ? truck.catch(x, y, z, v, r) : false;

function load(id, mode = 'play') {
  if (site) { scene.remove(site.group); site.dispose(); fleet.forEach(m => m.dispose()); truck.dispose(); } fx.n = 0; fx.zones.length = 0;
  def = LEVELS.find(l => l.id === id); site = buildLevel(def); scene.add(site.group); T0 = TIMES[def.time]; site.lamps.slice(0, 4).forEach((p, i) => G.uLampPos.value[i].copy(p));
  sim.p.temp = def.temp; sim.p.snowRate = def.rate; sim.p.accel = 6; wind.speed = def.wind; wind.dir = 205; const a = wind.dir * Math.PI / 180; sim.p.wind.set(Math.cos(a) * wind.speed, Math.sin(a) * wind.speed); G.uWind.value.copy(sim.p.wind); G.uCloud.value = clamp(def.rate / 9, 0, 1); sim.U.uIce.value = def.ice ? 1 : 0; sim.setLevel(site); sim.reset(def.snow);
  for (const m of M2) { m.uniforms.uAlb.value = site.alb; m.uniforms.uMask.value = site.mask; m.uniforms.uDirt.value = def.dirt; }
  fleet = def.fleet.map(t => new Machine(t, ...def.spawn[t], ctx)); hero = fleet[0]; truck = new Truck(def.truck, ctx); applyLight(10); { const m = mats(), n = T0.hl > 0; m.head.emissiveIntensity = n ? 9 : 1.2; m.tail.emissiveIntensity = n ? 1.6 : .35; site.lampMeshes.forEach(l => l.material.color.copy(T0.lamp).multiplyScalar(T0.lamp.r > 0 ? 7 / Math.max(T0.lamp.r, T0.lamp.b) : 0).addScalar(.35)); }
  site.group.traverse(o => { if (o.material?.emissiveMap) o.material.emissiveIntensity = T0.win; }); const old = envRT; envRT = pmrem.fromScene(skyS, 0, .1, 100); setEnv(envRT.texture); old?.dispose();
  Object.assign(st, { mode, time: 0, pct: 0, ice: 0, haul: 0, trips: 0, fines: 0, hits: 0, done: false, view: 0 }); cam.init = false; cam.off = 0; cam.lift = 0; count(); view(); ui.level(def, fleet); ui.mode(mode);
}
function count() { const c = sim.cpu, k = site.cells; let n = 0, w = 0; for (let i = 0; i < k.length; i++) if (k[i] === 1 && c[i * 4] < .045) { n++; if (c[i * 4 + 3] > .4) w++; } st.pct = n / site.nZone; st.ice = def.ice ? w / site.nZone : 1; }
const ICE = .7, ready = () => st.pct >= def.goal && (!def.ice || st.ice >= ICE);
function pick(i) { if (st.mode !== 'play' || !fleet[i] || fleet[i] === hero) return; hero.v = 0; if (hero.hoe) hero.hoe.on = false; if (hero.liftT !== undefined) hero.liftT = Math.max(hero.liftT, .35); if (hero.isDown) hero.isDown = false; hero.reag = false; hero = fleet[i]; cam.off = 0; ui.machine(i, hero); snd.hyd(); }
function finish() {
  if (st.mode !== 'play' || !ready()) return; const fast = st.time <= def.par, clean = st.hits === 0, base = Math.round(def.pay * st.pct), haul = Math.round(st.haul * 450), bonus = fast ? Math.round(def.pay * .25 * (1 - st.time / def.par) + def.pay * .1) : 0, total = Math.max(0, base + haul + bonus - st.fines), stars = 1 + fast + clean;
  const s = store.get(), b = s[def.id] || {}, rec = !b.time || st.time < b.time; s[def.id] = { stars: Math.max(b.stars || 0, stars), time: rec ? st.time : b.time }; s.money = (s.money || 0) + total; store.set(s); st.mode = 'end'; snd.win(); ui.result({ stars, fast, clean, base, haul, bonus, fines: st.fines, total, time: st.time, pct: st.pct, rec: rec && !!b.time, money: s.money }); ui.mode('end');
}
function view() { for (const m of M2) { m.uniforms.uView.value = st.view; } }

/* ---------- ввод ---------- */
const keys = {}, touch = { x: 0, y: 0, q: 0 }; const act = k => { if (st.mode !== 'play') return; snd.start(); if (k === 'a') hero.toggleA(); if (k === 'b') hero.toggleB(); if (k === 'c') hero.toggleC(); ui.machineState(hero); };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; if (e.repeat) { if (['Space', 'Tab'].includes(e.code) || e.code.startsWith('Arrow')) e.preventDefault(); return; } keys[e.code] = true; const c = e.code;
  if (st.mode === 'play') { if (['Space', 'Tab'].includes(c) || c.startsWith('Arrow')) { e.preventDefault(); document.activeElement?.blur?.(); } if (c === 'Space') act('a'); if (c === 'KeyF') act('b'); if (c === 'KeyG') act('c'); if (/^Digit[1-4]$/.test(c)) pick(+c[5] - 1); if (c === 'Tab') pick((fleet.indexOf(hero) + 1) % fleet.length); if (c === 'KeyV') api.camera(); if (c === 'KeyZ') api.zone(); if (c === 'KeyX') api.heat(); if (c === 'Enter' && (!(document.activeElement instanceof HTMLButtonElement) || document.activeElement.id === 'done')) { e.preventDefault(); finish(); } }
  if (c === 'KeyM') ui.sound(snd.toggle()); if (c === 'Escape' || c === 'KeyP') { if (st.mode === 'play') pause(true); else if (st.mode === 'pause') pause(false); }
}); addEventListener('keyup', e => { keys[e.code] = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; }); document.addEventListener('visibilitychange', () => { if (document.hidden && st.mode === 'play' && !TEST) pause(true); });
function pause(v) { if (v && st.mode !== 'play' || !v && st.mode !== 'pause') return; st.mode = v ? 'pause' : 'play'; ui.mode(st.mode); snd.engine(40, 0, 0, 0, 0, false, false, 0); }
let auto = null; const K = (...c) => c.some(k => keys[k]) ? 1 : 0; function input() { if (st.mode !== 'play') return { x: 0, y: 0, q: 0 }; if (auto) return auto; return { x: clamp(K('KeyD', 'ArrowRight') - K('KeyA', 'ArrowLeft') + touch.x, -1, 1), y: clamp(K('KeyW', 'ArrowUp') - K('KeyS', 'ArrowDown') + touch.y, -1, 1), q: clamp(K('KeyE') - K('KeyQ') + touch.q, -1, 1) }; }

/* ---------- камера ---------- */
const cam = { off: 0, pitch: .44, dist: 10.5, idle: 9, tgt: new THREE.Vector3(), yaw: 0, lift: 0, init: false, orb: 0 }; { const ptr = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture?.(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); snd.start(); document.activeElement?.blur?.(); });
  canvas.addEventListener('pointermove', e => { const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; if (ptr.size === 2) { const a = [...ptr.values()], d = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]); if (pinch) cam.dist = clamp(cam.dist * pinch / d, 5, 26); pinch = d; return; } cam.off -= dx * .0052; cam.pitch = clamp(cam.pitch + dy * .0042, .10, 1.35); cam.idle = 0; });
  const up = e => { ptr.delete(e.pointerId); pinch = 0; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(e.deltaY * .0011), 5, 26); }, { passive: false }); canvas.addEventListener('contextmenu', e => e.preventDefault()); }
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), vT = new THREE.Vector3(), vP = new THREE.Vector3();
function hidden(t, p) { for (let i = 3; i <= 14; i++) { const s = i / 14, x = lerp(t.x, p.x, s), y = lerp(t.y, p.y, s), z = lerp(t.z, p.z, s); for (const b of site.big) { const dx = x - b.x, dz = z - b.z, c = Math.cos(b.yaw), q = Math.sin(b.yaw); if (y < b.H + 1 && Math.abs(dx * c - dz * q) < b.hx + 1.5 && Math.abs(dx * q + dz * c) < b.hz + 1.9) return true; } for (const e of site.trees) { const hh = y - (e.y || 0); if (e.R && hh > 0 && hh < e.H && Math.hypot(x - e.x, z - e.z) < e.R * (1 - hh / e.H) + .3) return true; } } return false; }
function updCam(dt) {
  if (st.mode === 'menu') { cam.orb += dt * .045; const a = cam.orb; camera.position.set(Math.sin(a) * 27, 12.5 + Math.sin(a * .7) * 1.5, Math.cos(a) * 11.5); camera.lookAt(Math.sin(a) * -4, -1.5, Math.cos(a) * -3); return; }
  const back = hero.hoe?.on ? Math.PI : 0; cam.idle += dt; if (cam.idle > 2.5 && Math.abs(hero.v) > .6 && !back) cam.off = wrap(cam.off) * Math.exp(-dt * 1.4); const big = hero.s.len > 7 ? 1.18 : hero.s.len < 4 ? .8 : 1;
  if (back) { const [x, z] = hero.loc(0, -4.4); vT.set(x, hero.y + .6, z); } else vT.set(hero.x, hero.y + 1.25, hero.z); let yaw = hero.yaw + Math.PI + back + cam.off, pitch = back ? Math.max(cam.pitch, .86) : cam.pitch, dist = cam.dist * big; if (st.cam === 1) { yaw = cam.off; pitch = .92; dist = cam.dist * 2.3; } if (st.cam === 2) { yaw = cam.off; pitch = 1.5; dist = 48 * Math.max(1, 1.9 / camera.aspect); vT.set(0, 0, 0); }
  const k = cam.init ? 1 - Math.exp(-dt * 4.2) : 1; cam.yaw += wrap(yaw - cam.yaw) * k; if (!cam.init) cam.tgt.copy(vT); cam.tgt.lerp(vT, cam.init ? 1 - Math.exp(-dt * 9) : 1); cam.init = true;
  const at = (l) => { const pp = Math.min(pitch + l, 1.45), c = Math.cos(pp); return vP.set(cam.tgt.x + Math.sin(cam.yaw) * c * dist, cam.tgt.y + Math.sin(pp) * dist, cam.tgt.z + Math.cos(cam.yaw) * c * dist); }; let l = 0; if (st.cam !== 2) while (l < 1.1 && hidden(cam.tgt, at(l))) l += .08; cam.lift = lerp(cam.lift, l, 1 - Math.exp(-dt * (l > cam.lift ? 6 : 1.6))); at(cam.lift); vP.y = Math.max(vP.y, ground(vP.x, vP.z) + sim.sample(vP.x, vP.z).h + .6);
  shake *= Math.exp(-dt * 5); camera.position.copy(vP); camera.position.y += Math.sin(G.uTime.value * 60) * shake * .05; camera.lookAt(cam.tgt.x, cam.tgt.y - (st.cam ? 0 : .1), cam.tgt.z);
}

/* ---------- постобработка ---------- */
let rtMain, bloom; const post = passMat(`uniform sampler2D t; uniform vec2 px; uniform float ex,tm; out vec4 o;
  vec3 aces(vec3 x){ const mat3 a=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777); const mat3 b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x=a*x; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081); return clamp(b*x,0.,1.); }
  float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  void main(){ vec2 u=gl_FragCoord.xy*px; vec2 c=u-.5; vec3 k=texture(t,u).rgb;
    k*=ex*(1.-dot(c,c)*.34); k=aces(k*1.02); k=mix(vec3(dot(k,vec3(.2126,.7152,.0722))),k,1.07); k=mix(k,k*k*(3.-2.*k),.12);
    k=mix(k*12.92,1.055*pow(max(k,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,k)); k+=(h(gl_FragCoord.xy+tm*61.)-.5)*.012; o=vec4(k,1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, ex: { value: 1 }, tm: { value: 0 } });
function resize() { const w = innerWidth, h = innerHeight, q = QUAL[qual], d = Q.has('dpr') ? +Q.get('dpr') : Math.min(devicePixelRatio || 1, q.dpr) * scale; renderer.setPixelRatio(d); renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h > 2 ? 40 : w < h ? 62 : 46; camera.updateProjectionMatrix(); const W = Math.max(2, Math.floor(w * d)), H = Math.max(2, Math.floor(h * d)); rtMain?.dispose(); rtMain = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: q.msaa, depthBuffer: true }); if (!bloom) bloom = new UnrealBloomPass(new THREE.Vector2(W, H), .2, .6, 1.1); bloom.setSize(W, H); post.uniforms.px.value.set(1 / W, 1 / H); flakes.u.uPx.value = 2 * Math.tan(camera.fov * Math.PI / 360) / H; } addEventListener('resize', resize);
function setQual(l) { if (l === qual) return; qual = l; const q = QUAL[l]; scale = 1; if (sim.res !== q.sim) { sim.resize(q.sim); for (const m of M2) { m.uniforms.sMap.value = sim.map.textures[0]; m.uniforms.sNrm.value = sim.map.textures[1]; } } snowMesh.geometry.dispose(); snowMesh.geometry = snowGeometry(q.seg); sunL.shadow.mapSize.set(q.shadow, q.shadow); sunL.shadow.map?.dispose(); sunL.shadow.map = null; resize(); ui.sync(); }

/* ---------- цикл ---------- */
let blow = 0, was = false, tBlk = 0; const f3 = new THREE.Vector3();
function step(dt) {
  G.uTime.value += dt; const inp = input(), play = st.mode === 'play'; if (play) st.time += dt;
  for (const m of fleet) m.update(dt, inp, m === hero && st.mode !== 'menu'); truck.update(dt, fleet); fx.update(dt); applyLight(dt);
  tBlk = truck.blocked ? tBlk + dt : 0; if (tBlk > 2.5) { tBlk = -12; ui.toast('Самосвалу перекрыли дорогу. Отгоните машину.'); }
  const wv = wind.speed; G.uDrift.value = clamp((wv - 6) / 9, 0, 1); G.uDriftOff.value.addScaledVector(sim.p.wind, dt * .55);
  /* шины и гусеницы поднимают пыль */ if (play && Math.abs(hero.v) > 1.5 && Math.random() < dt * Math.abs(hero.v) * 1.6) { const s = Math.random() > .5 ? 1 : -1, [x, z] = hero.loc(s * hero.s.wid * .4, -hero.s.len * .35), h = sim.sample(x, z).h; if (h > .02) fx.puff(x, ground(x, z) + .15, z, -Math.sin(hero.yaw) * hero.v * .12, .35, -Math.cos(hero.yaw) * hero.v * .12, .25 + Math.random() * .3, 1.2, .2); }
  const bodies = [...(st.mode === 'menu' ? [] : hero.bodies()), ...truck.bodies(), ...fx.zones]; sim.step(dt, bodies, scene); for (const m of M2) { m.uniforms.uOuterH.value = sim.outer.h; m.uniforms.uOuterD.value = sim.outer.h > 1e-4 ? sim.outer.m / sim.outer.h : .1; m.uniforms.uZoneA.value = lerp(m.uniforms.uZoneA.value, st.zone && st.mode !== 'menu' && !st.view ? .22 + .78 * clamp((st.pct - .6) / .25, 0, 1) : 0, .08); }
  if (sim.fresh) { sim.fresh = false; count(); const r = ready(); if (r && !was && play) { snd.cash(); ui.toast(def.ice ? 'Лёд готов. Можно сдавать объект.' : 'Норма выполнена. Можно сдавать объект или дочистить до 100 %.'); } was = r; }
  for (const c of site.cars) if (c.alarm > 0) c.alarm -= dt;
  /* фары, маячок, тени под машинами */ const s = Math.sin(hero.yaw), c = Math.cos(hero.yaw), hl = st.mode === 'menu' ? 0 : T0.hl; G.uSpotP.value.set(hero.x + s * hero.s.hl[1], hero.y + hero.s.hl[0], hero.z + c * hero.s.hl[1]); G.uSpotD.value.copy(f3.set(s, -.24, c).normalize()); G.uSpotC.value.setRGB(hl, hl * .93, hl * .80); const fl = Math.pow(Math.max(0, Math.sin(G.uTime.value * 6.5)), 6), bk = (T0.hl ? 9 : 2.2) * fl * (st.mode === 'menu' ? 0 : 1); G.uBeaP.value.set(hero.x - s * .3, hero.y + 3.1, hero.z - c * .3); G.uBeaC.value.setRGB(bk, bk * .45, bk * .05); mats().beacon.emissiveIntensity = .4 + fl * 9;
  G.uVeh.value.set(hero.x, hero.z, c, s); G.uVehS.value.set(hero.s.wid / 2, hero.s.len / 2, .62); G.uTrk.value.set(truck.x, truck.z, Math.cos(truck.yaw), Math.sin(truck.yaw)); G.uTrkS.value.set(1.25, 3.4, .62);
  aim.visible = play && !!hero.s.rotor && hero.isDown; if (aim.visible) { const a = hero.yaw + hero.chute, [x, z] = hero.loc(0, 2.27), R = 7.4; aim.position.set(x + Math.sin(a) * R, ground(x, z) + sim.sample(x + Math.sin(a) * R, z + Math.cos(a) * R).h + .06, z + Math.cos(a) * R); }
  updCam(dt); flakes.update(dt, camera); snd.wind(wv, G.uTime.value); const v = Math.abs(hero.v), bl = hero.blades; snd.engine(hero.s.rpm, clamp(v / hero.s.vmax + Math.abs(hero.w) * .3, 0, 1), clamp(hero.bog || 0, 0, 1), bl && hero.frontT >= 0 && (hero.isDown || hero.lift < .12) ? clamp(v / 2.5, 0, 1) : 0, hero.s.rotor && hero.isDown ? .5 + clamp(hero.flow * 3, 0, .5) : 0, play, hero.v < -.2, dt);
}
function draw() { renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(rtMain); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, camera); const ac = renderer.autoClear; renderer.autoClear = false; bloom.render(renderer, null, rtMain, 0, false); renderer.autoClear = ac; post.uniforms.t.value = rtMain.texture; post.uniforms.ex.value = T0.exp; post.uniforms.tm.value = G.uTime.value % 7; pass(renderer, post, null); }
const api = { st, sim, fx, cam, snd, scene, camera: () => { st.cam = (st.cam + 1) % 3; cam.off = 0; ui.toast(['Камера за машиной', 'Камера сверху сбоку', 'Весь объект сверху'][st.cam]); }, zone: () => { st.zone ^= 1; ui.sync(); }, heat: () => { st.view = (st.view + 1) % 3; view(); ui.toast(['Обычный вид', 'Толщина снега: синий тонкий, красный толстый', 'Плотность снега: синий рыхлый, красный утрамбованный'][st.view]); }, touch, act, pick, load, finish, pause, ready, step, draw, store, QUAL, LEVELS, SPEC, ICE, hud: () => { ui.hud(); ui.hud(); }, get qual() { return qual; }, setQual, get hero() { return hero; }, get fleet() { return fleet; }, get truck() { return truck; }, get site() { return site; }, get def() { return def; }, set auto(v) { auto = v; }, menu() { snd.engine(40, 0, 0, 0, 0, false, false, 0); load(def.id, 'menu'); } };
const ui = buildUI(api); window.__g = api; resize(); load(Q.get('level') || 'yard', 'menu'); document.getElementById('load').remove();
let last = null, acc = 0, cnt = 0, warm = 0, uiT = 0;
function loop(now) {
  requestAnimationFrame(loop); const raw = last === null ? 1 / 60 : Math.max(0, (now - last) / 1000); last = now; if (st.mode === 'pause') return; const dt = clamp(raw, 1 / 1000, 1 / 20); step(dt); draw(); uiT += raw; if (uiT > .15) { ui.hud(); uiT = 0; }
  if (raw < .5) { acc += raw; cnt++; } warm += raw; if (acc > 2.5) { const fps = cnt / acc; acc = cnt = 0; if (warm > 5) { if (fps < 40 && scale > .62 && !Q.has('dpr')) { scale *= .85; resize(); } else if (fps < 26 && qual !== 'low' && !st.userQ) setQual(qual === 'high' ? 'mid' : 'low'); } ui.fps(fps); }
}
if (!TEST) requestAnimationFrame(loop);
