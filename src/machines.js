import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { capMaterial, patchStd } from './materials.js';
import { canvasTex, domeGeo } from './procgeo.js';

/* ================= Материалы техники ================= */
export const ENV = { value: null }; const envMats = [];
export function setEnv(t) { ENV.value = t; for (const m of envMats) { m.envMap = t; m.needsUpdate = true; } }
const std = (color, rough = .5, metal = 0, { snow = null, ...o } = {}) => { const m = patchStd(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: .55, ...o }), { snow }); m.envMap = ENV.value; envMats.push(m); return m; };
let M = null;
export function mats() {
  if (M) return M;
  const snow = { value: .07 }, hz = canvasTex(256, 64, (x, w, h) => { x.fillStyle = '#e9e4d8'; x.fillRect(0, 0, w, h); x.fillStyle = '#c8261c'; for (let i = -1; i < 5; i++) { x.beginPath(); x.moveTo(i * 64, h); x.lineTo(i * 64 + 32, h); x.lineTo(i * 64 + 64 + 32, 0); x.lineTo(i * 64 + 64, 0); x.fill(); } });
  const br = canvasTex(128, 64, (x, w, h) => { x.fillStyle = '#1b2a5c'; x.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { x.fillStyle = Math.random() > .5 ? '#3b56a8' : '#0e1738'; x.fillRect(Math.random() * w, Math.random() * h, 1.5, 6 + Math.random() * 10); } });
  return M = {
    yellow: std(0xe8a012, .38, .1, { snow }), orange: std(0xdb5512, .38, .1, { snow }), red: std(0xb82a1c, .36, .1, { snow }), white: std(0xd9dde0, .4, .05, { snow }), blue: std(0x24549a, .36, .1, { snow }),
    dark: std(0x23262a, .7, .2), black: std(0x121314, .85), steel: std(0x7d8286, .42, .75), worn: std(0x9aa0a4, .30, .9), rubber: std(0x17181a, .92), glass: std(0x10181f, .06, .3, { envMapIntensity: 1.3 }),
    rim: std(0xc9ccce, .45, .5), hazard: std(0xffffff, .5, 0, { map: hz }), brush: std(0xffffff, .95, 0, { map: br }), grille: std(0x1a1c1e, .6, .4), seat: std(0x2a2422, .9), vest: std(0xe06a10, .8), skin: std(0xc98f72, .7), hat: std(0x26303c, .9),
    head: std(0xfff6e0, .2, 0, { emissive: 0xfff0cc, emissiveIntensity: 1.2 }), tail: std(0x7a0d08, .3, 0, { emissive: 0xff1c08, emissiveIntensity: .35 }), beacon: std(0xff8a10, .25, 0, { emissive: 0xff7a00, emissiveIntensity: .4 }),
  };
}
/* ---------- помощники ---------- */
const rb = (w, h, d, r = .05) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
function add(p, g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; p.add(o); return o; }
const cyl = (r, h, s = 16, r2 = r) => new THREE.CylinderGeometry(r2, r, h, s);
const cylX = (r, h, s = 20, r2 = r) => cyl(r, h, s, r2).rotateZ(Math.PI / 2);
const G3 = () => new THREE.Group();
function extrudeX(pts, w, bevel = .02) { // профиль [z,y] → выдавливание по x
  const s = new THREE.Shape(); pts.forEach(([z, y], i) => i ? s.lineTo(z, y) : s.moveTo(z, y));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -(w - bevel * 2) / 2); g.rotateY(-Math.PI / 2); return g; // z профиля → +z мира
}
function wheel(R, W, lug = true) {
  const g = G3(), m = mats(), pr = [[R * .55, -W / 2], [R * .86, -W / 2], [R * .97, -W * .40], [R, -W * .22], [R, W * .22], [R * .97, W * .40], [R * .86, W / 2], [R * .55, W / 2]].map(p => new THREE.Vector2(p[0], p[1]));
  const parts = [new THREE.LatheGeometry(pr, 30).rotateZ(Math.PI / 2).toNonIndexed()];
  if (lug) { const n = Math.round(R * 34); for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const b = new THREE.BoxGeometry(W * .5, .05, .07).toNonIndexed(); b.rotateY(s * .55); b.translate(s * W * .24, R + .012, 0); b.rotateX((i + (s > 0 ? .5 : 0)) / n * 6.2832); parts.push(b); } }
  parts.forEach(p => p.deleteAttribute('uv')); add(g, mergeGeometries(parts), m.rubber);
  add(g, cylX(R * .56, W * .8, 24), m.dark); for (const s of [-1, 1]) { add(g, cylX(R * .50, .05, 24), m.rim, s * W * .42); add(g, cylX(R * .20, .09, 14), m.dark, s * W * .45); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; add(g, cylX(.022, .07, 6), m.steel, s * W * .46, Math.cos(a) * R * .33, Math.sin(a) * R * .33); } }
  return g;
}
/* гусеница: башмаки бегут по овалу */
function track(len, R, W) {
  const g = G3(), m = mats(), per = 2 * len + 2 * Math.PI * R, n = Math.round(per / .17), im = new THREE.InstancedMesh(mergeGeometries([new THREE.BoxGeometry(W, .035, .155), new THREE.BoxGeometry(W * .98, .06, .03).translate(0, .04, 0)]), m.rubber, n); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; g.add(im);
  for (const [z, r] of [[len / 2, R * .86], [-len / 2, R * .86]]) add(g, cylX(r, W * .55, 22), m.steel, 0, 0, z); const k = Math.floor(len / .42); for (let i = 1; i < k; i++) add(g, cylX(R * .36, W * .6, 14), m.dark, 0, -R * .58, -len / 2 + i * len / k); add(g, rb(W * .45, R * .9, len * .92, .05), m.dark, 0, .02, 0);
  const o = new THREE.Object3D(); g.userData.roll = (s) => { for (let i = 0; i < n; i++) { let t = ((i / n * per + s) % per + per) % per, y, z, a; if (t < len) { z = len / 2 - t; y = -R; a = Math.PI; } else if (t < len + Math.PI * R) { const q = (t - len) / R; z = -len / 2 - Math.sin(q) * R; y = -Math.cos(q) * R; a = Math.PI + q; } else if (t < 2 * len + Math.PI * R) { z = -len / 2 + (t - len - Math.PI * R); y = R; a = 0; } else { const q = (t - 2 * len - Math.PI * R) / R; z = len / 2 + Math.sin(q) * R; y = Math.cos(q) * R; a = q; } o.position.set(0, y, z); o.rotation.set(a, 0, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); } im.instanceMatrix.needsUpdate = true; }; g.userData.roll(0); return g;
}
/* изогнутый отвал шириной w: рабочая сторона смотрит вперёд */
function bladeGeo(w, h, curve = .28) { const f = [], b = [], n = 8; for (let i = 0; i <= n; i++) { const t = i / n, y = t * h, z = -Math.sin(t * Math.PI) * curve * .6 + (t > .7 ? (t - .7) * .5 : 0) + (1 - t) * .10; f.push([z, y]); b.unshift([z - .06, y]); } return extrudeX([...f, ...b], w, .008); }
function bucketGeo(w, h = .75, d = .85) { // открыт вперёд-вверх
  const o = [[d, 0], [.12, 0], [0, .12], [-.04, h * .7], [.12, h], [.20, h], [.05, h * .68], [.08, .17], [.17, .05], [d, .03]]; const g = [extrudeX(o, w, .006)]; for (const s of [-1, 1]) { const e = extrudeX([[d * .95, .0], [.1, 0], [0, .12], [-.03, h * .7], [.12, h], [.3, h * .95]], .035, .004); e.translate(s * (w / 2 - .018), 0, 0); g.push(e); } g.forEach(q => q.deleteAttribute('uv')); return mergeGeometries(g.map(q => q.index ? q.toNonIndexed() : q));
}
function driver(p, x, y, z) { const m = mats(), g = G3(); g.position.set(x, y, z); add(g, rb(.42, .5, .26, .1), m.vest, 0, .28, 0); add(g, new THREE.SphereGeometry(.105, 16, 12), m.skin, 0, .68, .02); add(g, new THREE.SphereGeometry(.115, 16, 10, 0, 6.283, 0, 1.5), m.hat, 0, .71, .01); for (const s of [-1, 1]) add(g, new THREE.CapsuleGeometry(.05, .3, 4, 8), m.vest, s * .2, .28, .2, 1.15, 0, 0); p.add(g); return g; }
/* кабина: стойки, стёкла, крыша */
function cab(p, w, h, d, x, y, z, mat, o = {}) {
  const m = mats(), g = G3(); g.position.set(x, y, z); const t = .07; for (const a of [-1, 1]) for (const b of [-1, 1]) add(g, rb(t, h, t, .02), m.dark, a * (w / 2 - t / 2), h / 2, b * (d / 2 - t / 2));
  add(g, rb(w + .12, .11, d + .2, .05), mat, 0, h + .04, .02); add(g, rb(w, .5, d, .04), mat, 0, .2, 0);
  const gl = new THREE.MeshStandardMaterial({ color: 0x5b7484, roughness: .05, metalness: .2, transparent: true, opacity: .34, envMapIntensity: 1.6 }); patchStd(gl); gl.envMap = ENV.value; envMats.push(gl);
  const gh = h - .48; for (const s of [-1, 1]) { const q = add(g, new THREE.BoxGeometry(.02, gh, d - t * 2), gl, s * (w / 2 - .03), .46 + gh / 2, 0); q.castShadow = false; const f = add(g, new THREE.BoxGeometry(w - t * 2, gh, .02), gl, 0, .46 + gh / 2, s * (d / 2 - .03)); f.castShadow = false; }
  add(g, rb(.5, .12, .45, .05), m.seat, 0, .5, -.15); add(g, rb(.5, .6, .1, .05), m.seat, 0, .85, -.38); driver(g, 0, .52, -.12); add(g, new THREE.TorusGeometry(.17, .018, 8, 20), m.black, 0, .86, .32, -.9);
  p.add(g); return g;
}
const lampPair = (p, x, y, z, s = .16) => { for (const a of [-1, 1]) { add(p, rb(s * 1.2, s, .08, .02), mats().dark, a * x, y, z); add(p, rb(s, s * .8, .06, .02), mats().head, a * x, y, z + .03); } };
const beacon = (p, x, y, z) => { add(p, cyl(.07, .05), mats().dark, x, y, z); add(p, cyl(.065, .13, 14, .05), mats().beacon, x, y + .08, z); };
/* общая часть для грузовиков */
function truckCab(p, z, mat) {
  const m = mats(); add(p, extrudeX([[-.85, 0], [.88, 0], [.95, .35], [.93, .95], [.72, 1.78], [-.85, 1.82]], 2.42, .07), mat, 0, .98, z); add(p, extrudeX([[0, 0], [.02, .02], [-.19, .74], [-.21, .72]], 2.14, .0), m.glass, 0, 2.0, z + .985);
  for (const s of [-1, 1]) { add(p, extrudeX([[-.42, 0], [.72, 0], [.56, .66], [-.42, .68]], .03, .0), m.glass, s * 1.215, 1.98, z); add(p, rb(.1, .42, .24, .03), m.black, s * 1.42, 2.2, z + .80); add(p, rb(.28, .03, .03, .01), m.black, s * 1.3, 2.42, z + .78); add(p, rb(.06, .10, .03, .01), m.steel, s * 1.23, 1.75, z - .25); }
  add(p, rb(1.7, .46, .06, .03), m.grille, 0, 1.42, z + .97); for (let i = 0; i < 4; i++) add(p, rb(1.6, .035, .05, .01), m.steel, 0, 1.27 + i * .1, z + 1.0); add(p, rb(2.46, .36, .28, .06), m.dark, 0, .82, z + .92); lampPair(p, .95, .86, z + 1.05, .24);
}
const caps = (list, T, mesh) => list.push({ mesh, T });

