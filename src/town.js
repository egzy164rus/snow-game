/* Город целиком: планировка, рельеф, улицы, кварталы между объектами, маршруты.
   Проспект вдоль x и две поперечные улицы на x = ±46; объекты и база стоят в кварталах и соединены съездами. */
import * as THREE from 'three';
import { G, HX, HZ, CX, CZ, LX, LZ, clamp, smooth, setGround, ground, rng } from './common.js';
import { Earth } from './earth.js';
import { Site, LEVELS, buildSite, res, std, asphalt, curb, rink } from './level.js';
import { BASE } from './base.js';

export const ALL = [...LEVELS, BASE], VX = 46.08, SW = 7.1, WALK = 10.5; // поперечные улицы, полширины проезжей части, край тротуара
/* сквер: летний участок для земляных заявок. Вне ALL, поэтому не входит в снежную систему и сохранение снега.
   Объекты сквера уже стоят в квартале BLOCKS('park'); здесь только участок, ворота и место для техники. */
export const PARK = { id: 'park', o: [0, 62], hx: 34, hz: 33, gate: [[[30, 0], [40.5, 0]]], name: 'Сквер', kind: 'Городской сквер', brief: 'Летом здесь копают под трубы, кабель и грядки. Зимой сквер не расчищаем.', fleet: ['backhoe'], spawn: { backhoe: [26, 0, Math.PI * .5] }, truck: [24, -6, Math.PI * .5], zone: () => false, ground: () => 0, build: () => { }, paint: (x) => { x.fillStyle = '#3f7a4a'; x.fillRect(-LX / 2, -LZ / 2, LX, LZ); } };
const MW = 1280, MH = 896, HALF = [CX / 2, CZ / 2];
const by = Object.fromEntries([...ALL, PARK].map(d => [d.id, d]));
/* съезды с улиц на объекты: [x0, x1, z0, z1] */
export const DRIVES = [
  [-40, -30.6, -77.88, -71.68], [30.6, 40, -77.88, -71.68], [-40, -30.6, -58.28, -52.28], [30.6, 40, -58.28, -52.28],
  [-69.2, -40, -71.4, -63.0], [40, 69.2, -71.4, -63.0], [-69.2, -40, 54.2, 63.0], [40, 118, 54.4, 60.8], [111.8, 118, 40, 80],
  [52, 74, -94, -86], [74, 122, -100, -80],
];
/* снежный полигон: сюда игрок сам привозит снег прицепом. Снег остаётся лежать горами */
export const DUMP = { id: 'dump', o: [98, -90], hx: 24, hz: 10, gate: [[[-26, 0], [-51.92, 0]]], name: 'Снежный полигон' };
export const onDump = (x, z, m = 0) => Math.abs(x - DUMP.o[0]) < DUMP.hx + m && Math.abs(z - DUMP.o[1]) < DUMP.hz + m;
const flat = [...DRIVES, ...['rink', 'pitch', 'base'].map(k => { const [x, z] = by[k].o; return [x - HX, x + HX, z - HZ, z + HZ]; })];
const camber = a => .05 * smooth(2, 7, a);
function groundAt(x, z) {
  x = clamp(x, -HALF[0], HALF[0]); z = clamp(z, -HALF[1], HALF[1]);
  if (Math.abs(x) <= HX && Math.abs(z - by.yard.o[1]) <= HZ) return by.yard.ground(x, z - by.yard.o[1]);
  const a = Math.abs(z), b = Math.abs(Math.abs(x) - VX), inH = a < SW + .1, inV = b < SW + .1; let d = Math.max(SW - a, SW - b);
  if (d < .1) for (const f of flat) { const q = Math.min(x - f[0], f[1] - x, z - f[2], f[3] - z); if (q > d) d = q; if (d > .1) break; }
  return .14 * (1 - curb(d)) - (inH && inV ? Math.min(camber(a), camber(b)) : inH ? camber(a) : inV ? camber(b) : 0) * curb(d);
}
export const onStreet = (x, z, m = 0) => Math.abs(z) < SW + m || Math.abs(Math.abs(x) - VX) < SW + m;
const onDrive = (x, z, m = 0) => DRIVES.some(f => x > f[0] - m && x < f[1] + m && z > f[2] - m && z < f[3] + m);
export const siteAt = (x, z, m = 0) => [...ALL, PARK].find(d => Math.abs(x - d.o[0]) < HX + m && Math.abs(z - d.o[1]) < HZ + m) || null;

