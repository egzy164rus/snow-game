/* node test/season.test.mjs — календарь и сезоны: летом снега нет, зимой есть, лето тёплое */
import assert from 'node:assert/strict';
import * as W from '../src/world.js';
let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;

/* календарь: месяц = 3 дня, год = 36 дней */
assert.equal(W.DPM, 3); assert.equal(W.YEAR, 36);
assert.deepEqual([W.cal(6.5).m, W.cal(6.5).d, W.cal(6.5).year], [0, 1, 1]);
assert.deepEqual([W.cal(24 * 2 + 1).m, W.cal(24 * 2 + 1).d], [0, 3]);      // 3-й день января
assert.deepEqual([W.cal(24 * 3 + 1).m, W.cal(24 * 3 + 1).d], [1, 1]);      // 4-й день = 1 февраля
assert.equal(W.cal(24 * 36 + 1).year, 2);                                       // через 36 дней — год 2
assert.equal(W.cal(24 * 36 + 1).m, 0);
assert.equal(W.cal(24 * 3 * 6).season, 'Лето');                                 // июль
assert.equal(W.cal(24 * 3 * 10).season, 'Осень');                               // ноябрь

/* два года погоды: по сезону меняется, снег только в холод */
const w = W.newWorld([], R); const per = {};
for (let i = 0; i < 2 * 36 * 24; i++) {
  W.advance(w, 1, null, R);
  const x = W.weather(w), s = W.cal(w.t).season;
  const P = per[s] ||= { n: 0, snow: 0, T: 0, rain: 0, frost: 0 };
  P.n++; P.T += x.T; if (x.rate > 0) P.snow++; if (x.rain > 0) P.rain++; if (x.k === 'frost') P.frost++;
}
for (const s of ['Лето']) assert.equal(per[s].snow, 0, 'летом снега быть не должно');
assert.ok(per['Лето'].rain > 0, 'летом бывают дожди');
assert.ok(per['Зима'].snow > 0, 'зимой идёт снег');
assert.ok(per['Лето'].T / per['Лето'].n > 10, 'лето тёплое');
assert.ok(per['Зима'].T / per['Зима'].n < 0, 'зима холодная');
assert.ok(per['Зима'].frost > 0, 'зимой бывают морозы');
const sum = Object.fromEntries(Object.entries(per).map(([s, P]) => [s, { снег: P.snow, дождь: P.rain, T: +(P.T / P.n).toFixed(1) }]));
console.log('сезоны, 2 года:', JSON.stringify(sum));
console.log('календарь и сезоны — OK');
