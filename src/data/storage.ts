import { CHARACTERS, getCharacterUpgradeCost } from './characters';
import { ISSUES } from './issues';
import { CHARACTER_IDS, type CharacterId, type GameSettings, type SaveData } from '../types/game';

/** Persistent browser storage key for SpiderDash progress and settings. */
export const SAVE_KEY = 'spiderdash_save_v1';

export const SAVE_VERSION = 1;

export const MAX_SQUAD_SIZE = 1;

export const DEFAULT_SETTINGS: GameSettings = {
  muted: false,
  sfxVolume: 0.85,
  musicVolume: 0.55,
  graphicsQuality: 'high',
  screenShake: true,
  comicPopups: true,
  touchSensitivity: 1.0,
};

function isValidCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && (CHARACTER_IDS as readonly string[]).includes(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cloneSave(save: SaveData): SaveData {
  return {
    ...save,
    unlockedCharacters: [...save.unlockedCharacters],
    characterLevels: { ...save.characterLevels },
    activeSquad: [...save.activeSquad],
    issueStars: { ...save.issueStars },
    defeatedBosses: [...save.defeatedBosses],
    bestScores: { ...save.bestScores },
    tutorialCompleted: save.tutorialCompleted === true,
    settings: { ...save.settings },
    stats: { ...save.stats },
  };
}

/** Creates a fresh default save with starter Miles Morales & Classic Spider-Man, 100 Vials, and 5 ISO-8. */
export function createDefaultSave(now = Date.now()): SaveData {
  return {
    version: SAVE_VERSION,
    vials: 100,
    iso8: 5,
    unlockedCharacters: ['miles_morales', 'classic_spiderman'],
    characterLevels: {
      miles_morales: 1,
      classic_spiderman: 1,
    },
    activeSquad: ['miles_morales'],
    issueStars: {},
    highestUnlockedIssue: 1,
    defeatedBosses: [],
    bestScores: {},
    bestEndlessScore: 0,
    sandboxUnlockAll: false,
    tutorialCompleted: false,
    settings: { ...DEFAULT_SETTINGS },
    stats: {
      totalRuns: 0,
      totalDistance: 0,
      totalVialsCollected: 0,
      totalEnemiesDefeated: 0,
      totalBossesDefeated: 0,
      totalFlawlessCounters: 0,
    },
    createdAt: now,
    updatedAt: now,
  };
}

function migrateSave(raw: unknown): SaveData {
  const base = createDefaultSave();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const obj = raw as Record<string, unknown>;

  const unlockedSet = new Set<CharacterId>(['miles_morales', 'classic_spiderman']);
  if (Array.isArray(obj.unlockedCharacters)) {
    for (const entry of obj.unlockedCharacters) {
      if (isValidCharacterId(entry)) {
        unlockedSet.add(entry);
      }
    }
  }

  const defeatedSet = new Set<CharacterId>();
  if (Array.isArray(obj.defeatedBosses)) {
    for (const entry of obj.defeatedBosses) {
      if (isValidCharacterId(entry)) {
        defeatedSet.add(entry);
      }
    }
  }

  const characterLevels: Partial<Record<CharacterId, number>> = {
    miles_morales: 1,
    classic_spiderman: 1,
  };
  if (obj.characterLevels && typeof obj.characterLevels === 'object') {
    for (const [key, val] of Object.entries(obj.characterLevels as Record<string, unknown>)) {
      if (isValidCharacterId(key) && typeof val === 'number' && Number.isFinite(val)) {
        characterLevels[key] = clamp(Math.floor(val), 1, CHARACTERS[key].maxLevel);
      }
    }
  }

  const sandboxUnlockAll = obj.sandboxUnlockAll === true;

  const activeSquad: CharacterId[] = [];
  if (Array.isArray(obj.activeSquad)) {
    for (const entry of obj.activeSquad) {
      if (
        isValidCharacterId(entry) &&
        !activeSquad.includes(entry) &&
        (sandboxUnlockAll || unlockedSet.has(entry)) &&
        activeSquad.length < MAX_SQUAD_SIZE
      ) {
        activeSquad.push(entry);
      }
    }
  }
  if (activeSquad.length === 0) {
    activeSquad.push('miles_morales');
  }

  const issueStars: Record<number, 0 | 1 | 2 | 3> = {};
  if (obj.issueStars && typeof obj.issueStars === 'object') {
    for (const [k, v] of Object.entries(obj.issueStars as Record<string, unknown>)) {
      const num = Number(k);
      if (Number.isInteger(num) && num >= 1 && num <= ISSUES.length && typeof v === 'number') {
        issueStars[num] = clamp(Math.floor(v), 0, 3) as 0 | 1 | 2 | 3;
      }
    }
  }

  const bestScores: Record<number, number> = {};
  if (obj.bestScores && typeof obj.bestScores === 'object') {
    for (const [k, v] of Object.entries(obj.bestScores as Record<string, unknown>)) {
      const num = Number(k);
      if (Number.isInteger(num) && num >= 1 && num <= ISSUES.length && typeof v === 'number' && Number.isFinite(v)) {
        bestScores[num] = Math.max(0, Math.floor(v));
      }
    }
  }

  const rawSettings = (obj.settings && typeof obj.settings === 'object'
    ? obj.settings
    : {}) as Record<string, unknown>;
  const quality = rawSettings.graphicsQuality;
  const settings: GameSettings = {
    muted: rawSettings.muted === true,
    sfxVolume:
      typeof rawSettings.sfxVolume === 'number' && Number.isFinite(rawSettings.sfxVolume)
        ? clamp(rawSettings.sfxVolume, 0, 1)
        : DEFAULT_SETTINGS.sfxVolume,
    musicVolume:
      typeof rawSettings.musicVolume === 'number' && Number.isFinite(rawSettings.musicVolume)
        ? clamp(rawSettings.musicVolume, 0, 1)
        : DEFAULT_SETTINGS.musicVolume,
    graphicsQuality: quality === 'low' || quality === 'medium' || quality === 'high' ? quality : 'high',
    screenShake: rawSettings.screenShake !== false,
    comicPopups: rawSettings.comicPopups !== false,
    touchSensitivity:
      typeof rawSettings.touchSensitivity === 'number' && Number.isFinite(rawSettings.touchSensitivity)
        ? clamp(rawSettings.touchSensitivity, 0.5, 2)
        : DEFAULT_SETTINGS.touchSensitivity,
  };

  const rawStats = (obj.stats && typeof obj.stats === 'object' ? obj.stats : {}) as Record<string, unknown>;
  const readStat = (key: keyof SaveData['stats']): number => {
    const val = rawStats[key];
    return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
  };

  return {
    version: SAVE_VERSION,
    vials:
      typeof obj.vials === 'number' && Number.isFinite(obj.vials)
        ? Math.max(0, Math.floor(obj.vials))
        : base.vials,
    iso8:
      typeof obj.iso8 === 'number' && Number.isFinite(obj.iso8)
        ? Math.max(0, Math.floor(obj.iso8))
        : base.iso8,
    unlockedCharacters: Array.from(unlockedSet),
    characterLevels,
    activeSquad,
    issueStars,
    highestUnlockedIssue:
      typeof obj.highestUnlockedIssue === 'number' && Number.isFinite(obj.highestUnlockedIssue)
        ? clamp(Math.floor(obj.highestUnlockedIssue), 1, ISSUES.length)
        : 1,
    defeatedBosses: Array.from(defeatedSet),
    bestScores,
    bestEndlessScore:
      typeof obj.bestEndlessScore === 'number' && Number.isFinite(obj.bestEndlessScore)
        ? Math.max(0, Math.floor(obj.bestEndlessScore))
        : 0,
    sandboxUnlockAll,
    tutorialCompleted: obj.tutorialCompleted === true,
    settings,
    stats: {
      totalRuns: readStat('totalRuns'),
      totalDistance: readStat('totalDistance'),
      totalVialsCollected: readStat('totalVialsCollected'),
      totalEnemiesDefeated: readStat('totalEnemiesDefeated'),
      totalBossesDefeated: readStat('totalBossesDefeated'),
      totalFlawlessCounters: readStat('totalFlawlessCounters'),
    },
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : base.createdAt,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : base.updatedAt,
  };
}

function getStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Loads and validates save data from `localStorage`, returning defaults on failure. */
export function loadSave(): SaveData {
  const storage = getStorage();
  if (!storage) {
    return createDefaultSave();
  }
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) {
      return createDefaultSave();
    }
    return migrateSave(JSON.parse(raw));
  } catch {
    return createDefaultSave();
  }
}