/* ---------- кварталы между объектами ---------- */
const lampRow = (s, L) => { for (const [x, z, y] of L) s.lamp(x - s.o[0], z - s.o[1], y, 7, 2); };
const street = (id, o, hx, hz, build) => ({ id, o, hx, hz, build });
const CARC = [0x8b1f1a, 0xc9cdd1, 0x1f3f6b, 0x2c2e31, 0x3c5a48, 0xb9b3a4, 0x9a5a1c, 0x5b6770];
const vStreet = (id, sx, z0, z1, cars) => street(id, [sx * VX, (z0 + z1) / 2], WALK, Math.abs(z1 - z0) / 2, s => {
  const zc = s.o[1]; for (let i = 0, n = Math.floor((z1 - z0) / 21); i < n; i++) { const z = z0 + 10 + i * 21 - zc, e = i % 2 ? 1 : -1; if (!onDrive(s.o[0] + e * 8, z + zc, 1.5)) s.lamp(e * 7.75, z, e > 0 ? -Math.PI / 2 : Math.PI / 2, 7, 2); }
  cars.forEach(([e, z, c, v], i) => s.car(e * 5.95, z - zc, e > 0 ? Math.PI : 0, CARC[c], !!v)); s.sign(7.7, (z0 < 0 ? z1 - 5 : z0 + 5) - zc, 'limit', z0 < 0 ? 0 : Math.PI);
  const t = []; for (let i = 0, n = Math.floor((z1 - z0) / 9); i < n; i++) t.push([(i % 2 ? 1 : -1) * 12.2, z0 + 6 + i * 9 - zc, 6 + (i * 7 % 5) * .5]); s.bare(t.filter((_, i) => i % 3 !== 1));
});
const hStreet = (id, x0, x1, cars, bl) => street(id, [(x0 + x1) / 2, 0], (x1 - x0) / 2, WALK, s => {
  const xc = s.o[0]; for (let i = 0; x0 + 9 + i * 19 < x1 - 4; i++) { const e = i % 2 ? 1 : -1; s.lamp(x0 + 9 + i * 19 - xc, e * 7.75, e > 0 ? Math.PI : 0, 7, 2); } cars.forEach(([x, e, c, v]) => s.car(x - xc, e * 5.92, e > 0 ? Math.PI / 2 : -Math.PI / 2, CARC[c], !!v));
  bl.forEach(([x, z, w, f, k]) => s.building(x - xc, z, w, 10, f, z < 0 ? 0 : Math.PI, k)); s.bare(Array.from({ length: 5 }, (_, i) => [x0 + 14 + i * 17 - xc, (i % 2 ? 1 : -1) * 12.3, 6.5 + i % 3 * .6]));
});
export const BLOCKS = [
  hStreet('hw', -HALF[0], -VX - SW, [[-70, 1, 2, 0], [-88, -1, 4, 1], [-121, 1, 0, 0], [-132, -1, 5, 0]], []),
  hStreet('he', VX + SW, HALF[0], [[67, -1, 1, 1], [84, 1, 3, 0], [101, -1, 6, 0], [126, 1, 7, 1]], [[78, 22, 32, 9, 0], [120, 22, 38.4, 5, 1]]),
  vStreet('vwn', -1, -HALF[1], -SW, [[-1, -28, 3], [1, -44, 1, 1], [1, -96, 6]]), vStreet('vws', -1, SW, HALF[1], [[1, 26, 0], [-1, 38, 5, 1], [1, 84, 2]]),
  vStreet('ven', 1, -HALF[1], -SW, [[1, -26, 2, 1], [-1, -40, 4], [-1, -92, 1]]), vStreet('ves', 1, SW, HALF[1], [[-1, 30, 7], [1, 41, 6, 1], [-1, 88, 3]]),
  /* сквер */ street('park', [0, 62], 34, 33, s => {
    const r = res(); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + .5, x = Math.cos(a) * 9, z = Math.sin(a) * 9; s.box(1.8, .07, .45, x, .59, z, r.mWood, -a + Math.PI / 2); for (const q of [-1, 1]) s.box(.4, .45, .08, x - Math.sin(a) * q * .7, .36, z + Math.cos(a) * q * .7, r.metal, -a + Math.PI / 2); s.cap(1.75, .42, x, .75, z, .2, -a + Math.PI / 2); s.solid(x, z, 1.9, .7, -a + Math.PI / 2, .5, { name: 'скамейку' }); }
    /* памятник */ s.box(3.4, .5, 3.4, 0, .35, 0, r.conc); s.box(2.2, 1.6, 2.2, 0, 1.35, 0, r.conc); const c = new THREE.Mesh(new THREE.CylinderGeometry(.5, .7, 6, 6), r.metal); c.position.set(0, 5, 0); s.add(c, true, true); const st = new THREE.Mesh(new THREE.OctahedronGeometry(.9), r.yel); st.position.set(0, 8.6, 0); s.add(st, true, true); s.cap(3.3, 3.3, 0, .6, 0, .2); s.solid(0, 0, 3.5, 3.5, 0, 1.5, { name: 'памятник' });
    s.lamp(-13, -13, Math.PI / 4, 4.6, .6); s.lamp(13, -13, -Math.PI / 4, 4.6, .6); s.lamp(-13, 13, Math.PI * .75, 4.6, .6); s.lamp(13, 13, -Math.PI * .75, 4.6, .6);
    const R = rng(44), f = [], b = []; for (let i = 0; i < 54; i++) { const x = (R() - .5) * 64, z = (R() - .5) * 62, d = Math.hypot(x, z); if (d < 13.5 || Math.abs(Math.abs(x) - Math.abs(z) * .52) < 2.4 || Math.abs(x) < 2.6 || Math.abs(z) < 2.6) continue; (i % 3 ? f : b).push([x, z, 5.5 + R() * 5.5]); } s.spruces(f.slice(0, 22)); s.bare(b.slice(0, 11));
  }),
  /* жилой квартал */ street('homes', [100, 60], 46, 33, s => {
    s.building(-20, -14, 38.4, 10, 5, 0, 1); s.building(-20, 12, 38.4, 10, 9, Math.PI, 0); s.building(36, -2, 41.6, 10, 9, -Math.PI / 2, 2); s.building(2, 34, 44.8, 10, 5, Math.PI, 1);
    [[21.6, -14, 0, 0, 1], [21.6, -8.5, 0, 3], [21.6, 13, Math.PI, 5], [9.4, 14, 0, 1, 1]].forEach(([x, z, y, c, v]) => s.car(x, z, y, CARC[c], !!v)); s.lamp(10, 2.6, Math.PI, 7, 1.6); s.lamp(-22, 2.6, Math.PI, 7, 1.6); s.lamp(22.2, 6, -Math.PI / 2, 7, 1.6);
    s.spruces([[-38, 4, 7], [5, -18, 8], [26, 18, 7], [28, -24, 9], [-6, 22, 8], [-30, 24, 9], [44, 24, 10], [-40, -6, 6]]); s.bare([[-30, 3.2, 7], [-12, 3.4, 7.6], [24, -18, 8], [-14, 24, 8]]);
  }),
  /* снежный полигон: весы, будка, бетонное ограждение, щит */ street('dump', DUMP.o, DUMP.hx, DUMP.hz, s => {
    const r = res(), dk = std(0x2b2f34, .6, .1), W = (x, z, w, d) => { s.box(w, .75, d, x, .375, z, r.conc, 0, .05); s.solid(x, z, w, d, 0, .75, { name: 'бетонный блок' }); };
    for (let i = 0; i < 8; i++) for (const e of [-1, 1]) if (!(e > 0 && i === 0)) W(-20.9 + i * 6, e * 10.2, 5.8, .55); for (let i = 0; i < 3; i++) W(24.2, -6.7 + i * 6.7, .55, 6.4);
    /* весы и будка приёмщика */ s.box(9.5, .05, 3.4, -17, .025, 0, dk, 0, 0); for (const e of [-1, 1]) s.box(9.5, .10, .12, -17, .06, e * 1.75, r.yel, 0, 0); s.box(3, 2.6, 2.4, -20.6, 1.3, 8.2, std(0xe0dccf, .7), 0); s.box(3.3, .14, 2.7, -20.6, 2.68, 8.2, dk, 0); s.box(1.7, .9, .05, -20.6, 1.65, 6.98, std(0x18242c, .1, .4), 0, 0); s.cap(3.2, 2.6, -20.6, 2.75, 8.2, .26); s.solid(-20.6, 8.2, 3, 2.4, 0, 2.6, { name: 'будку приёмщика' });
    /* щит у въезда */ const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; s.board = new THREE.CanvasTexture(cv); s.board.colorSpace = THREE.SRGBColorSpace; const f = new THREE.Mesh(new THREE.BoxGeometry(.08, 1.5, 3), [dk, new THREE.MeshStandardMaterial({ map: s.board, roughness: .5, emissive: 0xffffff, emissiveMap: s.board, emissiveIntensity: .12 }), dk, dk, dk, dk]); f.position.set(-24.6, 2.75, -7.6); s.add(f); for (const e of [-1, 1]) s.box(.12, 3.4, .12, -24.6, 1.7, -7.6 + e * 1.3, r.metal, 0, 0); s.solid(-24.6, -7.6, .3, 2.9, 0, 3, { name: 'щит' });
    s.lamp(-8, 9.4, Math.PI, 7, 1.6); s.lamp(14, 9.4, Math.PI, 7, 1.6); s.lamp(4, -9.4, 0, 7, 1.6);
  }),
  /* лесная полоса по краям города */ street('belt', [0, 0], HALF[0], HALF[1], s => { const R = rng(91), L = []; for (let i = 0; i < 74; i++) { const t = i / 74 * 4, k = Math.floor(t), u = (t - k) * 2 - 1, e = R() * 5 + 1.6, x = k % 2 ? (k === 1 ? 1 : -1) * (HALF[0] - e) : u * HALF[0], z = k % 2 ? u * HALF[1] : (k ? 1 : -1) * (HALF[1] - e); L.push([x, z, 8 + R() * 6]); } s.only = 1; s.spruces(L); }),
];

