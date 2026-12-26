import type { CharacterId, GameSettings } from '../types/game';

/** Dynamic procedural soundtrack modes. */
export type MusicMode = 'menu' | 'rooftop' | 'swing' | 'boss' | 'silent';

/** Settings accepted by `AudioEngine.applySettings()`. */
export interface AudioSettingsInput extends Partial<GameSettings> {
  sfxEnabled?: boolean;
  musicEnabled?: boolean;
}

type AudioContextConstructor = new () => AudioContext;

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: AudioContextConstructor;
}

const PENTATONIC_RATIOS = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2] as const;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Zero-dependency Web Audio API procedural sound synthesizer & dynamic comic synth soundtrack.
 * Gracefully no-ops in headless Node/Vitest environments where `AudioContext` is unavailable.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private sfxEnabled = true;
  private musicEnabled = true;
  private sfxVolume = 0.85;
  private musicVolume = 0.55;

  private musicMode: MusicMode = 'silent';
  private sequencerTimer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private stepIndex = 0;
  private disposed = false;

  /** Unlocks/creates the Web Audio context cleanly on first user gesture. */
  unlock(): void {
    if (this.disposed) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (!this.disposed && this.musicMode !== 'silent' && this.sequencerTimer === null) {
            this.nextNoteTime = ctx.currentTime + 0.04;
            this.startSequencer();
          }
        })
        .catch(() => {
          // Ignore autoplay rejection until the next gesture.
        });
    }
    if (this.musicMode !== 'silent' && this.sequencerTimer === null) {
      this.startSequencer();
    }
  }

  /** Applies persisted audio settings (`muted`, `sfxVolume`, `musicVolume`, optional toggles). */
  applySettings(settings: AudioSettingsInput): void {
    if (typeof settings.muted === 'boolean') {
      this.muted = settings.muted;
    }
    if (typeof settings.sfxEnabled === 'boolean') {
      this.sfxEnabled = settings.sfxEnabled;
    }
    if (typeof settings.musicEnabled === 'boolean') {
      this.musicEnabled = settings.musicEnabled;
    }
    if (typeof settings.sfxVolume === 'number' && Number.isFinite(settings.sfxVolume)) {
      this.sfxVolume = clamp01(settings.sfxVolume);
    }
    if (typeof settings.musicVolume === 'number' && Number.isFinite(settings.musicVolume)) {
      this.musicVolume = clamp01(settings.musicVolume);
    }
    this.syncGainNodes();
  }

  /** Switches the procedural soundtrack groove seamlessly. */
  setMusicMode(mode: MusicMode): void {
    if (this.disposed) {
      return;
    }
    if (this.musicMode === mode) {
      return;
    }
    this.musicMode = mode;
    this.stepIndex = 0;

    if (mode === 'silent') {
      this.stopSequencer();
      if (this.ctx && this.musicGain) {
        const now = this.ctx.currentTime;
        this.musicGain.gain.cancelScheduledValues(now);
        this.musicGain.gain.setTargetAtTime(0, now, 0.08);
      }
      return;
    }

    this.syncGainNodes();
    if (this.ctx && this.ctx.state === 'running') {
      this.nextNoteTime = this.ctx.currentTime + 0.04;
      this.startSequencer();
    }
  }

  getMusicMode(): MusicMode {
    return this.musicMode;
  }

  isMuted(): boolean {
    return this.muted;
  }

  isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Tears down timers and closes the AudioContext cleanly. */
  dispose(): void {
    this.disposed = true;
    this.stopSequencer();
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.musicGain = null;
      this.noiseBuffer = null;
      void ctx.close().catch(() => {
        // Ignore double-close errors in browser teardown.
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Punchy Procedural SFX Library
  // ---------------------------------------------------------------------------

  /** Crisp filtered noise snap + upward zip pitch sweep. */
  playThwip(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Airy high-pass web release snap
    this.noiseBurst(now, 0.075, 'bandpass', 2400, 3.2, 0.28, 4200);
    // Taut elastic zip upward
    this.sweepOsc(now, 0.09, 'triangle', 520, 1950, 0.22);
    this.sweepOsc(now + 0.015, 0.05, 'sine', 1100, 2600, 0.1);
  }

  /** Bright crystalline chime stepping cleanly up a heroic pentatonic scale with combo. */
  playVialPickup(combo = 0): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const step = Math.max(0, Math.floor(combo)) % PENTATONIC_RATIOS.length;
    const baseFreq = 587.33 * PENTATONIC_RATIOS[step]; // D5 pentatonic

    this.sweepOsc(now, 0.14, 'sine', baseFreq, baseFreq * 1.03, 0.18);
    this.sweepOsc(now + 0.02, 0.16, 'triangle', baseFreq * 1.5, baseFreq * 1.54, 0.09);
  }

  /** Shimmering dual-oscillator chord chime for rare ISO-8 crystals. */
  playIso8Pickup(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [659.25, 880, 1174.66, 1567.98];
    notes.forEach((freq, i) => {
      const t = now + i * 0.038;
      this.sweepOsc(t, 0.28, 'sine', freq, freq * 1.015, 0.14);
      this.sweepOsc(t, 0.22, 'triangle', freq * 2, freq * 2, 0.05);
    });
  }

  /** Heroic brassy major triad arpeggio for Golden Swing Rings. */
  playGoldenRing(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, i) => {
      const t = now + i * 0.045;
      this.filteredTone(t, 0.24, 'sawtooth', freq, 2600, 0.11);
      this.sweepOsc(t, 0.28, 'triangle', freq, freq, 0.1);
    });
  }

  /** Springy jump whoosh, with an extra twirl shimmer on front flips. */
  playJump(isFlip = false): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.14, 'sine', 210, 560, 0.2);
    this.noiseBurst(now, 0.09, 'bandpass', 900, 1.8, 0.12, 2200);
    if (isFlip) {
      this.sweepOsc(now + 0.05, 0.22, 'triangle', 420, 1120, 0.13);
      this.sweepOsc(now + 0.12, 0.14, 'sine', 840, 1480, 0.08);
    }
  }

  /** Steep dive slam whoosh + low thud. */
  playFastFall(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.18, 'sawtooth', 520, 95, 0.14);
    this.noiseBurst(now, 0.14, 'lowpass', 1400, 1.2, 0.18, 280);
  }

  /** Quick concrete/metal slide scrape. */
  playSlide(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(now, 0.22, 'bandpass', 1450, 2.5, 0.16, 620);
    this.sweepOsc(now, 0.12, 'triangle', 340, 175, 0.09);
  }

  /** Snappy directional air dodge swoosh. */
  playDodge(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(now, 0.085, 'bandpass', 1600, 2.0, 0.15, 780);
    this.sweepOsc(now, 0.08, 'sine', 380, 210, 0.08);
  }

  /** Punchy barrier/crate impact boom + debris crackle. */
  playSmash(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.19, 'sine', 155, 42, 0.36);
    this.noiseBurst(now, 0.14, 'bandpass', 950, 1.4, 0.24, 340);
    this.noiseBurst(now + 0.01, 0.06, 'highpass', 2400, 1.0, 0.16);
  }

  /** Heavy spiked Web-Gauntlet turret/barricade obliteration smash. */
  playGauntletSmash(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.26, 'sine', 180, 34, 0.44);
    this.filteredTone(now, 0.18, 'square', 120, 920, 0.16);
    this.noiseBurst(now, 0.22, 'bandpass', 1100, 1.1, 0.32, 260);
    this.sweepOsc(now + 0.03, 0.14, 'sawtooth', 780, 220, 0.1);
  }

  /** Resonant cyan energy shimmer when activating the Web-Shield. */
  playShieldPickup(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.34, 'sine', 360, 880, 0.18);
    this.sweepOsc(now + 0.04, 0.32, 'triangle', 540, 1320, 0.11);
    this.noiseBurst(now, 0.18, 'bandpass', 3200, 5.0, 0.07, 4800);
  }

  /** Crystalline glass-energy shatter when Shield absorbs a hit. */
  playShieldBreak(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(now, 0.22, 'highpass', 2200, 1.5, 0.26, 650);
    [1380, 1020, 740, 490].forEach((freq, i) => {
      this.sweepOsc(now + i * 0.025, 0.16, 'triangle', freq, freq * 0.55, 0.13);
    });
    this.sweepOsc(now, 0.22, 'sine', 220, 55, 0.22);
  }

  /** Energetic power-up activation sweep. */
  playPowerUp(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [392, 523.25, 659.25, 783.99].forEach((freq, i) => {
      this.sweepOsc(now + i * 0.045, 0.18, 'triangle', freq, freq * 1.06, 0.15);
    });
  }

  /** Zipping Doppler whoosh + electric spark on near-miss dodges. */
  playNearMiss(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(now, 0.13, 'bandpass', 2600, 3.0, 0.15, 580);
    this.sweepOsc(now, 0.12, 'sine', 880, 440, 0.11);
    this.sweepOsc(now + 0.04, 0.07, 'triangle', 1650, 2100, 0.06);
  }

  /** Blunt crunch + drop warning on stumble. */
  playStumble(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.2, 'sawtooth', 165, 58, 0.22);
    this.noiseBurst(now, 0.14, 'lowpass', 950, 1.4, 0.24, 240);
  }

  /** Heavy knock-out slam + falling tone. */
  playKo(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.42, 'sine', 160, 30, 0.42);
    this.sweepOsc(now + 0.04, 0.38, 'sawtooth', 260, 52, 0.18);
    this.noiseBurst(now, 0.28, 'lowpass', 1200, 1.0, 0.26, 200);
  }

  /** Heroic swinging chord sting when tagging in the next squad member. */
  playTagIn(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playThwip();
    [392, 587.33, 783.99].forEach((freq, i) => {
      this.filteredTone(now + 0.06 + i * 0.05, 0.24, 'sawtooth', freq, 2200, 0.1);
    });
  }

  /** Iconic eerie pulsing high-frequency electric Spider-Sense tingle. */
  playSpiderSense(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 4; i += 1) {
      const t = now + i * 0.065;
      this.sweepOsc(t, 0.055, 'sine', 1950 + i * 110, 2750, 0.09);
      this.sweepOsc(t + 0.015, 0.04, 'triangle', 1420, 2100, 0.06);
    }
  }

  /** Taut web yank followed by explosive sling counter impact. */
  playWebCounter(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(now, 0.08, 'bandpass', 2600, 3.0, 0.24, 4800);
    this.sweepOsc(now, 0.1, 'triangle', 480, 1650, 0.22);
    // Impact punch
    this.sweepOsc(now + 0.09, 0.26, 'sine', 210, 38, 0.42);
    this.noiseBurst(now + 0.09, 0.16, 'bandpass', 1200, 1.5, 0.28, 350);
    this.filteredTone(now + 0.11, 0.24, 'sawtooth', 587.33, 3000, 0.13);
  }

  /** Meaty rotating comic punch SFX for rapid-tap flurry finishers. */
  playPunchFlurry(tapIndex = 0): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchMod = 1 + (tapIndex % 5) * 0.09;
    this.sweepOsc(now, 0.13, 'sine', 195 * pitchMod, 48, 0.34);
    this.noiseBurst(now, 0.075, 'bandpass', 1300 * pitchMod, 1.8, 0.26, 420);
    this.filteredTone(now, 0.07, 'square', 280 * pitchMod, 1500, 0.09);
  }

  /** Unique villain synth signature played on boss intro banner. */
  playBossIntro(bossId: CharacterId): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;

    switch (bossId) {
      case 'green_goblin': {
        // Cackling rising-falling synth sweep + glider roar
        [0, 0.12, 0.24, 0.36].forEach((offset, i) => {
          const top = 620 - i * 45;
          this.filteredTone(now + offset, 0.1, 'sawtooth', top, 2400, 0.13);
          this.sweepOsc(now + offset, 0.1, 'triangle', top * 1.12, top * 0.72, 0.12);
        });
        this.sweepOsc(now, 0.55, 'sawtooth', 110, 65, 0.14);
        break;
      }

      case 'the_spot': {
        // Eerie sub-warp dimensional wobble
        this.sweepOsc(now, 0.65, 'sine', 140, 52, 0.3);
        this.sweepOsc(now, 0.65, 'sine', 148, 49, 0.22);
        this.noiseBurst(now, 0.55, 'bandpass', 600, 6.0, 0.16, 180);
        this.sweepOsc(now + 0.18, 0.35, 'triangle', 980, 260, 0.11);
        break;
      }

      case 'doc_ock': {
        // Heavy metallic clang + industrial low brass hit
        this.sweepOsc(now, 0.45, 'square', 110, 62, 0.16);
        [246, 372, 588].forEach((freq) => {
          this.filteredTone(now, 0.42, 'sawtooth', freq, 1900, 0.12);
        });
        this.noiseBurst(now, 0.2, 'bandpass', 1800, 4.5, 0.2, 700);
        break;
      }

      case 'spiderman_2099': {
        // Sci-fi laser roar + dissonant cyber sting
        this.sweepOsc(now, 0.48, 'sawtooth', 980, 125, 0.18);
        this.sweepOsc(now + 0.05, 0.45, 'square', 490, 92, 0.14);
        this.noiseBurst(now, 0.3, 'highpass', 1500, 2.0, 0.14, 420);
        break;
      }

      default: {
        // Fallback heroic clash
        this.sweepOsc(now, 0.35, 'sawtooth', 220, 110, 0.16);
        this.sweepOsc(now, 0.35, 'sine', 110, 55, 0.22);
        break;
      }
    }
  }

  /** Heavy boss hit thud + ring. */
  playBossHit(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.22, 'sine', 170, 40, 0.36);
    this.filteredTone(now, 0.14, 'sawtooth', 240, 1200, 0.13);
    this.noiseBurst(now, 0.12, 'bandpass', 1000, 1.5, 0.22, 280);
  }

  /** Dramatic KO explosion + heroic brass chord when a boss falls. */
  playBossDefeated(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.55, 'sine', 180, 28, 0.48);
    this.noiseBurst(now, 0.48, 'lowpass', 1900, 0.9, 0.32, 180);
    // Victorious chord fanfare
    const fanfare = [293.66, 369.99, 440, 587.33, 880];
    fanfare.forEach((freq, i) => {
      this.filteredTone(now + 0.18 + i * 0.06, 0.58, 'sawtooth', freq, 2600, 0.11);
    });
  }

  /** Crisp comic UI button click. */
  playUiClick(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.sweepOsc(now, 0.045, 'triangle', 740, 1080, 0.13);
  }

  /** Celebratory character/issue unlock arpeggio. */
  playUnlock(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
      const t = now + i * 0.065;
      this.sweepOsc(t, 0.28, 'triangle', freq, freq * 1.01, 0.16);
      this.sweepOsc(t, 0.22, 'sine', freq * 0.5, freq * 0.5, 0.1);
    });
  }

  /** Punchy power-level upgrade chime. */
  playUpgrade(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, i) => {
      this.sweepOsc(now + i * 0.05, 0.2, 'sawtooth', freq, freq * 1.02, 0.09);
      this.sweepOsc(now + i * 0.05, 0.24, 'sine', freq, freq, 0.12);
    });
  }

  /** Triumphant Issue Clear victory fanfare. */
  playVictory(): void {
    const ctx = this.readySfx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const seq = [
      { f: 523.25, t: 0.0, d: 0.14 },
      { f: 659.25, t: 0.11, d: 0.14 },
      { f: 783.99, t: 0.22, d: 0.16 },
      { f: 1046.5, t: 0.36, d: 0.48 },
    ];
    for (const note of seq) {
      this.filteredTone(now + note.t, note.d, 'sawtooth', note.f, 2800, 0.12);
      this.sweepOsc(now + note.t, note.d, 'triangle', note.f * 0.5, note.f * 0.5, 0.11);
    }
  }

  // ---------------------------------------------------------------------------
  // Dynamic Procedural Comic Synth Soundtrack Sequencer
  // ---------------------------------------------------------------------------

  private startSequencer(): void {
    if (this.sequencerTimer !== null || !this.ctx || this.musicMode === 'silent') {
      return;
    }
    this.nextNoteTime = Math.max(this.nextNoteTime, this.ctx.currentTime + 0.05);
    this.sequencerTimer = setInterval(() => {
      this.scheduleMusicAhead();
    }, 25);
  }

  private stopSequencer(): void {
    if (this.sequencerTimer !== null) {
      clearInterval(this.sequencerTimer);
      this.sequencerTimer = null;
    }
  }

  private scheduleMusicAhead(): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.musicMode === 'silent') {
      return;
    }
    const lookahead = 0.12;
    while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
      const bpm = this.getModeBpm(this.musicMode);
      const sixteenth = 60 / bpm / 4;
      this.scheduleStep(this.musicMode, this.stepIndex, this.nextNoteTime, sixteenth);
      this.nextNoteTime += sixteenth;
      this.stepIndex = (this.stepIndex + 1) % 32;
    }
  }

  private getModeBpm(mode: MusicMode): number {
    switch (mode) {
      case 'menu':
        return 104;
      case 'rooftop':
        return 138;
      case 'swing':
        return 122;
      case 'boss':
        return 152;
      case 'silent':
        return 120;
    }
  }

  private scheduleStep(mode: MusicMode, step: number, time: number, sixteenth: number): void {
    const barStep = step % 16;

    if (mode === 'menu') {
      // Warm heroic chord pulse + gentle bass heartbeat
      const chordRoots = [50, 53, 48, 55]; // D, F, C, G
      const root = chordRoots[Math.floor(step / 8) % chordRoots.length];
      if (barStep % 8 === 0) {
        this.musicPad(time, sixteenth * 7.8, midiToHz(root + 12), 0.09);
        this.musicPad(time, sixteenth * 7.8, midiToHz(root + 15), 0.07);
        this.musicPad(time, sixteenth * 7.8, midiToHz(root + 19), 0.07);
      }
      if (barStep % 4 === 0) {
        this.musicBass(time, sixteenth * 2.2, midiToHz(root - 12), 0.14);
      }
      if (barStep % 2 === 1) {
        const arp = [root + 24, root + 19, root + 27, root + 24];
        this.musicLead(time, sixteenth * 0.9, midiToHz(arp[step % arp.length]), 0.055, 'triangle');
      }
      return;
    }

    if (mode === 'rooftop') {
      // Energetic 138 BPM Spider-Man runner groove
      if (barStep === 0 || barStep === 6 || barStep === 8 || barStep === 14) {
        this.musicKick(time, 0.28);
      }
      if (barStep === 4 || barStep === 12) {
        this.musicSnare(time, 0.18);
      }
      if (barStep % 2 === 0 || barStep === 15) {
        this.musicHat(time, barStep % 4 === 2 ? 0.09 : 0.05);
      }
      // Driving octave bassline (D minor -> Bb -> C -> A)
      const bassRoots = [38, 38, 34, 36];
      const bRoot = bassRoots[Math.floor(step / 8) % bassRoots.length];
      const octave = barStep % 2 === 1 ? 12 : 0;
      this.musicBass(time, sixteenth * 0.85, midiToHz(bRoot + octave), 0.16);

      // Heroic staccato lead motif
      const leadPattern: (number | null)[] = [
        62, null, 65, null, 69, null, 67, 65,
        62, null, 60, null, 62, null, 69, null,
        70, null, 69, null, 65, null, 67, null,
        69, null, 65, 64, 62, null, null, null,
      ];
      const note = leadPattern[step];
      if (note !== null) {
        this.musicLead(time, sixteenth * 1.15, midiToHz(note), 0.085, 'sawtooth');
      }
      return;
    }

    if (mode === 'swing') {
      // Soaring halftime open chords & uplifting melody
      if (barStep === 0) {
        this.musicKick(time, 0.22);
      }
      if (barStep === 8) {
        this.musicSnare(time, 0.14);
      }
      if (barStep % 4 === 2) {
        this.musicHat(time, 0.045);
      }
      const roots = [53, 55, 57, 52]; // F -> G -> A -> E
      const root = roots[Math.floor(step / 8) % roots.length];
      if (barStep % 8 === 0) {
        this.musicPad(time, sixteenth * 7.6, midiToHz(root), 0.085);
        this.musicPad(time, sixteenth * 7.6, midiToHz(root + 7), 0.075);
        this.musicPad(time, sixteenth * 7.6, midiToHz(root + 12), 0.07);
      }
      const skyArp = [root + 12, root + 16, root + 19, root + 24, root + 19, root + 16];
      if (barStep % 2 === 0) {
        this.musicLead(time, sixteenth * 1.8, midiToHz(skyArp[(step >> 1) % skyArp.length]), 0.075, 'triangle');
      }
      return;
    }

    // 'boss': tense 152 BPM ostinato + dramatic brass stabs!
    if (barStep === 0 || barStep === 3 || barStep === 6 || barStep === 8 || barStep === 10 || barStep === 14) {
      this.musicKick(time, 0.32);
    }
    if (barStep === 4 || barStep === 12) {
      this.musicSnare(time, 0.22);
    }
    this.musicHat(time, barStep % 2 === 1 ? 0.06 : 0.04);

    // Urgent Phrygian bass ostinato
    const ostinato = [38, 38, 39, 38, 41, 38, 39, 37];
    const bMidi = ostinato[barStep % ostinato.length];
    this.musicBass(time, sixteenth * 0.8, midiToHz(bMidi), 0.2);

    // Dramatic villain brass hits on bar downbeats
    if (barStep === 0 || barStep === 10) {
      const stab = step < 16 ? [50, 56, 62] : [51, 57, 63];
      for (const midi of stab) {
        this.musicLead(time, sixteenth * 2.5, midiToHz(midi), 0.08, 'sawtooth');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Low-Level Web Audio Helpers
  // ---------------------------------------------------------------------------

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    const w = window as WindowWithWebkitAudio;
    const Ctor = window.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    try {
      const ctx = new Ctor();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.14;
      compressor.connect(ctx.destination);

      const masterGain = ctx.createGain();
      masterGain.connect(compressor);

      const sfxGain = ctx.createGain();
      sfxGain.connect(masterGain);

      const musicGain = ctx.createGain();
      musicGain.connect(masterGain);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.sfxGain = sfxGain;
      this.musicGain = musicGain;
      this.noiseBuffer = this.buildNoiseBuffer(ctx);
      this.syncGainNodes();
      return ctx;
    } catch {
      return null;
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    const len = Math.floor(sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private syncGainNodes(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const masterTarget = this.muted ? 0 : 0.92;
    const sfxTarget = this.sfxEnabled ? this.sfxVolume : 0;
    const musicTarget = this.musicEnabled && this.musicMode !== 'silent' ? this.musicVolume * 0.45 : 0;

    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(sfxTarget, now, 0.02);
    this.musicGain.gain.setTargetAtTime(musicTarget, now, 0.05);
  }

  private readySfx(): AudioContext | null {
    if (this.disposed || this.muted || !this.sfxEnabled || this.sfxVolume <= 0) {
      return null;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) {
      return null;
    }
    return ctx;
  }

  private sweepOsc(
    startTime: number,
    duration: number,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    peakGain: number,
    targetGain: GainNode | null = this.sfxGain,
  ): void {
    if (!this.ctx || !targetGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(targetGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private filteredTone(
    startTime: number,
    duration: number,
    type: OscillatorType,
    freq: number,
    cutoffHz: number,
    peakGain: number,
    targetGain: GainNode | null = this.sfxGain,
  ): void {
    if (!this.ctx || !targetGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoffHz * 0.35), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(targetGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseBurst(
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    startFreq: number,
    q: number,
    peakGain: number,
    endFreq?: number,
    targetGain: GainNode | null = this.sfxGain,
  ): void {
    if (!this.ctx || !this.noiseBuffer || !targetGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), startTime);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.008, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(targetGain);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  private musicKick(time: number, peak: number): void {
    this.sweepOsc(time, 0.14, 'sine', 150, 42, peak, this.musicGain);
  }

  private musicSnare(time: number, peak: number): void {
    this.noiseBurst(time, 0.11, 'highpass', 1100, 1.0, peak, undefined, this.musicGain);
    this.sweepOsc(time, 0.06, 'triangle', 220, 110, peak * 0.45, this.musicGain);
  }

  private musicHat(time: number, peak: number): void {
    this.noiseBurst(time, 0.035, 'highpass', 6500, 1.0, peak, undefined, this.musicGain);
  }

  private musicBass(time: number, duration: number, freq: number, peak: number): void {
    this.filteredTone(time, duration, 'sawtooth', freq, 620, peak, this.musicGain);
  }

  private musicLead(
    time: number,
    duration: number,
    freq: number,
    peak: number,
    type: OscillatorType,
  ): void {
    this.filteredTone(time, duration, type, freq, 2200, peak, this.musicGain);
  }

  private musicPad(time: number, duration: number, freq: number, peak: number): void {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.value = 1100;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.09);
    gain.gain.setValueAtTime(peak * 0.85, Math.max(time + 0.1, time + duration - 0.14));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  }
}