/** Safely persists save data to `localStorage`. Returns false if storage is unavailable. */
export function saveSave(save: SaveData): boolean {
  const storage = getStorage();
  if (!storage) {
    return false;
  }
  try {
    const stamped: SaveData = { ...save, updatedAt: Date.now(), version: SAVE_VERSION };
    storage.setItem(SAVE_KEY, JSON.stringify(stamped));
    return true;
  } catch {
    return false;
  }
}

/** Removes persisted save data and returns a clean default save object. */
export function resetSave(): SaveData {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(SAVE_KEY);
    } catch {
      // Ignore storage access errors in locked-down browsers.
    }
  }
  const fresh = createDefaultSave();
  saveSave(fresh);
  return fresh;
}

export function isCharacterUnlocked(save: SaveData, id: CharacterId): boolean {
  return save.sandboxUnlockAll || save.unlockedCharacters.includes(id);
}

export function isIssueUnlocked(save: SaveData, issueNum: number): boolean {
  if (issueNum < 1 || issueNum > ISSUES.length) {
    return false;
  }
  return save.sandboxUnlockAll || issueNum <= save.highestUnlockedIssue;
}

export function getCharacterLevel(save: SaveData, id: CharacterId): number {
  const level = save.characterLevels[id] ?? 1;
  return clamp(level, 1, CHARACTERS[id].maxLevel);
}

