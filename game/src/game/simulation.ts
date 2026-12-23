import { RACE_CONFIG } from './config';
import { hashSeed, mulberry32, shuffle } from './prng';
import { advanceOnCurve, curvatureAt, nearestLane } from './track';
import type {
  FinishResult, GiftRow, Personality, Prize, RaceEvent, RaceState, Racer, RacerId,
} from './types';

interface PendingPrize {
  beat: number;
  time: number;
  racer: RacerId;
  prize: Prize;
  row: number;
  choice: number;
}

const START: Record<RacerId, { s: number; lane: number; personality: Personality }> = {
  gold: { s: 10, lane: 0, personality: 'inside' },
  mint: { s: 6, lane: 2, personality: 'attacker' },
  rose: { s: 2, lane: 1, personality: 'player' },
  lilac: { s: -4, lane: 1, personality: 'careful' },
  sky: { s: -8, lane: 2, personality: 'risk' },
};
const ORDER: RacerId[] = ['rose', 'gold', 'mint', 'lilac', 'sky'];

export class RaceSimulation {
  readonly state: RaceState;
  readonly prizeLayout: Record<RacerId, Prize[][]>;
  private readonly pending: PendingPrize[] = [];
  private readonly attacked = [new Set<RacerId>(), new Set<RacerId>(), new Set<RacerId>()];
  private readonly decisionRandom: () => number;
  private readonly slipstream: boolean;
  private readonly demoTargetPlayer: boolean;
  private readonly getBeat: () => number;

  constructor(seed = 5305, options: { slipstream?: boolean; demoTargetPlayer?: boolean; getBeat?: () => number } = {}) {
    this.slipstream = options.slipstream ?? RACE_CONFIG.SLIPSTREAM_ENABLED;
    this.demoTargetPlayer = options.demoTargetPlayer ?? false;
    this.getBeat = options.getBeat ?? (() => this.state.time * RACE_CONFIG.BPM / 60);
    this.decisionRandom = mulberry32(hashSeed(seed, 'decisions'));
    const racers = ORDER.map((id) => this.createRacer(id));
    this.state = {
      seed,
      time: 0,
      phase: 'title',
      racers,
      gifts: RACE_CONFIG.GIFT_ROWS.map((s, index) => ({ index, s, playerChoice: null, playerPrize: null, openedAt: 0 })),
      traffic: {
        s: 145, x: 0, startX: 0, targetX: 0, speed: 10, warning: 0, maneuver: 0,
        row: -1, target: null, targetLane: 1, indicator: 0, coneRock: 0,
        maneuverUsedRows: 0, contactDone: false,
      },
      events: [], finishResult: null, finishShownAt: 0,
    };
    const prizeRandom = mulberry32(hashSeed(seed, 'prizes'));
    this.prizeLayout = Object.fromEntries(ORDER.map((id) => [id, RACE_CONFIG.GIFT_ROWS.map(() =>
      shuffle<Prize>(['magnet', 'turbo', 'shield'], prizeRandom))])) as Record<RacerId, Prize[][]>;
    // The filmed layout is fixed before racing. Bot paths below never read these hidden values.
    this.setPrize('rose', 0, 0, 'turbo');
    this.setPrize('rose', 0, 2, 'shield');
    this.setPrize('rose', 0, 1, 'magnet');
    this.setPrize('mint', 0, 2, 'magnet');
    if (this.demoTargetPlayer) {
      this.setPrize('mint', 0, 2, 'turbo');
      this.setPrize('rose', 0, 1, 'turbo');
      this.setPrize('lilac', 0, 1, 'magnet');
    }
    for (const racer of racers) this.planLane(racer, 0);
  }

  private setPrize(id: RacerId, row: number, lane: number, prize: Prize): void {
    this.prizeLayout[id][row][lane] = prize;
  }

