/**
 * Canonical rigging, animation, entity, HUD, save, and debug contracts for SpiderDash.
 * Shared across rigging validation, game engine, world/VFX, bosses/audio, and React UI.
 */

/** Canonical humanoid bone names expected on every playable/boss rig. */
export const HUMANOID_BONES = [
  'Root',
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftUpperArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightUpperArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'LeftToeBase',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
  'RightToeBase',
] as const;

export type HumanoidBoneName = (typeof HUMANOID_BONES)[number];

/** Optional character-specific rig bones (glider, waldoes, tentacles, props, coat tails). */
export const EXTRA_BONES = [
  'GliderRoot',
  'Waldo_UL_0',
  'Waldo_UL_1',
  'Waldo_UL_2',
  'Waldo_UR_0',
  'Waldo_UR_1',
  'Waldo_UR_2',
  'Waldo_LL_0',
  'Waldo_LL_1',
  'Waldo_LL_2',
  'Waldo_LR_0',
  'Waldo_LR_1',
  'Waldo_LR_2',
  'Tentacle_UL_0',
  'Tentacle_UL_1',
  'Tentacle_UL_2',
  'Tentacle_UL_3',
  'Tentacle_UR_0',
  'Tentacle_UR_1',
  'Tentacle_UR_2',
  'Tentacle_UR_3',
  'Tentacle_LL_0',
  'Tentacle_LL_1',
  'Tentacle_LL_2',
  'Tentacle_LL_3',
  'Tentacle_LR_0',
  'Tentacle_LR_1',
  'Tentacle_LR_2',
  'Tentacle_LR_3',
  'SpotOrb',
  'PropWebBangle',
  'CoatBack_L',
  'CoatBack_R',
] as const;

export type ExtraBoneName = (typeof EXTRA_BONES)[number];

export type CanonicalBoneName = HumanoidBoneName | ExtraBoneName;

/** Canonical AnimationClip names exported for all playable characters. */
export const PLAYABLE_CLIPS = [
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
] as const;

export type PlayableClipName = (typeof PLAYABLE_CLIPS)[number];

/** Additional AnimationClip names exported for villain boss encounters. */
export const VILLAIN_BOSS_CLIPS = [
  'boss_hover',
  'boss_attack',
  'boss_stagger',
] as const;

export type VillainBossClipName = (typeof VILLAIN_BOSS_CLIPS)[number];

export type ClipName = PlayableClipName | VillainBossClipName;

/** Character IDs matching exported GLB filenames under `./models/<id>.glb`. */
export const CHARACTER_IDS = [
  'miles_morales',
  'classic_spiderman',
  'spider-gwen',
  'indian_spiderman',
  'spiderman_noir',
  'iron_spider',
  'green_goblin',
  'the_spot',
  'doc_ock',
  'spiderman_2099',
] as const;

export type CharacterId = (typeof CHARACTER_IDS)[number];

export type Team = 'hero' | 'villain';

export type TraversalStyle = 'web' | 'glider' | 'tentacle' | 'portal' | 'laser_web';

export type DimensionId =
  | 'brooklyn_sunset'
  | 'midtown_skybridges'
  | 'earth65_watercolor'
  | 'mumbattan_festival'
  | 'oscorp_reactor'
  | 'times_square_storm'
  | 'nueva_york_2099';

export type RunMode = 'rooftop' | 'web_swing' | 'wall_crawl' | 'free_fall';

export type GameScreenState =
  | 'menu'
  | 'story_map'
  | 'hangar'
  | 'playing'
  | 'paused'
  | 'boss_intro'
  | 'boss_flurry'
  | 'tag_in'
  | 'victory'
  | 'gameover';

export type PowerUpType = 'shield' | 'gauntlets' | 'magnet' | 'slowmo' | 'boost2x';

export type InputAction =
  | 'left'
  | 'right'
  | 'jump'
  | 'slide'
  | 'attack'
  | 'pause'
  | 'tag_swap'
  | 'flurry_tap'
  | 'confirm';

export type LaneIndex = -1 | 0 | 1;

export type ComicPopupStyle =
  | 'hit'
  | 'onomatopoeia'
  | 'combo'
  | 'bonus'
  | 'warning'
  | 'counter'
  | 'boss';

