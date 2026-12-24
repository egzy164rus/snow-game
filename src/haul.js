/* Прицеп, трос и спасение застрявших.
   Прицеп — настоящее звено: петля держится за машину, оси катятся по своему следу, поэтому он срезает углы,
   складывается задним ходом и заносит на льду. Снег в нём и из него — те же комья, что и у ковша. */
import * as THREE from 'three';
import { G, CX, CZ, clamp, lerp, ground } from './common.js';
import { contactMaterial, bearingDensity } from './sim.js';
import { snowTrailer, TRAIL } from './machines.js';
import { rams } from './rig.js';
import { DUMP, onDump, onStreet, VX } from './town.js';
import { buildPerson } from './cars.js';
import { TS } from './world.js';

const wrap = a => ((a + Math.PI * 5) % (Math.PI * 2)) - Math.PI, { LT, W, L } = TRAIL, FOLD = 1.22, TARE = 1.35;
const strip = (w, l) => new THREE.BoxGeometry(w, .5, l).translate(0, .25, 0);
export const canTow = m => !!m.s.hitch;

/* круг (X, Z, r) против всего вокруг: на каждое касание вызывает f(nx, nz, глубина, предмет) */
function touch(ctx, X, Z, r, skip, f) {
  const n = ctx.town.at(X, Z); for (const o of [...n.s, ...ctx.dynSolids()]) { if (o.off || skip(o)) continue; const dx = X - o.x, dz = Z - o.z, R = o.hx + o.hz + r; if (dx * dx + dz * dz > R * R) continue; const c = Math.cos(o.yaw), s = Math.sin(o.yaw), px = dx * c - dz * s, pz = dx * s + dz * c, qx = clamp(px, -o.hx, o.hx), qz = clamp(pz, -o.hz, o.hz); let ex = px - qx, ez = pz - qz, d = Math.hypot(ex, ez), pen; if (d > r) continue; if (d < 1e-4) { const a = o.hx - Math.abs(px), b = o.hz - Math.abs(pz); if (a < b) { ex = Math.sign(px) || 1; ez = 0; pen = a + r; } else { ex = 0; ez = Math.sign(pz) || 1; pen = b + r; } } else { ex /= d; ez /= d; pen = r - d; } f(ex * c + ez * s, -ex * s + ez * c, pen, o); }
  for (const o of n.c) { if (o.off) continue; const dx = X - o.x, dz = Z - o.z, d = Math.hypot(dx, dz); if (d < r + o.r && d > 1e-4) f(dx / d, dz / d, r + o.r - d, o); }
}

