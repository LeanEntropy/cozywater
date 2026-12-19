// Wall time only schedules ticks. The scene always advances in integer frames.
export class FilmClock {
  frame = 0;
  private last?: number;
  private remainder = 0;
  constructor(private readonly simulate: (dt: number, frame: number) => void) {}
  step() {
    this.simulate(1 / 60, ++this.frame);
  }
  advance(now: number) {
    this.remainder += Math.min(100, now - (this.last ?? now)) * 60;
    this.last = now;
    while (this.remainder >= 1000 - 1e-8) {
      this.remainder -= 1000;
      this.step();
    }
  }
}
