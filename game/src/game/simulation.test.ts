import { describe, expect, it } from 'vitest';
import { RaceSimulation } from './simulation';
import { nearestLane } from './track';

function runToFinish(sim: RaceSimulation, target: (time: number) => number = () => 0) {
  for (let i = 0; i < 5000 && sim.state.phase !== 'finished'; i++) sim.step(1 / 60, target(sim.state.time));
  expect(sim.state.finishResult).not.toBeNull();
  return sim.state.finishResult!;
}

describe('RaceSimulation', () => {
  it('starts the player third of five; the van is not ranked', () => {
    const sim = new RaceSimulation();
    expect(sim.place()).toBe(3);
    expect(sim.state.racers).toHaveLength(5);
    expect(sim.state.racers.some((racer) => (racer.id as string) === 'van')).toBe(false);
  });

  it('collects exactly three independent prizes per racer and finishes', () => {
    const sim = new RaceSimulation();
    sim.start();
    runToFinish(sim);
    expect(sim.state.racers.map((racer) => racer.pickedRows)).toEqual([7, 7, 7, 7, 7]);
    expect(sim.state.events.filter((event) => event.type === 'pickup')).toHaveLength(15);
  });

  it('uses front-axle crossing and never awards a row twice after a skipped frame', () => {
    const sim = new RaceSimulation(); sim.start();
    sim.player.s = sim.player.previousS = 110;
    sim.step(.5, -2.35);
    expect(sim.player.pickedRows & 1).toBe(1);
    sim.step(.5, -2.35);
    expect(sim.state.events.filter((event) => event.type === 'pickup' && event.racer === 'rose' && event.row === 0)).toHaveLength(1);
  });

  it('keeps hidden prize permutations out of bot decisions', () => {
    const a = new RaceSimulation(812), b = new RaceSimulation(812);
    for (const id of ['gold', 'mint', 'lilac', 'sky'] as const) b.prizeLayout[id][0].reverse();
    a.start(); b.start();
    for (let i = 0; i < 180; i++) { a.step(1 / 60, 0); b.step(1 / 60, 0); }
    expect(b.state.racers.map((racer) => [racer.id, racer.s, racer.x, racer.targetX]))
      .toEqual(a.state.racers.map((racer) => [racer.id, racer.s, racer.x, racer.targetX]));
  });

  it('mints magnet targets gold through ordinary target selection', () => {
    const sim = new RaceSimulation(); sim.start();
    for (let i = 0; i < 600 && !sim.state.events.some((event) => event.type === 'magnet' && event.racer === 'mint'); i++) sim.step(1 / 60, 0);
    const attack = sim.state.events.find((event) => event.type === 'magnet' && event.racer === 'mint');
    expect(attack?.target).toBe('gold');
    expect(attack?.outcome).toContain('warning');
  });

  it('allows the alternate demonstration to target the player', () => {
    const sim = new RaceSimulation(5305, { demoTargetPlayer: true }); sim.start();
    for (let i = 0; i < 600 && !sim.state.events.some((event) => event.type === 'magnet' && event.racer === 'lilac'); i++) sim.step(1 / 60, 0);
    expect(sim.state.events.find((event) => event.type === 'magnet' && event.racer === 'lilac')?.target).toBe('rose');
  });

  it('absorbs one van contact with shield and slows without it', () => {
    const sim = new RaceSimulation(); sim.start();
    const internal = sim as unknown as { resolveTrafficContact: () => void };
    Object.assign(sim.state.traffic, { target: 'rose', s: sim.player.s, x: sim.player.x, warning: 0, maneuver: 0, contactDone: false });
    sim.player.shield = 3;
    internal.resolveTrafficContact();
    expect(sim.player.slow).toBe(0);
    expect(sim.state.events.at(-1)?.outcome).toContain('shield absorbed');
    Object.assign(sim.state.traffic, { target: 'rose', s: sim.player.s, x: sim.player.x, warning: 0, maneuver: 0, contactDone: false });
    internal.resolveTrafficContact();
    expect(sim.player.slow).toBeCloseTo(.6);
  });

  it('falls back to blue thrust when no safe van manoeuvre exists', () => {
    const sim = new RaceSimulation(); sim.start();
    sim.state.traffic.s = sim.player.s;
    (sim as unknown as { applyMagnet: (owner: typeof sim.player, row: number) => void }).applyMagnet(sim.player, 0);
    expect(sim.player.boost).toBeCloseTo(1.25);
    expect(sim.state.events.at(-1)?.type).toBe('fallback');
  });

  it('reproduces finish and event log for the same seed and input', () => {
    const target = (time: number) => time < 5 ? -2.35 : time < 10 ? 2.35 : 0;
    const a = new RaceSimulation(995), b = new RaceSimulation(995);
    a.start(); b.start();
    expect(runToFinish(a, target)).toEqual(runToFinish(b, target));
  });

  it('resolves a same-step photo finish by interpolated crossing time', () => {
    const sim = new RaceSimulation(); sim.start();
    const gold = sim.state.racers.find((racer) => racer.id === 'gold')!;
    gold.personality = 'player';
    Object.assign(sim.player, { s: 657.1, previousS: 657.1, x: 0, targetX: 0 });
    Object.assign(gold, { s: 657.4, previousS: 657.4, x: 0, targetX: 0 });
    sim.step(1 / 60, 0);
    expect(sim.state.finishResult?.place).toBe(2);
    expect(sim.state.finishResult!.time).toBeGreaterThan(0);
    expect(sim.state.finishResult!.time).toBeLessThan(1 / 60);
    expect(sim.state.finishResult!.gap).toBeGreaterThan(0);
  });

  it('resolves exact lane ties by motion and then start lane', () => {
    expect(nearestLane(-1.175, -1, 2)).toBe(0);
    expect(nearestLane(-1.175, 1, 0)).toBe(1);
    expect(nearestLane(1.175, 0, 1)).toBe(1);
    expect(nearestLane(1.175, 0, 2)).toBe(2);
  });
});