export interface ComicPopup {
  id: string;
  text: string;
  subtext?: string;
  /** Normalized screen-space X coordinate (0 = left, 1 = right). */
  x: number;
  /** Normalized screen-space Y coordinate (0 = top, 1 = bottom). */
  y: number;
  color: string;
  strokeColor?: string;
  scale?: number;
  createdAt: number;
  durationMs: number;
  style?: ComicPopupStyle;
}

export type BossPhase =
  | 'intro'
  | 'approach'
  | 'attack'
  | 'vulnerable'
  | 'flurry'
  | 'stagger'
  | 'defeated';

export type BossTelegraphLane = LaneIndex | 'all' | 'overhead';

export interface BossSnapshot {
  characterId: CharacterId;
  name: string;
  shortName: string;
  phase: BossPhase;
  hp: number;
  maxHp: number;
  maxBars?: number;
  currentBar?: number;
  telegraphType?: string;
  telegraphLane?: BossTelegraphLane;
  /** All lanes targeted by the active/pending telegraph. */
  telegraphLanes?: LaneIndex[];
  /** Union of telegraphed lanes and lanes containing live un-reflected hostile projectiles. */
  activeDangerLanes?: LaneIndex[];
  /** Concise readable action cue for the HUD (e.g. 'MOVE TO SAFE LANE!', 'SLIDE UNDER!'). */
  telegraphActionHint?: string;
  /** True while an overhead slide-under beam is telegraphing or approaching. */
  incomingOverhead?: boolean;
  /** 0..1 warning buildup before impact or counter window. */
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
}

export interface ActivePowerUp {
  type: PowerUpType;
  remainingSec: number;
  durationSec: number;
  level?: number;
}

export interface SquadMemberState {
  id: CharacterId;
  level: number;
  hp: number;
  maxHp: number;
  isKo: boolean;
  isActive: boolean;
  perkLabel: string;
  multiplier: number;
}

export interface HudSnapshot {
  screen: GameScreenState;
  /** 1..8 for story issues, 0 for endless mode. */
  issueNumber: number;
  issueTitle: string;
  dimension: DimensionId;
  runMode: RunMode;
  score: number;
  bestScore: number;
  distance: number;
  targetDistance: number;
  /** 0..1 progress through current story issue (0 in endless). */
  progress: number;
  vials: number;
  iso8: number;
  combo: number;
  maxCombo: number;
  /** 0..1 remaining time in current combo window. */
  comboTimer: number;
  baseMultiplier: number;
  squadMultiplier: number;
  totalMultiplier: number;
  activeCharacterId: CharacterId;
  squad: SquadMemberState[];
  hp: number;
  maxHp: number;
  invulnerable: boolean;
  nearMissStreak: number;
  starsEarned: 0 | 1 | 2 | 3;
  activePowerUps: ActivePowerUp[];
  popups: ComicPopup[];
  boss: BossSnapshot | null;
  lane: LaneIndex;
  speed: number;
  /** 0..1 normalized speed across current issue range. */
  speedRatio: number;
  isAirborne: boolean;
  isSliding: boolean;
  isAttacking: boolean;
  canTagSwap: boolean;
  tagSwapCooldown: number;
  isNewBest: boolean;
  defeatReason?: string;
  fps?: number;
  portalWarning?: string;
  activeDimensionHop?: string;
  modeBanner?: string;
  milestoneBanner?: string;
  heroReady?: boolean;
  isoCharge?: number;
  isoChargeMax?: number;
  overdriveRemainingSec?: number;
  comboTag?: string;
  activeOpenLanes?: LaneIndex[];
  tutorialStep?: TutorialStepInfo | null;
  audioMuted: boolean;
  elapsedSec: number;
}

export interface TutorialStepInfo {
  index: number;
  total: number;
  title: string;
  desktopHint: string;
  mobileHint: string;
  action: 'dodge' | 'jump' | 'slide' | 'iso' | 'swing' | 'complete';
}

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GameSettings {
  muted: boolean;
  sfxVolume: number;
  musicVolume: number;
  graphicsQuality: GraphicsQuality;
  screenShake: boolean;
  comicPopups: boolean;
  touchSensitivity: number;
}

export interface GameStats {
  totalRuns: number;
  totalDistance: number;
  totalVialsCollected: number;
  totalEnemiesDefeated: number;
  totalBossesDefeated: number;
  totalFlawlessCounters: number;
}

