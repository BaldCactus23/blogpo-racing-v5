import { RaceAssets } from './assets';
import { RaceAudio } from './audio';
import { GameLoop } from './engine';
import { Input } from './input';
import { RaceRenderer } from './renderer';
import { RaceSimulation } from './simulation';
import type { RaceControls, RaceOptions, RacePhase } from './types';

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number };
    __GAME_READY__?: boolean;
    __raceDebug?: () => unknown;
  }
}

const registry = new WeakMap<HTMLCanvasElement, RaceControls>();

export function getRaceControls(canvas: HTMLCanvasElement): RaceControls | null {
  return registry.get(canvas) ?? null;
}

/** Mount an independent race. The returned function releases every owned resource. */
export function startRace(root: HTMLElement | HTMLCanvasElement, options: RaceOptions = {}): () => void {
  const ownsCanvas = !(root instanceof HTMLCanvasElement);
  const canvas = ownsCanvas ? document.createElement('canvas') : root;
  if (ownsCanvas) {
    canvas.id = 'game-canvas';
    root.appendChild(canvas);
  }
  const seed = options.seed ?? 5305;
  let simulation = new RaceSimulation(seed, options);
  let renderer: RaceRenderer | null = null;
  let disposed = false;
  let ready = false;
  let finishedSent = false;
  let heardEvents = 0;
  const input = new Input(canvas);
  const assets = new RaceAssets();
  const audio = new RaceAudio();
  const abort = new AbortController();
  const quality = options.quality ?? 1;

  const phase = (value: RacePhase) => options.onPhase?.(value);
  const play = () => {
    if (!ready || disposed) return;
    simulation.start(); input.clearActions(); phase(simulation.state.phase);
  };
  const pause = () => {
    if (!ready || disposed) return;
    if (simulation.state.phase === 'running') simulation.pause();
    else if (simulation.state.phase === 'paused') simulation.start();
    input.clearActions(); phase(simulation.state.phase);
  };
  const repeat = () => {
    if (!ready || disposed) return;
    simulation = new RaceSimulation(seed, options);
    simulation.start();
    input.targetX = 0; input.clearActions(); finishedSent = false; heardEvents = 0;
    phase('running');
  };
  const exit = () => {
    if (!ready || disposed) return;
    simulation = new RaceSimulation(seed, options);
    input.targetX = 0; input.clearActions(); finishedSent = false; heardEvents = 0;
    phase('title'); options.onExit?.();
  };
  const controls: RaceControls = {
    play, pause, repeat, exit,
    toggleSound: () => { void audio.toggle().then((enabled) => options.onSound?.(enabled)); },
  };
  registry.set(canvas, controls);

  const loop = new GameLoop({
    update: (dt) => {
      if (!ready || disposed) return;
      if (input.consumeAction('Space')) {
        if (simulation.state.phase === 'title') play();
        else if (simulation.state.phase === 'finished') repeat();
        else pause();
      }
      if (input.consumeAction('Escape')) pause();
      if (simulation.state.phase === 'running') {
        input.update(dt);
        simulation.step(dt, input.targetX);
        const playerEvents = simulation.state.events.filter((event) => event.type === 'pickup' && event.racer === 'rose');
        if (playerEvents.length > heardEvents) { audio.prize(); heardEvents = playerEvents.length; }
        if (simulation.state.finishResult && !finishedSent) {
          finishedSent = true; phase('finished'); options.onFinish?.(simulation.state.finishResult);
        }
      }
      audio.update(simulation.player.speed, simulation.state.phase === 'running');
    },
    render: (alpha) => {
      if (!renderer || disposed) return;
      renderer.render(simulation.state, alpha);
      if (!ready) {
        ready = true;
        window.__GAME_READY__ = true;
        options.onReady?.();
      }
    },
  });

  const resize = () => renderer?.resize();
  const visibility = () => {
    if (document.hidden && simulation.state.phase === 'running') {
      simulation.pause(); phase('paused');
    }
  };
  const externalAbort = () => dispose();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', visibility);
  options.signal?.addEventListener('abort', externalAbort, { once: true });

  window.__gameProbe = () => ({ x: simulation.player.x, y: simulation.player.s, z: -simulation.player.s });
  window.__raceDebug = () => ({
    phase: simulation.state.phase, seed, time: simulation.state.time,
    playerS: simulation.player.s, playerX: simulation.player.x, playerTargetX: simulation.player.targetX,
    place: simulation.place(), pickups: simulation.state.racers.map((racer) => ({ id: racer.id, rows: racer.pickedRows })),
    events: simulation.state.events, finishResult: simulation.state.finishResult,
    assets: { bytes: assets.bytes, decodedBytes: assets.decodedBytes, sprites: assets.sprites.size },
    quality, audio: audio.enabled, activeSessions: 1,
  });

  void assets.load(abort.signal).then(() => {
    if (disposed) return;
    renderer = new RaceRenderer(canvas, assets, quality);
    loop.start();
  }).catch((error: unknown) => {
    if (disposed || (error instanceof DOMException && error.name === 'AbortError')) return;
    const message = error instanceof Error ? error.message : String(error);
    options.onError?.(message);
  });

  function dispose(): void {
    if (disposed) return;
    disposed = true; ready = false;
    abort.abort(); loop.stop();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', visibility);
    options.signal?.removeEventListener('abort', externalAbort);
    input.dispose(); audio.dispose(); assets.dispose();
    registry.delete(canvas);
    if (ownsCanvas) canvas.remove();
    if (window.__gameProbe) delete window.__gameProbe;
    if (window.__raceDebug) delete window.__raceDebug;
    window.__GAME_READY__ = false;
  }

  if (options.signal?.aborted) dispose();
  phase('title');
  return dispose;
}
