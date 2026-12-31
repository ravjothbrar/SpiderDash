import {
  getCharacterDef,
  VILLAIN_IDS,
} from '../data/characters';
import {
  DIMENSION_LIST,
  getIssueDef,
} from '../data/issues';
import {
  addCurrency,
  getCharacterLevel,
  getCharacterMultiplier,
  getSquadMultiplier,
  loadSave,
  recordBossDefeat,
  recordIssueComplete,
  saveSave,
  setSquad as setSaveSquad,
  setTutorialCompleted,
  unlockAllSandbox,
} from '../data/storage';
import type {
  ActivePowerUp,
  BossSnapshot,
  CharacterId,
  ComicPopup,
  ComicPopupStyle,
  DebugHooks,
  DimensionId,
  GameScreenState,
  HudSnapshot,
  InputAction,
  IssueDef,
  LaneIndex,
  ObstacleEntity,
  ObstacleKind,
  PickupEntity,
  PickupKind,
  PlayableClipName,
  PowerUpType,
  RunMode,
  SaveData,
  SetPieceMarker,
  SquadMemberState,
  TrackSegment,
  TutorialStepInfo,
  WorldSnapshot,
} from '../types/game';
import { InputManager } from './InputManager';
import {
  DT,
  PhysicsController,
  type PhysicsEvent,
} from './PhysicsController';

const MAX_FRAME_DT = 0.05;
const HUD_UPDATE_INTERVAL_SEC = 1 / 30;
const TRACK_LOOKAHEAD_M = 250;
const TRACK_PRUNE_BEHIND_M = 45;
const BASE_COMBO_WINDOW_SEC = 4.2;
const ENDLESS_PORTAL_INTERVAL_M = 260;
const ENDLESS_BOSS_FIRST_SCORE = 100_000;
const ENDLESS_BOSS_INTERVAL_SCORE = 250_000;
const ENDLESS_POST_BOSS_NORMAL_RUN_M = 650;
const ENDLESS_SPEED_BASE = 14.5;
const ENDLESS_SPEED_RAMP_TARGET = 34.0;
const ENDLESS_SPEED_MAX = 52.0;
const ENDLESS_SPEED_RAMP_DISTANCE = 3800;
const ENDLESS_SPEED_TAIL_PER_M = 0.003;
const ISO_CHARGE_MAX = 3;
const OVERDRIVE_DURATION_SEC = 6.0;
const COMBO_TAG_DURATION_SEC = 1.4;
const TUTORIAL_SPEED = 13.5;
const TUTORIAL_COMPLETE_DELAY_SEC = 1.4;
const BOSS_INTRO_DURATION_SEC = 1.8;
const BOSS_FLURRY_DURATION_SEC = 2.6;
const BOSS_COUNTER_SCORE = 1500;
const MAX_ACTIVE_POWERUPS = 3;
const POWERUP_DURATIONS: Record<PowerUpType, number> = {
  shield: 14,
  gauntlets: 10,
  magnet: 10,
  slowmo: 7,
  boost2x: 10,
};

const ALL_POWERUPS: readonly PowerUpType[] = [
  'shield',
  'gauntlets',
  'magnet',
  'slowmo',
  'boost2x',
];

const TUTORIAL_STEPS: readonly TutorialStepInfo[] = [
  {
    index: 1,
    total: 5,
    title: 'LANE DODGE',
    desktopHint: 'A / D or ← / →',
    mobileHint: 'SWIPE LEFT / RIGHT',
    action: 'dodge',
  },
  {
    index: 2,
    total: 5,
    title: 'PARKOUR JUMP',
    desktopHint: 'W / ↑ / SPACE',
    mobileHint: 'SWIPE UP',
    action: 'jump',
  },
  {
    index: 3,
    total: 5,
    title: 'SLIDE & SLIDE-KICK',
    desktopHint: 'S / ↓',
    mobileHint: 'SWIPE DOWN',
    action: 'slide',
  },
  {
    index: 4,
    total: 5,
    title: 'PURPLE ISO-VIAL',
    desktopHint: 'GRAB 1 PURPLE ISO-VIAL',
    mobileHint: 'COLLECT GLOWING PURPLE VIAL',
    action: 'iso',
  },
  {
    index: 5,
    total: 5,
    title: 'WEB-SWING',
    desktopHint: 'HOLD SPACE • RELEASE AT PEAK',
    mobileHint: 'HOLD SCREEN • RELEASE AT PEAK',
    action: 'swing',
  },
];

const TUTORIAL_COMPLETE_STEP: TutorialStepInfo = {
  index: 5,
  total: 5,
  title: 'TUTORIAL COMPLETE!',
  desktopHint: '+50 VIALS • +2 ISO-8',
  mobileHint: '+50 VIALS • +2 ISO-8',
  action: 'complete',
};

const FLURRY_WORDS = ['POW!', 'WHAM!', 'THWACK!', 'KRAK!', 'BAM!'] as const;

const CONSUMABLE_ACTIONS: readonly InputAction[] = [
  'left',
  'right',
  'jump',
  'slide',
  'attack',
  'pause',
  'tag_swap',
  'flurry_tap',
  'confirm',
];

/** Deterministic Mulberry32 PRNG for reproducible runs & unit tests. */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function nowEpochMs(): number {
  return Date.now();
}

function pickRandom<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function isBossCharacter(id: CharacterId): boolean {
  return (VILLAIN_IDS as readonly string[]).includes(id);
}

function computeNextEndlessBossScore(currentThreshold: number, currentScore: number): number {
  let next =
    currentThreshold < ENDLESS_BOSS_INTERVAL_SCORE
      ? ENDLESS_BOSS_INTERVAL_SCORE
      : currentThreshold + ENDLESS_BOSS_INTERVAL_SCORE;
  while (next <= currentScore) {
    next += ENDLESS_BOSS_INTERVAL_SCORE;
  }
  return next;
}

/**
 * Optional decoupled adapter allowing Wave 3 `integrator` to plug in
 * the dedicated `BossController` without coupling `src/engine/` to `src/bosses/`.
 */
export interface BossBridge {
  spawnBoss: (
    bossId: CharacterId,
    context: { issueNumber: number; playerDistance: number; dimension: DimensionId },
  ) => void;
  update: (
    dt: number,
    context: {
      playerDistance: number;
      playerLane: LaneIndex;
      playerY: number;
      isSliding: boolean;
      isAirborne: boolean;
      isAttacking: boolean;
      shieldActive: boolean;
      invulnerable: boolean;
    },
  ) => BossSnapshot | null;
  getSnapshot: () => BossSnapshot | null;
  getTimeScale?: () => number;
  handleCounterInput: (windowBonusSec: number) => {
    hit: boolean;
    flawless?: boolean;
    damage: number;
    scoreDelta?: number;
    clipHint?: PlayableClipName;
  };
  handleFlurryTap: () => {
    hit: boolean;
    damage: number;
    completed: boolean;
    word?: string;
  };
  damageBoss: (amount: number) => void;
  triggerFlurry: () => void;
  skipIntro?: () => void;
  clear: () => void;
  consumeSpawnedObstacles?: () => ObstacleEntity[];
  consumeHitPlayer?: () => { hit: boolean; reason?: string } | null;
}

export interface GameLoopCallbacks {
  onHudUpdate?: (snapshot: HudSnapshot) => void;
  onWorldUpdate?: (world: WorldSnapshot) => void;
  onEvent?: (event: PhysicsEvent) => void;
  onPopup?: (popup: ComicPopup) => void;
  onSaveChange?: (save: SaveData) => void;
  onScreenChange?: (screen: GameScreenState, prev: GameScreenState) => void;
  onDimensionChange?: (dimension: DimensionId) => void;
  onTagIn?: (nextId: CharacterId, prevId: CharacterId) => void;
  onCanvasSize?: () => { width: number; height: number };
}

export interface GameLoopOptions {
  save?: SaveData;
  seed?: number;
  callbacks?: GameLoopCallbacks;
  bossBridge?: BossBridge;
  inputManager?: InputManager;
  installDebugHooks?: boolean;
  persistSave?: boolean;
}

interface InternalBossState {
  characterId: CharacterId;
  name: string;
  shortName: string;
  phase: BossSnapshot['phase'];
  hp: number;
  maxHp: number;
  maxBars: number;
  currentBar: number;
  telegraphType: string;
  telegraphLane: BossSnapshot['telegraphLane'];
  telegraphProgress: number;
  attackCooldown: number;
  counterWindowOpen: boolean;
  flurryTimeLeft: number;
  flurryDuration: number;
  flurryTaps: number;
  flurryTargetTaps: number;
  distanceFromPlayer: number;
  isDefeated: boolean;
  accentColor: string;
  tagline?: string;
  phaseTimer: number;
}

/**
 * Core SpiderDash run state machine, procedural formation generator, squad/perk manager,
 * fixed-timestep accumulator, and debug-hook host. Cleanly runnable in Node/Vitest.
 */
export class GameLoop {
  private readonly physics: PhysicsController;
  private readonly input: InputManager;
  private readonly callbacks: GameLoopCallbacks;
  private readonly persistSaveEnabled: boolean;
  private bossBridge?: BossBridge;

  private save: SaveData;
  private screen: GameScreenState = 'menu';
  private prevScreenBeforePause: GameScreenState = 'playing';

  private issueNumber = 1;
  private currentIssue: IssueDef = getIssueDef(1);
  private targetDistance = 720;
  private dimension: DimensionId = 'brooklyn_sunset';
  private isEndless = false;

  // Deterministic RNG & procedural track generation state.
  private baseSeed: number;
  private rng: () => number;
  private nextSegmentId = 1;
  private nextSegmentIndex = 0;
  private nextEntityId = 1;
  private generatedEndZ = 0;
  private currentElevation = 0;
  private segments: TrackSegment[] = [];
  private obstacles: ObstacleEntity[] = [];
  private pickups: PickupEntity[] = [];
  private activePortalDistance?: number;
  private nextEndlessPortalZ = ENDLESS_PORTAL_INTERVAL_M;
  private nextEndlessBossScore = ENDLESS_BOSS_FIRST_SCORE;
  private nextEndlessBossMinZ = 0;
  private endlessDimensionIndex = 0;
  private endlessBossIndex = 0;
  private endlessDimensionOrder: DimensionId[] = DIMENSION_LIST.map((d) => d.id);
  private endlessBossOrder: CharacterId[] = [...VILLAIN_IDS];
  private endlessEnvPhase = 0;
  private rooftopEnvCycleIndex = 0;
  private catwalkLaneCycle = 0;
  private rooftopStretchCount = 0;
  private rooftopSegmentsSinceTunnel = 0;
  private inRooftopStretch = false;
  private rowCounter = 0;
  private lastJumpObstacleZ = -999;

  // Milestone & mode-entry banners.
  private nextMilestoneDistance = 500;
  private milestoneBanner?: string;
  private milestoneBannerTimer = 0;
  private modeBanner?: string;
  private modeBannerTimer = 0;
  private lastModeForBanner: RunMode = 'rooftop';
  private lastEnvStyleForBanner: TrackSegment['environmentStyle'] = 'rooftop';

  // Fixed-timestep & animation loop.
  private accumulator = 0;
  private rafId: number | null = null;
  private lastRafMs = 0;
  private debugTimeScale = 1.0;
  private hudEmitAccum = 0;
  private hudDirty = true;
  private smoothedFps = 60;

  // Run scoring, currency, ISO Overdrive & combo state.
  private score = 0;
  private vialsRun = 0;
  private iso8Run = 0;
  private isoCharge = 0;
  private overdriveRemainingSec = 0;
  private enemiesDefeatedRun = 0;
  private combo = 0;
  private maxCombo = 0;
  private comboTimerSec = 0;
  private comboTag = '';
  private comboTagTimer = 0;
  private nearMissStreak = 0;
  private elapsedSec = 0;
  private defeatReason?: string;
  private isNewBest = false;
  private starsEarned: 0 | 1 | 2 | 3 = 0;
  private manualInvulnerable = false;
  private postTagInvulnSec = 0;
  private activePowerUps: ActivePowerUp[] = [];
  private popups: ComicPopup[] = [];
  private nextPopupId = 1;

  // Guided first-run interactive tutorial state.
  private tutorialActive = false;
  private tutorialStepIndex = 0;
  private tutorialSwingTransitioned = false;
  private tutorialCompleteDelay = 0;
  private tutorialIsoSpawnedAt = -999;

  // Squad & tag-in state.
  private squad: SquadMemberState[] = [];
  private activeSquadIndex = 0;
  private tagSwapCooldownSec = 0;
  private milesBufferAvailable = false;

  // Boss state (fallback when no external BossBridge is attached).
  private bossSpawnedForRun = false;
  private bossDefeatedId?: CharacterId;
  private internalBoss: InternalBossState | null = null;
  private cachedBossSnapshot: BossSnapshot | null = null;
  private bossIntroTimerSec = 0;
  private activeOverrideClip: PlayableClipName | null = null;
  private overrideClipTimerSec = 0;
  private debugHooks?: DebugHooks;
  private debugHooksInstalled = false;

  constructor(options: GameLoopOptions = {}) {
    this.save = options.save ?? loadSave();
    this.baseSeed = options.seed ?? 0x51a7e209;
    this.rng = createRng(this.baseSeed);
    this.callbacks = options.callbacks ?? {};
    this.bossBridge = options.bossBridge;
    this.persistSaveEnabled = options.persistSave ?? true;

    this.dimension = getIssueDef(1).dimension;
    this.physics = new PhysicsController(this.dimension);
    this.input =
      options.inputManager ??
      new InputManager({
        touchSensitivity: this.save.settings.touchSensitivity,
      });

    this.input.setContextResolver(() => this.buildInputContext());
    this.input.setImmediateActionListener((action) => this.handleImmediateAction(action));
    this.initSquadFromSave();
    this.seedInitialTrack();

    const shouldInstallDebug = options.installDebugHooks ?? true;
    if (shouldInstallDebug && typeof window !== 'undefined') {
      window.__spiderdashDebug = this.getDebugHooks();
      this.debugHooksInstalled = true;
    }
  }

  public setBossBridge(bridge: BossBridge | undefined): void {
    this.bossBridge = bridge;
  }

  public getInputManager(): InputManager {
    return this.input;
  }

  public attachInput(el: HTMLElement | null): void {
    this.input.setTouchSensitivity(this.save.settings.touchSensitivity);
    this.input.attach(el);
  }

  public detachInput(): void {
    this.input.detach();
  }

