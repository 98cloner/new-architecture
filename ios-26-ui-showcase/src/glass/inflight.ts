export class InFlightGate {
  private n = 0;
  private since = 0;

  constructor(readonly max: number, readonly timeoutMs = 500) {}

  get active() { return this.max > 0; }
  get inFlight() { return this.n; }

  submitted() {
    if (this.active) this.n++;
  }

  completed(): boolean {
    if (this.n > 0) this.n--;
    return this.active && this.n < this.max;
  }

  shouldDefer(now: number): boolean {
    if (!this.active || this.n < this.max) {
      this.since = 0;
      return false;
    }
    if (!this.since) this.since = now;
    if (now - this.since >= this.timeoutMs) {
      this.n = 0;
      this.since = 0;
      return false;
    }
    return true;
  }
}
