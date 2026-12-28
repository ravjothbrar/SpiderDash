import { Vector3 } from 'three';
import { AudioEngine, type MusicMode } from '../audio/AudioEngine';
import {
  BOSS_IDS,
  BossController,
  type BossEvent,
  type BossId,
  isBossId,
} from '../bosses/BossController';
import { getCharacterDef } from '../data/characters';
import { getIssueDef } from '../data/issues';
import { getCharacterLevel, loadSave, saveSave } from '../data/storage';
import {
  type CharacterInstance,
  CharacterRigManager,
} from '../scene/CharacterRigManager';
import { CityBuilder } from '../scene/CityBuilder';
import { ObstaclesAndPickups } from '../scene/ObstaclesAndPickups';
import {
  type CameraMode,
  DIMENSION_VISUALS,
  RendererManager,
} from '../scene/RendererManager';
import { VfxManager } from '../scene/VfxManager';
import type {
  CharacterId,
  ComicPopup,
  DebugHooks,
  DimensionId,
  GameScreenState,
  GameSettings,
  HudSnapshot,
  InputAction,
  ObstacleEntity,
  RunMode,
  SaveData,
} from '../types/game';
import type { GameHostAdapter } from '../ui/GameHost';
import { type BossBridge, GameLoop } from './GameLoop';
import { laneToX, type PhysicsEvent } from './PhysicsController';

const MAX_FRAME_DT = 0.05;
const TITLE_DIMENSION: DimensionId = 'brooklyn_sunset';
const TITLE_TURNTABLE_RAD_PER_SEC = 0.45;
const BOSS_VISUAL_PROJ_ID_BASE = 1_000_000;

interface ExtendedDebugHooks extends DebugHooks {
  triggerBoss: (bossId?: CharacterId) => void;
  setRunMode: (mode: RunMode) => void;
  getStats: () => SaveData['stats'] & {
    fps: number;
    heroLoaded: boolean;
    bossLoaded: boolean;
    bossActive: boolean;
    backgroundPaused: boolean;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isGameplayScreen(screen: GameScreenState): boolean {
  return (
    screen === 'playing' ||
    screen === 'boss_intro' ||
    screen === 'boss_flurry' ||
    screen === 'tag_in'
  );
}

/**
 * Top-level SpiderDash game coordinator implementing `GameHostAdapter`.
 * Owns simulation (`GameLoop`), boss combat (`BossController`), Web Audio (`AudioEngine`),
 * WebGL2 rendering (`RendererManager`, `CityBuilder`, `ObstaclesAndPickups`, `VfxManager`),
 * and lazy-loaded rigged character instances (`CharacterRigManager`).
 */
export class SpiderDashGame implements GameHostAdapter {
  private readonly gameLoop: GameLoop;
  private readonly bossController: BossController;
  private readonly audio: AudioEngine;
  private readonly rigManager: CharacterRigManager;
  private readonly city: CityBuilder;
  private readonly entities: ObstaclesAndPickups;
  private readonly vfx: VfxManager;

  private canvas: HTMLCanvasElement | null = null;
  private renderer: RendererManager | null = null;

  private heroInstance: CharacterInstance | null = null;
  private heroCharacterId: CharacterId | null = null;
  private bossInstance: CharacterInstance | null = null;
  private bossCharacterId: CharacterId | null = null;

  private readonly hudListeners = new Set<(snapshot: HudSnapshot) => void>();
  private lastHudSnapshot: HudSnapshot;
  private save: SaveData;
  private menuView: 'menu' | 'story_map' | 'hangar' = 'menu';
  private titlePreviewId: CharacterId;
  private titleYaw = 0;

  private pendingBossHit: { hit: boolean; reason?: string } | null = null;
  private bossLastLaneX = 0;
  private elapsedSec = 0;
  private measuredFps = 60;
  private fpsInitialized = false;
  private speedLineBoost = 0;
  private attackTetherTimer = 0;
  private lastScreen: GameScreenState = 'menu';
  private lastDimension: DimensionId = TITLE_DIMENSION;
  private prevBossSpawnDist = 0;
  private prevAirborne = false;
  private slideSparkAccum = 0.08;
  private gliderSparkAccum = 0.06;
  private tunnelCamBlend = 0;
  private pendingSnapCamera = false;
  private prevHeroLoaded = false;
  private prevOverdriveRemaining = 0;

  private rafId: number | null = null;
  private lastRafMs = 0;
  private documentHidden = false;
  private disposed = false;
  private listenersAttached = false;
  private resizeObserver: ResizeObserver | null = null;
  private debugHooks: ExtendedDebugHooks | null = null;

  // Scratch vectors to avoid per-frame allocations in the hot render loop.
  private readonly tmpHandPos = { x: 0, y: 0, z: 0 };
  private readonly tmpHandThree = new Vector3();
  private readonly tmpGliderPos = { x: 0, y: 0, z: 0 };
  private readonly tmpGliderThree = new Vector3();
  private readonly mappedBossObstacles: ObstacleEntity[] = [];

  constructor(initialSave?: SaveData) {
    this.save = initialSave ?? loadSave();
    this.titlePreviewId = this.save.activeSquad[0] ?? 'miles_morales';
    this.bossController = new BossController();
    this.audio = new AudioEngine();
    this.audio.applySettings(this.save.settings);
    this.audio.setMusicMode('menu');

    this.rigManager = new CharacterRigManager(4, this.save.settings.graphicsQuality);
    this.city = new CityBuilder(TITLE_DIMENSION);
    this.entities = new ObstaclesAndPickups();
    this.vfx = new VfxManager();

    const bossBridge = this.createBossBridge();

    this.gameLoop = new GameLoop({
      save: this.save,
      bossBridge,
      installDebugHooks: false,
      persistSave: true,
      callbacks: {
        onHudUpdate: (snapshot) => this.handleHudUpdate(snapshot),
        onEvent: (event) => this.handlePhysicsEvent(event),
        onPopup: (popup) => this.projectComicPopup(popup),
        onSaveChange: (nextSave) => {
          this.save = nextSave;
        },
        onScreenChange: (next, prev) => this.handleScreenChange(next, prev),
        onDimensionChange: (dim) => this.handleDimensionChange(dim),
        onTagIn: (nextId) => this.handleTagIn(nextId),
        onCanvasSize: () => this.getCanvasLogicalSize(),
      },
    });

    this.lastHudSnapshot = { ...this.gameLoop.getHudSnapshot(), heroReady: false };
    this.lastScreen = this.lastHudSnapshot.screen;
    this.lastDimension = this.lastHudSnapshot.dimension;

    this.installDebugHooks();
    this.preloadSquadAndIssue(1);
  }

  // ---------------------------------------------------------------------------
  // GameHostAdapter implementation
  // ---------------------------------------------------------------------------

  attachCanvas(canvas: HTMLCanvasElement): void {
    if (this.disposed) {
      return;
    }
    if (this.canvas === canvas && this.renderer) {
      this.gameLoop.attachInput(canvas);
      this.attachWindowListeners();
      this.handleResize();
      this.syncLoopRunning();
      return;
    }

    // If re-attaching to a different canvas element, dispose the old renderer cleanly.
    if (this.renderer && this.canvas !== canvas) {
      this.detachSceneFromRenderer();
      this.renderer.dispose();
      this.renderer = null;
    }

    this.canvas = canvas;
    this.renderer = new RendererManager(canvas, {
      quality: this.save.settings.graphicsQuality,
      dimension: this.lastDimension,
    });
    this.renderer.setScreenShakeEnabled(this.save.settings.screenShake);

    // Sync scene hierarchy onto the active WebGL renderer scene.
    this.renderer.scene.add(this.city.getSkyMesh());
    this.renderer.scene.add(this.city.group);
    this.renderer.scene.add(this.entities.group);
    this.renderer.scene.add(this.vfx.group);
    this.vfx.attachCameraOverlay(this.renderer.camera);

    // Mount active title/player character immediately so frame 0 renders crisp geometry.
    const initialId = isGameplayScreen(this.lastHudSnapshot.screen)
      ? this.lastHudSnapshot.activeCharacterId
      : this.titlePreviewId;
    this.ensureHeroInstance(initialId);
    if (this.heroInstance) {
      this.renderer.scene.add(this.heroInstance.root);
    }
    if (this.bossInstance) {
      this.renderer.scene.add(this.bossInstance.root);
    }

    this.gameLoop.attachInput(canvas);
    this.attachWindowListeners();
    this.handleResize();

    // Render one immediate crisp frame on attach (unless covered by Hangar).
    if (!this.isBackgroundPaused()) {
      this.syncVisuals(0, true);
      this.renderer.render();
    }
    this.syncLoopRunning();
  }

  detachCanvas(): void {
    this.stopRaf();
    this.detachWindowListeners();
    this.gameLoop.detachInput();
  }

  startStoryIssue(issueNumber: number): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.vfx.clear();
    this.city.clearSegments();
    this.pendingBossHit = null;
    this.attackTetherTimer = 0;
    this.speedLineBoost = 0;
    this.prevAirborne = false;
    this.slideSparkAccum = 0.08;
    this.gliderSparkAccum = 0.06;
    this.tunnelCamBlend = 0;
    this.prevOverdriveRemaining = 0;
    this.clearBossInstance();

    this.preloadSquadAndIssue(issueNumber);
    this.menuView = 'menu';
    this.gameLoop.startStoryIssue(issueNumber);
    this.syncMusicMode(this.gameLoop.getHudSnapshot());
    this.syncLoopRunning();
  }

  startUnlimited(dimension?: DimensionId): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.vfx.clear();
    this.city.clearSegments();
    this.pendingBossHit = null;
    this.attackTetherTimer = 0;
    this.speedLineBoost = 0;
    this.prevAirborne = false;
    this.slideSparkAccum = 0.08;
    this.gliderSparkAccum = 0.06;
    this.tunnelCamBlend = 0;
    this.prevOverdriveRemaining = 0;
    this.clearBossInstance();

    void this.rigManager.preload([...this.save.activeSquad, 'green_goblin']);
    this.menuView = 'menu';
    this.gameLoop.startUnlimited(dimension);
    this.syncMusicMode(this.gameLoop.getHudSnapshot());
    this.syncLoopRunning();
  }

