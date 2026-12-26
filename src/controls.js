/* Управление: клавиатура с переназначением, руль и педали на экране, наклон телефона, геймпады и рули */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), KEY = 'snow-game-opts';
export const ACTIONS = { fwd: ['Газ', 'KeyW'], back: ['Тормоз, назад', 'KeyS'], left: ['Влево', 'KeyA'], right: ['Вправо', 'KeyD'], hand: ['Ручной тормоз', 'ShiftLeft'], a: ['Рабочий орган', 'Space'], b: ['Высыпать, реагент', 'KeyF'], c: ['Задняя стрела', 'KeyG'], hook: ['Сцепка, трос', 'KeyH'], tip: ['Кузов прицепа, высыпать грунт', 'KeyT'], dig: ['Копать ковшом', 'KeyY'], ql: ['Отвал, труба влево; ковш назад', 'KeyQ'], qr: ['Отвал, труба вправо; ковш вперёд', 'KeyE'], bu: ['Ковш, стрела вверх', 'KeyU'], bd: ['Ковш, стрела вниз', 'KeyJ'], up: ['Передача выше', 'Period'], dn: ['Передача ниже', 'Comma'], lock: ['Блокировка дифференциала', 'KeyL'], next: ['Следующая машина', 'Tab'], radio: ['Диспетчер', 'KeyR'], cam: ['Камера', 'KeyV'], zone: ['Подсветка зоны', 'KeyZ'], heat: ['Толщина снега', 'KeyX'], snd: ['Звук', 'KeyM'], pause: ['Пауза', 'KeyP'] };
const ALT = { ArrowUp: 'fwd', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'pause' };
export const keyName = c => ({ Space: 'Пробел', ShiftLeft: 'Shift', ShiftRight: 'Shift справа', Period: '>', Comma: '<', Tab: 'Tab', Enter: 'Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[c] || c.replace(/^Key|^Digit/, ''));
/* раскладка обычного геймпада (standard) и запасная для рулей */
const PAD = { 0: 'a', 1: 'b', 2: 'c', 3: 'cam', 8: 'radio', 9: 'pause', 10: 'lock', 12: 'up', 13: 'dn', 14: 'zone', 15: 'next' };
const DEF = { steer: 'wheel', size: 1, sens: 1, gear: 'auto', vib: true, tra: true, voice: true, camS: 1, wsize: 1, wop: .95, fps: false, ping: true, tips: 0, lay: {}, keys: {}, axes: null, padB: {} };

/* Ход экранного руля в одну сторону, градусов (полтора оборота от упора до упора), и мягкий отклик около центра */
export const LOCK = 270;
const soft = (v, k = .5) => { const a = Math.min(1, Math.abs(v)); return Math.sign(v) * a * (1 - k + k * a * a); };
const ZERO = { gas: 0, brake: 0, q: 0, sx: 0, sy: 0, bl: 0, bt: 0, hs: 0, hr: 0, hy: 0 };
export const GEAR = ['P', 'R', 'N', 'D'];
export class Controls {
  constructor(api) {
    this.api = api; this.keys = {}; this.t = { ...ZERO }; this.sel = 'D'; this.ang = 0; this.av = 0; this.vis = 0; this.kx = 0; this.gx = 0; this.held = false; this.gy = 0; this.gy0 = null; this.gyOn = false; this.pb = {}; this.bind = null;
    try { this.o = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { this.o = { ...DEF }; }
    addEventListener('keydown', e => this.down(e)); addEventListener('keyup', e => { const a = this.map(e.code); if (a) this.keys[a] = false; }); addEventListener('blur', () => { this.keys = {}; this.release(); }); addEventListener('gamepadconnected', e => api.toast(`Подключено: ${e.gamepad.id.split('(')[0].trim()}`));
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.o)); } catch { /* приватный режим */ } }
  code(a) { return this.o.keys[a] || ACTIONS[a][1]; }
  map(c) { for (const a in ACTIONS) if (this.code(a) === c) return a; return ALT[c] || null; }
  release() { Object.assign(this.t, ZERO); this.held = false; }
  get rev() { return this.sel === 'R'; }
  setGear(g) { if (this.sel === g) return; this.sel = g; this.buzz(18); this.api.gear?.(g); this.paint(); }
  dash(m) { return this.sel === 'P' ? 'P' : this.sel === 'N' ? 'N' : m.v < -.2 || this.rev ? 'R' : (this.o.gear === 'manual' ? 'M' : 'D') + m.gear; }
  down(e) {
    if (this.bind) { e.preventDefault(); const b = this.bind; this.bind = null; if (e.code !== 'Escape') { for (const a in ACTIONS) if (a !== b.a && this.code(a) === e.code) this.o.keys[a] = this.code(b.a); this.o.keys[b.a] = e.code; this.save(); } b.done(); return; }
    const el = document.activeElement; if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(el?.tagName || '') && e.code !== 'Escape') return; const c = e.code, a = this.map(c), m = this.api.mode(), play = m === 'play';
    if (play && (a || c === 'Space' || c === 'Tab')) { e.preventDefault(); if (el instanceof HTMLButtonElement && c !== 'Enter') el.blur(); } if (e.repeat) return; if (a) this.keys[a] = true;
    if (play && /^Digit[1-4]$/.test(c)) this.api.pick(+c[5] - 1); if (play && c === 'Enter' && (!(el instanceof HTMLButtonElement) || el.id === 'done')) { e.preventDefault(); this.api.finish(); } if (a) this.fire(a);
  }
  fire(a) { const A = this.api, m = A.mode(); if (a === 'pause') return A.pause(m === 'play'); if (a === 'snd') return A.sound(); if (m !== 'play') return; ({ a: () => A.act('a'), b: () => A.act('b'), c: () => A.act('c'), hook: () => A.act('hook'), tip: () => A.act('tip'), dig: () => A.act('dig'), up: () => A.shift(1), dn: () => A.shift(-1), lock: () => A.lock(), next: () => A.next(), radio: () => A.radio(), cam: () => A.camera(), zone: () => A.zone(), heat: () => A.heat() })[a]?.(); }
  buzz(ms) { if (!this.o.vib) return; try { navigator.vibrate?.(ms); for (const p of navigator.getGamepads?.() || []) p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms * 2, strongMagnitude: .7, weakMagnitude: .4 }); } catch { /* устройство без вибрации */ } }

  /* наклон телефона */
  async gyro(on) { if (!on) { this.gyOn = false; removeEventListener('deviceorientation', this._g); return true; } const D = globalThis.DeviceOrientationEvent; if (!D) return false; if (D.requestPermission) { try { if (await D.requestPermission() !== 'granted') return false; } catch { return false; } } this._g ||= e => { const a = screen.orientation?.angle ?? globalThis.orientation ?? 0; let v = a === 90 ? e.beta : a === 270 || a === -90 ? -e.beta : e.gamma; if (v == null) return; this.gyRaw = v; if (this.gy0 === null) this.gy0 = v; this.gy = clamp((v - this.gy0) / 34, -1, 1); }; removeEventListener('deviceorientation', this._g); addEventListener('deviceorientation', this._g); this.gyOn = true; this.gy0 = null; return true; }
  center() { this.gy0 = this.gyRaw ?? null; }

  /* геймпад или руль: возвращает оси, кнопки обрабатывает сам */
  pad() {
    const r = { x: 0, gas: 0, brake: 0, q: 0, on: false }; let ps = []; try { ps = navigator.getGamepads?.() || []; } catch { /* запрещено в iframe */ }
    for (const p of ps) {
      if (!p || !p.connected) continue; const dz = (v, d = .1) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d), bt = i => p.buttons[i]?.value || 0, A = this.o.axes; r.on = true;
      if (A && A.id === p.id) { const g = (k, two) => { const q = A[k]; if (!q) return 0; const v = ((p.axes[q.i] ?? 0) - q.rest) / (q.to - q.rest || 1); return two ? clamp(v, -1, 1) : clamp(v, 0, 1); }; r.x += dz(g('steer', true), .015); r.gas += g('gas') > .04 ? g('gas') : 0; r.brake += g('brake') > .04 ? g('brake') : 0; }
      else if (p.mapping === 'standard') { r.x += soft(dz(p.axes[0] || 0), .6); r.gas += bt(7); r.brake += bt(6); r.q += bt(5) - bt(4); this.api.look(dz(p.axes[2] || 0, .15), dz(p.axes[3] || 0, .15)); if (bt(11) > .5) this.api.look(0, 0, true); }
      else { r.x += dz(p.axes[0] || 0, .02); const v = [2, 5].map(i => p.axes[i] ?? 1); r.gas += v[0] < .92 && v[0] !== 0 ? (1 - v[0]) / 2 : 0; r.brake += v[1] < .92 && v[1] !== 0 ? (1 - v[1]) / 2 : 0; }
      p.buttons.forEach((b, i) => { const k = p.index + ':' + i, was = this.pb[k]; this.pb[k] = b.pressed; if (b.pressed && !was) { if (this.bindPad) { const f = this.bindPad; this.bindPad = null; f(i); return; } const a = this.o.padB[i] || (p.mapping === 'standard' || !A ? PAD[i] : null); if (a) this.fire(a); } });
    }
    r.gas = clamp(r.gas, 0, 1); r.brake = clamp(r.brake, 0, 1); return r;
  }
  /* мастер осей руля: сначала покой, затем ход до упора */
  learn(k, done) { const get = () => [...(navigator.getGamepads?.() || [])].filter(Boolean), base = get().map(p => [...p.axes]); if (!base.length) return done(false); const t0 = performance.now(); let best = null; const f = () => { get().forEach((p, n) => p.axes.forEach((v, i) => { const d = Math.abs(v - (base[n]?.[i] ?? 0)); if (d > .35 && (!best || d > best.d)) best = { d, i, to: v, rest: base[n][i], id: p.id }; })); if (performance.now() - t0 < 3200) return requestAnimationFrame(f); if (!best) return done(false); const A = this.o.axes?.id === best.id ? this.o.axes : { id: best.id }; A[k] = { i: best.i, to: best.to, rest: k === 'steer' ? 0 : best.rest }; this.o.axes = A; this.save(); done(true); }; f(); }

  read(dt) {
    const K = a => this.keys[a] ? 1 : 0, t = this.t, o = this.o, p = this.pad(); if (!this.held) { /* возврат к центру: на ходу руль сам плавно раскручивается, на месте почти стоит, можно перехватить */ const v = Math.abs(this.api.speed?.() ?? 3), k = clamp(.12 + v / 2.5, 0, 1), rate = -clamp(this.ang * 3.4, -430, 430) * k; this.av += (rate - this.av) * (1 - Math.exp(-dt * 9)); this.ang += this.av * dt; if (Math.abs(this.ang) < .5 && Math.abs(this.av) < 8) this.ang = this.av = 0; } else this.av = 0;
    this.vis += (this.ang - this.vis) * (1 - Math.exp(-dt * 18));
    /* упор руля чувствуется: короткий отклик, когда игрок довёл руль до предела (автовозврат не вибрирует) */ { const up = Math.abs(this.ang) >= LOCK - .5; if (up && !this.lk && this.held) this.buzz(14); this.lk = up; }
    if (K('fwd') && this.sel !== 'D' || K('back') && (this.sel === 'P' || this.sel === 'N') || o.steer === 'stick' && t.sy && this.sel !== 'D') this.setGear('D');
    const wheel = soft(clamp(this.vis / LOCK * o.sens, -1, 1)), sx = o.steer === 'stick' ? soft(t.sx, .6) : 0, kt = K('right') - K('left'); /* клавиши крутят руль постепенно, а не бросают его в упор */ { const d = kt - this.kx, r = (kt === 0 || kt * this.kx < 0 ? 3.2 : 1.25) * dt; this.kx += clamp(d, -r, r); }
    { const g = o.steer === 'gyro' && this.gyOn ? this.gy * o.sens : 0, a = Math.abs(g) < .04 ? 0 : (g - Math.sign(g) * .04) / .96; this.gx += (soft(clamp(a, -1, 1), .55) - this.gx) * (1 - Math.exp(-dt * 7)); } const x = clamp(this.kx + wheel + sx + this.gx + p.x, -1, 1);
    let y = K('fwd') - K('back') + (o.steer === 'stick' ? t.sy : 0); const gas = clamp(t.gas + p.gas, 0, 1); y += gas * (this.rev ? -1 : 1); const nt = this.sel === 'P' || this.sel === 'N'; const brake = clamp(t.brake + p.brake, 0, 1); this.pdown = gas > .05 || brake > .05;
    return { x, wa: clamp(o.steer === 'wheel' ? this.kx + this.vis / LOCK + p.x : x, -1, 1), y: clamp(y, -1, 1), q: clamp(K('qr') - K('ql') + t.q + p.q, -1, 1), brake, hand: this.sel === 'P' || !!K('hand'), back: this.rev, neutral: nt, tra: o.tra, manual: o.gear === 'manual', bl: clamp(K('bu') - K('bd') + t.bl, -1, 1), bt: t.bt, hs: t.hs, hr: t.hr, hy: t.hy, lx: this.lv ? this.lv.x : 0, ly: this.lv ? this.lv.y : 0, lp: this.lp || 0 };
  }

  /* экранные органы управления */
  mount(root) {
    const $ = q => root.querySelector(q), w = $('#wheel'), S = w; let id = null, last = 0; const at = e => { const r = w.getBoundingClientRect(), X = e.clientX - r.left - r.width / 2, Y = e.clientY - r.top - r.height / 2; return Math.hypot(X, Y) < r.width * .11 ? null : Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; };
    w.onpointerdown = e => { if (this.edit) return; id = e.pointerId; w.setPointerCapture(id); last = at(e); this.held = true; this.api.wake(); }; w.onpointermove = e => { if (e.pointerId !== id) return; const a = at(e); if (a === null) { last = null; return; } if (last === null) { last = a; return; } let d = a - last; if (d > 180) d -= 360; if (d < -180) d += 360; last = a; this.ang = clamp(this.ang + d, -LOCK, LOCK); w.setAttribute('aria-valuenow', Math.round(this.ang)); }; w.onpointerup = w.onpointercancel = e => { if (e.pointerId === id) { id = null; this.held = false; } }; this.w = S;
    const pedal = (el, k) => { const f = e => { const r = el.getBoundingClientRect(), v = clamp(.4 + .75 * (1 - (e.clientY - r.top) / r.height), .4, 1); this.t[k] = v; el.style.setProperty('--p', v); el.classList.add('dn'); }; let pid = null; el.onpointerdown = e => { if (this.edit) return; pid = e.pointerId; el.setPointerCapture(pid); this.buzz(8); f(e); this.api.wake(); }; el.onpointermove = e => { if (e.pointerId === pid) f(e); }; el.onpointerup = el.onpointercancel = e => { if (e.pointerId !== pid) return; pid = null; this.t[k] = 0; el.style.setProperty('--p', 0); el.classList.remove('dn'); }; };
    pedal($('#pGas'), 'gas'); pedal($('#pBrake'), 'brake');
    { const L = $('#lev'); let lp = null; const f = e => { const q = L.getBoundingClientRect(); this.setGear(GEAR[clamp(Math.floor((e.clientY - q.top) / q.height * 4), 0, 3)]); }; L.onpointerdown = e => { if (this.edit) return; lp = e.pointerId; L.setPointerCapture(lp); this.api.wake(); f(e); }; L.onpointermove = e => { if (e.pointerId === lp) f(e); }; L.onpointerup = L.onpointercancel = () => { lp = null; }; }
    $('#gUp').onclick = () => this.fire('up'); $('#gDn').onclick = () => this.fire('dn');
    /* рычаг ковша: x и y от -1 до 1, пружинит к центру; lp — пара осей (0: стрела и поворот, 1: рукоять и ковш) */
    this.lv = { x: 0, y: 0 }; this.lp = 0;
    root.querySelectorAll('.ilev').forEach(L => { const nub = L.firstElementChild; let lid = null; const mv = e => { if (e.pointerId !== lid) return; const r = L.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = -(e.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } nub.style.transform = `translate(${x * 34}px,${-y * 34}px)`; const d = v => Math.abs(v) < .1 ? 0 : (v - Math.sign(v) * .1) / .9; this.lv = { x: d(x), y: d(y) }; }; const up = () => { lid = null; this.lv = { x: 0, y: 0 }; nub.style.transform = ''; }; L.onpointerdown = e => { if (this.edit) return; lid = e.pointerId; try { L.setPointerCapture(lid); } catch { /* указатель уже отпущен */ } this.buzz(6); this.api.wake(); mv(e); }; L.onpointermove = mv; L.onpointerup = L.onpointercancel = up; });
    const j = $('#joy'), nub = j.firstElementChild; let jp = null; const mv = e => { if (e.pointerId !== jp) return; const r = j.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } nub.style.transform = `translate(${x * 38}px,${y * 38}px)`; const d = v => Math.abs(v) < .14 ? 0 : (v - Math.sign(v) * .14) / .86; this.t.sx = d(x); this.t.sy = -d(y); };
    j.onpointerdown = e => { if (this.edit) return; jp = e.pointerId; j.setPointerCapture(jp); this.api.wake(); mv(e); }; j.onpointermove = mv; j.onpointerup = j.onpointercancel = () => { jp = null; this.t.sx = this.t.sy = 0; nub.style.transform = ''; };
    /* перестановка кнопок */
    root.querySelectorAll('[data-move]').forEach(el => { let s = null; el.addEventListener('pointerdown', e => { if (!this.edit) return; e.preventDefault(); e.stopPropagation(); const l = this.o.lay[el.dataset.move] || [0, 0]; s = { x: e.clientX, y: e.clientY, l, id: e.pointerId }; el.setPointerCapture(e.pointerId); }, true); el.addEventListener('pointermove', e => { if (!s || e.pointerId !== s.id) return; const r = el.getBoundingClientRect(); let nx = s.l[0] + (e.clientX - s.x) / innerWidth * 100, ny = s.l[1] + (e.clientY - s.y) / innerHeight * 100; this.o.lay[el.dataset.move] = [nx, ny]; this.apply(); const q = el.getBoundingClientRect(), fx = Math.max(4 - q.left, 0) + Math.min(innerWidth - 4 - q.right, 0), fy = Math.max(4 - q.top, 0) + Math.min(innerHeight - 4 - q.bottom, 0); if (fx || fy) { this.o.lay[el.dataset.move] = [nx + fx / innerWidth * 100, ny + fy / innerHeight * 100]; this.apply(); } }, true); const up = () => { if (s) { s = null; this.save(); } }; el.addEventListener('pointerup', up, true); el.addEventListener('pointercancel', up, true); });
    this.root = root; this.apply();
  }
  insets() { const p = this._p ||= document.body.appendChild(Object.assign(document.createElement('i'), { style: 'position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left)' })), c = getComputedStyle(p); return Math.max(14, parseFloat(c.paddingLeft) || 0) + Math.max(14, parseFloat(c.paddingRight) || 0); }
  apply() { const o = this.o, b = document.body; const W = innerWidth - this.insets(), ks = o.size * clamp(Math.min(innerHeight / 385, W / 762), .7, 1.22), stick = o.steer === 'stick', man = o.gear === 'manual' ? 53 : 0; b.style.setProperty('--ks', ks.toFixed(3));
    /* приборы занимают место, которое осталось между рулём и рычагами: не влезли боковые шкалы, остаётся круглая */ { const t = b.classList.contains('touch'), av = t ? W - ks * ((stick ? 146 + 162 : 164 * o.wsize + 318) + man) - 10 : W, z = Math.min(t ? ks : 1.15, av / 288), full = z > .72; b.dataset.gau = full ? '1' : '0'; b.style.setProperty('--gz', (full ? z : Math.max(.5, Math.min(ks, av / 116))).toFixed(3)); } b.style.setProperty('--ws', o.wsize); b.dataset.steer = o.steer; b.dataset.gear = o.gear; this.root?.querySelectorAll('[data-move]').forEach(el => { const l = o.lay[el.dataset.move] || [0, 0]; el.style.translate = `${l[0]}vw ${l[1]}vh`; }); this._r = null; this.paint(); }
  paint() { const L = document.getElementById('lev'); if (!L) return; L.dataset.g = this.sel; L.style.setProperty('--i', GEAR.indexOf(this.sel)); L.querySelectorAll('b').forEach(b => b.classList.toggle('on', b.dataset.g === this.sel)); }
  /* место руля на экране, чтобы трёхмерная модель легла точно под палец */
  wheelRect() { if (!this.w || this.o.steer !== 'wheel' || !document.body.classList.contains('touch')) return null; const n = performance.now(); if (!this._r || n - this._t > 400 || this.edit) { const q = this.w.getBoundingClientRect(); this._r = { x: q.left, y: q.top, w: q.width, h: q.height }; this._t = n; } return this._r.w > 4 ? this._r : null; }
  frame() { }
}