/* ===================== Прицеп ===================== */
export class Trailer {
  constructor(ctx, rec) {
    this.ctx = ctx; this.x = rec.x; this.z = rec.z; this.yaw = rec.yaw; this.load = rec.load || 0; this.fresh = rec.fresh || 0; this.dirt = rec.dirt ?? .2; this.sn = rec.sn ?? .3; this.m = null; this.w = 0; this.v = 0; this.dist = 0; this.k = 0; this.up = false; this.paid = 0; this.bt = 0; this.y = ground(this.x, this.z); this.pit = this.rol = 0; this.q = {}; this.night = 0;
    this.r = snowTrailer(); this.g = this.r.g; this.g.rotation.order = 'YXZ'; ctx.scene.add(this.g);
    this.prox = [-1, 1].map(() => { const p = new THREE.Mesh(strip(.28, 1.6), contactMaterial({ push: .4 })), u = p.material.uniforms; p.frustumCulled = false; p.visible = false; u.uLug.value = .025; u.uPitch.value = .16; u.uChev.value = 1.4; u.uRho.value = .5; ctx.sim.contactScene.add(p); return p; }); this.place(0);
  }
  get cap() { return this.ctx.bigTrl() ? 6 : 4; }
  get mass() { return TARE + this.load; }
  rec() { return { x: +this.x.toFixed(2), z: +this.z.toFixed(2), yaw: +this.yaw.toFixed(3), load: +this.load.toFixed(3), fresh: +this.fresh.toFixed(3), dirt: +this.dirt.toFixed(2), sn: +this.sn.toFixed(2), on: this.m?.type || null }; }
  loc(lx, lz) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return [this.x + lx * c + lz * s, this.z - lx * s + lz * c]; }
  local(x, z) { const dx = x - this.x, dz = z - this.z, c = Math.cos(this.yaw), s = Math.sin(this.yaw); return [dx * c - dz * s, dx * s + dz * c]; }
  eye() { return this.loc(0, LT); }
  /* сопротивление качению: пустой по укатанному едет легко, гружёный в рыхлом снегу тянет назад */
  drag() { let m = 0; for (const s of [-1, 1]) m += this.ctx.sim.sample(...this.loc(s * .98, .3), this.q).m / 2; return this.mass * 9.81 * (.022 + Math.min(m, .2) * .75); }
  /* зазор между крюком машины и петлёй: расстояние, вбок, вдоль, перекос */
  gap(m) { const h = m.loc(0, -m.s.hitch), e = this.eye(), dx = e[0] - h[0], dz = e[1] - h[1], c = Math.cos(m.yaw), s = Math.sin(m.yaw); return { d: Math.hypot(dx, dz), side: dx * c - dz * s, back: -(dx * s + dz * c), a: wrap(this.yaw - m.yaw) }; }
  hook(m) { const h = m.loc(0, -m.s.hitch), e = this.eye(); this.off = [e[0] - h[0], e[1] - h[1]]; this.m = m; m.tow = this; this.up = false; this.w = 0; this.fold = 0; }
  unhook() { if (this.m) { this.m.tow = null; this.m = null; } this.w = this.v = 0; this.near = false; }
  put(x, z, yaw) { Object.assign(this, { x, z, yaw, w: 0, v: 0 }); this.y = ground(x, z); this.place(0); }
  /* встать ровно за машиной */
  behind(m) { const [hx, hz] = m.loc(0, -m.s.hitch); this.put(hx - Math.sin(m.yaw) * LT, hz - Math.cos(m.yaw) * LT, m.yaw); }
  free(m) { let ok = true; const [hx, hz] = m.loc(0, -m.s.hitch), s = Math.sin(m.yaw), c = Math.cos(m.yaw); for (const d of [2.6, 4.3, 6]) touch(this.ctx, hx - s * d, hz - c * d, 1.25, o => o.trl || o.mach === m, () => { ok = false; }); return ok && Math.abs(hx - s * 7) < CX / 2 - 4 && Math.abs(hz - c * 7) < CZ / 2 - 4; }
  solids() { const [x, z] = this.loc(0, .05), [a, b] = this.loc(0, 2.85); return [{ x, z, hx: W / 2 + .06, hz: L / 2 + .06, yaw: this.yaw, name: 'прицеп', over: true, own: 1, trl: 1 }, { x: a, z: b, hx: .16, hz: .7, yaw: this.yaw, name: 'прицеп', own: 1, trl: 1 }]; }
  rect() { const [x, z] = this.loc(0, .9); return { x, z, yaw: this.yaw, v: this.v, s: { wid: W + .1, len: L + 2 } }; }
  /* комья из ковша, стрелы или трубы ротора падают в кузов; снег, поднятый с самого полигона, второй раз не оплачивают */
  catch(x, y, z, vol, rho) { const h = y - this.y; if (this.k > .04 || h > 2.3 || h < 1.0) return false; const [lx, lz] = this.local(x, z); if (Math.abs(lx) > W / 2 + .12 || Math.abs(lz) > L / 2 + .15 || this.load >= this.cap) return false; const m = vol * rho; this.load += m; if (!onDump(this.x, this.z, 2)) this.fresh += m; return true; }

  update(dt, active) {
    const m = this.m, sim = this.ctx.sim; if (m) {
      let [hx, hz] = m.loc(0, -m.s.hitch); const e = this.eye(), q = Math.exp(-dt * 5); /* петля садится на крюк плавно */ this.off[0] *= q; this.off[1] *= q; hx += this.off[0]; hz += this.off[1]; if (Math.hypot(hx - e[0], hz - e[1]) > 4) this.unhook(); else {
        /* петля едет вместе с крюком, оси тянутся следом. Боковое сцепление ограничено, поэтому на льду прицеп отстаёт и его несёт */
        const ox = this.x, oz = this.z, c = Math.cos(this.yaw), s = Math.sin(this.yaw), lat = (hx - e[0]) * c - (hz - e[1]) * s, k = lat / LT / Math.max(dt, .004), mu = sim.grip(this.x, this.z, this.gq ||= {}).mu, a = mu * 9.81 * 1.5 / LT * dt; this.w += clamp(k - this.w, -a, a); this.yaw += this.w * dt;
        /* сложился: дальше дышло упирается в машину */ let f = wrap(this.yaw - m.yaw); if (Math.abs(f) > FOLD) { f = Math.sign(f) * FOLD; this.yaw = m.yaw + f; this.w = m.w; if (m.v < -.05) { m.v *= Math.exp(-dt * 14); if ((this.fold = (this.fold || 0) + dt) > .5) { this.fold = -6; this.ctx.toast('Прицеп сложился. Подайте вперёд, чтобы его выровнять.'); } } } this.phi = f;
        const fit = () => { this.x = hx - Math.sin(this.yaw) * LT; this.z = hz - Math.cos(this.yaw) * LT; }; fit(); this.v = (this.x - ox) * Math.sin(this.yaw) / Math.max(dt, .004) + (this.z - oz) * Math.cos(this.yaw) / Math.max(dt, .004); if (Math.abs(m.v) > .01 || Math.abs(this.w) > .01) this.collide(dt, m, fit, hx, hz);
        this.dist += this.v * dt; if (active) this.dirt = clamp(this.dirt + Math.abs(this.v) * dt * .0002, 0, .9);
      }
    } else this.v = this.w = 0;
    this.tip(dt); this.place(dt);
  }
  collide(dt, m, fit, hx, hz) {
    this.bt -= dt; for (const [lx, lz, r] of [[-.92, -1.8, .24], [.92, -1.8, .24], [-.92, 1.85, .24], [.92, 1.85, .24], [0, -.6, .95], [0, .9, .95]]) { const [X, Z] = this.loc(lx, lz); touch(this.ctx, X, Z, r, o => o.trl || o.mach === m, (nx, nz, pen, o) => {
      const rx = X - hx, rz = Z - hz, l = Math.hypot(rx, rz) || 1, side = (nx * rz - nz * rx) / l, sp = Math.max(0, -(Math.sin(this.yaw) * nx + Math.cos(this.yaw) * nz) * this.v); if (o.brk && sp > .25 && this.ctx.smash(o, sp, m)) { m.v *= .86; return; }
      if (Math.abs(side) > .3) { const q = clamp(pen / l * side, -.06, .06); this.yaw += q; this.w *= .5; } if (Math.abs(side) < .8) { m.x += nx * pen; m.z += nz * pen; m.v *= 1 - Math.min(1, (1 - Math.abs(side)) * 1.2); } if (sp > .45 && this.bt <= 0) { this.bt = 1.2; this.ctx.bump(sp, o, X, Z); } }); } fit();
  }
  /* кузов поднимается гидравликой, снег сходит через задний борт и ложится кучей; упёрлись в кучу — надо подать вперёд */
  toggle() { this.up = !this.up; this.ctx.snd.hyd(); }
  tip(dt) {
    const o = this.k; this.k = clamp(this.k + (this.up ? .22 : -.34) * dt, 0, 1); if (this.k !== o && Math.random() < dt * 5) this.ctx.snd.grain?.(240, 3, .03, .2); const E = this.ctx; if (this.k > .3 && this.load > 0) {
      const [X, Z] = this.loc(0, -2.35), h = E.sim.sample(X, Z, this.q).h; if (h > 1.15) { if ((this.blk = (this.blk || 0) - dt) < 0) { this.blk = 7; E.toast('Куча упёрлась в борт. Подайте немного вперёд.'); } } else {
        const m = Math.min(this.load, dt * .95 * clamp((this.k - .3) * 2.4, .08, 1) * (.35 + .65 * Math.min(1, this.load / 1.2))), n = 7, share = this.load > 1e-6 ? this.fresh / this.load : 0, s = Math.sin(this.yaw), c = Math.cos(this.yaw); this.load -= m; this.fresh = Math.max(0, this.fresh - m * share); if (onDump(X, Z, 1)) this.paid += m * share;
        for (let i = 0; i < n; i++) { const [x, z] = this.loc((Math.random() - .5) * W * .86, -2.1 - Math.random() * .25); E.fx.clod(x, this.y + .75 + Math.random() * .3, z, -s * (.7 + Math.random() * .7), -.4, -c * (.7 + Math.random() * .7), .03 + Math.random() * .09, m / n / .34, .34, .24 + Math.random() * .24); } if (Math.random() < .35) { E.fx.puff(X, this.y + .5, Z, -s * .5, .2, -c * .5, .5, 1.5, .3); E.fx.zone(X, Z, 2.4, 2); }
      } }
    if (this.load < .004 && this.load > 0) { this.load = this.fresh = 0; if (this.up) E.toast('Кузов пустой. Опустите его перед дорогой.'); }
    if (this.paid > 0 && (this.load === 0 || !this.up)) { const t = this.paid; this.paid = 0; E.dumped(t); }
  }
  place(dt) {
    const sim = this.ctx.sim, q = this.q, H = (x, z) => { const a = sim.sample(...this.loc(x, z), q); return ground(...this.loc(x, z)) + (a.h < .003 ? 0 : Math.min(a.h, a.m / .5)); }, a = H(-.98, 0), b = H(.98, 0), y = (a + b) / 2, k = dt ? 1 - Math.exp(-dt * 8) : 1, hy = this.m ? this.m.y - .02 : ground(...this.eye()); this.y = lerp(this.y, y, k); this.pit = lerp(this.pit, clamp(-Math.atan2(hy - this.y, LT), -.2, .2), k); this.rol = lerp(this.rol, clamp(Math.atan2(b - a, 1.96), -.2, .2), k);
    const R = this.r, B = R.bed, g = this.g; g.position.set(this.x, this.y, this.z); g.rotation.set(this.pit, this.yaw, this.rol); for (const w of R.wheels) w.w.rotation.x = this.dist / w.R; const e = this.k * this.k * (3 - 2 * this.k); R.tip.rotation.x = -e * .88; R.gate.rotation.x = e * .88 + (this.k > .25 && this.load > .05 ? .28 : 0) * Math.min(1, (this.k - .25) * 6) * (this.k > .25 ? 1 : 0); R.jack.visible = !this.m;
    const f = clamp(this.load / this.cap, 0, 1), sl = e * f * .5; B.flat.visible = B.mesh.visible = f > .008; B.flat.scale.y = Math.max(.001, f * .72); B.flat.position.set(0, B.f + f * .36, B.z - sl); B.mesh.position.set(0, B.f + f * .72, B.z - sl); B.T.value = .05 + f * .42 * (this.cap > 5 ? 1.35 : 1); if (this.k > 0 || !this.rs || this.rs > 0) { rams(R); this.rs = this.k; }
    const K = R.kit, t = G.uTime.value, m = this.m, bl = Math.sin(t * 8.6) > 0, on = m && m.rpm > 300; K.u.y0.value = this.y; if (dt) { const P = sim.p, h = dt * TS / 3600; this.sn = clamp(this.sn + P.snowRate / 100 * h / .17 - (Math.abs(this.v) > 3 ? dt * .006 : 0) - (P.temp > 0 ? h * .25 * P.temp : 0), 0, 1); } K.u.snow.value = clamp(.04 + this.sn * .7, 0, .8); K.u.grime.value = this.dirt; K.tail.emissiveIntensity = (on ? .25 + 1.35 * this.night : .08) + (on && (m.brk || 0) > .1 ? 3.4 : 0); K.indL.emissiveIntensity = on && (m.ind > 0 || m.mm.broken) && bl ? 4.5 : .06; K.indR.emissiveIntensity = on && (m.ind < 0 || m.mm.broken) && bl ? 4.5 : .06;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), v = sim.inside(this.x, this.z, -4) && Math.abs(this.v) > .02; this.prox.forEach((p, i) => { const l = i ? .98 : -.98; p.position.set(this.x + l * c, (i ? b : a) - .012, this.z - l * s); p.rotation.y = this.yaw; p.material.uniforms.uRoll.value = this.dist; p.material.uniforms.uRho.value = Math.max(.3, bearingDensity(90000 + this.load * 26000, sim.p.temp)); p.visible = v; });
  }
  bodies() { const o = []; if (Math.abs(this.v) > .03) o.push({ x: this.x, z: this.z, r: 1.7, it: 4 }); return o; }
}

