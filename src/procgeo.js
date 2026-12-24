import * as THREE from 'three';
import { rng, clamp } from './common.js';

/* ---------- процедурные текстуры ---------- */
export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
export function barkTex() {
  const R = rng(3);
  return canvasTex(256, 512, (x, w, h) => {
    x.fillStyle = '#4a3b30'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { const l = R(); x.fillStyle = `rgba(${l > .5 ? '128,108,92' : '22,16,12'},${.12 + R() * .3})`; x.fillRect(R() * w, R() * h, 2 + R() * 7, 8 + R() * 44); }
  });
}
export function woodTex() {
  const R = rng(11);
  return canvasTex(512, 128, (x, w, h) => {
    x.fillStyle = '#7a5637'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) { const y = R() * h, l = R(); x.strokeStyle = `rgba(${l > .55 ? '176,134,92' : '45,28,16'},${.08 + R() * .28})`; x.lineWidth = .6 + R() * 1.8; x.beginPath(); x.moveTo(0, y); for (let k = 0; k <= 8; k++) x.lineTo(k * w / 8, y + Math.sin(k * 1.3 + i) * 2.2); x.stroke(); }
    for (let i = 0; i < 6; i++) { const a = R() * w, b = R() * h; for (let k = 5; k > 0; k--) { x.strokeStyle = 'rgba(40,24,14,.4)'; x.beginPath(); x.ellipse(a, b, k * 2.6, k * 1.4, 0, 0, 7); x.stroke(); } }
  });
}
export function branchTex() {
  const R = rng(5);
  const t = canvasTex(256, 512, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    const needles = (x0, y0, x1, y1, len, n) => {
      const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
      for (let i = 0; i < n; i++) {
        const t = R(), s = R() > .5 ? 1 : -1, a = .55 + R() * .55, L2 = len * (.7 + R() * .5) * (1 - t * .35);
        const nx = ux * Math.cos(a) - s * uy * Math.sin(a), ny = uy * Math.cos(a) + s * ux * Math.sin(a), g = R();
        x.strokeStyle = `rgb(${18 + g * 34},${40 + g * 46},${26 + g * 24})`; x.lineWidth = 1.1 + R() * 1.1;
        x.beginPath(); x.moveTo(x0 + dx * t, y0 + dy * t); x.lineTo(x0 + dx * t + nx * L2, y0 + dy * t + ny * L2); x.stroke();
      }
    };
    /* v=0 (низ холста) — у ствола */
    const cx = w / 2;
    for (let i = 0; i < 26; i++) for (const s of [-1, 1]) {
      const t = .04 + i / 26 * .9 + R() * .02, y = h - t * h, len = (w * .47) * Math.pow(Math.sin(Math.PI * Math.min(1, t * .8 + .17)), .8) * (.75 + R() * .3);
      const x1 = cx + s * len, y1 = y - len * (.55 + R() * .25);
      x.strokeStyle = '#3a2a1e'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, y); x.lineTo(x1, y1); x.stroke(); needles(cx, y, x1, y1, 15, 95);
    }
    x.strokeStyle = '#3d2c20'; x.lineWidth = 5; x.beginPath(); x.moveTo(cx, h); x.lineTo(cx, 14); x.stroke(); needles(cx, h, cx, 6, 18, 420);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

/* ---------- геометрия ветки и снежной подушки на ней ---------- */
const bendY = (x, z) => .10 * z - .34 * z * z - Math.abs(x) * .30;
export function branchGeo(a = 4, b = 6) {
  const g = new THREE.PlaneGeometry(.62, 1, a, b); g.rotateX(-Math.PI / 2); g.translate(0, 0, .5);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, bendY(x, z)); uv.setXY(i, x / .62 + .5, z); }
  g.computeVertexNormals(); return g;
}
export function pillowGeo(nx = 6, nz = 9) {
  const pos = [], f = [], nrm = [], idx = [];
  const F = (u, v) => { const w = Math.pow(Math.sin(Math.PI * clamp(v * .93 + .05, 0, 1)), .55); const e = 1 - Math.pow(Math.abs(u), 2.4); return Math.max(0, e) * w; };
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx * 2 - 1, v = j / nz, wd = .155 * Math.pow(Math.sin(Math.PI * Math.min(1, v * .85 + .12)), .7) + .01;
    const x = u * wd, z = .06 + v * .93; pos.push(x, bendY(x, z) + .004, z); f.push(F(u, v));
    const d = .02, k = .09; const n = new THREE.Vector3(-(F(u + d, v) - F(u - d, v)) / (2 * d * .2) * k, 1, -(F(u, v + d) - F(u, v - d)) / (2 * d) * k).normalize(); nrm.push(n.x, n.y, n.z);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(f, 1)); g.setIndex(idx); return g;
}
/* купол над прямоугольником/диском: шапка столба, полена, бруса */
export function domeGeo(w, d, round = false, n = 22, p = 3) {
  const pos = [], f = [], nrm = [], idx = [];
  const F = (u, v) => { const e = round ? Math.hypot(u, v) : 0; return round ? Math.pow(Math.max(0, 1 - Math.pow(e, p)), .6) : Math.pow(Math.max(0, (1 - Math.pow(Math.abs(u), p * 2)) * (1 - Math.pow(Math.abs(v), p * 2))), .6); };
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    let u = i / n * 2 - 1, v = j / n * 2 - 1; u = Math.sign(u) * (1 - Math.pow(1 - Math.abs(u), 1.6)); v = Math.sign(v) * (1 - Math.pow(1 - Math.abs(v), 1.6));
    if (round) { const a = u * Math.sqrt(1 - v * v / 2), b = v * Math.sqrt(1 - u * u / 2); u = a; v = b; }
    pos.push(u * w / 2, 0, v * d / 2); f.push(F(u, v)); const e = .03, T = .16;
    const nn = new THREE.Vector3(-(F(u + e, v) - F(u - e, v)) / (e * w) * T, 1, -(F(u, v + e) - F(u, v - e)) / (e * d) * T); if (!isFinite(nn.x + nn.z)) nn.set(u, .5, v); nn.normalize(); nrm.push(nn.x, nn.y, nn.z);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, e = c + 1; idx.push(a, c, b, b, c, e); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(f, 1)); g.setIndex(idx); return g;
}