  private createRacer(id: RacerId): Racer {
    const start = START[id];
    return {
      id, personality: start.personality, s: start.s, previousS: start.s,
      x: RACE_CONFIG.LANE_X[start.lane], previousX: RACE_CONFIG.LANE_X[start.lane],
      targetX: RACE_CONFIG.LANE_X[start.lane], speed: RACE_CONFIG.BASE_SPEED,
      baseSpeed: RACE_CONFIG.BASE_SPEED, startLane: start.lane, lastDirection: 0,
      finished: false, finishTime: null, pickedRows: 0, plannedLanes: [-1, -1, -1],
      turbo: 0, turboLane: 0, shield: 0, shieldUsed: false, slow: 0, boost: 0,
      slipBoost: 0, slipTimer: 0, slipWindow: 0, slipCandidate: null, slipUsedFor: null,
      icon: null, iconAt: 0, iconUntil: 0,
    };
  }

  get player(): Racer {
    return this.state.racers[0];
  }

  start(): void {
    if (this.state.phase === 'title' || this.state.phase === 'paused') this.state.phase = 'running';
  }

  pause(): void {
    if (this.state.phase === 'running') this.state.phase = 'paused';
  }

  place(id: RacerId = 'rose'): number {
    const racer = this.state.racers.find((r) => r.id === id)!;
    return 1 + this.state.racers.filter((other) => other.id !== id && other.s > racer.s).length;
  }

  step(dt: number, playerTargetX: number): void {
    if (this.state.phase !== 'running') return;
    this.state.time += dt;
    this.player.targetX = Math.max(RACE_CONFIG.PLAYER_MIN_X, Math.min(RACE_CONFIG.PLAYER_MAX_X, playerTargetX));
    for (const racer of this.state.racers) {
      racer.previousS = racer.s;
      racer.previousX = racer.x;
    }
    this.updateTraffic(dt);
    for (const racer of this.state.racers) {
      if (!racer.finished) this.updateRacer(racer, dt);
    }
    this.resolveCarContacts();
    this.resolveTrafficContact();
    this.activatePendingPrizes();
    this.updateIcons();
    this.finalizeFinish();
  }

  private updateRacer(racer: Racer, dt: number): void {
    for (let row = 0; row < 3; row++) {
      if (racer.plannedLanes[row] < 0 && racer.s + RACE_CONFIG.FRONT_AXLE > RACE_CONFIG.GIFT_ROWS[row] - 90) {
        this.planLane(racer, row);
      }
    }
    if (racer.personality !== 'player') this.updateBotSteering(racer);
    const oldX = racer.x;
    const response = 1 - Math.exp(-3 * dt / RACE_CONFIG.STEER_TIME);
    racer.x += (racer.targetX - racer.x) * response;
    racer.x = Math.max(RACE_CONFIG.PLAYER_MIN_X, Math.min(RACE_CONFIG.PLAYER_MAX_X, racer.x));
    const dx = racer.x - oldX;
    if (Math.abs(dx) > 1e-6) racer.lastDirection = Math.sign(dx);

    racer.turbo = Math.max(0, racer.turbo - dt);
    const oldShield = racer.shield;
    racer.shield = Math.max(0, racer.shield - dt);
    if (oldShield > 0 && racer.shield === 0 && !racer.shieldUsed) {
      racer.boost = Math.max(racer.boost, .8);
      this.log({ time: this.state.time, type: 'shield', racer: racer.id, outcome: 'unused energy: 0.8 s thrust' });
    }
    racer.slow = Math.max(0, racer.slow - dt);
    racer.boost = Math.max(0, racer.boost - dt);
    racer.slipBoost = Math.max(0, racer.slipBoost - dt);
    racer.slipWindow = Math.max(0, racer.slipWindow - dt);

    let targetSpeed = racer.baseSpeed;
    if (racer.slow > 0) targetSpeed *= 0.8;
    if (racer.boost > 0) targetSpeed *= 1.12;
    if (racer.slipBoost > 0) targetSpeed *= 1 + RACE_CONFIG.SLIPSTREAM_BOOST;
    if (racer.turbo > 0 && Math.abs(racer.x - racer.turboLane) < 0.95) {
      targetSpeed *= 1 + RACE_CONFIG.TURBO_BOOST;
    }
    const accel = targetSpeed > racer.speed ? 8 : 12;
    racer.speed += Math.max(-accel * dt, Math.min(accel * dt, targetSpeed - racer.speed));
    racer.s += advanceOnCurve(racer.speed, racer.x, dt, racer.s);
    this.checkPickups(racer, dt);
    this.updateSlipstream(racer, dt);
    this.checkFinish(racer, dt);
  }