/* ===================== Трос ===================== */
const MASS = { hatch: 1.2, sedan: 1.5, taxi: 1.5, suv: 2.1, van: 2.4, police: 1.6, ambulance: 2.9, bus: 11 }, KR = 60, CR = 8, SNAP = 62;
const seg = () => { const g = new THREE.CylinderGeometry(.026, .026, 1, 6).rotateX(Math.PI / 2).translate(0, 0, .5); return g; };
/* что тянут: машина с улицы или своя техника */
const wrapCar = c => ({ car: c, M: MASS[c.kind] || 1.5, hl: c.L / 2, hw: c.W / 2, wb: c.m.axles[0] - c.m.axles[1], name: { bus: 'автобус', taxi: 'такси' }[c.kind] || 'машина', get: () => [c.rect.x, c.rect.z, c.rect.yaw], set(x, z, yaw, v, dt) { const [lx, lz] = c.city.L(x, z); c.x = lx; c.z = lz; c.yaw = yaw - c.city.rot; c.dist += v * dt; }, deep: .55 });
const wrapMach = m => ({ mach: m, M: m.s.M, hl: m.s.len / 2, hw: m.s.wid / 2, wb: m.s.wb || 2.4, name: m.s.name.toLowerCase(), get: () => [m.x, m.z, m.yaw], set(x, z, yaw, v, dt) { m.x = x; m.z = z; m.yaw = yaw; m.dist += v * dt; m.dL += v * dt; m.dR += v * dt; m.settled = 0; }, deep: m.s.tr ? .5 : .8 });

