class RetroAudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private beep(
    freq: number,
    endFreq: number,
    durationSec: number,
    type: OscillatorType = 'square',
    gainVal = 0.08,
    delaySec = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  public playError(): void {
    this.beep(190, 110, 0.14, 'sawtooth', 0.07);
    this.beep(140, 95, 0.14, 'sawtooth', 0.07, 0.09);
  }

  public playToggle(): void {
    this.beep(310, 480, 0.06, 'triangle', 0.06, 0);
    this.beep(480, 660, 0.07, 'square', 0.045, 0.055);
  }

  public playCardShuffle(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const sampleRate = ctx.sampleRate;

    // 7 rapid riffle paper-flick bursts like shuffling cards from a deck
    const flickCount = 7;
    for (let i = 0; i < flickCount; i++) {
      const start = now + i * 0.036;
      const dur = 0.032;
      const frameCount = Math.max(1, Math.floor(sampleRate * dur));
      const buffer = ctx.createBuffer(1, frameCount, sampleRate);
      const data = buffer.getChannelData(0);
      for (let s = 0; s < frameCount; s++) {
        const env = Math.sin((s / frameCount) * Math.PI);
        data[s] = (Math.random() * 2 - 1) * env;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450 + i * 240, start);
      filter.Q.setValueAtTime(1.8, start);

      const gain = ctx.createGain();
      const peak = 0.14 + (i / flickCount) * 0.06;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(start);
      noise.stop(start + dur + 0.01);
    }

    // Crisp card-snap landing thump at the end of the riffle
    const snapStart = now + flickCount * 0.036 + 0.01;
    const snapFrames = Math.max(1, Math.floor(sampleRate * 0.065));
    const snapBuf = ctx.createBuffer(1, snapFrames, sampleRate);
    const snapData = snapBuf.getChannelData(0);
    for (let s = 0; s < snapFrames; s++) {
      const decay = Math.pow(1 - s / snapFrames, 2.2);
      snapData[s] = (Math.random() * 2 - 1) * decay;
    }
    const snapSrc = ctx.createBufferSource();
    snapSrc.buffer = snapBuf;
    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'lowpass';
    snapFilter.frequency.setValueAtTime(980, snapStart);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.22, snapStart);
    snapGain.gain.exponentialRampToValueAtTime(0.001, snapStart + 0.065);
    snapSrc.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(ctx.destination);
    snapSrc.start(snapStart);
    snapSrc.stop(snapStart + 0.075);

    this.beep(190, 88, 0.055, 'triangle', 0.08, flickCount * 0.036 + 0.01);
  }

  public playCardSlam(): void {
    this.beep(150, 52, 0.16, 'triangle', 0.14);
    this.beep(95, 42, 0.12, 'square', 0.06, 0.04);
  }

  public playConjure(): void {
    this.beep(180, 320, 0.24, 'triangle', 0.06, 0);
    this.beep(260, 480, 0.26, 'square', 0.05, 0.22);
    this.beep(380, 720, 0.34, 'triangle', 0.075, 0.48);
    this.beep(540, 960, 0.24, 'square', 0.06, 0.82);
  }

  public playCast(): void {
    this.beep(280, 620, 0.18, 'square', 0.07);
    this.beep(420, 860, 0.14, 'triangle', 0.06, 0.07);
  }

  public playFizzle(): void {
    this.beep(320, 110, 0.22, 'sawtooth', 0.08);
    this.beep(180, 68, 0.26, 'sawtooth', 0.07, 0.14);
  }

  public playShatter(): void {
    this.beep(620, 140, 0.09, 'sawtooth', 0.12, 0);
    this.beep(410, 95, 0.12, 'square', 0.1, 0.05);
    this.beep(240, 52, 0.22, 'sawtooth', 0.11, 0.1);
    this.beep(150, 44, 0.2, 'triangle', 0.09, 0.18);
  }

  public playFlashWhoosh(): void {
    this.beep(260, 740, 0.16, 'triangle', 0.08, 0);
    this.beep(520, 980, 0.18, 'square', 0.05, 0.05);
  }

  public playImpact(): void {
    this.beep(210, 55, 0.2, 'sawtooth', 0.12);
    this.beep(120, 40, 0.24, 'square', 0.09, 0.05);
  }

  public playStage2(): void {
    this.beep(520, 260, 0.18, 'square', 0.09);
    this.beep(780, 390, 0.22, 'triangle', 0.08, 0.06);
  }

  public playWard(): void {
    this.beep(380, 520, 0.14, 'triangle', 0.08);
    this.beep(520, 680, 0.16, 'triangle', 0.07, 0.08);
  }

  public playClashLock(): void {
    this.beep(220, 440, 0.14, 'sawtooth', 0.1, 0);
    this.beep(330, 180, 0.18, 'square', 0.09, 0.06);
    this.beep(520, 260, 0.16, 'sawtooth', 0.08, 0.14);
  }

  public playClashBeat(intense = true): void {
    const jitter = 0.86 + Math.random() * 0.34;
    if (intense) {
      this.beep(190 * jitter, 92 * jitter, 0.075, 'sawtooth', 0.065, 0);
      this.beep(540 * jitter, 280 * jitter, 0.055, 'square', 0.045, 0.012);
    } else {
      this.beep(240 * jitter, 140 * jitter, 0.06, 'triangle', 0.045, 0);
    }
  }

  public playClashNullify(): void {
    this.beep(640, 260, 0.18, 'triangle', 0.09, 0);
    this.beep(420, 190, 0.22, 'sine', 0.08, 0.08);
    this.beep(280, 140, 0.24, 'triangle', 0.06, 0.16);
  }

  public playPowerSurge(): void {
    this.beep(320, 640, 0.14, 'square', 0.09, 0);
    this.beep(480, 960, 0.18, 'sawtooth', 0.09, 0.08);
    this.beep(640, 1240, 0.24, 'square', 0.08, 0.18);
  }

  public playVictory(): void {
    this.beep(440, 440, 0.12, 'square', 0.08, 0);
    this.beep(554, 554, 0.12, 'square', 0.08, 0.12);
    this.beep(659, 659, 0.12, 'square', 0.08, 0.24);
    this.beep(880, 880, 0.28, 'square', 0.09, 0.36);
  }

  public playCountdownTick(go = false): void {
    if (go) {
      this.beep(523, 784, 0.14, 'square', 0.09, 0);
      this.beep(784, 1046, 0.22, 'triangle', 0.09, 0.08);
    } else {
      this.beep(440, 392, 0.1, 'square', 0.075, 0);
    }
  }

  public playTimeSlowEnter(): void {
    // Blur-inspired sub-bass time vacuum punch + shimmering crystalline incoming-threat lock
    this.beep(190, 52, 0.26, 'sine', 0.11, 0);
    this.beep(520, 130, 0.3, 'triangle', 0.08, 0.015);
    this.beep(1080, 1480, 0.09, 'sine', 0.045, 0.02);
    this.beep(840, 290, 0.22, 'sawtooth', 0.032, 0.05);
  }

  public playTimeSlowExit(): void {
    // Pressurized speed-snap release back to 1.0x
    this.beep(95, 420, 0.12, 'triangle', 0.09, 0);
    this.beep(260, 820, 0.11, 'square', 0.05, 0.025);
    this.beep(520, 1040, 0.08, 'sine', 0.04, 0.055);
  }
}

export const retroAudio = new RetroAudioEngine();