  private planLane(racer: Racer, row: number): void {
    if (racer.personality === 'player' || racer.plannedLanes[row] >= 0) return;
    const giftS = RACE_CONFIG.GIFT_ROWS[row];
    let lane = 1;
    if (racer.personality === 'inside') {
      lane = curvatureAt(giftS + 35) >= 0 ? 0 : 2;
    } else if (racer.personality === 'attacker') {
      const leader = this.nearestAhead(racer);
      lane = leader && leader.x <= 0 ? 2 : leader ? 0 : (row % 2 === 0 ? 2 : 0);
    } else if (racer.personality === 'risk') {
      lane = row === 1 ? 0 : 2;
    } else if (racer.personality === 'careful') {
      lane = this.state.traffic.targetX > 0.5 ? 0 : this.state.traffic.targetX < -0.5 ? 2 : 1;
    }
    // Small deterministic decision variation is isolated from the prize permutation.
    if (row > 0 && this.decisionRandom() < 0.12 && racer.personality !== 'inside') lane = 1;
    racer.plannedLanes[row] = lane;
    racer.targetX = RACE_CONFIG.LANE_X[lane];
  }

  private updateBotSteering(racer: Racer): void {
    for (let row = 0; row < 3; row++) {
      if ((racer.pickedRows & (1 << row)) === 0 && RACE_CONFIG.GIFT_ROWS[row] - racer.s < 90) {
        racer.targetX = RACE_CONFIG.LANE_X[racer.plannedLanes[row]];
      }
    }
    const traffic = this.state.traffic;
    const nearVan = Math.abs(traffic.s - racer.s) < (racer.personality === 'careful' ? 24 : 14);
    if (nearVan && (traffic.warning > 0 || traffic.maneuver > 0 || traffic.target === racer.id)) {
      const avoid = this.freeAvoidLane(racer, traffic.targetLane);
      racer.targetX = RACE_CONFIG.LANE_X[avoid];
    }
    const ahead = this.nearestAhead(racer);
    if (ahead && ahead.s - racer.s < 5 && Math.abs(ahead.x - racer.x) < 1.0) {
      const direction = ahead.x > 0 ? -1 : 1;
      const candidate = Math.max(RACE_CONFIG.PLAYER_MIN_X, Math.min(RACE_CONFIG.PLAYER_MAX_X, ahead.x + direction * 2.1));
      if (this.laneHasSpace(racer, candidate)) racer.targetX = candidate;
    }
  }

  private laneHasSpace(racer: Racer, x: number): boolean {
    return !this.state.racers.some((other) => other.id !== racer.id && !other.finished &&
      Math.abs(other.s - racer.s) < 4.5 && Math.abs(other.x - x) < 1.3);
  }

  private freeAvoidLane(racer: Racer, blockedLane: number): number {
    let best = blockedLane === 0 ? 2 : 0;
    let bestScore = Infinity;
    for (let lane = 0; lane < 3; lane++) {
      if (lane === blockedLane) continue;
      const x = RACE_CONFIG.LANE_X[lane];
      let score = Math.abs(x - racer.x) * 0.1;
      for (const other of this.state.racers) {
        if (other.id !== racer.id && Math.abs(other.s - racer.s) < 7 && Math.abs(other.x - x) < 1.5) score += 100;
      }
      if (score < bestScore) { bestScore = score; best = lane; }
    }
    return best;
  }

