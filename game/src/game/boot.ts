import { getRaceControls, startRace } from './startRace';
import type { RaceOptions, RacePhase } from './types';

interface Session { canvas: HTMLCanvasElement; dispose: () => void }
let session: Session | null = null;

export interface ShellHooks {
  onPhase?: (phase: RacePhase) => void;
  onReady?: () => void;
  onSound?: (enabled: boolean) => void;
  onError?: (message: string) => void;
  onFinish?: RaceOptions['onFinish'];
}

export function startGame(canvas: HTMLCanvasElement, hooks: ShellHooks = {}): void {
  stopGame();
  const dispose = startRace(canvas, { seed: 5305, opponentCount: 4, ...hooks });
  session = { canvas, dispose };
}

export function commandGame(action: 'play' | 'pause' | 'repeat' | 'exit' | 'sound'): void {
  if (!session) return;
  const controls = getRaceControls(session.canvas);
  if (!controls) return;
  if (action === 'sound') controls.toggleSound();
  else controls[action]();
}

export function stopGame(): void {
  session?.dispose();
  session = null;
}