export function getCharacterMultiplier(save: SaveData, id: CharacterId): number {
  const def = CHARACTERS[id];
  const level = getCharacterLevel(save, id);
  return Number((def.baseMultiplier + (level - 1) * 0.15).toFixed(2));
}

export function getSquadMultiplier(save: SaveData): number {
  const activeId: CharacterId = save.activeSquad[0] ?? 'miles_morales';
  return getCharacterMultiplier(save, activeId);
}

/** Returns vial cost for upgrading from `level` to `level + 1` (using a generic baseline). */
export function getUpgradeCost(level: number, characterId: CharacterId = 'miles_morales'): {
  vials: number;
  iso8: number;
} {
  return getCharacterUpgradeCost(characterId, level);
}

export function unlockAllSandbox(save: SaveData, enabled: boolean): SaveData {
  const next = cloneSave(save);
  next.sandboxUnlockAll = enabled;
  if (!enabled) {
    const valid = next.activeSquad.filter((id) => next.unlockedCharacters.includes(id));
    next.activeSquad = valid.length > 0 ? [valid[0]] : ['miles_morales'];
  }
  next.updatedAt = Date.now();
  return next;
}

export function recordBossDefeat(save: SaveData, bossId: CharacterId): SaveData {
  const next = cloneSave(save);
  if (!next.defeatedBosses.includes(bossId)) {
    next.defeatedBosses.push(bossId);
  }
  if (!next.unlockedCharacters.includes(bossId)) {
    next.unlockedCharacters.push(bossId);
    next.characterLevels[bossId] = next.characterLevels[bossId] ?? 1;
  }
  next.stats.totalBossesDefeated += 1;
  next.updatedAt = Date.now();
  return next;
}

export interface IssueCompleteResult {
  save: SaveData;
  isNewBest: boolean;
  firstClear: boolean;
  vialsAwarded: number;
  iso8Awarded: number;
  unlockedBossId?: CharacterId;
}

export function recordIssueComplete(
  save: SaveData,
  issueNum: number,
  score: number,
  stars: 0 | 1 | 2 | 3,
  distance: number,
  vialsCollected: number,
  enemiesDefeated = 0,
  bossDefeatedId?: CharacterId,
): IssueCompleteResult {
  let next = cloneSave(save);
  const issue = ISSUES.find((entry) => entry.number === issueNum);

  const prevBest = next.bestScores[issueNum] ?? 0;
  const cleanScore = Math.max(0, Math.floor(score));
  const isNewBest = cleanScore > prevBest;
  if (isNewBest) {
    next.bestScores[issueNum] = cleanScore;
  }

  const prevStars = next.issueStars[issueNum] ?? 0;
  const firstClear = prevStars === 0 && stars > 0;
  if (stars > prevStars) {
    next.issueStars[issueNum] = stars;
  }

  if (stars > 0 && issueNum < ISSUES.length && issueNum + 1 > next.highestUnlockedIssue) {
    next.highestUnlockedIssue = issueNum + 1;
  }

  let vialsAwarded = Math.max(0, Math.floor(vialsCollected));
  let iso8Awarded = 0;
  let unlockedBossId: CharacterId | undefined;

  if (issue && stars > 0) {
    vialsAwarded += issue.rewards.vials;
    if (firstClear) {
      vialsAwarded += issue.rewards.firstClearBonusVials;
      iso8Awarded += issue.rewards.iso8;
    } else if (stars > prevStars) {
      iso8Awarded += 1;
    }
  }

  next.vials += vialsAwarded;
  next.iso8 += iso8Awarded;
  next.stats.totalRuns += 1;
  next.stats.totalDistance += Math.max(0, Math.floor(distance));
  next.stats.totalVialsCollected += Math.max(0, Math.floor(vialsCollected));
  next.stats.totalEnemiesDefeated += Math.max(0, Math.floor(enemiesDefeated));

  if (bossDefeatedId) {
    const hadBoss = next.unlockedCharacters.includes(bossDefeatedId);
    next = recordBossDefeat(next, bossDefeatedId);
    if (!hadBoss) {
      unlockedBossId = bossDefeatedId;
    }
  }

  next.updatedAt = Date.now();
  return { save: next, isNewBest, firstClear, vialsAwarded, iso8Awarded, unlockedBossId };
}