export class Rope {
  constructor(ctx) { this.ctx = ctx; this.N = 14; this.mesh = new THREE.InstancedMesh(seg(), new THREE.MeshStandardMaterial({ color: 0xf08a1c, roughness: .8 }), this.N); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.visible = false; ctx.scene.add(this.mesh); this.b = null; this.o = new THREE.Object3D(); this.q = {}; this.T = 0; }
  /* ближайший конец машины, до которого дотянется трос */
  static reach(m, b) { const [x, z, yaw] = b.get(), [hx, hz] = m.loc(0, -m.s.len / 2); let r = null; for (const e of [1, -1]) { const X = x + Math.sin(yaw) * b.hl * e, Z = z + Math.cos(yaw) * b.hl * e, d = Math.hypot(X - hx, Z - hz); if (!r || d < r.d) r = { d, e }; } return r; }
  dist(m, c) { return Rope.reach(m, wrapCar(c)).d; }
  /* кого можно зацепить сейчас */
  find(m, cars, fleet) { let best = null; const go = b => { const r = Rope.reach(m, b); if (r.d < 6.5 && (!best || r.d < best.d)) best = { b, ...r }; }; for (const c of cars) if (c.on && !c.city.off && (c.state === 'ditch' || c.stuck > 1) && Math.hypot(c.rect.x - m.x, c.rect.z - m.z) < 18) go(wrapCar(c)); if (!best) for (const f of fleet) if (f !== m && Math.hypot(f.x - m.x, f.z - m.z) < 18 && (f.mm.broken || f.mm.fuel <= 0)) go(wrapMach(f)); return best; }
  tie(m, { b, d, e }) { this.m = m; this.b = b; this.e = e; this.L = clamp(d + .35, 3.2, 6.6); this.v = 0; this.S = 0; this.T = 0; this.ok = 0; this.still = 0; const [x, z] = b.get(); this.x0 = x; this.z0 = z; if (b.car) { b.car.tow = this; b.car.stuck = 0; } this.mesh.visible = true; this.ctx.snd.hyd(); }
  drop() { const b = this.b; if (!b) return null; if (this.m) this.m.pf = 0; if (b.car) b.car.tow = null; this.b = null; this.mesh.visible = false; return b; }
  update(dt) {
    const b = this.b, m = this.m; if (!b) return; let [x, z, yaw] = b.get(); const sim = this.ctx.sim, e = this.e, n = 5, h = dt / n; let v = this.v, sum = 0; const [ax, az] = m.loc(0, -m.s.len / 2), mvx = Math.sin(m.yaw) * m.v, mvz = Math.cos(m.yaw) * m.v; if (b.mach === this.ctx.hero()) return this.lost('Трос отцеплен.');
    /* направление хода — к машине-буксиру: тянут за перед или за зад. Водитель сам подруливает под трос */
    let hd = yaw + (e < 0 ? Math.PI : 0); const sn = sim.sample(x, z, this.q), dep = sn.h, sm = sn.m, wd = this.b.car && dep > .12 ? 1 + dep * 2.2 : 1, R = b.M * 9.81 * (.03 + Math.min(sm, .3) * b.deep * 2.4) * wd, mu = sim.grip(x, z, this.g ||= {}).mu; let d = 0, ux = 0, uz = 0;
    for (let i = 0; i < n; i++) { const X = x + Math.sin(hd) * b.hl, Z = z + Math.cos(hd) * b.hl, dx = ax + mvx * h * i - X, dz = az + mvz * h * i - Z; d = Math.hypot(dx, dz) || .01; ux = dx / d; uz = dz / d; const f = Math.sin(hd) * ux + Math.cos(hd) * uz, rel = (mvx * ux + mvz * uz) - v * f, T = d > this.L ? Math.max(0, KR * (d - this.L) + CR * rel) : 0; sum += T / n; const br = d < this.L - .3 ? b.M * 9.81 * mu * .5 : 0, F = T * Math.max(0, f), res = R + br; let nv = v + (F - Math.sign(v || F) * Math.min(res, v ? 1e9 : F)) / b.M * h; if (v > 0 && nv < 0) nv = 0; v = Math.max(0, nv); const dl = clamp(Math.atan2(Math.sin(Math.atan2(ux, uz) - hd), Math.cos(Math.atan2(ux, uz) - hd)), -.62, .62); hd += v * Math.tan(dl) / b.wb * h; /* трос тянет вбок сильнее, чем держит снег: машину разворачивает */ const lat = T * Math.sqrt(Math.max(0, 1 - f * f)); if (lat > R * .8) hd += Math.sign(dl) * Math.min(.5, (lat - R * .8) / (b.M * 6)) * h; x += Math.sin(hd) * v * h; z += Math.cos(hd) * v * h; }
    /* препятствия и сам буксир */ for (const q of [b.hl - .8, 0, .8 - b.hl]) touch(this.ctx, x + Math.sin(hd) * q, z + Math.cos(hd) * q, b.hw * .92, o => o.city === b.car && !!b.car || !!b.mach && o.mach === b.mach , (nx, nz, pen) => { x += nx * pen; z += nz * pen; v *= .8; });
    if (d < .8) v = 0; this.T = sum; const k = Math.sin(m.yaw) * ux + Math.cos(m.yaw) * uz; m.pf = -sum * k * 1; this.S += v * dt; this.v = v; b.set(x, z, hd - (e < 0 ? Math.PI : 0), v * e, dt); if (sum > SNAP) return this.lost('Трос лопнул: натягивайте его плавно и зацепите снова.', 1); if (d > this.L + 3) return this.lost('Трос соскочил.');
    if (b.car && v > .2 && dep > .1 && Math.random() < dt * 9) this.ctx.fx.puff(x - Math.sin(hd) * b.hl * .5, ground(x, z) + .3, z - Math.cos(hd) * b.hl * .5, 0, .5, 0, .3, .9, .4);
    /* машина снова на дороге: остановились — водитель едет дальше сам */ if (b.car) { const [lx, lz] = b.car.city.L(x, z); this.ok = Math.abs(lz) < 6.1 && this.S > 2.5 && dep < .3 ? 1 : 0; if (lx === undefined) this.ok = 0; this.still = this.ok && v < .15 && Math.abs(m.v) < .25 ? this.still + dt : 0; if (this.ok && !this.told) { this.told = 1; this.ctx.roped('road'); } if (!this.ok) this.told = 0; if (this.still > .9) return this.release(); }
    this.draw(ax, az, x + Math.sin(hd) * b.hl, z + Math.cos(hd) * b.hl, d);
  }
  release() { const c = this.b?.car, ok = this.ok; this.drop(); if (c) this.ctx.roped(ok ? 'free' : 'lost', c); }
  lost(t, snap) { const c = this.b?.car; this.drop(); if (c) this.ctx.roped('lost', c); if (snap) this.ctx.snd.thump?.(.6, .15); this.ctx.toast(t); }
  /* провисает, пока не натянут */
  draw(ax, az, bx, bz, d) { const N = this.N, y0 = this.m.y + .62, y1 = ground(bx, bz) + .48, sag = Math.min(.62, Math.sqrt(Math.max(0, this.L * this.L - d * d)) * .42), P = t => [lerp(ax, bx, t), Math.max(ground(ax, az) + .04, lerp(y0, y1, t) - sag * 4 * t * (1 - t)), lerp(az, bz, t)]; for (let i = 0; i < N; i++) { const a = P(i / N), b = P((i + 1) / N), o = this.o; o.position.set(...a); o.lookAt(...b); o.scale.set(1, 1, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 1.03); o.updateMatrix(); this.mesh.setMatrixAt(i, o.matrix); } this.mesh.instanceMatrix.needsUpdate = true; }
  bodies() { const b = this.b; if (!b || this.v < .05) return []; const [x, z] = b.get(); return [{ x, z, r: 2.4, it: 4 }]; }
}

