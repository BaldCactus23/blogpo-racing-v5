/** Tiny local WebAudio soundscape; the race is fully playable without it. */
export class RaceAudio {
  enabled = false;
  private context: AudioContext | null = null;
  private engine: OscillatorNode | null = null;
  private gain: GainNode | null = null;

  async toggle(): Promise<boolean> {
    if (!this.context) {
      const AudioCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return false;
      this.context = new AudioCtor();
      this.engine = this.context.createOscillator();
      this.engine.type = 'sawtooth';
      this.gain = this.context.createGain();
      this.gain.gain.value = 0;
      this.engine.connect(this.gain).connect(this.context.destination);
      this.engine.start();
    }
    this.enabled = !this.enabled;
    if (this.enabled) await this.context.resume();
    this.gain?.gain.setTargetAtTime(this.enabled ? .022 : 0, this.context.currentTime, .06);
    return this.enabled;
  }

  update(speed: number, running: boolean): void {
    if (!this.context || !this.engine || !this.gain) return;
    this.engine.frequency.setTargetAtTime(48 + speed * 2.2, this.context.currentTime, .05);
    this.gain.gain.setTargetAtTime(this.enabled && running ? .022 : 0, this.context.currentTime, .08);
  }

  prize(): void {
    if (!this.enabled || !this.context) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(660, this.context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(1100, this.context.currentTime + .18);
    gain.gain.setValueAtTime(.045, this.context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.0001, this.context.currentTime + .24);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start(); oscillator.stop(this.context.currentTime + .25);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  dispose(): void {
    this.enabled = false;
    try { this.engine?.stop(); } catch { /* already stopped */ }
    this.engine?.disconnect(); this.gain?.disconnect();
    void this.context?.close();
    this.context = null;
    this.engine = null;
    this.gain = null;
  }
}
