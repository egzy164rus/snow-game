/* Мир между выездами: часы, погода, состояние снега на всех объектах, хранилище.
   Без three.js и DOM — модуль проверяется отдельно (test/world.test.mjs). */
export const TS = 12;                       // игровое время идёт в 12 раз быстрее настоящего
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
export const fresh = T => (T <= 0 ? 67.92 + 51.25 * Math.exp(T / 2.59) : Math.min(119.2 + 20 * T, 200)) / 1000;

/* rate — снег, см/ч; rain — дождь, мм/ч; fog 0..1; dT — сдвиг температуры; h — длительность, ч */
export const WX = {
  clear: { n: 'Ясно', rate: 0, wind: [1, 3], dT: -3, h: [5, 12], sky: 0 },
  cloud: { n: 'Облачно', rate: 0, wind: [1, 5], dT: 0, h: [4, 10], sky: .55 },
  snow: { n: 'Снег', rate: 1.1, wind: [1, 4], dT: 1, h: [4, 9], sky: .7 },
  heavy: { n: 'Сильный снег', rate: 2.8, wind: [2, 6], dT: 2, h: [3, 7], sky: .95 },
  blizzard: { n: 'Метель', rate: 2.2, wind: [10, 15], dT: -1, h: [3, 6], sky: .9 },
  fog: { n: 'Туман', rate: 0, wind: [0, 1], dT: 1, h: [3, 6], sky: .6, fog: 1 },
  rain: { n: 'Дождь', rate: 0, rain: 1.2, wind: [2, 6], abs: [1.5, 4], h: [3, 7], sky: .85 },
  icerain: { n: 'Ледяной дождь', rate: 0, rain: .7, wind: [1, 4], abs: [-1.8, -.4], h: [2, 4], sky: .85, fog: .3 },
  frost: { n: 'Мороз', rate: 0, wind: [0, 3], abs: [-19, -13], h: [8, 16], sky: .05 },
  thaw: { n: 'Оттепель', rate: 0, wind: [2, 6], abs: [2, 5], h: [5, 12], sky: .5 },
};
const NEXT = { clear: 'cloud cloud frost snow fog', cloud: 'snow snow heavy clear blizzard thaw rain', snow: 'cloud heavy snow clear blizzard', heavy: 'snow cloud blizzard clear', blizzard: 'clear cloud frost', fog: 'cloud clear snow icerain', rain: 'cloud icerain thaw frost', icerain: 'cloud snow frost', frost: 'clear cloud snow', thaw: 'rain rain cloud icerain' };

export const SITES = {
  yard: { area: 1180, w: { morning: 1.3, day: .7, evening: 1.1, night: .5 }, who: 'жильцы', why: { morning: 'утром люди не выедут со стоянки', day: 'двор завален, жалуются на проход к подъездам', evening: 'вечером негде поставить машины', night: 'к утру двор должен быть проезжим' } },
  road: { area: 1300, w: { morning: 1.8, day: 1.2, evening: 1.7, night: .8 }, who: 'водители', why: { morning: 'утренний час пик, автобусы встают', day: 'движение затруднено', evening: 'вечерний час пик, растёт пробка', night: 'ночью проще убрать, пока улица пустая' } },
  rink: { area: 1000, w: { morning: .4, day: .8, evening: 1.3, night: .5 }, who: 'тренеры', why: { morning: 'утром тренировка', day: 'днём дети на льду', evening: 'вечером матч', night: 'лёд нужно подготовить к утру' } },
  base: { area: 1200, w: { morning: 0, day: 0, evening: 0, night: 0 }, who: '', why: {} },
  pitch: { area: 1056, w: { morning: .4, day: 1, evening: .8, night: .4 }, who: 'футболисты', why: { morning: 'поле нужно к дневной тренировке', day: 'команда ждёт поле', evening: 'вечером игра под прожекторами', night: 'поле завалено, завтра матч' } },
};
export const part = h => { h = ((h % 24) + 24) % 24; return h < 5 ? 'night' : h < 11 ? 'morning' : h < 17 ? 'day' : h < 22 ? 'evening' : 'night'; };
export const clock = t => { const m = Math.floor(((t % 24) + 24) % 24 * 60 + 1e-6); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const day = t => Math.floor(t / 24) + 1;
/* календарь как в Farming Simulator: месяц = 3 игровых дня, год = 12 месяцев (36 дней) */
export const DPM = 3, YEAR = 12 * DPM;
export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const SEASON = ['Зима', 'Весна', 'Лето', 'Осень'], SOF = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 0];
/* средняя температура по месяцам, °C: погода ходит около неё */
const MEAN = [-6, -5, 0, 8, 14, 18, 20, 19, 14, 7, 1, -4];
/* дата по часам мира: год, месяц 0..11, день месяца 1..3, сезон, средняя температура */
export function cal(t) {
  const d = Math.floor(t / 24), yd = ((d % YEAR) + YEAR) % YEAR, m = Math.floor(yd / DPM);
  return { year: Math.floor(d / YEAR) + 1, m, d: (yd % DPM) + 1, name: MONTHS[m], mon: MON[m], season: SEASON[SOF[m]], mean: MEAN[m] };
}

