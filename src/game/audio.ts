class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastPlayed = new Map<string, number>();

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  play(name: string, volume = 1): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    const prev = this.lastPlayed.get(name) ?? 0;
    const minGap =
      name === 'gun'
        ? 55
        : name === 'cannon'
          ? 75
          : name === 'siegeFire'
            ? 140
            : name === 'siegeImpact'
              ? 140
              : name === 'explosion'
                ? 85
                : name === 'mine'
                  ? 260
                  : 40;
    if (nowMs - prev < minGap) return;
    this.lastPlayed.set(name, nowMs);

    const t = this.ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;

    switch (name) {
      case 'select':
      case 'click':
        this.tone(560 * jitter, 760 * jitter, 0.055, 'triangle', 0.08 * volume, t);
        break;
      case 'move':
        this.tone(420 * jitter, 520 * jitter, 0.07, 'sine', 0.07 * volume, t);
        this.tone(620 * jitter, 680 * jitter, 0.05, 'triangle', 0.04 * volume, t + 0.04);
        break;
      case 'attack':
        this.tone(360 * jitter, 220 * jitter, 0.09, 'sawtooth', 0.08 * volume, t);
        this.tone(520 * jitter, 320 * jitter, 0.07, 'square', 0.04 * volume, t + 0.04);
        break;
      case 'gather':
        this.tone(500 * jitter, 780 * jitter, 0.06, 'sine', 0.07 * volume, t);
        break;
      case 'mine':
        // Crisp plasma-arc crystal chip with subtle industrial hum
        this.tone(920 * jitter, 1380 * jitter, 0.045, 'triangle', 0.022 * volume, t);
        this.bandNoise(0.05, 2400 * jitter, 2.6, 0.026 * volume, t);
        break;
      case 'repair':
        // Welder arc crackle + rising diagnostic chime
        this.tone(680 * jitter, 980 * jitter, 0.07, 'triangle', 0.058 * volume, t);
        this.bandNoise(0.065, 3100 * jitter, 2.0, 0.032 * volume, t + 0.015);
        break;
      case 'build':
        this.tone(240, 320, 0.1, 'triangle', 0.09 * volume, t);
        this.tone(360, 480, 0.1, 'triangle', 0.07 * volume, t + 0.06);
        break;
      case 'complete':
      case 'ready':
        this.tone(440, 554, 0.11, 'triangle', 0.09 * volume, t);
        this.tone(554, 659, 0.16, 'triangle', 0.09 * volume, t + 0.09);
        break;
      case 'upgradeComplete':
        [392, 494, 587, 784].forEach((freq, i) => {
          this.tone(freq, freq, 0.2, 'triangle', 0.1 * volume, t + i * 0.08);
        });
        break;
      case 'error':
        this.tone(190, 145, 0.12, 'sawtooth', 0.07 * volume, t);
        break;
      case 'gun':
        // Punchy autocannon: transient mechanical bolt snap + crisp mid-high muzzle crack
        this.tone(320 * jitter, 95 * jitter, 0.042, 'triangle', 0.052 * volume, t);
        this.bandNoise(0.048, 2200 * jitter, 1.35, 0.07 * volume, t);
        break;
      case 'cannon':
        // Heavy tank cannon: deep sub thump + resonant breach kick + sharp blast tail
        this.tone(168 * jitter, 34, 0.22, 'sine', 0.18 * volume, t);
        this.tone(260 * jitter, 68 * jitter, 0.09, 'sawtooth', 0.06 * volume, t);
        this.noise(0.15, 640 * jitter, 0.115 * volume, t);
        this.bandNoise(0.065, 2400 * jitter, 1.1, 0.055 * volume, t);
        break;
      case 'missile':
        // Whooshing rocket ignition + whistling exhaust trail
        this.tone(360 * jitter, 110 * jitter, 0.24, 'sawtooth', 0.055 * volume, t);
        this.bandNoise(0.24, 1350 * jitter, 1.6, 0.088 * volume, t);
        this.noise(0.16, 480 * jitter, 0.048 * volume, t + 0.015);
        break;
      case 'siegeFire':
        // Thunderous electromagnetic railgun artillery launch
        this.tone(128 * jitter, 24, 0.42, 'sine', 0.24 * volume, t);
        this.tone(340 * jitter, 62 * jitter, 0.22, 'sawtooth', 0.095 * volume, t);
        this.tone(980 * jitter, 210 * jitter, 0.12, 'triangle', 0.05 * volume, t);
        this.noise(0.32, 540 * jitter, 0.2 * volume, t);
        this.bandNoise(0.18, 2600 * jitter, 1.8, 0.085 * volume, t + 0.018);
        break;
      case 'siegeImpact':
        // Deep seismic shockwave + shrapnel crackle
        this.tone(90 * jitter, 18, 0.56, 'sine', 0.26 * volume, t);
        this.tone(190 * jitter, 42, 0.18, 'triangle', 0.1 * volume, t);
        this.noise(0.44, 420 * jitter, 0.22 * volume, t);
        this.bandNoise(0.3, 2900 * jitter, 1.2, 0.105 * volume, t + 0.045);
        break;
      case 'siegeTransform':
        this.tone(180 * jitter, 110 * jitter, 0.18, 'sawtooth', 0.07 * volume, t);
        this.tone(120 * jitter, 85 * jitter, 0.16, 'triangle', 0.09 * volume, t + 0.16);
        this.noise(0.14, 900, 0.06 * volume, t + 0.08);
        break;
      case 'reactiveArmor':
        this.tone(280, 520, 0.18, 'triangle', 0.08 * volume, t);
        this.tone(420, 680, 0.22, 'sine', 0.07 * volume, t + 0.07);
        break;
      case 'satScan':
        this.tone(880, 1320, 0.22, 'sine', 0.09 * volume, t);
        this.tone(1320, 660, 0.35, 'sine', 0.06 * volume, t + 0.18);
        break;
      case 'explosion':
        // Punchy layered blast with crisp transient + low rumble + debris hiss
        this.tone(108 * jitter, 24, 0.4, 'sine', 0.22 * volume, t);
        this.noise(0.34, 410 * jitter, 0.16 * volume, t);
        this.bandNoise(0.22, 1650 * jitter, 1.1, 0.065 * volume, t + 0.02);
        break;
      case 'bigExplosion':
        // Heavy structural detonation with dual shockwave rumble
        this.tone(78, 18, 0.68, 'sine', 0.28 * volume, t);
        this.tone(145, 34, 0.34, 'triangle', 0.11 * volume, t + 0.015);
        this.noise(0.58, 320, 0.23 * volume, t);
        this.bandNoise(0.36, 1500, 0.9, 0.09 * volume, t + 0.04);
        break;
      case 'victory':
        [440, 554, 659, 880].forEach((freq, i) => {
          this.tone(freq, freq, 0.22, 'triangle', 0.12, t + i * 0.11);
        });
        break;
      case 'defeat':
        [330, 294, 247, 196].forEach((freq, i) => {
          this.tone(freq, freq * 0.96, 0.25, 'sawtooth', 0.08, t + i * 0.14);
        });
        break;
    }
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainVal: number,
    startTime: number
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    gain.gain.setValueAtTime(gainVal, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noise(duration: number, filterFreq: number, gainVal: number, startTime: number): void {
    if (!this.ctx) return;
    const sampleCount = Math.max(256, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, startTime);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(startTime);
  }

  private bandNoise(duration: number, centerFreq: number, q: number, gainVal: number, startTime: number): void {
    if (!this.ctx) return;
    const sampleCount = Math.max(256, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      const env = Math.pow(1 - i / sampleCount, 1.3);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, startTime);
    filter.Q.setValueAtTime(q, startTime);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(startTime);
  }
}

export const soundEngine = new SoundEngine();