/* ===================== Город ===================== */
export class Town {
  constructor(renderer, low) {
    this.r = renderer; setGround((x, z) => groundAt(x, z) + (this.earth ? this.earth.at(x, z) : 0)); this.group = new THREE.Group(); this.sites = {}; this.parts = []; this.solids = []; this.circles = []; this.big = []; this.cars = []; this.lamps = []; this.lampMeshes = []; this.R = low ? 42 : 62;
    for (const d of ALL) { const s = buildSite(d); s.id = d.id; this.sites[d.id] = s; this.parts.push(s); }
    { const s = buildSite(PARK); s.id = PARK.id; this.sites[PARK.id] = s; } /* только участок: без parts, без снежной сетки */
    for (const b of BLOCKS) { const s = new Site(b.o, b.hx, b.hz); s.id = b.id; b.build(s); this.parts.push(s); }
    const bs = this.parts.flatMap(p => p.big), free = (x, z) => Math.abs(x) < HALF[0] - .6 && Math.abs(z) < HALF[1] - .6 && !onStreet(x, z, 4) && !onDrive(x, z, 1.6) && !siteAt(x, z, .5) && !bs.some(b => { const dx = x - b.x, dz = z - b.z, c = Math.cos(b.yaw), q = Math.sin(b.yaw); return Math.abs(dx * c - dz * q) < b.hx + 2 && Math.abs(dx * q + dz * c) < b.hz + 2; });
    for (const p of this.parts) { if (p.id === 'belt') { p.hx = p.hz = -1; } p.plant(p.id === 'park' || p.id === 'homes' || /^[hv]/.test(p.id) ? (x, z) => free(x, z) : free); if (p.id === 'belt') { p.hx = HALF[0]; p.hz = HALF[1]; } }
    this.em = new Set(); for (const p of this.parts) { if (p.id !== 'base') p.freeze(); this.group.add(p.group); this.group.updateMatrixWorld(); for (const k of ['solids', 'circles', 'big', 'cars', 'lamps', 'lampMeshes']) this[k].push(...p[k]); p.group.traverse(o => { if (o.material?.emissiveMap) this.em.add(o.material); }); }
    this._hash(); this._maps(low); this.slot = [0, 1, 2, 3].map(() => ({ l: null, w: 0 })); this.tL = 0; this.nearId = null;
  }
  /* препятствия по клеткам 10 м: машине не нужно перебирать весь город */
  _hash() { this.h = new Map(); const put = (o, r, k) => { for (let i = Math.floor((o.x - r) / 10); i <= Math.floor((o.x + r) / 10); i++) for (let j = Math.floor((o.z - r) / 10); j <= Math.floor((o.z + r) / 10); j++) { const q = i * 1000 + j; let c = this.h.get(q); if (!c) this.h.set(q, c = { s: [], c: [] }); c[k].push(o); } }; for (const o of this.solids) put(o, Math.hypot(o.hx, o.hz) + 2.5, 's'); for (const o of this.circles) put(o, o.r + 2.5, 'c'); this.none = { s: [], c: [] }; }
  at(x, z) { return this.h.get(Math.floor(x / 10) * 1000 + Math.floor(z / 10)) || this.none; }
  ice(x, z) { const o = by.rink.o; return Math.abs(x - o[0]) < HX && rink(x - o[0], z - o[1]) > -.1; }
  /* слой земли: если копали или насыпали, текстура рельефа обновляется; true — обновлялась */
  earthSync() { const t = G.uGT.value; if (!this.earth || !this.earth.box) return false; this.earth.syncTex(t.image.data, THREE.DataUtils.toHalfFloat); t.needsUpdate = true; return true; }
  _maps(low) {
    /* рельеф 12 см */ const W = 2560, H = 1792, d = new Uint16Array(W * H), B = new Float32Array(W * H), hf = THREE.DataUtils.toHalfFloat, h14 = hf(.14), k = CX / W; for (let j = 0; j < H; j++) { const z = (j + .5) * k - HALF[1]; for (let i = 0; i < W; i++) { const g = groundAt((i + .5) * k - HALF[0], z); d[j * W + i] = g === .14 ? h14 : hf(g); B[j * W + i] = g; } } const t = new THREE.DataTexture(d, W, H, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; G.uGT.value = t; this.earth = new Earth(B, CX, CZ);
    /* маска 24 см: зона, лёд, проезжая часть, дома */ const m = new Uint8Array(MW * MH * 4), c = this.cells = new Uint8Array(MW * MH), q = .24; for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const x = (i + .5) * q - HALF[0], z = (j + .5) * q - HALF[1]; if (onStreet(x, z)) { m[(j * MW + i) * 4 + 2] = 255; c[j * MW + i] = 3; } } for (const f of DRIVES) for (let j = Math.floor((f[2] + HALF[1]) / q); j < (f[3] + HALF[1]) / q; j++) for (let i = Math.floor((f[0] + HALF[0]) / q); i < (f[1] + HALF[0]) / q; i++) { m[(j * MW + i) * 4 + 2] = 255; c[j * MW + i] = 3; }
    for (const D of ALL) { const s = this.sites[D.id], i0 = Math.round((D.o[0] - HX + HALF[0]) / q), j0 = Math.round((D.o[1] - HZ + HALF[1]) / q); for (let j = 0; j < 128; j++) for (let i = 0; i < 256; i++) { const X = ((i + .5) / 256 - .5) * HX * 2, Z = ((j + .5) / 128 - .5) * HZ * 2, o = (j + j0) * MW + i + i0; m[o * 4] = D.zone(X, Z) ? 255 : 0; m[o * 4 + 1] = D.iceF?.(X, Z) ? 255 : 0; if (D.id !== 'road') m[o * 4 + 2] = 0; const v = s.cells[j * 256 + i]; if (v === 1) c[o] = 1; else if (v !== 2 && D.id !== 'road') c[o] = 0; } }
    for (const o of this.solids) { if (o.soft) continue; const co = Math.cos(o.yaw), si = Math.sin(o.yaw), r = Math.hypot(o.hx, o.hz) + .3; for (let j = Math.max(0, Math.floor((o.z - r + HALF[1]) / q)); j <= Math.min(MH - 1, (o.z + r + HALF[1]) / q); j++) for (let i = Math.max(0, Math.floor((o.x - r + HALF[0]) / q)); i <= Math.min(MW - 1, (o.x + r + HALF[0]) / q); i++) { const dx = (i + .5) * q - HALF[0] - o.x, dz = (j + .5) * q - HALF[1] - o.z; if (Math.abs(dx * co - dz * si) < o.hx + .06 && Math.abs(dx * si + dz * co) < o.hz + .06) { c[j * MW + i] = 2; if (o.big) m[(j * MW + i) * 4 + 3] = 255; } } }
    this.mask = new THREE.DataTexture(m, MW, MH); this.mask.minFilter = THREE.LinearMipmapLinearFilter; this.mask.magFilter = THREE.LinearFilter; this.mask.generateMipmaps = true; this.mask.needsUpdate = true;
    /* покрытие всего города, а у ближайшего объекта — подробная картинка поверх */ const cv = document.createElement('canvas'), w = low ? 2048 : 3072; cv.width = w; cv.height = Math.round(w * CZ / CX); const x = cv.getContext('2d'), s = w / CX, R = rng(5); x.setTransform(s, 0, 0, s, cv.width / 2, cv.height / 2); this._paint(x, R); for (const D of ALL) x.drawImage(this.sites[D.id].canvas, D.o[0] - HX, D.o[1] - HZ, HX * 2, HZ * 2);
    const T = c => { const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }; this.alb = T(cv); for (const D of ALL) this.sites[D.id].alb = T(this.sites[D.id].canvas); this.cv = cv;
  }
  _paint(x, R) {
    const X = HALF[0], Z = HALF[1]; x.fillStyle = '#4d4a2c'; x.fillRect(-X, -Z, X * 2, Z * 2); for (let i = 0; i < 26000; i++) { x.fillStyle = ['#5d5a34', '#3f4526', '#6b6440', '#3a3420'][Math.floor(R() * 4)]; const s = .15 + R() * .5; x.fillRect((R() - .5) * X * 2, (R() - .5) * Z * 2, s, s); }
    const walk = (a, b, w, d) => { x.fillStyle = '#6f7072'; x.fillRect(a, b, w, d); x.fillStyle = '#7d7f83'; for (let i = 0; i < Math.max(w, d); i += .8) w > d ? x.fillRect(a + i, b, .4, d) : x.fillRect(a, b + i, w, .4); }; for (const e of [-1, 1]) walk(-X, e > 0 ? 7.1 : -10.5, X * 2, 3.4); for (const v of [-VX, VX]) for (const e of [-1, 1]) walk(v + (e > 0 ? 7.1 : -10.5), -Z, 3.4, Z * 2);
    asphalt(x, -X, -7.1, X * 2, 14.2, '#343639'); for (const v of [-VX, VX]) asphalt(x, v - 7.1, -Z, 14.2, Z * 2, '#36383b'); for (const f of DRIVES) asphalt(x, f[0], f[2], f[1] - f[0], f[3] - f[2], '#3e4043'); for (let i = 0; i < 9000; i++) { const h = R() > .5, a = (R() - .5) * 14; x.fillStyle = R() > .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.09)'; const q = .15 + R() * .5; h ? x.fillRect((R() - .5) * X * 2, a, q, q) : x.fillRect((R() > .5 ? VX : -VX) + a, (R() - .5) * Z * 2, q, q); }
    /* разметка */ x.fillStyle = '#d9d9d2'; const cr = v => Math.abs(Math.abs(v) - VX) < 8; for (let i = -X; i < X; i += 1) if (!cr(i + .5)) { x.fillRect(i, -.19, 1, .13); x.fillRect(i, .07, 1, .13); if (Math.floor((i + X) / 3) % 2) { x.fillRect(i, -3.56, 1, .14); x.fillRect(i, 3.44, 1, .14); } } for (const v of [-VX, VX]) for (let j = -Z; j < Z; j += 1) if (Math.abs(j + .5) > 8) { x.fillRect(v - .07, j, .14, 1); }
    for (const v of [-VX, VX]) for (const e of [-1, 1]) for (let i = 0; i < 14; i++) { x.fillRect(v - 6.8 + i, e > 0 ? 8 : -11, .5, 3); x.fillRect(v + (e > 0 ? 8 : -11), -6.8 + i, 3, .5); }
    /* дорожки сквера */ x.strokeStyle = '#7b756b'; x.lineWidth = 3; x.beginPath(); for (const [a, b] of [[1, 0], [0, 1], [.46, .88], [-.46, .88]]) { x.moveTo(-a * 34, 62 - b * 32); x.lineTo(a * 34, 62 + b * 32); } x.stroke(); x.fillStyle = '#7b756b'; x.beginPath(); x.arc(0, 62, 12, 0, 7); x.fill();
  }
  dist(p, x, z) { return Math.hypot(Math.max(0, Math.abs(x - p.o[0]) - p.hx), Math.max(0, Math.abs(z - p.o[1]) - p.hz)); }
  /* мелочь дальних кварталов не рисуем, свет отдаём четырём ближайшим фонарям */
  stream(dt, cam, fx, fz, fog) {
    const R = this.R * clamp(1.15 - fog * 12, .5, 1.1); for (const p of this.parts) { if (p.only) { p.near.visible = false; if (p.lodFir) p.lodFir.visible = true; continue; } const d = this.dist(p, cam.x, cam.z), v = p.near.visible ? d < R + 4 : d < R; p.near.visible = v; if (p.lodFir) p.lodFir.visible = !v; if (p.lodSeat) for (const o of p.lodSeat) o.visible = v; }
    if ((this.tL -= dt) < 0) { this.tL = .3; for (const l of this.lamps) l.d = l.off ? 1e9 : (l.p.x - fx) ** 2 + (l.p.z - fz) ** 2; this.want = [...this.lamps].sort((a, b) => a.d - b.d).slice(0, 4).filter(l => l.d < 1e8); }
    this.slot.forEach((s, i) => { if (s.l && this.want.includes(s.l)) s.w = Math.min(1, s.w + dt * 1.6); else { s.w -= dt * 1.6; if (s.w <= 0 || !s.l) { s.w = 0; s.l = this.want.find(l => !this.slot.some(q => q.l === l)) || null; if (s.l) G.uLampPos.value[i].copy(s.l.p); else G.uLampPos.value[i].set(fx, 90, fz); } } G.uLampW.value[i] = s.w * s.w * (3 - 2 * s.w); });
    let n = null, b = 1e9; for (const D of ALL) { const d = this.dist(this.sites[D.id], fx, fz); if (d < b) { b = d; n = D.id; } } if (n !== this.nearId && (this.nearId === null || b + 3 < this.dist(this.sites[this.nearId], fx, fz))) { if (this.nearId) this.sites[this.nearId].alb.dispose(); this.nearId = n; return true; } return false;
  }
  snap() { this.slot.forEach(s => { s.l = null; s.w = 0; }); this.tL = 0; }
  /* путь внутри объекта в обход домов, бортов и столбов: сетка по 96 см, запас 1,4 м, лишние точки убираются */
  local(x, z, tx, tz, d) {
    const q = .96, W = 72, H = 40, ox = d.o[0] - W * q / 2, oz = d.o[1] - H * q / 2, N = W * H; let g = (this.nav ||= {})[d.id]; if (!g || g.t !== this.solids.filter(o => o.off).length) {
      g = this.nav[d.id] = new Float32Array(N); g.t = this.solids.filter(o => o.off).length; for (let k = 0; k < N; k++) { const X = ox + (k % W + .5) * q, Z = oz + (Math.floor(k / W) + .5) * q; let m = 9; const n = this.at(X, Z); for (const o of n.s) { if (o.off || o.soft) continue; const dx = X - o.x, dz = Z - o.z, c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0); m = Math.min(m, Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - o.hx), Math.max(0, Math.abs(dx * s + dz * c) - o.hz))); } for (const o of n.c) if (!o.off) m = Math.min(m, Math.hypot(X - o.x, Z - o.z) - o.r); g[k] = m < .5 ? 40 : m < 1.4 ? 12 : m < 2 ? 1.6 : 1; } }
    const id = (a, b) => clamp(Math.floor((b - oz) / q), 0, H - 1) * W + clamp(Math.floor((a - ox) / q), 0, W - 1), A = id(x, z), B = id(tx, tz), D = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), Q = [[0, A]]; D[A] = 0;
    while (Q.length) { let b = 0; for (let i = 1; i < Q.length; i++) if (Q[i][0] < Q[b][0]) b = i; const [, k] = Q[b]; Q[b] = Q[Q.length - 1]; Q.pop(); if (k === B) break; if (from[k] < -1) continue; const kx = k % W, kz = Math.floor(k / W); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = kx + i, Z = kz + j; if (!i && !j || X < 0 || Z < 0 || X >= W || Z >= H) continue; const n = Z * W + X, c = D[k] + Math.hypot(i, j) * (g[n] + g[k]) / 2; if (c < D[n] - 1e-4) { D[n] = c; from[n] = k; Q.push([c + Math.hypot(X - B % W, Z - Math.floor(B / W)), n]); } } }
    const P = [[tx, tz]]; for (let k = from[B]; k >= 0 && k !== A; k = from[k]) P.push([ox + (k % W + .5) * q, oz + (Math.floor(k / W) + .5) * q]); P.push([x, z]); P.reverse();
    const cost = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / .5)); let c = 0; for (let i = 0; i <= n; i++) c = Math.max(c, g[id(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)]); return c; };
    const out = [P[0]]; let i = 0; while (i < P.length - 1) { let j = P.length - 1; while (j > i + 1 && cost(P[i], P[j]) > 1.7) j--; out.push(P[j]); i = j; } return out;
  }
}