export function newWorld(levels, R = Math.random) {
  const w = { v: 2, t: 6.5, temp: -5, base: -6, dir: 205, seg: [], sites: {}, mod: {}, crew: [], city: 1 };
  w.seg = [{ k: 'snow', t0: 4, t1: 9.5, wind: 2.5, T: -5 }]; extend(w, R);
  for (const d of levels) w.sites[d.id] = { h: d.snow, hc: d.snow, dirty: 1, ice: 0, since: 0, cmpl: 0, last: null };
  return w;
}
/* сколько часов погоды помним: полосы снега города, которые давно не читались, догоняют её по этой истории */
export const HIST = 170;
/* сезон решает, какая погода возможна: снег и мороз только в холод, дождь только в тепло, оттепель не летом */
/* снег, метель и ледяной дождь: зимой (средняя месяца ниже 0) при базе ниже 1,5; весной и осенью только при морозе ниже −1; метель только зимой */
const fits = (k, base, m) => k === 'frost' ? base < -2 : WX[k].rate > 0 || k === 'icerain' ? (m < 0 ? base < 1.5 : base < -1) && (k !== 'blizzard' || m < 0) : k === 'rain' ? m > -1 : k === 'thaw' ? m < 12 : true;
export function extend(w, R = Math.random) {
  while (w.seg[w.seg.length - 1].t1 < w.t + 40) {
    const p = w.seg[w.seg.length - 1], m = cal(p.t1).mean; w.base = clamp(w.base + (R() - .5) * 4 + (m - w.base) * .2, m - 5, m + 5);
    const o = NEXT[p.k].split(' ').filter(q => fits(q, w.base, m)); if (!o.length) o.push('clear'); let k = o[Math.floor(R() * o.length)]; const X = WX[k], r = ([a, b]) => lerp(a, b, R()); w.seg.push({ k, t0: p.t1, t1: p.t1 + r(X.h), wind: r(X.wind), T: X.abs ? r(X.abs) : w.base + X.dT });
  }
  while (w.seg.length > 1 && w.seg[0].t1 < w.t - HIST) w.seg.shift(); if (w.crew?.length) w.crew = w.crew.filter(q => q.t > w.t - HIST);
}
/* погода в момент t: переходы между фронтами длятся около получаса */
export function weather(w, t = w.t) {
  let i = w.seg.findIndex(s => t < s.t1); if (i < 0) i = w.seg.length - 1; const s = w.seg[i], X = WX[s.k], n = w.seg[i - 1], k = n ? clamp((t - s.t0) / .5, 0, 1) : 1, P = n ? WX[n.k] : X, L = (a, b) => lerp(b || 0, a || 0, k);
  const h = t % 24, diur = 1.6 * Math.cos((h - 14) / 24 * 2 * Math.PI);
  return { k: s.k, name: X.n, rate: L(X.rate, P.rate), rain: L(X.rain, P.rain), fog: L(X.fog, P.fog), sky: L(X.sky, P.sky), wind: L(s.wind, n ? n.wind : s.wind), T: L(s.T, n ? n.T : s.T) + (X.abs ? .25 : 1) * diur, dir: w.dir, end: s.t1 };
}
export const forecast = (w, n = 5) => w.seg.filter(s => s.t1 > w.t).slice(0, n).map(s => ({ k: s.k, n: WX[s.k].n, t0: Math.max(s.t0, w.t), t1: s.t1, T: s.T, wind: s.wind }));
/* сколько снега выпадет до момента t1, см */
export const snowAhead = (w, dt) => w.seg.reduce((a, s) => a + WX[s.k].rate * Math.max(0, Math.min(s.t1, w.t + dt) - Math.max(s.t0, w.t)), 0);

