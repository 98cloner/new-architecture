import { describe, expect, it } from 'vitest';
import { InFlightGate } from '../src/glass/inflight';

describe('GPU in-flight gate', () => {
  it('is inert when max is zero', () => {
    const gate = new InFlightGate(0);
    gate.submitted();
    expect(gate.active).toBe(false);
    expect(gate.inFlight).toBe(0);
    expect(gate.shouldDefer(1)).toBe(false);
    expect(gate.completed()).toBe(false);
  });

  it('defers at the limit and resumes after a completion', () => {
    const gate = new InFlightGate(1);
    gate.submitted();
    expect(gate.shouldDefer(1)).toBe(true);
    expect(gate.completed()).toBe(true);
    expect(gate.shouldDefer(2)).toBe(false);
  });

  it('reports a freed slot only when below the limit', () => {
    const gate = new InFlightGate(2);
    gate.submitted();
    gate.submitted();
    gate.submitted();
    expect(gate.completed()).toBe(false);
    expect(gate.inFlight).toBe(2);
    expect(gate.completed()).toBe(true);
    expect(gate.inFlight).toBe(1);
  });

  it('never goes negative after spurious completions', () => {
    const gate = new InFlightGate(1);
    expect(gate.completed()).toBe(true);
    expect(gate.inFlight).toBe(0);
    gate.completed();
    expect(gate.inFlight).toBe(0);
  });

  it('gives up after the watchdog timeout and resets the count', () => {
    const gate = new InFlightGate(1, 500);
    gate.submitted();
    expect(gate.shouldDefer(100)).toBe(true);
    expect(gate.shouldDefer(599)).toBe(true);
    expect(gate.shouldDefer(600)).toBe(false);
    expect(gate.inFlight).toBe(0);
    expect(gate.shouldDefer(601)).toBe(false);
  });
});