export interface SaveData {
  version: number;
  vials: number;
  iso8: number;
  unlockedCharacters: CharacterId[];
  characterLevels: Partial<Record<CharacterId, number>>;
  activeSquad: CharacterId[];
  issueStars: Record<number, 0 | 1 | 2 | 3>;
  highestUnlockedIssue: number;
  defeatedBosses: CharacterId[];
  bestScores: Record<number, number>;
  bestEndlessScore: number;
  sandboxUnlockAll: boolean;
  tutorialCompleted?: boolean;
  settings: GameSettings;
  stats: GameStats;
  createdAt: number;
  updatedAt: number;
}

export type PerkType =
  | 'combo_shield'
  | 'vial_magnet'
  | 'score_boost'
  | 'counter_window'
  | 'starting_shield'
  | 'slowmo_bonus'
  | 'portal_dash'
  | 'gauntlet_power'
  | 'speed_multiplier';

export interface CharacterPerkDef {
  type: PerkType;
  label: string;
  description: string;
  /** Base numeric effect (seconds, multiplier delta, radius, etc.). */
  value: number;
  /** Additional effect gained per character level above Lv.1. */
  perLevel: number;
}

export type UnlockMethod = 'starter' | 'vials' | 'defeat_boss';

export interface CharacterUnlockRule {
  method: UnlockMethod;
  vialCost?: number;
  bossId?: CharacterId;
  issueNumber?: number;
  hint: string;
}

export interface BossProfileDef {
  attackPattern: string;
  projectileLabel: string;
  tagline: string;
  maxHp: number;
  flurryTarget: number;
  phases: number;
  issueNumber: number;
}

export interface CharacterDef {
  id: CharacterId;
  name: string;
  shortName: string;
  title: string;
  team: Team;
  traversalStyle: TraversalStyle;
  modelUrl: string;
  accentColor: string;
  secondaryColor: string;
  webColor: string;
  portraitAccent: string;
  comicTag: string;
  baseMultiplier: number;
  perk: CharacterPerkDef;
  unlock: CharacterUnlockRule;
  maxLevel: number;
  baseUpgradeVials: number;
  upgradeVialGrowth: number;
  isoMilestoneLevels: readonly number[];
  bio: string;
  bossProfile?: BossProfileDef;
}

export interface SetPieceMarker {
  /** Normalized issue start progress (0..1). */
  startProgress: number;
  /** Normalized issue end progress (0..1). */
  endProgress: number;
  mode: RunMode;
  label?: string;
  dimensionOverride?: DimensionId;
}

export interface IssueRewards {
  vials: number;
  iso8: number;
  firstClearBonusVials: number;
  unlocksBossId?: CharacterId;
}

export interface IssueDef {
  number: number;
  id: string;
  title: string;
  subtitle: string;
  dimension: DimensionId;
  /** Optional pool for live dimension-hopping issues (e.g., Issue #8). */
  dimensionsPool?: readonly DimensionId[];
  targetDistance: number;
  starThresholds: readonly [number, number, number];
  rewards: IssueRewards;
  setPieces: readonly SetPieceMarker[];
  bossId?: CharacterId;
  speedBase: number;
  speedMax: number;
  obstacleDensity: number;
  turretChance: number;
  droneChance: number;
  beamChance: number;
  coverPrimary: string;
  coverSecondary: string;
  coverAccent: string;
  tagline: string;
  issueCode: string;
  synopsis: string;
}

export type DimensionWeather =
  | 'clear'
  | 'sunset_dust'
  | 'rain'
  | 'petals'
  | 'sparks'
  | 'data_streams';

export interface DimensionPalette {
  id: DimensionId;
  name: string;
  shortName: string;
  vibeLabel: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  skyBottom: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  sunColor: string;
  sunIntensity: number;
  sunDirection: readonly [number, number, number];
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  ambientColor: string;
  ambientIntensity: number;
  rimColor: string;
  deckColor: string;
  deckEdgeColor: string;
  buildingColors: readonly string[];
  windowGlowColor: string;
  accentColor: string;
  secondaryAccent: string;
  neonColors: readonly string[];
  comicInkColor: string;
  weather: DimensionWeather;
  halftoneOpacity: number;
  vignetteColor: string;
}