  /** Starts the internal browser requestAnimationFrame loop. */
  public start(): void {
    if (this.rafId !== null || typeof requestAnimationFrame === 'undefined') {
      return;
    }
    this.lastRafMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = (nowMs: number): void => {
      const rawDt = Math.max(0, (nowMs - this.lastRafMs) / 1000);
      this.lastRafMs = nowMs;
      if (rawDt > 0.001) {
        const instFps = 1 / rawDt;
        this.smoothedFps = this.smoothedFps * 0.9 + Math.min(120, instFps) * 0.1;
      }
      this.step(rawDt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public destroy(): void {
    this.stop();
    this.input.destroy();
    this.bossBridge?.clear();
    if (this.debugHooksInstalled && typeof window !== 'undefined') {
      if (window.__spiderdashDebug === this.debugHooks) {
        delete window.__spiderdashDebug;
      }
      this.debugHooksInstalled = false;
    }
  }

  public getSave(): SaveData {
    return this.save;
  }

  public setSave(save: SaveData): void {
    this.save = save;
    this.input.setTouchSensitivity(save.settings.touchSensitivity);
    if (this.screen === 'menu' || this.screen === 'hangar' || this.screen === 'story_map') {
      this.initSquadFromSave();
    }
    this.persistAndNotifySave();
    this.hudDirty = true;
    this.flushHudIfNeeded(true);
  }

  public startStoryIssue(issueNumber: number): void {
    const issue = getIssueDef(clamp(Math.floor(issueNumber), 1, 8));
    this.tutorialActive = false;
    this.tutorialStepIndex = 0;
    this.tutorialSwingTransitioned = false;
    this.tutorialCompleteDelay = 0;
    this.tutorialIsoSpawnedAt = -999;
    this.isEndless = false;
    this.issueNumber = issue.number;
    this.currentIssue = issue;
    this.targetDistance = issue.targetDistance;
    this.dimension = issue.dimension;
    this.resetRunState(issue.speedBase, this.baseSeed + issue.number * 7919);
    this.setScreen('playing');
    this.callbacks.onDimensionChange?.(this.dimension);
    this.pushPopup(`ISSUE #${issue.number}`, issue.title.toUpperCase(), 0.5, 0.24, issue.coverAccent, 'boss', 1800);
    this.flushHudIfNeeded(true);
  }

  public startUnlimited(dimension?: DimensionId, seedOverride?: number): void {
    const runSeed =
      seedOverride !== undefined
        ? seedOverride >>> 0
        : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    this.tutorialActive = false;
    this.tutorialStepIndex = 0;
    this.tutorialSwingTransitioned = false;
    this.tutorialCompleteDelay = 0;
    this.tutorialIsoSpawnedAt = -999;
    this.isEndless = true;
    this.issueNumber = 0;
    this.currentIssue = getIssueDef(1);
    this.targetDistance = 0;

    const orderRng = createRng(runSeed ^ 0x9e3779b9);
    const allDims = DIMENSION_LIST.map((d) => d.id);
    this.shuffleInPlace(orderRng, allDims);
    const startDim = dimension ?? allDims[0];
    if (dimension) {
      const rest = allDims.filter((d) => d !== startDim);
      this.endlessDimensionOrder = [startDim, ...rest];
    } else {
      this.endlessDimensionOrder = allDims;
    }
    this.dimension = startDim;
    this.endlessDimensionIndex = 0;

    this.endlessBossOrder = [...VILLAIN_IDS];
    this.shuffleInPlace(orderRng, this.endlessBossOrder);
    this.endlessBossIndex = 0;
    this.endlessEnvPhase = Math.floor(orderRng() * 4);

    this.nextEndlessPortalZ = ENDLESS_PORTAL_INTERVAL_M;
    this.nextEndlessBossScore = ENDLESS_BOSS_FIRST_SCORE;
    this.nextEndlessBossMinZ = 0;
    this.resetRunState(ENDLESS_SPEED_BASE, runSeed);
    this.setScreen('playing');
    this.callbacks.onDimensionChange?.(this.dimension);
    this.pushPopup('UNLIMITED RUN!', startDim.replace(/_/g, ' ').toUpperCase(), 0.5, 0.24, '#ffd43b', 'boss', 1700);
    this.flushHudIfNeeded(true);
  }

  public startTutorial(): void {
    this.isEndless = false;
    this.issueNumber = 1;
    this.currentIssue = getIssueDef(1);
    this.targetDistance = 0;
    this.dimension = 'brooklyn_sunset';
    this.tutorialActive = true;
    this.tutorialStepIndex = 0;
    this.tutorialSwingTransitioned = false;
    this.tutorialCompleteDelay = 0;
    this.tutorialIsoSpawnedAt = -999;
    this.resetRunState(TUTORIAL_SPEED, this.baseSeed + 1337, true);
    this.setScreen('playing');
    this.callbacks.onDimensionChange?.(this.dimension);
    this.pushPopup('TRAINING RUN', 'STEP 1/5: LANE DODGE', 0.5, 0.24, '#48f0ff', 'boss', 1600);
    this.flushHudIfNeeded(true);
  }

  public skipTutorial(): void {
    this.save = setTutorialCompleted(this.save, true);
    this.persistAndNotifySave();
    if (this.tutorialActive) {
      this.tutorialActive = false;
      this.startStoryIssue(1);
    } else {
      this.hudDirty = true;
      this.flushHudIfNeeded(true);
    }
  }

  public pause(): void {
    if (
      this.screen === 'playing' ||
      this.screen === 'boss_intro' ||
      this.screen === 'boss_flurry' ||
      this.screen === 'tag_in'
    ) {
      this.prevScreenBeforePause = this.screen;
      this.setScreen('paused');
      this.flushHudIfNeeded(true);
    }
  }

  public resume(): void {
    if (this.screen === 'paused') {
      this.setScreen(this.prevScreenBeforePause);
      this.flushHudIfNeeded(true);
    }
  }

  public quitToMenu(): void {
    this.bossBridge?.clear();
    this.internalBoss = null;
    this.cachedBossSnapshot = null;
    this.input.reset();
    this.initSquadFromSave();
    this.isEndless = false;
    this.tutorialActive = false;
    this.tutorialStepIndex = 0;
    this.tutorialSwingTransitioned = false;
    this.tutorialCompleteDelay = 0;
    this.tutorialIsoSpawnedAt = -999;
    this.isoCharge = 0;
    this.overdriveRemainingSec = 0;
    this.comboTag = '';
    this.comboTagTimer = 0;
    this.dimension = 'brooklyn_sunset';
    this.physics.reset('brooklyn_sunset', ENDLESS_SPEED_BASE);
    this.popups = [];
    this.modeBanner = undefined;
    this.modeBannerTimer = 0;
    this.milestoneBanner = undefined;
    this.milestoneBannerTimer = 0;
    this.nextMilestoneDistance = 500;
    this.lastModeForBanner = 'rooftop';
    this.lastEnvStyleForBanner = 'rooftop';
    this.activeOverrideClip = null;
    this.overrideClipTimerSec = 0;
    this.seedInitialTrack();
    this.setScreen('menu');
    this.flushHudIfNeeded(true);
  }

  public openStoryMap(): void {
    this.setScreen('story_map');
    this.flushHudIfNeeded(true);
  }

  public openHangar(): void {
    this.setScreen('hangar');
    this.flushHudIfNeeded(true);
  }

  /** Fixed-timestep accumulator step (`dt` clamped to 0.05s). */
  public step(rawDtSeconds: number): void {
    const clampedDt = clamp(Number.isFinite(rawDtSeconds) ? rawDtSeconds : 0, 0, MAX_FRAME_DT);

    // Prune expired popups even when paused or on summary screens.
    this.prunePopups();

    if (
      this.screen === 'menu' ||
      this.screen === 'story_map' ||
      this.screen === 'hangar' ||
      this.screen === 'paused' ||
      this.screen === 'victory' ||
      this.screen === 'gameover'
    ) {
      this.consumeMenuShortcuts();
      this.hudEmitAccum += clampedDt;
      this.flushHudIfNeeded(false);
      return;
    }

    const slowmoScale = this.hasPowerUp('slowmo') ? 0.62 : 1.0;
    const bossScale = this.getBossTimeScale();
    const effectiveScale = this.debugTimeScale * slowmoScale * bossScale;

    this.accumulator += clampedDt * effectiveScale;
    let substeps = 0;
    while (this.accumulator >= DT && substeps < 6) {
      this.fixedTick(DT);
      this.accumulator -= DT;
      substeps += 1;
    }

    // Also allow pause input immediately even if accumulator was sub-tick.
    this.checkPauseInput();

    this.callbacks.onWorldUpdate?.(this.getWorldSnapshot());
    this.hudEmitAccum += clampedDt;
    this.flushHudIfNeeded(false);
  }

  public triggerBossCounterInput(): boolean {
    const activeChar = this.getActiveCharacterId();
    const charDef = getCharacterDef(activeChar);
    const level = getCharacterLevel(this.save, activeChar);
    const counterBonus =
      charDef.perk.type === 'counter_window'
        ? charDef.perk.value + (level - 1) * charDef.perk.perLevel
        : 0;

    if (this.bossBridge) {
      const snap = this.bossBridge.getSnapshot();
      if (!snap || (!snap.counterWindowOpen && snap.phase !== 'vulnerable')) {
        return false;
      }
      const res = this.bossBridge.handleCounterInput(counterBonus);
      if (res.hit) {
        const pts = Math.round((res.scoreDelta ?? BOSS_COUNTER_SCORE) * this.getTotalMultiplier());
        this.score += pts;
        this.incrementCombo(3);
        this.setComboTag('COUNTER!');
        this.setOverrideClip(res.clipHint ?? 'counter', 0.45);
        this.save.stats.totalFlawlessCounters += res.flawless ? 1 : 0;
        this.pushPopup('COUNTER!', `+${pts}`, 0.5, 0.32, '#48f0ff', 'counter', 1000);
        this.hudDirty = true;
        return true;
      }
      return false;
    }

    const boss = this.internalBoss;
    if (!boss || !boss.counterWindowOpen) {
      return false;
    }
    boss.counterWindowOpen = false;
    boss.hp = Math.max(0, boss.hp - Math.ceil(boss.maxHp / boss.maxBars));
    boss.currentBar = Math.max(0, Math.ceil((boss.hp / boss.maxHp) * boss.maxBars));
    boss.phase = boss.hp <= Math.ceil(boss.maxHp / boss.maxBars) ? 'flurry' : 'stagger';
    boss.phaseTimer = boss.phase === 'flurry' ? BOSS_FLURRY_DURATION_SEC : 1.1;
    const pts = Math.round(BOSS_COUNTER_SCORE * this.getTotalMultiplier());
    this.score += pts;
    this.incrementCombo(3);
    this.setComboTag('COUNTER!');
    this.setOverrideClip('counter', 0.45);
    this.save.stats.totalFlawlessCounters += 1;
    this.pushPopup('COUNTER!', `+${pts}`, 0.5, 0.32, '#48f0ff', 'counter', 1000);
    if (boss.phase === 'flurry') {
      boss.flurryTimeLeft = BOSS_FLURRY_DURATION_SEC;
      this.setScreen('boss_flurry');
      this.pushPopup('FLURRY!', 'TAP RAPIDLY!', 0.5, 0.25, '#ffd43b', 'boss', 1200);
    }
    this.syncInternalBossSnapshot();
    this.hudDirty = true;
    return true;
  }

  public triggerFlurryTap(): boolean {
    if (this.screen !== 'boss_flurry') {
      return false;
    }
    this.setOverrideClip('flurry', 0.25);

    if (this.bossBridge) {
      const res = this.bossBridge.handleFlurryTap();
      this.cachedBossSnapshot = this.bossBridge.getSnapshot();
      if (res.hit) {
        const word = res.word ?? pickRandom(this.rng, FLURRY_WORDS);
        const pts = Math.round(250 * this.getTotalMultiplier());
        this.score += pts;
        this.incrementCombo(1);
        this.pushPopup(
          word,
          `+${pts}`,
          0.35 + this.rng() * 0.3,
          0.32 + this.rng() * 0.18,
          '#ffd43b',
          'onomatopoeia',
          520,
        );
        if (res.completed) {
          this.handleBossDefeated();
        }
        this.hudDirty = true;
        return true;
      }
      return false;
    }

    const boss = this.internalBoss;
    if (!boss || boss.phase !== 'flurry') {
      return false;
    }
    boss.flurryTaps += 1;
    const word = FLURRY_WORDS[(boss.flurryTaps - 1) % FLURRY_WORDS.length];
    const pts = Math.round(250 * this.getTotalMultiplier());
    this.score += pts;
    this.incrementCombo(1);
    this.pushPopup(
      word,
      `+${pts}`,
      0.35 + this.rng() * 0.3,
      0.32 + this.rng() * 0.18,
      '#ffd43b',
      'onomatopoeia',
      520,
    );

    if (boss.flurryTaps >= boss.flurryTargetTaps) {
      boss.hp = 0;
      boss.currentBar = 0;
      boss.phase = 'defeated';
      boss.isDefeated = true;
      this.syncInternalBossSnapshot();
      this.handleBossDefeated();
    } else {
      this.syncInternalBossSnapshot();
    }
    this.hudDirty = true;
    return true;
  }

  public triggerTagSwap(): boolean {
    return false;
  }

  public getWorldSnapshot(): WorldSnapshot {
    const p = this.physics.getState();
    return {
      distance: p.distance,
      speed: p.speed,
      mode: p.runMode,
      dimension: this.dimension,
      lane: p.lane,
      playerY: p.y,
      segments: this.segments.map((seg) => ({ ...seg })),
      obstacles: this.obstacles.map((obs) => ({ ...obs })),
      pickups: this.pickups.map((pk) => ({ ...pk })),
      activePortalDistance: this.activePortalDistance,
    };
  }

  /** Returns the latest deterministic physics state (exact interpolated X/Y, swing phase, stumble timers). */
  public getPhysicsState() {
    return this.physics.getState();
  }

  public getHudSnapshot(): HudSnapshot {
    const p = this.physics.getState();
    const activeChar = this.getActiveCharacterId();
    const baseMultiplier = getCharacterMultiplier(this.save, activeChar);
    const squadMultiplier = getSquadMultiplier(this.save);
    const totalMultiplier = this.getTotalMultiplier();
    const comboWindow = this.getComboWindowSec();
    const progress =
      !this.isEndless && this.targetDistance > 0
        ? clamp(p.distance / this.targetDistance, 0, 1)
        : 0;
    const speedBase = this.isEndless ? ENDLESS_SPEED_BASE : this.currentIssue.speedBase;
    const speedMax = this.isEndless ? ENDLESS_SPEED_MAX : this.currentIssue.speedMax;
    const speedRatio = clamp((p.speed - speedBase) / Math.max(1, speedMax - speedBase), 0, 1);
    const activeMember = this.squad[this.activeSquadIndex];
    const bestScore = this.isEndless
      ? this.save.bestEndlessScore
      : (this.save.bestScores[this.issueNumber] ?? 0);

    const activeSeg = this.segments.find(
      (seg) => p.distance >= seg.startZ && p.distance < seg.endZ,
    );
    const activeOpenLanes =
      activeSeg?.openLanes && activeSeg.openLanes.length > 0
        ? [...activeSeg.openLanes]
        : ([-1, 0, 1] as LaneIndex[]);
    const tutorialStep: TutorialStepInfo | null = this.tutorialActive
      ? this.tutorialStepIndex >= TUTORIAL_STEPS.length
        ? TUTORIAL_COMPLETE_STEP
        : TUTORIAL_STEPS[this.tutorialStepIndex]
      : null;

    return {
      screen: this.screen,
      issueNumber: this.issueNumber,
      issueTitle: this.tutorialActive
        ? 'Training Run'
        : this.isEndless
          ? 'Unlimited Run'
          : this.currentIssue.title,
      dimension: this.dimension,
      runMode: p.runMode,
      score: Math.floor(this.score),
      bestScore: Math.max(bestScore, Math.floor(this.score)),
      distance: Math.floor(p.distance),
      targetDistance: this.targetDistance,
      progress,
      vials: this.vialsRun,
      iso8: this.iso8Run,
      combo: this.combo,
      maxCombo: this.maxCombo,
      comboTimer: comboWindow > 0 ? clamp(this.comboTimerSec / comboWindow, 0, 1) : 0,
      baseMultiplier,
      squadMultiplier,
      totalMultiplier,
      activeCharacterId: activeChar,
      squad: this.squad.map((m) => ({ ...m })),
      hp: activeMember ? activeMember.hp : 0,
      maxHp: activeMember ? activeMember.maxHp : 2,
      invulnerable: this.isPlayerInvulnerable(),
      nearMissStreak: this.nearMissStreak,
      starsEarned: this.starsEarned,
      activePowerUps: this.activePowerUps.map((pu) => ({ ...pu })),
      popups: this.popups.map((pop) => ({ ...pop })),
      boss: this.cachedBossSnapshot ? { ...this.cachedBossSnapshot } : null,
      lane: p.lane,
      speed: Number(p.speed.toFixed(1)),
      speedRatio,
      isAirborne: p.isAirborne,
      isSliding: p.isSliding,
      isAttacking: p.isAttacking || this.activeOverrideClip === 'attack',
      canTagSwap: this.canTagSwap(),
      tagSwapCooldown: Number(this.tagSwapCooldownSec.toFixed(2)),
      isNewBest: this.isNewBest,
      defeatReason: this.defeatReason,
      fps: Math.round(this.smoothedFps),
      modeBanner: this.modeBanner,
      milestoneBanner: this.milestoneBanner,
      isoCharge: this.isoCharge,
      isoChargeMax: ISO_CHARGE_MAX,
      overdriveRemainingSec: Number(this.overdriveRemainingSec.toFixed(2)),
      comboTag: this.comboTag || undefined,
      activeOpenLanes,
      tutorialStep,
      audioMuted: this.save.settings.muted,
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
    };
  }

  public getActiveClip(): PlayableClipName {
    if (this.activeOverrideClip) {
      return this.activeOverrideClip;
    }
    if (this.screen === 'menu' || this.screen === 'hangar' || this.screen === 'story_map') {
      return 'idle';
    }
    if (this.screen === 'tag_in') {
      return 'tag_in';
    }
    if (this.screen === 'boss_flurry') {
      return 'flurry';
    }
    return this.physics.getState().activeClip;
  }

  public getDebugHooks(): DebugHooks {
    if (!this.debugHooks) {
      this.debugHooks = {
        getState: () => this.getHudSnapshot(),
        getSave: () => this.save,
        getWorld: () => this.getWorldSnapshot(),
        startIssue: (issueNumber) => this.startStoryIssue(issueNumber),
        startEndless: (dimension) => this.startUnlimited(dimension),
        setScreen: (screen) => {
          this.setScreen(screen);
          this.flushHudIfNeeded(true);
        },
        setCharacter: (id) => {
          const def = getCharacterDef(id);
          const entry: SquadMemberState = {
            id,
            level: getCharacterLevel(this.save, id),
            hp: 2,
            maxHp: 2,
            isKo: false,
            isActive: true,
            perkLabel: def.perk.label,
            multiplier: getCharacterMultiplier(this.save, id),
          };
          this.save = { ...this.save, activeSquad: [id] };
          this.squad = [entry];
          this.activeSquadIndex = 0;
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        setSquad: (ids) => {
          this.save = setSaveSquad(this.save, ids);
          this.initSquadFromSave();
          this.persistAndNotifySave();
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        setDistance: (distance) => {
          this.physics.setPosition(distance);
          this.ensureTrackGenerated();
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        setScore: (score) => {
          this.score = Math.max(0, Math.floor(score));
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        setMode: (mode) => {
          const evt = this.physics.setMode(mode);
          if (evt) {
            this.lastModeForBanner = mode;
            this.triggerModeBannerForMode(mode);
            this.callbacks.onEvent?.(evt);
          }
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        setDimension: (dimension) => {
          this.dimension = dimension;
          this.physics.setDimension(dimension);
          this.callbacks.onDimensionChange?.(dimension);
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        setInvulnerable: (enabled) => {
          this.manualInvulnerable = enabled;
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        grantPowerUp: (type, durationSec) => {
          this.activatePowerUp(type, durationSec);
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        spawnObstacle: (kind, lane, distanceAhead) => {
          const p = this.physics.getState();
          this.obstacles.push(this.createObstacle(kind, lane, p.distance + distanceAhead, p.lastGroundY));
          this.callbacks.onWorldUpdate?.(this.getWorldSnapshot());
        },
        spawnBossNow: (bossId) => {
          const chosen = bossId ?? this.currentIssue.bossId ?? 'green_goblin';
          this.spawnBoss(chosen);
          this.flushHudIfNeeded(true);
        },
        damageBoss: (amount) => {
          this.damageActiveBoss(amount);
          this.flushHudIfNeeded(true);
        },
        triggerFlurry: () => {
          this.forceBossFlurry();
          this.flushHudIfNeeded(true);
        },
        triggerTagIn: () => {
          this.flushHudIfNeeded(true);
        },
        triggerVictory: () => {
          this.completeIssueVictory();
          this.flushHudIfNeeded(true);
        },
        triggerGameOver: (reason = 'debug') => {
          this.triggerRunGameOver(reason);
          this.flushHudIfNeeded(true);
        },
        unlockAll: (enabled) => {
          this.save = unlockAllSandbox(this.save, enabled);
          this.persistAndNotifySave();
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        addCurrency: (vials, iso8 = 0) => {
          this.save = addCurrency(this.save, vials, iso8);
          this.persistAndNotifySave();
          this.hudDirty = true;
          this.flushHudIfNeeded(true);
        },
        setTimeScale: (scale) => {
          this.debugTimeScale = clamp(scale, 0.1, 4.0);
        },
        sendInput: (action) => {
          this.input.injectAction(action);
        },
        getClipNames: () => [
          'idle',
          'run',
          'dodge_left',
          'dodge_right',
          'air_dodge_left',
          'air_dodge_right',
          'jump',
          'flip',
          'fast_fall',
          'slide',
          'web_swing',
          'wall_crawl',
          'free_fall',
          'attack',
          'counter',
          'flurry',
          'stumble',
          'ko',
          'tag_in',
          'boss_hover',
          'boss_attack',
          'boss_stagger',
        ],
        getActiveClip: () => this.getActiveClip(),
        getCanvasSize: () => this.callbacks.onCanvasSize?.() ?? { width: 1280, height: 720 },
      };
    }
    return this.debugHooks;
  }

  private fixedTick(dt: number): void {
    this.elapsedSec += dt;

    if (this.overrideClipTimerSec > 0) {
      this.overrideClipTimerSec = Math.max(0, this.overrideClipTimerSec - dt);
      if (this.overrideClipTimerSec === 0) {
        this.activeOverrideClip = null;
      }
    }

    if (this.postTagInvulnSec > 0) {
      this.postTagInvulnSec = Math.max(0, this.postTagInvulnSec - dt);
    }

    if (this.tagSwapCooldownSec > 0) {
      this.tagSwapCooldownSec = Math.max(0, this.tagSwapCooldownSec - dt);
    }

    if (this.overdriveRemainingSec > 0) {
      this.overdriveRemainingSec = Math.max(0, this.overdriveRemainingSec - dt);
    }

    if (this.comboTagTimer > 0) {
      this.comboTagTimer = Math.max(0, this.comboTagTimer - dt);
      if (this.comboTagTimer === 0) {
        this.comboTag = '';
        this.hudDirty = true;
      }
    }

    if (this.milestoneBannerTimer > 0) {
      this.milestoneBannerTimer = Math.max(0, this.milestoneBannerTimer - dt);
      if (this.milestoneBannerTimer === 0) {
        this.milestoneBanner = undefined;
        this.hudDirty = true;
      }
    }

    if (this.modeBannerTimer > 0) {
      this.modeBannerTimer = Math.max(0, this.modeBannerTimer - dt);
      if (this.modeBannerTimer === 0) {
        this.modeBanner = undefined;
        this.hudDirty = true;
      }
    }

    // Single-character mode: ignore tag_in state and resume playing cleanly.
    if (this.screen === 'tag_in') {
      this.setScreen('playing');
      this.hudDirty = true;
      return;
    }

    // Boss intro banner sequence.
    if (this.screen === 'boss_intro') {
      this.bossIntroTimerSec = Math.max(0, this.bossIntroTimerSec - dt);
      const action = this.input.consumeBuffered(['confirm', 'pause']);
      if (action === 'pause') {
        this.pause();
        return;
      }
      if (action === 'confirm' || this.bossIntroTimerSec === 0) {
        this.dismissBossIntro();
      }
      this.hudDirty = true;
      return;
    }

    // Rapid-tap comic flurry finisher!
    if (this.screen === 'boss_flurry') {
      const action = this.input.consumeBuffered(['flurry_tap', 'attack', 'jump', 'confirm', 'pause']);
      if (action === 'pause') {
        this.pause();
        return;
      }
      if (action === 'flurry_tap' || action === 'attack' || action === 'jump' || action === 'confirm') {
        this.triggerFlurryTap();
      }
      this.stepBossDuringFlurry(dt);
      this.hudDirty = true;
      return;
    }

    // Active gameplay tick.
    if (this.screen !== 'playing') {
      return;
    }

    // Tutorial completion outro timer -> seamlessly begin Issue #1.
    if (this.tutorialActive && this.tutorialCompleteDelay > 0) {
      this.tutorialCompleteDelay = Math.max(0, this.tutorialCompleteDelay - dt);
      if (this.tutorialCompleteDelay === 0) {
        this.tutorialActive = false;
        this.startStoryIssue(1);
        return;
      }
    }

    // Decay active power-up timers.
    this.tickPowerUps(dt);

    // Decay combo window.
    if (this.combo > 0 && this.comboTimerSec > 0) {
      this.comboTimerSec = Math.max(0, this.comboTimerSec - dt);
      if (this.comboTimerSec === 0) {
        this.combo = 0;
        this.nearMissStreak = 0;
      }
    }

    // Consume buffered inputs from the 160ms ring buffer.
    let wantLeft = false;
    let wantRight = false;
    let wantJump = false;
    let wantSlide = false;
    let wantAttack = false;

    const action = this.input.consumeBuffered(CONSUMABLE_ACTIONS);
    if (action === 'pause') {
      this.pause();
      return;
    } else if (action === 'tag_swap') {
      // Single-character mode: tag swap is intentionally a no-op.
    } else if (action === 'left') {
      wantLeft = true;
    } else if (action === 'right') {
      wantRight = true;
    } else if (action === 'jump') {
      if (!this.tryCounterIfWindowOpen()) {
        wantJump = true;
      }
    } else if (action === 'slide') {
      wantSlide = true;
    } else if (action === 'attack' || action === 'flurry_tap') {
      if (!this.tryCounterIfWindowOpen()) {
        wantAttack = true;
      }
    }

    // Update target speed progression & ensure track extends well ahead.
    const physBefore = this.physics.getState();
    const targetSpeed = this.computeTargetSpeed(physBefore.distance);
    const activeChar = this.getActiveCharacterId();
    const charDef = getCharacterDef(activeChar);
    const charLevel = getCharacterLevel(this.save, activeChar);
    const passiveMagnetRadius =
      charDef.perk.type === 'vial_magnet'
        ? charDef.perk.value + (charLevel - 1) * charDef.perk.perLevel
        : 0;

    // Step deterministic physics kernel.
    const events = this.physics.step({
      targetSpeed,
      left: wantLeft,
      right: wantRight,
      jump: wantJump,
      slide: wantSlide,
      attack: wantAttack,
      holdActive: this.input.isHoldActive(),
      traversalStyle: charDef.traversalStyle,
      shieldActive: this.hasPowerUp('shield'),
      gauntletsActive: this.hasPowerUp('gauntlets'),
      magnetActive: this.hasPowerUp('magnet'),
      passiveMagnetRadius,
      invulnerable: this.isPlayerInvulnerable(),
      tutorialSafe: this.tutorialActive,
      segments: this.segments,
      obstacles: this.obstacles,
      pickups: this.pickups,
      dt,
    });

    const physAfter = this.physics.getState();

    // Recover HP bar cleanly once a non-lethal stumble recovery window expires.
    if (physBefore.stumbleTimer > 0 && physAfter.stumbleTimer === 0 && !physAfter.isKo) {
      const member = this.squad[this.activeSquadIndex];
      if (member && member.hp < member.maxHp) {
        member.hp = member.maxHp;
        this.hudDirty = true;
      }
    }

    // Passive distance score (pause passive scoring during tutorial).
    if (!this.tutorialActive) {
      const distDelta = Math.max(0, physAfter.distance - physBefore.distance);
      this.score += distDelta * 2.5 * this.getTotalMultiplier();

      // Distance milestone banners every 500m.
      while (physAfter.distance >= this.nextMilestoneDistance) {
        const m = this.nextMilestoneDistance;
        this.milestoneBanner = `${m.toLocaleString('en-US')} METERS`;
        this.milestoneBannerTimer = 2.4;
        this.nextMilestoneDistance += 500;
        this.hudDirty = true;
      }
    } else {
      this.maintainTutorialProps(physAfter.distance);
    }

    // Mode-entry & set-piece environment banners.
    const activeSeg = this.segments.find(
      (seg) => physAfter.distance >= seg.startZ && physAfter.distance < seg.endZ,
    );
    const activeEnv = activeSeg?.environmentStyle ?? (physAfter.runMode === 'web_swing' ? 'subway_canyon' : 'rooftop');
    if (!this.tutorialActive) {
      if (physAfter.runMode !== this.lastModeForBanner) {
        this.lastModeForBanner = physAfter.runMode;
        this.lastEnvStyleForBanner = activeEnv;
        this.triggerModeBannerForMode(physAfter.runMode, activeEnv);
      } else if (activeEnv !== this.lastEnvStyleForBanner) {
        this.lastEnvStyleForBanner = activeEnv;
        if (
          activeEnv === 'narrow_catwalk' ||
          activeEnv === 'elevated_overpass' ||
          activeEnv === 'indoor_tunnel' ||
          activeEnv === 'subway_canyon'
        ) {
          this.triggerModeBannerForMode(physAfter.runMode, activeEnv);
        }
      }
    }

    // Process physics event stream.
    for (let i = 0; i < events.length; i++) {
      this.handlePhysicsEvent(events[i]);
    }

    // Update active boss encounter (external BossBridge or built-in fallback).
    this.stepBoss(dt);

    // Check Story/Unlimited progression triggers.
    this.checkRunProgression(physAfter.distance);

    // Generate track ahead & prune past segments/entities.
    this.ensureTrackGenerated();
    this.pruneBehindPlayer(physAfter.distance);

    this.hudDirty = true;
  }

  private triggerModeBannerForMode(
    mode: RunMode,
    envStyle?: TrackSegment['environmentStyle'],
  ): void {
    if (mode === 'free_fall') {
      this.modeBanner = 'PORTAL DIVE! FLY THROUGH RINGS • DODGE RED MINES';
      this.modeBannerTimer = 2.6;
      this.hudDirty = true;
    } else if (mode === 'web_swing' || envStyle === 'subway_canyon') {
      this.modeBanner = 'SUBWAY CANYON! HOLD TO SWING • RELEASE AT PEAK';
      this.modeBannerTimer = 2.6;
      this.hudDirty = true;
    } else if (mode === 'wall_crawl') {
      this.activeOverrideClip = null;
      this.overrideClipTimerSec = 0;
      this.modeBanner = 'WALL-CRAWL! SWIPE LEFT / RIGHT';
      this.modeBannerTimer = 2.6;
      this.hudDirty = true;
    } else if (envStyle === 'narrow_catwalk') {
      this.modeBanner = 'NARROW CATWALK! STAY IN LANE • JUMP & SLIDE';
      this.modeBannerTimer = 2.6;
      this.hudDirty = true;
    } else if (envStyle === 'elevated_overpass') {
      this.modeBanner = 'FUEL TANK OVERPASS! LAUNCH OFF THE RAMP';
      this.modeBannerTimer = 2.6;
      this.hudDirty = true;
    } else if (envStyle === 'indoor_tunnel') {
      this.modeBanner = 'REACTOR TUNNEL! SLIDE-KICK TROOPERS';
      this.modeBannerTimer = 2.6;
      this.hudDirty = true;
    }
  }

  private handlePhysicsEvent(evt: PhysicsEvent): void {
    this.callbacks.onEvent?.(evt);

    if (this.tutorialActive && this.tutorialCompleteDelay === 0) {
      if (
        this.tutorialStepIndex === 0 &&
        (evt.type === 'dodge_left' ||
          evt.type === 'dodge_right' ||
          evt.type === 'air_dodge_left' ||
          evt.type === 'air_dodge_right')
      ) {
        this.advanceTutorialStep();
      } else if (this.tutorialStepIndex === 1 && evt.type === 'jump') {
        this.advanceTutorialStep();
      } else if (this.tutorialStepIndex === 2 && evt.type === 'slide') {
        this.advanceTutorialStep();
      } else if (this.tutorialStepIndex === 4 && evt.type === 'swing_release') {
        this.completeTutorial();
      }
    }

    switch (evt.type) {
      case 'vial_pickup': {
        const count = Math.max(1, evt.value ?? 1);
        this.vialsRun += count;
        this.score += (evt.scoreDelta ?? 50) * this.getTotalMultiplier();
        this.hudDirty = true;
        break;
      }
      case 'iso8_pickup': {
        const count = Math.max(1, evt.value ?? 1);
        this.iso8Run += count;
        this.score += (evt.scoreDelta ?? 300) * this.getTotalMultiplier();
        if (evt.pickupKind === 'iso_vial') {
          this.incrementCombo(evt.comboDelta ?? 2);
          this.isoCharge += 1;
          if (this.isoCharge >= ISO_CHARGE_MAX) {
            this.isoCharge = 0;
            this.overdriveRemainingSec = OVERDRIVE_DURATION_SEC;
            this.activatePowerUp('shield', OVERDRIVE_DURATION_SEC);
            this.activatePowerUp('magnet', OVERDRIVE_DURATION_SEC);
            this.activatePowerUp('boost2x', OVERDRIVE_DURATION_SEC);
            const bonus = Math.round(1000 * this.getTotalMultiplier());
            this.score += bonus;
            this.setComboTag('OVERDRIVE!');
            this.pushPopup('ISO OVERDRIVE!', `+${bonus}`, 0.5, 0.28, '#c084ff', 'boss', 1200);
          } else {
            this.setComboTag('ISO VIAL!');
            this.pushPopup(
              'ISO-VIAL!',
              `${this.isoCharge}/${ISO_CHARGE_MAX} CHARGE`,
              0.52,
              0.36,
              '#c084ff',
              'bonus',
              820,
            );
          }
          if (this.tutorialActive && this.tutorialCompleteDelay === 0 && this.tutorialStepIndex === 3) {
            this.advanceTutorialStep();
          }
        } else {
          this.pushPopup('ISO-8!', `+${count}`, 0.52, 0.36, '#38d9ff', 'bonus', 760);
        }
        this.hudDirty = true;
        break;
      }
      case 'powerup_pickup': {
        if (evt.powerUpType) {
          this.activatePowerUp(evt.powerUpType);
          const labels: Record<PowerUpType, string> = {
            shield: 'SPIDER-SHIELD!',
            gauntlets: 'WEB-GAUNTLETS!',
            magnet: 'VIAL MAGNET!',
            slowmo: 'SPIDER-SENSE!',
            boost2x: '2X SCORE!',
          };
          this.pushPopup(labels[evt.powerUpType], undefined, 0.5, 0.3, '#48f0ff', 'bonus', 900);
        }
        break;
      }
      case 'ring_pass': {
        const isSpot = getCharacterDef(this.getActiveCharacterId()).perk.type === 'portal_dash';
        const spotMult =
          isSpot && evt.pickupKind === 'portal_orb'
            ? 1 + this.getActivePerkValue()
            : 1;
        this.incrementCombo(evt.comboDelta ?? 3);
        this.setComboTag('PRECISION');
        const pts = Math.round((evt.scoreDelta ?? 500) * spotMult * this.getTotalMultiplier());
        this.score += pts;
        this.pushPopup(
          evt.pickupKind === 'portal_orb' ? 'PORTAL RING!' : 'RING BONUS!',
          `+${pts}`,
          0.5,
          0.34,
          evt.pickupKind === 'portal_orb' ? '#c084ff' : '#ffd43b',
          'bonus',
          850,
        );
        break;
      }
      case 'smash': {
        this.enemiesDefeatedRun += 1;
        const activeDef = getCharacterDef(this.getActiveCharacterId());
        const smashPerkMult =
          activeDef.perk.type === 'gauntlet_power' ? 1 + this.getActivePerkValue() : 1;
        this.incrementCombo(evt.comboDelta ?? 1);
        const pts = Math.round((evt.scoreDelta ?? 250) * smashPerkMult * this.getTotalMultiplier());
        this.score += pts;
        if (evt.reason === 'slide_kick') {
          this.vialsRun += 5;
          this.setComboTag('SLIDE-KICK!');
          this.hudDirty = true;
          this.pushPopup(
            pickRandom(this.rng, ['WHAK!', 'BAM!', 'POW!']),
            `+5 VIALS • +${pts}`,
            0.5,
            0.36,
            '#ffd43b',
            'onomatopoeia',
            760,
          );
        } else if (evt.reason === 'aerial_kick') {
          this.setComboTag('PUNCH KO!');
          this.pushPopup(
            pickRandom(this.rng, ['POW! PUNCH!', 'WHAM! UPPERCUT!', 'BAM! PUNCH KO!']),
            `+${pts}`,
            0.5,
            0.34,
            '#ffe033',
            'onomatopoeia',
            780,
          );
        } else {
          this.setComboTag('HIT');
          this.pushPopup(
            pickRandom(this.rng, ['SMASH!', 'POW!', 'WHAM!']),
            `+${pts}`,
            0.5,
            0.38,
            '#ff9233',
            'hit',
            680,
          );
        }
        break;
      }
      case 'near_miss': {
        this.nearMissStreak += 1;
        this.incrementCombo(evt.comboDelta ?? 1);
        const slowmoBonus = this.hasPowerUp('slowmo') &&
          getCharacterDef(this.getActiveCharacterId()).perk.type === 'slowmo_bonus'
          ? 1.25
          : 1;
        const pts = Math.round((evt.scoreDelta ?? 150) * slowmoBonus * this.getTotalMultiplier());
        this.score += pts;
        if (evt.reason === 'slide_clear') {
          this.setComboTag('SLIDE!');
          this.pushPopup('SLIDE!', `+${pts}`, 0.5, 0.38, '#48f0ff', 'combo', 650);
        } else {
          this.setComboTag('NEAR MISS!');
          this.pushPopup('NEAR MISS!', `+${pts}`, 0.5, 0.4, '#ffd43b', 'combo', 650);
        }
        break;
      }
      case 'shield_break': {
        this.removePowerUp('shield');
        this.pushPopup('SHIELD BREAK!', undefined, 0.5, 0.36, '#38d9ff', 'warning', 780);
        break;
      }
      case 'stumble': {
        // Miles Morales perk: Venom Buffer cushions the first stumble break cleanly!
        if (this.milesBufferAvailable) {
          this.milesBufferAvailable = false;
          this.physics.clearStumble();
          this.pushPopup('VENOM BUFFER!', 'STUMBLE SAVED', 0.5, 0.36, '#ff4866', 'bonus', 820);
        } else {
          const member = this.squad[this.activeSquadIndex];
          if (member) {
            member.hp = Math.max(1, member.hp - 1);
          }
          this.pushPopup('WATCH OUT!', 'STUMBLE', 0.5, 0.36, '#ff4866', 'warning', 760);
        }
        break;
      }
      case 'ko': {
        this.handleActiveSpiderKo(evt.reason ?? 'collision');
        break;
      }
      case 'swing_release': {
        if (evt.peakBonus) {
          this.incrementCombo(1);
          this.setComboTag('PRECISION');
          this.pushPopup('PEAK LAUNCH!', 'THWIP!', 0.5, 0.32, '#ffd43b', 'onomatopoeia', 650);
        }
        break;
      }
      case 'wall_vault': {
        this.pushPopup('VAULT!', undefined, 0.5, 0.34, '#ffffff', 'onomatopoeia', 600);
        break;
      }
      case 'dimension_change': {
        if (evt.dimension) {
          this.dimension = evt.dimension;
          this.callbacks.onDimensionChange?.(evt.dimension);
          this.pushPopup(
            evt.dimension.replace(/_/g, ' ').toUpperCase(),
            'DIMENSION SHIFT',
            0.5,
            0.26,
            '#c084ff',
            'boss',
            1200,
          );
        }
        break;
      }
      default:
        break;
    }
  }

  private handleActiveSpiderKo(reason: string): void {
    const member = this.squad[this.activeSquadIndex];
    if (member) {
      member.hp = 0;
      member.isKo = true;
      member.isActive = false;
    }
    this.combo = 0;
    this.nearMissStreak = 0;
    this.triggerRunGameOver(reason);
  }

  private completeIssueVictory(): void {
    const p = this.physics.getState();
    const thresholds = this.currentIssue.starThresholds;
    const stars: 0 | 1 | 2 | 3 =
      this.score >= thresholds[2]
        ? 3
        : this.score >= thresholds[1]
          ? 2
          : 1;
    this.starsEarned = stars;

    const result = recordIssueComplete(
      this.save,
      this.issueNumber,
      this.score,
      stars,
      p.distance,
      this.vialsRun,
      this.enemiesDefeatedRun,
      this.bossDefeatedId,
    );
    this.save = result.save;
    this.isNewBest = result.isNewBest;
    if (this.iso8Run > 0) {
      this.save = addCurrency(this.save, 0, this.iso8Run);
    }
    this.persistAndNotifySave();
    this.setScreen('victory');
    this.pushPopup('ISSUE CLEAR!', `${stars}★`, 0.5, 0.25, '#ffd43b', 'boss', 1600);
  }

  private triggerRunGameOver(reason: string): void {
    const p = this.physics.getState();
    this.defeatReason = reason;
    const cleanScore = Math.max(0, Math.floor(this.score));

    if (this.isEndless) {
      this.isNewBest = cleanScore > this.save.bestEndlessScore;
      this.save = {
        ...this.save,
        bestEndlessScore: Math.max(this.save.bestEndlessScore, cleanScore),
        stats: {
          ...this.save.stats,
          totalRuns: this.save.stats.totalRuns + 1,
          totalDistance: this.save.stats.totalDistance + Math.max(0, Math.floor(p.distance)),
          totalVialsCollected: this.save.stats.totalVialsCollected + this.vialsRun,
          totalEnemiesDefeated: this.save.stats.totalEnemiesDefeated + this.enemiesDefeatedRun,
        },
        updatedAt: nowEpochMs(),
      };
      this.save = addCurrency(this.save, this.vialsRun, this.iso8Run);
    } else {
      const prevBest = this.save.bestScores[this.issueNumber] ?? 0;
      this.isNewBest = cleanScore > prevBest;
      this.save = {
        ...this.save,
        bestScores: {
          ...this.save.bestScores,
          [this.issueNumber]: Math.max(prevBest, cleanScore),
        },
        stats: {
          ...this.save.stats,
          totalRuns: this.save.stats.totalRuns + 1,
          totalDistance: this.save.stats.totalDistance + Math.max(0, Math.floor(p.distance)),
          totalVialsCollected: this.save.stats.totalVialsCollected + this.vialsRun,
          totalEnemiesDefeated: this.save.stats.totalEnemiesDefeated + this.enemiesDefeatedRun,
        },
        updatedAt: nowEpochMs(),
      };
      this.save = addCurrency(this.save, this.vialsRun, this.iso8Run);
    }
    this.persistAndNotifySave();
    this.setScreen('gameover');
  }

  private checkRunProgression(distance: number): void {
    if (this.tutorialActive) {
      return;
    }
    if (!this.isEndless) {
      const progress = this.targetDistance > 0 ? distance / this.targetDistance : 0;
      const lastPiece = this.currentIssue.setPieces[this.currentIssue.setPieces.length - 1];
      const bossStart = lastPiece ? clamp(lastPiece.startProgress, 0.72, 0.85) : 0.8;
      if (
        this.currentIssue.bossId &&
        !this.bossSpawnedForRun &&
        progress >= bossStart &&
        ((this.physics.getState().runMode === 'rooftop' && !this.physics.getState().isAirborne) ||
          distance >= this.targetDistance)
      ) {
        this.spawnBoss(this.currentIssue.bossId);
      }
      if (distance >= this.targetDistance) {
        // If issue has a boss that is still alive, wait for boss defeat or flurry finish!
        if (this.currentIssue.bossId && this.cachedBossSnapshot && !this.cachedBossSnapshot.isDefeated) {
          return;
        }
        this.completeIssueVictory();
      }
    } else {
      const physState = this.physics.getState();
      if (
        this.score >= this.nextEndlessBossScore &&
        distance >= this.nextEndlessBossMinZ &&
        !this.cachedBossSnapshot &&
        physState.runMode === 'rooftop' &&
        !physState.isAirborne
      ) {
        const villain = this.endlessBossOrder[this.endlessBossIndex % this.endlessBossOrder.length];
        this.endlessBossIndex += 1;
        this.nextEndlessBossScore = computeNextEndlessBossScore(this.nextEndlessBossScore, this.score);
        this.spawnBoss(villain);
      }
    }
  }

  private isBossFightActive(): boolean {
    return Boolean(this.cachedBossSnapshot && !this.cachedBossSnapshot.isDefeated);
  }

  private clearTrackAheadForBoss(playerDist: number): void {
    this.obstacles = this.obstacles.filter((o) => o.isProjectile || o.z < playerDist - 0.5);
    this.pickups = this.pickups.filter((pk) => pk.collected || pk.z < playerDist - 0.5);

    if (this.physics.getState().runMode !== 'rooftop') {
      this.physics.setMode('rooftop');
    }

    const activeSeg = this.segments.find((s) => s.startZ <= playerDist && s.endZ > playerDist);
    let currentElev = activeSeg ? activeSeg.deckY : this.physics.getState().lastGroundY;
    for (const seg of this.segments) {
      if (seg.endZ <= playerDist) {
        continue;
      }
      if (seg.startZ <= playerDist && seg.endZ > playerDist) {
        seg.mode = 'rooftop';
        seg.environmentStyle = 'rooftop';
        seg.openLanes = undefined;
        seg.hasBlastDoor = false;
        seg.hasTunnelExitPortal = false;
        seg.hasOrangeTankRamp = false;
        if (
          seg.hasGap &&
          seg.gapStartOffset !== undefined &&
          seg.startZ + seg.gapStartOffset > playerDist - 2
        ) {
          seg.hasGap = false;
          seg.gapStartOffset = undefined;
          seg.gapLength = undefined;
        }
        const surfY = this.segmentYAt(seg, playerDist);
        const phys = this.physics.getState();
        if (phys.isAirborne && phys.y < surfY) {
          this.physics.groundAt(surfY);
        }
        currentElev = seg.deckY;
        continue;
      }
      if (seg.startZ > playerDist) {
        seg.mode = 'rooftop';
        seg.environmentStyle = 'rooftop';
        seg.hasGap = false;
        seg.gapStartOffset = undefined;
        seg.gapLength = undefined;
        seg.openLanes = undefined;
        seg.hasBlastDoor = false;
        seg.hasTunnelExitPortal = false;
        seg.hasOrangeTankRamp = false;
        seg.elevation = currentElev;
        seg.deckY = currentElev;
        this.populateBossArenaSegment(seg);
      }
    }
    this.currentElevation = currentElev;
  }

  private spawnBoss(bossId: CharacterId): void {
    this.bossSpawnedForRun = true;
    this.bossDefeatedId = undefined;
    const def = getCharacterDef(bossId);
    const profile = def.bossProfile;
    this.bossIntroTimerSec = BOSS_INTRO_DURATION_SEC;
    const playerDist = this.physics.getState().distance;
    this.clearTrackAheadForBoss(playerDist);

    if (this.bossBridge) {
      this.bossBridge.spawnBoss(bossId, {
        issueNumber: this.issueNumber,
        playerDistance: playerDist,
        dimension: this.dimension,
      });
      this.cachedBossSnapshot = this.bossBridge.getSnapshot();
    } else {
      const maxHp = profile?.maxHp ?? 120;
      const maxBars = profile?.phases ?? 3;
      this.internalBoss = {
        characterId: bossId,
        name: def.name,
        shortName: def.shortName,
        phase: 'intro',
        hp: maxHp,
        maxHp,
        maxBars,
        currentBar: maxBars,
        telegraphType: profile?.projectileLabel ?? 'ATTACK',
        telegraphLane: 0,
        telegraphProgress: 0,
        attackCooldown: 1.6,
        counterWindowOpen: false,
        flurryTimeLeft: BOSS_FLURRY_DURATION_SEC,
        flurryDuration: BOSS_FLURRY_DURATION_SEC,
        flurryTaps: 0,
        flurryTargetTaps: profile?.flurryTarget ?? 10,
        distanceFromPlayer: 22,
        isDefeated: false,
        accentColor: def.accentColor,
        tagline: profile?.tagline,
        phaseTimer: BOSS_INTRO_DURATION_SEC,
      };
      this.syncInternalBossSnapshot();
    }

    this.pushPopup(
      `${def.name.toUpperCase()}!`,
      profile?.tagline ?? 'BOSS SHOWDOWN',
      0.5,
      0.24,
      def.accentColor,
      'boss',
      1700,
    );
    this.setScreen('boss_intro');
  }

  private stepBoss(dt: number): void {
    const p = this.physics.getState();

    if (this.bossBridge) {
      const snap = this.bossBridge.update(dt, {
        playerDistance: p.distance,
        playerLane: p.lane,
        playerY: p.y,
        isSliding: p.isSliding,
        isAirborne: p.isAirborne,
        isAttacking: p.isAttacking,
        shieldActive: this.hasPowerUp('shield'),
        invulnerable: this.isPlayerInvulnerable(),
      });
      const spawned = this.bossBridge.consumeSpawnedObstacles?.();
      if (spawned && spawned.length > 0) {
        this.obstacles.push(...spawned);
      }
      const bossHit = this.bossBridge.consumeHitPlayer?.();
      if (bossHit?.hit) {
        if (this.hasPowerUp('shield')) {
          this.removePowerUp('shield');
          this.postTagInvulnSec = Math.max(this.postTagInvulnSec, 1.4);
          this.pushPopup('SHIELD BREAK!', undefined, 0.5, 0.36, '#38d9ff', 'warning', 760);
        } else if (!this.isPlayerInvulnerable()) {
          if (this.milesBufferAvailable) {
            this.milesBufferAvailable = false;
            this.postTagInvulnSec = Math.max(this.postTagInvulnSec, 1.8);
            this.pushPopup('VENOM BUFFER!', 'BOSS HIT SAVED', 0.5, 0.36, '#ff4866', 'bonus', 900);
          } else {
            const member = this.squad[this.activeSquadIndex];
            if (member && member.hp > 1) {
              member.hp = 1;
              this.postTagInvulnSec = Math.max(this.postTagInvulnSec, 1.8);
              this.setOverrideClip('stumble', 0.45);
              this.combo = Math.floor(this.combo * 0.5);
              this.pushPopup('WATCH OUT!', 'BOSS HIT — RECOVER!', 0.5, 0.36, '#ff4866', 'warning', 920);
            } else {
              this.handleActiveSpiderKo(bossHit.reason ?? 'boss_attack');
            }
          }
        }
      }
      this.cachedBossSnapshot = snap;
      if (snap?.phase === 'flurry' && this.screen === 'playing') {
        this.setScreen('boss_flurry');
      } else if (snap?.isDefeated && !this.bossDefeatedId) {
        this.handleBossDefeated();
      }
      return;
    }

    const boss = this.internalBoss;
    if (!boss || boss.isDefeated) {
      return;
    }

    boss.phaseTimer = Math.max(0, boss.phaseTimer - dt);

    if (boss.phase === 'approach') {
      if (boss.phaseTimer === 0) {
        boss.phase = 'attack';
        boss.attackCooldown = 1.6;
        boss.telegraphProgress = 0;
        boss.telegraphLane = pickRandom(this.rng, [-1, 0, 1] as const);
      }
    } else if (boss.phase === 'attack') {
      boss.attackCooldown -= dt;
      boss.telegraphProgress = clamp(1 - boss.attackCooldown / 1.6, 0, 1);
      if (boss.attackCooldown <= 0) {
        // Spawn a telegraphed boss projectile ahead and open counter window periodically.
        const projKind: ObstacleKind =
          boss.characterId === 'green_goblin'
            ? 'pumpkin_bomb'
            : boss.characterId === 'the_spot'
              ? 'spot_portal'
              : boss.characterId === 'doc_ock'
                ? 'tentacle_slam'
                : 'laser_web_wall';
        const lane: LaneIndex =
          boss.telegraphLane === 'all' || boss.telegraphLane === 'overhead' || boss.telegraphLane === undefined
            ? 0
            : boss.telegraphLane;
        this.obstacles.push(this.createObstacle(projKind, lane, p.distance + 28, p.lastGroundY));

        boss.phase = 'vulnerable';
        boss.counterWindowOpen = true;
        boss.phaseTimer = 1.45;
        boss.telegraphProgress = 1;
        this.pushPopup('COUNTER!', 'SPACE / TAP', 0.5, 0.28, '#48f0ff', 'counter', 1100);
      }
    } else if (boss.phase === 'vulnerable') {
      if (boss.phaseTimer === 0) {
        boss.counterWindowOpen = false;
        boss.phase = 'attack';
        boss.attackCooldown = 1.8;
        boss.telegraphProgress = 0;
        boss.telegraphLane = pickRandom(this.rng, [-1, 0, 1] as const);
      }
    } else if (boss.phase === 'stagger') {
      if (boss.phaseTimer === 0) {
        boss.phase = 'attack';
        boss.attackCooldown = 1.6;
        boss.telegraphProgress = 0;
        boss.telegraphLane = pickRandom(this.rng, [-1, 0, 1] as const);
      }
    }

    this.syncInternalBossSnapshot();
  }

  private stepBossDuringFlurry(dt: number): void {
    if (this.bossBridge) {
      const p = this.physics.getState();
      const snap = this.bossBridge.update(dt, {
        playerDistance: p.distance,
        playerLane: p.lane,
        playerY: p.y,
        isSliding: false,
        isAirborne: false,
        isAttacking: true,
        shieldActive: this.hasPowerUp('shield'),
        invulnerable: true,
      });
      this.cachedBossSnapshot = snap;
      if (snap?.isDefeated) {
        this.handleBossDefeated();
      }
      return;
    }

    const boss = this.internalBoss;
    if (!boss || boss.phase !== 'flurry') {
      return;
    }
    boss.flurryTimeLeft = Math.max(0, boss.flurryTimeLeft - dt);
    if (boss.flurryTimeLeft === 0) {
      boss.hp = 0;
      boss.currentBar = 0;
      boss.phase = 'defeated';
      boss.isDefeated = true;
      this.syncInternalBossSnapshot();
      this.handleBossDefeated();
    } else {
      this.syncInternalBossSnapshot();
    }
  }

  private damageActiveBoss(amount: number): void {
    if (this.bossBridge) {
      this.bossBridge.damageBoss(amount);
      this.cachedBossSnapshot = this.bossBridge.getSnapshot();
      if (this.cachedBossSnapshot?.isDefeated) {
        this.handleBossDefeated();
      } else if (this.cachedBossSnapshot?.phase === 'flurry') {
        this.setScreen('boss_flurry');
      }
      return;
    }
    const boss = this.internalBoss;
    if (!boss || boss.isDefeated) return;
    boss.hp = Math.max(0, boss.hp - amount);
    boss.currentBar = Math.max(0, Math.ceil((boss.hp / boss.maxHp) * boss.maxBars));
    if (boss.hp === 0) {
      boss.phase = 'defeated';
      boss.isDefeated = true;
      this.syncInternalBossSnapshot();
      this.handleBossDefeated();
    } else if (boss.hp <= Math.ceil(boss.maxHp / boss.maxBars)) {
      boss.phase = 'flurry';
      boss.flurryTimeLeft = BOSS_FLURRY_DURATION_SEC;
      this.syncInternalBossSnapshot();
      this.setScreen('boss_flurry');
    } else {
      this.syncInternalBossSnapshot();
    }
  }

  private forceBossFlurry(): void {
    if (this.bossBridge) {
      this.bossBridge.triggerFlurry();
      this.cachedBossSnapshot = this.bossBridge.getSnapshot();
      this.setScreen('boss_flurry');
      return;
    }
    if (!this.internalBoss) {
      this.spawnBoss(this.currentIssue.bossId ?? 'green_goblin');
    }
    if (this.internalBoss) {
      this.internalBoss.phase = 'flurry';
      this.internalBoss.flurryTimeLeft = BOSS_FLURRY_DURATION_SEC;
      this.internalBoss.flurryTaps = 0;
      this.syncInternalBossSnapshot();
      this.setScreen('boss_flurry');
    }
  }

  private handleBossDefeated(): void {
    const bossId = this.cachedBossSnapshot?.characterId;
    if (!bossId) return;
    this.bossDefeatedId = bossId;
    const activeMember = this.squad[this.activeSquadIndex];
    if (activeMember) {
      activeMember.hp = activeMember.maxHp;
    }
    const bonusPts = Math.round(3500 * this.getTotalMultiplier());
    this.score += bonusPts;
    this.vialsRun += 50;
    this.iso8Run += 2;
    this.pushPopup('KO! BOSS DEFEATED!', `+${bonusPts}`, 0.5, 0.24, '#ffd43b', 'boss', 1600);

    if (!this.isEndless) {
      this.completeIssueVictory();
    } else {
      if (isBossCharacter(bossId)) {
        this.save = recordBossDefeat(this.save, bossId);
        this.persistAndNotifySave();
      }
      this.bossBridge?.clear();
      this.internalBoss = null;
      this.cachedBossSnapshot = null;
      this.bossDefeatedId = undefined;

      const defeatDist = this.physics.getState().distance;
      this.nextEndlessBossMinZ = defeatDist + ENDLESS_POST_BOSS_NORMAL_RUN_M;
      if (this.score >= this.nextEndlessBossScore) {
        this.nextEndlessBossScore = computeNextEndlessBossScore(this.nextEndlessBossScore, this.score);
      }

      const keepCutoff = defeatDist + 55;
      const keptSegments = this.segments.filter((s) => s.startZ <= keepCutoff);
      if (keptSegments.length > 0 && keptSegments.length < this.segments.length) {
        const lastKept = keptSegments[keptSegments.length - 1];
        this.segments = keptSegments;
        this.generatedEndZ = lastKept.endZ;
        this.currentElevation = lastKept.deckY;
        this.obstacles = this.obstacles.filter((o) => o.z <= lastKept.endZ);
        this.pickups = this.pickups.filter((pk) => pk.z <= lastKept.endZ);
        this.ensureTrackGenerated();
      }
      this.setScreen('playing');
    }
  }

  private tryCounterIfWindowOpen(): boolean {
    if (this.cachedBossSnapshot?.counterWindowOpen) {
      return this.triggerBossCounterInput();
    }
    return false;
  }

  private getBossTimeScale(): number {
    if (this.bossBridge?.getTimeScale) {
      return clamp(this.bossBridge.getTimeScale(), 0.2, 1.0);
    }
    if (this.internalBoss?.counterWindowOpen) {
      return 0.45;
    }
    return 1.0;
  }

  private syncInternalBossSnapshot(): void {
    const b = this.internalBoss;
    if (!b) {
      this.cachedBossSnapshot = null;
      return;
    }
    this.cachedBossSnapshot = {
      characterId: b.characterId,
      name: b.name,
      shortName: b.shortName,
      phase: b.phase,
      hp: b.hp,
      maxHp: b.maxHp,
      maxBars: b.maxBars,
      currentBar: b.currentBar,
      telegraphType: b.telegraphType,
      telegraphLane: b.telegraphLane,
      telegraphProgress: b.telegraphProgress,
      attackCooldown: b.attackCooldown,
      counterWindowOpen: b.counterWindowOpen,
      flurryTimeLeft: b.flurryTimeLeft,
      flurryDuration: b.flurryDuration,
      flurryTaps: b.flurryTaps,
      flurryTargetTaps: b.flurryTargetTaps,
      distanceFromPlayer: b.distanceFromPlayer,
      isDefeated: b.isDefeated,
      accentColor: b.accentColor,
      tagline: b.tagline,
    };
  }

  private resetRunState(startSpeed: number, seed: number, keepTutorial = false): void {
    this.rng = createRng(seed);
    this.score = 0;
    this.vialsRun = 0;
    this.iso8Run = 0;
    this.isoCharge = 0;
    this.overdriveRemainingSec = 0;
    this.enemiesDefeatedRun = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimerSec = 0;
    this.comboTag = '';
    this.comboTagTimer = 0;
    this.nearMissStreak = 0;
    this.elapsedSec = 0;
    this.defeatReason = undefined;
    this.isNewBest = false;
    this.starsEarned = 0;
    this.postTagInvulnSec = 0;
    this.tagSwapCooldownSec = 0;
    this.activePowerUps = [];
    this.popups = [];
    this.nextMilestoneDistance = 500;
    this.milestoneBanner = undefined;
    this.milestoneBannerTimer = 0;
    this.modeBanner = undefined;
    this.modeBannerTimer = 0;
    this.lastModeForBanner = 'rooftop';
    this.lastEnvStyleForBanner = 'rooftop';
    this.rooftopEnvCycleIndex = 0;
    this.catwalkLaneCycle = 0;
    this.activeOverrideClip = null;
    this.overrideClipTimerSec = 0;
    this.bossSpawnedForRun = false;
    this.bossDefeatedId = undefined;
    this.internalBoss = null;
    this.cachedBossSnapshot = null;
    this.bossBridge?.clear();
    this.accumulator = 0;
    this.input.reset();
    if (!keepTutorial) {
      this.tutorialActive = false;
      this.tutorialStepIndex = 0;
      this.tutorialSwingTransitioned = false;
      this.tutorialCompleteDelay = 0;
      this.tutorialIsoSpawnedAt = -999;
    }

    this.initSquadFromSave();
    this.physics.reset(this.dimension, startSpeed);

    // Apply starter perks cleanly (Iron Spider shield, Miles Venom Buffer).
    const activeDef = getCharacterDef(this.getActiveCharacterId());
    if (activeDef.perk.type === 'starting_shield') {
      const lvl = getCharacterLevel(this.save, activeDef.id);
      this.activatePowerUp('shield', 12 + (lvl - 1) * 2);
    }
    this.milesBufferAvailable = activeDef.perk.type === 'combo_shield';

    this.seedInitialTrack();
  }

  private setComboTag(tag: string): void {
    this.comboTag = tag;
    this.comboTagTimer = COMBO_TAG_DURATION_SEC;
    this.hudDirty = true;
  }

  private advanceTutorialStep(): void {
    if (!this.tutorialActive || this.tutorialCompleteDelay > 0) {
      return;
    }
    const p = this.physics.getState();
    this.tutorialStepIndex = Math.min(TUTORIAL_STEPS.length - 1, this.tutorialStepIndex + 1);
    const step = TUTORIAL_STEPS[this.tutorialStepIndex];
    this.pushPopup(
      `STEP ${step.index}/${step.total}`,
      step.title,
      0.5,
      0.24,
      step.action === 'iso' ? '#c084ff' : '#48f0ff',
      'bonus',
      1150,
    );

    if (this.tutorialStepIndex === 2) {
      // Drop a friendly slide-kick trooper ahead in the player's current lane.
      this.obstacles.push(this.createObstacle('block_full', p.lane, p.distance + 20, 0));
    } else if (this.tutorialStepIndex === 3) {
      this.spawnTutorialIsoRow(p.distance + 18);
    } else if (this.tutorialStepIndex === 4 && !this.tutorialSwingTransitioned) {
      this.transitionTutorialToSwing(p.distance);
    }
    this.hudDirty = true;
  }

  private spawnTutorialIsoRow(z: number): void {
    this.tutorialIsoSpawnedAt = z;
    for (const lane of [-1, 0, 1] as const) {
      this.pickups.push(this.createPickup('iso_vial', lane, z, 1.15, undefined, 1));
    }
    this.pickups.push(this.createPickup('iso_vial', 0, z + 3.2, 1.15, undefined, 1));
    this.pickups.push(this.createPickup('iso_vial', 0, z + 6.4, 1.15, undefined, 1));
  }

  private transitionTutorialToSwing(playerDist: number): void {
    this.tutorialSwingTransitioned = true;
    const startZ = Math.floor(playerDist);
    // Replace segments ahead of the player with a clean subway_canyon swing practice lane.
    this.segments = this.segments.filter((s) => s.endZ <= startZ);
    const swingSeg: TrackSegment = {
      id: this.nextSegmentId++,
      index: this.nextSegmentIndex++,
      startZ,
      length: 140,
      endZ: startZ + 140,
      mode: 'web_swing',
      dimension: this.dimension,
      hasGap: false,
      laneWidth: 2.6,
      roadWidth: 8.4,
      elevation: 0,
      deckY: 0,
      propsSeed: Math.floor(this.rng() * 100000),
      hasWebAnchor: true,
      environmentStyle: 'subway_canyon',
    };
    this.segments.push(swingSeg);
    this.generatedEndZ = swingSeg.endZ;
    this.obstacles = this.obstacles.filter((o) => o.z < startZ);
    this.pickups = this.pickups.filter((pk) => pk.z < startZ);
    this.populateWebSwingSegment(swingSeg);
    const modeEvt = this.physics.setMode('web_swing');
    if (modeEvt) {
      this.callbacks.onEvent?.(modeEvt);
    }
  }

  private maintainTutorialProps(playerDist: number): void {
    if (!this.tutorialActive || this.tutorialCompleteDelay > 0) {
      return;
    }
    if (this.tutorialStepIndex === 3) {
      const hasUpcomingIso = this.pickups.some(
        (pk) => !pk.collected && pk.kind === 'iso_vial' && pk.z >= playerDist - 1 && pk.z <= playerDist + 32,
      );
      if (!hasUpcomingIso && playerDist >= this.tutorialIsoSpawnedAt - 4) {
        this.spawnTutorialIsoRow(playerDist + 18);
      }
    } else if (this.tutorialStepIndex === 4 && !this.tutorialSwingTransitioned) {
      this.transitionTutorialToSwing(playerDist);
    }
  }

  private completeTutorial(): void {
    if (!this.tutorialActive || this.tutorialCompleteDelay > 0) {
      return;
    }
    this.tutorialStepIndex = TUTORIAL_STEPS.length;
    this.tutorialCompleteDelay = TUTORIAL_COMPLETE_DELAY_SEC;
    this.save = setTutorialCompleted(this.save, true);
    this.save = addCurrency(this.save, 50, 2);
    this.persistAndNotifySave();
    this.pushPopup(
      'TUTORIAL COMPLETE!',
      '+50 VIALS • +2 ISO-8',
      0.5,
      0.24,
      '#ffd43b',
      'boss',
      1800,
    );
    this.hudDirty = true;
  }

  private initSquadFromSave(): void {
    const activeId: CharacterId = this.save.activeSquad[0] ?? 'miles_morales';
    const def = getCharacterDef(activeId);
    this.squad = [
      {
        id: activeId,
        level: getCharacterLevel(this.save, activeId),
        hp: 2,
        maxHp: 2,
        isKo: false,
        isActive: true,
        perkLabel: def.perk.label,
        multiplier: getCharacterMultiplier(this.save, activeId),
      },
    ];
    this.activeSquadIndex = 0;
  }

  private getActiveCharacterId(): CharacterId {
    return this.squad[this.activeSquadIndex]?.id ?? 'miles_morales';
  }

  private getActivePerkValue(): number {
    const id = this.getActiveCharacterId();
    const def = getCharacterDef(id);
    const lvl = getCharacterLevel(this.save, id);
    return def.perk.value + (lvl - 1) * def.perk.perLevel;
  }

  private getComboWindowSec(): number {
    const id = this.getActiveCharacterId();
    const def = getCharacterDef(id);
    const bonus = def.perk.type === 'combo_shield' ? this.getActivePerkValue() : 0;
    return BASE_COMBO_WINDOW_SEC + bonus;
  }

  private getTotalMultiplier(): number {
    const base = getSquadMultiplier(this.save);
    const comboBonus = 1 + Math.min(4, Math.floor(this.combo / 4) * 0.25);
    const boost2x = this.hasPowerUp('boost2x') ? 2.0 : 1.0;
    const def = getCharacterDef(this.getActiveCharacterId());
    const speedPerk =
      def.perk.type === 'speed_multiplier'
        ? 1 + clamp((this.physics.getState().speed - 24) / 30, 0, 1) * this.getActivePerkValue()
        : 1.0;
    const docPerk =
      def.perk.type === 'score_boost' && this.combo >= 3
        ? 1 + this.getActivePerkValue()
        : 1.0;
    return Number((base * comboBonus * boost2x * speedPerk * docPerk).toFixed(2));
  }

  private incrementCombo(delta: number): void {
    this.combo += Math.max(1, delta);
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }
    this.comboTimerSec = this.getComboWindowSec();
  }

  private hasPowerUp(type: PowerUpType): boolean {
    return this.activePowerUps.some((p) => p.type === type && p.remainingSec > 0);
  }

  private activatePowerUp(type: PowerUpType, customDurationSec?: number): void {
    const def = getCharacterDef(this.getActiveCharacterId());
    let duration = customDurationSec ?? POWERUP_DURATIONS[type];
    if (type === 'slowmo' && def.perk.type === 'slowmo_bonus') {
      duration += this.getActivePerkValue();
    }
    const existing = this.activePowerUps.find((p) => p.type === type);
    if (existing) {
      existing.remainingSec = duration;
      existing.durationSec = duration;
      return;
    }
    if (this.activePowerUps.length >= MAX_ACTIVE_POWERUPS) {
      this.activePowerUps.shift();
    }
    this.activePowerUps.push({
      type,
      remainingSec: duration,
      durationSec: duration,
    });
  }

  private removePowerUp(type: PowerUpType): void {
    this.activePowerUps = this.activePowerUps.filter((p) => p.type !== type);
  }

  private tickPowerUps(dt: number): void {
    for (let i = this.activePowerUps.length - 1; i >= 0; i--) {
      const pu = this.activePowerUps[i];
      pu.remainingSec = Math.max(0, pu.remainingSec - dt);
      if (pu.remainingSec === 0) {
        this.activePowerUps.splice(i, 1);
      }
    }
  }

  private isPlayerInvulnerable(): boolean {
    return (
      this.tutorialActive ||
      this.manualInvulnerable ||
      this.postTagInvulnSec > 0 ||
      this.physics.getState().internalInvulnTimer > 0
    );
  }

  private canTagSwap(): boolean {
    return false;
  }

  private computeTargetSpeed(distance: number): number {
    if (this.tutorialActive) {
      return TUTORIAL_SPEED;
    }
    if (this.isEndless) {
      if (distance <= ENDLESS_SPEED_RAMP_DISTANCE) {
        const t = clamp(distance / ENDLESS_SPEED_RAMP_DISTANCE, 0, 1);
        return ENDLESS_SPEED_BASE + (ENDLESS_SPEED_RAMP_TARGET - ENDLESS_SPEED_BASE) * Math.pow(t, 0.9);
      }
      const extra = (distance - ENDLESS_SPEED_RAMP_DISTANCE) * ENDLESS_SPEED_TAIL_PER_M;
      return Math.min(ENDLESS_SPEED_MAX, ENDLESS_SPEED_RAMP_TARGET + extra);
    }
    const progress = this.targetDistance > 0 ? clamp(distance / this.targetDistance, 0, 1) : 0;
    return this.currentIssue.speedBase + (this.currentIssue.speedMax - this.currentIssue.speedBase) * progress;
  }

  private shuffleInPlace<T>(rng: () => number, items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  private setScreen(next: GameScreenState): void {
    if (this.screen === next) return;
    const prev = this.screen;
    this.screen = next;
    this.hudDirty = true;
    this.callbacks.onScreenChange?.(next, prev);
  }

  private setOverrideClip(clip: PlayableClipName, durationSec: number): void {
    this.activeOverrideClip = clip;
    this.overrideClipTimerSec = durationSec;
  }

  private dismissBossIntro(): void {
    if (this.screen !== 'boss_intro') {
      return;
    }
    this.bossIntroTimerSec = 0;
    if (this.bossBridge?.skipIntro) {
      this.bossBridge.skipIntro();
      this.cachedBossSnapshot = this.bossBridge.getSnapshot();
    }
    if (this.internalBoss && this.internalBoss.phase === 'intro') {
      this.internalBoss.phase = 'approach';
      this.internalBoss.phaseTimer = 1.2;
      this.syncInternalBossSnapshot();
    }
    this.setScreen('playing');
  }

  private handleImmediateAction(action: InputAction): void {
    if (action === 'pause') {
      if (this.screen === 'paused') {
        this.input.consumeBuffered(['pause']);
        this.resume();
      } else if (
        this.screen === 'playing' ||
        this.screen === 'boss_intro' ||
        this.screen === 'boss_flurry' ||
        this.screen === 'tag_in'
      ) {
        this.input.consumeBuffered(['pause']);
        this.pause();
      }
      return;
    }
    if (action === 'flurry_tap' && this.screen === 'boss_flurry') {
      this.input.consumeBuffered(['flurry_tap']);
      this.triggerFlurryTap();
      this.flushHudIfNeeded(true);
      return;
    }
    if (action === 'confirm' && this.screen === 'boss_intro') {
      this.input.consumeBuffered(['confirm']);
      this.dismissBossIntro();
      this.flushHudIfNeeded(true);
    }
  }

  private checkPauseInput(): void {
    if (this.screen === 'playing' || this.screen === 'boss_intro' || this.screen === 'boss_flurry') {
      const p = this.input.consumeBuffered(['pause']);
      if (p === 'pause') {
        this.pause();
      }
    }
  }

  private consumeMenuShortcuts(): void {
    if (this.screen === 'paused') {
      const act = this.input.consumeBuffered(['pause', 'confirm']);
      if (act === 'pause' || act === 'confirm') {
        this.resume();
      }
    } else {
      this.input.consumeBuffered(['pause']);
    }
  }

  private pushPopup(
    text: string,
    subtext: string | undefined,
    x: number,
    y: number,
    color: string,
    style: ComicPopupStyle,
    durationMs: number,
  ): void {
    if (!this.save.settings.comicPopups) {
      return;
    }
    const popup: ComicPopup = {
      id: `pop_${this.nextPopupId++}`,
      text,
      subtext,
      x,
      y,
      color,
      strokeColor: '#111111',
      scale: style === 'boss' ? 1.25 : 1.0,
      createdAt: nowEpochMs(),
      durationMs,
      style,
    };
    this.popups.push(popup);
    if (this.popups.length > 8) {
      this.popups.shift();
    }
    this.callbacks.onPopup?.(popup);
    this.hudDirty = true;
  }

  private prunePopups(): void {
    const now = nowEpochMs();
    const before = this.popups.length;
    this.popups = this.popups.filter((p) => now - p.createdAt < p.durationMs);
    if (this.popups.length !== before) {
      this.hudDirty = true;
    }
  }

  private buildInputContext() {
    const p = this.physics.getState();
    const hasLowBarrierInRange = this.obstacles.some(
      (obs) =>
        !obs.destroyed &&
        obs.requiresJump &&
        obs.z >= p.distance - 0.3 &&
        obs.z <= p.distance + 6.5 &&
        (obs.lane === 'all' || obs.lane === p.lane),
    );
    const hasAttackableInRange =
      !hasLowBarrierInRange &&
      this.obstacles.some(
        (obs) =>
          !obs.destroyed &&
          (obs.requiresAttack || obs.kind === 'drone_hover' || obs.kind === 'turret_red') &&
          obs.z >= p.distance &&
          obs.z <= p.distance + 6.5 &&
          (obs.lane === 'all' || obs.lane === p.lane),
      );
    return {
      screen: this.screen,
      runMode: p.runMode,
      bossCounterWindowOpen: Boolean(this.cachedBossSnapshot?.counterWindowOpen),
      hasAttackableInRange,
      isAirborne: p.isAirborne,
      isInSwingZone: p.runMode === 'web_swing',
    };
  }

  private persistAndNotifySave(): void {
    if (this.persistSaveEnabled) {
      saveSave(this.save);
    }
    this.callbacks.onSaveChange?.(this.save);
  }

  private flushHudIfNeeded(force: boolean): void {
    if (force || (this.hudDirty && this.hudEmitAccum >= HUD_UPDATE_INTERVAL_SEC)) {
      this.hudEmitAccum = 0;
      this.hudDirty = false;
      this.callbacks.onHudUpdate?.(this.getHudSnapshot());
    }
  }

  // ---------- Procedural Track & Iconic Formation Generator ----------

  private seedInitialTrack(): void {
    this.segments = [];
    this.obstacles = [];
    this.pickups = [];
    this.nextSegmentId = 1;
    this.nextSegmentIndex = 0;
    this.nextEntityId = 1;
    this.generatedEndZ = 0;
    this.currentElevation = 0;
    this.rowCounter = 0;
    this.lastJumpObstacleZ = -999;
    this.activePortalDistance = undefined;
    this.rooftopStretchCount = 1;
    this.rooftopSegmentsSinceTunnel = 1;
    this.inRooftopStretch = true;

    // Clean safe runway opening segment so first 1.5s feel welcoming & iconic!
    const introSeg: TrackSegment = {
      id: this.nextSegmentId++,
      index: this.nextSegmentIndex++,
      startZ: 0,
      length: 56,
      endZ: 56,
      mode: 'rooftop',
      dimension: this.dimension,
      hasGap: false,
      laneWidth: 2.6,
      roadWidth: 8.4,
      elevation: 0,
      deckY: 0,
      propsSeed: Math.floor(this.rng() * 100000),
      environmentStyle: 'rooftop',
    };
    this.segments.push(introSeg);
    this.generatedEndZ = introSeg.endZ;

    // Iconic opening streak of glowing Yellow Vials guiding the eye forward!
    for (let i = 0; i < 6; i++) {
      this.pickups.push(this.createPickup('vial', 0, 14 + i * 3.0, 1.1, introSeg.id, 1));
    }

    this.ensureTrackGenerated();
  }

  private resolveSetPieceAt(z: number): { mode: RunMode; dimension: DimensionId; marker?: SetPieceMarker } {
    if (this.isEndless) {
      if (z >= this.nextEndlessPortalZ) {
        this.endlessDimensionIndex = (this.endlessDimensionIndex + 1) % this.endlessDimensionOrder.length;
        const nextDim = this.endlessDimensionOrder[this.endlessDimensionIndex];
        this.activePortalDistance = z;
        this.nextEndlessPortalZ = z + ENDLESS_PORTAL_INTERVAL_M;
        return { mode: 'free_fall', dimension: nextDim };
      }
      const cyclePos = Math.floor(z / 130) % 4;
      const mode: RunMode =
        cyclePos === 1 ? 'web_swing' : cyclePos === 3 ? 'wall_crawl' : 'rooftop';
      return { mode, dimension: this.endlessDimensionOrder[this.endlessDimensionIndex] };
    }

    const progress = this.targetDistance > 0 ? clamp(z / this.targetDistance, 0, 0.999) : 0;
    const marker = this.currentIssue.setPieces.find(
      (sp) => progress >= sp.startProgress && progress < sp.endProgress,
    );
    return {
      mode: marker?.mode ?? 'rooftop',
      dimension: marker?.dimensionOverride ?? this.currentIssue.dimension,
      marker,
    };
  }

  private ensureTrackGenerated(): void {
    const playerDist = this.physics.getState().distance;
    while (this.generatedEndZ < playerDist + TRACK_LOOKAHEAD_M) {
      const startZ = this.generatedEndZ;
      const prevSeg = this.segments[this.segments.length - 1];

      // Calm flat tutorial segments so the 5-step training run never drops the player into a gap or hazard wall.
      if (this.tutorialActive) {
        const mode: RunMode = this.tutorialStepIndex >= 4 ? 'web_swing' : 'rooftop';
        const length = mode === 'web_swing' ? 80 : 52;
        const envStyle: TrackSegment['environmentStyle'] =
          mode === 'web_swing' ? 'subway_canyon' : 'rooftop';
        const seg: TrackSegment = {
          id: this.nextSegmentId++,
          index: this.nextSegmentIndex++,
          startZ,
          length,
          endZ: startZ + length,
          mode,
          dimension: this.dimension,
          hasGap: false,
          laneWidth: 2.6,
          roadWidth: 8.4,
          elevation: 0,
          deckY: 0,
          propsSeed: Math.floor(this.rng() * 100000),
          hasWebAnchor: mode === 'web_swing',
          environmentStyle: envStyle,
        };
        this.segments.push(seg);
        this.generatedEndZ = seg.endZ;
        if (mode === 'web_swing') {
          this.populateWebSwingSegment(seg);
        } else {
          for (let z = seg.startZ + 8; z < seg.endZ - 4; z += 5.5) {
            this.pickups.push(this.createPickup('vial', 0, z, 1.1, seg.id, 1));
          }
        }
        continue;
      }

      const bossArena = this.isBossFightActive();
      const spec = this.resolveSetPieceAt(startZ);
      const mode: RunMode = bossArena ? 'rooftop' : spec.mode;
      const dim = spec.dimension;

      const length =
        mode === 'rooftop'
          ? 44 + Math.floor(this.rng() * 14)
          : mode === 'web_swing'
            ? 60
            : mode === 'wall_crawl'
              ? 56
              : 54;

      let environmentStyle: TrackSegment['environmentStyle'] = 'rooftop';
      let hasBlastDoor = false;
      let hasTunnelExitPortal = false;
      let hasOrangeTankRamp = false;
      let hasGlassRunway = false;
      let openLanes: LaneIndex[] | undefined;

      const comingFromSpecialMode = Boolean(prevSeg && prevSeg.mode !== 'rooftop');
      const comingFromGap = Boolean(prevSeg && prevSeg.mode === 'rooftop' && prevSeg.hasGap);
      let landingStartOffset = 0;
      if (mode === 'rooftop') {
        const speedAtStart = this.computeTargetSpeed(startZ);
        if (prevSeg?.mode === 'web_swing') {
          landingStartOffset = Math.max(15, Math.ceil(speedAtStart * 0.60 + 2));
        } else if (prevSeg?.mode === 'wall_crawl') {
          landingStartOffset = Math.max(12, Math.ceil(speedAtStart * 0.52 + 2));
        } else if (prevSeg?.mode === 'free_fall') {
          landingStartOffset = 9;
        } else if (comingFromGap) {
          landingStartOffset = Math.max(9, Math.ceil(speedAtStart * 0.63 - 8));
        }
      }

      if (bossArena) {
        this.inRooftopStretch = true;
        environmentStyle = 'rooftop';
      } else if (mode === 'rooftop') {
        if (!this.inRooftopStretch) {
          this.inRooftopStretch = true;
          this.rooftopStretchCount += 1;
        }

        if (this.nextSegmentIndex > 0) {
          const isOscorpIssue5 =
            !this.isEndless &&
            this.currentIssue.number === 5 &&
            dim === 'oscorp_reactor';
          const cycle: readonly ('rooftop' | 'elevated_overpass' | 'indoor_tunnel' | 'narrow_catwalk')[] =
            isOscorpIssue5
              ? ['indoor_tunnel', 'narrow_catwalk', 'elevated_overpass', 'indoor_tunnel', 'rooftop']
              : ['elevated_overpass', 'indoor_tunnel', 'narrow_catwalk', 'rooftop'];
          const phaseOffset = this.isEndless ? this.endlessEnvPhase : 0;
          let picked = cycle[(this.rooftopEnvCycleIndex + phaseOffset) % cycle.length];
          this.rooftopEnvCycleIndex += 1;
          if (picked === prevSeg?.environmentStyle) {
            picked = cycle[(this.rooftopEnvCycleIndex + phaseOffset) % cycle.length];
            this.rooftopEnvCycleIndex += 1;
          }
          if ((comingFromSpecialMode || comingFromGap) && picked === 'narrow_catwalk') {
            this.rooftopEnvCycleIndex -= 1;
            picked = 'rooftop';
          }
          environmentStyle = picked;
        } else {
          environmentStyle = 'rooftop';
        }

        if (environmentStyle === 'indoor_tunnel') {
          hasBlastDoor = prevSeg?.environmentStyle !== 'indoor_tunnel';
          hasGlassRunway = dim === 'oscorp_reactor' || dim === 'nueva_york_2099';
          this.rooftopSegmentsSinceTunnel = 0;
        } else if (environmentStyle === 'elevated_overpass') {
          hasOrangeTankRamp = prevSeg?.environmentStyle !== 'elevated_overpass';
          this.rooftopSegmentsSinceTunnel += 1;
        } else if (environmentStyle === 'narrow_catwalk') {
          const catwalkLanes: readonly LaneIndex[] = [0, -1, 1];
          openLanes = [catwalkLanes[this.catwalkLaneCycle % catwalkLanes.length]];
          this.catwalkLaneCycle += 1;
          hasGlassRunway =
            dim === 'oscorp_reactor' ||
            dim === 'earth65_watercolor' ||
            dim === 'nueva_york_2099';
          this.rooftopSegmentsSinceTunnel += 1;
        } else {
          this.rooftopSegmentsSinceTunnel += 1;
        }
      } else if (mode === 'web_swing') {
        this.inRooftopStretch = false;
        environmentStyle = 'subway_canyon';
      } else {
        this.inRooftopStretch = false;
        environmentStyle = 'rooftop';
      }

      if (
        prevSeg &&
        prevSeg.environmentStyle === 'indoor_tunnel' &&
        environmentStyle !== 'indoor_tunnel' &&
        !prevSeg.hasTunnelExitPortal
      ) {
        prevSeg.hasTunnelExitPortal = true;
      }

      const isIndoorTunnel = environmentStyle === 'indoor_tunnel';
      const isNarrowCatwalk = environmentStyle === 'narrow_catwalk';
      const isElevatedOverpass = environmentStyle === 'elevated_overpass';
      const isPortalTransition = !bossArena && Boolean(prevSeg && prevSeg.dimension !== dim);
      const isStandardRooftop =
        mode === 'rooftop' && !isIndoorTunnel && !isNarrowCatwalk && !isElevatedOverpass;

      const startElev = this.currentElevation;
      let endElev = startElev;
      let segLength =
        mode === 'rooftop' && landingStartOffset > 9
          ? Math.max(length, landingStartOffset + 38)
          : length;
      let makeShortRamp = false;

      if (
        !bossArena &&
        isStandardRooftop &&
        !comingFromSpecialMode &&
        !comingFromGap &&
        this.nextSegmentIndex > 1
      ) {
        if (startElev > 0.1 && this.rng() < 0.45) {
          makeShortRamp = true;
          segLength = 24;
          endElev = Math.max(0, startElev - 2.2);
        } else if (this.rng() < 0.36) {
          makeShortRamp = true;
          segLength = 22 + Math.floor(this.rng() * 7);
          const goUp = startElev <= 0.1 ? true : startElev >= 4.2 ? false : this.rng() < 0.55;
          endElev = clamp(startElev + (goUp ? 2.2 : -2.2), 0, 4.4);
        }
      } else if (mode !== 'rooftop') {
        endElev = 0;
      }

      const hasGap =
        !bossArena &&
        isStandardRooftop &&
        !makeShortRamp &&
        !comingFromSpecialMode &&
        landingStartOffset <= 12 &&
        this.nextSegmentIndex > 1 &&
        this.rng() < 0.68;
      const gapLength = hasGap ? 7.5 + this.rng() * 3.3 : undefined;
      const gapStartOffset = hasGap ? segLength - (gapLength ?? 9) - 10 : undefined;

      // Avoid abrupt vertical steps into tunnels/catwalks/overpasses when coming off an elevated deck.
      const flatStyleElev = isNarrowCatwalk || isIndoorTunnel || isElevatedOverpass ? startElev : startElev;

      const seg: TrackSegment = {
        id: this.nextSegmentId++,
        index: this.nextSegmentIndex++,
        startZ,
        length: segLength,
        endZ: startZ + segLength,
        mode,
        dimension: dim,
        hasGap,
        gapStartOffset,
        gapLength,
        laneWidth: 2.6,
        roadWidth: 8.4,
        elevation: mode === 'rooftop' ? flatStyleElev : 0,
        deckY: mode === 'rooftop' ? endElev : 0,
        propsSeed: Math.floor(this.rng() * 100000),
        hasWebAnchor: mode === 'web_swing',
        isWallCrawl: mode === 'wall_crawl',
        isPortalEntry: mode === 'free_fall' || isPortalTransition,
        isPortalExit: mode === 'free_fall',
        portalTargetDimension: isPortalTransition ? dim : undefined,
        environmentStyle,
        hasBlastDoor,
        hasTunnelExitPortal,
        openLanes,
        hasGlassRunway,
        hasOrangeTankRamp,
      };

      this.currentElevation = mode === 'rooftop' ? endElev : 0;
      this.segments.push(seg);
      this.generatedEndZ = seg.endZ;

      if (isPortalTransition) {
        this.activePortalDistance = seg.startZ;
      }

      this.populateSegment(seg, landingStartOffset);
    }
  }

  private populateBossArenaSegment(seg: TrackSegment): void {
    const vialLane = pickRandom(this.rng, [-1, 0, 1] as const);
    for (let z = seg.startZ + 8; z < seg.endZ - 8; z += 4.2) {
      this.pickups.push(
        this.createPickup('vial', vialLane, z, this.segmentYAt(seg, z) + 1.1, seg.id, 1),
      );
    }
    if (!this.hasPowerUp('shield') && this.rng() < 0.45) {
      const shieldLane = pickRandom(this.rng, [-1, 0, 1] as const);
      const midZ = seg.startZ + seg.length * 0.5;
      const shieldPickup = this.createPickup(
        'shield',
        shieldLane,
        midZ,
        this.segmentYAt(seg, midZ) + 1.25,
        seg.id,
        1,
      );
      shieldPickup.powerUpType = 'shield';
      this.pickups.push(shieldPickup);
    }
  }

  private populateSegment(seg: TrackSegment, landingStartOffset = 0): void {
    if (this.isBossFightActive()) {
      this.populateBossArenaSegment(seg);
      return;
    }
    if (seg.mode === 'rooftop') {
      this.populateRooftopSegment(seg, landingStartOffset);
    } else if (seg.mode === 'web_swing') {
      this.populateWebSwingSegment(seg);
    } else if (seg.mode === 'wall_crawl') {
      this.populateWallCrawlSegment(seg);
    } else if (seg.mode === 'free_fall') {
      this.populateFreeFallSegment(seg);
    }
  }

  private spawnTrooperSquad(
    z: number,
    surfaceY: number,
    segId: number,
    count: 2 | 3,
  ): void {
    const lanes: readonly LaneIndex[] =
      count === 3
        ? [-1, 0, 1]
        : this.rng() < 0.5
          ? [-1, 0]
          : [0, 1];
    for (const lane of lanes) {
      this.obstacles.push(this.createObstacle('block_full', lane, z, surfaceY, segId));
    }
    const leadLane: LaneIndex = count === 3 ? 0 : lanes[0];
    for (let k = 1; k <= 3; k++) {
      this.pickups.push(
        this.createPickup('vial', leadLane, z - k * 2.5, surfaceY + 1.0, segId, 1),
      );
    }
  }

  private getEffectiveDensity(z: number): number {
    if (this.isEndless) {
      return clamp(0.85 + (z / 2200) * 0.6, 0.85, 1.45);
    }
    const progress = this.targetDistance > 0 ? clamp(z / this.targetDistance, 0, 1) : 0;
    return this.currentIssue.obstacleDensity + 0.12 * progress;
  }

  private getMinJumpSpacing(z: number): number {
    const speedAtZ = this.computeTargetSpeed(z);
    // 0.626s jump airtime + ~0.23s touchdown & re-jump margin -> physically landable at every speed.
    return Math.max(13.0, speedAtZ * 0.86);
  }

  private populateNarrowCatwalkSegment(seg: TrackSegment): void {
    const activeLane: LaneIndex = seg.openLanes?.[0] ?? 0;
    const density = this.getEffectiveDensity(seg.startZ);
    const rowSpacing = Math.max(10.2, 16.6 - density * 4.2);
    let spawnedIso = false;
    let idx = 0;
    let lastRequiredAction: 'jump' | 'slide' | 'lane' | null = null;

    // Lead-in yellow vials guiding the player smoothly onto the active open rail.
    for (let v = 0; v < 3; v++) {
      this.pickups.push(
        this.createPickup('vial', activeLane, seg.startZ + 4 + v * 2.6, seg.deckY + 1.05, seg.id, 1),
      );
    }

    for (let z = seg.startZ + 11; z < seg.endZ - 8; z += rowSpacing) {
      const surfaceY = this.segmentYAt(seg, z);
      const r = this.rng();
      const canJump = z - this.lastJumpObstacleZ >= this.getMinJumpSpacing(z);
      let kind: ObstacleKind;
      if (lastRequiredAction === 'slide') {
        kind = canJump && r < 0.72 ? 'barrier_low' : 'block_full';
      } else if (r < 0.55) {
        kind = canJump ? 'barrier_low' : r < 0.3 ? 'block_full' : this.rng() < 0.5 ? 'barrier_high' : 'laser_beam';
      } else if (r < 0.80) {
        kind = this.rng() < 0.5 ? 'barrier_high' : 'laser_beam';
      } else {
        kind = 'block_full';
      }
      this.obstacles.push(this.createObstacle(kind, activeLane, z, surfaceY, seg.id));
      lastRequiredAction =
        kind === 'barrier_high' || kind === 'laser_beam' ? 'slide' : kind === 'barrier_low' ? 'jump' : 'lane';

      if (kind === 'barrier_low') {
        this.lastJumpObstacleZ = z;
        this.pickups.push(this.createPickup('vial', activeLane, z - 2.2, surfaceY + 1.65, seg.id, 1));
        this.pickups.push(this.createPickup('vial', activeLane, z, surfaceY + 2.45, seg.id, 1));
        this.pickups.push(this.createPickup('vial', activeLane, z + 2.2, surfaceY + 1.65, seg.id, 1));
        // Give extra landing room on 1-lane rails at higher run speeds.
        z += Math.max(0, this.computeTargetSpeed(z) * 0.72 - rowSpacing);
      } else if (kind === 'barrier_high' || kind === 'laser_beam') {
        for (let v = 0; v < 3; v++) {
          this.pickups.push(this.createPickup('vial', activeLane, z - 2.4 + v * 2.4, surfaceY + 0.55, seg.id, 1));
        }
      } else {
        for (let v = 1; v <= 2; v++) {
          this.pickups.push(this.createPickup('vial', activeLane, z - v * 2.6, surfaceY + 0.9, seg.id, 1));
        }
        z += Math.max(0, this.computeTargetSpeed(z) * 0.72 - rowSpacing);
      }

      if (!spawnedIso && idx === 1) {
        this.pickups.push(this.createPickup('iso_vial', activeLane, z + 6.5, surfaceY + 1.2, seg.id, 1));
        spawnedIso = true;
      }
      idx += 1;
    }

    if (!spawnedIso) {
      this.pickups.push(this.createPickup('iso_vial', activeLane, seg.endZ - 6, seg.deckY + 1.2, seg.id, 1));
    }
  }

  private populateRooftopSegment(seg: TrackSegment, landingStartOffset = 0): void {
    if (seg.environmentStyle === 'narrow_catwalk') {
      this.populateNarrowCatwalkSegment(seg);
      return;
    }

    let lastRequiredAction: 'jump' | 'slide' | 'lane' | null = null;

    if (seg.environmentStyle === 'indoor_tunnel') {
      const density = this.getEffectiveDensity(seg.startZ);
      const rowSpacing = Math.max(9.6, 16.0 - density * 4.2);
      const tunnelStartOffset = Math.max(9, landingStartOffset);
      let spawnedTunnelIso = false;
      for (let z = seg.startZ + tunnelStartOffset; z < seg.endZ - 8; z += rowSpacing) {
        this.rowCounter += 1;
        const surfaceY = this.segmentYAt(seg, z);
        const roll = this.rng();
        const canJump = z - this.lastJumpObstacleZ >= this.getMinJumpSpacing(z);

        if (roll < 0.26) {
          this.spawnTrooperSquad(z, surfaceY, seg.id, this.rng() < 0.55 ? 3 : 2);
          lastRequiredAction = 'lane';
          if (!spawnedTunnelIso) {
            this.pickups.push(this.createPickup('iso_vial', 0, z + 6.0, surfaceY + 1.2, seg.id, 1));
            spawnedTunnelIso = true;
          }
          continue;
        }

        // Jump-over barrier row (30%) or substitute when previous row required a slide!
        if (canJump && (roll < 0.56 || lastRequiredAction === 'slide')) {
          const lanes: LaneIndex[] =
            this.rng() < 0.45
              ? [-1, 0, 1]
              : [pickRandom(this.rng, [-1, 0, 1] as const), pickRandom(this.rng, [-1, 0, 1] as const)];
          const uniqueLanes = Array.from(new Set(lanes));
          for (const lane of uniqueLanes) {
            this.obstacles.push(this.createObstacle('barrier_low', lane, z, surfaceY, seg.id));
          }
          this.lastJumpObstacleZ = z;
          const vialLane = uniqueLanes[0];
          this.pickups.push(this.createPickup('vial', vialLane, z - 2.2, surfaceY + 1.65, seg.id, 1));
          this.pickups.push(this.createPickup('vial', vialLane, z, surfaceY + 2.45, seg.id, 1));
          this.pickups.push(this.createPickup('vial', vialLane, z + 2.2, surfaceY + 1.65, seg.id, 1));
          lastRequiredAction = 'jump';
          continue;
        }

        // Slide-under beam row (24% max, never back-to-back).
        if (roll < 0.80 && lastRequiredAction !== 'slide') {
          const beamKind: ObstacleKind = this.rng() < 0.5 ? 'barrier_high' : 'laser_beam';
          const lanes: LaneIndex[] =
            this.rng() < 0.55
              ? [-1, 0, 1]
              : [pickRandom(this.rng, [-1, 0, 1] as const), pickRandom(this.rng, [-1, 0, 1] as const)];
          const uniqueLanes = Array.from(new Set(lanes));
          for (const lane of uniqueLanes) {
            this.obstacles.push(this.createObstacle(beamKind, lane, z, surfaceY, seg.id));
          }
          const vialLane = uniqueLanes[0];
          for (let v = 0; v < 3; v++) {
            this.pickups.push(
              this.createPickup('vial', vialLane, z - 2.5 + v * 2.5, surfaceY + 0.55, seg.id, 1),
            );
          }
          lastRequiredAction = 'slide';
          if (!spawnedTunnelIso && seg.hasGlassRunway) {
            this.pickups.push(this.createPickup('iso_vial', 0, z + 5.5, surfaceY + 1.15, seg.id, 1));
            spawnedTunnelIso = true;
          }
          continue;
        }

        // Full-lane blocker row (20%): 2 full lane blockers leaving 1 clear escape lane.
        const freeLane = pickRandom(this.rng, [-1, 0, 1] as const);
        const occupied = ([-1, 0, 1] as const).filter((l) => l !== freeLane);
        for (const lane of occupied) {
          const kind: ObstacleKind = this.rng() < 0.55 ? 'ac_unit' : 'turret_blue';
          this.obstacles.push(this.createObstacle(kind, lane, z, surfaceY, seg.id));
        }
        lastRequiredAction = 'lane';
        for (let v = 0; v < 3; v++) {
          this.pickups.push(this.createPickup('vial', freeLane, z - 2 + v * 2.6, surfaceY + 1.05, seg.id, 1));
        }
        const puInterval = density >= 1.1 ? 5 : 4;
        if (!spawnedTunnelIso && this.rng() < 0.65) {
          this.pickups.push(this.createPickup('iso_vial', freeLane, z + 5.5, surfaceY + 1.25, seg.id, 1));
          spawnedTunnelIso = true;
        } else if (this.rowCounter % puInterval === 0) {
          this.spawnPowerUpAt(freeLane, z + 5.5, surfaceY + 1.25, seg.id);
        }
      }
      return;
    }

    // Elevated overpass fuel-tank ramp reward trail (purple ISO-Vial + yellow arc).
    if (seg.environmentStyle === 'elevated_overpass') {
      for (let i = 0; i < 4; i++) {
        this.pickups.push(
          this.createPickup('vial', 0, seg.startZ + 5 + i * 2.4, seg.deckY + 1.1 + Math.sin((i / 3) * Math.PI) * 1.1, seg.id, 1),
        );
      }
      this.pickups.push(this.createPickup('iso_vial', 0, seg.startZ + 14.5, seg.deckY + 1.6, seg.id, 1));
    }

    const gapStartZ = seg.hasGap && seg.gapStartOffset !== undefined
      ? seg.startZ + seg.gapStartOffset
      : seg.endZ + 999;
    const gapEndZ = seg.hasGap && seg.gapLength !== undefined
      ? gapStartZ + seg.gapLength
      : seg.endZ + 999;

    // 1. Arc of glowing Yellow Vials across every rooftop gap!
    if (seg.hasGap && seg.gapStartOffset !== undefined && seg.gapLength !== undefined) {
      const arcLane = pickRandom(this.rng, [-1, 0, 1] as const);
      const count = 6;
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const z = gapStartZ - 1.5 + t * (seg.gapLength + 3.0);
        const y = seg.deckY + 1.1 + Math.sin(t * Math.PI) * 3.1;
        const pk = this.createPickup('vial', arcLane, z, y, seg.id, 1);
        pk.arcIndex = i;
        this.pickups.push(pk);
      }
    }

    // 2. Iconic obstacle rows before any gap (scaled runway clearance ahead of gaps).
    const segDensity = this.getEffectiveDensity(seg.startZ);
    const rowSpacing = Math.max(9.4, 16.8 - segDensity * 5.2);
    const baseOffset = seg.environmentStyle === 'elevated_overpass' ? 20 : 9;
    const startOffset = Math.max(baseOffset, landingStartOffset);
    const gapClearance = Math.max(7.5, this.computeTargetSpeed(seg.startZ) * 0.36);
    const rowLimitZ = Math.min(seg.endZ - 8, gapStartZ - gapClearance);
    const puInterval = segDensity >= 1.1 ? 5 : 4;
    for (let z = seg.startZ + startOffset; z < rowLimitZ; z += rowSpacing) {
      this.rowCounter += 1;
      const density = this.getEffectiveDensity(z);
      const surfaceY = this.segmentYAt(seg, z);
      const roll = this.rng();
      const minJumpGap = this.getMinJumpSpacing(z);
      const canJump =
        z - this.lastJumpObstacleZ >= minJumpGap &&
        (!seg.hasGap || gapStartZ - z >= minJumpGap * 0.9);

      // Action-Gate 3-lane puzzle: 2 full-lane blockers + 1 jumpable/slideable gate in the 3rd lane.
      const actionGateChance = clamp(0.14 + (density - 0.8) * 0.28, 0.12, 0.34);
      if (seg.index > 0 && roll < actionGateChance && (canJump || lastRequiredAction !== 'slide')) {
        const gateLane = pickRandom(this.rng, [-1, 0, 1] as const);
        const solidLanes = ([-1, 0, 1] as const).filter((l) => l !== gateLane);
        for (const lane of solidLanes) {
          const solidKind: ObstacleKind = this.rng() < 0.5 ? 'turret_blue' : 'ac_unit';
          this.obstacles.push(this.createObstacle(solidKind, lane, z, surfaceY, seg.id));
        }
        const gateKind: ObstacleKind =
          canJump && (lastRequiredAction === 'slide' || this.rng() < 0.62)
            ? 'barrier_low'
            : this.rng() < 0.55
              ? 'barrier_high'
              : 'laser_beam';
        this.obstacles.push(this.createObstacle(gateKind, gateLane, z, surfaceY, seg.id));
        lastRequiredAction = gateKind === 'barrier_low' ? 'jump' : 'slide';

        if (gateKind === 'barrier_low') {
          this.lastJumpObstacleZ = z;
          this.pickups.push(this.createPickup('vial', gateLane, z - 2.2, surfaceY + 1.65, seg.id, 1));
          this.pickups.push(this.createPickup('vial', gateLane, z, surfaceY + 2.45, seg.id, 1));
          this.pickups.push(this.createPickup('vial', gateLane, z + 2.2, surfaceY + 1.65, seg.id, 1));
        } else {
          for (let v = 0; v < 3; v++) {
            this.pickups.push(
              this.createPickup('vial', gateLane, z - 2.4 + v * 2.4, surfaceY + 0.55, seg.id, 1),
            );
          }
        }
        continue;
      }

      // Signature twin-core blue Oscorp turrets (full-lane blockers!) flanking a center vial streak.
      if (roll < actionGateChance + 0.22) {
        this.obstacles.push(this.createObstacle('turret_blue', -1, z, surfaceY, seg.id));
        this.obstacles.push(this.createObstacle('turret_blue', 1, z, surfaceY, seg.id));
        lastRequiredAction = 'lane';
        for (let k = -1; k <= 1; k++) {
          this.pickups.push(this.createPickup('vial', 0, z + k * 2.5, surfaceY + 1.05, seg.id, 1));
        }
        if (this.rowCounter % puInterval === 0) {
          this.spawnPowerUpAt(0, z + 5.5, surfaceY + 1.2, seg.id);
        }
        continue;
      }

      // Slide-kickable / jump-kickable 2-across and 3-across ground trooper squads!
      if (roll < actionGateChance + 0.36 && seg.index > 1) {
        this.spawnTrooperSquad(z, surfaceY, seg.id, this.rng() < 0.48 ? 3 : 2);
        lastRequiredAction = 'lane';
        continue;
      }

      // Guaranteed at least one fair open lane per row with more full-lane blockers & jump-over barriers.
      const freeLane = pickRandom(this.rng, [-1, 0, 1] as const);
      const occupiedLanes = ([-1, 0, 1] as const).filter((l) => l !== freeLane);
      const twoLaneChance = clamp(0.68 + density * 0.14, 0.68, 0.88);
      const useTwo = this.rng() < twoLaneChance;
      const chosenLanes = useTwo ? occupiedLanes : [pickRandom(this.rng, occupiedLanes)];
      let rowHadSlide = false;
      let rowHadJump = false;

      for (const lane of chosenLanes) {
        const obsRoll = this.rng();
        let kind: ObstacleKind;
        if (obsRoll < this.currentIssue.beamChance && lastRequiredAction !== 'slide') {
          kind = 'laser_beam';
        } else if (obsRoll < this.currentIssue.beamChance + this.currentIssue.droneChance) {
          kind = 'drone_hover';
        } else if (obsRoll < this.currentIssue.beamChance + this.currentIssue.droneChance + this.currentIssue.turretChance) {
          const fullRoll = this.rng();
          kind = fullRoll < 0.4 ? 'ac_unit' : fullRoll < 0.72 ? 'turret_blue' : 'turret_red';
        } else if (canJump && (lastRequiredAction === 'slide' || this.rng() < 0.65)) {
          kind = 'barrier_low';
        } else if (lastRequiredAction !== 'slide') {
          kind = 'barrier_high';
        } else {
          const fullRoll = this.rng();
          kind = fullRoll < 0.45 ? 'ac_unit' : fullRoll < 0.78 ? 'turret_blue' : 'block_full';
        }
        if (kind === 'laser_beam' || kind === 'barrier_high') rowHadSlide = true;
        if (kind === 'barrier_low') rowHadJump = true;
        this.obstacles.push(this.createObstacle(kind, lane, z, surfaceY, seg.id));
      }
      if (rowHadJump) {
        this.lastJumpObstacleZ = z;
      }
      lastRequiredAction = rowHadSlide ? 'slide' : rowHadJump ? 'jump' : 'lane';

      // Vial line down the free lane!
      for (let v = 0; v < 3; v++) {
        this.pickups.push(this.createPickup('vial', freeLane, z - 2 + v * 2.6, surfaceY + 1.05, seg.id, 1));
      }

      // Staggered S-curve weave follow-up in the previous freeLane when clearance allows (never mid-landing!).
      const weaveChance = clamp((density - 0.85) * 0.65, 0, 0.38);
      const weaveZ = z + rowSpacing * 0.5;
      const weaveMinJumpGap = this.getMinJumpSpacing(weaveZ);
      const weaveCanJump =
        weaveZ - this.lastJumpObstacleZ >= weaveMinJumpGap &&
        (!seg.hasGap || gapStartZ - weaveZ >= weaveMinJumpGap * 0.9);
      if (
        lastRequiredAction !== 'jump' &&
        useTwo &&
        density >= 0.9 &&
        rowSpacing >= 9.4 &&
        weaveZ < rowLimitZ - 2.3 &&
        this.rng() < weaveChance
      ) {
        const weaveKind: ObstacleKind =
          weaveCanJump && (lastRequiredAction === 'slide' || this.rng() < 0.65)
            ? 'barrier_low'
            : lastRequiredAction !== 'slide'
              ? 'barrier_high'
              : 'ac_unit';
        this.obstacles.push(this.createObstacle(weaveKind, freeLane, weaveZ, this.segmentYAt(seg, weaveZ), seg.id));
        if (weaveKind === 'barrier_low') {
          this.lastJumpObstacleZ = weaveZ;
          lastRequiredAction = 'jump';
        } else if (weaveKind === 'barrier_high') {
          lastRequiredAction = 'slide';
        } else {
          lastRequiredAction = 'lane';
        }
      }

      // Balanced power-up, Purple ISO-Vial, or ISO-8 spawn scaled with difficulty.
      if (this.rowCounter % puInterval === 0) {
        const rewardRoll = this.rng();
        if (rewardRoll < 0.28) {
          this.pickups.push(this.createPickup('iso_vial', freeLane, z + 6, surfaceY + 1.25, seg.id, 1));
        } else if (rewardRoll < 0.45) {
          this.pickups.push(this.createPickup('iso8', freeLane, z + 6, surfaceY + 1.25, seg.id, 1));
        } else {
          this.spawnPowerUpAt(freeLane, z + 6, surfaceY + 1.25, seg.id);
        }
      }
    }

    // Treat every rooftop gap jump as a jump obstacle so landing gets full spacing before the next hurdle.
    if (seg.hasGap && gapStartZ < seg.endZ) {
      this.lastJumpObstacleZ = Math.max(this.lastJumpObstacleZ, gapStartZ);
    }

    // Add a short landing vial cluster right after gaps!
    if (seg.hasGap && gapEndZ < seg.endZ - 4) {
      this.pickups.push(this.createPickup('vial_cluster', 0, gapEndZ + 4, seg.deckY + 1.15, seg.id, 5));
    }
  }

  private populateWebSwingSegment(seg: TrackSegment): void {
    // Chain of Golden Swing Rings arcing across the subway canyon at reachable 3.8-6.0m height!
    const density = this.getEffectiveDensity(seg.startZ);
    const droneChance = clamp(0.24 + (density - 0.75) * 0.28, 0.24, 0.44);
    const ringCount = Math.max(3, Math.floor((seg.length - 16) / 18));
    const rings: Array<{ z: number; lane: LaneIndex; ringY: number }> = [];

    for (let i = 0; i < ringCount; i++) {
      const z = seg.startZ + 12 + i * 18;
      if (z >= seg.endZ - 6) break;
      const lane = pickRandom(this.rng, [-1, 0, 1] as const);
      const ringY = i % 2 === 0 ? 5.2 + this.rng() * 0.8 : 3.8 + this.rng() * 0.9;
      rings.push({ z, lane, ringY });

      const ring = this.createPickup('golden_ring', lane, z, ringY, seg.id, 1);
      ring.ringRadius = 2.65;
      this.pickups.push(ring);

      // Lead-in vial arc toward each Golden Ring.
      for (let k = 1; k <= 3; k++) {
        this.pickups.push(this.createPickup('vial', lane, z - k * 3.0, ringY - 0.6 + Math.sin(k * 0.7) * 0.7, seg.id, 1));
      }

      // Rewarding Purple ISO-Vial perched at Golden Ring peaks!
      if (i % 2 === 0 && !this.tutorialActive) {
        this.pickups.push(this.createPickup('iso_vial', lane, z + 2.0, ringY + 0.2, seg.id, 1));
      }
    }

    // Place offset hover drones strictly midway between rings, avoiding both neighboring ring lanes & altitudes.
    if (!this.tutorialActive) {
      for (let i = 0; i < rings.length; i++) {
        if (this.rng() >= droneChance) continue;
        const curr = rings[i];
        const next = i + 1 < rings.length ? rings[i + 1] : undefined;
        const droneZ = next ? (curr.z + next.z) * 0.5 : curr.z + 9;
        if (droneZ >= seg.endZ - 8 || !rings.every((r) => Math.abs(droneZ - r.z) >= 6)) {
          continue;
        }
        const safeBothLanes = ([-1, 0, 1] as const).filter(
          (l) => l !== curr.lane && (next ? l !== next.lane : true),
        );
        const offsetLanes =
          safeBothLanes.length > 0
            ? safeBothLanes
            : ([-1, 0, 1] as const).filter((l) => l !== curr.lane);
        const hazardLane = pickRandom(this.rng, offsetLanes);
        const midRingY = next ? (curr.ringY + next.ringY) * 0.5 : curr.ringY;
        const drone = this.createObstacle('drone_hover', hazardLane, droneZ, 0, seg.id);
        drone.y = midRingY >= 4.7 ? 2.9 : 6.2;
        this.obstacles.push(drone);
      }
    }
  }

  private populateWallCrawlSegment(seg: TrackSegment): void {
    const density = this.getEffectiveDensity(seg.startZ);
    const stepZ = Math.max(9.5, 12.2 - density * 1.8);
    for (let z = seg.startZ + 9; z < seg.endZ - 7; z += stepZ) {
      const freeLane = pickRandom(this.rng, [-1, 0, 1] as const);
      for (const lane of [-1, 0, 1] as const) {
        if (lane === freeLane) {
          this.pickups.push(this.createPickup('vial', lane, z, 1.0, seg.id, 1));
        } else if (this.rng() < 0.82) {
          const kind: ObstacleKind = this.rng() < 0.68 ? 'ac_unit' : 'vent_steam';
          this.obstacles.push(this.createObstacle(kind, lane, z, 0, seg.id));
        }
      }
    }
  }

  private populateFreeFallSegment(seg: TrackSegment): void {
    // 24m hazard-free opening runway lined with bright Portal Rings.
    for (let z = seg.startZ + 8; z < seg.startZ + 24 && z < seg.endZ - 4; z += 8) {
      const ringLane = pickRandom(this.rng, [-1, 0, 1] as const);
      const orb = this.createPickup('portal_orb', ringLane, z, 0.5, seg.id, 1);
      orb.ringRadius = 2.4;
      this.pickups.push(orb);
    }

    // Spawn portal_hazard strictly after seg.startZ + 24, spaced every 12.5m.
    const density = this.getEffectiveDensity(seg.startZ);
    for (let z = seg.startZ + 26; z < seg.endZ - 6; z += 12.5) {
      const ringLane = pickRandom(this.rng, [-1, 0, 1] as const);
      const orb = this.createPickup('portal_orb', ringLane, z, 0.5, seg.id, 1);
      orb.ringRadius = 2.3;
      this.pickups.push(orb);

      const otherLanes = ([-1, 0, 1] as const).filter((l) => l !== ringLane);
      if (density >= 1.0) {
        for (const hazardLane of otherLanes) {
          this.obstacles.push(this.createObstacle('portal_hazard', hazardLane, z + 3.5, 0, seg.id));
        }
      } else {
        const hazardLane = pickRandom(this.rng, otherLanes);
        this.obstacles.push(this.createObstacle('portal_hazard', hazardLane, z + 3.5, 0, seg.id));
      }
    }
  }

  private segmentYAt(seg: TrackSegment, z: number): number {
    if (Math.abs(seg.deckY - seg.elevation) <= 0.05 || seg.length <= 0) {
      return seg.deckY;
    }
    const t = clamp((z - seg.startZ) / seg.length, 0, 1);
    return seg.elevation + (seg.deckY - seg.elevation) * t;
  }

  private spawnPowerUpAt(lane: LaneIndex, z: number, y: number, segmentId: number): void {
    const type = pickRandom(this.rng, ALL_POWERUPS);
    const pk = this.createPickup(type, lane, z, y, segmentId, 1);
    pk.powerUpType = type;
    this.pickups.push(pk);
  }

  private createPickup(
    kind: PickupKind,
    lane: LaneIndex,
    z: number,
    y: number,
    segmentId: number | undefined,
    value: number,
  ): PickupEntity {
    return {
      id: this.nextEntityId++,
      kind,
      lane,
      z,
      y,
      value,
      collected: false,
      segmentId,
    };
  }

  private createObstacle(
    kind: ObstacleKind,
    lane: LaneIndex,
    z: number,
    baseY: number,
    segmentId?: number,
  ): ObstacleEntity {
    let y = baseY;
    let width = 1.65;
    let height = 1.4;
    let depth = 1.1;
    let destructible = false;
    let requiresSlide = false;
    let requiresJump = false;
    let requiresAttack = false;
    let isSlideKickable = false;
    let isAerialTarget = false;
    let hp = 1;

    switch (kind) {
      case 'barrier_low':
        height = 0.96;
        width = 1.78;
        depth = 0.22;
        destructible = true;
        requiresJump = true;
        break;
      case 'barrier_high':
        y = baseY + 1.12;
        height = 0.95;
        width = 1.82;
        depth = 0.12;
        destructible = true;
        requiresSlide = true;
        requiresAttack = false;
        break;
      case 'block_full':
        height = 1.75;
        width = 1.05;
        depth = 0.4;
        destructible = true;
        isSlideKickable = true;
        break;
      case 'ac_unit':
        height = 2.65;
        width = 1.85;
        depth = 0.85;
        destructible = true;
        requiresJump = false;
        isSlideKickable = false;
        break;
      case 'turret_red':
        height = 1.6;
        width = 1.35;
        depth = 0.65;
        destructible = true;
        requiresAttack = true;
        break;
      case 'turret_blue':
        height = 2.55;
        width = 1.95;
        depth = 0.95;
        destructible = true;
        requiresJump = false;
        isSlideKickable = false;
        hp = 2;
        break;
      case 'drone_hover':
        y = baseY + 1.15;
        height = 1.15;
        width = 1.5;
        depth = 1.2;
        destructible = true;
        requiresAttack = true;
        isAerialTarget = true;
        break;
      case 'laser_beam':
      case 'billboard':
        y = baseY + 1.16;
        height = 1.25;
        width = 1.9;
        depth = 0.12;
        requiresSlide = true;
        break;
      case 'vent_steam':
        height = 1.35;
        width = 1.75;
        depth = 1.2;
        destructible = true;
        requiresJump = true;
        break;
      case 'portal_hazard':
        y = baseY;
        height = 1.8;
        width = 1.9;
        depth = 1.1;
        break;
      case 'pumpkin_bomb':
      case 'spot_portal':
      case 'tentacle_slam':
      case 'laser_web_wall':
        height = 1.7;
        width = 1.85;
        depth = 1.1;
        destructible = true;
        requiresAttack = kind === 'pumpkin_bomb';
        break;
    }

    return {
      id: this.nextEntityId++,
      kind,
      lane,
      widthLanes: 1,
      z,
      y,
      width,
      height,
      depth,
      hit: false,
      destroyed: false,
      destructible,
      requiresSlide,
      requiresJump,
      requiresAttack,
      isSlideKickable,
      isAerialTarget,
      hp,
      maxHp: hp,
      segmentId,
    };
  }

  private pruneBehindPlayer(distance: number): void {
    const cutoff = distance - TRACK_PRUNE_BEHIND_M;
    this.segments = this.segments.filter((s) => s.endZ >= cutoff);
    this.obstacles = this.obstacles.filter((o) => o.z >= cutoff && !o.destroyed);
    this.pickups = this.pickups.filter((p) => p.z >= cutoff && !p.collected);
    if (this.activePortalDistance !== undefined && this.activePortalDistance < cutoff) {
      this.activePortalDistance = undefined;
    }
  }
}
