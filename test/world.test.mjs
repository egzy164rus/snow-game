/* node test/world.test.mjs — мир, экономика и диспетчер без графики */
import assert from 'node:assert/strict';
import * as W from '../src/world.js'; import * as C from '../src/career.js'; import { Dispatcher } from '../src/dispatcher.js';
let sd = 5; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647; Math.random = R;
const L = [['yard', .3, .85, 480, 18000, ['backhoe', 'dozer', 'skid', 'blower']], ['road', .24, .85, 420, 24000, ['plow', 'blower', 'backhoe', 'skid']], ['rink', .2, .85, 720, 32000, ['blower', 'dozer', 'backhoe', 'zamboni'], 1], ['pitch', .38, .85, 780, 36000, ['dozer', 'blower', 'backhoe', 'plow']]].map(([id, snow, goal, par, pay, fleet, ice]) => ({ id, name: id, snow, goal, par, pay, fleet, ice }));
const w = W.newWorld(L, R), c = C.newCareer(); const seen = {}; let maxP = 0, hmax = 0;
/* 40 суток без уборки: снег копится, числа конечны, порций не больше 14 */
for (let i = 0; i < 40 * 24; i++) { W.advance(w, 1, null, R); const x = W.weather(w); seen[x.k] = (seen[x.k] || 0) + 1; assert.ok(x.T > -26 && x.T < 9, 'T ' + x.T); for (const s of Object.values(w.sites)) { for (const v of [s.h, s.hc, s.dirty, s.ice, s.cmpl]) assert.ok(Number.isFinite(v) && v >= 0); maxP = Math.max(maxP, s.pend.length); hmax = Math.max(hmax, s.h); } }
assert.ok(maxP <= 14); console.log('погода, ч:', seen, 'макс. снег, м:', hmax.toFixed(2));
const p = w.sites.road.pend, sum = k => p.reduce((a, e) => a + (e[k] || 0), 0); assert.ok(Math.abs(sum('h') - 960) < 1e-3, 'часы потеряны ' + sum('h'));
/* упаковка снега: погрешность толщины меньше 0,1 мм */
{ const f = new Float32Array(W.SW * W.SH * 4); for (let i = 0; i < W.SW * W.SH; i++) { f[i * 4] = R() * 1.5; f[i * 4 + 1] = f[i * 4] * (.05 + R() * .8); f[i * 4 + 2] = R(); f[i * 4 + 3] = R(); } const g = W.unpackSnow(W.packSnow(f)); let e = 0, m0 = 0, m1 = 0; for (let i = 0; i < W.SW * W.SH; i++) { e = Math.max(e, Math.abs(f[i * 4] - g[i * 4])); m0 += f[i * 4 + 1]; m1 += g[i * 4 + 1]; } assert.ok(e < 1e-4); assert.ok(Math.abs(m1 / m0 - 1) < 1e-4); }
/* контракты, расчёт, бригады, сутки */
const said = []; const d = new Dispatcher({ w, c, levels: L, SPEC: Object.fromEntries(Object.keys(C.ECON).map(k => [k, { name: k }])), opts: {}, now: () => w.t * 300, sub: x => said.push(x), offer: () => { }, cmd: (k, a) => { said.push('CMD ' + k + (a ? ':' + a : '')); }, playing: () => false, live: () => ({ part: .4, left: 90 }) });
const J = d.ask(); assert.ok(J && J.pay > 0 && J.mins > 1 && Number.isFinite(J.pay)); console.log(J);
c.cur = J; const m0 = c.money, r = C.settle(c, w, { job: J, ok: true, part: 1, late: false, haul: 5, fines: 1000, hits: 1, fast: .3 }); assert.equal(Math.round(c.money - m0), Math.round(r.total)); assert.equal(r.stars, 2);
c.crews.push({ n: 'Бригада 1', site: null }); let ends = 0; for (let i = 0; i < 48; i++) { W.advance(w, .5, null, R); ends += C.crewsWork(w, c, .5, L, null).filter(e => e.end).length; C.daily(c, w); } assert.ok(ends > 0); console.log('бригада сдала объектов за сутки:', ends, 'деньги', Math.round(c.money));
/* понимание речи */
const t = { 'дай новое задание': /Есть работа|вызов|тендер/, 'откажусь от этого': /CMD refuse/, 'давай перенесём на потом': /CMD later/, 'нужен самосвал': /CMD truck/, 'я застрял, вызови эвакуатор': /CMD tow/, 'машина сломалась': /CMD broke/, 'пришли заправку': /CMD fuel/, 'закажи реагенты': /CMD reag/, 'нужна помощь бригады': /CMD help/, 'пришли бульдозер, нужна техника': /CMD rent/, 'какая погода будет?': /Сейчас/, 'куда ехать сначала, составь маршрут': /Порядок|Объезжать/, 'сколько у нас денег': /На счёте/, 'что там на стадионе?': /На стадионе/, 'как мы работаем, статистика': /Сдано/, 'абракадабра': /Не поняла/ };
for (const [q, re] of Object.entries(t)) { said.length = 0; d.busy = 0; d.q.length = 0; d.hear(q); assert.ok(said.some(x => re.test(x)), `${q} → ${said.join('|')}`); console.log('—', q, '→', said[0]); }
console.log('OK');