/* =====================================================================
   МАШИНЫ. Локально: +z вперёд, y=0 — земля.
   ===================================================================== */
function dozer() {
  const g = G3(), m = mats(), Y = m.yellow; const tr = [-1, 1].map(s => { const t = track(2.35, .43, .56); t.position.set(s * 1.0, .48, 0); g.add(t); return t; });
  add(g, rb(1.36, .7, 2.9, .08), m.dark, 0, .75, .05); add(g, extrudeX([[-.05, 0], [1.72, 0], [1.76, .62], [1.55, .74], [-.05, .84]], 1.12, .05), Y, 0, 1.05, .1); add(g, rb(.98, .56, .05, .02), m.grille, 0, 1.36, 1.90); for (let i = 0; i < 5; i++) add(g, rb(.9, .02, .03, .005), m.steel, 0, 1.16 + i * .1, 1.93);
  for (const s of [-1, 1]) { add(g, rb(.02, .34, .9, .01), m.grille, s * .60, 1.42, .95); add(g, rb(.66, .08, 2.2, .03), Y, s * 1.0, 1.02, -.15); }
  add(g, cyl(.055, .75), m.dark, -.32, 2.15, 1.2); add(g, cyl(.09, .28), m.black, .3, 1.98, .9); cab(g, 1.3, 1.45, 1.35, 0, 1.12, -.78, Y); add(g, rb(1.35, .5, .5, .08), Y, 0, 1.2, -1.62); lampPair(g, .45, 2.76, -.05, .13); beacon(g, .4, 2.75, -1.0);
  add(g, rb(.9, .25, .25, .04), m.dark, 0, .75, -1.95); for (const x of [-.4, 0, .4]) add(g, rb(.09, .85, .16, .02), m.steel, x, .62, -2.15, .12);
  const arm = G3(); arm.position.set(0, .55, -.1); g.add(arm); for (const s of [-1, 1]) add(arm, rb(.13, .2, 2.35, .04), Y, s * .62, 0, 1.2); const bl = G3(); bl.position.set(0, -.55, 2.45); arm.add(bl); const W = 3.5;
  add(bl, bladeGeo(W, 1.12), Y); add(bl, rb(W, .16, .05, .01), m.worn, 0, .08, .10); for (const s of [-1, 1]) add(bl, extrudeX([[-.14, 0], [.38, 0], [.30, .75], [-.12, 1.12]], .05, .005), Y, s * W / 2, 0, 0); add(bl, rb(1.4, .35, .22, .05), m.dark, 0, .5, -.28);
  for (const s of [-1, 1]) { add(g, cyl(.05, 1.0), m.dark, s * .5, 1.15, 1.75, .95); add(g, cyl(.028, 1.15), m.worn, s * .5, 1.0, 1.95, .95); }
  return { g, tracks: tr, arm, blade: bl };
}
function wheelSet(g, list) { return list.map(([x, y, z, R, W, st]) => { const p = G3(); p.position.set(x, y, z); const w = wheel(R, W); p.add(w); g.add(p); return { piv: p, w, R, st }; }); }
function backhoe() {
  const g = G3(), m = mats(), Y = m.yellow, wh = wheelSet(g, [[-.98, .74, -.95, .74, .46, 0], [.98, .74, -.95, .74, .46, 0], [-.94, .5, 1.25, .5, .34, 1], [.94, .5, 1.25, .5, .34, 1]]);
  add(g, rb(.85, .42, 3.6, .06), m.dark, 0, .78, .15); add(g, extrudeX([[-.1, 0], [1.62, 0], [1.66, .42], [1.45, .62], [-.1, .76]], .98, .05), Y, 0, .98, .32); add(g, rb(.8, .5, .05, .02), m.grille, 0, 1.24, 2.0); lampPair(g, .3, 1.52, 1.98, .12);
  for (const s of [-1, 1]) { add(g, extrudeX([[-.95, .25], [-.62, .72], [.62, .72], [.95, .30], [.85, .30], [.55, .62], [-.55, .62], [-.85, .25]], .50, .01), Y, s * .98, .85, -.95); }
  add(g, cyl(.045, .8), m.dark, -.3, 2.0, 1.1); cab(g, 1.36, 1.55, 1.45, 0, 1.28, -.72, Y); lampPair(g, .5, 3.0, .08, .13); beacon(g, .45, 2.95, -1.1);
  const arm = G3(); arm.position.set(0, 1.55, .15); g.add(arm); for (const s of [-1, 1]) { add(arm, extrudeX([[0, -.1], [1.3, -.06], [2.25, -.38], [2.35, -.22], [1.4, .14], [0, .1]], .12, .015), Y, s * .60); add(g, cyl(.05, .9), m.dark, s * .60, 1.25, .75, .9); } add(arm, cylX(.06, 1.2), m.dark, 0, -.02, 1.35); const bk = G3(); bk.position.set(0, -.3, 2.3); arm.add(bk); const W = 2.35; const bm = add(bk, bucketGeo(W, .85, .95), Y, 0, -.17, .02); add(bk, rb(W, .03, .16, .008), m.worn, 0, -.15, .93);
  const T = { value: 0 }, cap = new THREE.Mesh(domeGeo(W - .1, .8, false, 16), capMaterial({ T })); cap.position.set(0, .02, .42); bk.add(cap); cap.visible = false;
  /* задний экскаватор: поворотная колонка → стрела → рукоять → ковш */
  const base = G3(); base.position.set(0, .85, -1.95); g.add(base); add(g, rb(1.9, .35, .22, .04), Y, 0, .72, -1.78); const legs = [-1, 1].map(s => { const l = add(g, rb(.16, .85, .16, .03), Y, s * .95, .72, -1.85); add(l, rb(.36, .06, .36, .02), m.dark, 0, -.43, 0); return l; }); add(base, cyl(.16, .62, 16), m.dark, 0, .05, -.05);
  const boom = G3(); base.add(boom); boom.position.set(0, .25, -.05); const Lb = 2.35, Ls = 1.75; add(boom, extrudeX([[0, -.13], [1.2, .10], [Lb, -.09], [Lb, .09], [1.15, .40], [0, .13]], .20, .02), Y); const stick = G3(); stick.position.set(0, 0, Lb); boom.add(stick); add(stick, extrudeX([[-.35, -.05], [0, -.12], [Ls, -.07], [Ls, .07], [.2, .15], [-.35, .1]], .16, .02), Y); const hb = G3(); hb.position.set(0, 0, Ls); stick.add(hb); add(hb, extrudeX([[-.06, .06], [.10, .08], [.52, -.18], [.55, -.42], [.36, -.58], [.02, -.54], [.06, -.48], [.34, -.50], [.46, -.40], [.44, -.22], [.06, 0]], .85, .01), m.dark); for (const s of [-1, 1]) add(hb, extrudeX([[0, 0], [.10, .08], [.52, -.18], [.55, -.42], [.36, -.58], [.02, -.54]], .03, .004), m.dark, s * .42); for (let i = -2; i <= 2; i++) add(hb, rb(.07, .04, .16, .01), m.worn, i * .19, -.53, -.03);
  const HT = { value: 0 }, hcap = new THREE.Mesh(domeGeo(.8, .5, false, 12), capMaterial({ T: HT })); hcap.position.set(0, -.36, .22); hb.add(hcap); hcap.visible = false; add(boom, cyl(.05, 1.1).rotateX(Math.PI / 2), m.steel, 0, .42, .95);
  return { g, wheels: wh, arm, bucket: bk, load: { T, cap }, hoe: { base, boom, stick, hb, Lb, Ls, T: HT, cap: hcap, legs } };
}
function plow() {
  const g = G3(), m = mats(), O = m.orange, wh = wheelSet(g, [[-1.02, .52, 2.0, .52, .32, 1], [1.02, .52, 2.0, .52, .32, 1], ...[-1, 1].flatMap(s => [[s * .98, .52, -1.35, .52, .5, 0], [s * .98, .52, -2.55, .52, .5, 0]])]);
  add(g, rb(.8, .28, 6.4, .05), m.dark, 0, .82, -.3); truckCab(g, 2.0, O); add(g, extrudeX([[-3.45, .55], [-3.3, 0], [.65, 0], [.85, .55], [.85, 1.45], [-3.45, 1.45]], 2.2, .05), O, 0, 1.12, -.0); add(g, rb(2.0, .1, 3.9, .03), m.dark, 0, 2.60, -1.3); for (let i = 0; i < 5; i++) add(g, rb(2.26, 1.2, .06, .02), m.dark, 0, 1.95, -3.1 + i * .9); add(g, rb(2.3, .28, .05, .01), m.hazard, 0, 1.0, -3.52); for (const s of [-1, 1]) { add(g, rb(.24, .14, .05, .02), m.tail, s * .98, 1.32, -3.52); add(g, rb(.05, .12, 5.2, .02), m.dark, s * 1.14, .95, -.4); }
  add(g, cyl(.36, .06, 20), m.steel, 0, .52, -3.72); add(g, cyl(.09, .5, 12), m.dark, 0, .78, -3.72); add(g, cyl(.06, 1.2), m.steel, 1.05, 2.4, .95); beacon(g, -.7, 2.86, 2.0); beacon(g, .7, 2.86, 2.0); add(g, rb(1.9, .1, .3, .03), m.dark, 0, 2.84, 1.9);
  const br = G3(); br.position.set(0, .36, .35); br.rotation.y = .42; g.add(br); const brush = add(br, cylX(.34, 2.5, 26), m.brush); add(br, extrudeX([[-.42, .0], [-.3, .34], [.3, .34], [.42, 0], [.37, 0], [.27, .29], [-.27, .29], [-.37, 0]], 2.55, .0), m.dark, 0, .05, 0);
  const arm = G3(); arm.position.set(0, .6, 3.1); g.add(arm); add(arm, rb(.9, .18, .9, .04), m.dark, 0, 0, .3); const bl = G3(); bl.position.set(0, -.6, 1.05); arm.add(bl); const W = 3.3; add(bl, bladeGeo(W, 1.05, .42), O); add(bl, rb(W, .15, .05, .01), m.black, 0, .08, .10); add(bl, rb(W * .98, .16, .02, .005), m.hazard, 0, .98, .18); for (const s of [-1, 1]) add(bl, rb(.03, .9, .03, .01), m.orange, s * W / 2, 1.45, 0);
  return { g, wheels: wh, arm, blade: bl, brush };
}
function blower() {
  const g = G3(), m = mats(), R = m.red, wh = wheelSet(g, [[-.9, .56, 1.0, .56, .38, 1], [.9, .56, 1.0, .56, .38, 1], [-.9, .56, -1.2, .56, .38, 0], [.9, .56, -1.2, .56, .38, 0]]);
  add(g, rb(1.1, .5, 3.3, .06), m.dark, 0, .82, -.2); add(g, extrudeX([[-2.05, .0], [-.75, 0], [-.75, .95], [-1.9, .85], [-2.05, .6]], 1.5, .06), R, 0, 1.0, 0); for (let i = 0; i < 5; i++) add(g, rb(1.1, .04, .04, .01), m.dark, 0, 1.2 + i * .1, -2.08); add(g, cyl(.06, .7), m.dark, -.45, 2.2, -1.2); cab(g, 1.42, 1.55, 1.4, 0, 1.12, .05, R); lampPair(g, .55, 2.84, .82, .13); beacon(g, .5, 2.8, -.4); add(g, rb(1.5, .3, .5, .05), R, 0, 1.0, .95);
  const arm = G3(); arm.position.set(0, .5, 1.5); g.add(arm); add(arm, rb(.7, .3, .6, .05), m.dark, 0, .05, .2); const H = G3(); H.position.set(0, -.5, .95); arm.add(H); const W = 2.6; add(H, extrudeX([[.55, .02], [-.28, .02], [-.42, .2], [-.42, .95], [-.25, 1.14], [.55, 1.14], [.55, 1.10], [-.22, 1.10], [-.37, .92], [-.37, .22], [-.26, .06], [.55, .06]], W, .005), R); for (const s of [-1, 1]) add(H, extrudeX([[.66, 0], [-.3, 0], [-.44, .2], [-.44, .95], [-.25, 1.15], [.50, 1.15]], .04, .005), R, s * W / 2); add(H, rb(W, .05, .1, .01), m.worn, 0, .04, .56);
  const aug = G3(); aug.position.set(0, .52, .12); H.add(aug); add(aug, cylX(.06, W - .1), m.steel); { const pos = [], idx = [], n = 140, R1 = .40; for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1, a = Math.abs(t) * 6.283 * 2.6; for (const r of [.06, R1]) pos.push(t * (W / 2 - .08), Math.cos(a) * r, Math.sin(a) * r); if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } } const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ag.setIndex(idx); ag.computeVertexNormals(); const mm = m.steel.clone(); mm.side = THREE.DoubleSide; patchStd(mm); add(aug, ag, mm); }
  const ch = G3(); ch.position.set(0, 1.05, -.18); H.add(ch); add(ch, cyl(.19, .5, 18), R, 0, .2, 0); const el = G3(); ch.add(el); add(el, cyl(.17, .95, 18), R, 0, .85, 0); add(el, extrudeX([[-.2, 0], [.17, 0], [.24, .16], [.44, .27], [.42, .42], [.05, .38], [-.2, .15]], .36, .02), R, 0, 1.30, 0);
  return { g, wheels: wh, arm, blade: H, auger: aug, chute: ch };
}
function skid() {
  const g = G3(), m = mats(), W0 = m.white, wh = wheelSet(g, [[-.68, .4, .55, .4, .28, 0], [.68, .4, .55, .4, .28, 0], [-.68, .4, -.55, .4, .28, 0], [.68, .4, -.55, .4, .28, 0]]);
  add(g, rb(1.0, .75, 2.1, .08), m.dark, 0, .72, -.05); add(g, extrudeX([[-1.25, .2], [-1.15, 0], [-.45, 0], [-.45, .85], [-1.1, .75]], 1.06, .05), m.orange, 0, .75, 0); cab(g, .95, 1.25, 1.15, 0, .82, .18, W0); lampPair(g, .36, 2.18, .82, .11); beacon(g, .3, 2.2, -.2); for (let i = 0; i < 4; i++) add(g, rb(.7, .03, .03, .01), m.dark, 0, .95 + i * .1, -1.26);
  const arm = G3(); arm.position.set(0, 1.35, -.75); g.add(arm); for (const s of [-1, 1]) add(arm, extrudeX([[0, -.07], [1.5, -.10], [2.0, -.98], [2.15, -.90], [1.65, .08], [0, .08]], .1, .015), m.orange, s * .62); const bl = G3(); bl.position.set(0, -1.35, 2.45); arm.add(bl); const W = 1.95; const brush = add(bl, cylX(.33, W, 26), m.brush, 0, .34, .05); add(bl, extrudeX([[-.42, .2], [-.36, .62], [.12, .76], [.13, .72], [-.32, .58], [-.38, .2]], W + .08, .004), m.orange); add(bl, rb(.8, .4, .16, .03), m.dark, 0, .5, -.42);
  return { g, wheels: wh, arm, blade: bl, brush };
}
function zamboni() {
  const g = G3(), m = mats(), wh = wheelSet(g, [[-.78, .42, 1.15, .42, .26, 1], [.78, .42, 1.15, .42, .26, 1], [-.78, .42, -.95, .42, .26, 0], [.78, .42, -.95, .42, .26, 0]]);
  add(g, rb(1.5, .4, 3.7, .08), m.dark, 0, .55, .1); add(g, extrudeX([[-.35, 0], [1.95, 0], [2.02, .25], [1.95, 1.25], [-.35, 1.32]], 1.86, .08), m.white, 0, .68, 0); add(g, rb(1.90, .22, 2.32, .03), m.blue, 0, 1.0, .80); add(g, extrudeX([[-2.0, 0], [-.4, 0], [-.4, .95], [-1.0, .80], [-2.0, .62]], 1.80, .07), m.blue, 0, .68, 0); add(g, rb(.62, .14, .5, .05), m.seat, .1, 1.48, -1.0); add(g, rb(.62, .6, .12, .05), m.seat, .1, 1.78, -1.28); driver(g, .1, 1.45, -1.02); add(g, new THREE.TorusGeometry(.19, .02, 8, 22), m.black, .1, 1.95, -.55, -.8); add(g, cyl(.03, .5), m.dark, .1, 1.7, -.45, -.4); lampPair(g, .65, 1.42, 1.98, .16); beacon(g, -.7, 2.0, .2); add(g, cylX(.13, 1.2), m.white, 0, 2.05, 1.3);
  const arm = G3(); arm.position.set(0, .5, -1.7); g.add(arm); const c = G3(); arm.add(c); c.position.set(0, -.5, -.55); add(c, rb(2.3, .34, .75, .05), m.blue, 0, .24, 0); add(c, rb(2.32, .05, .05, .01), m.hazard, 0, .42, -.36); add(c, rb(2.2, .06, .18, .02), m.black, 0, .04, -.42);
  return { g, wheels: wh, arm, blade: c };
}
export function dumpTruck() {
  const g = G3(), m = mats(), wh = wheelSet(g, [[-1.02, .52, 2.55, .52, .32, 1], [1.02, .52, 2.55, .52, .32, 1], ...[-1, 1].flatMap(s => [[s * .98, .52, -1.25, .52, .5, 0], [s * .98, .52, -2.45, .52, .5, 0]])]);
  add(g, rb(.8, .28, 6.6, .05), m.dark, 0, .82, -.1); truckCab(g, 2.55, m.blue); const B = m.orange, W = 2.5, L = 4.7, z = -1.05, y = 1.2, H = 1.15; add(g, rb(W, .12, L, .03), B, 0, y, z); for (const s of [-1, 1]) { add(g, rb(.08, H, L, .02), B, s * W / 2, y + H / 2, z); for (let i = 0; i < 6; i++) add(g, rb(.08, H, .1, .02), B, s * (W / 2 + .06), y + H / 2, z - L / 2 + .2 + i * (L - .4) / 5); } add(g, rb(W, H, .08, .02), B, 0, y + H / 2, z - L / 2); add(g, rb(W, H + .25, .08, .02), B, 0, y + H / 2 + .12, z + L / 2); add(g, rb(W + .1, .06, .7, .02), B, 0, y + H + .28, z + L / 2 + .3); add(g, rb(2.3, .22, .05, .01), m.hazard, 0, .95, -3.42); for (const s of [-1, 1]) add(g, rb(.24, .14, .05, .02), m.tail, s * .95, .8, -3.44); beacon(g, 0, 2.86, 2.6);
  const T = { value: 0 }, bed = new THREE.Mesh(domeGeo(W - .12, L - .1, false, 26, 1.6), capMaterial({ T })); bed.position.set(0, y + .07, z); g.add(bed); const flat = add(g, new THREE.BoxGeometry(W - .1, 1, L - .1), new THREE.MeshStandardMaterial({ color: 0xe4ebf3, roughness: .95 }), 0, y, z); patchStd(flat.material); flat.castShadow = false;
  return { g, wheels: wh, bed: { T, mesh: bed, flat, W, L, y, z, H } };
}

