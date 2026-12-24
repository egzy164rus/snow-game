/* Детали и общие материалы техники */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { patchStd } from './materials.js';
import { canvasTex } from './procgeo.js';
export const ENV = { value: null }; const envMats = new Set();
export function setEnv(t) { ENV.value = t; for (const m of envMats) { const first = !m.envMap; m.envMap = t; if (first) m.needsUpdate = true; } }
export const free = m => { envMats.delete(m); m.dispose(); };
export const std = (color, rough = .5, metal = 0, o = {}) => { const { snow = null, grime = null, y0 = null, ...q } = o; const m = patchStd(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: .55, ...q }), { snow, grime, y0 }); m.envMap = ENV.value; envMats.add(m); m.userData.def = { color, rough, metal, o: q }; return m; };
let M = null;
export function base() {
  if (M) return M;
  const snow = { value: .07 }, hz = canvasTex(256, 64, (x, w, h) => { x.fillStyle = '#e9e4d8'; x.fillRect(0, 0, w, h); x.fillStyle = '#c8261c'; for (let i = -1; i < 5; i++) { x.beginPath(); x.moveTo(i * 64, h); x.lineTo(i * 64 + 32, h); x.lineTo(i * 64 + 64 + 32, 0); x.lineTo(i * 64 + 64, 0); x.fill(); } });
  const br = canvasTex(128, 64, (x, w, h) => { x.fillStyle = '#1b2a5c'; x.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { x.fillStyle = Math.random() > .5 ? '#3b56a8' : '#0e1738'; x.fillRect(Math.random() * w, Math.random() * h, 1.5, 6 + Math.random() * 10); } });
  const gr = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#08090a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#3c4146'; x.lineWidth = 3; for (let i = 0; i <= 16; i++) { x.beginPath(); x.moveTo(i * 16, 0); x.lineTo(i * 16, h); x.moveTo(0, i * 16); x.lineTo(w, i * 16); x.stroke(); } });
  const lv = canvasTex(64, 256, (x, w, h) => { x.fillStyle = '#17191b'; x.fillRect(0, 0, w, h); for (let i = 0; i < 10; i++) { const y = i * 25.6, q = x.createLinearGradient(0, y, 0, y + 24); q.addColorStop(0, '#6b7178'); q.addColorStop(.25, '#34383d'); q.addColorStop(1, '#050606'); x.fillStyle = q; x.fillRect(3, y + 1, w - 6, 22); } });
  return M = {
    /* чёрная решётка, жалюзи, тёмная краска рам и кабин, башмаки гусениц, ковшовая сталь, ворс щётки, катафоты */
    grid: std(0xffffff, .55, .35, { map: gr }), louv: std(0xffffff, .55, .3, { map: lv }), char: std(0x2b2e32, .40, .25, { snow, envMapIntensity: .8 }), shoe: std(0x55524d, .48, .7), dsteel: std(0x4c5156, .42, .55), bris: std(0xd2441a, .85), bris2: std(0x8f2a10, .9), refl: std(0xd8241a, .25, .1, { emissive: 0x500804, emissiveIntensity: .6 }), lens: std(0xcfd8de, .04, .6, { envMapIntensity: 1.8 }), plate: std(0xd9dcdf, .5),
    yellow: std(0xe99c0c, .30, .08, { snow, envMapIntensity: .85 }), orange: std(0xe0500c, .30, .08, { snow, envMapIntensity: .85 }), red: std(0xb82a1c, .30, .08, { snow, envMapIntensity: .85 }), white: std(0xdfe3e6, .32, .05, { snow, envMapIntensity: .8 }), blue: std(0x1c4f9c, .28, .1, { snow, envMapIntensity: .9 }),
    dark: std(0x23262a, .7, .2), black: std(0x121314, .82), steel: std(0x7d8286, .42, .75), worn: std(0x9aa0a4, .30, .9), chrome: std(0xd8dde2, .12, 1, { envMapIntensity: 1.1 }), rubber: std(0x17181a, .92), glass: std(0x10181f, .06, .3, { envMapIntensity: 1.3 }), glassT: std(0x5b7484, .05, .2, { transparent: true, opacity: .30, depthWrite: false, envMapIntensity: 1.6 }),
    rim: std(0xc9ccce, .45, .5), hazard: std(0xffffff, .5, 0, { map: hz }), brush: std(0xffffff, .95, 0, { map: br }), grille: std(0x1a1c1e, .6, .4), seat: std(0x34302d, .9), trim: std(0x565c63, .8), liner: std(0x868b90, .95), vest: std(0xe06a10, .8), skin: std(0xc98f72, .7), hat: std(0x26303c, .9),
    head: std(0xfff6e0, .2, 0, { emissive: 0xfff0cc, emissiveIntensity: 1.2 }), tail: std(0x7a0d08, .3, 0, { emissive: 0xff1c08, emissiveIntensity: .35 }), indL: std(0x9a4a08, .3, 0, { emissive: 0xff8a10, emissiveIntensity: .05 }), indR: std(0x9a4a08, .3, 0, { emissive: 0xff8a10, emissiveIntensity: .05 }), rev: std(0xd8dcdf, .3, 0, { emissive: 0xffffff, emissiveIntensity: .03 }), beacon: std(0xff8a10, .25, 0, { emissive: 0xff7a00, emissiveIntensity: .4 }),
  };
}
export const rb = (w, h, d, r = .05) => new RoundedBoxGeometry(w, h, d, r > .03 ? 2 : 1, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export function add(p, g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; p.add(o); return o; }
export const cyl = (r, h, s = 16, r2 = r) => new THREE.CylinderGeometry(r2, r, h, s);
export const cylX = (r, h, s = 20, r2 = r) => cyl(r, h, s, r2).rotateZ(Math.PI / 2);
export const G3 = () => new THREE.Group();
export function extrudeX(pts, w, bevel = .02) { // профиль [z,y] → выдавливание по x
  const s = new THREE.Shape(); pts.forEach(([z, y], i) => i ? s.lineTo(z, y) : s.moveTo(z, y));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -(w - bevel * 2) / 2); g.rotateY(-Math.PI / 2); return g; // z профиля → +z мира
}
/* брусок между двумя точками, трубка по точкам */
const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);
export function bar(p, a, b, w, h, m, r = .015) { _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const L = _a.length(); const o = add(p, rb(w, h, L, r), m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); o.lookAt(o.position.clone().add(_a)); return o; }
export const tube = (p, pts, r, m, n = 16, s = 8) => add(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => new THREE.Vector3(...q))), n, r, s), m);
/* крыло: сектор кольца над колесом; углы в градусах, 0 — вперёд, 90 — вверх */
export function fender(R, W, a0, a1, t = .035, lip = 0) { const o = [], q = [], n = 14; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); o.push([c * (R + t), s * (R + t)]); q.unshift([c * R, s * R]); } if (lip) o.push([o[n][0] - lip, o[n][1]]); return extrudeX([...o, ...q], W, .008); }
/* все неподвижные детали группы гнутся по функции v => {...}: так прямоугольная кабина становится скошенной */
export function warp(g, f) { g.updateMatrixWorld(true); const inv = g.matrixWorld.clone().invert(), v = new THREE.Vector3(), M4 = new THREE.Matrix4(); g.traverse(o => { if (!o.isMesh) return; M4.multiplyMatrices(inv, o.matrixWorld); o.geometry.applyMatrix4(M4); const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); f(v); p.setXYZ(i, v.x, v.y, v.z); } o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); }); return g; }