  private nearestAhead(racer: Racer): Racer | null {
    let result: Racer | null = null;
    let gap = Infinity;
    for (const other of this.state.racers) {
      const d = other.s - racer.s;
      if (other.id !== racer.id && !other.finished && d > 0 && d < gap) { gap = d; result = other; }
    }
    return result;
  }

  private checkPickups(racer: Racer, dt: number): void {
    const previousFront = racer.previousS + RACE_CONFIG.FRONT_AXLE;
    const currentFront = racer.s + RACE_CONFIG.FRONT_AXLE;
    for (const row of this.state.gifts) {
      const bit = 1 << row.index;
      if ((racer.pickedRows & bit) || previousFront >= row.s || currentFront < row.s) continue;
      const fraction = Math.max(0, Math.min(1, (row.s - previousFront) / Math.max(1e-8, currentFront - previousFront)));
      const crossingX = racer.previousX + (racer.x - racer.previousX) * fraction;
      const choice = nearestLane(crossingX, racer.lastDirection, racer.startLane);
      const prize = this.prizeLayout[racer.id][row.index][choice];
      racer.pickedRows |= bit;
      const crossingTime = this.state.time - (1 - fraction) * dt;
      this.log({ time: crossingTime, type: 'pickup', racer: racer.id,
        row: row.index, choice: choice + 1, prize, outcome: 'selected' });
      const beat = Math.floor(this.getBeat()) + 1;
      this.pending.push({ beat, time: crossingTime, racer: racer.id, prize, row: row.index, choice });
      racer.icon = prize; racer.iconAt = beat * 60 / RACE_CONFIG.BPM; racer.iconUntil = racer.iconAt + 1.5;
      if (racer.id === 'rose') {
        row.playerChoice = choice; row.playerPrize = prize; row.openedAt = racer.iconAt;
      }
    }
  }

  private activatePendingPrizes(): void {
    const beat = this.getBeat();
    const due = this.pending.filter((item) => item.beat <= beat).sort((a, b) => {
      const aRacer = this.state.racers.find((r) => r.id === a.racer)!;
      const bRacer = this.state.racers.find((r) => r.id === b.racer)!;
      return a.time - b.time || aRacer.s - bRacer.s || a.racer.localeCompare(b.racer);
    });
    for (const pending of due) {
      this.pending.splice(this.pending.indexOf(pending), 1);
      const racer = this.state.racers.find((r) => r.id === pending.racer)!;
      if (pending.prize === 'turbo') {
        racer.turbo = RACE_CONFIG.TURBO_DURATION;
        racer.turboLane = RACE_CONFIG.LANE_X[pending.choice];
        this.log({ time: this.state.time, type: 'turbo', racer: racer.id, row: pending.row, prize: 'turbo', outcome: 'active' });
      } else if (pending.prize === 'shield') {
        racer.shield = RACE_CONFIG.SHIELD_DURATION; racer.shieldUsed = false;
        this.log({ time: this.state.time, type: 'shield', racer: racer.id, row: pending.row, prize: 'shield', outcome: 'active' });
      } else {
        this.applyMagnet(racer, pending.row);
      }
    }
  }