export interface TrackSegment {
  id: number;
  index: number;
  startZ: number;
  length: number;
  endZ: number;
  mode: RunMode;
  dimension: DimensionId;
  hasGap: boolean;
  gapStartOffset?: number;
  gapLength?: number;
  laneWidth: number;
  roadWidth: number;
  elevation: number;
  deckY: number;
  propsSeed: number;
  hasWebAnchor?: boolean;
  isWallCrawl?: boolean;
  isPortalEntry?: boolean;
  isPortalExit?: boolean;
  portalTargetDimension?: DimensionId;
  environmentStyle?:
    | 'rooftop'
    | 'indoor_tunnel'
    | 'narrow_catwalk'
    | 'elevated_overpass'
    | 'subway_canyon';
  hasBlastDoor?: boolean;
  hasTunnelExitPortal?: boolean;
  openLanes?: LaneIndex[];
  hasGlassRunway?: boolean;
  hasOrangeTankRamp?: boolean;
}

export type ObstacleKind =
  | 'barrier_low'
  | 'barrier_high'
  | 'block_full'
  | 'ac_unit'
  | 'turret_red'
  | 'turret_blue'
  | 'drone_hover'
  | 'laser_beam'
  | 'billboard'
  | 'vent_steam'
  | 'portal_hazard'
  | 'pumpkin_bomb'
  | 'spot_portal'
  | 'tentacle_slam'
  | 'laser_web_wall';

export interface ObstacleEntity {
  id: number;
  kind: ObstacleKind;
  lane: LaneIndex | 'all';
  widthLanes: 1 | 2 | 3;
  z: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  hit: boolean;
  destroyed: boolean;
  destructible: boolean;
  requiresSlide: boolean;
  requiresJump: boolean;
  requiresAttack: boolean;
  isSlideKickable?: boolean;
  isAerialTarget?: boolean;
  hp: number;
  maxHp: number;
  isProjectile?: boolean;
  speedZ?: number;
  ownerBossId?: CharacterId;
  telegraphed?: boolean;
  color?: string;
  segmentId?: number;
}

export type PickupKind =
  | 'vial'
  | 'vial_cluster'
  | 'iso8'
  | 'iso_vial'
  | 'shield'
  | 'gauntlets'
  | 'magnet'
  | 'slowmo'
  | 'boost2x'
  | 'golden_ring'
  | 'portal_orb';

export interface PickupEntity {
  id: number;
  kind: PickupKind;
  lane: LaneIndex;
  z: number;
  y: number;
  value: number;
  collected: boolean;
  powerUpType?: PowerUpType;
  segmentId?: number;
  arcIndex?: number;
  ringRadius?: number;
}

export interface WorldSnapshot {
  distance: number;
  speed: number;
  mode: RunMode;
  dimension: DimensionId;
  lane: LaneIndex;
  playerY: number;
  segments: TrackSegment[];
  obstacles: ObstacleEntity[];
  pickups: PickupEntity[];
  activePortalDistance?: number;
}

/**
 * Debug and automated verification hooks attached to `window.__spiderdashDebug`.
 */
export interface DebugHooks {
  getState: () => HudSnapshot;
  getSave: () => SaveData;
  getWorld: () => WorldSnapshot;
  startIssue: (issueNumber: number) => void;
  startEndless: (dimension?: DimensionId) => void;
  setScreen: (screen: GameScreenState) => void;
  setCharacter: (id: CharacterId) => void;
  setSquad: (ids: CharacterId[]) => void;
  setDistance: (distance: number) => void;
  setScore: (score: number) => void;
  setMode: (mode: RunMode) => void;
  setDimension: (dimension: DimensionId) => void;
  setInvulnerable: (enabled: boolean) => void;
  grantPowerUp: (type: PowerUpType, durationSec?: number) => void;
  spawnObstacle: (kind: ObstacleKind, lane: LaneIndex, distanceAhead: number) => void;
  spawnBossNow: (bossId?: CharacterId) => void;
  damageBoss: (amount: number) => void;
  triggerFlurry: () => void;
  triggerTagIn: () => void;
  triggerVictory: () => void;
  triggerGameOver: (reason?: string) => void;
  unlockAll: (enabled: boolean) => void;
  addCurrency: (vials: number, iso8?: number) => void;
  setTimeScale: (scale: number) => void;
  sendInput: (action: InputAction) => void;
  getClipNames: (characterId?: CharacterId) => string[];
  getActiveClip: () => string | null;
  getCanvasSize: () => { width: number; height: number };
}

declare global {
  interface Window {
    __spiderdashDebug?: DebugHooks;
  }
}
