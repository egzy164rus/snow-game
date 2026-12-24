/* Управление: клавиатура с переназначением, руль и педали на экране, наклон телефона, геймпады и рули */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), KEY = 'snow-game-opts';
export const ACTIONS = { fwd: ['Газ', 'KeyW'], back: ['Тормоз, назад', 'KeyS'], left: ['Влево', 'KeyA'], right: ['Вправо', 'KeyD'], hand: ['Ручной тормоз', 'ShiftLeft'], a: ['Рабочий орган', 'Space'], b: ['Высыпать, реагент', 'KeyF'], c: ['Задняя стрела', 'KeyG'], ql: ['Отвал или труба влево', 'KeyQ'], qr: ['Отвал или труба вправо', 'KeyE'], up: ['Передача выше', 'Period'], dn: ['Передача ниже', 'Comma'], lock: ['Блокировка дифференциала', 'KeyL'], next: ['Следующая машина', 'Tab'], radio: ['Диспетчер', 'KeyR'], cam: ['Камера', 'KeyV'], zone: ['Подсветка зоны', 'KeyZ'], heat: ['Толщина снега', 'KeyX'], snd: ['Звук', 'KeyM'], pause: ['Пауза', 'KeyP'] };
const ALT = { ArrowUp: 'fwd', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'pause' };
export const keyName = c => ({ Space: 'Пробел', ShiftLeft: 'Shift', ShiftRight: 'Shift справа', Period: '>', Comma: '<', Tab: 'Tab', Enter: 'Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[c] || c.replace(/^Key|^Digit/, ''));
/* раскладка обычного геймпада (standard) и запасная для рулей */
const PAD = { 0: 'a', 1: 'b', 2: 'c', 3: 'cam', 8: 'radio', 9: 'pause', 10: 'lock', 12: 'up', 13: 'dn', 14: 'zone', 15: 'next' };
const DEF = { steer: 'wheel', size: 1, sens: 1, gear: 'auto', vib: true, voice: true, camS: 1, layout: {}, keys: {}, axes: null, padB: {} };

export class Controls {
  constructor(api) {
    this.api = api; this.keys = {}; this.t = { x: 0, gas: 0, brake: 0, q: 0, sx: 0, sy: 0 }; this.rev = false; this.hand = false; this.ang = 0; this.held = false; this.gy = 0; this.gy0 = null; this.gyOn = false; this.pb = {}; this.bind = null;
    try { this.o = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { this.o = { ...DEF }; }
    addEventListener('keydown', e => this.down(e)); addEventListener('keyup', e => { const a = this.map(e.code); if (a) this.keys[a] = false; }); addEventListener('blur', () => { this.keys = {}; this.release(); }); addEventListener('gamepadconnected', e => api.toast(`Подключено: ${e.gamepad.id.split('(')[0].trim()}`));
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.o)); } catch { /* приватный режим */ } }
  code(a) { return this.o.keys[a] || ACTIONS[a][1]; }
  map(c) { for (const a in ACTIONS) if (this.code(a) === c) return a; return ALT[c] || null; }
  release() { Object.assign(this.t, { x: 0, gas: 0, brake: 0, q: 0, sx: 0, sy: 0 }); this.held = false; }
  down(e) {
    if (this.bind) { e.preventDefault(); const b = this.bind; this.bind = null; if (e.code !== 'Escape') { for (const a in ACTIONS) if (a !== b.a && this.code(a) === e.code) this.o.keys[a] = this.code(b.a); this.o.keys[b.a] = e.code; this.save(); } b.done(); return; }
    const el = document.activeElement; if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(el?.tagName || '') && e.code !== 'Escape') return; const c = e.code, a = this.map(c), m = this.api.mode(), play = m === 'play';
    if (play && (a || c === 'Space' || c === 'Tab')) { e.preventDefault(); if (el instanceof HTMLButtonElement && c !== 'Enter') el.blur(); } if (e.repeat) return; if (a) this.keys[a] = true;
    if (play && /^Digit[1-4]$/.test(c)) this.api.pick(+c[5] - 1); if (play && c === 'Enter' && (!(el instanceof HTMLButtonElement) || el.id === 'done')) { e.preventDefault(); this.api.finish(); } if (a) this.fire(a);
  }
  fire(a) { const A = this.api, m = A.mode(); if (a === 'pause') return A.pause(m === 'play'); if (a === 'snd') return A.sound(); if (m !== 'play') return; ({ a: () => A.act('a'), b: () => A.act('b'), c: () => A.act('c'), up: () => A.shift(1), dn: () => A.shift(-1), lock: () => A.lock(), next: () => A.next(), radio: () => A.radio(), cam: () => A.camera(), zone: () => A.zone(), heat: () => A.heat() })[a]?.(); }
  buzz(ms) { if (!this.o.vib) return; try { navigator.vibrate?.(ms); for (const p of navigator.getGamepads?.() || []) p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms * 2, strongMagnitude: .7, weakMagnitude: .4 }); } catch { /* устройство без вибрации */ } }

  /* наклон телефона */
  async gyro(on) { if (!on) { this.gyOn = false; removeEventListener('deviceorientation', this._g); return true; } const D = globalThis.DeviceOrientationEvent; if (!D) return false; if (D.requestPermission) { try { if (await D.requestPermission() !== 'granted') return false; } catch { return false; } } this._g ||= e => { const a = screen.orientation?.angle ?? globalThis.orientation ?? 0; let v = a === 90 ? e.beta : a === 270 || a === -90 ? -e.beta : e.gamma; if (v == null) return; this.gyRaw = v; if (this.gy0 === null) this.gy0 = v; this.gy = clamp((v - this.gy0) / 26, -1, 1); }; removeEventListener('deviceorientation', this._g); addEventListener('deviceorientation', this._g); this.gyOn = true; this.gy0 = null; return true; }
  center() { this.gy0 = this.gyRaw ?? null; }

  /* геймпад или руль: возвращает оси, кнопки обрабатывает сам */
  pad() {
    const r = { x: 0, gas: 0, brake: 0, q: 0, on: false }; let ps = []; try { ps = navigator.getGamepads?.() || []; } catch { /* запрещено в iframe */ }
    for (const p of ps) {
      if (!p || !p.connected) continue; const dz = (v, d = .1) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d), bt = i => p.buttons[i]?.value || 0, A = this.o.axes; r.on = true;
      if (A && A.id === p.id) { const g = (k, two) => { const q = A[k]; if (!q) return 0; const v = ((p.axes[q.i] ?? 0) - q.rest) / (q.to - q.rest || 1); return two ? clamp(v, -1, 1) : clamp(v, 0, 1); }; r.x += dz(g('steer', true), .015); r.gas += g('gas') > .04 ? g('gas') : 0; r.brake += g('brake') > .04 ? g('brake') : 0; }
      else if (p.mapping === 'standard') { r.x += dz(p.axes[0] || 0); r.gas += bt(7); r.brake += bt(6); r.q += bt(5) - bt(4); this.api.look(dz(p.axes[2] || 0, .15), dz(p.axes[3] || 0, .15)); if (bt(11) > .5) this.api.look(0, 0, true); }
      else { r.x += dz(p.axes[0] || 0, .02); const v = [2, 5].map(i => p.axes[i] ?? 1); r.gas += v[0] < .92 && v[0] !== 0 ? (1 - v[0]) / 2 : 0; r.brake += v[1] < .92 && v[1] !== 0 ? (1 - v[1]) / 2 : 0; }
      p.buttons.forEach((b, i) => { const k = p.index + ':' + i, was = this.pb[k]; this.pb[k] = b.pressed; if (b.pressed && !was) { if (this.bindPad) { const f = this.bindPad; this.bindPad = null; f(i); return; } const a = this.o.padB[i] || (p.mapping === 'standard' || !A ? PAD[i] : null); if (a) this.fire(a); } });
    }
    r.gas = clamp(r.gas, 0, 1); r.brake = clamp(r.brake, 0, 1); return r;
  }
  /* мастер осей руля: сначала покой, затем ход до упора */
  learn(k, done) { const get = () => [...(navigator.getGamepads?.() || [])].filter(Boolean), base = get().map(p => [...p.axes]); if (!base.length) return done(false); const t0 = performance.now(); let best = null; const f = () => { get().forEach((p, n) => p.axes.forEach((v, i) => { const d = Math.abs(v - (base[n]?.[i] ?? 0)); if (d > .35 && (!best || d > best.d)) best = { d, i, to: v, rest: base[n][i], id: p.id }; })); if (performance.now() - t0 < 3200) return requestAnimationFrame(f); if (!best) return done(false); const A = this.o.axes?.id === best.id ? this.o.axes : { id: best.id }; A[k] = { i: best.i, to: best.to, rest: k === 'steer' ? 0 : best.rest }; this.o.axes = A; this.save(); done(true); }; f(); }

  read(dt) {
    const K = a => this.keys[a] ? 1 : 0, t = this.t, o = this.o, p = this.pad(); if (!this.held) { this.ang *= Math.exp(-dt * 9); if (Math.abs(this.ang) < .4) this.ang = 0; }
    const wheel = clamp(this.ang / 140 * o.sens, -1, 1), sx = o.steer === 'stick' ? t.sx : 0, gy = o.steer === 'gyro' && this.gyOn ? clamp(this.gy * o.sens * 1.15, -1, 1) : 0, x = clamp(K('right') - K('left') + wheel + sx + gy + p.x, -1, 1);
    let y = K('fwd') - K('back') + (o.steer === 'stick' ? t.sy : 0); const gas = clamp(t.gas + p.gas, 0, 1); y += gas * (this.rev ? -1 : 1); const brake = clamp(t.brake + p.brake, 0, 1); this.pdown = gas > .05 || brake > .05;
    return { x, y: clamp(y, -1, 1), q: clamp(K('qr') - K('ql') + t.q + p.q, -1, 1), brake, hand: this.hand || !!K('hand'), manual: o.gear === 'manual' };
  }

  /* экранные органы управления */
  mount(root) {
    const $ = q => root.querySelector(q), w = $('#wheel'), hub = w.firstElementChild; let id = null, last = 0; const at = e => { const r = w.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; };
    w.onpointerdown = e => { if (this.edit) return; id = e.pointerId; w.setPointerCapture(id); last = at(e); this.held = true; this.api.wake(); }; w.onpointermove = e => { if (e.pointerId !== id) return; const a = at(e); let d = a - last; if (d > 180) d -= 360; if (d < -180) d += 360; last = a; this.ang = clamp(this.ang + d, -140, 140); }; w.onpointerup = w.onpointercancel = e => { if (e.pointerId === id) { id = null; this.held = false; } }; this.hub = hub;
    const pedal = (el, k) => { const f = e => { const r = el.getBoundingClientRect(), v = clamp(.4 + .75 * (1 - (e.clientY - r.top) / r.height), .4, 1); this.t[k] = v; el.style.setProperty('--p', v); }; let pid = null; el.onpointerdown = e => { if (this.edit) return; pid = e.pointerId; el.setPointerCapture(pid); f(e); this.api.wake(); }; el.onpointermove = e => { if (e.pointerId === pid) f(e); }; el.onpointerup = el.onpointercancel = e => { if (e.pointerId !== pid) return; pid = null; this.t[k] = 0; el.style.setProperty('--p', 0); }; };
    pedal($('#pGas'), 'gas'); pedal($('#pBrake'), 'brake');
    $('#pRev').onclick = () => { if (this.edit) return; this.rev = !this.rev; this.api.wake(); this.paint(); }; $('#pHand').onclick = () => { if (this.edit) return; this.hand = !this.hand; this.buzz(15); this.paint(); }; $('#gUp').onclick = () => this.fire('up'); $('#gDn').onclick = () => this.fire('dn'); $('#pLock').onclick = () => { if (!this.edit) this.fire('lock'); };
    const j = $('#joy'), nub = j.firstElementChild; let jp = null; const mv = e => { if (e.pointerId !== jp) return; const r = j.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } nub.style.transform = `translate(${x * 38}px,${y * 38}px)`; const d = v => Math.abs(v) < .14 ? 0 : (v - Math.sign(v) * .14) / .86; this.t.sx = d(x); this.t.sy = -d(y); };
    j.onpointerdown = e => { if (this.edit) return; jp = e.pointerId; j.setPointerCapture(jp); this.api.wake(); mv(e); }; j.onpointermove = mv; j.onpointerup = j.onpointercancel = () => { jp = null; this.t.sx = this.t.sy = 0; nub.style.transform = ''; };
    /* перестановка кнопок */
    root.querySelectorAll('[data-move]').forEach(el => { let s = null; el.addEventListener('pointerdown', e => { if (!this.edit) return; e.preventDefault(); e.stopPropagation(); const l = this.o.layout[el.dataset.move] || [0, 0]; s = { x: e.clientX, y: e.clientY, l, id: e.pointerId }; el.setPointerCapture(e.pointerId); }, true); el.addEventListener('pointermove', e => { if (!s || e.pointerId !== s.id) return; const r = el.getBoundingClientRect(); let nx = s.l[0] + (e.clientX - s.x) / innerWidth * 100, ny = s.l[1] + (e.clientY - s.y) / innerHeight * 100; this.o.layout[el.dataset.move] = [nx, ny]; this.apply(); const q = el.getBoundingClientRect(), fx = Math.max(4 - q.left, 0) + Math.min(innerWidth - 4 - q.right, 0), fy = Math.max(4 - q.top, 0) + Math.min(innerHeight - 4 - q.bottom, 0); if (fx || fy) { this.o.layout[el.dataset.move] = [nx + fx / innerWidth * 100, ny + fy / innerHeight * 100]; this.apply(); } }, true); const up = () => { if (s) { s = null; this.save(); } }; el.addEventListener('pointerup', up, true); el.addEventListener('pointercancel', up, true); });
    this.root = root; this.apply();
  }
  apply() { const o = this.o, b = document.body; b.style.setProperty('--ks', (o.size * clamp(Math.min(innerHeight / 385, innerWidth / 800), .72, 1.15)).toFixed(3)); b.dataset.steer = o.steer; b.dataset.gear = o.gear; this.root?.querySelectorAll('[data-move]').forEach(el => { const l = o.layout[el.dataset.move] || [0, 0]; el.style.translate = `${l[0]}vw ${l[1]}vh`; }); this.paint(); }
  paint() { const q = i => document.getElementById(i); if (!q('pRev')) return; q('pRev').textContent = this.rev ? 'R' : 'D'; q('pRev').classList.toggle('on', this.rev); q('pRev').setAttribute('aria-label', this.rev ? 'Задний ход включён' : 'Передний ход включён'); q('pHand').classList.toggle('on', this.hand); }
  frame() { if (this.hub && this._a !== this.ang) { this._a = this.ang; this.hub.style.transform = `rotate(${this.ang}deg)`; } }
}
