import type { ElementId, SpellFormKey } from './types';

interface ToneOpts {
  type?: OscillatorType;
  startFreq: number;
  endFreq?: number;
  durationSec: number;
  delaySec?: number;
  gainVal?: number;
  attackSec?: number;
  detune?: number;
  filterType?: BiquadFilterType;
  filterStartFreq?: number;
  filterEndFreq?: number;
  filterQ?: number;
}

interface NoiseOpts {
  kind?: 'white' | 'pink';
  durationSec: number;
  delaySec?: number;
  filterType?: BiquadFilterType;
  startFreq: number;
  endFreq?: number;
  q?: number;
  gainVal?: number;
  attackSec?: number;
}

interface FmToneOpts {
  carrierType?: OscillatorType;
  carrierStartFreq: number;
  carrierEndFreq?: number;
  modFreq: number;
  modDepth: number;
  durationSec: number;
  delaySec?: number;
  gainVal?: number;
  attackSec?: number;
}

export interface SpellHitSoundOpts {
  surged?: boolean;
  isStage2?: boolean;
  isWaveTick?: boolean;
}

class RetroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        const compressor = this.ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
        compressor.knee.setValueAtTime(18, this.ctx.currentTime);
        compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
        compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
        compressor.release.setValueAtTime(0.16, this.ctx.currentTime);

        const master = this.ctx.createGain();
        master.gain.setValueAtTime(0.92, this.ctx.currentTime);
        master.connect(compressor);
        compressor.connect(this.ctx.destination);
        this.masterBus = master;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getOutput(ctx: AudioContext): AudioNode {
    return this.masterBus ?? ctx.destination;
  }

  private getNoiseBuffer(ctx: AudioContext, kind: 'white' | 'pink'): AudioBuffer {
    if (kind === 'white' && this.whiteNoiseBuf) return this.whiteNoiseBuf;
    if (kind === 'pink' && this.pinkNoiseBuf) return this.pinkNoiseBuf;

    const length = Math.floor(ctx.sampleRate * 1.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (kind === 'white') {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.whiteNoiseBuf = buffer;
    } else {
      // Paul Kellet pink-noise approximation for warm rumbles, flames, and surf
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.14;
        b6 = white * 0.115926;
      }
      this.pinkNoiseBuf = buffer;
    }
    return buffer;
  }

  private tone(opts: ToneOpts): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const delay = opts.delaySec ?? 0;
    const dur = Math.max(0.015, opts.durationSec);
    const now = ctx.currentTime + delay;
    const attack = Math.min(opts.attackSec ?? 0.008, dur * 0.45);
    const peak = opts.gainVal ?? 0.08;

    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'triangle';
    osc.frequency.setValueAtTime(Math.max(24, opts.startFreq), now);
    if (opts.detune) osc.detune.setValueAtTime(opts.detune, now);
    if (opts.endFreq !== undefined && opts.endFreq !== opts.startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, opts.endFreq), now + dur);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(peak, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    if (opts.filterType && opts.filterStartFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.Q.setValueAtTime(opts.filterQ ?? 1.2, now);
      filter.frequency.setValueAtTime(Math.max(30, opts.filterStartFreq), now);
      if (opts.filterEndFreq !== undefined && opts.filterEndFreq !== opts.filterStartFreq) {
        filter.frequency.exponentialRampToValueAtTime(
          Math.max(30, opts.filterEndFreq),
          now + dur,
        );
      }
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + dur + 0.025);
  }

  private noise(opts: NoiseOpts): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const delay = opts.delaySec ?? 0;
    const dur = Math.max(0.015, opts.durationSec);
    const now = ctx.currentTime + delay;
    const attack = Math.min(opts.attackSec ?? 0.012, dur * 0.45);
    const peak = opts.gainVal ?? 0.12;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx, opts.kind ?? 'white');
    // Offset into buffer slightly so repeated bursts never phase-lock
    const maxOffset = Math.max(0, src.buffer.duration - dur - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? 'bandpass';
    filter.Q.setValueAtTime(opts.q ?? 1.5, now);
    filter.frequency.setValueAtTime(Math.max(35, opts.startFreq), now);
    if (opts.endFreq !== undefined && opts.endFreq !== opts.startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(35, opts.endFreq), now + dur);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(peak, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutput(ctx));
    src.start(now, offset, dur + 0.02);
    src.stop(now + dur + 0.025);
  }

  private fmTone(opts: FmToneOpts): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const delay = opts.delaySec ?? 0;
    const dur = Math.max(0.02, opts.durationSec);
    const now = ctx.currentTime + delay;
    const attack = Math.min(opts.attackSec ?? 0.01, dur * 0.4);
    const peak = opts.gainVal ?? 0.075;

    const carrier = ctx.createOscillator();
    carrier.type = opts.carrierType ?? 'sine';
    carrier.frequency.setValueAtTime(Math.max(28, opts.carrierStartFreq), now);
    if (opts.carrierEndFreq !== undefined && opts.carrierEndFreq !== opts.carrierStartFreq) {
      carrier.frequency.exponentialRampToValueAtTime(Math.max(28, opts.carrierEndFreq), now + dur);
    }

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(Math.max(4, opts.modFreq), now);

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(opts.modDepth, now);
    modGain.gain.exponentialRampToValueAtTime(Math.max(1, opts.modDepth * 0.2), now + dur);

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(0.0008, now);
    outGain.gain.linearRampToValueAtTime(peak, now + attack);
    outGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(outGain);
    outGain.connect(this.getOutput(ctx));

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + dur + 0.025);
    mod.stop(now + dur + 0.025);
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
    gain.connect(this.getOutput(ctx));
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  // ═══════════════════════════════════════════════════════════════════════
  // CUSTOM SPELL SOUND EFFECTS: ACTIVATION -> ATTACK -> HIT
  // Tailored to every Element (FIRE, WATER, EARTH, AIR) & Form
  // (base Bolt, dash, whirl, condense, compress, plus STATIONARY Wall)
  // ═══════════════════════════════════════════════════════════════════════

  /**
   * Phase 1 — Spell Activation / Conjure / Summon
   * Crisp anime-inspired elemental intake, snaps, and Foley (zero retro synth arpeggios).
   */
  public playSpellActivation(
    element: ElementId,
    form: SpellFormKey,
    isStationary = false,
  ): void {
    if (!this.ensureContext()) return;

    // 1. Element Activation Foley
    switch (element) {
      case 'FIRE': {
        // Rising furnace draft + crisp ignition flare + dry ember snaps
        this.noise({
          kind: 'pink',
          durationSec: 0.78,
          delaySec: 0,
          filterType: 'lowpass',
          startFreq: 130,
          endFreq: 980,
          q: 1.5,
          gainVal: 0.24,
          attackSec: 0.14,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.56,
          delaySec: 0.12,
          filterType: 'bandpass',
          startFreq: 380,
          endFreq: 1750,
          q: 1.4,
          gainVal: 0.16,
          attackSec: 0.1,
        });
        this.tone({
          type: 'sine',
          startFreq: 68,
          endFreq: 112,
          durationSec: 0.58,
          delaySec: 0.04,
          gainVal: 0.09,
          attackSec: 0.16,
        });
        // Dry crackling ember snaps
        [0.08, 0.19, 0.31, 0.44, 0.55, 0.68].forEach((t, idx) => {
          this.noise({
            kind: 'white',
            durationSec: 0.022 + (idx % 2) * 0.012,
            delaySec: t,
            filterType: 'bandpass',
            startFreq: 2800 + (idx % 3) * 650,
            endFreq: 1400,
            q: 3.4,
            gainVal: 0.11 + (idx % 2) * 0.03,
            attackSec: 0.002,
          });
        });
        break;
      }

      case 'WATER': {
        // Swirling pressurized gathering current + subtle liquid splashes
        this.noise({
          kind: 'pink',
          durationSec: 0.82,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 260,
          endFreq: 1480,
          q: 2.8,
          gainVal: 0.2,
          attackSec: 0.14,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.62,
          delaySec: 0.08,
          filterType: 'bandpass',
          startFreq: 880,
          endFreq: 2400,
          q: 2.2,
          gainVal: 0.11,
          attackSec: 0.14,
        });
        // Soft natural droplet plips tucked beneath the rush
        [0.11, 0.23, 0.37, 0.51, 0.64].forEach((t, idx) => {
          this.tone({
            type: 'sine',
            startFreq: 380 + idx * 85,
            endFreq: (380 + idx * 85) * 1.45,
            durationSec: 0.06,
            delaySec: t,
            gainVal: 0.032,
            attackSec: 0.008,
          });
        });
        break;
      }

      case 'EARTH': {
        // Deep seismic ground swell + grinding stone friction + locking weight
        this.noise({
          kind: 'pink',
          durationSec: 0.84,
          delaySec: 0,
          filterType: 'lowpass',
          startFreq: 95,
          endFreq: 320,
          q: 1.5,
          gainVal: 0.28,
          attackSec: 0.12,
        });
        this.tone({
          type: 'sine',
          startFreq: 62,
          endFreq: 38,
          durationSec: 0.78,
          delaySec: 0,
          gainVal: 0.16,
          attackSec: 0.08,
        });
        // Textured stone grind bursts
        [0.12, 0.31, 0.5].forEach((t, idx) => {
          this.noise({
            kind: 'pink',
            durationSec: 0.15,
            delaySec: t,
            filterType: 'bandpass',
            startFreq: 220 + idx * 55,
            endFreq: 110,
            q: 2.0,
            gainVal: 0.16,
            attackSec: 0.015,
          });
          this.tone({
            type: 'sine',
            startFreq: 120 - idx * 14,
            endFreq: 48,
            durationSec: 0.12,
            delaySec: t + 0.02,
            gainVal: 0.11,
            attackSec: 0.004,
          });
        });
        break;
      }

      case 'AIR': {
        // Crisp inhaling wind vortex + whistling high-velocity spiral
        this.noise({
          kind: 'white',
          durationSec: 0.76,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 420,
          endFreq: 3100,
          q: 5.2,
          gainVal: 0.16,
          attackSec: 0.16,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.72,
          delaySec: 0.04,
          filterType: 'bandpass',
          startFreq: 620,
          endFreq: 2100,
          q: 2.1,
          gainVal: 0.14,
          attackSec: 0.14,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.14,
          delaySec: 0.58,
          filterType: 'highpass',
          startFreq: 2600,
          endFreq: 4200,
          q: 1.6,
          gainVal: 0.09,
          attackSec: 0.006,
        });
        break;
      }

      case 'LIGHTNING': {
        // Ionized air pressure pull + razor static hiss + crisp sky-spark snaps (no square/saw waves)
        this.noise({
          kind: 'white',
          durationSec: 0.62,
          delaySec: 0,
          filterType: 'highpass',
          startFreq: 3600,
          endFreq: 6200,
          q: 1.8,
          gainVal: 0.12,
          attackSec: 0.15,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.5,
          delaySec: 0.06,
          filterType: 'bandpass',
          startFreq: 420,
          endFreq: 1950,
          q: 3.2,
          gainVal: 0.13,
          attackSec: 0.1,
        });
        // Crisp dry electrical arc snaps
        [0.11, 0.24, 0.36, 0.49, 0.59].forEach((d, idx) => {
          this.noise({
            kind: 'white',
            durationSec: 0.018 + (idx % 2) * 0.012,
            delaySec: d,
            filterType: 'bandpass',
            startFreq: 3900 + idx * 520,
            endFreq: 1900,
            q: 3.6,
            gainVal: 0.13,
            attackSec: 0.001,
          });
        });
        this.tone({
          type: 'sine',
          startFreq: 95,
          endFreq: 52,
          durationSec: 0.3,
          delaySec: 0.38,
          gainVal: 0.09,
          attackSec: 0.01,
        });
        break;
      }
    }

    // 2. Form Activation Modifier (anime kinetic air cues)
    if (isStationary) {
      // Heavy rising barrier rush + firm anchoring thud
      this.noise({
        kind: 'pink',
        durationSec: 0.46,
        delaySec: 0.16,
        filterType: 'bandpass',
        startFreq: 240,
        endFreq: 1200,
        q: 2.2,
        gainVal: 0.15,
        attackSec: 0.08,
      });
      this.tone({
        type: 'sine',
        startFreq: 118,
        endFreq: 42,
        durationSec: 0.26,
        delaySec: 0.5,
        gainVal: 0.15,
        attackSec: 0.005,
      });
      return;
    }

    switch (form) {
      case 'base': {
        // Crisp focused energy draw & snap lock
        this.noise({
          kind: 'white',
          durationSec: 0.24,
          delaySec: 0.22,
          filterType: 'bandpass',
          startFreq: 1200,
          endFreq: 3400,
          q: 3.2,
          gainVal: 0.11,
          attackSec: 0.03,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.05,
          delaySec: 0.48,
          filterType: 'highpass',
          startFreq: 2800,
          endFreq: 1600,
          q: 1.8,
          gainVal: 0.09,
          attackSec: 0.002,
        });
        break;
      }
      case 'dash': {
        // High-tension anime blade-draw air pull + crisp snap
        this.noise({
          kind: 'white',
          durationSec: 0.36,
          delaySec: 0.16,
          filterType: 'bandpass',
          startFreq: 680,
          endFreq: 3800,
          q: 3.8,
          gainVal: 0.14,
          attackSec: 0.04,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.065,
          delaySec: 0.5,
          filterType: 'highpass',
          startFreq: 3200,
          endFreq: 1900,
          q: 1.6,
          gainVal: 0.12,
          attackSec: 0.002,
        });
        break;
      }
      case 'whirl': {
        // Accelerating swirling air vortex pulses
        [0.12, 0.27, 0.42, 0.56].forEach((t, idx) => {
          this.noise({
            kind: 'pink',
            durationSec: 0.2,
            delaySec: t,
            filterType: 'bandpass',
            startFreq: 320 + idx * 240,
            endFreq: 860 + idx * 320,
            q: 3.4,
            gainVal: 0.13,
            attackSec: 0.03,
          });
        });
        break;
      }
      case 'condense': {
        // Tight supersonic air-compression draw + crisp glassy lock ping
        this.noise({
          kind: 'white',
          durationSec: 0.48,
          delaySec: 0.12,
          filterType: 'bandpass',
          startFreq: 950,
          endFreq: 4200,
          q: 4.8,
          gainVal: 0.12,
          attackSec: 0.09,
        });
        this.tone({
          type: 'sine',
          startFreq: 1620,
          endFreq: 1480,
          durationSec: 0.16,
          delaySec: 0.58,
          gainVal: 0.045,
          attackSec: 0.003,
        });
        break;
      }
      case 'compress': {
        // Deep inward vacuum pull + pressurized sub-bass core throb
        this.noise({
          kind: 'pink',
          durationSec: 0.5,
          delaySec: 0.1,
          filterType: 'lowpass',
          startFreq: 980,
          endFreq: 140,
          q: 2.0,
          gainVal: 0.18,
          attackSec: 0.1,
        });
        this.tone({
          type: 'sine',
          startFreq: 185,
          endFreq: 48,
          durationSec: 0.54,
          delaySec: 0.12,
          gainVal: 0.15,
          attackSec: 0.08,
        });
        this.tone({
          type: 'sine',
          startFreq: 92,
          endFreq: 38,
          durationSec: 0.18,
          delaySec: 0.6,
          gainVal: 0.14,
          attackSec: 0.004,
        });
        break;
      }
    }
  }

  /**
   * Phase 2 — Spell Attack / Launch / Stationary Wall Lock-In
   */
  public playSpellAttack(
    element: ElementId,
    form: SpellFormKey,
    isStationary = false,
  ): void {
    if (!this.ensureContext()) return;

    // Stationary Wall lock-in / fortify pulse
    if (isStationary) {
      this.tone({
        type: 'sine',
        startFreq: 155,
        endFreq: 54,
        durationSec: 0.28,
        gainVal: 0.14,
        attackSec: 0.006,
      });
      if (element === 'FIRE') {
        this.noise({
          kind: 'pink',
          durationSec: 0.44,
          filterType: 'bandpass',
          startFreq: 380,
          endFreq: 1550,
          q: 1.7,
          gainVal: 0.19,
        });
      } else if (element === 'WATER') {
        this.noise({
          kind: 'pink',
          durationSec: 0.46,
          filterType: 'bandpass',
          startFreq: 520,
          endFreq: 1400,
          q: 2.8,
          gainVal: 0.17,
        });
      } else if (element === 'EARTH') {
        this.tone({
          type: 'sine',
          startFreq: 120,
          endFreq: 36,
          durationSec: 0.32,
          gainVal: 0.19,
          attackSec: 0.004,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.36,
          filterType: 'lowpass',
          startFreq: 520,
          endFreq: 120,
          q: 1.3,
          gainVal: 0.22,
        });
      } else if (element === 'LIGHTNING') {
        this.noise({
          kind: 'white',
          durationSec: 0.2,
          filterType: 'highpass',
          startFreq: 3400,
          endFreq: 1400,
          q: 2.2,
          gainVal: 0.15,
          attackSec: 0.002,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.32,
          filterType: 'lowpass',
          startFreq: 480,
          endFreq: 120,
          q: 1.4,
          gainVal: 0.14,
        });
      } else {
        this.noise({
          kind: 'white',
          durationSec: 0.4,
          filterType: 'bandpass',
          startFreq: 900,
          endFreq: 2800,
          q: 4.4,
          gainVal: 0.14,
        });
      }
      return;
    }

    // 1. Sharp Launch Frame Transient (t = 0): punchy sub-bass thump + crisp air-snap to sell release boom
    this.tone({
      type: 'sine',
      startFreq: 195,
      endFreq: 44,
      durationSec: 0.095,
      delaySec: 0,
      gainVal: 0.17,
      attackSec: 0.001,
    });
    this.noise({
      kind: 'white',
      durationSec: 0.036,
      delaySec: 0,
      filterType: 'highpass',
      startFreq: 2400,
      endFreq: 950,
      q: 1.5,
      gainVal: 0.17,
      attackSec: 0.001,
    });

    // 2. Element Attack / Launch Foley
    switch (element) {
      case 'FIRE': {
        // Crisp anime jet-flame ignition whoosh + punchy air-pop
        this.noise({
          kind: 'pink',
          durationSec: 0.54,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 280,
          endFreq: 1950,
          q: 1.4,
          gainVal: 0.26,
          attackSec: 0.016,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.32,
          delaySec: 0.02,
          filterType: 'highpass',
          startFreq: 2400,
          endFreq: 980,
          q: 1.2,
          gainVal: 0.12,
          attackSec: 0.008,
        });
        this.tone({
          type: 'sine',
          startFreq: 148,
          endFreq: 48,
          durationSec: 0.22,
          delaySec: 0,
          gainVal: 0.14,
          attackSec: 0.004,
        });
        break;
      }

      case 'WATER': {
        // Pressurized hydro-jet burst + whipping current tail
        this.noise({
          kind: 'white',
          durationSec: 0.44,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 680,
          endFreq: 2650,
          q: 2.3,
          gainVal: 0.18,
          attackSec: 0.018,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.52,
          delaySec: 0.02,
          filterType: 'bandpass',
          startFreq: 1280,
          endFreq: 320,
          q: 2.0,
          gainVal: 0.21,
          attackSec: 0.015,
        });
        break;
      }

      case 'EARTH': {
        // Heavy stone-launch heave + flying gravel rush
        this.tone({
          type: 'sine',
          startFreq: 135,
          endFreq: 38,
          durationSec: 0.32,
          delaySec: 0,
          gainVal: 0.2,
          attackSec: 0.004,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.48,
          delaySec: 0.01,
          filterType: 'lowpass',
          startFreq: 860,
          endFreq: 160,
          q: 1.5,
          gainVal: 0.26,
          attackSec: 0.008,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.14,
          delaySec: 0.03,
          filterType: 'bandpass',
          startFreq: 1800,
          endFreq: 750,
          q: 2.4,
          gainVal: 0.085,
          attackSec: 0.004,
        });
        break;
      }

      case 'AIR': {
        // Razor gale-whip slice + high-speed whistling streak
        this.noise({
          kind: 'white',
          durationSec: 0.44,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 980,
          endFreq: 4200,
          q: 4.5,
          gainVal: 0.18,
          attackSec: 0.012,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.18,
          delaySec: 0.02,
          filterType: 'highpass',
          startFreq: 3200,
          endFreq: 1350,
          q: 1.6,
          gainVal: 0.13,
          attackSec: 0.003,
        });
        this.tone({
          type: 'sine',
          startFreq: 240,
          endFreq: 88,
          durationSec: 0.16,
          delaySec: 0,
          gainVal: 0.09,
          attackSec: 0.003,
        });
        break;
      }

      case 'LIGHTNING': {
        // Crisp plasma-whip crack + supersonic air tear + quick thunder punch
        this.noise({
          kind: 'white',
          durationSec: 0.085,
          delaySec: 0,
          filterType: 'highpass',
          startFreq: 2900,
          endFreq: 1100,
          q: 1.6,
          gainVal: 0.24,
          attackSec: 0.001,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.34,
          delaySec: 0.01,
          filterType: 'bandpass',
          startFreq: 680,
          endFreq: 180,
          q: 1.5,
          gainVal: 0.18,
          attackSec: 0.006,
        });
        [0.04, 0.11, 0.18].forEach((d, idx) => {
          this.noise({
            kind: 'white',
            durationSec: 0.022,
            delaySec: d,
            filterType: 'bandpass',
            startFreq: 4200 - idx * 450,
            endFreq: 1800,
            q: 3.4,
            gainVal: 0.11,
            attackSec: 0.001,
          });
        });
        this.tone({
          type: 'sine',
          startFreq: 150,
          endFreq: 44,
          durationSec: 0.2,
          delaySec: 0,
          gainVal: 0.12,
          attackSec: 0.002,
        });
        break;
      }
    }

    // 2. Form Attack Modifier (crisp anime whooshes & snaps)
    switch (form) {
      case 'base': {
        // Quick tight dart whoosh
        this.noise({
          kind: 'white',
          durationSec: 0.19,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 1850,
          endFreq: 720,
          q: 2.8,
          gainVal: 0.12,
          attackSec: 0.006,
        });
        break;
      }
      case 'dash': {
        // Sharp high-velocity anime sonic whip
        this.noise({
          kind: 'white',
          durationSec: 0.14,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 850,
          endFreq: 4200,
          q: 3.6,
          gainVal: 0.16,
          attackSec: 0.004,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.16,
          delaySec: 0.06,
          filterType: 'bandpass',
          startFreq: 3800,
          endFreq: 950,
          q: 2.6,
          gainVal: 0.12,
          attackSec: 0.004,
        });
        break;
      }
      case 'whirl': {
        // Wide billowing roaring vortex stream
        this.noise({
          kind: 'pink',
          durationSec: 0.56,
          delaySec: 0,
          filterType: 'bandpass',
          startFreq: 360,
          endFreq: 1620,
          q: 2.5,
          gainVal: 0.19,
          attackSec: 0.03,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.48,
          delaySec: 0.05,
          filterType: 'bandpass',
          startFreq: 1100,
          endFreq: 2500,
          q: 3.6,
          gainVal: 0.095,
          attackSec: 0.04,
        });
        break;
      }
      case 'condense': {
        // Piercing supersonic lance crack + air-tear whistle
        this.noise({
          kind: 'white',
          durationSec: 0.085,
          delaySec: 0,
          filterType: 'highpass',
          startFreq: 2600,
          endFreq: 1150,
          q: 1.5,
          gainVal: 0.18,
          attackSec: 0.001,
        });
        this.noise({
          kind: 'white',
          durationSec: 0.28,
          delaySec: 0.01,
          filterType: 'bandpass',
          startFreq: 3400,
          endFreq: 1100,
          q: 4.5,
          gainVal: 0.11,
          attackSec: 0.005,
        });
        break;
      }
      case 'compress': {
        // Heavy pressurized cannonball launch boom + air displacement whoosh
        this.tone({
          type: 'sine',
          startFreq: 138,
          endFreq: 34,
          durationSec: 0.36,
          delaySec: 0,
          gainVal: 0.21,
          attackSec: 0.004,
        });
        this.noise({
          kind: 'pink',
          durationSec: 0.42,
          delaySec: 0.01,
          filterType: 'lowpass',
          startFreq: 760,
          endFreq: 120,
          q: 1.4,
          gainVal: 0.22,
          attackSec: 0.006,
        });
        break;
      }
    }
  }

  /**
   * Phase 3 — Spell Hit / Impact (Stage 1, Whirl Wave Ticks, Stage 2 Floor Eruption, Surged Hits)
   */
  public playSpellHit(
    element: ElementId,
    form: SpellFormKey,
    opts: SpellHitSoundOpts = {},
  ): void {
    if (!this.ensureContext()) return;

    const { surged = false, isStage2 = false, isWaveTick = false } = opts;
    const scale = isWaveTick ? 0.66 : surged ? 1.15 : 1.0;

    // For Compress full hit, add a crisp 45ms inward vacuum pinch before the detonation
    const impactOffset = !isWaveTick && form === 'compress' ? 0.048 : 0;
    if (impactOffset > 0) {
      this.noise({
        kind: 'pink',
        durationSec: 0.052,
        delaySec: 0,
        filterType: 'bandpass',
        startFreq: 1100,
        endFreq: 180,
        q: 1.8,
        gainVal: 0.12,
        attackSec: 0.005,
      });
    }

    // 1. Element Impact Foley
    switch (element) {
      case 'FIRE': {
        // Concussive blast wave + roaring flare + crisp ember crackle scatter
        this.tone({
          type: 'sine',
          startFreq: 138,
          endFreq: 30,
          durationSec: isWaveTick ? 0.22 : 0.46,
          delaySec: impactOffset,
          gainVal: 0.2 * scale,
          attackSec: 0.003,
        });
        this.noise({
          kind: 'pink',
          durationSec: isWaveTick ? 0.3 : 0.62,
          delaySec: impactOffset,
          filterType: 'lowpass',
          startFreq: 1850,
          endFreq: 160,
          q: 1.2,
          gainVal: 0.28 * scale,
          attackSec: 0.005,
        });
        const crackles = isWaveTick ? [0.05, 0.14] : [0.04, 0.11, 0.19, 0.28, 0.39, 0.5];
        crackles.forEach((t, idx) => {
          this.noise({
            kind: 'white',
            durationSec: 0.028,
            delaySec: impactOffset + t,
            filterType: 'bandpass',
            startFreq: 2700 + (idx % 3) * 720,
            endFreq: 1300,
            q: 2.8,
            gainVal: 0.11 * scale,
            attackSec: 0.002,
          });
        });
        break;
      }

      case 'WATER': {
        // Heavy crashing wave slap + hydraulic thump + spraying foam tail
        this.tone({
          type: 'sine',
          startFreq: 155,
          endFreq: 42,
          durationSec: isWaveTick ? 0.18 : 0.32,
          delaySec: impactOffset,
          gainVal: 0.16 * scale,
          attackSec: 0.004,
        });
        this.noise({
          kind: 'white',
          durationSec: isWaveTick ? 0.28 : 0.54,
          delaySec: impactOffset,
          filterType: 'bandpass',
          startFreq: 2400,
          endFreq: 380,
          q: 1.5,
          gainVal: 0.23 * scale,
          attackSec: 0.004,
        });
        this.noise({
          kind: 'pink',
          durationSec: isWaveTick ? 0.32 : 0.64,
          delaySec: impactOffset + 0.02,
          filterType: 'bandpass',
          startFreq: 980,
          endFreq: 220,
          q: 1.7,
          gainVal: 0.22 * scale,
          attackSec: 0.012,
        });
        break;
      }

      case 'EARTH': {
        // Heavy seismic slam + dry rock-shatter crunch + tumbling stone clatter (no square waves)
        this.tone({
          type: 'sine',
          startFreq: 118,
          endFreq: 26,
          durationSec: isWaveTick ? 0.24 : 0.48,
          delaySec: impactOffset,
          gainVal: 0.24 * scale,
          attackSec: 0.003,
        });
        this.noise({
          kind: 'pink',
          durationSec: isWaveTick ? 0.28 : 0.54,
          delaySec: impactOffset,
          filterType: 'lowpass',
          startFreq: 1050,
          endFreq: 120,
          q: 1.3,
          gainVal: 0.28 * scale,
          attackSec: 0.003,
        });
        if (!isWaveTick) {
          [0.07, 0.15, 0.24, 0.35].forEach((t, idx) => {
            this.noise({
              kind: 'white',
              durationSec: 0.04,
              delaySec: impactOffset + t,
              filterType: 'bandpass',
              startFreq: 1450 - idx * 240,
              endFreq: 420,
              q: 2.2,
              gainVal: 0.1 * scale,
              attackSec: 0.002,
            });
            this.tone({
              type: 'sine',
              startFreq: 180 - idx * 28,
              endFreq: 68,
              durationSec: 0.055,
              delaySec: impactOffset + t,
              gainVal: 0.07 * scale,
              attackSec: 0.002,
            });
          });
        }
        break;
      }

      case 'AIR': {
        // Crisp anime sonic-clap snap + slicing cyclonic gust lash
        this.noise({
          kind: 'white',
          durationSec: 0.1,
          delaySec: impactOffset,
          filterType: 'highpass',
          startFreq: 1900,
          endFreq: 650,
          q: 1.4,
          gainVal: 0.23 * scale,
          attackSec: 0.001,
        });
        this.tone({
          type: 'sine',
          startFreq: 280,
          endFreq: 56,
          durationSec: isWaveTick ? 0.15 : 0.24,
          delaySec: impactOffset,
          gainVal: 0.14 * scale,
          attackSec: 0.002,
        });
        this.noise({
          kind: 'white',
          durationSec: isWaveTick ? 0.28 : 0.5,
          delaySec: impactOffset + 0.02,
          filterType: 'bandpass',
          startFreq: 3100,
          endFreq: 720,
          q: 4.4,
          gainVal: 0.17 * scale,
          attackSec: 0.008,
        });
        break;
      }

      case 'LIGHTNING': {
        // Sky-crack thunderclap snap + forked arc cracks + rolling low thunder tail
        this.noise({
          kind: 'white',
          durationSec: 0.085,
          delaySec: impactOffset,
          filterType: 'highpass',
          startFreq: 2200,
          endFreq: 800,
          q: 1.4,
          gainVal: 0.28 * scale,
          attackSec: 0.001,
        });
        this.tone({
          type: 'sine',
          startFreq: 132,
          endFreq: 32,
          durationSec: isWaveTick ? 0.2 : 0.42,
          delaySec: impactOffset,
          gainVal: 0.19 * scale,
          attackSec: 0.002,
        });
        this.noise({
          kind: 'pink',
          durationSec: isWaveTick ? 0.26 : 0.62,
          delaySec: impactOffset + 0.015,
          filterType: 'lowpass',
          startFreq: 860,
          endFreq: 110,
          q: 1.4,
          gainVal: 0.24 * scale,
          attackSec: 0.006,
        });
        if (!isWaveTick) {
          [0.055, 0.13, 0.22, 0.34].forEach((d, idx) => {
            this.noise({
              kind: 'white',
              durationSec: 0.024,
              delaySec: impactOffset + d,
              filterType: 'bandpass',
              startFreq: 4400 - idx * 520,
              endFreq: 1650,
              q: 3.5,
              gainVal: 0.12 * scale,
              attackSec: 0.001,
            });
          });
        }
        break;
      }
    }

    // 2. Form Impact Modifier (crisp anime hit layers)
    if (!isWaveTick) {
      switch (form) {
        case 'base': {
          this.noise({
            kind: 'white',
            durationSec: 0.08,
            delaySec: impactOffset,
            filterType: 'bandpass',
            startFreq: 2400,
            endFreq: 900,
            q: 2.2,
            gainVal: 0.12 * scale,
            attackSec: 0.002,
          });
          break;
        }
        case 'dash': {
          // Crisp twin-cut anime slash snap
          [0, 0.08].forEach((t, idx) => {
            this.noise({
              kind: 'white',
              durationSec: 0.085,
              delaySec: impactOffset + t,
              filterType: 'bandpass',
              startFreq: 3600 - idx * 600,
              endFreq: 980,
              q: 2.4,
              gainVal: 0.17 * scale,
              attackSec: 0.001,
            });
          });
          break;
        }
        case 'whirl': {
          // Seamless engulfing vortex roar bed bridging straight into continuous wave ticks
          this.noise({
            kind: 'pink',
            durationSec: 0.6,
            delaySec: impactOffset + 0.02,
            filterType: 'bandpass',
            startFreq: 460,
            endFreq: 1450,
            q: 2.3,
            gainVal: 0.18 * scale,
            attackSec: 0.03,
          });
          break;
        }
        case 'condense': {
          // Armor-piercing sonic lance puncture + faint metallic air ring
          this.noise({
            kind: 'white',
            durationSec: 0.11,
            delaySec: impactOffset,
            filterType: 'highpass',
            startFreq: 2800,
            endFreq: 950,
            q: 1.5,
            gainVal: 0.2 * scale,
            attackSec: 0.001,
          });
          this.tone({
            type: 'sine',
            startFreq: 1480,
            endFreq: 1320,
            durationSec: 0.24,
            delaySec: impactOffset + 0.02,
            gainVal: 0.038 * scale,
            attackSec: 0.004,
          });
          break;
        }
        case 'compress': {
          // Cataclysmic sub-bass air-shockwave detonation
          this.tone({
            type: 'sine',
            startFreq: 96,
            endFreq: 24,
            durationSec: 0.58,
            delaySec: impactOffset,
            gainVal: 0.26 * scale,
            attackSec: 0.003,
          });
          this.noise({
            kind: 'pink',
            durationSec: 0.58,
            delaySec: impactOffset + 0.01,
            filterType: 'lowpass',
            startFreq: 820,
            endFreq: 90,
            q: 1.4,
            gainVal: 0.24 * scale,
            attackSec: 0.005,
          });
          break;
        }
      }
    }

    // 3. Stage 2 Floor Eruption Layer (upward ground-rupture blast)
    if (isStage2) {
      this.tone({
        type: 'sine',
        startFreq: 72,
        endFreq: 165,
        durationSec: 0.18,
        delaySec: 0,
        gainVal: 0.12,
        attackSec: 0.008,
      });
      this.noise({
        kind: 'pink',
        durationSec: 0.56,
        delaySec: 0.02,
        filterType: 'bandpass',
        startFreq: 220,
        endFreq: 2100,
        q: 1.4,
        gainVal: 0.22,
        attackSec: 0.014,
      });
    }

    // 4. Power Surge (+35%) Pressurized Sub Punch + Clean Resonance
    if (surged && !isWaveTick) {
      this.tone({
        type: 'sine',
        startFreq: 108,
        endFreq: 32,
        durationSec: 0.44,
        delaySec: impactOffset,
        gainVal: 0.17,
        attackSec: 0.003,
      });
      this.noise({
        kind: 'white',
        durationSec: 0.26,
        delaySec: impactOffset,
        filterType: 'bandpass',
        startFreq: 1800,
        endFreq: 4200,
        q: 2.4,
        gainVal: 0.11,
        attackSec: 0.008,
      });
      this.tone({
        type: 'sine',
        startFreq: 880,
        endFreq: 1320,
        durationSec: 0.34,
        delaySec: impactOffset + 0.02,
        gainVal: 0.048,
        attackSec: 0.01,
      });
    }
  }

  /**
   * Subtle elemental Damage-Over-Time tick sound (crisp Foley, zero chip-tune)
   */
  public playStatusTick(element?: ElementId): void {
    if (!this.ensureContext()) return;
    if (element === 'FIRE') {
      this.noise({
        kind: 'white',
        durationSec: 0.08,
        filterType: 'bandpass',
        startFreq: 2900,
        endFreq: 1300,
        q: 2.8,
        gainVal: 0.11,
        attackSec: 0.002,
      });
      this.noise({
        kind: 'pink',
        durationSec: 0.14,
        filterType: 'lowpass',
        startFreq: 820,
        endFreq: 220,
        q: 1.4,
        gainVal: 0.12,
        attackSec: 0.004,
      });
    } else if (element === 'WATER') {
      this.noise({
        kind: 'white',
        durationSec: 0.12,
        filterType: 'bandpass',
        startFreq: 1700,
        endFreq: 560,
        q: 2.2,
        gainVal: 0.11,
        attackSec: 0.003,
      });
    } else if (element === 'EARTH') {
      this.tone({
        type: 'sine',
        startFreq: 112,
        endFreq: 42,
        durationSec: 0.14,
        gainVal: 0.13,
        attackSec: 0.003,
      });
      this.noise({
        kind: 'pink',
        durationSec: 0.12,
        filterType: 'lowpass',
        startFreq: 520,
        endFreq: 140,
        q: 1.3,
        gainVal: 0.1,
      });
    } else if (element === 'AIR') {
      this.noise({
        kind: 'white',
        durationSec: 0.11,
        filterType: 'bandpass',
        startFreq: 2800,
        endFreq: 1050,
        q: 4.2,
        gainVal: 0.11,
        attackSec: 0.002,
      });
    } else if (element === 'LIGHTNING') {
      this.noise({
        kind: 'white',
        durationSec: 0.05,
        filterType: 'highpass',
        startFreq: 3200,
        endFreq: 1400,
        q: 2.2,
        gainVal: 0.13,
        attackSec: 0.001,
      });
      this.noise({
        kind: 'pink',
        durationSec: 0.09,
        filterType: 'bandpass',
        startFreq: 680,
        endFreq: 180,
        q: 1.5,
        gainVal: 0.08,
      });
    } else {
      this.playImpact();
    }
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
      gain.connect(this.getOutput(ctx));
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
    snapGain.connect(this.getOutput(ctx));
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
    this.noise({
      kind: 'white',
      durationSec: 0.18,
      filterType: 'highpass',
      startFreq: 2100,
      endFreq: 900,
      q: 1.4,
      gainVal: 0.14,
      attackSec: 0.003,
    });
    this.beep(620, 140, 0.09, 'sawtooth', 0.12, 0);
    this.beep(410, 95, 0.12, 'square', 0.1, 0.05);
    this.beep(240, 52, 0.22, 'sawtooth', 0.11, 0.1);
    this.beep(150, 44, 0.2, 'triangle', 0.09, 0.18);
  }

  public playFlashWhoosh(): void {
    this.noise({
      kind: 'white',
      durationSec: 0.2,
      filterType: 'bandpass',
      startFreq: 680,
      endFreq: 2400,
      q: 2.4,
      gainVal: 0.1,
      attackSec: 0.015,
    });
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
    this.noise({
      kind: 'pink',
      durationSec: 0.28,
      filterType: 'bandpass',
      startFreq: 620,
      endFreq: 190,
      q: 1.6,
      gainVal: 0.16,
      attackSec: 0.005,
    });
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
    this.noise({
      kind: 'white',
      durationSec: 0.26,
      filterType: 'bandpass',
      startFreq: 1800,
      endFreq: 380,
      q: 2.2,
      gainVal: 0.1,
      attackSec: 0.01,
    });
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