  startTutorial(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.vfx.clear();
    this.city.clearSegments();
    this.pendingBossHit = null;
    this.attackTetherTimer = 0;
    this.speedLineBoost = 0;
    this.prevAirborne = false;
    this.slideSparkAccum = 0.08;
    this.gliderSparkAccum = 0.06;
    this.tunnelCamBlend = 0;
    this.prevOverdriveRemaining = 0;
    this.clearBossInstance();

    this.preloadSquadAndIssue(1);
    this.menuView = 'menu';
    this.gameLoop.startTutorial();
    this.syncMusicMode(this.gameLoop.getHudSnapshot());
    this.syncLoopRunning();
  }

  skipTutorial(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.vfx.clear();
    this.city.clearSegments();
    this.pendingBossHit = null;
    this.attackTetherTimer = 0;
    this.speedLineBoost = 0;
    this.prevAirborne = false;
    this.slideSparkAccum = 0.08;
    this.gliderSparkAccum = 0.06;
    this.tunnelCamBlend = 0;
    this.prevOverdriveRemaining = 0;
    this.clearBossInstance();

    this.gameLoop.skipTutorial();
    this.syncMusicMode(this.gameLoop.getHudSnapshot());
    this.syncLoopRunning();
  }

  pause(): void {
    this.audio.playUiClick();
    this.gameLoop.pause();
    this.audio.setMusicMode('silent');
  }

  resume(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.gameLoop.resume();
    this.syncMusicMode(this.gameLoop.getHudSnapshot());
    this.syncLoopRunning();
  }

  quitToMenu(): void {
    this.audio.playUiClick();
    this.bossController.abort();
    this.pendingBossHit = null;
    this.clearBossInstance();
    this.vfx.clear();
    this.city.clearSegments();
    this.attackTetherTimer = 0;
    this.speedLineBoost = 0;
    this.prevAirborne = false;
    this.slideSparkAccum = 0.08;
    this.gliderSparkAccum = 0.06;
    this.tunnelCamBlend = 0;
    this.prevOverdriveRemaining = 0;
    this.menuView = 'menu';
    this.titleYaw = 0;
    this.titlePreviewId = this.save.activeSquad[0] ?? 'miles_morales';

    this.gameLoop.quitToMenu();
    this.applyDimensionInstant(TITLE_DIMENSION);
    this.ensureHeroInstance(this.titlePreviewId);
    this.audio.setMusicMode('menu');
    this.syncLoopRunning();
  }

  triggerAction(action: InputAction): void {
    this.audio.unlock();
    const screen = this.lastHudSnapshot.screen;
    if (action === 'pause') {
      if (screen === 'paused') {
        this.resume();
      } else {
        this.pause();
      }
      return;
    }
    this.gameLoop.getInputManager().injectAction(action);
  }

  setSwingHold(active: boolean): void {
    if (active) {
      this.audio.unlock();
    }
    this.gameLoop.getInputManager().setSimulatedHold(active);
  }

  previewCharacterOnTitle(id: CharacterId): void {
    this.audio.unlock();
    this.titlePreviewId = id;
    void this.rigManager.preload([id]);
    if (!isGameplayScreen(this.lastHudSnapshot.screen)) {
      this.ensureHeroInstance(id);
    }
  }

  applySettings(settings: GameSettings): void {
    this.audio.applySettings(settings);
    this.rigManager.setQuality(settings.graphicsQuality);
    if (this.renderer) {
      this.renderer.setQuality(settings.graphicsQuality);
      this.renderer.setScreenShakeEnabled(settings.screenShake);
    }
    this.gameLoop.getInputManager().setTouchSensitivity(settings.touchSensitivity);
  }

  onHudUpdate(cb: (snapshot: HudSnapshot) => void): () => void {
    this.hudListeners.add(cb);
    cb(this.lastHudSnapshot);
    return () => {
      this.hudListeners.delete(cb);
    };
  }

  getSave(): SaveData {
    return this.gameLoop.getSave();
  }

  updateSave(nextSave: SaveData): void {
    this.save = nextSave;
    saveSave(nextSave);
    this.gameLoop.setSave(nextSave);
    this.applySettings(nextSave.settings);
    this.preloadSquadAndIssue(this.lastHudSnapshot.issueNumber || 1);
    const lead = nextSave.activeSquad[0] ?? 'miles_morales';
    if (!isGameplayScreen(this.lastHudSnapshot.screen)) {
      this.titlePreviewId = lead;
      this.ensureHeroInstance(lead);
    }
  }

