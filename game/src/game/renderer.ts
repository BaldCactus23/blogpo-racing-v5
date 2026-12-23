import { RaceAssets, type LoadedSprite } from './assets';
import { RACE_CONFIG } from './config';
import { curvatureAt, shadeAt } from './track';
import type { Prize, RaceState, Racer, RenderQuality } from './types';

interface Projection { x: number; y: number; scale: number; k: number }
interface Renderable { d: number; draw: () => void }

const ANGLES: Record<string, number[]> = {
  rose: [-12, -6, 0, 6, 12], gold: [-10, 0, 10], mint: [-10, 0, 10],
  lilac: [-10, 0, 10], sky: [-10, 0, 10],
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class RaceRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private width = 360;
  private height = 800;
  private pixelScale = 1;
  private cameraX = 0;
  private playerS = 0;
  private playerX = 0;
  private horizon = 240;
  private ground = 668;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly assets: RaceAssets, private quality: RenderQuality) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is unavailable');
    this.ctx = ctx;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width || window.innerWidth);
    this.height = Math.max(1, rect.height || window.innerHeight);
    const scale = Math.min(1080 / this.width, 1920 / this.height) * this.quality;
    this.pixelScale = Math.max(.5, scale);
    const w = Math.round(this.width * this.pixelScale);
    const h = Math.round(this.height * this.pixelScale);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
    this.horizon = this.height * .30;
    this.ground = this.height * .835;
  }

  setQuality(quality: RenderQuality): void { this.quality = quality; this.resize(); }

  render(state: RaceState, alpha: number): void {
    const player = state.racers[0];
    this.ground = this.height * (state.phase === 'title' ? .72 : .835);
    this.lastStateTime = state.time;
    this.playerS = mix(player.previousS, player.s, alpha);
    this.playerX = mix(player.previousX, player.x, alpha);
    this.cameraX = this.playerX * .38;
    const ctx = this.ctx;
    ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.width, this.height);
    this.background(state);
    this.road(state);
    this.finishLine();
    this.trafficPath(state);
    const items: Renderable[] = [];
    this.environment(state, items);
    this.gifts(state, items);
    for (const racer of state.racers) {
      const s = mix(racer.previousS, racer.s, alpha);
      const d = s - this.playerS;
      if (d > -1.2 && d < 210) items.push({ d, draw: () => this.vehicle(racer, alpha) });
    }
    const vanD = state.traffic.s - this.playerS;
    if (vanD > -1.2 && vanD < 220) items.push({ d: vanD, draw: () => this.van(state) });
    items.sort((a, b) => b.d - a.d).forEach((item) => item.draw());
    this.magnetPulse(state);
    this.pickupPresentation(state);
    this.shade(state);
    this.hud(state);
  }

  private project(d: number, x = 0): Projection {
    const k = 8 / Math.max(1.5, d + 8);
    const scale = this.width * .145 * k;
    const curve = d > 0 ? -curvatureAt(this.playerS + d * .35) * d * d * .12 : 0;
    return {
      x: this.width / 2 + (x - this.cameraX + curve) * scale,
      y: this.horizon + (this.ground - this.horizon) * k,
      scale, k,
    };
  }

  private background(state: RaceState): void {
    const { ctx, width: w, height: h } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, h * .58);
    sky.addColorStop(0, '#58bfe7'); sky.addColorStop(.58, '#a8e1eb'); sky.addColorStop(1, '#f8e9c9');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    // Independent distant cloud layer.
    ctx.fillStyle = 'rgba(255,255,244,.72)';
    for (let i = 0; i < 5; i++) {
      const x = ((i * .27 + .08 + state.time * .0007) % 1.35 - .15) * w;
      const y = h * (.07 + (i % 3) * .045);
      const r = w * (.026 + (i % 2) * .012);
      ctx.beginPath(); ctx.ellipse(x, y, r * 2.5, r * .65, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x - r, y - r * .3, r, r * .7, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Slow mountain and city silhouettes.
    ctx.fillStyle = '#86b6b1';
    ctx.beginPath(); ctx.moveTo(0, this.horizon + 8);
    for (let x = 0; x <= w; x += w / 10) {
      const y = this.horizon - h * (.035 + .027 * Math.sin(x * .021 + this.playerS * .0008));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, this.horizon + 20); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d6d8bd';
    for (let i = 0; i < 15; i++) {
      const bw = w * .035, bh = h * (.018 + (i % 4) * .007);
      ctx.fillRect(i * w / 14 - bw / 2, this.horizon - bh, bw, bh);
    }
    const sea = ctx.createLinearGradient(0, this.horizon, 0, h);
    sea.addColorStop(0, '#48b8c5'); sea.addColorStop(1, '#087e9c');
    ctx.fillStyle = sea; ctx.fillRect(0, this.horizon, w, h - this.horizon);
    ctx.fillStyle = '#e7d6ac';
    ctx.beginPath(); ctx.moveTo(0, this.horizon); ctx.lineTo(w * .48, this.horizon);
    ctx.lineTo(w * .12, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
    // Fine sea glints stay behind the road and vehicles.
    ctx.strokeStyle = 'rgba(236,255,239,.32)'; ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const y = this.horizon + (i + 1) * (h - this.horizon) / 17;
      const x = w * (.65 + .12 * Math.sin(i * 2.4 + state.time * .3));
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w * .07, y); ctx.stroke();
    }
    const boat = this.assets.get('track/sailboat');
    const bw = w * .14;
    this.sprite(boat, w * .86 + Math.sin(state.time * .22) * w * .025, this.horizon + h * .12 + Math.sin(state.time * 1.2) * 2, bw);
    // Small distant birds.
    ctx.strokeStyle = 'rgba(31,75,91,.55)'; ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const x = w * (.64 + i * .08), y = h * (.12 + .025 * Math.sin(state.time + i));
      ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.quadraticCurveTo(x - 2, y - 4, x, y); ctx.quadraticCurveTo(x + 3, y - 4, x + 6, y); ctx.stroke();
    }
  }

  private road(state: RaceState): void {
    const ds = [240, 205, 175, 150, 128, 108, 90, 75, 62, 51, 42, 34, 27, 21, 16, 12, 8, 5, 2, 0, -3, -6];
    for (let i = 0; i < ds.length - 1; i++) {
      const far = ds[i], near = ds[i + 1];
      const a = this.project(far), b = this.project(near);
      const roadA = 4.2 * a.scale, roadB = 4.2 * b.scale;
      this.quad(a.x - 5.15 * a.scale, a.y, a.x + 5.15 * a.scale, a.y,
        b.x + 5.15 * b.scale, b.y, b.x - 5.15 * b.scale, b.y, i % 2 ? '#e9d5a7' : '#f3e2bb');
      this.quad(a.x - roadA, a.y, a.x + roadA, a.y, b.x + roadB, b.y, b.x - roadB, b.y,
        Math.floor((this.playerS + near) / 18) % 2 ? '#53616a' : '#56656e');
      for (const side of [-1, 1]) {
        this.quad(a.x + side * 4.2 * a.scale, a.y, a.x + side * 4.55 * a.scale, a.y,
          b.x + side * 4.55 * b.scale, b.y, b.x + side * 4.2 * b.scale, b.y,
          Math.floor((this.playerS + near) / 4) % 2 ? '#f6e8cb' : '#d89472');
      }
      for (const lane of [-1.175, 1.175]) {
        if (Math.floor((this.playerS + near) / 5) % 2) continue;
        const half = .052;
        this.quad(a.x + (lane - half) * a.scale, a.y, a.x + (lane + half) * a.scale, a.y,
          b.x + (lane + half) * b.scale, b.y, b.x + (lane - half) * b.scale, b.y, 'rgba(255,245,213,.8)');
      }
      for (const edge of [-3.98, 3.98]) {
        this.quad(a.x + (edge - .035) * a.scale, a.y, a.x + (edge + .035) * a.scale, a.y,
          b.x + (edge + .035) * b.scale, b.y, b.x + (edge - .035) * b.scale, b.y, 'rgba(255,255,237,.78)');
      }
    }
    // Subtle foreground tree/awning shadows moving over the asphalt.
    const { ctx } = this;
    ctx.fillStyle = 'rgba(28,52,64,.055)';
    for (let i = 0; i < 4; i++) {
      const d = ((i * 13 - this.playerS * 1.3) % 52 + 52) % 52;
      const p = this.project(d);
      ctx.beginPath(); ctx.ellipse(p.x - p.scale * 1.8, p.y, p.scale * 3.2, p.scale * .28, -.25, 0, Math.PI * 2); ctx.fill();
    }
    void state;
  }

  private environment(state: RaceState, items: Renderable[]): void {
    const add = (s: number, x: number, width: number, id: string, wave = false) => {
      const d = s - this.playerS;
      if (d < 2.8 || d > 225) return;
      items.push({ d, draw: () => {
        const p = this.project(d, x);
        const sprite = this.assets.get(`track/${id}`);
        const w = width * p.scale;
        if (w < 1.5) return;
        this.sprite(sprite, p.x, p.y, w, wave ? Math.sin(state.time * 3) * .02 : 0);
      } });
    };
    [20, 68, 112].forEach((s) => { add(s, -8, 7, 'cafe'); add(s - 3, -5.2, 1.4, 'planter'); });
    for (let s = 5; s < 660; s += 37) add(s, -6.3, 4.1, 'lemon_tree');
    for (let s = 0; s < 660; s += 24) add(s, 5.15, 5.1, 'balustrade');
    [333, 363, 393, 423, 453].forEach((s) => add(s, 0, 10.4, 'gallery_arch'));
    add(535, 0, 10.2, 'stone_bridge');
    add(654, 9, 4.3, 'lighthouse');
    add(657, 0, 10.4, 'finish');
    add(660, -5.1, 1.2, 'spectator', true);
    add(664, 5.1, 1.2, 'spectator', true);
  }

  private gifts(state: RaceState, items: Renderable[]): void {
    for (const row of state.gifts) {
      const d = row.s - this.playerS - RACE_CONFIG.FRONT_AXLE;
      if (d < -3 || d > 180 || row.playerChoice !== null) continue;
      for (let lane = 0; lane < 3; lane++) {
        items.push({ d, draw: () => {
          const p = this.project(d, RACE_CONFIG.LANE_X[lane]);
          const selected = lane === this.nearestGiftLane();
          const w = Math.max(3, p.scale * 1.12);
          if (selected && d < 90) {
            const ctx = this.ctx;
            ctx.fillStyle = 'rgba(255,224,119,.19)';
            ctx.beginPath(); ctx.ellipse(p.x, p.y, w * .66, w * .17, 0, 0, Math.PI * 2); ctx.fill();
          }
          this.shadow(p.x, p.y, w, .15);
          this.sprite(this.assets.get('pickups/gift'), p.x, p.y, w);
          if (w > 11) {
            const ctx = this.ctx;
            ctx.font = `800 ${clamp(w * .28, 8, 42)}px system-ui`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.lineWidth = Math.max(1, w * .035); ctx.strokeStyle = '#fff4d5'; ctx.fillStyle = '#fff8e7';
            const ny = p.y - w * .39;
            ctx.strokeText(String(lane + 1), p.x, ny); ctx.fillText(String(lane + 1), p.x, ny);
          }
        } });
      }
    }
  }

  private nearestGiftLane(): number {
    let result = 0, best = Infinity;
    RACE_CONFIG.LANE_X.forEach((x, i) => { const d = Math.abs(x - this.playerX); if (d < best) { best = d; result = i; } });
    return result;
  }

  private vehicle(racer: Racer, alpha: number): void {
    const s = mix(racer.previousS, racer.s, alpha);
    const x = mix(racer.previousX, racer.x, alpha);
    const d = s - this.playerS;
    const p = this.project(d, x);
    const isPlayer = racer.id === 'rose';
    const width = isPlayer ? this.width * .42 : p.scale * 2.06;
    if (width < 2) return;
    const lateral = (racer.x - racer.previousX) / RACE_CONFIG.FIXED_STEP;
    const desired = clamp(-lateral * 1.9 + curvatureAt(s) * 210, -12, 12);
    const choices = ANGLES[racer.id];
    const angle = choices.reduce((best, value) => Math.abs(value - desired) < Math.abs(best - desired) ? value : best, choices[0]);
    this.shadow(p.x + width * .025, p.y, width, isPlayer ? .28 : .23);
    if (racer.slipTimer > .65 && racer.slipCandidate) this.slipstream(p.x, p.y, width);
    if (racer.turbo > 0 || racer.boost > 0 || racer.slipBoost > 0) this.boostArc(p.x, p.y, width, racer.boost > 0);
    const sprite = this.assets.get(`cars/${racer.id}/${angle}`);
    this.sprite(sprite, p.x, p.y, width);
    if (racer.shield > 0) this.shield(p.x, p.y - width * .28, width);
    if (racer.icon && stateTimeVisible(racer.iconAt, racer.iconUntil, this.lastStateTime)) {
      this.prizeIcon(racer.icon, p.x, p.y - width * .86, clamp(width * .22, 12, 42));
    }
    if (racer.slow > 0) {
      this.ctx.fillStyle = 'rgba(255,222,152,.65)';
      for (let i = 0; i < 5; i++) { this.ctx.beginPath(); this.ctx.arc(p.x + (i - 2) * width * .12, p.y - width * .12, width * .025, 0, Math.PI * 2); this.ctx.fill(); }
    }
  }

  private lastStateTime = 0;

  private van(state: RaceState): void {
    this.lastStateTime = state.time;
    const t = state.traffic;
    const p = this.project(t.s - this.playerS, t.x);
    const width = p.scale * 2.1;
    if (width < 2) return;
    this.shadow(p.x, p.y, width, .24);
    const desired = t.maneuver > 0 ? (t.targetX > t.startX ? -10 : 10) : 0;
    const angle = [-10, 0, 10].reduce((best, value) => Math.abs(value - desired) < Math.abs(best - desired) ? value : best, 0);
    this.sprite(this.assets.get(`traffic/van/${angle}`), p.x, p.y, width);
    if ((t.warning > 0 || t.maneuver > 0) && Math.floor(t.indicator * 5) % 2 === 0) {
      const ctx = this.ctx;
      ctx.fillStyle = '#ffc43c'; ctx.shadowColor = '#ffb12b'; ctx.shadowBlur = width * .09;
      const side = t.targetX > t.startX ? 1 : -1;
      ctx.beginPath(); ctx.arc(p.x + side * width * .30, p.y - width * .35, Math.max(1.5, width * .035), 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    if (t.coneRock > 0) {
      const ctx = this.ctx;
      ctx.strokeStyle = `rgba(255,238,177,${t.coneRock})`; ctx.lineWidth = Math.max(1, width * .015);
      ctx.beginPath(); ctx.arc(p.x, p.y - width * 1.13, width * .16, -.8, .8); ctx.stroke();
    }
  }

  private trafficPath(state: RaceState): void {
    const t = state.traffic;
    if (t.warning <= 0 && t.maneuver <= 0) return;
    const ctx = this.ctx;
    ctx.strokeStyle = '#ffe48c'; ctx.lineWidth = Math.max(2, this.width * .009);
    ctx.setLineDash([this.width * .022, this.width * .025]); ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 9; i++) {
      const f = i / 9;
      const p = this.project(t.s - this.playerS + f * 15, mix(t.x, t.targetX, f));
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt';
  }

  private magnetPulse(state: RaceState): void {
    const event = [...state.events].reverse().find((item) => item.type === 'magnet' && item.target && state.time - item.time < .7);
    if (!event?.target) return;
    const owner = state.racers.find((r) => r.id === event.racer);
    const target = state.racers.find((r) => r.id === event.target);
    if (!owner || !target) return;
    const a = this.project(owner.s - this.playerS, owner.x), b = this.project(target.s - this.playerS, target.x);
    const ctx = this.ctx;
    ctx.strokeStyle = `rgba(236,80,149,${1 - (state.time - event.time) / .7})`;
    ctx.lineWidth = Math.max(2, this.width * .008); ctx.setLineDash([5, 8]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y - 30); ctx.quadraticCurveTo((a.x + b.x) / 2, Math.min(a.y, b.y) - 90, b.x, b.y - 25); ctx.stroke(); ctx.setLineDash([]);
  }

  private pickupPresentation(state: RaceState): void {
    this.lastStateTime = state.time;
    const row = [...state.gifts].reverse().find((gift) => gift.playerChoice !== null && state.time - gift.openedAt < 1.6 && state.time - gift.openedAt > -.7);
    if (!row || row.playerChoice === null || !row.playerPrize) return;
    const t = clamp((state.time - row.openedAt + .18) / .5, 0, 1);
    const fade = clamp((1.6 - (state.time - row.openedAt)) / .35, 0, 1);
    const w = Math.min(this.width * .22, 85);
    const x = this.width * .5, y = this.height * .62 - t * 20;
    const ctx = this.ctx;
    ctx.globalAlpha = fade;
    this.sprite(this.assets.get(state.time < row.openedAt ? 'pickups/gift' : 'pickups/gift_open'), x, y, w * (1 + t * .15));
    if (state.time >= row.openedAt) this.prizeIcon(row.playerPrize, x, y - w * .95, 34);
    ctx.globalAlpha = 1;
  }

  private finishLine(): void {
    const d = RACE_CONFIG.LENGTH - this.playerS - RACE_CONFIG.FRONT_AXLE;
    if (d < -3 || d > 200) return;
    const a = this.project(d + .6), b = this.project(d - .6);
    for (let i = 0; i < 12; i++) {
      const x0 = -4.2 + i * .7, x1 = x0 + .7;
      this.quad(a.x + x0 * a.scale, a.y, a.x + x1 * a.scale, a.y,
        b.x + x1 * b.scale, b.y, b.x + x0 * b.scale, b.y, i % 2 ? '#fff5d8' : '#24354b');
    }
  }

  private hud(state: RaceState): void {
    const { ctx, width: w, height: h } = this;
    const u = clamp(Math.min(w / 390, h / 844), .72, 1.5);
    const top = Math.max(14, h * .022);
    const place = state.finishResult?.place ?? 1 + state.racers.filter((r) => r.id !== 'rose' && r.s > state.racers[0].s).length;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(20,51,69,.72)'; this.roundRect(14 * u, top - 6, 89 * u, 60 * u, 17 * u); ctx.fill();
    ctx.fillStyle = '#d6edf1'; ctx.font = `700 ${9 * u}px system-ui`; ctx.fillText('МЕСТО', 26 * u, top + 11 * u);
    ctx.fillStyle = '#fff9e7'; ctx.font = `800 ${27 * u}px system-ui`; ctx.fillText(`${place}`, 25 * u, top + 40 * u);
    ctx.fillStyle = '#c6dfe5'; ctx.font = `700 ${15 * u}px system-ui`; ctx.fillText('/ 5', 49 * u, top + 39 * u);
    const x = w * .34, length = w * .52, y = top + 21 * u;
    ctx.strokeStyle = 'rgba(20,61,77,.35)'; ctx.lineWidth = 7 * u; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + length, y); ctx.stroke();
    const progress = clamp((state.racers[0].s + RACE_CONFIG.FRONT_AXLE) / RACE_CONFIG.LENGTH, 0, 1);
    const gradient = ctx.createLinearGradient(x, 0, x + length, 0); gradient.addColorStop(0, '#fff1b8'); gradient.addColorStop(1, '#f0bd48');
    ctx.strokeStyle = gradient; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + length * progress, y); ctx.stroke();
    ctx.lineCap = 'butt';
    for (const giftS of RACE_CONFIG.GIFT_ROWS) {
      const gx = x + length * giftS / RACE_CONFIG.LENGTH;
      ctx.fillStyle = '#fff6da'; ctx.beginPath(); ctx.arc(gx, y, 3 * u, 0, Math.PI * 2); ctx.fill();
    }
    const fx = x + length + 5 * u;
    ctx.strokeStyle = '#fff8df'; ctx.lineWidth = 1.5 * u; ctx.beginPath(); ctx.moveTo(fx, y - 11 * u); ctx.lineTo(fx, y + 10 * u); ctx.stroke();
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      ctx.fillStyle = (row + col) % 2 ? '#fff7df' : '#27445a'; ctx.fillRect(fx + col * 4 * u, y - 11 * u + row * 4 * u, 4 * u, 4 * u);
    }
    if (state.phase === 'finished' && state.finishResult) {
      const result = state.finishResult;
      ctx.fillStyle = 'rgba(18,45,64,.90)'; this.roundRect(w * .09, h * .15, w * .82, h * .25, 24 * u); ctx.fill();
      ctx.strokeStyle = 'rgba(255,229,155,.45)'; ctx.lineWidth = 1.5; this.roundRect(w * .09, h * .15, w * .82, h * .25, 24 * u); ctx.stroke();
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffdf83'; ctx.font = `700 ${12 * u}px system-ui`; ctx.fillText('ФИНИШ · ЛИМОННАЯ БУХТА', w / 2, h * .15 + 35 * u);
      ctx.fillStyle = '#fff9e9'; ctx.font = `800 ${52 * u}px system-ui`; ctx.fillText(`${result.place} / 5`, w / 2, h * .15 + 102 * u);
      ctx.fillStyle = '#d5edf0'; ctx.font = `600 ${14 * u}px system-ui`;
      ctx.fillText(`Время ${result.time.toFixed(2)} с  ·  +${result.gap.toFixed(2)} с`, w / 2, h * .15 + 137 * u);
    }
  }

  private shade(state: RaceState): void {
    const amount = shadeAt(this.playerS) * .14;
    if (amount <= 0) return;
    this.ctx.fillStyle = `rgba(28,53,73,${amount})`; this.ctx.fillRect(0, this.horizon, this.width, this.height - this.horizon);
    void state;
  }

  private sprite(sprite: LoadedSprite, x: number, groundY: number, width: number, rotation = 0): void {
    const height = width * sprite.height / sprite.width;
    const ctx = this.ctx;
    ctx.save(); ctx.translate(x, groundY); if (rotation) ctx.rotate(rotation);
    ctx.drawImage(sprite.image, -sprite.anchor[0] * width, -sprite.anchor[1] * height, width, height);
    ctx.restore();
  }

  private shadow(x: number, y: number, width: number, opacity: number): void {
    const ctx = this.ctx;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, width * .48);
    gradient.addColorStop(0, `rgba(15,30,38,${opacity})`); gradient.addColorStop(1, 'rgba(15,30,38,0)');
    ctx.fillStyle = gradient; ctx.beginPath(); ctx.ellipse(x, y + width * .012, width * .48, width * .11, 0, 0, Math.PI * 2); ctx.fill();
  }

  private boostArc(x: number, y: number, width: number, blue: boolean): void {
    const ctx = this.ctx;
    ctx.strokeStyle = blue ? 'rgba(87,220,255,.85)' : 'rgba(255,211,87,.9)';
    ctx.lineWidth = Math.max(2, width * .025); ctx.shadowColor = blue ? '#4cd5ff' : '#ffd258'; ctx.shadowBlur = width * .07;
    ctx.beginPath(); ctx.ellipse(x, y, width * .46, width * .12, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke(); ctx.shadowBlur = 0;
  }

  private shield(x: number, y: number, width: number): void {
    const ctx = this.ctx;
    const radius = width * .58;
    const g = ctx.createRadialGradient(x, y, radius * .35, x, y, radius);
    g.addColorStop(0, 'rgba(83,229,233,0)'); g.addColorStop(.78, 'rgba(83,229,233,.04)'); g.addColorStop(1, 'rgba(122,246,239,.40)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, radius, radius * .75, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(171,255,242,.65)'; ctx.lineWidth = Math.max(1, width * .012); ctx.stroke();
  }

  private slipstream(x: number, y: number, width: number): void {
    const ctx = this.ctx; ctx.strokeStyle = 'rgba(198,241,245,.60)'; ctx.lineWidth = Math.max(1, width * .012);
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(x + side * width * .19, y); ctx.bezierCurveTo(x + side * width * .16, y + width * .12, x + side * width * .26, y + width * .18, x + side * width * .20, y + width * .28); ctx.stroke();
    }
  }

  private prizeIcon(prize: Prize | 'slipstream', x: number, y: number, size: number): void {
    const ctx = this.ctx; ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(20,45,66,.82)'; ctx.beginPath(); ctx.arc(0, 0, size * .65, 0, Math.PI * 2); ctx.fill();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (prize === 'magnet') {
      ctx.strokeStyle = '#ef4f67'; ctx.lineWidth = size * .20; ctx.beginPath(); ctx.arc(0, 0, size * .34, 0, Math.PI); ctx.stroke();
      ctx.strokeStyle = '#e5edf1'; ctx.lineWidth = size * .21;
      ctx.beginPath(); ctx.moveTo(-size * .34, 0); ctx.lineTo(-size * .34, size * .20); ctx.moveTo(size * .34, 0); ctx.lineTo(size * .34, size * .20); ctx.stroke();
    } else if (prize === 'shield') {
      ctx.fillStyle = '#56d8d3'; ctx.strokeStyle = '#c3fff0'; ctx.lineWidth = size * .055;
      ctx.beginPath(); ctx.moveTo(0, -size * .43); ctx.lineTo(size * .36, -size * .28); ctx.lineTo(size * .28, size * .17); ctx.quadraticCurveTo(0, size * .48, 0, size * .48); ctx.quadraticCurveTo(-size * .28, size * .17, -size * .28, size * .17); ctx.lineTo(-size * .36, -size * .28); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = prize === 'slipstream' ? '#9ef3f2' : '#ffd451';
      ctx.beginPath(); ctx.moveTo(size * .09, -size * .47); ctx.lineTo(-size * .31, size * .06); ctx.lineTo(-size * .03, size * .06); ctx.lineTo(-size * .13, size * .47); ctx.lineTo(size * .34, -size * .12); ctx.lineTo(size * .05, -size * .12); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  private quad(...args: Array<number | string>): void {
    const color = args.pop() as string;
    const points = args as number[];
    const ctx = this.ctx; ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.closePath(); ctx.fill();
  }

  private roundRect(x: number, y: number, w: number, h: number, radius: number): void {
    this.ctx.beginPath(); this.ctx.roundRect(x, y, w, h, radius);
  }
}

function stateTimeVisible(start: number, end: number, now: number): boolean { return now >= start && now <= end; }