/* ---------- припаркованная легковая ---------- */
export function parkedCar(color, suv = false) {
  const g = G3(), m = mats(), paint = std(color, .28, .35), H = suv ? 1.18 : 1; const L = 4.35, bodyPts = [[-2.12, .38], [-2.16, .62], [-2.08, .92 * H], [-1.45, .98 * H], [1.0, .95 * H], [1.92, .82 * H], [2.12, .62], [2.10, .36], [1.75, .28], [-1.8, .28]]; const body = extrudeX(bodyPts, 1.74, .06); add(g, body, paint);
  const gp = suv ? [[-1.98, .95 * H], [-1.75, 1.60], [-1.2, 1.70], [.12, 1.68], [.92, .94 * H]] : [[-1.62, .93], [-1.0, 1.36], [-.6, 1.44], [.18, 1.42], [1.02, .92]]; add(g, extrudeX(gp, 1.50, .05), m.glass); const roof = suv ? [[-1.80, 1.62], [-1.74, 1.69], [-1.2, 1.755], [.10, 1.735], [.22, 1.66], [.1, 1.67], [-1.2, 1.69]] : [[-1.02, 1.37], [-.98, 1.43], [-.6, 1.495], [.18, 1.475], [.28, 1.40], [.18, 1.41], [-.6, 1.43]]; const rf = extrudeX(roof, 1.46, .03); add(g, rf, paint); for (const s of [-1, 1]) for (const z of suv ? [-.75, .1] : [-.45, .28]) add(g, rb(.03, suv ? .75 : .48, .07, .01), paint, s * .755, suv ? 1.33 : 1.16, z);
  for (const s of [-1, 1]) { for (const z of [-1.32, 1.32]) { const w = add(g, cylX(.33, .22, 24), m.rubber, s * .80, .33, z); add(w, cylX(.21, .23, 18), m.rim); } add(g, rb(.38, .13, .06, .03), m.head, s * .62, .66, 2.14); add(g, rb(.36, .13, .05, .02), m.tail, s * .64, .76, -2.14); add(g, rb(.2, .13, .1, .04), paint, s * .93, 1.0 * H, .72); } add(g, rb(1.0, .16, .04, .02), m.grille, 0, .52, 2.15); add(g, rb(.52, .11, .02, .005), m.rim, 0, .42, 2.18); add(g, rb(1.6, .06, 4.0, .02), m.black, 0, .27, 0);
  const T = { value: .25 }; for (const ge of [body, extrudeX(gp, 1.46, .05), rf]) { const q = ge.clone(); q.setAttribute('aF', new THREE.Float32BufferAttribute(new Float32Array(q.attributes.position.count).fill(1), 1)); const c = new THREE.Mesh(q, capMaterial({ shell: true, T })); g.add(c); }
  const dc = new THREE.Mesh(domeGeo(1.40, suv ? 1.95 : 1.35, false, 18, 2), capMaterial({ T })); dc.position.set(0, suv ? 1.74 : 1.47, suv ? -.75 : -.38); g.add(dc); const hc = new THREE.Mesh(domeGeo(1.6, 1.0, false, 16, 2), capMaterial({ T })); hc.position.set(0, .92 * H, 1.48); hc.rotation.x = .12; g.add(hc);
  return { g, T };
}
export const BUILD = { dozer, backhoe, plow, blower, skid, zamboni };
