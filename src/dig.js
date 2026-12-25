/* =====================================================================
   КОПАНИЕ КОВШОМ (этап 2)
   Режим включён (Y) → ковш опущен, машина едет вперёд → слой земли срезается
   на CUT метров на каждый метр пути. Грунт уходит в ковш (м³, не больше его
   вместимости), высыпается клавишей T в любом месте: объём сходится с выемкой.
   Оплаты пока нет: её добавит этап задания на котлован и траншею.
   ===================================================================== */
export const CUT = .16, SYNC = .25;

export class Digger {
  /* ctx: { dig(x, z, r, dh) → объём м³ (<0 вынуто), sync() обновить GPU, toast(text) } */
  constructor(ctx) { this.ctx = ctx; this.on = false; this.soil = 0; this.tm = 0; this.dirty = false; this.cut = 0; this.full = false; }

  toggle(m) {
    const k = this.ctx;
    if (!m || !m.s.bucket) return k.toast('Копать может только экскаватор-погрузчик с ковшом.');
    if (m.hoe?.on) return k.toast('Сначала верните заднюю стрелу в транспортное положение.');
    this.on = !this.on; this.full = false;
    k.toast(this.on ? 'Копаем: опустите ковш и поезжайте вперёд' : 'Копание выключено');
  }

  /* за кадр: срез земли ковшом, если он опущен и машина едет */
  update(dt, m) {
    if (this.tm > 0) this.tm -= dt;
    if (!this.on || !m || !m.s.bucket) return this._flush(dt, true);
    const b = m.s.bucket;
    if (m.hoe?.on || m.lift >= .12) return this._flush(dt);
    const d = Math.abs(m.v) * dt; if (!(d > 0) || Math.abs(m.v) < .25) return this._flush(dt);
    if (this.soil >= b.cap - .001) { if (!this.full) { this.full = true; this.ctx.toast('Ковш полон. Поднимите и высыпьте грунт клавишей T.'); } return this._flush(dt); }
    const [x, z] = m.loc(0, b.z + .6), vol = this.ctx.dig(x, z, b.W / 2, -CUT * d);
    if (vol < 0) { this.soil = Math.min(b.cap, this.soil - vol); this.cut -= vol; this.dirty = true; }
    this._flush(dt);
  }

  /* GPU обновляем не чаще SYNC с: полная выгрузка текстуры дорога */
  _flush(dt, force = false) { if (!this.dirty) return; if (this.tm > 0 && !force) return; this.ctx.sync(); this.dirty = false; this.tm = SYNC; }

  /* высыпать грунт в кучу перед ковшом; возвращает объём высыпанного, м³ */
  dump(m) {
    const k = this.ctx; if (this.soil <= .001) return 0;
    const [x, z] = m.loc(0, m.s.bucket.z + 2.2), r = 1.6;
    let placed = 0;
    for (let i = 0; i < 3 && this.soil - placed > .001; i++) placed += k.dig(x, z, r, (this.soil - placed) / (Math.PI * r * r * .5));
    this.soil = Math.max(0, this.soil - placed); this.full = false; this.dirty = true; this._flush(0, true);
    k.toast(`Высыпал грунт: ${placed.toFixed(2)} м³. В ковше ${this.soil.toFixed(2)} м³.`);
    return placed;
  }
}