/* ---------- маршруты ---------- */
const OFF = 3.4, LN = 2.5; // самосвал едет между рядами, игрока ведём чуть ближе к осевой, подальше от припаркованных
/* ближайшая улица к точке: v — поперечная, h — проспект */
const snap = (x, z) => { const v = Math.sign(x || 1) * VX, dv = Math.abs(x - v), dh = Math.abs(z); return dh <= dv ? { x: clamp(x, -HALF[0], HALF[0]), z: 0, s: 'h' } : { x: v, z, s: 'v' + Math.sign(v) }; };
const link = (a, b) => { const p = [[a.x, a.z]]; if (a.s !== b.s) { if (a.s[0] === 'v') p.push([a.x, 0]); if (b.s[0] === 'v') p.push([b.x, 0]); } p.push([b.x, b.z]); return p; };
export const plen = p => { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; };
const gates = d => d.gate.map(g => g.map(([x, z]) => [x + d.o[0], z + d.o[1]]));
/* движение правостороннее: участки вдоль улиц сдвигаются с осевой вправо по ходу */
const lanes = P => { P = P.filter((p, i) => !i || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > .3); const sh = P.slice(1).map(([x, z], i) => { const [a, b] = P[i], dx = x - a, dz = z - b; return Math.abs(b) < .1 && Math.abs(z) < .1 ? [0, Math.sign(dx) * LN] : Math.abs(Math.abs(a) - VX) < .1 && Math.abs(x - a) < .1 ? [-Math.sign(dz) * LN, 0] : [0, 0]; }); return P.map(([x, z], i) => { if (!i) return [x, z]; const a = sh[i - 1], b = sh[i] || [0, 0]; return [x + (a[0] || b[0]), z + (a[1] || b[1])]; }); };
/* путь от точки до объекта по улицам и съездам */
export function route(x, z, d) {
  if (Math.abs(x - d.o[0]) < (d.hx || HX) && Math.abs(z - d.o[1]) < (d.hz || HZ)) return { p: [[x, z], d.o], l: 0, here: true }; const from = siteAt(x, z) || (onDump(x, z) ? DUMP : null), A = from && from !== by.road ? gates(from).map(g => ({ pre: [[x, z], ...g], n: snap(...g.at(-1)) })) : (() => { const f = DRIVES.find(f => x > f[0] - 2 && x < f[1] + 2 && z > f[2] - 2 && z < f[3] + 2), n = f && !onStreet(x, z) ? { x: Math.sign(x) * VX, z, s: 'v' + Math.sign(x) } : snap(x, z); return [{ pre: [[x, z]], n }]; })();
  const B = d.id === 'road' ? [{ post: [], n: { x: clamp(x, -HX + 2, HX - 2), z: 0, s: 'h' } }] : gates(d).map(g => ({ post: [...g].reverse(), n: snap(...g.at(-1)) })); let best = null; for (const a of A) for (const b of B) { const p = [...a.pre, ...link(a.n, b.n), ...b.post], l = plen(p); if (!best || l < best.l) best = { p, l }; } best.p = lanes(best.p); return best;
}
/* плавная траектория по ломаной: углы скругляются дугой */
export function smoothPath(pts, r = 6.5) { const P = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > .05), out = [P[0]]; for (let i = 1; i < P.length - 1; i++) { const a = P[i - 1], b = P[i], c = P[i + 1], l1 = Math.hypot(a[0] - b[0], a[1] - b[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(r, l1 / 2, l2 / 2), s = [b[0] + (a[0] - b[0]) / l1 * k, b[1] + (a[1] - b[1]) / l1 * k], e = [b[0] + (c[0] - b[0]) / l2 * k, b[1] + (c[1] - b[1]) / l2 * k]; for (let j = 0; j <= 8; j++) { const t = j / 8, u = 1 - t; out.push([s[0] * u * u + 2 * b[0] * u * t + e[0] * t * t, s[1] * u * u + 2 * b[1] * u * t + e[1] * t * t]); } } out.push(P.at(-1)); let l = 0; const q = out.map((p, i) => { if (i) l += Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]); return [p[0], p[1], l]; }); return { q, L: l, at(s) { const Q = this.q; if (s <= 0) { const a = Q[0], b = Q[1], k = s / (b[2] || 1); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; } let i = 1; while (i < Q.length - 1 && Q[i][2] < s) i++; const a = Q[i - 1], b = Q[i], k = (s - a[2]) / Math.max(1e-6, b[2] - a[2]); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; } }; }
/* рейс самосвала: выезд со двора на улицу и за город, обратно — по той же улице мимо съезда и задним ходом на место */
export function truckPath(d) {
  const [tx, tz, yaw] = d.truck, h = [tx + d.o[0], tz + d.o[1]], e = Math.sin(yaw), far0 = HALF[0] + 45, z1 = Math.sign(tz) * 1.9; if (d.id === 'road') return { loop: 1, out: smoothPath([h, [h[0] + e * 10, h[1]], [h[0] + e * 28, z1], [e * far0, z1]]), back: smoothPath([[-e * far0, z1], [h[0] - e * 28, z1], [h[0] - e * 10, h[1]], h]) };
  /* сначала прямо вдоль площадки до её края, потом съезд и улица */
  const g = gates(d)[0], J = g.at(-1), far = Math.sign(J[1]) || 1, vx = J[0], side = far > 0 ? 1 : -1, xo = vx - side * OFF, xi = vx + side * OFF, k = [d.o[0] + e * 26, h[1]], m = [d.o[0] + e * 35, J[1] + (h[1] - J[1]) * .35], end = far * (HALF[1] + 45);
  return { out: smoothPath([h, k, m, [xo, J[1]], [xo, end]]), arr: smoothPath([[xi, end], [xi, J[1] - far * 15]], 5), rev: smoothPath([h, k, m, [xi, J[1]], [xi, J[1] - far * 15]]) };
}
export { by as SITE, HALF, MW, MH };
