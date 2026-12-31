import { getCharacterDef } from '../data/characters';
import type {
  BossPhase,
  BossSnapshot,
  BossTelegraphLane,
  CharacterId,
  ClipName,
  LaneIndex,
  ObstacleKind,
} from '../types/game';

/** All four villain bosses supported by `BossController`. */
export const BOSS_IDS = [
  'green_goblin',
  'the_spot',
  'doc_ock',
  'spiderman_2099',
] as const;

export type BossId = (typeof BOSS_IDS)[number];

/** Lane spacing in meters matching `PhysicsController` and `CityBuilder`. */
export const BOSS_LANE_WIDTH = 2.6;

/** Shared comic impact words cycled during the rapid-tap flurry finisher. */
export const FLURRY_WORDS = ['POW!', 'WHAM!', 'THWACK!', 'KRAK!', 'BAM!'] as const;

/** Default slow-mo scalar requested during Spider-Sense counter windows. */
export const COUNTER_SLOWMO_SCALE = 0.35;

/** Timing constants (seconds) for the 3-phase boss lifecycle. */
const INTRO_DURATION_SEC = 2.0;
const APPROACH_DURATION_SEC = 1.05;
const STAGGER_DURATION_SEC = 1.1;
const FLURRY_DURATION_SEC = 2.6;
const DEFEATED_CLEAR_PROJECTILES_DIST = 0;

/** Total boss health bars (Phases 1 -> 2 -> 3, then flurry finisher). */
const TOTAL_BARS = 3;

export type BossProjectileKind =
  | 'pumpkin_bomb'
  | 'mega_pumpkin'
  | 'spot_portal_trap'
  | 'spot_orb'
  | 'singularity_orb'
  | 'tentacle_slam'
  | 'ac_debris'
  | 'reactor_core'
  | 'laser_web_sweep'
  | 'hardlight_beam'
  | 'claw_lunge'
  | 'hardlight_disc';

/**
 * Active boss projectile or lane hazard in player-relative coordinates.
 * `z > 0` is ahead of the player (`0` = player plane); reflected projectiles use negative `speedZ`
 * so `z` climbs back toward the boss.
 */
export interface BossProjectile {
  id: number;
  bossId: BossId;
  kind: BossProjectileKind;
  obstacleKind: ObstacleKind;
  lane: LaneIndex | 'all';
  x: number;
  y: number;
  z: number;
  /** Approach speed toward player in m/s (negative when reflected back at boss). */
  speedZ: number;
  width: number;
  height: number;
  depth: number;
  requiresJump: boolean;
  requiresSlide: boolean;
  counterable: boolean;
  reflected: boolean;
  resolved: boolean;
  color: string;
  secondaryColor: string;
  label: string;
  spawnTime: number;
  arcHeight: number;
  initialZ: number;
}

export interface BossWorldPosition {
  x: number;
  y: number;
  z: number;
}

export interface BossStartOptions {
  /** Additional seconds added to every counter window (e.g. Spider-Gwen's Tempo Sense perk). */
  counterWindowBonusSec?: number;
  /** Optional deterministic seed for reproducible attack/lane patterns in tests. */
  rngSeed?: number;
  /** Override flurry target tap count if desired. */
  flurryTargetTaps?: number;
}

export type BossEvent =
  | {
      type: 'boss_intro';
      bossId: BossId;
      name: string;
      shortName: string;
      tagline: string;
      accentColor: string;
      durationSec: number;
    }
  | {
      type: 'phase_change';
      bossId: BossId;
      phase: BossPhase;
      combatStage: 1 | 2 | 3;
      previousPhase: BossPhase;
    }
  | {
      type: 'telegraph';
      bossId: BossId;
      attackName: string;
      telegraphType: string;
      lane: BossTelegraphLane;
      durationSec: number;
      counterable: boolean;
    }
  | {
      type: 'projectile_spawn';
      bossId: BossId;
      projectile: BossProjectile;
    }
  | {
      type: 'projectile_reflected';
      bossId: BossId;
      projectileId: number;
      kind: BossProjectileKind;
    }
  | {
      type: 'projectile_dodged';
      bossId: BossId;
      projectileId: number;
      kind: BossProjectileKind;
      scoreBonus: number;
    }
  | {
      type: 'player_hit';
      bossId: BossId;
      projectileId: number;
      kind: BossProjectileKind;
      lane: LaneIndex | 'all';
      blockedByShield: boolean;
      damage: number;
      label: string;
    }
  | {
      type: 'counter_window_open';
      bossId: BossId;
      durationSec: number;
      projectileId: number;
      label: string;
    }
  | {
      type: 'counter_window_closed';
      bossId: BossId;
      succeeded: boolean;
    }
  | {
      type: 'counter_success';
      bossId: BossId;
      damage: number;
      scoreBonus: number;
      comboBonus: number;
      combatStage: 1 | 2 | 3;
      word: string;
      hpRemaining: number;
      maxHp: number;
    }
  | {
      type: 'boss_hit';
      bossId: BossId;
      damage: number;
      hpRemaining: number;
      maxHp: number;
      source: 'counter' | 'flurry' | 'external';
    }
  | {
      type: 'flurry_start';
      bossId: BossId;
      durationSec: number;
      targetTaps: number;
    }
  | {
      type: 'flurry_punch';
      bossId: BossId;
      tapIndex: number;
      targetTaps: number;
      word: string;
      bonusVials: number;
      bonusIso8: number;
      scoreBonus: number;
    }
  | {
      type: 'boss_defeated';
      bossId: BossId;
      name: string;
      unlockCharacterId: BossId;
      scoreBonus: number;
      bonusVials: number;
      bonusIso8: number;
      flurryTaps: number;
      perfectFlurry: boolean;
      countersLanded: number;
    }
  | {
      type: 'boss_portal_shift';
      bossId: BossId;
      fromLane: LaneIndex;
      toLane: LaneIndex;
    };

interface BossTuning {
  minDist: number;
  maxDist: number;
  baseY: number;
  hoverAmpY: number;
  baseProjectileSpeed: number;
  baseTelegraphSec: number;
  baseCooldownSec: number;
  baseCounterWindowSec: number;
  attacksBeforeCounter: number;
  counterKind: BossProjectileKind;
  counterObstacleKind: ObstacleKind;
  counterLabel: string;
  counterColor: string;
  counterSecondary: string;
  defeatScore: number;
  defeatVials: number;
  defeatIso8: number;
}

