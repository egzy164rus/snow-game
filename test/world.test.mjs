/* node test/world.test.mjs — мир, экономика и диспетчер без графики */
import assert from 'node:assert/strict';
import * as W from '../src/world.js'; import * as C from '../src/career.js'; import { Dispatcher } from '../src/dispatcher.js';
/* модули сцены рисуют приборы на холсте при загрузке: здесь хватит пустышки */
const any = new Proxy(function () { }, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : any, apply: () => any, set: () => true }); globalThis.document = { createElement: () => any }; const T = await import('../src/town.js');
let sd = 5; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647; Math.random = R;
const L = [['yard', .3, .85, 480, 18000, ['backhoe', 'dozer', 'skid', 'blower']], ['road', .24, .85, 420, 24000, ['plow', 'blower', 'backhoe', 'skid']], ['rink', .2, .85, 720, 32000, ['blower', 'dozer', 'backhoe', 'zamboni'], 1], ['pitch', .38, .85, 780, 36000, ['dozer', 'blower', 'backhoe', 'plow']]].map(([id, snow, goal, par, pay, fleet, ice]) => ({ id, name: id, snow, goal, par, pay, fleet, ice }));
const w = W.newWorld(L, R), c = C.newCareer(); const seen = {}; let hmax = 0;
/* 40 суток без уборки: снег копится, числа конечны */
for (let i = 0; i < 40 * 24; i++) { W.advance(w, 1, null, R); const x = W.weather(w); seen[x.k] = (seen[x.k] || 0) + 1; assert.ok(x.T > -26 && x.T < 24, 'T ' + x.T); for (const s of Object.values(w.sites)) { for (const v of [s.h, s.hc, s.dirty, s.ice, s.cmpl]) assert.ok(Number.isFinite(v) && v >= 0); hmax = Math.max(hmax, s.h); } }
console.log('погода, ч:', seen, 'макс. снег, м:', hmax.toFixed(2));
/* погода для полосы снега: часы не теряются, как ни дроби промежуток */
{ const hrs = (a, b) => W.since(w, a, b).reduce((q, e) => q + (e.h || 0), 0), t = w.t; assert.ok(Math.abs(hrs(t - 60, t) - 60) < 1e-6, 'часы потеряны ' + hrs(t - 60, t)); assert.ok(Math.abs(hrs(t - 60, t - 23.3) + hrs(t - 23.3, t) - 60) < 1e-6); const f = (a, b) => W.since(w, a, b).reduce((q, e) => q + (e.f || 0), 0); assert.ok(Math.abs(f(t - 60, t) - f(t - 60, t - 23.3) - f(t - 23.3, t)) < 1e-6); }
/* упаковка ячейки снега: погрешность толщины меньше 0,1 мм */
for (let i = 0; i < 20000; i++) { const h = R() * 1.5, m = h * (.05 + R() * .8), [a, b] = W.unpackCell(W.packCell(h, m, R(), R())); assert.ok(Math.abs(a - h) < 1e-4); assert.ok(Math.abs(b - m) < 3e-3 * h * 3 + 1e-4, `${m} ${b}`); }
/* город: маршрут есть от базы до каждого объекта и обратно, сглаженный путь начинается и кончается там же */
for (const a of T.ALL) for (const b of T.ALL) { const q = T.route(a.o[0], a.o[1], b); assert.ok(a === b ? q.here : q.l > 20 && q.l < 700, `${a.id}→${b.id} ${q.l}`); if (a !== b) { const s = T.smoothPath(q.p, 7); assert.ok(Math.hypot(s.at(0)[0] - q.p[0][0], s.at(0)[1] - q.p[0][1]) < .1); assert.ok(s.L > 10 && s.q.every(p => p.every(Number.isFinite))); } }
for (const d of T.ALL.filter(d => d.truck)) { const P = T.truckPath(d); assert.ok(P.out.L > 60); assert.ok(P.loop ? P.back.L > 60 : P.rev.L > 20 && P.arr.L > 10); }
/* контракты, расчёт, бригады, сутки */
const said = []; const d = new Dispatcher({ w, c, levels: L, SPEC: Object.fromEntries(Object.keys(C.ECON).map(k => [k, { name: k }])), opts: {}, now: () => w.t * 300, sub: x => said.push(x), offer: () => { }, cmd: (k, a) => { said.push('CMD ' + k + (a ? ':' + a : '')); }, playing: () => false, live: () => ({ part: .4, left: 90 }) });
const J = d.ask(); assert.ok(J && J.pay > 0 && J.mins > 1 && Number.isFinite(J.pay)); console.log(J);
c.cur = J; const m0 = c.money, r = C.settle(c, w, { job: J, ok: true, part: 1, late: false, haul: 5, fines: 1000, hits: 1, fast: .3 }); assert.equal(Math.round(c.money - m0), Math.round(r.total)); assert.equal(r.stars, 2);
c.crews.push({ n: 'Бригада 1', site: null }); let ends = 0; for (let i = 0; i < 48; i++) { W.advance(w, .5, null, R); ends += C.crewsWork(w, c, .5, L, null).filter(e => e.end).length; C.daily(c, w); } assert.ok(ends > 0); console.log('бригада сдала объектов за сутки:', ends, 'деньги', Math.round(c.money));
/* понимание речи */
const t = { 'дай новое задание': /Есть работа|вызов|тендер/, 'откажусь от этого': /CMD refuse/, 'давай перенесём на потом': /CMD later/, 'нужен самосвал': /CMD truck/, 'я застрял, вызови эвакуатор': /CMD tow/, 'машина сломалась': /CMD broke/, 'пришли заправку': /CMD fuel/, 'закажи реагенты': /CMD reag/, 'нужна помощь бригады': /CMD help/, 'пришли бульдозер, нужна техника': /CMD rent/, 'какая погода будет?': /Сейчас/, 'куда ехать сначала, составь маршрут': /Порядок|Объезжать/, 'сколько у нас денег': /На счёте/, 'что там на стадионе?': /На стадионе/, 'как мы работаем, статистика': /Сдано/, 'абракадабра': /Не поняла/ };
for (const [q, re] of Object.entries(t)) { said.length = 0; d.busy = 0; d.q.length = 0; d.hear(q); assert.ok(said.some(x => re.test(x)), `${q} → ${said.join('|')}`); console.log('—', q, '→', said[0]); }
/* прицеп: оплачен только привезённый снег, лишнего не появляется */
{
  const { Trailer } = await import('../src/haul.js'), [X, Z] = T.DUMP.o; let paid = 0, fell = 0; const ctx = { scene: any, sim: { contactScene: any, inside: () => false, p: { temp: -5 }, sample: (x, z, q) => Object.assign(q || {}, { h: .1, m: .03, w: 0 }), grip: () => ({ mu: .4 }) }, town: { at: () => ({ s: [], c: [] }) }, dynSolids: () => [], bigTrl: () => false, dumped: t => { paid += t; }, toast() { }, snd: { hyd() { }, hit() { } }, fx: { clod: (...a) => { fell += a[7] * a[8]; }, puff() { }, zone() { } } };
  const run = (t, s) => { for (let i = 0; i < s * 20; i++) t.tip(.05); }, fill = t => { for (let i = 0; i < 4000; i++) t.catch(t.x, t.y + 1.5, t.z, .01, .34); };
  const a = new Trailer(ctx, { x: 0, z: 40, yaw: 0 }); a.y = 0; fill(a); assert.ok(a.load >= 4 && a.load < 4.01 && a.fresh === a.load, 'загрузка ' + a.load); a.x = X; a.z = Z; a.toggle(); run(a, 20); assert.equal(a.load, 0); assert.ok(Math.abs(paid - 4) < .02, 'оплачено ' + paid); assert.ok(Math.abs(fell - 4) < .02, 'высыпано ' + fell);
  paid = 0; const b = new Trailer(ctx, { x: X, z: Z, yaw: 0 }); b.y = 0; fill(b); assert.equal(b.fresh, 0); b.toggle(); run(b, 20); assert.ok(paid < 1e-6, 'снег с полигона оплачен повторно'); console.log('прицеп: высыпано за два рейса', fell.toFixed(2), 'т');
  for (const a of T.ALL) assert.ok(T.route(a.o[0], a.o[1], T.DUMP).l > 40, 'путь на полигон ' + a.id);
}
console.log('OK');