  private applyMagnet(owner: Racer, row: number): void {
    const candidates = this.state.racers.filter((r) => r.id !== owner.id && !r.finished && !this.attacked[row].has(r.id));
    let target = candidates.filter((r) => r.s > owner.s).sort((a, b) => a.s - b.s).shift() ?? null;
    if (!target) target = candidates.filter((r) => r.s < owner.s).sort((a, b) => b.s - a.s).shift() ?? null;
    const traffic = this.state.traffic;
    const active = traffic.warning > 0 || traffic.maneuver > 0 || (traffic.target !== null && !traffic.contactDone);
    if (!target || active || (traffic.maneuverUsedRows & (1 << row)) || traffic.s < owner.s + 4 || owner.s > 555) {
      owner.boost = 1.25;
      this.log({ time: this.state.time, type: 'fallback', racer: owner.id, row, prize: 'magnet', target: target?.id,
        outcome: 'blue thrust: no safe van maneuver' });
      return;
    }
    const targetLane = nearestLane(target.x, target.lastDirection, target.startLane);
    const avoidLane = this.freeAvoidLane(target, targetLane);
    const passageBlocked = this.state.racers.some((r) => r.id !== target.id &&
      Math.abs(r.s - target.s) < 5 && Math.abs(r.x - RACE_CONFIG.LANE_X[avoidLane]) < 1.45);
    if (passageBlocked || traffic.s < target.s + 4 || traffic.s > target.s + 80) {
      owner.boost = 1.25;
      this.log({ time: this.state.time, type: 'fallback', racer: owner.id, row, prize: 'magnet', target: target.id,
        outcome: 'blue thrust: no 1.5-car escape' });
      return;
    }
    this.attacked[row].add(target.id);
    traffic.row = row; traffic.target = target.id; traffic.targetLane = targetLane;
    traffic.startX = traffic.x; traffic.targetX = RACE_CONFIG.LANE_X[targetLane];
    traffic.warning = 1; traffic.maneuver = 0; traffic.contactDone = false; traffic.indicator = 0;
    this.log({ time: this.state.time, type: 'magnet', racer: owner.id, row, prize: 'magnet', target: target.id,
      outcome: `locked lane ${targetLane + 1}; warning` });
  }

  private updateTraffic(dt: number): void {
    const traffic = this.state.traffic;
    traffic.s += traffic.speed * dt;
    traffic.coneRock = Math.max(0, traffic.coneRock - dt);
    if (traffic.warning > 0) {
      traffic.warning = Math.max(0, traffic.warning - dt);
      traffic.indicator += dt;
      if (traffic.warning === 0 && traffic.target) traffic.maneuver = 1;
    } else if (traffic.maneuver > 0) {
      traffic.maneuver = Math.max(0, traffic.maneuver - dt);
      const t = 1 - traffic.maneuver;
      const eased = t * t * (3 - 2 * t);
      traffic.x = traffic.startX + (traffic.targetX - traffic.startX) * eased;
      traffic.indicator += dt;
      if (traffic.maneuver === 0) traffic.maneuverUsedRows |= 1 << traffic.row;
    }
    if (traffic.target && traffic.maneuver === 0 && traffic.warning === 0) {
      const target = this.state.racers.find((r) => r.id === traffic.target)!;
      if (!traffic.contactDone && target.s > traffic.s + 5) {
        this.log({ time: this.state.time, type: 'magnet', racer: target.id, row: traffic.row,
          target: target.id, outcome: 'evaded; maneuver exhausted' });
        traffic.target = null; traffic.contactDone = true;
      }
    }
  }

  private resolveTrafficContact(): void {
    const traffic = this.state.traffic;
    if (!traffic.target || traffic.contactDone || traffic.warning > 0 || traffic.maneuver > 0) return;
    const target = this.state.racers.find((r) => r.id === traffic.target)!;
    if (Math.abs(target.s - traffic.s) > 2.25 || Math.abs(target.x - traffic.x) > 1.2) return;
    traffic.contactDone = true; traffic.coneRock = 1;
    if (target.shield > 0 && !target.shieldUsed) {
      target.shieldUsed = true; target.shield = 0;
      this.log({ time: this.state.time, type: 'contact', racer: target.id, row: traffic.row,
        target: target.id, outcome: 'shield absorbed; no speed loss' });
    } else {
      target.slow = 0.6;
      this.log({ time: this.state.time, type: 'contact', racer: target.id, row: traffic.row,
        target: target.id, outcome: '20% slowdown for 0.6 s' });
    }
    traffic.target = null;
  }

