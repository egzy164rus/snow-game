/* Карьера и деньги: техника, топливо, износ, база, кредит, бригады, контракты */
import { TS, SITES, part, clock, weather, snowAhead, crewClean, day, cal } from './world.js';
/* летом снега нет: единственная заявка — яма под трубу во дворе (слой земли, dig.js) */
export const summer = w => cal(w.t).season === 'Лето';
/* земляные заявки: прямоугольник выемки spec (м, рад); оплата по вынутому объёму (dig.js) */
export const DIG = {
  pit: { title: 'Яма под трубу', text: 'Нужна яма под трубу: 6 на 1,2 метра, глубина 60 сантиметров.', spec: { x: -10, z: -65.28, ang: 0, L: 6, W: 1.2, depth: .6 }, park: { x: -8.5, z: 47, ang: 0, L: 6, W: 1.2, depth: .6 }, pay: 3000, mins: 30 },
  trench: { title: 'Траншея под кабель', text: 'Нужна траншея под кабель: 12 метров, ширина 80 сантиметров, глубина 50.', spec: { x: 12, z: -65.28, ang: Math.PI / 2, L: 12, W: .8, depth: .5 }, park: { x: 16, z: 62, ang: Math.PI / 2, L: 12, W: .8, depth: .5 }, pay: 3200, mins: 35 },
  beds: { title: 'Грядки', text: 'Нужно снять плодородный слой под грядки: 8 на 2,5 метра, глубина 30 сантиметров.', spec: { x: 20, z: -58, ang: 0, L: 8, W: 2.5, depth: .3 }, park: { x: -16, z: 62, ang: Math.PI / 2, L: 8, W: 2.5, depth: .3 }, pay: 3600, mins: 40 },
};
export const DIG_KINDS = ['pit', 'trench', 'beds'];
const pitJob = (w, c) => { const d = Math.floor(w.t / 24), k = DIG_KINDS[d % 3], D = DIG[k], park = d % 2 === 1; return { id: nid_(), site: park ? 'park' : 'yard', kind: k, title: D.title, text: D.text, goal: 1, pay: D.pay, mins: D.mins, hrs: D.mins / 60 * TS, best: 'backhoe', born: w.t, risk: 0, spec: { ...(park ? D.park : D.spec) } }; };
let nidP = 5000; const nid_ = () => nidP++;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const rub = v => Math.round(v).toLocaleString('ru-RU') + ' ₽';
/* tank л, burn л/ч под нагрузкой, price ₽, rent ₽ за выезд, kW — мощность; prod м²/ч */
export const ECON = {
  skid: { price: 90000, rent: 1500, tank: 60, burn: 7, kW: 45, prod: 900, sale: .6 }, backhoe: { price: 180000, rent: 2600, tank: 130, burn: 11, kW: 70, prod: 1100 }, zamboni: { price: 150000, rent: 2200, tank: 70, burn: 8, kW: 55, prod: 2000 },
  blower: { price: 220000, rent: 3200, tank: 150, burn: 20, kW: 130, prod: 1500 }, plow: { price: 260000, rent: 3600, tank: 220, burn: 18, kW: 210, prod: 4200 }, dozer: { price: 290000, rent: 4200, tank: 260, burn: 24, kW: 140, prod: 2600 },
};
export const FUEL = 68, REAG = 14, STAFF = 5200, HAUL = 450;
/* сдача снега на полигоне своим прицепом, ₽ за тонну; доставка прицепа */
export const SELF = 1400, TRL = 900;
export const UPG = { side: { n: 'Высокие борта прицепа', d: 'В прицеп входит 6 т вместо 4 т', p: 35000 }, shop: { n: 'Ремонтная мастерская', d: 'Ремонт дешевле на 35 %', p: 60000 }, silo: { n: 'Склад реагента', d: 'Запас до 6 т вместо 1,5 т', p: 45000 }, tank: { n: 'Своя заправка', d: 'Топливо дешевле на 20 %', p: 55000 }, room: { n: 'Бытовка для бригад', d: 'Можно нанять до 4 бригад вместо 1', p: 80000 }, sat: { n: 'Метеостанция', d: 'Прогноз на сутки вместо 12 часов', p: 30000 } };
const mk = t => ({ fuel: ECON[t].tank, dmg: 0, wear: 0, hrs: 0 });
export function newCareer() { return { money: 25000, rep: 50, own: { backhoe: mk('backhoe'), skid: mk('skid') }, rent: {}, reag: 800, upg: {}, crews: [], loan: 0, ins: false, lvl: 1, xp: 0, day: 1, log: [], jr: [], cur: null, snooze: {}, stat: { jobs: 0, late: 0, tons: 0, earned: 0, spent: 0, fines: 0, hits: 0, km: 0, hours: 0, lit: 0, best: {} }, dayIn: 0, dayOut: 0, tender: 0 }; }
export const mach = (c, t) => c.own[t] || (c.rent[t] ||= mk(t));
export const fuelPrice = c => FUEL * (c.upg.tank ? .8 : 1), fixPrice = (c, t) => { const m = c.own[t]; return m ? Math.round((m.dmg * 2.2 + m.wear * 1.1) / 100 * ECON[t].price * .09 * (c.upg.shop ? .65 : 1) / 10) * 10 : 0; };
export const reagCap = c => c.upg.silo ? 6000 : 1500, crewCap = c => c.upg.room ? 4 : 1;
export function pay(c, sum, what, cat = '') { c.money += sum; if (sum > 0) { c.stat.earned += sum; c.dayIn += sum; } else { c.stat.spent -= sum; c.dayOut -= sum; } c.jr.unshift({ s: Math.round(sum), w: what, cat }); if (c.jr.length > 60) c.jr.length = 60; }
export const note = (c, t, txt) => { c.log.unshift({ t, x: txt }); if (c.log.length > 60) c.log.length = 60; };

