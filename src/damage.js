/* Ломаемое имущество: знаки, фонари, секции забора, щиты, шлагбаумы. Слабый удар гнёт, сильный валит.
   Поваленное остаётся лежать и запоминается, городская служба восстанавливает его через полтора суток. */
import * as THREE from 'three';
import { clamp, lerp, ground } from './common.js';
export const KINDS = { sign: { n: 'дорожный знак', v: .9, L: 2.6, fine: 1500 }, lamp: { n: 'фонарь', v: 2.3, L: 6.5, fine: 7000 }, fence: { n: 'забор', v: .8, L: .9, fine: 900 }, board: { n: 'рекламный щит', v: .8, L: 1, fine: 1800 }, flag: { n: 'угловой флажок', v: .4, L: 1.4, fine: 400 }, boom: { n: 'шлагбаум', v: 1.0, L: 1.1, fine: 2500 } };
const REPAIR = 36, UP = new THREE.Vector3(), Q = new THREE.Quaternion();
export class Damage {
  constructor(ctx, site, rec, now, regr) {
    this.ctx = ctx; this.site = site; this.rec = rec; this.now = now; this.regr = regr; this.act = []; let dirty = false;
    site.breaks.forEach((b, i) => { b.i = i; b.dm = this; b.q0 = b.g.quaternion.clone(); b.a = 0; b.w = 0; b.fell = false; for (const o of b.hits) o.brk = b; const r = rec[i]; if (!r) return; if (now() - r[3] > REPAIR || now() < r[3]) { delete rec[i]; return; } b.a = r[0]; b.dx = r[1]; b.dz = r[2]; b.up = r[4] || 0; if (b.a > 1) { this.drop(b); if (b.solid) dirty = true; } this.pose(b); }); if (dirty) regr(null);
  }
  /* упавшее ложится на снег, а не на землю под ним */
  pose(b) { b.gy ??= b.g.position.y; if (b.kind !== 'boom') b.g.position.y = b.gy + (b.up || 0) * clamp(b.a / 1.4, 0, 1) ** 2; if (b.kind === 'boom') { const k = b.a / 1.47; b.y0 ??= b.g.position.y; b.g.position.y = lerp(b.y0, .12, k); b.g.rotation.set(0, b.dx * .35 * k, .3 * k); return; } UP.set(b.dz, 0, -b.dx).normalize(); b.g.quaternion.copy(Q.setFromAxisAngle(UP, b.a)).multiply(b.q0); }
  drop(b) { b.fell = true; for (const o of b.hits) o.off = 1; for (const c of b.caps || []) c.visible = false; if (b.lamp) b.lamp.off = 1; if (b.bulb) b.bulb.visible = false; }
  /* бригада восстановила сломанное, пока вас не было рядом */
  repair(x, z) { let n = 0; for (const b of this.site.breaks) { const r = this.rec[b.i]; if (!r || this.now() - r[3] < REPAIR || Math.hypot(b.x - x, b.z - z) < 45) continue; delete this.rec[b.i]; b.fell = false; b.a = b.w = b.up = 0; b.g.quaternion.copy(b.q0); b.g.position.y = b.gy ?? b.g.position.y; for (const o of b.hits) o.off = 0; for (const c of b.caps || []) c.visible = true; if (b.lamp) b.lamp.off = 0; if (b.bulb) b.bulb.visible = true; if (b.solid) n = 1; } if (n) this.regr(null); }
  puffs(b, dx, dz) { const f = this.ctx.fx, y = ground(b.x, b.z), L = KINDS[b.kind].L; for (let i = 0; i < 5; i++) f.puff(b.x + (Math.random() - .5), y + L * (.3 + Math.random() * .7), b.z + (Math.random() - .5), dx * .6, -.4, dz * .6, .22, .9, .5); }
  /* v — скорость сближения, m — машина. Повалили — возвращает штраф и слова, удар слабый — null */
  smash(o, v, m) {
    const b = o.brk, K = KINDS[b.kind]; if (b.fell || v * clamp(m.s.M / 8, .6, 1.5) < K.v) return null; const e = v * clamp(m.s.M / 8, .6, 1.5), s = Math.sign(m.v) || 1, dx = Math.sin(m.yaw) * s, dz = Math.cos(m.yaw) * s; b.dx = dx; b.dz = dz; this.puffs(b, dx, dz);
    this.drop(b); b.w = .5 + Math.min(1.6, e * .4); this.act.push(b); const L = K.L, q = (k) => this.ctx.sim.sample(b.x + dx * L * k, b.z + dz * L * k).h || 0, h = Math.max(q(.35), q(.7)); b.up = clamp(q(.1) * .7, 0, .5); b.lie = clamp(1.47 - Math.atan2(Math.max(0, h - b.up) * .9, L * .6), 1.05, 1.47); this.rec[b.i] = [b.lie, dx, dz, this.now(), b.up]; this.ctx.snd.grain(320, 3, .5, .5, .1); if (b.solid) this.regr(b); return { fine: K.fine, name: `снесён ${K.n}` };
  }
  bend(o, v, m) { const b = o.brk, K = KINDS[b.kind]; if (b.fell) return null; const s = Math.sign(m.v) || 1; b.dx = Math.sin(m.yaw) * s; b.dz = Math.cos(m.yaw) * s; this.puffs(b, b.dx, b.dz); if (b.kind !== 'boom') { b.a = clamp(b.a + .05 + v / K.v * .16, 0, .4); this.pose(b); this.rec[b.i] = [b.a, b.dx, b.dz, this.now()]; } return { fine: Math.round(K.fine * .3 / 100) * 100, name: `погнут ${K.n}` }; }
  update(dt) {
    for (const b of this.act) { const L = KINDS[b.kind].L; b.w += 9.81 / L * Math.sin(b.a + .12) * 1.1 * dt; b.a += b.w * dt; if (b.a > b.lie) { b.a = b.lie; if (b.w > .7) { const x = b.x + b.dx * L * .8, z = b.z + b.dz * L * .8, n = 6 + L * 2; for (let i = 0; i < n; i++) { const k = Math.random() * L * 1.1; this.ctx.fx.puff(b.x + b.dx * k, ground(x, z) + .15, b.z + b.dz * k, (Math.random() - .5) * 1.6, .7, (Math.random() - .5) * 1.6, .3, 1.1, .45); } this.ctx.snd.thump(.7, .4); this.ctx.snd.grain(900, 5, .22, .3); } b.w *= -.22; if (Math.abs(b.w) < .12) b.done = 1; } this.pose(b); }
    this.act = this.act.filter(b => !b.done);
  }
}
