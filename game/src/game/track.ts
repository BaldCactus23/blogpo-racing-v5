import { RACE_CONFIG } from './config';

export function smoothstep(a: number, b: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Signed centreline curvature: positive turns left, negative turns right. */
export function curvatureAt(s: number): number {
  const port = smoothstep(105, 150, s) - smoothstep(260, 305, s);
  const gallery = smoothstep(305, 345, s) - smoothstep(440, 485, s);
  return port / 145 - gallery / 165;
}

export function shadeAt(s: number): number {
  return smoothstep(325, 350, s) - smoothstep(430, 458, s);
}

export function zoneAt(s: number): 'cafe' | 'port' | 'gallery' | 'bridge' | 'finish' {
  if (s < 120) return 'cafe';
  if (s < 300) return 'port';
  if (s < 480) return 'gallery';
  if (s < 570) return 'bridge';
  return 'finish';
}

export function advanceOnCurve(speed: number, x: number, dt: number, s: number): number {
  const offsetFactor = Math.max(0.78, Math.min(1.22, 1 + x * curvatureAt(s)));
  return speed * dt / offsetFactor;
}

export function nearestLane(x: number, previousDirection: number, startLane: number): number {
  const d = RACE_CONFIG.LANE_X.map((lane) => Math.abs(x - lane));
  const best = Math.min(...d);
  const tied = d.map((v, i) => Math.abs(v - best) < 1e-7 ? i : -1).filter((i) => i >= 0);
  if (tied.length < 2) return d.indexOf(best);
  if (previousDirection < 0) return tied[0];
  if (previousDirection > 0) return tied[tied.length - 1];
  return tied.includes(startLane) ? startLane : tied[0];
}