/* суточный расчёт: зарплаты, проценты, страховка */
export function daily(c, w) { const out = []; while (c.day < day(w.t)) { c.day++; let s = 0; if (c.crews.length) { const p = c.crews.length * STAFF; pay(c, -p, `Зарплата бригадам: ${c.crews.length}`); s += p; } if (c.loan > 0) { const i = Math.round(c.loan * .012); pay(c, -i, 'Проценты по кредиту'); s += i; } if (c.ins) { pay(c, -1200, 'Страховка'); s += 1200; } const tax = Math.round(Math.max(0, c.dayIn - c.dayOut) * .06); if (tax) { pay(c, -tax, 'Налог 6 % с прибыли'); s += tax; } out.push(s); c.dayIn = c.dayOut = 0; } return out; }

/* ---------- анализ города ---------- */
export function assess(w, c, levels) {
  const x = weather(w), next = snowAhead(w, 3); return levels.map(d => {
    const s = w.sites[d.id], S = SITES[d.id], p = part(w.t), vol = S.area * s.h * s.dirty, tons = vol * .22;
    const icy = s.ice > .35 && !d.ice, risk = clamp((s.h * 2.2 * s.dirty + (icy ? s.ice * .9 : 0)) * S.w[p] * (1 + Math.min(1.2, s.cmpl / 9)), 0, 3), need = s.dirty > .12 || icy;
    return { id: d.id, d, h: s.h, dirty: s.dirty, ice: s.ice, icy, vol, tons, risk, need, cmpl: Math.floor(s.cmpl), why: S.why[p], who: S.who, wait: next > 5 && x.rate > 1.5 && d.id !== 'road' };
  }).sort((a, b) => b.risk - a.risk);
}
/* какая машина лучше: отдельно по толщине снега и типу объекта, из парка объекта */
export function advise(a, c) {
  const f = a.d.fleet, sc = t => { let v = 0; if (a.icy && !(a.dirty > .4)) v = { plow: 5, skid: 4 }[t] || 0; else { const deep = a.h > .22; v = { dozer: deep ? 5 : 3, plow: a.id === 'road' ? 5 : deep ? 2 : 4, blower: a.id === 'rink' ? 5 : deep ? 4 : 2, backhoe: 3, skid: a.h < .12 ? 4 : 1, zamboni: 0 }[t]; } if (c.own[t]) v += .9; return v; };
  return [...f].sort((x, y) => sc(y) - sc(x))[0];
}
let nid = 1;
export function makeContract(w, c, a, kind) {
  const d = a.d; kind ||= a.icy && a.dirty < .35 ? 'ice' : a.risk > 1.7 && Math.random() < .5 ? 'urgent' : a.h > .25 && Math.random() < .2 ? 'haul' : 'clear';
  const heavy = clamp(a.h / d.snow, .35, 2.2), k = c.rep >= 75 ? 1.15 : c.rep < 30 ? .85 : 1; let goal = d.goal, pay = d.pay * (.45 + .55 * heavy * Math.max(.4, a.dirty)), mins = d.par / 60 * (.7 + .5 * heavy), t;
  if (kind === 'urgent') { goal = .6; pay *= 1.35; mins *= .62; t = 'Срочный вызов'; } else if (kind === 'ice') { pay = d.pay * .5; mins = d.par / 60 * .8; t = 'Гололёд: посыпать реагентом'; } else if (kind === 'haul') { goal = Math.round(clamp(a.tons * .12, 3, 9)); pay = goal * 2600; mins = 5 + goal * 1.6; t = `Вывезти ${goal} т снега`; } else if (kind === 'tender') { goal = .92; pay *= 1.9; mins *= 1.25; t = 'Муниципальный тендер'; } else t = 'Уборка по графику';
  return { id: nid++, site: d.id, kind, title: t, goal, pay: Math.round(pay * k / 100) * 100, mins: Math.round(mins * 10) / 10, hrs: mins / 60 * TS, best: advise(a, c), born: w.t, risk: a.risk };
}
/* выбрать следующее задание с учётом отказов и отсрочек */
export function nextJob(w, c, levels, skip = null) {
  if (summer(w)) { const J = pitJob(w, c); return c.snooze[J.site] > w.t || skip === J.site ? null : J; }
  const as = assess(w, c, levels).filter(a => a.need && a.id !== skip && !(c.snooze[a.id] > w.t) && !c.crews.some(q => q.site === a.id)); if (!as.length) return null;
  const a = as[0]; if (c.tender && c.rep >= 65 && a.dirty > .5) { c.tender = 0; return makeContract(w, c, a, 'tender'); } return makeContract(w, c, a);
}
/* бригады работают сами: едут на самый запущенный объект, где нет игрока */
export function crewsWork(w, c, dt, levels, active) {
  const done = []; for (const q of c.crews) {
    if (!q.site) { const a = assess(w, c, levels).find(a => a.need && a.id !== active && a.id !== c.cur?.site && !c.crews.some(o => o.site === a.id)); if (a) { q.site = a.id; q.left = 2.5 + a.vol / 160 + (a.icy ? 1 : 0); q.pay = Math.round(a.d.pay * .42 / 100) * 100; done.push({ q, go: a }); } continue; }
    q.left -= dt; if (q.left <= 0) { crewClean(w, q.site, .8); pay(c, q.pay, `${q.n}: ${q.site}`, 'crew'); done.push({ q, end: q.site, pay: q.pay }); q.site = null; }
  } return done;
}
export function settle(c, w, r) { // r: {job, ok, pct, late, haul, fines, hits, time}
  const J = r.job, base = !J ? 0 : r.ok ? J.pay : Math.round(J.pay * .5 * clamp(r.part, 0, 1)), haul = Math.round(r.haul * HAUL), bonus = J && r.ok && r.fast > 0 ? Math.round(J.pay * .3 * r.fast) : 0, late = J && r.late ? Math.round(J.pay * .25) : 0, fines = c.ins ? Math.round(r.fines * .35) : r.fines;
  const total = base + haul + bonus - late - fines; if (base + haul + bonus) pay(c, base + haul + bonus, J ? J.title : 'Вывоз снега', 'job'); if (late + fines) pay(c, -(late + fines), 'Штрафы и опоздание', 'fine');
  c.stat.tons += r.haul; c.stat.fines += fines; c.stat.hits += r.hits; if (J) { c.stat.jobs += r.ok ? 1 : 0; c.stat.late += r.late ? 1 : 0; c.rep = clamp(c.rep + (r.ok ? (r.late ? 1 : 4) : -6) - Math.min(4, r.hits), 0, 100); c.xp += r.ok ? 1 : 0; } const stars = J ? (r.ok ? 1 : 0) + (r.ok && !r.late ? 1 : 0) + (r.ok && !r.hits ? 1 : 0) : 0;
  if (J && r.ok) { const b = c.stat.best[J.site] || {}; c.stat.best[J.site] = { stars: Math.max(stars, b.stars || 0) }; if (c.xp % 4 === 0) c.tender = 1; } if (J && w.sites[J.site]) w.sites[J.site].cmpl = r.ok ? 0 : w.sites[J.site].cmpl; c.cur = null; return { base, haul, bonus, late, fines, total, stars };
}

export const WASH = 600;
