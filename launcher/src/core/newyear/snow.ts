/**
 * The snow of the New Year theme: flakes that fall, a drift that grows at the bottom, puffs of what was blown off it.
 * Pure numbers in CSS px; the screen (ui/newyear) draws them.
 *
 *   new Snow(random)
 *   resize(w, h)                 the field; the drift that was there stays
 *   amount                       how many flakes are in the air
 *   step(dt, passed)             one step: `dt` seconds of falling (cut after a pause), `passed` the real time
 *   sweep(x, y, vx, vy)          the pointer is here, moving so many px a second
 *   moved(dx, dy)                the window moved; counted in the next step as a speed, so the rate of the screen does not matter
 *   lively                       puffs or wind in the air: draw it more often
 *   drift, column, flakes, puffs what to draw: heights of the columns, a column's width, the particles
 */
export interface Flake { x: number; y: number; r: number; fall: number; phase: number; sway: number; push: number }
export interface Puff { x: number; y: number; vx: number; vy: number; r: number; age: number; life: number }

/** The highest the drift gets; the empty strip under the cards is 18. */
export const DRIFT_TOP = 24;
const MOST_PUFFS = 420, STEEP = 1.1;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export class Snow {
  readonly column = 4;
  amount = 70;
  w = 0;
  h = 0;
  drift = new Float32Array(0);
  flakes: Flake[] = [];
  puffs: Puff[] = [];
  private roof = new Float32Array(0);
  private wind = 0;
  private lift = 0;
  private went = { x: 0, y: 0 };

  constructor(private readonly random: () => number = Math.random) {}

  private between(a: number, b: number) { return a + this.random() * (b - a); }

  resize(w: number, h: number) {
    const was = this.drift, first = !this.w;
    this.w = w;
    this.h = h;
    this.drift = new Float32Array(Math.ceil(w / this.column) + 1).map((_, i) => was[i] ?? 0);
    this.roof = this.drift.map((_, i) => DRIFT_TOP * (.62 + .2 * Math.sin(i * .043) + .18 * Math.sin(i * .017 + 2)));
    if (first) while (this.flakes.length < this.amount) this.add(this.between(-h * .5, h * .6)); // it snows already, not a curtain from the top
  }

  private add(y: number) {
    const r = this.between(.8, 2.4);
    this.flakes.push({ x: this.between(0, this.w), y, r, fall: 12 + r * 13, phase: this.between(0, 6.3), sway: this.between(.5, 1.3), push: 0 });
  }

  /** Snow on the drift around x; the higher the place already is, the less stays. */
  private pour(x: number, much: number) {
    const at = x / this.column;
    for (let i = Math.max(0, Math.floor(at - 12)); i <= Math.min(this.drift.length - 1, at + 12); i++) {
      const d = (i - at) / 5;
      this.drift[i] += much * Math.exp(-d * d) * Math.max(0, 1 - this.drift[i] / this.roof[i]);
    }
  }

  /** Takes a part of a column off and throws it into the air. */
  private blow(i: number, part: number, vx: number, vy: number) {
    const off = this.drift[i] * part;
    if (off < .02) return;
    this.drift[i] -= off;
    if (this.puffs.length < MOST_PUFFS && this.random() < off * .9) this.puffs.push({
      x: i * this.column + this.between(-3, 3), y: this.h - this.drift[i] - this.between(0, off), vx: vx * this.between(.4, 1.1) + this.between(-25, 25),
      vy: vy * this.between(.4, 1.2), r: this.between(.7, 2), age: 0, life: this.between(.7, 1.7),
    });
  }

  /** Something flies fast: worth more pictures a second than quiet snow. */
  get lively() { return this.puffs.length > 0 || Math.abs(this.wind) > 20 || Math.abs(this.lift) > 20; }

  sweep(x: number, y: number, vx: number, vy: number) {
    const speed = Math.min(900, Math.hypot(vx, vy)), reach = 34 + speed * .05, side = clamp(vx, -900, 900) * .35;
    for (let i = Math.max(0, Math.floor((x - reach) / this.column)); i <= Math.min(this.drift.length - 1, (x + reach) / this.column); i++) {
      const dx = i * this.column - x, near = 1 - Math.abs(dx) / reach;
      if (near > 0 && this.h - this.drift[i] - y <= 26) this.blow(i, Math.min(1, near * (.18 + speed / 1400)), dx * 2.4 + side, -45 - speed * .16);
    }
    for (const f of this.flakes) {
      const dx = f.x - x, d = Math.hypot(dx, f.y - y);
      if (d < 60) f.push += (Math.sign(dx) || 1) * (1 - d / 60) * (12 + speed * .05);
    }
  }

  moved(dx: number, dy: number) { this.went.x += dx; this.went.y += dy; }

  /** What is in the air stays behind the window; a sharp move throws the drift up. */
  private jolt(passed: number) {
    const k = 1 / 60 / passed, dx = this.went.x * k, dy = this.went.y * k, speed = Math.hypot(dx, dy);
    this.went = { x: 0, y: 0 };
    if (!speed) return;
    this.wind = clamp(this.wind - dx * 5, -260, 260);
    this.lift = clamp(this.lift - dy * 3, -160, 160);
    if (speed < 5) return;
    for (let i = 0; i < this.drift.length; i++) if (this.random() < .7) this.blow(i, Math.min(.3, speed / 190), clamp(-dx * 6, -500, 500), Math.max(-420, -30 - speed * 2.4));
  }

  step(dt: number, passed = dt) {
    this.jolt(passed);
    this.wind *= Math.exp(-dt * 2.2);
    this.lift *= Math.exp(-dt * 3);
    if (this.flakes.length > this.amount) this.flakes.length = this.amount;
    while (this.flakes.length < this.amount) this.add(this.between(-this.h * .3, -6));
    const { drift, column, w, h } = this;
    this.flakes = this.flakes.filter((f) => {
      f.phase += dt * f.sway;
      f.push *= Math.exp(-dt * 2.5);
      f.x += (Math.sin(f.phase) * 9 + this.wind + f.push) * dt;
      f.y += (f.fall + this.lift) * dt;
      if (f.x < -8) f.x += w + 16; else if (f.x > w + 8) f.x -= w + 16;
      if (f.y < h - drift[clamp(Math.round(f.x / column), 0, drift.length - 1)]) return true;
      this.pour(f.x, f.r * .4); // full in about five minutes
      return false;
    });
    this.puffs = this.puffs.filter((p) => {
      p.age += dt;
      p.vy += 130 * dt;
      p.vx *= Math.exp(-dt * 1.4);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y < h - 1 || p.vy <= 0) return p.age < p.life;
      if (p.x > 0 && p.x < w) this.pour(p.x, p.r * .06);
      return false;
    });
    for (let i = 1; i < drift.length; i++) { // steep walls slide down
      const d = drift[i] - drift[i - 1];
      if (Math.abs(d) > STEEP) { const part = (d - Math.sign(d) * STEEP) * .3; drift[i] -= part; drift[i - 1] += part; }
    }
  }
}