  setMenuView(view: 'menu' | 'story_map' | 'hangar'): void {
    if (this.menuView === view) {
      return;
    }
    this.menuView = view;
    if (view === 'hangar') {
      // Pause background WebGL render loop completely so Hangar's own WebGL context hits 60 FPS.
      this.stopRaf();
    } else {
      this.syncLoopRunning();
      if (this.renderer && !isGameplayScreen(this.lastHudSnapshot.screen)) {
        this.applyDimensionInstant(TITLE_DIMENSION);
        this.ensureHeroInstance(this.titlePreviewId);
        this.syncVisuals(0, true);
        this.renderer.render();
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopRaf();
    this.detachWindowListeners();
    this.uninstallDebugHooks();
    this.bossController.abort();
    this.gameLoop.destroy();
    this.audio.dispose();

    this.disposeHeroInstance();
    this.clearBossInstance();

    if (this.renderer) {
      this.detachSceneFromRenderer();
      this.renderer.dispose();
      this.renderer = null;
    }
    this.city.dispose();
    this.entities.dispose();
    this.vfx.dispose();
    this.rigManager.dispose();
    this.hudListeners.clear();
    this.canvas = null;
  }

  // ---------------------------------------------------------------------------
  // BossController -> GameLoop BossBridge adapter
  // ---------------------------------------------------------------------------

  private createBossBridge(): BossBridge {
    return {
      spawnBoss: (bossId, ctx) => {
        const chosenBoss: BossId = isBossId(bossId) ? bossId : 'green_goblin';
        const activeId = this.gameLoop.getHudSnapshot().activeCharacterId;
        const activeDef = getCharacterDef(activeId);
        const level = getCharacterLevel(this.save, activeId);
        const counterWindowBonusSec =
          activeDef.perk.type === 'counter_window'
            ? activeDef.perk.value + (level - 1) * activeDef.perk.perLevel
            : 0;
        const levelScale = ctx.issueNumber > 0 ? 1 + Math.max(0, ctx.issueNumber - 2) * 0.06 : 1.05;

        this.pendingBossHit = null;
        this.prevBossSpawnDist = ctx.playerDistance;
        this.bossController.startBoss(chosenBoss, Math.max(1, levelScale), {
          counterWindowBonusSec,
        });
        this.drainBossEvents();
        this.ensureBossInstance(chosenBoss);
        void this.rigManager.preload([chosenBoss]);
      },
      update: (dt, ctx) => {
        if (!this.bossController.isActive()) {
          return null;
        }
        // GameLoop scales fixedTick DT by getTimeScale() (0.35x counter / 0.45x flurry);
        // unscale back so BossController timers stay crisp & responsive in real time!
        const scale = Math.max(0.25, this.bossController.getTimeScale());
        const unscaledDt = Math.min(0.1, dt / scale);
        this.prevBossSpawnDist = ctx.playerDistance;
        const events = this.bossController.update(
          unscaledDt,
          ctx.playerLane,
          ctx.isAirborne,
          ctx.isSliding,
          ctx.shieldActive || ctx.invulnerable,
        );
        this.processBossEvents(events, ctx.invulnerable, ctx.shieldActive);
        return this.bossController.getSnapshot();
      },
      getSnapshot: () => this.bossController.getSnapshot(),
      getTimeScale: () => this.bossController.getTimeScale(),
      handleCounterInput: () => {
        const hit = this.bossController.tryCounter();
        const events = this.drainBossEvents();
        if (hit) {
          return {
            hit: true,
            flawless: true,
            damage: 1,
            scoreDelta: 1500,
            clipHint: 'counter',
          };
        }
        // Surface any follow-up events cleanly even on missed input.
        if (events.length > 0) {
          return { hit: false, damage: 0 };
        }
        return { hit: false, damage: 0 };
      },
      handleFlurryTap: () => {
        const before = this.bossController.getSnapshot();
        const hit = this.bossController.registerFlurryTap();
        const events = this.drainBossEvents();
        const after = this.bossController.getSnapshot();
        const punchEvt = events.find(
          (e): e is Extract<BossEvent, { type: 'flurry_punch' }> => e.type === 'flurry_punch',
        );
        return {
          hit,
          damage: hit ? 1 : 0,
          completed: Boolean(after?.isDefeated && !before?.isDefeated),
          word: punchEvt?.word,
        };
      },
      damageBoss: (amount) => {
        this.bossController.applyDamage(amount);
        this.drainBossEvents();
      },
      triggerFlurry: () => {
        this.bossController.triggerFlurry();
        this.drainBossEvents();
      },
      skipIntro: () => {
        if (this.bossController.skipIntro()) {
          this.drainBossEvents();
        }
      },
      clear: () => {
        this.bossController.abort();
        this.pendingBossHit = null;
        this.clearBossInstance();
      },
      consumeHitPlayer: () => {
        const hit = this.pendingBossHit;
        this.pendingBossHit = null;
        return hit;
      },
    };
  }

  private drainBossEvents(): BossEvent[] {
    const events = this.bossController.getPendingEvents();
    this.processBossEvents(events, false, false);
    return events;
  }

  private processBossEvents(
    events: readonly BossEvent[],
    playerInvulnerable: boolean,
    shieldActive: boolean,
  ): void {
    const bossPos = this.bossController.getWorldPosition();
    const bossScenePos = { x: bossPos.x, y: bossPos.y + 1.0, z: -bossPos.z };

    for (let i = 0; i < events.length; i++) {
      const evt = events[i];
      switch (evt.type) {
        case 'boss_intro':
          this.audio.playBossIntro(evt.bossId);
          this.audio.setMusicMode('boss');
          this.renderer?.addShake(0.24, 0.35);
          break;
        case 'counter_window_open':
          this.audio.playSpiderSense();
          this.speedLineBoost = Math.max(this.speedLineBoost, 0.5);
          break;
        case 'projectile_reflected':
          this.audio.playThwip();
          this.vfx.emitBurst('electric_blue', {
            x: this.gameLoop.getPhysicsState().x,
            y: this.gameLoop.getPhysicsState().y + 1.1,
            z: -2.0,
          });
          break;
        case 'counter_success':
          this.audio.playWebCounter();
          this.attackTetherTimer = 0.42;
          this.speedLineBoost = Math.max(this.speedLineBoost, 0.85);
          this.vfx.emitBurst('punch_impact', bossScenePos, 14, '#48f0ff');
          this.renderer?.addShake(0.38, 0.32);
          break;
        case 'boss_hit':
          if (evt.source !== 'flurry') {
            this.audio.playBossHit();
            this.vfx.emitBurst('punch_impact', bossScenePos, 10, '#ffd43b');
            this.renderer?.addShake(0.22, 0.18);
          }
          break;
        case 'flurry_punch':
          this.audio.playPunchFlurry(evt.tapIndex);
          this.attackTetherTimer = 0.24;
          this.vfx.emitBurst(
            'punch_impact',
            {
              x: (Math.random() - 0.5) * 1.4,
              y: 1.4 + (Math.random() - 0.5) * 0.8,
              z: -Math.min(bossPos.z, 3.8),
            },
            10,
            '#ffd43b',
          );
          this.renderer?.addShake(0.26, 0.15);
          break;
        case 'boss_defeated':
          this.audio.playBossDefeated();
          this.vfx.emitBurst('ring_burst', bossScenePos, 16, '#ffd43b');
          this.vfx.emitBurst('iso8_burst', bossScenePos, 16, '#7bf2ff');
          this.renderer?.addShake(0.45, 0.45);
          break;
        case 'boss_portal_shift':
          this.vfx.emitBurst('portal_warp', bossScenePos, 14, '#b86bff');
          break;
        case 'player_hit':
          if (evt.blockedByShield) {
            if (shieldActive) {
              this.audio.playShieldBreak();
              this.vfx.emitBurst('shield_shatter', {
                x: this.gameLoop.getPhysicsState().x,
                y: this.gameLoop.getPhysicsState().y + 1.0,
                z: 0,
              });
              this.renderer?.addShake(0.28, 0.25);
              this.pendingBossHit = { hit: true, reason: evt.label };
            }
          } else if (!playerInvulnerable) {
            this.audio.playStumble();
            this.vfx.emitBurst('punch_impact', {
              x: this.gameLoop.getPhysicsState().x,
              y: this.gameLoop.getPhysicsState().y + 1.0,
              z: 0,
            });
            this.renderer?.addShake(0.32, 0.25);
            this.pendingBossHit = { hit: true, reason: evt.label };
          }
          break;
        default:
          break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Loop & event handlers
  // ---------------------------------------------------------------------------

  private isBackgroundPaused(): boolean {
    if (this.disposed || this.documentHidden || !this.renderer) {
      return true;
    }
    const screen = this.lastHudSnapshot.screen;
    return !isGameplayScreen(screen) && (this.menuView === 'hangar' || screen === 'hangar');
  }

  private syncLoopRunning(): void {
    if (this.isBackgroundPaused()) {
      this.stopRaf();
      return;
    }
    if (this.rafId !== null || typeof requestAnimationFrame === 'undefined') {
      return;
    }
    this.lastRafMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = (nowMs: number): void => {
      if (this.isBackgroundPaused()) {
        this.rafId = null;
        return;
      }
      const frameSec = (nowMs - this.lastRafMs) / 1000;
      const rawDt = clamp(frameSec, 0, MAX_FRAME_DT);
      this.lastRafMs = nowMs;
      if (frameSec > 0.0005 && frameSec < 1.0) {
        const instFps = 1 / frameSec;
        if (!this.fpsInitialized) {
          this.measuredFps = instFps;
          this.fpsInitialized = true;
        } else {
          this.measuredFps = this.measuredFps * 0.88 + instFps * 0.12;
        }
      }

      this.elapsedSec += rawDt;
      this.gameLoop.step(rawDt);

      // Keep BossController smoothly swooping in during the boss_intro banner.
      if (this.lastHudSnapshot.screen === 'boss_intro' && this.bossController.isActive()) {
        const phys = this.gameLoop.getPhysicsState();
        const hasShield = this.lastHudSnapshot.activePowerUps.some((p) => p.type === 'shield');
        const events = this.bossController.update(rawDt, phys.lane, phys.isAirborne, phys.isSliding, hasShield);
        this.processBossEvents(events, true, hasShield);
      }

      const snap = this.pendingSnapCamera;
      this.pendingSnapCamera = false;
      this.syncVisuals(rawDt, snap);
      this.renderer?.render();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopRaf(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private handleHudUpdate(snapshot: HudSnapshot): void {
    const heroReady = Boolean(this.heroInstance?.isLoaded);
    this.prevHeroLoaded = heroReady;
    const enriched: HudSnapshot = { ...snapshot, heroReady };
    this.lastHudSnapshot = enriched;
    this.syncMusicMode(enriched);

    const nextOverdrive = enriched.overdriveRemainingSec ?? 0;
    if (this.prevOverdriveRemaining <= 0 && nextOverdrive > 0) {
      const phys = this.gameLoop.getPhysicsState();
      this.audio.playPowerUp();
      this.vfx.emitBurst('iso_overdrive', { x: phys.x, y: phys.y + 1.1, z: 0 }, 24, '#c084ff');
      this.vfx.emitShockwave({ x: phys.x, y: phys.y + 1.1, z: 0 }, '#ffd43b', 4.2, 0.5);
      this.speedLineBoost = Math.max(this.speedLineBoost, 1.0);
      this.renderer?.addShake(0.32, 0.28);
    }
    this.prevOverdriveRemaining = nextOverdrive;

    for (const cb of this.hudListeners) {
      cb(enriched);
    }
  }

  private handleScreenChange(next: GameScreenState, prev: GameScreenState): void {
    this.lastScreen = next;

    if (next === 'victory') {
      this.audio.playVictory();
      this.audio.setMusicMode('menu');
      this.vfx.emitBurst('ring_burst', { x: 0, y: 1.8, z: 0 }, 16, '#ffd43b');
    } else if (next === 'gameover') {
      this.audio.playKo();
      this.audio.setMusicMode('silent');
    } else if (next === 'paused') {
      this.audio.setMusicMode('silent');
    } else if (next === 'boss_intro' || next === 'boss_flurry') {
      this.audio.setMusicMode('boss');
    } else if (next === 'tag_in') {
      this.audio.playTagIn();
      this.audio.setMusicMode('swing');
      this.attackTetherTimer = 0.7;
    } else if (next === 'playing' && prev === 'menu') {
      this.ensureHeroInstance(this.gameLoop.getHudSnapshot().activeCharacterId);
    } else if (next === 'menu' || next === 'story_map') {
      if (prev !== 'menu' && prev !== 'story_map') {
        this.pendingSnapCamera = true;
      }
      this.applyDimensionInstant(TITLE_DIMENSION);
      this.ensureHeroInstance(this.titlePreviewId);
    }

    if (next === 'hangar') {
      this.menuView = 'hangar';
    } else if (next === 'story_map') {
      this.menuView = 'story_map';
    } else if (next === 'menu' || isGameplayScreen(next)) {
      this.menuView = 'menu';
    }

    this.syncLoopRunning();
  }

  private handleDimensionChange(dimension: DimensionId): void {
    this.lastDimension = dimension;
    if (this.renderer) {
      this.renderer.setDimension(dimension, false);
      this.city.setDimension(dimension, this.renderer.getCurrentVisuals());
    }
  }

  private applyDimensionInstant(dimension: DimensionId): void {
    this.lastDimension = dimension;
    if (this.renderer) {
      this.renderer.setDimension(dimension, true);
      this.city.setDimension(dimension, this.renderer.getCurrentVisuals());
    }
  }

  private handleTagIn(nextId: CharacterId): void {
    this.ensureHeroInstance(nextId);
    void this.rigManager.preload([nextId]);
    const phys = this.gameLoop.getPhysicsState();
    this.vfx.emitShockwave({ x: phys.x, y: phys.y + 1.1, z: 0 }, '#ffd43b', 3.2, 0.38);
  }

  private handlePhysicsEvent(evt: PhysicsEvent): void {
    const phys = this.gameLoop.getPhysicsState();
    const scenePos = {
      x: evt.x,
      y: Math.max(0.2, evt.y) + 0.6,
      z: -(evt.z - phys.distance),
    };

    const activeDefForEvt = getCharacterDef(this.lastHudSnapshot.activeCharacterId);
    const isGliderEvt = activeDefForEvt.traversalStyle === 'glider';

    switch (evt.type) {
      case 'jump':
        this.audio.playJump(false);
        if (isGliderEvt) {
          this.vfx.emitBurst('vial_sparkle', { x: evt.x, y: evt.y + 0.35, z: scenePos.z + 0.32 }, 5, '#59ff38');
        } else {
          this.vfx.emitBurst('dust_land', { x: evt.x, y: evt.y + 0.1, z: scenePos.z }, 5);
        }
        break;
      case 'flip':
        this.audio.playJump(true);
        this.speedLineBoost = Math.max(this.speedLineBoost, 0.35);
        if (isGliderEvt) {
          this.vfx.emitBurst('vial_sparkle', { x: evt.x, y: evt.y + 0.4, z: scenePos.z + 0.35 }, 6, '#b8ff52');
        }
        break;
      case 'fast_fall':
        this.audio.playFastFall();
        this.speedLineBoost = Math.max(this.speedLineBoost, 0.45);
        break;
      case 'slide':
        this.audio.playSlide();
        this.vfx.emitBurst('dust_land', { x: evt.x, y: evt.y + 0.1, z: scenePos.z }, 4);
        break;
      case 'dodge_left':
      case 'dodge_right':
      case 'air_dodge_left':
      case 'air_dodge_right':
        this.audio.playDodge();
        if (isGliderEvt) {
          this.vfx.emitBurst('vial_sparkle', { x: evt.x, y: evt.y + 0.4, z: scenePos.z + 0.3 }, 4, '#59ff38');
        }
        break;
      case 'attack':
        this.audio.playPunchFlurry(0);
        this.vfx.emitShockwave(
          { x: evt.x + 0.16, y: evt.y + 1.15, z: scenePos.z - 0.78 },
          isGliderEvt ? '#59ff38' : '#ffe033',
          1.75,
          0.22,
        );
        this.vfx.emitBurst(
          'punch_impact',
          { x: evt.x + 0.16, y: evt.y + 1.15, z: scenePos.z - 0.85 },
          10,
          isGliderEvt ? '#b8ff52' : '#ffd43b',
        );
        break;
      case 'vial_pickup':
        this.audio.playVialPickup(this.lastHudSnapshot.combo);
        this.vfx.emitBurst('vial_sparkle', scenePos, 6);
        break;
      case 'iso8_pickup':
        this.audio.playIso8Pickup();
        this.vfx.emitBurst('iso8_burst', scenePos, 12);
        break;
      case 'powerup_pickup':
        if (evt.powerUpType === 'shield') {
          this.audio.playShieldPickup();
          this.vfx.emitShockwave(scenePos, '#1fc4ff', 2.8, 0.36);
        } else {
          this.audio.playPowerUp();
          this.vfx.emitShockwave(scenePos, '#ffd43b', 2.6, 0.34);
        }
        break;
      case 'ring_pass':
        this.audio.playGoldenRing();
        this.vfx.emitBurst('ring_burst', scenePos, 12);
        this.renderer?.addShake(0.14, 0.16);
        break;
      case 'smash':
        if (evt.reason === 'slide_kick' || evt.reason === 'aerial_kick') {
          this.audio.playSmash();
          this.vfx.emitBurst(
            'enemy_knockback',
            scenePos,
            14,
            evt.reason === 'slide_kick' ? '#ffd43b' : '#ffe033',
          );
          if (evt.reason === 'aerial_kick') {
            this.vfx.emitBurst('punch_impact', scenePos, 12, '#ffe033');
            this.vfx.emitShockwave(scenePos, '#ffe033', 2.1, 0.24);
          } else {
            this.vfx.emitBurst(
              'slide_sparks',
              { x: evt.x, y: Math.max(0.15, phys.lastGroundY + 0.15), z: scenePos.z },
              8,
            );
          }
          this.renderer?.addShake(0.28, 0.22);
        } else if (evt.obstacleKind === 'turret_blue') {
          this.audio.playGauntletSmash();
          this.vfx.emitBurst('electric_blue', scenePos, 12);
          this.renderer?.addShake(0.3, 0.24);
        } else if (
          evt.obstacleKind === 'turret_red' ||
          evt.obstacleKind === 'drone_hover' ||
          evt.obstacleKind === 'ac_unit'
        ) {
          this.audio.playSmash();
          this.vfx.emitBurst('metal_sparks', scenePos, 10);
          this.renderer?.addShake(0.22, 0.2);
        } else {
          this.audio.playSmash();
          this.vfx.emitBurst('wood_shatter', scenePos, 12);
          this.renderer?.addShake(0.2, 0.18);
        }
        break;
      case 'near_miss':
        this.audio.playNearMiss();
        this.speedLineBoost = Math.max(this.speedLineBoost, 0.65);
        break;
      case 'stumble':
        this.audio.playStumble();
        this.vfx.emitBurst('metal_sparks', scenePos, 8);
        this.renderer?.addShake(0.3, 0.22);
        break;
      case 'shield_break':
        this.audio.playShieldBreak();
        this.vfx.emitBurst('shield_shatter', scenePos, 14);
        this.renderer?.addShake(0.28, 0.24);
        break;
      case 'ko':
        this.audio.playKo();
        this.vfx.emitBurst('punch_impact', scenePos, 12, '#ff3a5c');
        this.renderer?.addShake(0.42, 0.35);
        break;
      case 'swing_attach': {
        this.audio.playThwip();
        const activeDef = getCharacterDef(this.lastHudSnapshot.activeCharacterId);
        this.vfx.emitSwingAnchorPulse(
          { x: evt.x - 1.35, y: Math.max(phys.swingAnchorY, evt.y + 8.6), z: -12.8 },
          this.getTetherColor(activeDef.traversalStyle, activeDef.webColor),
        );
        break;
      }
      case 'swing_release':
        if (evt.peakBonus) {
          this.audio.playGoldenRing();
          this.speedLineBoost = Math.max(this.speedLineBoost, 0.85);
          this.vfx.emitBurst('ring_burst', scenePos, 8);
        }
        break;
      case 'wall_vault':
        this.audio.playJump(true);
        this.vfx.emitBurst('dust_land', scenePos, 8);
        break;
      case 'dimension_change':
        this.audio.playPowerUp();
        this.vfx.emitBurst('portal_warp', scenePos, 16);
        this.speedLineBoost = Math.max(this.speedLineBoost, 0.8);
        break;
      default:
        break;
    }
  }

  private projectComicPopup(popup: ComicPopup): void {
    if (!this.renderer || popup.style === 'boss') {
      return;
    }
    const phys = this.gameLoop.getPhysicsState();
    let worldX = phys.x;
    let worldY = phys.y + 1.85;
    let worldZ = 0;

    if (
      (popup.style === 'counter' || popup.text === 'POW!' || popup.text === 'WHAM!' || popup.text === 'THWACK!' || popup.text === 'KRAK!' || popup.text === 'BAM!') &&
      this.bossController.isActive()
    ) {
      const bp = this.bossController.getWorldPosition();
      worldX = bp.x * 0.65;
      worldY = bp.y + 1.35;
      worldZ = -Math.min(bp.z, this.lastHudSnapshot.screen === 'boss_flurry' ? 3.8 : 16);
    }

    const projected = this.vfx.projectToScreen(
      { x: worldX, y: worldY, z: worldZ },
      this.renderer.camera,
    );
    if (projected.visible) {
      popup.x = clamp(projected.x + (Math.random() - 0.5) * 0.08, 0.16, 0.84);
      popup.y = clamp(projected.y - 0.06, 0.16, 0.72);
    }
  }

  private syncMusicMode(snapshot: HudSnapshot): void {
    let mode: MusicMode = 'menu';
    if (snapshot.screen === 'paused' || snapshot.screen === 'gameover') {
      mode = 'silent';
    } else if (
      snapshot.screen === 'boss_intro' ||
      snapshot.screen === 'boss_flurry' ||
      (snapshot.screen === 'playing' && snapshot.boss && !snapshot.boss.isDefeated)
    ) {
      mode = 'boss';
    } else if (snapshot.screen === 'tag_in' || (snapshot.screen === 'playing' && snapshot.runMode === 'web_swing')) {
      mode = 'swing';
    } else if (snapshot.screen === 'playing') {
      mode = 'rooftop';
    }
    this.audio.setMusicMode(mode);
  }

  // ---------------------------------------------------------------------------
  // 3D Visual Synchronization
  // ---------------------------------------------------------------------------

  private syncVisuals(dt: number, snapCamera: boolean): void {
    if (!this.renderer) {
      return;
    }

    const hud = this.lastHudSnapshot;
    const phys = this.gameLoop.getPhysicsState();
    const world = this.gameLoop.getWorldSnapshot();
    const onMenu = !isGameplayScreen(hud.screen) && hud.screen !== 'paused' && hud.screen !== 'victory' && hud.screen !== 'gameover';

    if (this.attackTetherTimer > 0) {
      this.attackTetherTimer = Math.max(0, this.attackTetherTimer - dt);
    }
    if (this.speedLineBoost > 0) {
      this.speedLineBoost = Math.max(0, this.speedLineBoost - dt * 1.45);
    }

    // 1. Ensure lighting & city palette stay synchronized.
    const desiredDim = onMenu ? TITLE_DIMENSION : world.dimension;
    if (this.renderer.getDimension() !== desiredDim) {
      this.renderer.setDimension(desiredDim, snapCamera);
    }
    this.renderer.updateDimensionLerp(dt, { x: onMenu ? 0 : phys.x * 0.2, y: 0, z: 0 });
    const visuals = DIMENSION_VISUALS[desiredDim] ?? this.renderer.getCurrentVisuals();

    // 2. Sync pooled track segments & canyon/sky parallax.
    const originZ = onMenu ? 12 : world.distance;
    const scrollSpeed = onMenu ? 0 : hud.screen === 'paused' || hud.screen === 'victory' || hud.screen === 'gameover' ? 0 : phys.speed;
    this.city.syncWorld(
      onMenu ? { ...world, dimension: TITLE_DIMENSION, distance: 12, mode: 'rooftop' } : world,
      visuals,
      this.elapsedSec,
      -1,
      originZ,
    );
    this.city.update(
      dt,
      this.elapsedSec,
      { x: onMenu ? 0 : phys.x * 0.3, y: onMenu ? 0 : Math.max(0, phys.y * 0.12), z: 0 },
      scrollSpeed,
      -1,
      onMenu ? 0 : world.distance,
    );

    // 3. Sync world obstacles, pickups, and live boss projectiles (visual-only overlay).
    const boost2xActive = hud.activePowerUps.some((p) => p.type === 'boost2x');
    if (onMenu) {
      this.entities.sync([], [], this.elapsedSec, 2.6, -1, 0, false);
      this.entities.syncBossTelegraph(null, 0, 0, 2.6, -1, this.elapsedSec);
    } else {
      this.buildCombinedObstacles(world.obstacles, world.distance);
      this.entities.sync(
        this.mappedBossObstacles,
        world.pickups,
        this.elapsedSec,
        2.6,
        -1,
        world.distance,
        boost2xActive,
        phys.lastGroundY,
      );
      this.entities.syncBossTelegraph(hud.boss, 0, phys.lastGroundY, 2.6, -1, this.elapsedSec);
    }

    // 4. Sync hero CharacterInstance + character Easter egg 3D theme.
    const targetHeroId = onMenu ? this.titlePreviewId : hud.activeCharacterId;
    this.ensureHeroInstance(targetHeroId);
    this.city.setCharacterTheme(onMenu ? null : hud.activeCharacterId);
    const hero = this.heroInstance;
    if (hero) {
      if (onMenu) {
        this.prevAirborne = false;
        this.slideSparkAccum = 0.08;
        this.gliderSparkAccum = 0.06;
        this.titleYaw += dt * TITLE_TURNTABLE_RAD_PER_SEC;
        hero.root.position.set(0, 0, 0);
        hero.root.rotation.set(0, this.titleYaw, 0);
        hero.setProceduralPose(0.02, 0, 0, 0);
        hero.setGauntletsVisible(false);
        hero.setShieldVisible(false);
        hero.setSpiderSenseVisible(false);
        hero.setInvulnerableFlash(false);
        hero.playClip('idle', { loop: true, fadeSec: 0.12 });
      } else {
        const px = phys.x;
        const py = phys.y;
        const heroDef = getCharacterDef(hud.activeCharacterId);
        const isGliderHero = heroDef.traversalStyle === 'glider';
        const isWallCrawling = phys.runMode === 'wall_crawl' && !isGliderHero;
        hero.root.position.set(px, isWallCrawling ? py - 0.18 : py, 0);
        hero.root.rotation.set(0, Math.PI, 0);

        const wasAirborne = this.prevAirborne;
        this.prevAirborne = phys.isAirborne;
        if (
          wasAirborne &&
          !phys.isAirborne &&
          !isGliderHero &&
          hud.screen !== 'paused' &&
          hud.screen !== 'gameover'
        ) {
          hero.triggerLandingSquash();
        }

        const targetX = laneToX(phys.targetLane);
        const bankRoll = clamp((targetX - px) * 0.16, -0.34, 0.34);
        const activeClip =
          hud.screen === 'victory'
            ? 'idle'
            : hud.screen === 'gameover'
              ? 'ko'
              : this.gameLoop.getActiveClip();

        let leanForward = isGliderHero ? 0 : 0.12;
        if (isGliderHero || activeClip === 'slide' || activeClip === 'flip' || activeClip === 'idle' || activeClip === 'ko') leanForward = 0;
        else if (activeClip === 'attack') leanForward = 0.34;
        else if (activeClip === 'fast_fall') leanForward = 0.38;
        else if (activeClip === 'free_fall') leanForward = 0.45;
        else if (activeClip === 'web_swing') leanForward = 0.22;
        else if (activeClip === 'wall_crawl') leanForward = 1.02;
        hero.setProceduralPose(
          leanForward,
          isGliderHero ? bankRoll * 1.15 : bankRoll,
          activeClip === 'attack' && !isGliderHero ? -0.22 : 0,
        );

        const shield = hud.activePowerUps.find((p) => p.type === 'shield');
        const gauntlets = hud.activePowerUps.find((p) => p.type === 'gauntlets');
        const slowmo = hud.activePowerUps.find((p) => p.type === 'slowmo');
        const counterOpen = Boolean(hud.boss?.counterWindowOpen);
        const imminentDanger = Boolean(hud.boss && !hud.boss.isDefeated && (hud.boss.telegraphProgress > 0.6));

        hero.setGauntletsVisible(Boolean(gauntlets));
        hero.setShieldVisible(Boolean(shield), shield ? clamp(shield.remainingSec / Math.max(0.1, shield.durationSec), 0.25, 1) : 1);
        hero.setSpiderSenseVisible(
          counterOpen || Boolean(slowmo) || imminentDanger,
          counterOpen ? 1.35 : imminentDanger ? 1.15 : 0.95,
          imminentDanger && !counterOpen ? 'red' : 'yellow',
        );
        const isMidAirMode = phys.runMode === 'free_fall' || phys.runMode === 'web_swing';
        const altAboveDeck = Math.max(0, phys.y - phys.lastGroundY);
        const ringOpacity = isMidAirMode ? 0 : clamp(1 - altAboveDeck / 3.2, 0, 1);
        hero.setInvulnerableFlash(hud.invulnerable && hud.screen === 'playing', ringOpacity);

        let clipSpeed = 1.0;
        if (activeClip === 'run') clipSpeed = clamp(phys.speed / 22, 0.78, 1.48);
        else if (activeClip === 'jump') clipSpeed = 1.22;
        else if (activeClip === 'attack') clipSpeed = 1.12;
        else if (activeClip === 'slide') clipSpeed = phys.isAttacking ? 1.55 : 1.12;
        else if (activeClip === 'wall_crawl') clipSpeed = clamp(phys.speed / 15, 1.1, 1.6);
        hero.playClip(activeClip, { speed: clipSpeed });

        if (phys.isSliding && !phys.isAirborne && hud.screen === 'playing') {
          this.slideSparkAccum += dt;
          if (this.slideSparkAccum >= 0.08) {
            this.slideSparkAccum = 0;
            this.vfx.emitBurst('slide_sparks', { x: phys.x, y: phys.y + 0.12, z: 0 }, 5);
          }
        } else if (activeClip === 'attack' && !isGliderHero && hud.screen === 'playing') {
          this.slideSparkAccum += dt;
          if (this.slideSparkAccum >= 0.065) {
            this.slideSparkAccum = 0;
            const fistPos = this.getHeroHandWorldPos(hero, phys.x, phys.y);
            this.vfx.emitBurst(
              'punch_impact',
              { x: fistPos.x, y: fistPos.y, z: fistPos.z - 0.15 },
              4,
              '#ffe033',
            );
          }
        } else {
          this.slideSparkAccum = 0.08;
        }
      }
      if (hud.screen !== 'paused') {
        hero.update(dt, this.elapsedSec);
      }
    }

    const currentHeroReady = Boolean(this.heroInstance?.isLoaded);
    if (currentHeroReady !== this.prevHeroLoaded) {
      this.prevHeroLoaded = currentHeroReady;
      const enriched: HudSnapshot = {
        ...this.gameLoop.getHudSnapshot(),
        heroReady: currentHeroReady,
      };
      this.lastHudSnapshot = enriched;
      for (const cb of this.hudListeners) {
        cb(enriched);
      }
    }

    // 5. Sync Boss CharacterInstance.
    let bossScenePos: { x: number; y: number; z: number } | null = null;
    if (!onMenu && hud.boss) {
      const keepVisible = !hud.boss.isDefeated || hud.screen === 'victory';
      if (keepVisible) {
        this.ensureBossInstance(hud.boss.characterId);
        const bossInst = this.bossInstance;
        if (bossInst) {
          const bp = this.bossController.isActive()
            ? this.bossController.getWorldPosition()
            : { x: 0, y: 2.2, z: hud.boss.distanceFromPlayer || 16 };
          const visualZ =
            hud.screen === 'boss_flurry' ? Math.min(bp.z, 3.8) : Math.max(3.2, bp.z);
          bossScenePos = { x: bp.x, y: bp.y, z: -visualZ };

          const bossBank = clamp((bp.x - this.bossLastLaneX) * -1.4, -0.32, 0.32);
          this.bossLastLaneX = this.bossLastLaneX + (bp.x - this.bossLastLaneX) * Math.min(1, dt * 8);

          bossInst.root.position.set(bossScenePos.x, bossScenePos.y, bossScenePos.z);
          // GLB forward is +Z (toward hero & camera during boss_intro, combat, stagger & flurry).
          bossInst.root.rotation.set(0, 0, 0);
          bossInst.setProceduralPose(0.06, bossBank);
          bossInst.playClip(this.bossController.getPreferredClip());
          if (hud.screen !== 'paused') {
            bossInst.update(dt, this.elapsedSec);
          }
        }
      } else {
        this.clearBossInstance();
      }
    } else if (this.bossInstance) {
      this.clearBossInstance();
    }

    // 6. Sync character-themed VFX tether & speed lines.
    if (!onMenu && hero && hud.screen !== 'paused') {
      const charDef = getCharacterDef(hud.activeCharacterId);
      const tetherColor = this.getTetherColor(charDef.traversalStyle, charDef.webColor);
      const handPos = this.getHeroHandWorldPos(hero, phys.x, phys.y);

      const isSwinging = phys.isSwinging;
      const isTagging = hud.screen === 'tag_in';
      const isWebTetherAttack = this.attackTetherTimer > 0 || hud.screen === 'boss_flurry';
      const isGliderBoostAttack = isWebTetherAttack || (hud.isAttacking && !phys.isSliding);
      const isGliderHero = charDef.traversalStyle === 'glider';

      if (isGliderHero && isGameplayScreen(hud.screen)) {
        const gliderPos = this.getHeroGliderWorldPos(hero, phys.x, phys.y);
        const attackStretch = isGliderBoostAttack ? 0.9 : 0;
        const trailLen = 3.0 + hud.speedRatio * 3.8 + attackStretch;
        this.vfx.updateTether({
          active: true,
          style: 'glider',
          start: gliderPos,
          end: {
            x: gliderPos.x,
            y: gliderPos.y,
            z: gliderPos.z + trailLen,
          },
          color: '#59ff38',
        });

        const isDodging = Math.abs(laneToX(phys.targetLane) - phys.x) > 0.22;
        const isBoosting = hud.speedRatio > 0.65 || hud.activePowerUps.some((p) => p.type === 'boost2x');
        if (isDodging || phys.isAirborne || isBoosting || isGliderBoostAttack) {
          this.gliderSparkAccum += dt;
          const interval = isGliderBoostAttack ? 0.05 : 0.095;
          if (this.gliderSparkAccum >= interval) {
            this.gliderSparkAccum = 0;
            const side = Math.random() < 0.5 ? -0.42 : 0.42;
            this.vfx.emitBurst(
              'vial_sparkle',
              { x: gliderPos.x + side, y: gliderPos.y - 0.03, z: gliderPos.z + 0.32 },
              isGliderBoostAttack ? 3 : 2,
              isGliderBoostAttack ? '#b8ff52' : '#59ff38',
            );
          }
        } else {
          this.gliderSparkAccum = 0.095;
        }
      } else if (isSwinging || isTagging) {
        this.vfx.updateTether({
          active: true,
          style: charDef.traversalStyle,
          start: handPos,
          end: {
            x: phys.x - 1.35,
            y: Math.max(phys.swingAnchorY, phys.y + 8.6),
            z: -12.8,
          },
          color: tetherColor,
        });
      } else if (isWebTetherAttack) {
        const end = bossScenePos
          ? { x: bossScenePos.x, y: bossScenePos.y + 1.15, z: bossScenePos.z }
          : { x: phys.x, y: phys.y + 1.25, z: -10 };
        this.vfx.updateTether({
          active: true,
          style: charDef.traversalStyle,
          start: handPos,
          end,
          color: tetherColor,
        });
      } else {
        this.vfx.updateTether({
          active: false,
          style: charDef.traversalStyle,
          start: this.tmpHandPos,
          end: this.tmpHandPos,
        });
      }

      const modeSpeedLines =
        phys.runMode === 'free_fall' ? 0.65 : phys.isFastFalling ? 0.45 : hud.speedRatio > 0.72 ? (hud.speedRatio - 0.72) * 1.4 : 0;
      const intensity = clamp(Math.max(modeSpeedLines, this.speedLineBoost), 0, 1);
      this.vfx.setSpeedLinesIntensity(
        intensity,
        hud.boss?.counterWindowOpen ? '#48f0ff' : '#ffffff',
      );
      this.vfx.update(dt, this.elapsedSec);
    } else if (onMenu) {
      this.vfx.updateTether({
        active: false,
        style: 'web',
        start: this.tmpHandPos,
        end: this.tmpHandPos,
      });
      this.vfx.setSpeedLinesIntensity(0);
    }

    // 7. Update adaptive chase / cinematic camera.
    const camMode = this.resolveCameraMode(onMenu, hud);
    this.renderer.updateCamera(dt, {
      mode: camMode,
      playerPos: onMenu ? { x: 0, y: 0, z: 0 } : { x: phys.x, y: phys.y, z: 0 },
      playerLaneNorm: onMenu ? 0 : phys.x / 2.6,
      playerAirborneHeight: onMenu ? 0 : Math.max(0, phys.y - phys.lastGroundY),
      speedRatio: onMenu ? 0 : hud.speedRatio,
      bossPos: bossScenePos,
      forwardSign: -1,
      elapsedSec: this.elapsedSec,
      snap: snapCamera,
    });
    const activeSeg = !onMenu
      ? world.segments.find((s) => world.distance >= s.startZ && world.distance < s.endZ)
      : undefined;
    // Gently lower chase camera ONLY for enclosed indoor_tunnel segments (never catwalks or overpasses).
    const inTunnel = Boolean(
      activeSeg &&
        activeSeg.mode === 'rooftop' &&
        activeSeg.environmentStyle === 'indoor_tunnel' &&
        camMode === 'rooftop',
    );
    const targetTunnelBlend = inTunnel ? 1 : 0;
    this.tunnelCamBlend = snapCamera || onMenu
      ? targetTunnelBlend
      : this.tunnelCamBlend + (targetTunnelBlend - this.tunnelCamBlend) * Math.min(1, dt * 4.5);
    if (this.tunnelCamBlend > 0.001) {
      this.renderer.camera.position.y -= this.tunnelCamBlend * 0.72;
      this.renderer.camera.rotateX(this.tunnelCamBlend * 0.045);
    }
  }

  private getTetherColor(style: string, fallbackHex: string): string {
    if (style === 'laser_web') return '#ff2244';
    if (style === 'web') return '#f8fafc';
    return fallbackHex;
  }

  private getHeroHandWorldPos(
    hero: CharacterInstance,
    fallbackX: number,
    fallbackY: number,
  ): { x: number; y: number; z: number } {
    const ok = hero.getBoneWorldPosition('RightHand', this.tmpHandThree);
    if (ok) {
      this.tmpHandPos.x = this.tmpHandThree.x;
      this.tmpHandPos.y = this.tmpHandThree.y;
      this.tmpHandPos.z = this.tmpHandThree.z;
    } else {
      this.tmpHandPos.x = fallbackX + 0.35;
      this.tmpHandPos.y = fallbackY + 1.2;
      this.tmpHandPos.z = -0.25;
    }
    return this.tmpHandPos;
  }

  private getHeroGliderWorldPos(
    hero: CharacterInstance,
    fallbackX: number,
    fallbackY: number,
  ): { x: number; y: number; z: number } {
    const ok = hero.getBoneWorldPosition('GliderRoot', this.tmpGliderThree);
    if (ok) {
      this.tmpGliderPos.x = this.tmpGliderThree.x;
      this.tmpGliderPos.y = this.tmpGliderThree.y;
      this.tmpGliderPos.z = this.tmpGliderThree.z;
    } else {
      this.tmpGliderPos.x = fallbackX;
      this.tmpGliderPos.y = fallbackY + 0.55;
      this.tmpGliderPos.z = 0;
    }
    return this.tmpGliderPos;
  }

  private resolveCameraMode(onMenu: boolean, hud: HudSnapshot): CameraMode {
    if (onMenu) return 'title';
    if (hud.screen === 'boss_intro') return 'boss_intro';
    if (hud.screen === 'boss_flurry') return 'boss_flurry';
    if (hud.screen === 'tag_in') return 'tag_in';
    return hud.runMode;
  }

  private buildCombinedObstacles(
    worldObstacles: readonly ObstacleEntity[],
    playerDistance: number,
  ): void {
    this.mappedBossObstacles.length = 0;
    for (let i = 0; i < worldObstacles.length; i++) {
      this.mappedBossObstacles.push(worldObstacles[i]);
    }
    if (!this.bossController.isActive()) {
      return;
    }
    const projectiles = this.bossController.getActiveProjectiles();
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (p.resolved) {
        continue;
      }
      this.mappedBossObstacles.push({
        id: BOSS_VISUAL_PROJ_ID_BASE + p.id,
        kind: p.obstacleKind,
        lane: p.lane,
        widthLanes: p.lane === 'all' ? 3 : 1,
        z: playerDistance + p.z,
        y: p.y,
        width: p.width,
        height: p.height,
        depth: p.depth,
        hit: false,
        destroyed: false,
        destructible: false,
        requiresSlide: p.requiresSlide,
        requiresJump: p.requiresJump,
        requiresAttack: p.counterable,
        hp: 1,
        maxHp: 1,
        isProjectile: true,
        speedZ: p.speedZ,
        ownerBossId: p.bossId,
        telegraphed: true,
        color: p.color,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Character lifecycle & preloading
  // ---------------------------------------------------------------------------

  private ensureHeroInstance(id: CharacterId): void {
    if (this.heroCharacterId === id && this.heroInstance) {
      return;
    }
    this.disposeHeroInstance();
    this.heroCharacterId = id;
    this.heroInstance = this.rigManager.spawnInstance(id);
    if (this.renderer) {
      this.renderer.scene.add(this.heroInstance.root);
    }
  }

  private disposeHeroInstance(): void {
    if (!this.heroInstance) {
      return;
    }
    this.heroInstance.root.parent?.remove(this.heroInstance.root);
    this.heroInstance.dispose();
    this.heroInstance = null;
    this.heroCharacterId = null;
  }

  private ensureBossInstance(id: CharacterId): void {
    if (this.bossCharacterId === id && this.bossInstance) {
      return;
    }
    this.clearBossInstance();
    this.bossCharacterId = id;
    this.bossInstance = this.rigManager.spawnInstance(id);
    if (this.renderer) {
      this.renderer.scene.add(this.bossInstance.root);
    }
  }

  private clearBossInstance(): void {
    if (!this.bossInstance) {
      return;
    }
    this.bossInstance.root.parent?.remove(this.bossInstance.root);
    this.bossInstance.dispose();
    this.bossInstance = null;
    this.bossCharacterId = null;
  }

  private detachSceneFromRenderer(): void {
    if (!this.renderer) {
      return;
    }
    this.renderer.scene.remove(this.city.getSkyMesh());
    this.renderer.scene.remove(this.city.group);
    this.renderer.scene.remove(this.entities.group);
    this.renderer.scene.remove(this.vfx.group);
    if (this.heroInstance) {
      this.renderer.scene.remove(this.heroInstance.root);
    }
    if (this.bossInstance) {
      this.renderer.scene.remove(this.bossInstance.root);
    }
  }

  private preloadSquadAndIssue(issueNumber: number): void {
    const ids = new Set<CharacterId>(this.save.activeSquad);
    if (ids.size === 0) {
      ids.add('miles_morales');
    }
    if (issueNumber >= 1 && issueNumber <= 8) {
      const issue = getIssueDef(issueNumber);
      if (issue.bossId) {
        ids.add(issue.bossId);
      }
    }
    void this.rigManager.preload(Array.from(ids));
  }

  // ---------------------------------------------------------------------------
  // Window listeners, resize, visibility & debug hooks
  // ---------------------------------------------------------------------------

  private readonly handleResize = (): void => {
    if (!this.renderer || !this.canvas) {
      return;
    }
    this.renderer.resize();
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') {
      return;
    }
    this.documentHidden = document.hidden;
    if (this.documentHidden && isGameplayScreen(this.lastHudSnapshot.screen)) {
      this.gameLoop.pause();
    }
    this.syncLoopRunning();
  };

  private readonly handleFirstGesture = (): void => {
    this.audio.unlock();
  };

  private attachWindowListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') {
      return;
    }
    this.listenersAttached = true;
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointerdown', this.handleFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', this.handleFirstGesture, { capture: true, passive: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof ResizeObserver !== 'undefined' && this.canvas?.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas.parentElement);
    }
  }

  private detachWindowListeners(): void {
    if (!this.listenersAttached || typeof window === 'undefined') {
      return;
    }
    this.listenersAttached = false;
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointerdown', this.handleFirstGesture, { capture: true });
    window.removeEventListener('keydown', this.handleFirstGesture, { capture: true });
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  private getCanvasLogicalSize(): { width: number; height: number } {
    if (!this.canvas) {
      return { width: 1280, height: 720 };
    }
    return {
      width: Math.max(1, this.canvas.clientWidth || this.canvas.width),
      height: Math.max(1, this.canvas.clientHeight || this.canvas.height),
    };
  }

  private installDebugHooks(): void {
    if (typeof window === 'undefined') {
      return;
    }
    const base = this.gameLoop.getDebugHooks();
    this.debugHooks = {
      ...base,
      getState: () => ({
        ...base.getState(),
        heroReady: Boolean(this.heroInstance?.isLoaded),
      }),
      startIssue: (issueNumber) => {
        this.startStoryIssue(issueNumber);
      },
      startEndless: (dimension) => {
        this.startUnlimited(dimension);
      },
      setScreen: (screen) => {
        base.setScreen(screen);
        if (screen === 'menu' || screen === 'story_map' || screen === 'hangar') {
          this.setMenuView(screen);
        }
        this.syncLoopRunning();
      },
      setDimension: (dimension) => {
        base.setDimension(dimension);
        this.applyDimensionInstant(dimension);
      },
      setCharacter: (id) => {
        base.setCharacter(id);
        this.titlePreviewId = id;
        this.ensureHeroInstance(id);
        void this.rigManager.preload([id]);
      },
      spawnBossNow: (bossId) => {
        const chosen = bossId ?? this.lastHudSnapshot.boss?.characterId ?? BOSS_IDS[0];
        base.spawnBossNow(chosen);
        this.ensureBossInstance(chosen);
      },
      triggerBoss: (bossId) => {
        const chosen = bossId ?? getIssueDef(this.lastHudSnapshot.issueNumber || 2).bossId ?? 'green_goblin';
        base.spawnBossNow(chosen);
        this.ensureBossInstance(chosen);
      },
      setRunMode: (mode) => {
        base.setMode(mode);
      },
      getClipNames: (characterId) => {
        if (characterId && this.bossCharacterId === characterId && this.bossInstance?.isLoaded) {
          return [...this.bossInstance.clipNames];
        }
        if ((!characterId || this.heroCharacterId === characterId) && this.heroInstance?.isLoaded) {
          return [...this.heroInstance.clipNames];
        }
        return base.getClipNames(characterId);
      },
      getStats: () => ({
        ...this.gameLoop.getSave().stats,
        fps: Math.max(1, Math.round(this.measuredFps)),
        heroLoaded: Boolean(this.heroInstance?.isLoaded),
        bossLoaded: Boolean(this.bossInstance?.isLoaded),
        bossActive: this.bossController.isActive(),
        backgroundPaused: this.isBackgroundPaused(),
      }),
    };
    window.__spiderdashDebug = this.debugHooks;
  }

  private uninstallDebugHooks(): void {
    if (typeof window !== 'undefined' && window.__spiderdashDebug === this.debugHooks) {
      delete window.__spiderdashDebug;
    }
    this.debugHooks = null;
  }

  // Expose getters for clean unit/smoke inspection without coupling.
  getLastScreen(): GameScreenState {
    return this.lastScreen;
  }

  getPrevBossSpawnDist(): number {
    return this.prevBossSpawnDist;
  }
}