const BOSS_TUNING: Record<BossId, BossTuning> = {
  green_goblin: {
    minDist: 20,
    maxDist: 26,
    baseY: 2.8,
    hoverAmpY: 0.65,
    baseProjectileSpeed: 13.5,
    baseTelegraphSec: 1.05,
    baseCooldownSec: 1.35,
    baseCounterWindowSec: 2.15,
    attacksBeforeCounter: 2,
    counterKind: 'mega_pumpkin',
    counterObstacleKind: 'pumpkin_bomb',
    counterLabel: 'MEGA-PUMPKIN!',
    counterColor: '#59ff38',
    counterSecondary: '#ff7b00',
    defeatScore: 4000,
    defeatVials: 60,
    defeatIso8: 2,
  },
  the_spot: {
    minDist: 20,
    maxDist: 25,
    baseY: 1.1,
    hoverAmpY: 0.45,
    baseProjectileSpeed: 14.5,
    baseTelegraphSec: 1.0,
    baseCooldownSec: 1.3,
    baseCounterWindowSec: 2.05,
    attacksBeforeCounter: 2,
    counterKind: 'singularity_orb',
    counterObstacleKind: 'spot_portal',
    counterLabel: 'SINGULARITY!',
    counterColor: '#a46bff',
    counterSecondary: '#ffffff',
    defeatScore: 5000,
    defeatVials: 75,
    defeatIso8: 2,
  },
  doc_ock: {
    minDist: 17,
    maxDist: 23,
    baseY: 0.45,
    hoverAmpY: 0.14,
    baseProjectileSpeed: 15.0,
    baseTelegraphSec: 0.98,
    baseCooldownSec: 1.25,
    baseCounterWindowSec: 2.0,
    attacksBeforeCounter: 2,
    counterKind: 'reactor_core',
    counterObstacleKind: 'ac_unit',
    counterLabel: 'REACTOR CORE!',
    counterColor: '#ffae00',
    counterSecondary: '#00f0ff',
    defeatScore: 6200,
    defeatVials: 90,
    defeatIso8: 3,
  },
  spiderman_2099: {
    minDist: 17,
    maxDist: 23,
    baseY: 1.05,
    hoverAmpY: 0.4,
    baseProjectileSpeed: 16.0,
    baseTelegraphSec: 0.95,
    baseCooldownSec: 1.22,
    baseCounterWindowSec: 1.95,
    attacksBeforeCounter: 2,
    counterKind: 'hardlight_disc',
    counterObstacleKind: 'laser_web_wall',
    counterLabel: 'HARD-LIGHT DISC!',
    counterColor: '#ff2b4a',
    counterSecondary: '#2d7dff',
    defeatScore: 8000,
    defeatVials: 120,
    defeatIso8: 4,
  },
};

const ALL_LANES: readonly LaneIndex[] = [-1, 0, 1];