describe('Driving details', () => {
  it('rewards an inside line on the signed left curve', async () => {
    const { advanceOnCurve } = await import('./track');
    const inside = advanceOnCurve(30, -2.35, 1, 200);
    const outside = advanceOnCurve(30, 2.35, 1, 200);
    expect(inside).toBeGreaterThan(outside);
  });

  it('activates slipstream only after a timed wake and a lateral exit', () => {
    const sim = new RaceSimulation(1, { slipstream: true });
    const gold = sim.state.racers.find((racer) => racer.id === 'gold')!;
    Object.assign(gold, { s: 2, x: 0 });
    Object.assign(sim.player, { s: 0, x: 0 });
    const internal = sim as unknown as { updateSlipstream: (racer: typeof sim.player, dt: number) => void };
    internal.updateSlipstream(sim.player, .8);
    expect(sim.player.slipWindow).toBeCloseTo(1);
    sim.player.x = 1.2;
    internal.updateSlipstream(sim.player, 1 / 60);
    expect(sim.player.slipBoost).toBeCloseTo(2);
    expect(sim.state.events.at(-1)?.type).toBe('slipstream');
  });

  it('does not activate slipstream when disabled', () => {
    const sim = new RaceSimulation(1, { slipstream: false });
    const gold = sim.state.racers.find((racer) => racer.id === 'gold')!;
    Object.assign(gold, { s: 2, x: 0 });
    Object.assign(sim.player, { s: 0, x: 0 });
    const internal = sim as unknown as { updateSlipstream: (racer: typeof sim.player, dt: number) => void };
    internal.updateSlipstream(sim.player, .8);
    sim.player.x = 1.2;
    internal.updateSlipstream(sim.player, 1 / 60);
    expect(sim.player.slipBoost).toBe(0);
  });

  it('turns unused shield energy into a short boost', () => {
    const sim = new RaceSimulation(); sim.start();
    sim.player.shield = .01;
    sim.step(1 / 60, 0);
    expect(sim.player.boost).toBeCloseTo(.8 - 1 / 60);
    expect(sim.state.events.at(-1)?.outcome).toContain('unused energy');
  });
});