export function addCurrency(save: SaveData, vials: number, iso8 = 0): SaveData {
  const next = cloneSave(save);
  next.vials = Math.max(0, next.vials + Math.floor(vials));
  next.iso8 = Math.max(0, next.iso8 + Math.floor(iso8));
  next.updatedAt = Date.now();
  return next;
}

export function upgradeCharacter(
  save: SaveData,
  id: CharacterId,
): { save: SaveData; ok: boolean; reason?: string } {
  if (!isCharacterUnlocked(save, id)) {
    return { save, ok: false, reason: 'Character is locked.' };
  }
  const level = getCharacterLevel(save, id);
  const def = CHARACTERS[id];
  if (level >= def.maxLevel) {
    return { save, ok: false, reason: 'Already at max level.' };
  }
  const cost = getCharacterUpgradeCost(id, level);
  if (save.vials < cost.vials) {
    return { save, ok: false, reason: `Need ${cost.vials} Vials.` };
  }
  if (save.iso8 < cost.iso8) {
    return { save, ok: false, reason: `Need ${cost.iso8} ISO-8.` };
  }
  const next = cloneSave(save);
  next.vials -= cost.vials;
  next.iso8 -= cost.iso8;
  next.characterLevels[id] = level + 1;
  next.updatedAt = Date.now();
  return { save: next, ok: true };
}

export function unlockHero(
  save: SaveData,
  id: CharacterId,
): { save: SaveData; ok: boolean; reason?: string } {
  if (save.unlockedCharacters.includes(id)) {
    return { save, ok: false, reason: 'Already unlocked.' };
  }
  const def = CHARACTERS[id];
  if (def.unlock.method !== 'vials' || def.unlock.vialCost === undefined) {
    return { save, ok: false, reason: def.unlock.hint };
  }
  if (save.vials < def.unlock.vialCost) {
    return { save, ok: false, reason: `Need ${def.unlock.vialCost} Vials.` };
  }
  const next = cloneSave(save);
  next.vials -= def.unlock.vialCost;
  next.unlockedCharacters.push(id);
  next.characterLevels[id] = 1;
  next.updatedAt = Date.now();
  return { save: next, ok: true };
}

/** Equips a single unlocked character as active and persists via `saveSave`. */
export function setActiveCharacter(save: SaveData, id: CharacterId): SaveData {
  if (!isCharacterUnlocked(save, id)) {
    return save;
  }
  const next = cloneSave(save);
  next.activeSquad = [id];
  next.updatedAt = Date.now();
  saveSave(next);
  return next;
}

export function setSquad(save: SaveData, ids: CharacterId[]): SaveData {
  const firstUnlocked = ids.find((id) => isCharacterUnlocked(save, id));
  const next = cloneSave(save);
  next.activeSquad = [firstUnlocked ?? 'miles_morales'];
  next.updatedAt = Date.now();
  return next;
}

export function updateSettings(save: SaveData, partial: Partial<GameSettings>): SaveData {
  const next = cloneSave(save);
  next.settings = {
    ...next.settings,
    ...partial,
    sfxVolume: clamp(partial.sfxVolume ?? next.settings.sfxVolume, 0, 1),
    musicVolume: clamp(partial.musicVolume ?? next.settings.musicVolume, 0, 1),
    touchSensitivity: clamp(partial.touchSensitivity ?? next.settings.touchSensitivity, 0.5, 2),
  };
  next.updatedAt = Date.now();
  return next;
}

export function setTutorialCompleted(save: SaveData, completed: boolean): SaveData {
  const next = cloneSave(save);
  next.tutorialCompleted = completed;
  next.updatedAt = Date.now();
  return next;
}