export function isBossId(id: CharacterId): id is BossId {
  return (BOSS_IDS as readonly string[]).includes(id);
}

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function laneToX(lane: LaneIndex | 'all'): number {
  return lane === 'all' ? 0 : lane * BOSS_LANE_WIDTH;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

interface PendingAttackSpec {
  attackName: string;
  telegraphType: string;
  telegraphLane: BossTelegraphLane;
  telegraphLanes: LaneIndex[];
  actionHint: string;
  counterable: boolean;
  spawn: () => BossProjectile[];
}

/**
 * Pure, deterministic, Node-testable controller for all 4 SpiderDash villain boss fights.
 * Zero Three.js or DOM imports so Vitest exercises every phase, counter, flurry, and unlock directly.
 */
export class BossController {
  private bossId: BossId | null = null;
  private levelScale = 1;
  private phase: BossPhase = 'intro';
  private combatStage: 1 | 2 | 3 = 1;
  private phaseTimer = 0;
  private elapsed = 0;

  private maxHp = 120;
  private hp = 120;
  private finisherThreshold = 12;
  private barDamage = 40;
  private countersLanded = 0;

  private counterWindowOpen = false;
  private counterWindowDuration = 1.8;
  private counterWindowLeft = 0;
  private counterWindowBonusSec = 0;
  private activeCounterProjectileId: number | null = null;

  private attackCooldown = 0;
  private attacksInStage = 0;
  private patternCursor = 0;
  private telegraphDuration = 0.65;
  private telegraphProgress = 0;
  private telegraphActive = false;
  private activeTelegraphType: string | undefined;
  private activeTelegraphLane: BossTelegraphLane | undefined;
  private activeTelegraphLanes: LaneIndex[] = [];
  private activeActionHint: string | undefined;
  private pendingAttack: PendingAttackSpec | null = null;
  private clipAttackTimer = 0;

  private flurryTimeLeft = 0;
  private flurryDuration = FLURRY_DURATION_SEC;
  private flurryTaps = 0;
  private flurryTargetTaps = 10;
  private flurryBonusVials = 0;
  private flurryBonusIso8 = 0;
  private flurryHpStart = 12;

  private worldPos: BossWorldPosition = { x: 0, y: 2.5, z: 30 };
  private bossLane: LaneIndex = 0;
  private spotShiftTimer = 2.0;

  private projectiles: BossProjectile[] = [];
  private nextProjectileId = 1;
  private pendingEvents: BossEvent[] = [];

  private rngState = 0x9e3779b9;

  /** Starts a fresh boss encounter with the specified villain ID and scaling factor. */
  startBoss(bossId: BossId, levelScale = 1, options: BossStartOptions = {}): BossSnapshot {
    const def = getCharacterDef(bossId);
    const profile = def.bossProfile;
    const tuning = BOSS_TUNING[bossId];

    this.bossId = bossId;
    this.levelScale = clamp(Number.isFinite(levelScale) ? levelScale : 1, 0.75, 2.5);
    this.counterWindowBonusSec = Math.max(0, options.counterWindowBonusSec ?? 0);
    this.rngState =
      options.rngSeed !== undefined
        ? options.rngSeed >>> 0
        : hashSeed(`${bossId}:${this.levelScale.toFixed(2)}`);

    const rawMaxHp = (profile?.maxHp ?? 120) * (1 + (this.levelScale - 1) * 0.35);
    this.maxHp = Math.max(90, Math.round(rawMaxHp));
    this.hp = this.maxHp;
    this.barDamage = Math.ceil(this.maxHp / TOTAL_BARS);
    this.finisherThreshold = Math.max(6, Math.round(this.maxHp * 0.08));

    this.phase = 'intro';
    this.combatStage = 1;
    this.phaseTimer = 0;
    this.elapsed = 0;
    this.countersLanded = 0;

    this.counterWindowOpen = false;
    this.counterWindowDuration = this.computeCounterWindowSec(tuning);
    this.counterWindowLeft = 0;
    this.activeCounterProjectileId = null;

    this.attackCooldown = 0.4;
    this.attacksInStage = 0;
    this.patternCursor = 0;
    this.telegraphDuration = tuning.baseTelegraphSec;
    this.telegraphProgress = 0;
    this.telegraphActive = false;
    this.activeTelegraphType = undefined;
    this.activeTelegraphLane = undefined;
    this.activeTelegraphLanes = [];
    this.activeActionHint = undefined;
    this.pendingAttack = null;
    this.clipAttackTimer = 0;

    this.flurryDuration = FLURRY_DURATION_SEC;
    this.flurryTimeLeft = 0;
    this.flurryTaps = 0;
    this.flurryTargetTaps = Math.max(
      6,
      options.flurryTargetTaps ?? profile?.flurryTarget ?? 10,
    );
    this.flurryBonusVials = 0;
    this.flurryBonusIso8 = 0;
    this.flurryHpStart = this.finisherThreshold;

    this.bossLane = 0;
    this.spotShiftTimer = 1.9;
    this.worldPos = { x: 0, y: tuning.baseY + 2.5, z: tuning.maxDist + 12 };

    this.projectiles = [];
    this.pendingEvents = [];

    this.pendingEvents.push({
      type: 'boss_intro',
      bossId,
      name: def.name,
      shortName: def.shortName,
      tagline: profile?.tagline ?? 'Showtime!',
      accentColor: def.accentColor,
      durationSec: INTRO_DURATION_SEC,
    });

    return this.getSnapshot()!;
  }

  /** Cancels any active boss encounter and clears projectiles and events. */
  abort(): void {
    this.bossId = null;
    this.phase = 'intro';
    this.counterWindowOpen = false;
    this.counterWindowLeft = 0;
    this.activeCounterProjectileId = null;
    this.pendingAttack = null;
    this.telegraphActive = false;
    this.activeTelegraphType = undefined;
    this.activeTelegraphLane = undefined;
    this.activeTelegraphLanes = [];
    this.activeActionHint = undefined;
    this.telegraphProgress = 0;
    this.projectiles = [];
    this.pendingEvents = [];
  }

  /** Immediately exits the opening intro sequence so combat engages right away. */
  skipIntro(): boolean {
    if (!this.bossId || this.phase !== 'intro') {
      return false;
    }
    const tuning = BOSS_TUNING[this.bossId];
    this.setPhase('approach');
    // Snap boss near active approach distance so it immediately enters combat framing.
    this.worldPos.z = Math.min(this.worldPos.z, tuning.maxDist + 2.5);
    this.worldPos.y = Math.min(this.worldPos.y, tuning.baseY + 0.7);
    return true;
  }

  /** Returns true while a boss encounter is active (including `defeated` until aborted). */
  isActive(): boolean {
    return this.bossId !== null;
  }

  /**
   * Advances the boss lifecycle, projectiles, motion, and collision resolution.
   * Call with unscaled frame delta (`dt <= 0.1` recommended) so comic timers feel crisp
   * even while `getTimeScale()` slows the surrounding world to `0.35x`.
   */
  update(
    rawDt: number,
    playerLane: LaneIndex,
    playerJumping: boolean,
    playerSliding: boolean,
    playerShieldActive: boolean,
  ): BossEvent[] {
    if (!this.bossId) {
      return [];
    }
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, 0.1);
    if (dt <= 0) {
      return [];
    }

    const tuning = BOSS_TUNING[this.bossId];
    this.elapsed += dt;
    this.phaseTimer += dt;
    if (this.clipAttackTimer > 0) {
      this.clipAttackTimer = Math.max(0, this.clipAttackTimer - dt);
    }

    this.updateWorldPosition(dt, tuning);
    this.updateProjectiles(dt, playerLane, playerJumping, playerSliding, playerShieldActive);

    switch (this.phase) {
      case 'intro': {
        if (this.phaseTimer >= INTRO_DURATION_SEC) {
          this.setPhase('approach');
        }
        break;
      }

      case 'approach': {
        if (this.phaseTimer >= APPROACH_DURATION_SEC) {
          this.attackCooldown = 0.55;
          this.setPhase('attack');
        }
        break;
      }

      case 'attack': {
        if (this.telegraphActive && this.pendingAttack) {
          this.telegraphProgress = clamp(
            this.telegraphProgress + dt / Math.max(0.15, this.telegraphDuration),
            0,
            1,
          );
          if (this.telegraphProgress >= 1) {
            this.firePendingAttack(tuning);
          }
        } else {
          this.attackCooldown = Math.max(0, this.attackCooldown - dt);
          const waveClear = this.projectiles.every((p) => p.reflected || p.z < 5);
          if (this.attackCooldown <= 0 && waveClear) {
            if (this.shouldLaunchCounterable(tuning)) {
              this.beginCounterableTelegraph(playerLane, tuning);
            } else {
              this.beginNormalTelegraph(playerLane, tuning);
            }
          }
        }
        break;
      }

      case 'vulnerable': {
        this.counterWindowLeft = Math.max(0, this.counterWindowLeft - dt);
        this.telegraphProgress = clamp(
          1 - this.counterWindowLeft / Math.max(0.1, this.counterWindowDuration),
          0,
          1,
        );
        if (this.counterWindowLeft <= 0) {
          this.closeCounterWindow(false);
          if (this.bossId) {
            this.attacksInStage = 0;
            this.attackCooldown = tuning.baseCooldownSec * 0.8;
            this.setPhase('attack');
          }
        }
        break;
      }

      case 'stagger': {
        if (this.phaseTimer >= STAGGER_DURATION_SEC) {
          this.attacksInStage = 0;
          this.attackCooldown = Math.max(0.75, tuning.baseCooldownSec * 0.8);
          this.setPhase('attack');
        }
        break;
      }

      case 'flurry': {
        this.flurryTimeLeft = Math.max(0, this.flurryTimeLeft - dt);
        if (this.flurryTimeLeft <= 0) {
          this.finishBossDefeat(false);
        }
        break;
      }

      case 'defeated': {
        // Boss stays defeated until GameLoop aborts/transitions to victory.
        break;
      }
    }

    return this.getPendingEvents();
  }

  /**
   * Attempts a Spider-Sense web-counter while `counterWindowOpen` is active.
   * Reflects the glowing counterable projectile back into the boss, deals 1 full bar
   * of damage, awards `+1500` score and `+3` combo, and triggers `stagger` (or `flurry`
   * after the 3rd counter).
   */
  tryCounter(): boolean {
    if (!this.bossId || this.phase !== 'vulnerable' || !this.counterWindowOpen) {
      return false;
    }

    const reflectedId = this.activeCounterProjectileId;
    if (reflectedId !== null) {
      const proj = this.projectiles.find((p) => p.id === reflectedId);
      if (proj) {
        proj.reflected = true;
        proj.resolved = false;
        proj.speedZ = -52;
        proj.y = Math.max(1.2, proj.y);
        this.pendingEvents.push({
          type: 'projectile_reflected',
          bossId: this.bossId,
          projectileId: proj.id,
          kind: proj.kind,
        });
      }
    }

    this.closeCounterWindow(true);
    this.countersLanded += 1;

    const triggerFinisher = this.countersLanded >= TOTAL_BARS || this.hp - this.barDamage <= this.finisherThreshold;
    const damageApplied = triggerFinisher
      ? Math.max(1, this.hp - this.finisherThreshold)
      : Math.min(this.barDamage, Math.max(1, this.hp - this.finisherThreshold));

    this.hp = triggerFinisher ? this.finisherThreshold : Math.max(this.finisherThreshold, this.hp - damageApplied);

    const nextStage = clamp(this.countersLanded + 1, 1, TOTAL_BARS) as 1 | 2 | 3;
    if (!triggerFinisher) {
      this.combatStage = nextStage;
    } else {
      this.combatStage = 3;
    }

    this.pendingEvents.push({
      type: 'boss_hit',
      bossId: this.bossId,
      damage: damageApplied,
      hpRemaining: this.hp,
      maxHp: this.maxHp,
      source: 'counter',
    });

    this.pendingEvents.push({
      type: 'counter_success',
      bossId: this.bossId,
      damage: damageApplied,
      scoreBonus: 1500,
      comboBonus: 3,
      combatStage: this.combatStage,
      word: 'COUNTER!',
      hpRemaining: this.hp,
      maxHp: this.maxHp,
    });

    // Clear other active hostile projectiles so the stagger / close-up reads cleanly.
    this.projectiles = this.projectiles.filter((p) => p.reflected);
    this.clearTelegraph();

    if (triggerFinisher) {
      this.enterFlurry();
    } else {
      this.setPhase('stagger');
    }
    return true;
  }

  /**
   * Registers one tap/punch during the rapid-tap comic `flurry` finisher.
   * Returns true if the tap landed during `flurry`.
   */
  registerFlurryTap(): boolean {
    if (!this.bossId || this.phase !== 'flurry') {
      return false;
    }

    this.flurryTaps += 1;
    const word = FLURRY_WORDS[(this.flurryTaps - 1) % FLURRY_WORDS.length];
    const bonusVials = 2;
    const bonusIso8 = this.flurryTaps === this.flurryTargetTaps ? 1 : 0;
    const scoreBonus = 250;

    this.flurryBonusVials += bonusVials;
    this.flurryBonusIso8 += bonusIso8;

    const progress = clamp(this.flurryTaps / this.flurryTargetTaps, 0, 1);
    this.hp = Math.max(1, Math.round(this.flurryHpStart * (1 - progress * 0.9)));

    this.pendingEvents.push({
      type: 'boss_hit',
      bossId: this.bossId,
      damage: Math.max(1, Math.round(this.flurryHpStart / this.flurryTargetTaps)),
      hpRemaining: this.hp,
      maxHp: this.maxHp,
      source: 'flurry',
    });

    this.pendingEvents.push({
      type: 'flurry_punch',
      bossId: this.bossId,
      tapIndex: this.flurryTaps,
      targetTaps: this.flurryTargetTaps,
      word,
      bonusVials,
      bonusIso8,
      scoreBonus,
    });

    if (this.flurryTaps >= this.flurryTargetTaps) {
      this.finishBossDefeat(true);
    }
    return true;
  }

  /**
   * External damage helper (useful for debug hooks or special gauntlet bursts).
   * Crossing into the finisher threshold automatically enters `flurry`.
   */
  applyDamage(amount: number): void {
    if (!this.bossId || this.phase === 'defeated' || amount <= 0) {
      return;
    }
    const cleanDamage = Math.round(amount);

    if (this.phase === 'flurry') {
      this.finishBossDefeat(true);
      return;
    }

    const nextHp = this.hp - cleanDamage;
    if (nextHp <= this.finisherThreshold) {
      const dealt = Math.max(0, this.hp - this.finisherThreshold);
      this.hp = this.finisherThreshold;
      this.combatStage = 3;
      this.countersLanded = Math.max(this.countersLanded, TOTAL_BARS - 1);
      if (this.counterWindowOpen) {
        this.closeCounterWindow(false);
      }
      this.clearTelegraph();
      this.projectiles = [];
      this.pendingEvents.push({
        type: 'boss_hit',
        bossId: this.bossId,
        damage: dealt,
        hpRemaining: this.hp,
        maxHp: this.maxHp,
        source: 'external',
      });
      this.enterFlurry();
      return;
    }

    this.hp = nextHp;
    const barsLeft = Math.ceil((this.hp / this.maxHp) * TOTAL_BARS);
    this.combatStage = clamp(TOTAL_BARS - barsLeft + 1, 1, TOTAL_BARS) as 1 | 2 | 3;
    this.pendingEvents.push({
      type: 'boss_hit',
      bossId: this.bossId,
      damage: cleanDamage,
      hpRemaining: this.hp,
      maxHp: this.maxHp,
      source: 'external',
    });
  }

  /** Immediately jumps into the dramatic rapid-tap flurry finisher (used by debug hooks). */
  triggerFlurry(): boolean {
    if (!this.bossId || this.phase === 'defeated') {
      return false;
    }
    if (this.phase === 'flurry') {
      return true;
    }
    if (this.counterWindowOpen) {
      this.closeCounterWindow(false);
    }
    this.clearTelegraph();
    this.projectiles = [];
    this.hp = Math.min(this.hp, this.finisherThreshold);
    this.combatStage = 3;
    this.enterFlurry();
    return true;
  }

  /** Returns the HUD-facing boss snapshot, or `null` when no boss is active. */
  getSnapshot(): BossSnapshot | null {
    if (!this.bossId) {
      return null;
    }
    const def = getCharacterDef(this.bossId);
    const currentBar =
      this.phase === 'defeated'
        ? 0
        : (clamp(Math.ceil((this.hp / this.maxHp) * TOTAL_BARS), 1, TOTAL_BARS) as number);

    const dangerSet = new Set<LaneIndex>();
    if (this.telegraphActive) {
      for (const lane of this.activeTelegraphLanes) {
        dangerSet.add(lane);
      }
    }
    let incomingOverhead = this.telegraphActive && this.activeTelegraphLane === 'overhead';
    for (const proj of this.projectiles) {
      if (proj.reflected || proj.resolved || proj.z <= -0.5) {
        continue;
      }
      if (proj.requiresSlide && proj.lane === 'all') {
        incomingOverhead = true;
      }
      if (!proj.counterable) {
        if (proj.lane === 'all') {
          dangerSet.add(-1);
          dangerSet.add(0);
          dangerSet.add(1);
        } else {
          dangerSet.add(proj.lane);
        }
      }
    }
    const activeDangerLanes = Array.from(dangerSet).sort((a, b) => a - b) as LaneIndex[];
    const telegraphActionHint = this.counterWindowOpen
      ? 'TAP / SPACE TO COUNTER!'
      : incomingOverhead
        ? 'SLIDE UNDER!'
        : this.activeActionHint ?? (activeDangerLanes.length > 0 ? 'DODGE TO SAFE LANE!' : undefined);

    return {
      characterId: this.bossId,
      name: def.name,
      shortName: def.shortName,
      phase: this.phase,
      hp: this.hp,
      maxHp: this.maxHp,
      maxBars: TOTAL_BARS,
      currentBar,
      telegraphType: this.activeTelegraphType,
      telegraphLane: this.activeTelegraphLane,
      telegraphLanes: this.activeTelegraphLanes.length > 0 ? [...this.activeTelegraphLanes] : undefined,
      activeDangerLanes,
      telegraphActionHint,
      incomingOverhead,
      telegraphProgress: Number(this.telegraphProgress.toFixed(3)),
      attackCooldown: Number(this.attackCooldown.toFixed(3)),
      counterWindowOpen: this.counterWindowOpen,
      flurryTimeLeft: Number(this.flurryTimeLeft.toFixed(3)),
      flurryDuration: this.flurryDuration,
      flurryTaps: this.flurryTaps,
      flurryTargetTaps: this.flurryTargetTaps,
      distanceFromPlayer: Number(this.worldPos.z.toFixed(2)),
      isDefeated: this.phase === 'defeated',
      accentColor: def.accentColor,
      tagline: def.bossProfile?.tagline,
    };
  }

  /**
   * Returns the world slow-motion time scale requested by Spider-Sense (`0.35` during
   * counter windows, `0.45` during flurry close-up, `1.0` otherwise).
   */
  getTimeScale(): number {
    if (!this.bossId) {
      return 1;
    }
    if (this.phase === 'vulnerable' && this.counterWindowOpen) {
      return COUNTER_SLOWMO_SCALE;
    }
    if (this.phase === 'flurry') {
      return 0.45;
    }
    return 1;
  }

  /** Returns the boss's current world position relative to the player origin. */
  getWorldPosition(): BossWorldPosition {
    return {
      x: Number(this.worldPos.x.toFixed(3)),
      y: Number(this.worldPos.y.toFixed(3)),
      z: Number(this.worldPos.z.toFixed(3)),
    };
  }

  /** Returns the canonical GLB AnimationClip name best matching the boss's current state. */
  getPreferredClip(): ClipName {
    if (!this.bossId) {
      return 'idle';
    }
    switch (this.phase) {
      case 'intro':
      case 'approach':
        return 'boss_hover';
      case 'attack':
        return this.telegraphActive || this.clipAttackTimer > 0 ? 'boss_attack' : 'boss_hover';
      case 'vulnerable':
        return this.clipAttackTimer > 0 ? 'boss_attack' : 'boss_hover';
      case 'stagger':
      case 'flurry':
        return 'boss_stagger';
      case 'defeated':
        return 'ko';
    }
  }

  /** Drains and returns all pending boss events generated since the last call. */
  getPendingEvents(): BossEvent[] {
    if (this.pendingEvents.length === 0) {
      return [];
    }
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  /** Returns shallow copies of all currently active projectiles for rendering and collision checks. */
  getActiveProjectiles(): BossProjectile[] {
    return this.projectiles.map((p) => ({ ...p }));
  }

  private setPhase(nextPhase: BossPhase): void {
    if (!this.bossId || this.phase === nextPhase) {
      return;
    }
    const previousPhase = this.phase;
    this.phase = nextPhase;
    this.phaseTimer = 0;
    this.pendingEvents.push({
      type: 'phase_change',
      bossId: this.bossId,
      phase: nextPhase,
      combatStage: this.combatStage,
      previousPhase,
    });
  }

  private clearTelegraph(): void {
    this.telegraphActive = false;
    this.telegraphProgress = 0;
    this.activeTelegraphType = undefined;
    this.activeTelegraphLane = undefined;
    this.activeTelegraphLanes = [];
    this.activeActionHint = undefined;
    this.pendingAttack = null;
  }

  private enterFlurry(): void {
    if (!this.bossId) {
      return;
    }
    this.flurryDuration = FLURRY_DURATION_SEC;
    this.flurryTimeLeft = FLURRY_DURATION_SEC;
    this.flurryTaps = 0;
    this.flurryBonusVials = 0;
    this.flurryBonusIso8 = 0;
    this.flurryHpStart = Math.max(1, this.hp);
    this.setPhase('flurry');
    this.pendingEvents.push({
      type: 'flurry_start',
      bossId: this.bossId,
      durationSec: this.flurryDuration,
      targetTaps: this.flurryTargetTaps,
    });
  }

  private finishBossDefeat(perfectFlurry: boolean): void {
    if (!this.bossId || this.phase === 'defeated') {
      return;
    }
    const tuning = BOSS_TUNING[this.bossId];
    const def = getCharacterDef(this.bossId);
    this.hp = 0;
    this.flurryTimeLeft = 0;
    this.counterWindowOpen = false;
    this.counterWindowLeft = 0;
    this.activeCounterProjectileId = null;
    this.clearTelegraph();
    this.projectiles = [];
    this.setPhase('defeated');

    const bonusVials = tuning.defeatVials + this.flurryBonusVials + (perfectFlurry ? 25 : 0);
    const bonusIso8 = tuning.defeatIso8 + this.flurryBonusIso8 + (perfectFlurry ? 1 : 0);
    const scoreBonus = tuning.defeatScore + (perfectFlurry ? 1500 : 0);

    this.pendingEvents.push({
      type: 'boss_defeated',
      bossId: this.bossId,
      name: def.name,
      unlockCharacterId: this.bossId,
      scoreBonus,
      bonusVials,
      bonusIso8,
      flurryTaps: this.flurryTaps,
      perfectFlurry,
      countersLanded: this.countersLanded,
    });
  }

  private closeCounterWindow(succeeded: boolean): void {
    if (!this.bossId) {
      return;
    }
    const wasOpen = this.counterWindowOpen;
    this.counterWindowOpen = false;
    this.counterWindowLeft = 0;
    this.activeCounterProjectileId = null;
    if (wasOpen) {
      this.pendingEvents.push({
        type: 'counter_window_closed',
        bossId: this.bossId,
        succeeded,
      });
    }
  }

  private computeCounterWindowSec(tuning: BossTuning): number {
    const scalePenalty = (this.levelScale - 1) * 0.08;
    const stagePenalty = (this.combatStage - 1) * 0.06;
    return Math.max(1.55, tuning.baseCounterWindowSec - scalePenalty - stagePenalty + this.counterWindowBonusSec);
  }

  private computeProjectileSpeed(tuning: BossTuning, multiplier = 1): number {
    const stageBoost = 1 + (this.combatStage - 1) * 0.06;
    const levelBoost = 1 + Math.min(0.18, (this.levelScale - 1) * 0.08);
    return tuning.baseProjectileSpeed * stageBoost * levelBoost * multiplier;
  }

  private shouldLaunchCounterable(tuning: BossTuning): boolean {
    const needed = Math.max(1, tuning.attacksBeforeCounter - (this.combatStage === 3 ? 1 : 0));
    return this.attacksInStage >= needed;
  }

  private beginNormalTelegraph(playerLane: LaneIndex, tuning: BossTuning): void {
    if (!this.bossId) {
      return;
    }
    const spec = this.buildAttackSpec(this.bossId, playerLane, tuning);
    const stageSpeedup = 1 - (this.combatStage - 1) * 0.06;
    this.telegraphDuration = Math.max(0.76, tuning.baseTelegraphSec * stageSpeedup);
    this.telegraphProgress = 0;
    this.telegraphActive = true;
    this.activeTelegraphType = spec.telegraphType;
    this.activeTelegraphLane = spec.telegraphLane;
    this.activeTelegraphLanes = [...spec.telegraphLanes];
    this.activeActionHint = spec.actionHint;
    this.pendingAttack = spec;
    this.clipAttackTimer = this.telegraphDuration + 0.35;

    this.pendingEvents.push({
      type: 'telegraph',
      bossId: this.bossId,
      attackName: spec.attackName,
      telegraphType: spec.telegraphType,
      lane: spec.telegraphLane,
      durationSec: this.telegraphDuration,
      counterable: false,
    });
  }

  private beginCounterableTelegraph(playerLane: LaneIndex, tuning: BossTuning): void {
    if (!this.bossId) {
      return;
    }
    const bossId = this.bossId;
    const targetLane = playerLane;
    const duration = Math.max(0.75, tuning.baseTelegraphSec * 0.85);

    this.telegraphDuration = duration;
    this.telegraphProgress = 0;
    this.telegraphActive = true;
    this.activeTelegraphType = tuning.counterKind;
    this.activeTelegraphLane = targetLane;
    this.activeTelegraphLanes = [targetLane];
    this.activeActionHint = 'TAP / SPACE TO COUNTER!';
    this.clipAttackTimer = duration + 0.4;

    this.pendingAttack = {
      attackName: tuning.counterLabel,
      telegraphType: tuning.counterKind,
      telegraphLane: targetLane,
      telegraphLanes: [targetLane],
      actionHint: 'TAP / SPACE TO COUNTER!',
      counterable: true,
      spawn: () => {
        const windowSec = this.computeCounterWindowSec(tuning);
        const startZ = Math.max(18, this.worldPos.z - 1.0);
        const glideSpeed = Math.max(5.5, (startZ - 2.6) / Math.max(1.2, windowSec));
        return [
          this.createProjectile({
            bossId,
            kind: tuning.counterKind,
            obstacleKind: tuning.counterObstacleKind,
            lane: targetLane,
            y: 1.45,
            z: startZ,
            speedZ: glideSpeed,
            width: 1.5,
            height: 1.5,
            depth: 1.5,
            requiresJump: false,
            requiresSlide: false,
            counterable: true,
            color: tuning.counterColor,
            secondaryColor: tuning.counterSecondary,
            label: tuning.counterLabel,
            arcHeight: bossId === 'green_goblin' ? 1.5 : 0.4,
          }),
        ];
      },
    };

    this.pendingEvents.push({
      type: 'telegraph',
      bossId,
      attackName: tuning.counterLabel,
      telegraphType: tuning.counterKind,
      lane: targetLane,
      durationSec: duration,
      counterable: true,
    });
  }

  private firePendingAttack(tuning: BossTuning): void {
    if (!this.bossId || !this.pendingAttack) {
      return;
    }
    const spec = this.pendingAttack;
    this.pendingAttack = null;
    this.telegraphActive = false;
    this.telegraphProgress = 0;
    this.clipAttackTimer = 0.42;

    const spawned = spec.spawn();
    for (const proj of spawned) {
      this.projectiles.push(proj);
      this.pendingEvents.push({
        type: 'projectile_spawn',
        bossId: this.bossId,
        projectile: { ...proj },
      });
    }

    if (spec.counterable && spawned.length > 0) {
      const counterProj = spawned[0];
      this.counterWindowDuration = this.computeCounterWindowSec(tuning);
      this.counterWindowLeft = this.counterWindowDuration;
      this.counterWindowOpen = true;
      this.activeCounterProjectileId = counterProj.id;
      this.activeTelegraphType = tuning.counterKind;
      this.activeTelegraphLane = counterProj.lane;
      this.activeTelegraphLanes = counterProj.lane === 'all' ? [-1, 0, 1] : [counterProj.lane];
      this.activeActionHint = 'TAP / SPACE TO COUNTER!';
      this.setPhase('vulnerable');
      this.pendingEvents.push({
        type: 'counter_window_open',
        bossId: this.bossId,
        durationSec: this.counterWindowDuration,
        projectileId: counterProj.id,
        label: tuning.counterLabel,
      });
      return;
    }

    this.attacksInStage += 1;
    this.activeTelegraphType = undefined;
    this.activeTelegraphLane = undefined;
    this.activeTelegraphLanes = [];
    this.activeActionHint = undefined;
    const stageCooldownScale = Math.max(0.75, 1 - (this.combatStage - 1) * 0.08);
    this.attackCooldown = tuning.baseCooldownSec * stageCooldownScale;
  }

  private buildAttackSpec(
    bossId: BossId,
    playerLane: LaneIndex,
    tuning: BossTuning,
  ): PendingAttackSpec {
    const idx = this.patternCursor;
    this.patternCursor += 1;
    const baseSpeed = this.computeProjectileSpeed(tuning);
    const startZ = Math.max(18, this.worldPos.z - 0.8);

    switch (bossId) {
      case 'green_goblin': {
        if (idx % 2 === 0) {
          // Sweeping pumpkin bomb lane volley (2 lanes, 1 safe lane)
          const safeLane = ALL_LANES[(idx + this.nextInt(3)) % 3];
          const lanes = ALL_LANES.filter((l) => l !== safeLane);
          return {
            attackName: 'PUMPKIN VOLLEY',
            telegraphType: 'pumpkin_bomb',
            telegraphLane: lanes[0],
            telegraphLanes: lanes,
            actionHint: 'DODGE TO SAFE LANE!',
            counterable: false,
            spawn: () =>
              lanes.map((lane, i) =>
                this.createProjectile({
                  bossId,
                  kind: 'pumpkin_bomb',
                  obstacleKind: 'pumpkin_bomb',
                  lane,
                  y: 0.75,
                  z: startZ + i * 2.6,
                  speedZ: baseSpeed,
                  width: 1.15,
                  height: 1.15,
                  depth: 1.15,
                  requiresJump: true,
                  requiresSlide: false,
                  counterable: false,
                  color: '#ff7b00',
                  secondaryColor: '#59ff38',
                  label: 'PUMPKIN BOMB',
                  arcHeight: 1.75,
                }),
              ),
          };
        }
        // Twin side bomb spread leaving one clear lane
        const twinLanes: LaneIndex[] =
          playerLane === 0 ? [-1, 1] : playerLane === -1 ? [-1, 0] : [0, 1];
        return {
          attackName: 'TWIN SPREAD',
          telegraphType: 'pumpkin_bomb',
          telegraphLane: twinLanes[0],
          telegraphLanes: twinLanes,
          actionHint: 'DODGE TO SAFE LANE!',
          counterable: false,
          spawn: () =>
            twinLanes.map((lane) =>
              this.createProjectile({
                bossId,
                kind: 'pumpkin_bomb',
                obstacleKind: 'pumpkin_bomb',
                lane,
                y: 0.85,
                z: startZ,
                speedZ: baseSpeed * 1.02,
                width: 1.2,
                height: 1.2,
                depth: 1.2,
                requiresJump: true,
                requiresSlide: false,
                counterable: false,
                color: '#59ff38',
                secondaryColor: '#8d2eff',
                label: 'PUMPKIN BOMB',
                arcHeight: 1.55,
              }),
            ),
        };
      }

      case 'the_spot': {
        if (idx % 2 === 0) {
          // Floor portal traps
          const lanes = this.pickTwoLanes(playerLane);
          return {
            attackName: 'PORTAL TRAP',
            telegraphType: 'spot_portal_trap',
            telegraphLane: lanes[0],
            telegraphLanes: lanes,
            actionHint: 'JUMP OR DODGE!',
            counterable: false,
            spawn: () =>
              lanes.map((lane, i) =>
                this.createProjectile({
                  bossId,
                  kind: 'spot_portal_trap',
                  obstacleKind: 'spot_portal',
                  lane,
                  y: 0.12,
                  z: startZ + i * 2.4,
                  speedZ: baseSpeed * 0.94,
                  width: 1.7,
                  height: 0.35,
                  depth: 1.8,
                  requiresJump: true,
                  requiresSlide: false,
                  counterable: false,
                  color: '#161124',
                  secondaryColor: '#ffffff',
                  label: 'PORTAL TRAP',
                  arcHeight: 0,
                }),
              ),
          };
        }
        // Staggered 2-lane void orb pair leaving 1 safe lane (and jumpable too!)
        const lanes = this.pickTwoLanes(playerLane);
        return {
          attackName: 'VOID ORB SALVO',
          telegraphType: 'spot_orb',
          telegraphLane: lanes[0],
          telegraphLanes: lanes,
          actionHint: 'JUMP OR DODGE!',
          counterable: false,
          spawn: () =>
            lanes.map((lane, i) =>
              this.createProjectile({
                bossId,
                kind: 'spot_orb',
                obstacleKind: 'spot_portal',
                lane,
                y: 1.25,
                z: startZ + i * 5.2,
                speedZ: baseSpeed * 1.03,
                width: 1.1,
                height: 1.1,
                depth: 1.1,
                requiresJump: true,
                requiresSlide: false,
                counterable: false,
                color: '#7d4dff',
                secondaryColor: '#ffffff',
                label: 'VOID ORB',
                arcHeight: 0.45,
              }),
            ),
        };
      }

      case 'doc_ock': {
        if (idx % 2 === 0) {
          // Sweeping lateral tentacle lane slams
          const lanes = this.pickTwoLanes(playerLane);
          return {
            attackName: 'TENTACLE SLAM',
            telegraphType: 'tentacle_slam',
            telegraphLane: lanes[0],
            telegraphLanes: lanes,
            actionHint: 'JUMP OR DODGE!',
            counterable: false,
            spawn: () =>
              lanes.map((lane, i) =>
                this.createProjectile({
                  bossId,
                  kind: 'tentacle_slam',
                  obstacleKind: 'tentacle_slam',
                  lane,
                  y: 0.65,
                  z: startZ + i * 2.0,
                  speedZ: baseSpeed * 1.0,
                  width: 1.85,
                  height: 1.25,
                  depth: 1.6,
                  requiresJump: true,
                  requiresSlide: false,
                  counterable: false,
                  color: '#ffae00',
                  secondaryColor: '#1e6e50',
                  label: 'TENTACLE SLAM',
                  arcHeight: 0.25,
                }),
              ),
          };
        }
        // Thrown rooftop AC / debris chunks
        const lanes = this.pickTwoLanes(playerLane);
        return {
          attackName: 'DEBRIS HURL',
          telegraphType: 'ac_debris',
          telegraphLane: lanes[0],
          telegraphLanes: lanes,
          actionHint: 'JUMP OR DODGE!',
          counterable: false,
          spawn: () =>
            lanes.map((lane, i) =>
              this.createProjectile({
                bossId,
                kind: 'ac_debris',
                obstacleKind: 'ac_unit',
                lane,
                y: 1.0,
                z: startZ + i * 3.8,
                speedZ: baseSpeed * 1.02,
                width: 1.5,
                height: 1.35,
                depth: 1.4,
                requiresJump: true,
                requiresSlide: false,
                counterable: false,
                color: '#7a8499',
                secondaryColor: '#ffae00',
                label: 'ROOFTOP DEBRIS',
                arcHeight: 1.45,
              }),
            ),
        };
      }

      case 'spiderman_2099': {
        const sub = idx % 3;
        if (sub === 0) {
          // Razor crimson laser-web lane sweep
          const lanes = this.pickTwoLanes(playerLane);
          return {
            attackName: 'LASER-WEB SWEEP',
            telegraphType: 'laser_web_sweep',
            telegraphLane: lanes[0],
            telegraphLanes: lanes,
            actionHint: 'DODGE TO SAFE LANE!',
            counterable: false,
            spawn: () =>
              lanes.map((lane, i) =>
                this.createProjectile({
                  bossId,
                  kind: 'laser_web_sweep',
                  obstacleKind: 'laser_web_wall',
                  lane,
                  y: 1.25,
                  z: startZ + i * 3.0,
                  speedZ: baseSpeed * 1.06,
                  width: 1.9,
                  height: 2.2,
                  depth: 0.7,
                  requiresJump: false,
                  requiresSlide: false,
                  counterable: false,
                  color: '#ff2b4a',
                  secondaryColor: '#1c5bff',
                  label: 'LASER WEB',
                  arcHeight: 0,
                }),
              ),
          };
        }
        if (sub === 1) {
          // Overhead hard-light beam across all lanes -> SLIDE!
          return {
            attackName: 'HARD-LIGHT BEAM',
            telegraphType: 'hardlight_beam',
            telegraphLane: 'overhead',
            telegraphLanes: [-1, 0, 1],
            actionHint: 'SLIDE UNDER!',
            counterable: false,
            spawn: () => [
              this.createProjectile({
                bossId,
                kind: 'hardlight_beam',
                obstacleKind: 'laser_beam',
                lane: 'all',
                y: 1.55,
                z: startZ,
                speedZ: baseSpeed * 0.98,
                width: BOSS_LANE_WIDTH * 3.2,
                height: 0.9,
                depth: 0.9,
                requiresJump: false,
                requiresSlide: true,
                counterable: false,
                color: '#ff2b4a',
                secondaryColor: '#00f0ff',
                label: 'SLIDE!',
                arcHeight: 0,
              }),
            ],
          };
        }
        // Diving claw lunge along player's current lane
        return {
          attackName: 'CLAW LUNGE',
          telegraphType: 'claw_lunge',
          telegraphLane: playerLane,
          telegraphLanes: [playerLane],
          actionHint: 'DODGE SIDEWAYS!',
          counterable: false,
          spawn: () => [
            this.createProjectile({
              bossId,
              kind: 'claw_lunge',
              obstacleKind: 'laser_web_wall',
              lane: playerLane,
              y: 1.2,
              z: startZ,
              speedZ: baseSpeed * 1.08,
              width: 1.55,
              height: 1.85,
              depth: 1.4,
              requiresJump: false,
              requiresSlide: false,
              counterable: false,
              color: '#ff2b4a',
              secondaryColor: '#ffffff',
              label: 'TALON LUNGE!',
              arcHeight: 0.55,
            }),
          ],
        };
      }
    }
  }

  private pickTwoLanes(priorityLane: LaneIndex): [LaneIndex, LaneIndex] {
    const others = ALL_LANES.filter((l) => l !== priorityLane);
    const second = others[this.nextInt(others.length)];
    return [priorityLane, second];
  }

  private createProjectile(
    init: Omit<BossProjectile, 'id' | 'x' | 'reflected' | 'resolved' | 'spawnTime' | 'initialZ'>,
  ): BossProjectile {
    const id = this.nextProjectileId;
    this.nextProjectileId += 1;
    return {
      ...init,
      id,
      x: laneToX(init.lane),
      reflected: false,
      resolved: false,
      spawnTime: this.elapsed,
      initialZ: init.z,
    };
  }

  private updateProjectiles(
    dt: number,
    playerLane: LaneIndex,
    playerJumping: boolean,
    playerSliding: boolean,
    playerShieldActive: boolean,
  ): void {
    if (!this.bossId) {
      return;
    }

    const keep: BossProjectile[] = [];
    for (const proj of this.projectiles) {
      if (proj.reflected) {
        // `speedZ` is negative when reflected, so subtracting advances +Z back toward the boss.
        proj.z -= proj.speedZ * dt;
        proj.y = lerp(1.3, this.worldPos.y + 1.0, proj.z / Math.max(1, this.worldPos.z));
        if (proj.z < this.worldPos.z) {
          keep.push(proj);
        }
        continue;
      }

      const prevZ = proj.z;
      proj.z -= proj.speedZ * dt;

      // Parabolic arc for thrown/lobbed projectiles.
      if (proj.arcHeight > 0 && proj.initialZ > 0) {
        const u = clamp(1 - proj.z / proj.initialZ, 0, 1);
        const targetY = proj.requiresJump ? 0.65 : proj.counterable ? 1.45 : 1.05;
        proj.y = targetY + Math.sin(u * Math.PI) * proj.arcHeight;
      }

      if (!proj.resolved && prevZ >= -0.45 && proj.z <= 0.55) {
        const laneHit = proj.lane === 'all' || proj.lane === playerLane;
        let dodgedByVertical = false;
        if (proj.requiresSlide && playerSliding) {
          dodgedByVertical = true;
        } else if (proj.requiresJump && playerJumping) {
          dodgedByVertical = true;
        }

        if (laneHit && !dodgedByVertical) {
          proj.resolved = true;
          this.pendingEvents.push({
            type: 'player_hit',
            bossId: this.bossId,
            projectileId: proj.id,
            kind: proj.kind,
            lane: proj.lane,
            blockedByShield: playerShieldActive,
            damage: playerShieldActive ? 0 : 1,
            label: proj.label,
          });
          if (proj.counterable && this.counterWindowOpen && proj.id === this.activeCounterProjectileId) {
            this.closeCounterWindow(false);
            this.attacksInStage = 0;
            this.attackCooldown = BOSS_TUNING[this.bossId].baseCooldownSec * 0.8;
            this.setPhase('attack');
          }
          continue;
        }
      }

      if (proj.z < DEFEATED_CLEAR_PROJECTILES_DIST - 3.5) {
        if (!proj.resolved) {
          proj.resolved = true;
          this.pendingEvents.push({
            type: 'projectile_dodged',
            bossId: this.bossId,
            projectileId: proj.id,
            kind: proj.kind,
            scoreBonus: 120,
          });
        }
        continue;
      }

      keep.push(proj);
    }

    this.projectiles = keep;
  }

  private updateWorldPosition(dt: number, tuning: BossTuning): void {
    if (!this.bossId) {
      return;
    }

    if (this.phase === 'intro') {
      const t = clamp(this.phaseTimer / INTRO_DURATION_SEC, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      this.worldPos.z = lerp(tuning.maxDist + 14, tuning.maxDist + 2.5, ease);
      this.worldPos.y = tuning.baseY + lerp(3.2, 0.7, ease) + Math.sin(this.elapsed * 4) * 0.15;
      this.worldPos.x = Math.sin(this.elapsed * 2.2) * 1.4;
      return;
    }

    if (this.phase === 'approach') {
      const t = clamp(this.phaseTimer / APPROACH_DURATION_SEC, 0, 1);
      const ease = 1 - Math.pow(1 - t, 2);
      const targetZ = (tuning.minDist + tuning.maxDist) * 0.5;
      this.worldPos.z = lerp(tuning.maxDist + 2.5, targetZ, ease);
      this.worldPos.y = lerp(tuning.baseY + 0.7, tuning.baseY, ease);
      this.worldPos.x = lerp(this.worldPos.x, 0, ease * 0.5);
      return;
    }

    if (this.phase === 'flurry') {
      // Dramatic close-up right in front of the hero!
      this.worldPos.z = lerp(this.worldPos.z, 5.2, clamp(dt * 8, 0, 1));
      this.worldPos.x = lerp(this.worldPos.x, Math.sin(this.flurryTaps * 1.7) * 0.35, clamp(dt * 12, 0, 1));
      this.worldPos.y = lerp(this.worldPos.y, Math.max(0.2, tuning.baseY * 0.3), clamp(dt * 8, 0, 1));
      return;
    }

    if (this.phase === 'defeated') {
      this.worldPos.z += dt * 10;
      this.worldPos.y += dt * 2.5;
      this.worldPos.x += dt * 3.5;
      return;
    }

    if (this.phase === 'stagger') {
      this.worldPos.z = lerp(this.worldPos.z, tuning.maxDist - 1.5, clamp(dt * 5, 0, 1));
      this.worldPos.y = tuning.baseY + Math.sin(this.elapsed * 9) * 0.12;
      this.worldPos.x = lerp(this.worldPos.x, Math.sin(this.elapsed * 14) * 0.45, clamp(dt * 10, 0, 1));
      return;
    }

    // Active combat locomotion tailored per villain!
    switch (this.bossId) {
      case 'green_goblin': {
        const zWave = 0.5 + 0.5 * Math.sin(this.elapsed * 0.9);
        const targetZ = lerp(tuning.minDist, tuning.maxDist, zWave);
        this.worldPos.z = lerp(this.worldPos.z, targetZ, clamp(dt * 4, 0, 1));
        this.worldPos.x = Math.sin(this.elapsed * 1.65) * 3.1;
        this.worldPos.y = tuning.baseY + Math.sin(this.elapsed * 3.3) * tuning.hoverAmpY;
        break;
      }

      case 'the_spot': {
        this.spotShiftTimer -= dt;
        if (this.spotShiftTimer <= 0 && !this.counterWindowOpen) {
          const prevLane = this.bossLane;
          const choices = ALL_LANES.filter((l) => l !== prevLane);
          this.bossLane = choices[this.nextInt(choices.length)];
          this.spotShiftTimer = Math.max(1.25, 2.35 - (this.combatStage - 1) * 0.35);
          this.worldPos.x = laneToX(this.bossLane);
          this.pendingEvents.push({
            type: 'boss_portal_shift',
            bossId: this.bossId,
            fromLane: prevLane,
            toLane: this.bossLane,
          });
        }
        const targetZ = lerp(tuning.minDist, tuning.maxDist, 0.5 + 0.5 * Math.cos(this.elapsed * 0.8));
        this.worldPos.z = lerp(this.worldPos.z, targetZ, clamp(dt * 5, 0, 1));
        this.worldPos.y = tuning.baseY + Math.sin(this.elapsed * 2.4) * tuning.hoverAmpY;
        break;
      }

      case 'doc_ock': {
        const targetZ = lerp(tuning.minDist, tuning.maxDist, 0.5 + 0.5 * Math.sin(this.elapsed * 0.65));
        this.worldPos.z = lerp(this.worldPos.z, targetZ, clamp(dt * 4, 0, 1));
        this.worldPos.x = Math.sin(this.elapsed * 1.05) * 2.35;
        this.worldPos.y = Math.abs(Math.sin(this.elapsed * 4.2)) * tuning.hoverAmpY;
        break;
      }

      case 'spiderman_2099': {
        const speedMult = 1 + (this.combatStage - 1) * 0.15;
        const targetZ = lerp(tuning.minDist, tuning.maxDist, 0.5 + 0.5 * Math.sin(this.elapsed * 1.3 * speedMult));
        this.worldPos.z = lerp(this.worldPos.z, targetZ, clamp(dt * 6, 0, 1));
        this.worldPos.x = Math.sin(this.elapsed * 2.35 * speedMult) * 3.0;
        this.worldPos.y = tuning.baseY + Math.abs(Math.sin(this.elapsed * 3.1)) * tuning.hoverAmpY;
        break;
      }
    }
  }

  private nextRandom(): number {
    // Mulberry32 deterministic PRNG
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private nextInt(maxExclusive: number): number {
    return Math.floor(this.nextRandom() * maxExclusive);
  }
}
