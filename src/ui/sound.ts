/**
 * Small synthesized sound effects (Web Audio, no audio files). Muting is remembered.
 * Sounds start only after the first user gesture, as browsers require.
 */
export type SoundName = 'play' | 'draw' | 'turn' | 'uno' | 'skip' | 'reverse' | 'wild' | 'penalty' | 'swap' | 'shuffle' | 'win' | 'lose';

const STORAGE_KEY = 'uno.muted';

export class Sound {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  muted: boolean;

  constructor() {
    this.muted = typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === '1';
  }

  toggle(): void {
    this.muted = !this.muted;
    localStorage.setItem(STORAGE_KEY, this.muted ? '1' : '0');
    if (!this.muted) this.play('turn');
  }

  play(name: SoundName): void {
    if (this.muted) return;
    const ctx = this.context();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    switch (name) {
      case 'play':
        this.swish(t, 0.09, 1800, 0.35);
        this.tone(t + 0.05, 'triangle', 190, 0.06, 0.25);
        break;
      case 'draw':
        this.swish(t, 0.12, 900, 0.22);
        break;
      case 'shuffle':
        for (let i = 0; i < 6; i++) this.swish(t + i * 0.07, 0.06, 1400 + i * 120, 0.18);
        break;
      case 'turn':
        this.tone(t, 'sine', 660, 0.12, 0.18);
        this.tone(t + 0.1, 'sine', 880, 0.18, 0.18);
        break;
      case 'uno':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.06, 'square', f, 0.12, 0.08));
        break;
      case 'skip':
        this.tone(t, 'square', 220, 0.08, 0.12);
        this.tone(t + 0.1, 'square', 165, 0.12, 0.12);
        break;
      case 'reverse':
        this.sweep(t, 300, 900, 0.25, 0.12);
        this.sweep(t + 0.22, 900, 300, 0.25, 0.1);
        break;
      case 'wild':
        [392, 494, 587, 740, 880].forEach((f, i) => this.tone(t + i * 0.05, 'triangle', f, 0.2, 0.14));
        break;
      case 'penalty':
        this.sweep(t, 330, 110, 0.35, 0.18);
        break;
      case 'swap':
        this.sweep(t, 400, 800, 0.18, 0.12);
        this.swish(t + 0.12, 0.12, 1200, 0.25);
        this.sweep(t + 0.2, 800, 400, 0.18, 0.12);
        break;
      case 'win':
        [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(t + i * 0.11, 'triangle', f, i === 5 ? 0.6 : 0.16, 0.2));
        break;
      case 'lose':
        [392, 349, 311, 262].forEach((f, i) => this.tone(t + i * 0.16, 'sine', f, i === 3 ? 0.5 : 0.2, 0.2));
        break;
    }
  }

  private context(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();
    const length = Math.floor(this.ctx.sampleRate * 0.5);
    this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return this.ctx;
  }

  private envelope(start: number, duration: number, volume: number): GainNode {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    gain.connect(ctx.destination);
    return gain;
  }

  private tone(start: number, type: OscillatorType, freq: number, duration: number, volume: number): void {
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.connect(this.envelope(start, duration, volume));
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  private sweep(start: number, from: number, to: number, duration: number, volume: number): void {
    const osc = this.ctx!.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    osc.connect(this.envelope(start, duration, volume));
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  /** A filtered noise burst: the sound of a card sliding. */
  private swish(start: number, duration: number, freq: number, volume: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 0.8;
    src.connect(filter);
    filter.connect(this.envelope(start, duration, volume));
    src.start(start);
    src.stop(start + duration + 0.05);
  }
}