  private resolveCarContacts(): void {
    const racers = this.state.racers;
    for (const racer of racers) {
      if (racer.finished) continue;
      for (const other of racers) {
        const gap = other.s - racer.s;
        if (other.id === racer.id || gap <= 0 || gap > 2.5 || Math.abs(other.x - racer.x) > 1.05) continue;
        racer.speed = Math.min(racer.speed, Math.max(18, other.speed * 1.01));
      }
    }
  }

  private updateSlipstream(racer: Racer, dt: number): void {
    if (!this.slipstream || racer.finished) return;
    const ahead = this.nearestAhead(racer);
    const gap = ahead ? ahead.s - racer.s : Infinity;
    const inWake = ahead && gap >= 1 && gap <= 3 && Math.abs(ahead.x - racer.x) < 0.65;
    if (inWake) {
      if (racer.slipCandidate !== ahead.id) { racer.slipCandidate = ahead.id; racer.slipTimer = 0; }
      if (racer.slipUsedFor !== ahead.id) racer.slipTimer += dt;
      if (racer.slipTimer >= RACE_CONFIG.SLIPSTREAM_DELAY && racer.slipUsedFor !== ahead.id) {
        racer.slipWindow = RACE_CONFIG.SLIPSTREAM_WINDOW;
      }
      racer.speed = Math.min(racer.speed, ahead.speed * 1.015);
    } else {
      if (racer.slipCandidate && racer.slipWindow > 0 && ahead && racer.slipUsedFor !== ahead.id &&
          Math.abs(racer.x - ahead.x) >= 0.9) {
        racer.slipBoost = RACE_CONFIG.SLIPSTREAM_DURATION;
        racer.slipUsedFor = ahead.id; racer.slipWindow = 0;
        racer.icon = 'slipstream'; racer.iconAt = this.state.time; racer.iconUntil = this.state.time + 1;
        this.log({ time: this.state.time, type: 'slipstream', racer: racer.id, target: ahead.id, outcome: '12% for 2 s' });
      }
      if (!ahead || gap > 4) { racer.slipCandidate = null; racer.slipTimer = 0; racer.slipUsedFor = null; }
    }
  }

  private checkFinish(racer: Racer, dt: number): void {
    const previous = racer.previousS + RACE_CONFIG.FRONT_AXLE;
    const current = racer.s + RACE_CONFIG.FRONT_AXLE;
    if (previous >= RACE_CONFIG.LENGTH || current < RACE_CONFIG.LENGTH) return;
    const fraction = (RACE_CONFIG.LENGTH - previous) / Math.max(1e-8, current - previous);
    racer.finished = true;
    racer.finishTime = this.state.time - dt + fraction * dt;
  }

  private finalizeFinish(): void {
    if (!this.player.finished || this.state.finishResult) return;
    const ranked = this.state.racers.filter((racer) => racer.finishTime !== null)
      .sort((a, b) => a.finishTime! - b.finishTime! || a.id.localeCompare(b.id));
    for (let index = 0; index < ranked.length; index++) {
      const racer = ranked[index];
      if (this.state.events.some((event) => event.type === 'finish' && event.racer === racer.id)) continue;
      this.log({ time: racer.finishTime!, type: 'finish', racer: racer.id, place: index + 1, outcome: 'front axle crossed' });
    }
    const place = ranked.findIndex((racer) => racer.id === 'rose') + 1;
    const result: FinishResult = { seed: this.state.seed, place, time: this.player.finishTime!,
      gap: Math.max(0, this.player.finishTime! - ranked[0].finishTime!), events: [...this.state.events] };
    this.state.finishResult = result;
    this.state.phase = 'finished';
    this.state.finishShownAt = this.state.time;
  }

  private updateIcons(): void {
    for (const racer of this.state.racers) {
      if (racer.icon && this.state.time > racer.iconUntil) racer.icon = null;
      if (racer.shieldUsed && racer.shield === 0) racer.shieldUsed = false;
    }
  }

  private log(event: RaceEvent): void {
    this.state.events.push(event);
    if (this.state.events.length > 240) this.state.events.shift();
  }
}