/* одна порция погоды, которую клетка снега «прожила» без игрока; применяется на видеокарте */
const chunk = () => ({ f: 0, m: 0, h: 0, d: 0, z: 0, rn: 0, c: 0, w: 0 });
function push(p, e) {
  const l = p[p.length - 1]; const same = l && !l.c && !e.c && (l.d > 0) === (e.d > 0) && l.h + e.h < 8;
  if (same) for (const k in e) l[k] = k === 'w' ? Math.max(l.w || 0, e.w) : (l[k] || 0) + e[k]; else p.push({ ...chunk(), ...e });
  while (p.length > 14) { let i = 0; while (i < p.length - 2 && (p[i].c || p[i + 1].c)) i++; const a = p[i], b = p[i + 1]; for (const k in b) a[k] = k === 'site' ? b.site || a.site : k === 'w' || k === 'c' ? Math.max(a[k], b[k]) : a[k] + b[k]; p.splice(i + 1, 1); }
}
const bit = (x, dt) => { const f = x.rate / 100 * dt; return { f, m: f * fresh(x.T), h: dt, d: Math.max(x.T, 0) * dt, z: Math.max(-x.T, 0) * dt, rn: (x.rain || 0) / 1000 * dt, c: 0, w: x.wind > 7 ? 1 : 0 }; };
/* что случилось со снегом города между t0 и t1: погода и работа бригад по порядку */
export function since(w, t0, t1 = w.t) {
  const out = [], cr = (w.crew || []).filter(q => q.t > t0 && q.t <= t1); let t = Math.max(t0, w.seg[0].t0); while (t < t1 - 1e-9) { const n = Math.min(t1, t + .25); while (cr.length && cr[0].t <= n) { const q = cr.shift(); push(out, { c: q.c, site: q.site }); } push(out, bit(weather(w, (t + n) / 2), n - t)); t = n; }
  for (const q of cr) push(out, { c: q.c, site: q.site }); return out;
}
export function advance(w, dtH, active = null, R = Math.random) {
  let left = dtH; while (left > 1e-9) {
    const dt = Math.min(left, .25); left -= dt; w.t += dt; const x = weather(w, w.t - dt / 2); w.dir += (R() - .5) * 14 * dt;
    const e = bit(x, dt), f = e.f;
    for (const id in w.sites) {
      const s = w.sites[id]; if (id === active) continue; s.h = Math.max(0, s.h + f - s.h * .004 * dt - e.d * .0011); s.hc = Math.max(0, s.hc + f - s.hc * .004 * dt - e.d * .0011);
      if (s.hc > .045) s.dirty = Math.min(1, s.dirty + dt * .8); else if (s.h < .045) s.dirty = Math.max(0, s.dirty - dt * .3);
      if (x.k === 'icerain') s.ice = Math.min(1, s.ice + dt * .35); else if (x.T > 0) s.ice = Math.max(0, s.ice - dt * .25); else if (s.wet) { s.ice = Math.min(1, s.ice + .12 * dt * s.wet); s.wet = Math.max(0, s.wet - dt * .3); } if (x.T > 0) s.wet = Math.min(1, (s.wet || 0) + dt * .2);
      const bad = s.dirty > .25 || s.ice > .4; s.since = bad ? s.since + dt : 0; s.cmpl = bad ? Math.min(24, s.cmpl + dt * SITES[id].w[part(w.t)] * (.3 + Math.min(1.4, s.h * 3) + s.ice) * .55) : Math.max(0, s.cmpl - dt);
    }
  }
  extend(w, R);
}
/* бригада убрала долю c объекта */
export function crewClean(w, id, c) { const s = w.sites[id]; (w.crew ||= []).push({ t: w.t, site: id, c }); s.dirty *= 1 - c; s.h *= 1 - c * .8; s.hc = 0; s.ice *= 1 - c * .7; if (s.dirty < .25) s.cmpl = Math.max(0, s.cmpl - 4); }

/* ---------- хранилище снега: IndexedDB, по полосам города ---------- */
const DB = 'snow-game-world'; let dbp = null;
const db = () => dbp ||= new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('snow'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('snow', mode), q = f(t.objectStore('snow')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
export const snowPut = (id, v) => tx('readwrite', s => s.put(v, id)), snowGet = id => tx('readonly', s => s.get(id)), snowClear = () => tx('readwrite', s => s.clear());
/* полоса города 2560×128 клеток по 12 см: 4 байта на клетку — толщина (16 бит), плотность (8), рыхлость и влага (по 4). Упаковывает видеокарта, этот код повторяет формат для проверки */
export const CW = 2560, CH = 1792, BH = 128, NB = CH / BH;
export function packCell(h, m, z, w) { const q = Math.round(clamp(h / 2.5, 0, 1) * 65535), r = h > 1e-5 ? m / h : .1; return [q >> 8, q & 255, Math.round(Math.sqrt(clamp(r / .95, 0, 1)) * 255), Math.round(clamp(z, 0, 1) * 15) * 16 + Math.round(clamp(w, 0, 1) * 15)]; }
export function unpackCell([a, b, c, d]) { const h = (a * 256 + b) / 65535 * 2.5, r = (c / 255) ** 2 * .95; return [h, h * r, (d >> 4) / 15, (d & 15) / 15]; }
/* старое сохранение: снимок одного объекта 1024×512, нужен только для переноса в город */
export function unpackSnow({ a, b }) { const n = 1024 * 512, f = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const h = a[i * 2] / 65535 * 2.5; f[i * 4] = h; f[i * 4 + 1] = h * a[i * 2 + 1] / 65535; f[i * 4 + 2] = b[i * 2] / 255; f[i * 4 + 3] = b[i * 2 + 1] / 255; } return f; }
