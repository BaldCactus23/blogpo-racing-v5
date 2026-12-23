export interface SpriteMeta {
  src: string;
  width: number;
  height: number;
  anchor: [number, number];
}

interface Manifest { images: Record<string, SpriteMeta> }

export interface LoadedSprite extends SpriteMeta { image: HTMLImageElement }

const CAR_ANGLES: Record<string, number[]> = {
  rose: [-12, -6, 0, 6, 12],
  gold: [-10, 0, 10], mint: [-10, 0, 10], lilac: [-10, 0, 10], sky: [-10, 0, 10],
};
const MODULES = ['cafe', 'lemon_tree', 'balustrade', 'planter', 'gallery_arch', 'stone_bridge', 'lighthouse', 'finish', 'sailboat', 'spectator'];

export class RaceAssets {
  readonly sprites = new Map<string, LoadedSprite>();
  bytes = 0;
  decodedBytes = 0;

  async load(signal?: AbortSignal): Promise<void> {
    const response = await fetch('assets/manifest.json', { signal });
    if (!response.ok) throw new Error(`Asset manifest: HTTP ${response.status}`);
    const manifest = await response.json() as Manifest;
    const keys = Object.entries(CAR_ANGLES).flatMap(([id, angles]) => angles.map((angle) => `cars/${id}/${angle}`));
    keys.push('traffic/van/-10', 'traffic/van/0', 'traffic/van/10');
    keys.push(...['gift', 'gift_base', 'gift_lid', 'gift_open'].map((name) => `pickups/${name}`));
    keys.push(...MODULES.map((name) => `track/${name}`));
    await Promise.all(keys.map(async (key) => {
      const meta = manifest.images[key];
      if (!meta) throw new Error(`Missing sprite metadata: ${key}`);
      const image = new Image();
      image.decoding = 'async';
      image.src = meta.src;
      await image.decode();
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      this.sprites.set(key, { ...meta, image });
      this.decodedBytes += meta.width * meta.height * 4;
    }));
    this.bytes = Object.values(manifest.images).reduce((sum, item) => sum + ((item as SpriteMeta & { bytes?: number }).bytes ?? 0), 0);
  }

  get(key: string): LoadedSprite {
    const sprite = this.sprites.get(key);
    if (!sprite) throw new Error(`Sprite not loaded: ${key}`);
    return sprite;
  }

  dispose(): void {
    for (const sprite of this.sprites.values()) sprite.image.src = '';
    this.sprites.clear();
    this.decodedBytes = this.bytes = 0;
  }
}
