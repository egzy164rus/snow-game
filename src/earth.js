/* =====================================================================
   СЛОЙ ЗЕМЛИ (этап 1)
   Запечённый рельеф города (town.js, 12 см) не меняется. Поверх него лежит
   дельта d (м): выемка — отрицательная, насыпь — положительная. Её читают
   CPU-функция ground() и GPU-текстура uGT, так что физика снега, колёса,
   машины и шейдеры видят одну и ту же высоту.
   Модуль без three.js: тестируется в Node.
   ===================================================================== */

export const EW = 2560, EH = 1792;     // та же сетка, что у рельефа города
export const DEEP = -3, HIGH = 1.5;    // предельная выемка и насыпь относительно запечённого рельефа, м

const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Earth {
  /* base — запечённая высота Float32Array(EW*EH), строка j = z, столбец i = x; CX, CZ — размер города, м */
  constructor(base, CX, CZ) {
    this.base = base; this.CX = CX; this.CZ = CZ; this.k = CX / EW;
    this.d = new Float32Array(EW * EH);
    this.box = null;        // прямоугольник изменённых клеток [i0, j0, i1, j1) для загрузки на GPU
    this.changed = false;   // есть несохранённые изменения
  }

  /* дробные координаты клетки для мировых x, z (центр клетки i — (i+.5)*k − CX/2) */
  _uv(x, z) {
    const hx = this.CX / 2, hz = this.CZ / 2;
    return [clampN((clampN(x, -hx, hx) + hx) / this.k - .5, 0, EW - 1.001), clampN((clampN(z, -hz, hz) + hz) / this.k - .5, 0, EH - 1.001)];
  }

  /* дельта земли в точке, м (билинейно) */
  at(x, z) {
    const [u, v] = this._uv(x, z), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, d = this.d, k = j * EW + i;
    return (d[k] * (1 - f) + d[k + 1] * f) * (1 - g) + (d[k + EW] * (1 - f) + d[k + EW + 1] * f) * g;
  }

  /* высота земли, м */
  height(x, z) { return this._bake(x, z) + this.at(x, z); }
  _bake(x, z) { const [u, v] = this._uv(x, z), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, b = this.base, k = j * EW + i; return (b[k] * (1 - f) + b[k + 1] * f) * (1 - g) + (b[k + EW] * (1 - f) + b[k + EW + 1] * f) * g; }

  /* Изменить землю в круге радиуса r (м) с центром (x, z) на dh (м, <0 — выемка, >0 — насыпь).
     Край мягкий: вес (1 − (r/R)²)². Возвращает объём изменения, м³ (<0 — вынуто). */
  shape(x, z, r, dh) {
    if (!(r > 0) || !dh) return 0;
    const k = this.k, [u, v] = this._uv(x, z), R = Math.max(r / k, .5), i0 = Math.max(0, Math.floor(u - R)), i1 = Math.min(EW - 1, Math.ceil(u + R)), j0 = Math.max(0, Math.floor(v - R)), j1 = Math.min(EH - 1, Math.ceil(v + R));
    if (i1 < i0 || j1 < j0) return 0;
    const d = this.d, R2 = R * R; let vol = 0, bi0 = EW, bj0 = EH, bi1 = -1, bj1 = -1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = (i - u) * (i - u) + (j - v) * (j - v); if (q >= R2) continue;
      const w = (1 - q / R2) ** 2, o = j * EW + i, old = d[o], t = clampN(old + dh * w, DEEP, HIGH);
      const ch = t - old; if (ch === 0) continue;   /* у предела лишнее не снимаем, объём сходится */
      d[o] = t; vol += ch; if (i < bi0) bi0 = i; if (i > bi1) bi1 = i; if (j < bj0) bj0 = j; if (j > bj1) bj1 = j;
    }
    if (bi1 < 0) return 0;
    this.changed = true; const B = [bi0, bj0, bi1 + 1, bj1 + 1];
    this.box = this.box ? [Math.min(this.box[0], B[0]), Math.min(this.box[1], B[1]), Math.max(this.box[2], B[2]), Math.max(this.box[3], B[3])] : B;
    return vol * k * k;
  }

  /* забрать область для обновления GPU и сбросить её */
  takeBox() { const b = this.box; this.box = null; return b; }

  /* записать высоты (базовые + дельта) в полубайтовую текстуру uGT: data — Uint16Array EW*EH, toHalf — перевод float→half */
  syncTex(data, toHalf) {
    const B = this.box; if (!B) return false;
    for (let j = B[1]; j < B[3]; j++) for (let i = B[0]; i < B[2]; i++) { const o = j * EW + i; data[o] = toHalf(this.base[o] + this.d[o]); }
    this.box = null; return true;
  }

  /* упаковка: Float32 дельты как байты (сжимается gzip, в основном нули) */
  pack() { return new Uint8Array(this.d.buffer.slice(0)); }
  /* загрузка сохранённой дельты; неверный размер — игнорируем, мир остаётся запечённым */
  load(bytes) {
    if (!bytes || bytes.byteLength !== EW * EH * 4) return false;
    const f = new Float32Array(bytes.buffer, bytes.byteOffset, EW * EH); this.d.set(f);
    this.box = [0, 0, EW, EH]; this.changed = false; return true;
  }
}
