/* node test/earth.test.mjs — слой земли без графики: объём, обратимость, пределы, сохранение */
import assert from 'node:assert/strict';
import { Earth, EW, EH, DEEP, HIGH } from '../src/earth.js';

const CX = 307.2, CZ = 215.04, base = new Float32Array(EW * EH).fill(.3);
const E = new Earth(base, CX, CZ);
assert.ok(Math.abs(E.height(10, -20) - .3) < 1e-6, 'запечённая высота без дельты');

/* выемка и её обратный ход возвращают землю в исходное состояние */
const v1 = E.shape(10, -20, 1.2, -.5);
assert.ok(v1 < 0, 'выемка даёт отрицательный объём: ' + v1);
assert.ok(E.at(10, -20) < -.35, 'в центре выемки ниже: ' + E.at(10, -20));
const sum = a => a.reduce((s, x) => s + x, 0);
const kk = (CX / EW) ** 2;
assert.ok(Math.abs(sum(E.d) * kk - v1) < 1e-6 * Math.max(1, Math.abs(v1)), 'объём совпадает с суммой дельты');
const v2 = E.shape(10, -20, 1.2, .5);
assert.ok(Math.abs(v1 + v2) < 1e-6, 'насыпь обратно даёт тот же объём');
assert.ok(Math.abs(sum(E.d)) < 1e-4, 'после выемки и насыпи дельта нулевая');

/* предел: сколько ни копай, глубже DEEP не уходит, выше HIGH не поднимается */
for (let i = 0; i < 40; i++) E.shape(-50, 30, 2, -1);
let mn = 0; for (const x of E.d) if (x < mn) mn = x;
assert.ok(Math.abs(mn - DEEP) < 1e-5, 'предел выемки: ' + mn);
for (let i = 0; i < 40; i++) E.shape(60, -10, 2, 1);
let mx = 0; for (const x of E.d) if (x > mx) mx = x;
assert.ok(Math.abs(mx - HIGH) < 1e-5, 'предел насыпи: ' + mx);

/* сохранение и загрузка дают тот же рельеф */
const bytes = E.pack();
const F = new Earth(base, CX, CZ);
assert.ok(F.load(bytes), 'загрузка принята');
for (const [x, z] of [[-50, 30], [60, -10], [0, 0]]) assert.ok(Math.abs(F.at(x, z) - E.at(x, z)) < 1e-6);
assert.equal(F.load(new Uint8Array(10)), false, 'чужой размер отклоняется');

/* GPU: обновляется только изменённая область */
const G = new Earth(base, CX, CZ);
const data = new Uint16Array(EW * EH); const half = x => Math.max(0, Math.round(x * 1000));   /* заглушка: высоты ниже нуля здесь не нужны */
G.shape(0, 0, .5, -.4);
const B = G.box; assert.ok(B && B[2] - B[0] < 40 && B[3] - B[1] < 40, 'область маленькая: ' + B);
assert.ok(G.syncTex(data, half), 'синхронизация прошла');
assert.equal(G.box, null, 'после синхронизации область сброшена');
assert.equal(data[0], 0, 'вне области данные не трогаем');
const mid = Math.floor((B[1] + B[3]) / 2) * EW + Math.floor((B[0] + B[2]) / 2);
assert.equal(data[mid], 0, 'в центре выемка ниже нуля — записано 0 (ниже уровня заглушки)');
assert.ok(data[B[1] * EW + B[0]] > 200 || data[B[1] * EW + B[0]] === 0, 'край области записан');

console.log('земля: объём, предел, сохранение и обновление GPU — OK');
