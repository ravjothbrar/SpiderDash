import { getIssueDef } from '../data/issues';
import { getCharacterMultiplier, getSquadMultiplier, loadSave, saveSave } from '../data/storage';
import type {
  CharacterId,
  DimensionId,
  GameSettings,
  HudSnapshot,
  InputAction,
  SaveData,
} from '../types/game';

/**
 * Clean UI-to-game bridge implemented by the real `SpiderDashGame` engine
 * (or the standalone preview host before Wave 3 integration).
 */
export interface GameHostAdapter {
  attachCanvas(canvas: HTMLCanvasElement): void;
  detachCanvas(): void;
  startStoryIssue(issueNumber: number): void;
  startUnlimited(dimension?: DimensionId): void;
  pause(): void;
  resume(): void;
  quitToMenu(): void;
  triggerAction(action: InputAction): void;
  setSwingHold(active: boolean): void;
  previewCharacterOnTitle(id: CharacterId): void;
  applySettings(settings: GameSettings): void;
  onHudUpdate(cb: (snapshot: HudSnapshot) => void): () => void;
  getSave(): SaveData;
  updateSave(save: SaveData): void;
  setMenuView?: (view: 'menu' | 'story_map' | 'hangar') => void;
  dispose(): void;
}

type HostListener = (host: GameHostAdapter | null) => void;

let registeredHost: GameHostAdapter | null = null;
const hostListeners = new Set<HostListener>();

/**
 * Registers the active `GameHostAdapter` instance so `App` binds to it
 * automatically even when mounted before `SpiderDashGame` finishes booting.
 */
export function registerGameHost(adapter: GameHostAdapter | null): void {
  registeredHost = adapter;
  for (const listener of hostListeners) {
    listener(registeredHost);
  }
}

/** Returns the currently registered `GameHostAdapter`, if any. */
export function getRegisteredGameHost(): GameHostAdapter | null {
  return registeredHost;
}

/** Subscribes to `registerGameHost` updates; returns an unsubscribe callback. */
export function subscribeGameHost(listener: HostListener): () => void {
  hostListeners.add(listener);
  return () => {
    hostListeners.delete(listener);
  };
}

/** Builds a clean default `HudSnapshot` from persistent `SaveData`. */
export function createInitialHudSnapshot(save: SaveData): HudSnapshot {
  const leadId: CharacterId = save.activeSquad[0] ?? 'miles_morales';
  const squadMult = getSquadMultiplier(save);
  const issue = getIssueDef(1);
  return {
    screen: 'menu',
    issueNumber: 1,
    issueTitle: issue.title,
    dimension: issue.dimension,
    runMode: 'rooftop',
    score: 0,
    bestScore: save.bestEndlessScore,
    distance: 0,
    targetDistance: issue.targetDistance,
    progress: 0,
    vials: 0,
    iso8: 0,
    combo: 0,
    maxCombo: 0,
    comboTimer: 0,
    baseMultiplier: getCharacterMultiplier(save, leadId),
    squadMultiplier: squadMult,
    totalMultiplier: squadMult,
    activeCharacterId: leadId,
    squad: save.activeSquad.map((id, idx) => ({
      id,
      level: save.characterLevels[id] ?? 1,
      hp: 100,
      maxHp: 100,
      isKo: false,
      isActive: idx === 0,
      perkLabel: '',
      multiplier: getCharacterMultiplier(save, id),
    })),
    hp: 100,
    maxHp: 100,
    invulnerable: false,
    nearMissStreak: 0,
    starsEarned: 0,
    activePowerUps: [],
    popups: [],
    boss: null,
    lane: 0,
    speed: 0,
    speedRatio: 0,
    isAirborne: false,
    isSliding: false,
    isAttacking: false,
    canTagSwap: false,
    tagSwapCooldown: 0,
    isNewBest: false,
    audioMuted: save.settings.muted,
    elapsedSec: 0,
  };
}

/**
 * Lightweight standalone adapter used only when no `SpiderDashGame` host is
 * registered yet. Keeps menus, Story Map, Hangar, and Settings fully stateful.
 */
export function createStandaloneGameHost(): GameHostAdapter {
  let save = loadSave();
  let snapshot = createInitialHudSnapshot(save);
  const listeners = new Set<(snap: HudSnapshot) => void>();

  const emit = () => {
    for (const cb of listeners) {
      cb(snapshot);
    }
  };

  return {
    attachCanvas() {
      // No-op until real WebGL engine is attached.
    },
    detachCanvas() {
      // No-op until real WebGL engine is attached.
    },
    startStoryIssue(issueNumber: number) {
      const issue = getIssueDef(issueNumber);
      snapshot = {
        ...createInitialHudSnapshot(save),
        screen: 'playing',
        issueNumber: issue.number,
        issueTitle: issue.title,
        dimension: issue.dimension,
        targetDistance: issue.targetDistance,
        bestScore: save.bestScores[issue.number] ?? 0,
      };
      emit();
    },
    startUnlimited(dimension: DimensionId = 'brooklyn_sunset') {
      snapshot = {
        ...createInitialHudSnapshot(save),
        screen: 'playing',
        issueNumber: 0,
        issueTitle: 'Unlimited Run',
        dimension,
        targetDistance: 0,
        bestScore: save.bestEndlessScore,
      };
      emit();
    },
    pause() {
      if (snapshot.screen === 'playing' || snapshot.screen === 'boss_intro' || snapshot.screen === 'boss_flurry') {
        snapshot = { ...snapshot, screen: 'paused' };
        emit();
      }
    },
    resume() {
      if (snapshot.screen === 'paused') {
        snapshot = { ...snapshot, screen: 'playing' };
        emit();
      }
    },
    quitToMenu() {
      snapshot = { ...createInitialHudSnapshot(save), screen: 'menu' };
      emit();
    },
    triggerAction(action: InputAction) {
      if (action === 'pause') {
        if (snapshot.screen === 'paused') {
          this.resume();
        } else {
          this.pause();
        }
      }
    },
    setSwingHold() {
      // Handled by real engine when connected.
    },
    previewCharacterOnTitle(id: CharacterId) {
      snapshot = { ...snapshot, activeCharacterId: id };
      emit();
    },
    applySettings(settings: GameSettings) {
      save = { ...save, settings: { ...settings } };
      saveSave(save);
      snapshot = { ...snapshot, audioMuted: settings.muted };
      emit();
    },
    onHudUpdate(cb) {
      listeners.add(cb);
      cb(snapshot);
      return () => {
        listeners.delete(cb);
      };
    },
    getSave() {
      return save;
    },
    updateSave(nextSave: SaveData) {
      save = nextSave;
      saveSave(save);
      snapshot = {
        ...snapshot,
        squadMultiplier: getSquadMultiplier(save),
        totalMultiplier: getSquadMultiplier(save),
        audioMuted: save.settings.muted,
      };
      emit();
    },
    dispose() {
      listeners.clear();
    },
  };
}
