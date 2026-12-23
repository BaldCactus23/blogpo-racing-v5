export type RacerId = 'rose' | 'gold' | 'mint' | 'lilac' | 'sky';
export type Prize = 'magnet' | 'turbo' | 'shield';
export type Personality = 'player' | 'inside' | 'attacker' | 'careful' | 'risk';
export type RacePhase = 'title' | 'running' | 'paused' | 'finished';
export type RenderQuality = 1 | 0.6666666666666666 | 0.5;

export interface RaceOptions {
  opponentCount?: 4;
  seed?: number;
  getBeat?: () => number;
  onFinish?: (result: FinishResult) => void;
  onExit?: () => void;
  onPhase?: (phase: RacePhase) => void;
  onReady?: () => void;
  onSound?: (enabled: boolean) => void;
  onError?: (message: string) => void;
  signal?: AbortSignal;
  slipstream?: boolean;
  quality?: RenderQuality;
  demoTargetPlayer?: boolean;
}

export interface RaceControls {
  play: () => void;
  pause: () => void;
  repeat: () => void;
  exit: () => void;
  toggleSound: () => void;
}

export interface Racer {
  id: RacerId;
  personality: Personality;
  s: number;
  previousS: number;
  x: number;
  previousX: number;
  targetX: number;
  speed: number;
  baseSpeed: number;
  startLane: number;
  lastDirection: number;
  finished: boolean;
  finishTime: number | null;
  pickedRows: number;
  plannedLanes: number[];
  turbo: number;
  turboLane: number;
  shield: number;
  shieldUsed: boolean;
  slow: number;
  boost: number;
  slipBoost: number;
  slipTimer: number;
  slipWindow: number;
  slipCandidate: RacerId | null;
  slipUsedFor: RacerId | null;
  icon: Prize | 'slipstream' | null;
  iconAt: number;
  iconUntil: number;
}

export interface GiftRow {
  index: number;
  s: number;
  playerChoice: number | null;
  playerPrize: Prize | null;
  openedAt: number;
}

export interface TrafficState {
  s: number;
  x: number;
  startX: number;
  targetX: number;
  speed: number;
  warning: number;
  maneuver: number;
  row: number;
  target: RacerId | null;
  targetLane: number;
  indicator: number;
  coneRock: number;
  maneuverUsedRows: number;
  contactDone: boolean;
}

export interface RaceEvent {
  time: number;
  type: 'pickup' | 'magnet' | 'turbo' | 'shield' | 'contact' | 'slipstream' | 'finish' | 'fallback';
  racer: RacerId;
  row?: number;
  choice?: number;
  prize?: Prize;
  target?: RacerId;
  outcome?: string;
  place?: number;
  gap?: number;
}

export interface FinishResult {
  seed: number;
  place: number;
  time: number;
  gap: number;
  events: RaceEvent[];
}

export interface RaceState {
  seed: number;
  time: number;
  phase: RacePhase;
  racers: Racer[];
  gifts: GiftRow[];
  traffic: TrafficState;
  events: RaceEvent[];
  finishResult: FinishResult | null;
  finishShownAt: number;
}

export interface PlayerControl {
  targetX: number;
}