/* ===================== Кому нужна помощь ===================== */
export class Rescue {
  constructor(ctx, streets, town) { this.ctx = ctx; this.S = streets; this.town = town; this.t = 100 + Math.random() * 120; this.car = null; this.q = {}; }
  get pay() { return this.sum || 0; }
  at() { const c = this.car; return c ? [c.rect.x, c.rect.z] : null; }
  /* место у поперечной улицы, где рядом нет столбов и машин, а снег глубокий */
  spot(hero) { const sim = this.ctx.sim; let best = null; for (let i = 0; i < 60; i++) { const x = (Math.random() > .5 ? 1 : -1) * VX, e = Math.random() > .5 ? 1 : -1, z = (Math.random() > .5 ? 1 : -1) * (17 + Math.random() * 74), X = x + e * 8.9, d = Math.hypot(X - hero.x, z - hero.z); if (d < 34 || onDump(X, z, 6)) continue; let ok = true; for (const q of [-2.2, 0, 2.2]) { const n = this.town.at(X, z + q); for (const o of n.s) if (Math.hypot(o.x - X, o.z - z - q) < Math.hypot(o.hx, o.hz) + 1.3) ok = false; for (const o of n.c) if (Math.hypot(o.x - X, o.z - z - q) < o.r + 1.5) ok = false; } /* путь обратно на дорогу */ for (const o of this.town.at(X - e * 3, z).s) if (Math.hypot(o.x - X + e * 3, o.z - z) < Math.hypot(o.hx, o.hz) + 1.4) ok = false; if (!ok) continue; const h = sim.sample(X, z, this.q).h; if (h < .12) continue; const s = Math.min(h, .6) * 60 - d * .16; if (!best || s > best.s) best = { X, z, e, h, s }; } return best; }
  spawn(hero) {
    if (this.car) return this.car; const p = this.spot(hero); if (!p) return null; const city = this.S.all.find(c => c.cross && Math.sign(c.ox) === Math.sign(p.X)); if (!city) return null; const c = this.S.guest(city); const [lx, lz] = city.L(p.X, p.z), s = Math.sign(lz) || 1; c.ditch(lx, lz, s, .30 + Math.random() * .22);
    this.car = c; this.h = p.h; this.sum = Math.round((2600 + Math.min(p.h, .6) * 3200 + Math.hypot(p.X - hero.x, p.z - hero.z) * 9) / 100) * 100; const m = this.man ||= (() => { const q = buildPerson(); city.group.add(q.g); return q; })(); if (m.g.parent !== city.group) city.group.add(m.g); m.g.visible = true; this.mp = [lx - 2.9, lz - s * .4]; return c;
  }
  done() { const c = this.car; this.car = null; this.t = 260 + Math.random() * 240; if (this.man) this.man.g.visible = false; return c; }
  update(dt, hero, play, rope) {
    const c = this.car; if (c) { if (!c.on || c.state !== 'ditch' && !c.tow) { this.done(); return; } const m = this.man, C = c.city, tied = !!c.tow; if (m.g.visible) { const [hx, hz] = C.L(hero.x, hero.z), t = G.uTime.value, [x, z] = this.mp, y = C.gr(x, z) + Math.min(.35, C.sample(x, z, this.q).m / .36), near = Math.hypot(hx - x, hz - z); m.g.position.set(x, y, z); m.g.rotation.y = Math.atan2(hx - x, hz - z); m.pose(tied ? 0 : t * 1.2, .03, !tied && near < 45 ? .55 + .4 * Math.sin(t * 6) : 0); if (tied && rope.S > .4) m.g.visible = false; } return; }
    if (!play || (this.t -= dt) > 0) return; this.t = 60; if (this.spawn(hero)) this.ctx.sos(this);
  }
}
