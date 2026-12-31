import type {
  DimensionId,
  LaneIndex,
  ObstacleEntity,
  ObstacleKind,
  PickupEntity,
  PickupKind,
  PlayableClipName,
  PowerUpType,
  RunMode,
  TrackSegment,
  TraversalStyle,
} from '../types/game';

/** Fixed simulation timestep (60 Hz). */
export const DT = 1 / 60;

/** Canonical X coordinates for Left (-1), Center (0), and Right (+1) lanes. */
export const LANES: readonly [number, number, number] = [-2.6, 0, 2.6];

export const LANE_WIDTH = 2.6;
export const ROAD_WIDTH = 8.4;

/** Snappy lane-switch tween duration (seconds). */
export const LANE_SWITCH_DURATION = 0.13;

/** Player standing & sliding collider heights (meters). */
export const PLAYER_HEIGHT = 1.8;
export const SLIDE_HEIGHT = 0.78;
export const PLAYER_HALF_WIDTH = 0.44;
export const PLAYER_HALF_DEPTH = 0.42;

/** Slide duration (seconds). */
export const SLIDE_DURATION = 0.55;

/** Jump & vertical physics tuning (symmetric parabolic arc: ~2.25m peak, ~0.626s airtime — ~15% shorter). */
export const JUMP_VELOCITY = 14.4;
export const RAMP_LAUNCH_VELOCITY = 17.2;
export const GRAVITY = -46;
export const FAST_FALL_ACCEL = -58;
export const SHORT_HOP_GRAVITY_MULT = 1.0;
export const SWING_DEATH_FLOOR_Y = 0.35;

/** Forgiveness windows. */
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER_TIME = 0.16;
export const LEDGE_MANTLE_FORGIVENESS = 0.45;
export const STUMBLE_WINDOW_SEC = 3.5;
export const STUMBLE_DIP_DURATION = 0.52;
export const STUMBLE_INVULN_DURATION = 0.95;
export const SHIELD_BREAK_INVULN = 1.6;
export const ATTACK_DURATION = 0.34;
export const NEAR_MISS_MARGIN = 0.85;

/** Scoring constants emitted on events (GameLoop multiplies by active multiplier). */
export const NEAR_MISS_BASE_SCORE = 150;
export const NEAR_MISS_COMBO = 1;
export const GOLDEN_RING_BASE_SCORE = 500;
export const GOLDEN_RING_COMBO = 3;
export const PORTAL_ORB_BASE_SCORE = 250;
export const PORTAL_ORB_COMBO = 2;
export const SMASH_BASE_SCORE = 250;
export const SMASH_TURRET_SCORE = 400;
export const VIAL_BASE_SCORE = 50;
export const VIAL_CLUSTER_SCORE = 200;
export const ISO8_BASE_SCORE = 300;
export const ISO_VIAL_BASE_SCORE = 350;

/** Web-Swing altitude & arc constants. */
export const SWING_BASE_ALTITUDE = 4.6;
export const SWING_ARC_AMPLITUDE = 2.4;
export const SWING_ANGULAR_SPEED = 1.95;
export const SWING_MAX_CEILING = 7.8;
export const SWING_PEAK_BOOST_DURATION = 0.65;

export type PhysicsEventType =
  | 'jump'
  | 'flip'
  | 'fast_fall'
  | 'slide'
  | 'dodge_left'
  | 'dodge_right'
  | 'air_dodge_left'
  | 'air_dodge_right'
  | 'attack'
  | 'vial_pickup'
  | 'iso8_pickup'
  | 'powerup_pickup'
  | 'ring_pass'
  | 'smash'
  | 'near_miss'
  | 'stumble'
  | 'shield_break'
  | 'ko'
  | 'mode_change'
  | 'dimension_change'
  | 'swing_attach'
  | 'swing_release'
  | 'wall_vault';

export interface PhysicsEvent {
  type: PhysicsEventType;
  x: number;
  y: number;
  z: number;
  lane: LaneIndex;
  value?: number;
  comboDelta?: number;
  scoreDelta?: number;
  powerUpType?: PowerUpType;
  obstacleKind?: ObstacleKind;
  pickupKind?: PickupKind;
  mode?: RunMode;
  dimension?: DimensionId;
  reason?: string;
  peakBonus?: boolean;
  traversalStyle?: TraversalStyle;
  clipHint?: PlayableClipName;
}

export interface PhysicsStepInput {
  /** Base target forward speed (m/s) before temporary swing/stumble modifiers. */
  targetSpeed: number;
  left?: boolean;
  right?: boolean;
  jump?: boolean;
  slide?: boolean;
  attack?: boolean;
  /** True while Space / Up / touch-hold is held down. */
  holdActive: boolean;
  /** Active traversal style for Web-Swing / Glider-Fly feel & events. */
  traversalStyle?: TraversalStyle;
  /** Active defensive/offensive status flags from GameLoop. */
  shieldActive?: boolean;
  gauntletsActive?: boolean;
  magnetActive?: boolean;
  /** Passive magnet radius (meters) from hero perks (e.g., Pavitr). */
  passiveMagnetRadius?: number;
  invulnerable?: boolean;
  /** Keep swing floor safe during interactive tutorial prompts. */
  tutorialSafe?: boolean;
  /** External forced mode override (if null/undefined, derived from TrackSegment). */
  modeOverride?: RunMode;
  /** World track segments covering current position. */
  segments: TrackSegment[];
  obstacles: ObstacleEntity[];
  pickups: PickupEntity[];
  /** Optional world-time scale factor (used by Slow-Mo power-up). */
  dt?: number;
}

export interface PhysicsState {
  distance: number;
  prevDistance: number;
  speed: number;
  lane: LaneIndex;
  targetLane: LaneIndex;
  prevLaneX: number;
  x: number;
  y: number;
  vy: number;
  height: number;
  laneSwitchTimer: number;
  isSwitchingLane: boolean;
  isAirborne: boolean;
  isFlipping: boolean;
  flipTimer: number;
  isFastFalling: boolean;
  isSliding: boolean;
  slideTimer: number;
  isAttacking: boolean;
  attackTimer: number;
  isSwinging: boolean;
  swingAutoReleaseLock: boolean;
  swingPhase: number;
  swingBoostTimer: number;
  swingLastPeakBonus: boolean;
  swingUnattachedTimer: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  stumbleTimer: number;
  stumbleDipTimer: number;
  internalInvulnTimer: number;
  modeEntryTimer: number;
  modeEntryDuration: number;
  runMode: RunMode;
  dimension: DimensionId;
  activeSegmentId: number;
  lastGroundY: number;
  isKo: boolean;
  koReason?: string;
  activeClip: PlayableClipName;
  swingAnchorY: number;
}

export interface SurfaceSample {
  overGround: boolean;
  inGap: boolean;
  surfaceY: number;
  segment: TrackSegment | null;
  gapEndZ?: number;
  isRamp: boolean;
  rampSlope: number;
}

const GAUNTLET_SMASHABLE: ReadonlySet<ObstacleKind> = new Set<ObstacleKind>([
  'barrier_low',
  'barrier_high',
  'ac_unit',
  'turret_red',
  'turret_blue',
  'drone_hover',
  'vent_steam',
]);

const ATTACK_SMASHABLE: ReadonlySet<ObstacleKind> = new Set<ObstacleKind>([
  'turret_red',
  'drone_hover',
  'barrier_high',
]);

export function laneToX(lane: LaneIndex): number {
  return LANES[lane + 1];
}

function clampLane(value: number): LaneIndex {
  if (value <= -1) return -1;
  if (value >= 1) return 1;
  return 0;
}

function easeOutCubic(t: number): number {
  const inv = 1 - Math.min(1, Math.max(0, t));
  return 1 - inv * inv * inv;
}

function getObstacleCenterX(obs: ObstacleEntity): number {
  if (obs.lane === 'all') {
    return 0;
  }
  return laneToX(obs.lane);
}

function getObstacleHalfWidth(obs: ObstacleEntity): number {
  if (obs.lane === 'all' || obs.widthLanes === 3) {
    return ROAD_WIDTH * 0.5;
  }
  return Math.max(0.45, obs.width * 0.5);
}

/**
 * Pure deterministic simulation kernel for SpiderDash.
 * Zero Three.js or DOM dependencies so Vitest can run it directly at 60Hz.
 */
export class PhysicsController {
  private state: PhysicsState;
  private readonly nearMissedIds = new Set<number>();
  private readonly triggeredPortalSegmentIds = new Set<number>();
  private readonly prevObstacleZ = new Map<number, number>();
  private lastRampSlope = 0;

  constructor(initialDimension: DimensionId = 'brooklyn_sunset') {
    this.state = this.createInitialState(initialDimension);
  }

  private createInitialState(dimension: DimensionId): PhysicsState {
    return {
      distance: 0,
      prevDistance: 0,
      speed: 24,
      lane: 0,
      targetLane: 0,
      prevLaneX: 0,
      x: 0,
      y: 0,
      vy: 0,
      height: PLAYER_HEIGHT,
      laneSwitchTimer: LANE_SWITCH_DURATION,
      isSwitchingLane: false,
      isAirborne: false,
      isFlipping: false,
      flipTimer: 0,
      isFastFalling: false,
      isSliding: false,
      slideTimer: 0,
      isAttacking: false,
      attackTimer: 0,
      isSwinging: false,
      swingAutoReleaseLock: false,
      swingPhase: 0,
      swingBoostTimer: 0,
      swingLastPeakBonus: false,
      swingUnattachedTimer: 0,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      stumbleTimer: 0,
      stumbleDipTimer: 0,
      internalInvulnTimer: 0,
      modeEntryTimer: 0,
      modeEntryDuration: 0,
      runMode: 'rooftop',
      dimension,
      activeSegmentId: -1,
      lastGroundY: 0,
      isKo: false,
      koReason: undefined,
      activeClip: 'run',
      swingAnchorY: 18,
    };
  }

  public reset(initialDimension: DimensionId = 'brooklyn_sunset', startSpeed = 24): void {
    this.state = this.createInitialState(initialDimension);
    this.state.speed = startSpeed;
    this.nearMissedIds.clear();
    this.triggeredPortalSegmentIds.clear();
    this.prevObstacleZ.clear();
    this.lastRampSlope = 0;
  }

  public getState(): PhysicsState {
    return { ...this.state };
  }

  public setPosition(distance: number, lane?: LaneIndex, y?: number): void {
    this.state.distance = Math.max(0, distance);
    this.state.prevDistance = this.state.distance;
    if (lane !== undefined) {
      this.state.lane = lane;
      this.state.targetLane = lane;
      this.state.x = laneToX(lane);
      this.state.prevLaneX = this.state.x;
      this.state.isSwitchingLane = false;
      this.state.laneSwitchTimer = LANE_SWITCH_DURATION;
    }
    if (y !== undefined) {
      this.state.y = y;
      this.state.lastGroundY = y;
    }
  }

  public setMode(mode: RunMode): PhysicsEvent | null {
    if (this.state.runMode === mode) {
      return null;
    }
    const prev = this.state.runMode;
    this.state.runMode = mode;
    this.state.modeEntryTimer = 2.2;
    this.state.modeEntryDuration = 2.2;
    this.state.swingUnattachedTimer = 0;
    if (mode !== 'rooftop') {
      this.state.jumpBufferTimer = 0;
    }
    if (mode !== 'web_swing') {
      this.state.isSwinging = false;
      this.state.swingAutoReleaseLock = false;
    }
    if (mode === 'wall_crawl') {
      this.state.y = 0;
      this.state.lastGroundY = 0;
      this.state.isAirborne = false;
      this.state.isSliding = false;
      this.state.slideTimer = 0;
      this.state.isFlipping = false;
      this.state.flipTimer = 0;
      this.state.isAttacking = false;
      this.state.attackTimer = 0;
      this.state.stumbleDipTimer = 0;
      this.state.vy = 0;
      this.state.height = PLAYER_HEIGHT;
    } else if (mode === 'free_fall') {
      this.state.isAirborne = true;
      this.state.isSliding = false;
      this.state.slideTimer = 0;
      this.state.isFlipping = false;
      this.state.flipTimer = 0;
      this.state.height = PLAYER_HEIGHT;
    } else if (mode === 'web_swing') {
      this.state.isAirborne = true;
      this.state.isSliding = false;
      this.state.slideTimer = 0;
      this.state.height = PLAYER_HEIGHT;
      if (this.state.y < SWING_BASE_ALTITUDE - 1.2) {
        this.state.y = SWING_BASE_ALTITUDE - 0.6;
      }
      this.state.vy = Math.max(this.state.vy, 4);
    } else if (prev === 'wall_crawl') {
      // Vault crisply onto the rooftop when exiting a wall section.
      this.state.vy = 11.5;
      this.state.isAirborne = true;
      this.state.isFlipping = true;
      this.state.flipTimer = 0.50;
    }
    this.updateActiveClip();
    return {
      type: 'mode_change',
      x: this.state.x,
      y: this.state.y,
      z: this.state.distance,
      lane: this.state.lane,
      mode,
    };
  }

  public setDimension(dimension: DimensionId): void {
    this.state.dimension = dimension;
  }

  public clearKo(): void {
    this.state.isKo = false;
    this.state.koReason = undefined;
    this.state.stumbleTimer = 0;
    this.state.stumbleDipTimer = 0;
    this.state.internalInvulnTimer = 2.0;
    this.state.isFastFalling = false;
    this.state.isFlipping = false;
    this.state.flipTimer = 0;
    this.state.swingAutoReleaseLock = false;
    this.state.jumpBufferTimer = 0;
    this.state.vy = 0;
    if (this.state.runMode === 'rooftop' && this.state.y < this.state.lastGroundY) {
      this.state.y = this.state.lastGroundY;
      this.state.isAirborne = false;
    }
    this.updateActiveClip();
  }

  public clearStumble(): void {
    this.state.stumbleTimer = 0;
    this.state.stumbleDipTimer = 0;
    this.state.internalInvulnTimer = Math.max(this.state.internalInvulnTimer, 1.2);
    this.updateActiveClip();
  }

  public groundAt(y: number): void {
    this.state.y = y;
    this.state.lastGroundY = y;
    this.state.vy = 0;
    this.state.isAirborne = false;
    this.state.isFlipping = false;
    this.state.flipTimer = 0;
    this.updateActiveClip();
  }

  /** Evaluates the rooftop/gap/ramp surface at world forward coordinate `z`. */
  public sampleSurface(z: number, segments: TrackSegment[]): SurfaceSample {
    let segment: TrackSegment | null = null;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (z >= seg.startZ && z < seg.endZ) {
        segment = seg;
        break;
      }
    }
    if (!segment) {
      return {
        overGround: true,
        inGap: false,
        surfaceY: this.state.lastGroundY,
        segment: null,
        isRamp: false,
        rampSlope: 0,
      };
    }

    if (segment.mode !== 'rooftop') {
      return {
        overGround: segment.mode === 'wall_crawl',
        inGap: segment.mode === 'web_swing',
        surfaceY: segment.deckY,
        segment,
        isRamp: false,
        rampSlope: 0,
      };
    }

    if (
      segment.hasGap &&
      segment.gapStartOffset !== undefined &&
      segment.gapLength !== undefined &&
      segment.gapLength > 0
    ) {
      const gapStart = segment.startZ + segment.gapStartOffset;
      const gapEnd = gapStart + segment.gapLength;
      if (z >= gapStart && z < gapEnd) {
        return {
          overGround: false,
          inGap: true,
          surfaceY: -999,
          segment,
          gapEndZ: gapEnd,
          isRamp: false,
          rampSlope: 0,
        };
      }
    }

    // Slope interpolation when a rooftop segment acts as a ramp (`elevation !== deckY`).
    const isRamp = Math.abs(segment.deckY - segment.elevation) > 0.05 && segment.length > 0;
    if (isRamp) {
      const t = Math.min(1, Math.max(0, (z - segment.startZ) / segment.length));
      const surfaceY = segment.elevation + (segment.deckY - segment.elevation) * t;
      return {
        overGround: true,
        inGap: false,
        surfaceY,
        segment,
        isRamp: true,
        rampSlope: (segment.deckY - segment.elevation) / segment.length,
      };
    }

    return {
      overGround: true,
      inGap: false,
      surfaceY: segment.deckY,
      segment,
      isRamp: false,
      rampSlope: 0,
    };
  }

  /** Advances the deterministic simulation by one tick (`dt = DT` by default). */
  public step(input: PhysicsStepInput): PhysicsEvent[] {
    const dt = input.dt ?? DT;
    const events: PhysicsEvent[] = [];
    const s = this.state;

    if (s.isKo) {
      return events;
    }

    s.prevDistance = s.distance;

    // 1. Decay timers.
    if (s.stumbleTimer > 0) {
      s.stumbleTimer = Math.max(0, s.stumbleTimer - dt);
    }
    if (s.stumbleDipTimer > 0) {
      s.stumbleDipTimer = Math.max(0, s.stumbleDipTimer - dt);
    }
    if (s.internalInvulnTimer > 0) {
      s.internalInvulnTimer = Math.max(0, s.internalInvulnTimer - dt);
    }
    if (s.swingBoostTimer > 0) {
      s.swingBoostTimer = Math.max(0, s.swingBoostTimer - dt);
    }
    if (s.flipTimer > 0) {
      s.flipTimer = Math.max(0, s.flipTimer - dt);
      if (s.flipTimer === 0) {
        s.isFlipping = false;
      }
    }
    if (s.modeEntryTimer > 0) {
      s.modeEntryTimer = Math.max(0, s.modeEntryTimer - dt);
    }
    if (s.attackTimer > 0) {
      s.attackTimer = Math.max(0, s.attackTimer - dt);
      if (s.attackTimer === 0) {
        s.isAttacking = false;
      }
    }
    if (s.coyoteTimer > 0) {
      s.coyoteTimer = Math.max(0, s.coyoteTimer - dt);
    }
    if (s.jumpBufferTimer > 0) {
      s.jumpBufferTimer = Math.max(0, s.jumpBufferTimer - dt);
    }

    // 2. Determine forward speed with subtle swing/stumble/mode/ease-in modifiers
    //    and smooth exponential damping so speed never spikes sharply in a single frame.
    let speedMult = 1.0;
    if (s.stumbleDipTimer > 0) {
      speedMult *= 0.88;
    }
    if (s.runMode === 'web_swing') {
      if (s.swingBoostTimer > 0) {
        speedMult *= 1.06;
      } else if (s.isSwinging) {
        speedMult *= 1.05;
      }
    } else if (s.runMode === 'free_fall') {
      speedMult *= 0.92;
    } else if (s.runMode === 'wall_crawl') {
      speedMult *= 0.95;
    }
    const modeEntryFactor =
      s.modeEntryTimer > 0
        ? 0.9 + 0.1 * (1 - s.modeEntryTimer / Math.max(0.01, s.modeEntryDuration))
        : 1.0;
    const desiredSpeed = input.targetSpeed * speedMult * modeEntryFactor;
    s.speed += (desiredSpeed - s.speed) * Math.min(1, dt * 2.0);

    // 3. Honor single-lane shut-offs (`openLanes`) and handle lane switches.
    const currSeg = this.sampleSurface(s.distance, input.segments).segment;
    const upcomingSeg = this.sampleSurface(s.distance + 1.5, input.segments).segment;
    const activeOpenLanes =
      currSeg?.openLanes && currSeg.openLanes.length > 0
        ? currSeg.openLanes
        : upcomingSeg?.openLanes && upcomingSeg.openLanes.length === 1
          ? upcomingSeg.openLanes
          : undefined;

    if (activeOpenLanes && activeOpenLanes.length > 0 && !activeOpenLanes.includes(s.targetLane)) {
      let bestLane = activeOpenLanes[0];
      let bestDist = Math.abs(bestLane - s.targetLane);
      for (let i = 1; i < activeOpenLanes.length; i++) {
        const d = Math.abs(activeOpenLanes[i] - s.targetLane);
        if (d < bestDist) {
          bestDist = d;
          bestLane = activeOpenLanes[i];
        }
      }
      s.prevLaneX = s.x;
      s.targetLane = bestLane;
      s.lane = bestLane;
      s.laneSwitchTimer = 0;
      s.isSwitchingLane = true;
      if (s.isSliding && !this.hasOverheadBeamDirectlyAt(s.distance, laneToX(bestLane), input.obstacles)) {
        s.isSliding = false;
        s.slideTimer = 0;
        s.height = PLAYER_HEIGHT;
      }
    }

    const requestedDir: -1 | 0 | 1 =
      input.left && !input.right ? -1 : input.right && !input.left ? 1 : 0;
    if (requestedDir !== 0) {
      const nextLane = clampLane(s.targetLane + requestedDir);
      const allowedByOpenLanes = !activeOpenLanes || activeOpenLanes.includes(nextLane);
      if (nextLane !== s.targetLane && allowedByOpenLanes) {
        s.prevLaneX = s.x;
        s.targetLane = nextLane;
        s.lane = nextLane;
        s.laneSwitchTimer = 0;
        s.isSwitchingLane = true;

        if (s.isSliding && !this.hasOverheadBeamDirectlyAt(s.distance, laneToX(nextLane), input.obstacles)) {
          s.isSliding = false;
          s.slideTimer = 0;
          s.height = PLAYER_HEIGHT;
        }

        const isAir = s.isAirborne || s.runMode === 'web_swing' || s.runMode === 'free_fall';
        const dodgeType: PhysicsEventType = isAir
          ? requestedDir < 0
            ? 'air_dodge_left'
            : 'air_dodge_right'
          : requestedDir < 0
            ? 'dodge_left'
            : 'dodge_right';
        events.push({
          type: dodgeType,
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: nextLane,
          clipHint: dodgeType,
        });
      }
    }

    // 4. Advance snappy ease-out lane interpolation.
    if (s.isSwitchingLane) {
      s.laneSwitchTimer = Math.min(LANE_SWITCH_DURATION, s.laneSwitchTimer + dt);
      const t = s.laneSwitchTimer / LANE_SWITCH_DURATION;
      const eased = easeOutCubic(t);
      const targetX = laneToX(s.targetLane);
      s.x = s.prevLaneX + (targetX - s.prevLaneX) * eased;
      if (t >= 1) {
        s.x = targetX;
        s.isSwitchingLane = false;
      }
    } else {
      s.x = laneToX(s.targetLane);
    }

    // 5. Handle Attack input.
    if (input.attack) {
      s.isAttacking = true;
      s.attackTimer = ATTACK_DURATION;
      events.push({
        type: 'attack',
        x: s.x,
        y: s.y,
        z: s.distance,
        lane: s.lane,
        clipHint: 'attack',
      });
    }

    // 6. Mode-specific vertical & action simulation.
    const traversalStyle: TraversalStyle = input.traversalStyle ?? 'web';
    if (s.runMode === 'rooftop') {
      this.stepRooftopActions(input, dt, events);
    } else if (s.runMode === 'web_swing') {
      this.stepWebSwing(input, dt, traversalStyle, events);
    } else if (s.runMode === 'wall_crawl') {
      this.stepWallCrawl(input, dt);
    } else if (s.runMode === 'free_fall') {
      this.stepFreeFall(input, dt);
    }

    // 7. Move forward along track Z (= distance).
    s.distance += s.speed * dt;

    // 8. Check segment transitions (mode_change, wall_vault, dimension_change).
    this.handleSegmentTransitions(input, events);

    // 9. Resolve surface grounding, coyote time, ledge-catch mantle, ramp launch, and gap fall KO.
    if (s.runMode === 'rooftop') {
      this.resolveRooftopSurface(input.segments, dt, events);
    }

    // 10. Resolve pickups & magnet pull.
    this.resolvePickups(input, dt, events);

    // 11. Resolve obstacle collisions, smashing, 2-hit stumble rule, shield break, and near misses.
    this.resolveObstacles(input, events);

    // 12. Update canonical animation clip hint.
    this.updateActiveClip();

    return events;
  }

  private hasOverheadBeamDirectlyAt(z: number, x: number, obstacles: ObstacleEntity[]): boolean {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (obs.destroyed || !obs.requiresSlide) continue;
      if (Math.abs(obs.z - z) > obs.depth * 0.5 + 1.1) continue;
      const obsX = getObstacleCenterX(obs);
      const halfW = getObstacleHalfWidth(obs);
      if (Math.abs(x - obsX) <= halfW + PLAYER_HALF_WIDTH) {
        return true;
      }
    }
    return false;
  }

  private findNearbyKickableEnemy(
    obstacles: ObstacleEntity[],
    lane: LaneIndex,
    z: number,
  ): ObstacleEntity | null {
    const reach = Math.max(6.4, this.state.speed * 0.36);
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (obs.destroyed || obs.hit) continue;
      const kickable =
        Boolean(obs.isSlideKickable) || obs.kind === 'block_full' || obs.kind === 'turret_red';
      if (!kickable) continue;
      if (obs.lane !== 'all' && obs.lane !== lane) continue;
      if (obs.z >= z - 1.0 && obs.z <= z + reach) {
        return obs;
      }
    }
    return null;
  }

  private hasNearbyLowBarrier(
    obstacles: ObstacleEntity[],
    lane: LaneIndex,
    z: number,
    maxZ?: number,
  ): boolean {
    const reach = Math.max(6.4, this.state.speed * 0.36);
    const limitZ = maxZ !== undefined ? Math.min(z + reach, maxZ) : z + reach;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (obs.destroyed || !obs.requiresJump) continue;
      if (obs.lane !== 'all' && obs.lane !== lane) continue;
      if (obs.z >= z - 0.3 && obs.z <= limitZ) {
        return true;
      }
    }
    return false;
  }

  private hasUpcomingGap(segments: TrackSegment[], z: number): boolean {
    const reach = Math.max(10.0, this.state.speed * 0.35);
    const maxZ = z + reach;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.mode !== 'rooftop' || !seg.hasGap) continue;
      if (seg.gapStartOffset === undefined || !seg.gapLength || seg.gapLength <= 0) continue;
      const gapStart = seg.startZ + seg.gapStartOffset;
      if (gapStart >= z - 0.5 && gapStart <= maxZ) {
        return true;
      }
    }
    return false;
  }

  private hasNearbyOverheadBarrier(
    obstacles: ObstacleEntity[],
    lane: LaneIndex,
    z: number,
    maxZ?: number,
  ): boolean {
    const limitZ = maxZ ?? z + 6.4;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (obs.destroyed || !obs.requiresSlide) continue;
      if (obs.lane !== 'all' && obs.lane !== lane) continue;
      if (obs.z >= z - 0.3 && obs.z <= limitZ) {
        return true;
      }
    }
    return false;
  }

  private stepRooftopActions(input: PhysicsStepInput, dt: number, events: PhysicsEvent[]): void {
    const s = this.state;

    // Slide timer update.
    if (s.isSliding) {
      s.slideTimer = Math.max(0, s.slideTimer - dt);
      if (s.slideTimer === 0) {
        s.isSliding = false;
        s.height = PLAYER_HEIGHT;
      }
    }

    // Also allow swiping up while already airborne right before a kickable enemy to punch through;
    // otherwise buffer the jump so pre-landing taps fire immediately upon touchdown!
    if (input.jump && s.isAirborne && s.coyoteTimer <= 0) {
      const airEnemy = this.findNearbyKickableEnemy(input.obstacles, s.targetLane, s.distance);
      if (airEnemy) {
        s.isAttacking = true;
        s.attackTimer = 0.48;
        events.push({
          type: 'attack',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          clipHint: 'attack',
        });
      } else {
        s.jumpBufferTimer = JUMP_BUFFER_TIME;
      }
    }

    // Jump or short jumping-punch when swiping up near a kickable enemy.
    const wantJumpNow = input.jump || s.jumpBufferTimer > 0;
    if (wantJumpNow && (!s.isAirborne || s.coyoteTimer > 0)) {
      s.jumpBufferTimer = 0;
      const isRampLaunch = this.lastRampSlope > 0.04;
      const nearbyEnemy = this.findNearbyKickableEnemy(input.obstacles, s.targetLane, s.distance);
      const lowBarrierAhead = this.hasNearbyLowBarrier(
        input.obstacles,
        s.targetLane,
        s.distance,
        nearbyEnemy?.z,
      );
      const gapAhead = s.coyoteTimer > 0 || this.hasUpcomingGap(input.segments, s.distance);

      s.isSliding = false;
      s.slideTimer = 0;
      s.height = PLAYER_HEIGHT;
      s.isAirborne = true;
      s.isFastFalling = false;
      s.coyoteTimer = 0;

      if (nearbyEnemy && !lowBarrierAhead && !isRampLaunch && !gapAhead) {
        const distToEnemy = Math.max(0, nearbyEnemy.z - s.distance);
        const reachSec = (distToEnemy + 0.85) / Math.max(10, s.speed);
        s.isAttacking = true;
        s.attackTimer = Math.min(0.65, Math.max(0.48, reachSec + 0.04));
        s.vy = 6.2;
        s.isFlipping = false;
        s.flipTimer = 0;
        events.push({
          type: 'attack',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          clipHint: 'attack',
        });
      } else {
        s.vy = isRampLaunch ? RAMP_LAUNCH_VELOCITY : JUMP_VELOCITY;
        s.isFlipping = isRampLaunch;
        s.flipTimer = isRampLaunch ? 0.5 : 0;
        events.push({
          type: 'jump',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          clipHint: isRampLaunch ? 'flip' : 'jump',
        });
        if (isRampLaunch) {
          events.push({
            type: 'flip',
            x: s.x,
            y: s.y,
            z: s.distance,
            lane: s.lane,
            clipHint: 'flip',
          });
        }
      }
    }

    // Slide / Fast-Fall Slam (or shortened kick when swiping down near an enemy).
    if (input.slide) {
      if (s.isAirborne) {
        s.jumpBufferTimer = 0;
        if (!s.isFastFalling) {
          s.isFastFalling = true;
          s.isFlipping = false;
          s.flipTimer = 0;
          s.vy = Math.min(s.vy, -14);
          events.push({
            type: 'fast_fall',
            x: s.x,
            y: s.y,
            z: s.distance,
            lane: s.lane,
            clipHint: 'fast_fall',
          });
        }
      } else {
        const nearbyEnemy = this.findNearbyKickableEnemy(input.obstacles, s.targetLane, s.distance);
        const overheadAhead = nearbyEnemy
          ? this.hasNearbyOverheadBarrier(input.obstacles, s.targetLane, s.distance, nearbyEnemy.z)
          : false;
        const kickDur = Math.max(0.36, SLIDE_DURATION * 0.65);
        s.isSliding = true;
        if (nearbyEnemy) {
          const distToEnemy = Math.max(0, nearbyEnemy.z - s.distance);
          const reachSec = (distToEnemy + 0.85) / Math.max(10, s.speed);
          s.slideTimer = overheadAhead
            ? SLIDE_DURATION
            : Math.min(SLIDE_DURATION, Math.max(kickDur, reachSec));
          s.isAttacking = true;
          s.attackTimer = Math.min(0.62, Math.max(0.38, reachSec + 0.04));
        } else {
          s.slideTimer = SLIDE_DURATION;
        }
        s.height = SLIDE_HEIGHT;
        events.push({
          type: 'slide',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          clipHint: 'slide',
        });
      }
    }

    // Apply gravity (variable jump height + fast-fall acceleration).
    if (s.isAirborne) {
      let accel = GRAVITY;
      if (s.isFastFalling) {
        accel = FAST_FALL_ACCEL;
      } else if (s.vy > 9 && !input.holdActive) {
        accel = GRAVITY * SHORT_HOP_GRAVITY_MULT;
      }
      s.vy += accel * dt;
      s.y += s.vy * dt;
    }
  }

  private stepWebSwing(
    input: PhysicsStepInput,
    dt: number,
    traversalStyle: TraversalStyle,
    events: PhysicsEvent[],
  ): void {
    const s = this.state;
    s.isAirborne = true;
    s.height = PLAYER_HEIGHT;
    s.isSliding = false;
    s.isFastFalling = false;

    if (!input.holdActive) {
      s.swingAutoReleaseLock = false;
    }

    if (input.holdActive && !s.swingAutoReleaseLock) {
      s.swingUnattachedTimer = 0;
      if (!s.isSwinging) {
        s.isSwinging = true;
        s.swingLastPeakBonus = false;
        // Initialize phase smoothly from current altitude so attach never snaps.
        const norm = Math.max(-0.92, Math.min(0.92, (s.y - SWING_BASE_ALTITUDE) / SWING_ARC_AMPLITUDE));
        s.swingPhase = Math.asin(norm);
        events.push({
          type: 'swing_attach',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          traversalStyle,
          clipHint: 'web_swing',
        });
      }

      const prevY = s.y;
      s.swingPhase += SWING_ANGULAR_SPEED * dt;
      const targetY = SWING_BASE_ALTITUDE + Math.sin(s.swingPhase) * SWING_ARC_AMPLITUDE;
      s.y = Math.min(SWING_MAX_CEILING, s.y + (targetY - s.y) * Math.min(1, dt * 4.5));
      s.vy = (s.y - prevY) / Math.max(dt, 1e-4);

      if (s.swingPhase >= Math.PI * 0.48 || s.y >= 7.1) {
        s.isSwinging = false;
        s.swingAutoReleaseLock = true;
        s.swingLastPeakBonus = true;
        s.vy = 6.8;
        s.swingBoostTimer = SWING_PEAK_BOOST_DURATION;
        s.isFlipping = true;
        s.flipTimer = 0.50;
        events.push({
          type: 'swing_release',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          peakBonus: true,
          traversalStyle,
          clipHint: 'flip',
        });
      }
    } else {
      if (s.isSwinging) {
        s.isSwinging = false;
        const slope = Math.cos(s.swingPhase);
        const nearPeak = Math.sin(s.swingPhase) > 0.35 || (slope > 0.2 && s.vy > 1.8);
        s.swingLastPeakBonus = nearPeak;
        if (nearPeak) {
          s.vy = 6.8;
          s.swingBoostTimer = SWING_PEAK_BOOST_DURATION;
          s.isFlipping = true;
          s.flipTimer = 0.50;
        } else {
          s.vy = Math.max(s.vy, 4.2);
          s.isFlipping = false;
          s.flipTimer = 0;
        }
        events.push({
          type: 'swing_release',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          peakBonus: nearPeak,
          traversalStyle,
          clipHint: nearPeak ? 'flip' : 'jump',
        });
      }

      // Mandatory web-swing: hit the floor at ANY time OR fail to attach within 2.2s -> KO!
      s.swingUnattachedTimer += dt;
      s.vy += -14.5 * dt;
      s.y += s.vy * dt;

      if (input.tutorialSafe || input.invulnerable) {
        if (s.y < 1.8) {
          s.y = 1.8;
          s.vy = Math.max(s.vy, 5.2);
        }
      } else if (s.y <= SWING_DEATH_FLOOR_Y || s.swingUnattachedTimer >= 2.2) {
        s.isKo = true;
        s.koReason = 'swing_fall';
        events.push({
          type: 'ko',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          reason: 'swing_fall',
          clipHint: 'ko',
        });
        return;
      }

      if (s.y > SWING_MAX_CEILING) {
        s.y = SWING_MAX_CEILING;
        s.vy = Math.min(s.vy, 0);
      }
    }

    if (!input.tutorialSafe && !input.invulnerable && s.y <= SWING_DEATH_FLOOR_Y) {
      s.isKo = true;
      s.koReason = 'swing_fall';
      events.push({
        type: 'ko',
        x: s.x,
        y: s.y,
        z: s.distance,
        lane: s.lane,
        reason: 'swing_fall',
        clipHint: 'ko',
      });
    }
  }

  private stepWallCrawl(input: PhysicsStepInput, _dt: number): void {
    const s = this.state;
    const sample = this.sampleSurface(s.distance, input.segments);
    const wallY =
      sample.segment && Number.isFinite(sample.surfaceY) && sample.surfaceY > -100
        ? sample.surfaceY
        : 0;
    s.y = wallY;
    s.lastGroundY = wallY;
    s.isAirborne = false;
    s.isSwinging = false;
    s.isFastFalling = false;
    s.isSliding = false;
    s.height = PLAYER_HEIGHT;
    s.vy = 0;
  }

  private stepFreeFall(input: PhysicsStepInput, dt: number): void {
    const s = this.state;
    s.isAirborne = true;
    s.isSwinging = false;
    s.isSliding = false;
    s.height = PLAYER_HEIGHT;
    // Slight vertical drift cue during portal dives for cinematic motion.
    const targetY = input.slide ? -0.4 : input.holdActive ? 1.2 : 0.4;
    s.y += (targetY - s.y) * Math.min(1, dt * 6);
    s.vy = -12;
  }

  private handleSegmentTransitions(input: PhysicsStepInput, events: PhysicsEvent[]): void {
    const s = this.state;
    const sample = this.sampleSurface(s.distance, input.segments);
    const seg = sample.segment;
    if (!seg) {
      return;
    }

    if (seg.id !== s.activeSegmentId) {
      const prevMode = s.runMode;
      s.activeSegmentId = seg.id;

      // Dimension change on portal segment entry.
      if (
        seg.portalTargetDimension &&
        seg.portalTargetDimension !== s.dimension &&
        !this.triggeredPortalSegmentIds.has(seg.id)
      ) {
        this.triggeredPortalSegmentIds.add(seg.id);
        s.dimension = seg.portalTargetDimension;
        events.push({
          type: 'dimension_change',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          dimension: seg.portalTargetDimension,
        });
      }

      const desiredMode = input.modeOverride ?? seg.mode;

      if (desiredMode !== prevMode) {
        if (prevMode === 'wall_crawl' && desiredMode === 'rooftop') {
          events.push({
            type: 'wall_vault',
            x: s.x,
            y: seg.deckY,
            z: s.distance,
            lane: s.lane,
            clipHint: 'flip',
          });
          s.y = seg.deckY;
          s.lastGroundY = seg.deckY;
        }
        const modeEvt = this.setMode(desiredMode);
        if (modeEvt) {
          events.push(modeEvt);
        }
        if (desiredMode === 'wall_crawl') {
          s.y = seg.deckY;
          s.lastGroundY = seg.deckY;
          s.vy = 0;
          s.isAirborne = false;
        }
        if (desiredMode === 'rooftop' && prevMode !== 'wall_crawl') {
          if (prevMode === 'free_fall') {
            s.y = seg.deckY;
            s.vy = 0;
            s.isAirborne = false;
            s.isFlipping = false;
            s.flipTimer = 0;
          } else {
            s.y = Math.max(s.y, seg.deckY);
            s.vy = prevMode === 'web_swing' ? Math.min(Math.max(s.vy, 0), 2.0) : 0;
          }
          s.lastGroundY = seg.deckY;
        }
      }
    } else if (input.modeOverride && input.modeOverride !== s.runMode) {
      const modeEvt = this.setMode(input.modeOverride);
      if (modeEvt) {
        events.push(modeEvt);
      }
    }
  }

  private resolveRooftopSurface(
    segments: TrackSegment[],
    _dt: number,
    events: PhysicsEvent[],
  ): void {
    const s = this.state;
    const prevSample = this.sampleSurface(s.prevDistance, segments);
    const currSample = this.sampleSurface(s.distance, segments);
    this.lastRampSlope = currSample.rampSlope;

    // Launch naturally into a flip when running off the high crest of a ramp into a gap!
    if (prevSample.overGround && prevSample.isRamp && currSample.inGap && !s.isAirborne) {
      s.isAirborne = true;
      s.isFlipping = true;
      s.flipTimer = 0.50;
      s.vy = RAMP_LAUNCH_VELOCITY;
      s.coyoteTimer = 0;
      events.push({
        type: 'flip',
        x: s.x,
        y: s.y,
        z: s.distance,
        lane: s.lane,
        clipHint: 'flip',
      });
      return;
    }

    // Just walked off a flat rooftop edge into a gap -> grant coyote time!
    if (prevSample.overGround && currSample.inGap && !s.isAirborne) {
      s.isAirborne = true;
      s.coyoteTimer = COYOTE_TIME;
      s.lastGroundY = prevSample.surfaceY;
      return;
    }

    if (currSample.overGround) {
      const targetY = currSample.surfaceY;

      // Ledge-catch mantle forgiveness if arriving onto rooftop up to 0.45m below edge.
      if (
        prevSample.inGap &&
        s.y < targetY &&
        s.y >= targetY - LEDGE_MANTLE_FORGIVENESS
      ) {
        s.y = targetY;
        s.vy = 0;
        s.isAirborne = false;
        s.isFlipping = false;
        s.isFastFalling = false;
        s.coyoteTimer = 0;
        s.lastGroundY = targetY;
        return;
      }

      if (!s.isAirborne) {
        s.y = targetY;
        s.vy = 0;
        s.lastGroundY = targetY;
      } else if (s.y <= targetY && s.vy <= 0) {
        const landedFromFastFall = s.isFastFalling;
        s.y = targetY;
        s.vy = 0;
        s.isAirborne = false;
        s.isFlipping = false;
        s.isFastFalling = false;
        s.coyoteTimer = 0;
        s.lastGroundY = targetY;

        if (landedFromFastFall) {
          s.isSliding = true;
          s.slideTimer = 0.28;
          s.height = SLIDE_HEIGHT;
        }
      }
    } else if (currSample.inGap) {
      if (!s.isAirborne) {
        s.isAirborne = true;
        s.coyoteTimer = COYOTE_TIME;
      }
      // Fall KO once player drops well below active rooftop deck.
      if (s.y < s.lastGroundY - 3.6) {
        s.isKo = true;
        s.koReason = 'fall';
        events.push({
          type: 'ko',
          x: s.x,
          y: s.y,
          z: s.distance,
          lane: s.lane,
          reason: 'fall',
          clipHint: 'ko',
        });
      }
    }
  }

  private resolvePickups(
    input: PhysicsStepInput,
    dt: number,
    events: PhysicsEvent[],
  ): void {
    const s = this.state;
    const magnetRadius = input.magnetActive
      ? Math.max(8.5, input.passiveMagnetRadius ?? 0)
      : input.passiveMagnetRadius ?? 0;
    const playerCenterY = s.y + s.height * 0.5;

    for (let i = 0; i < input.pickups.length; i++) {
      const p = input.pickups[i];
      if (p.collected) continue;

      const px = laneToX(p.lane);
      const dz = p.z - s.distance;
      const dx = px - s.x;
      const dy = p.y - playerCenterY;

      // Magnet pulls vials, ISO-8 crystals, and Purple ISO-Vials toward player before collection.
      const isMagnetTarget =
        p.kind === 'vial' ||
        p.kind === 'vial_cluster' ||
        p.kind === 'iso8' ||
        p.kind === 'iso_vial';
      if (isMagnetTarget && magnetRadius > 0 && dz > -1.5 && dz < magnetRadius + 2.5) {
        const dist3 = Math.hypot(dx, dy, dz);
        if (dist3 <= magnetRadius) {
          const pull = Math.min(1, dt * 16);
          p.z -= dz * pull;
          p.y -= dy * pull;
          if (Math.abs(dz) < 1.8 && Math.abs(dy) < 2.2) {
            this.collectPickup(p, events);
            continue;
          }
        }
      }

      if (p.kind === 'golden_ring' || p.kind === 'portal_orb') {
        const radius = p.ringRadius ?? (p.kind === 'golden_ring' ? 2.6 : 2.1);
        const zWindow = Math.max(1.5, s.speed * dt * 0.9);
        if (Math.abs(p.z - s.distance) <= zWindow) {
          const radialDist = Math.hypot(px - s.x, p.y - playerCenterY);
          if (radialDist <= radius) {
            this.collectPickup(p, events);
          }
        }
        continue;
      }

      const zTol = Math.max(1.25, s.speed * dt * 0.85);
      const xTol = p.kind === 'vial' || p.kind === 'vial_cluster' ? 1.45 : 1.55;
      const yTol = 1.65;
      if (Math.abs(p.z - s.distance) <= zTol && Math.abs(px - s.x) <= xTol && Math.abs(p.y - playerCenterY) <= yTol) {
        this.collectPickup(p, events);
      }
    }
  }

  private collectPickup(p: PickupEntity, events: PhysicsEvent[]): void {
    p.collected = true;
    const x = laneToX(p.lane);

    switch (p.kind) {
      case 'vial':
        events.push({
          type: 'vial_pickup',
          x,
          y: p.y,
          z: p.z,
          lane: p.lane,
          value: p.value,
          scoreDelta: VIAL_BASE_SCORE * Math.max(1, p.value),
          pickupKind: p.kind,
        });
        break;
      case 'vial_cluster':
        events.push({
          type: 'vial_pickup',
          x,
          y: p.y,
          z: p.z,
          lane: p.lane,
          value: p.value,
          scoreDelta: VIAL_CLUSTER_SCORE,
          pickupKind: p.kind,
        });
        break;
      case 'iso8':
        events.push({
          type: 'iso8_pickup',
          x,
          y: p.y,
          z: p.z,
          lane: p.lane,
          value: p.value,
          scoreDelta: ISO8_BASE_SCORE * Math.max(1, p.value),
          pickupKind: p.kind,
        });
        break;
      case 'iso_vial':
        events.push({
          type: 'iso8_pickup',
          x,
          y: p.y,
          z: p.z,
          lane: p.lane,
          value: 1,
          comboDelta: 2,
          scoreDelta: ISO_VIAL_BASE_SCORE,
          pickupKind: 'iso_vial',
        });
        break;
      case 'golden_ring':
        events.push({
          type: 'ring_pass',
          x,
          y: p.y,
          z: p.z,
          lane: p.lane,
          value: p.value,
          comboDelta: GOLDEN_RING_COMBO,
          scoreDelta: GOLDEN_RING_BASE_SCORE,
          pickupKind: p.kind,
        });
        break;
      case 'portal_orb':
        events.push({
          type: 'ring_pass',
          x,
          y: p.y,
          z: p.z,
          lane: p.lane,
          value: p.value,
          comboDelta: PORTAL_ORB_COMBO,
          scoreDelta: PORTAL_ORB_BASE_SCORE,
          pickupKind: p.kind,
        });
        break;
      case 'shield':
      case 'gauntlets':
      case 'magnet':
      case 'slowmo':
      case 'boost2x':
        events.push({
          type: 'powerup_pickup',
          x,
          y: p.y,
          z: p.z,
          lane: p.lane,
          powerUpType: p.powerUpType ?? p.kind,
          pickupKind: p.kind,
        });
        break;
    }
  }

  private resolveObstacles(input: PhysicsStepInput, events: PhysicsEvent[]): void {
    const s = this.state;
    const playerMinY = s.y;
    const playerMaxY = s.y + s.height;
    const playerMinX = s.x - PLAYER_HALF_WIDTH;
    const playerMaxX = s.x + PLAYER_HALF_WIDTH;
    const invulnerable = Boolean(input.invulnerable) || s.internalInvulnTimer > 0;

    for (let i = 0; i < input.obstacles.length; i++) {
      const obs = input.obstacles[i];
      if (obs.destroyed) continue;

      const prevObsZ = this.prevObstacleZ.get(obs.id) ?? obs.z;
      this.prevObstacleZ.set(obs.id, obs.z);

      const obsX = getObstacleCenterX(obs);
      const rawHalfW = getObstacleHalfWidth(obs);
      const halfW = obs.requiresSlide ? Math.max(0.2, rawHalfW - 0.08) : rawHalfW;
      const halfD = obs.requiresSlide
        ? Math.max(0.04, obs.depth * 0.35)
        : Math.max(0.08, obs.depth * 0.5);
      const obsMinX = obsX - halfW;
      const obsMaxX = obsX + halfW;
      const obsMinY = obs.y;
      const obsMaxY = obs.y + obs.height;
      const obsMinZ = obs.z - halfD;
      const obsMaxZ = obs.z + halfD;

      // Also cover swept Z crossing for fast projectiles or high speed frames.
      const sweptMinZ = Math.min(obsMinZ, prevObsZ - halfD);
      const sweptMaxZ = Math.max(obsMaxZ, prevObsZ + halfD);

      const kickableTarget =
        Boolean(obs.isSlideKickable) || obs.kind === 'block_full' || obs.kind === 'turret_red';
      // Tight physical contact depths: only collide when physically reaching the bar or enemy.
      const frontHalfDepth = obs.requiresSlide
        ? -0.02
        : obs.requiresJump
          ? 0.05
          : kickableTarget
            ? 0.12
            : 0.24;
      const backHalfDepth = obs.requiresSlide
        ? 0.06
        : obs.requiresJump
          ? 0.14
          : kickableTarget
            ? 0.2
            : PLAYER_HALF_DEPTH;
      const overlapZ =
        s.distance + frontHalfDepth >= sweptMinZ &&
        s.prevDistance - backHalfDepth <= sweptMaxZ;
      const overlapX = playerMaxX > obsMinX && playerMinX < obsMaxX;
      const overlapY = playerMaxY > obsMinY && playerMinY < obsMaxY;

      if (!obs.hit && overlapZ && overlapX && overlapY) {
        // Check smash via Spiked Web-Gauntlets, active Attack, Fast-Fall, Slide-Kick, Jump-Punch, or Aerial Takedown.
        const gauntletSmash =
          Boolean(input.gauntletsActive) &&
          (obs.destructible || GAUNTLET_SMASHABLE.has(obs.kind));
        const attackSmash =
          (s.isAttacking || s.isFastFalling) &&
          (obs.requiresAttack || ATTACK_SMASHABLE.has(obs.kind));
        const slideKickSmash = s.isSliding && kickableTarget;
        const jumpKickSmash =
          (s.isAttacking || (s.isAirborne && s.runMode === 'rooftop')) && kickableTarget;
        const isSwingDrone = s.runMode === 'web_swing' && obs.kind === 'drone_hover';
        const aerialJumpSmash =
          (isSwingDrone
            ? s.isSwinging || s.vy > -2.5
            : s.isAirborne && s.vy > -1.5) &&
          (Boolean(obs.isAerialTarget) || obs.kind === 'drone_hover');

        if (gauntletSmash || attackSmash || slideKickSmash || jumpKickSmash || aerialJumpSmash) {
          obs.hit = true;
          obs.destroyed = true;
          const isTurret = obs.kind === 'turret_blue' || obs.kind === 'turret_red';
          const isKick = slideKickSmash || jumpKickSmash || aerialJumpSmash;
          events.push({
            type: 'smash',
            x: obsX,
            y: obs.y + obs.height * 0.5,
            z: obs.z,
            lane: obs.lane === 'all' ? s.lane : obs.lane,
            obstacleKind: obs.kind,
            comboDelta: isTurret || isKick ? 2 : 1,
            scoreDelta: isTurret ? SMASH_TURRET_SCORE : SMASH_BASE_SCORE,
            reason: slideKickSmash ? 'slide_kick' : aerialJumpSmash || jumpKickSmash ? 'aerial_kick' : 'smash',
            clipHint: slideKickSmash ? 'slide' : 'attack',
          });
          continue;
        }

        // Invulnerable passes cleanly through obstacle after tagging hit so it never double-fires.
        if (invulnerable) {
          obs.hit = true;
          continue;
        }

        // Shield absorbs one hit with shatter burst & brief invulnerability.
        if (input.shieldActive) {
          obs.hit = true;
          obs.destroyed = true;
          s.internalInvulnTimer = Math.max(s.internalInvulnTimer, SHIELD_BREAK_INVULN);
          events.push({
            type: 'shield_break',
            x: s.x,
            y: s.y + s.height * 0.5,
            z: s.distance,
            lane: s.lane,
            obstacleKind: obs.kind,
          });
          continue;
        }

        // Distinguish shallow side-clip (stumble!) vs full frontal hit (KO!).
        // During web_swing, glancing hits on hover drones trigger a forgiving stumble first.
        const xOverlapAmount = Math.min(playerMaxX, obsMaxX) - Math.max(playerMinX, obsMinX);
        const minSpan = Math.min(PLAYER_HALF_WIDTH * 2, halfW * 2);
        const sideClipThreshold = obs.kind === 'portal_hazard' ? 0.72 : 0.55;
        const isSideClip =
          obs.lane !== 'all' && (s.isSwitchingLane || xOverlapAmount < minSpan * sideClipThreshold);

        obs.hit = true;

        if ((isSideClip || isSwingDrone) && s.stumbleTimer <= 0) {
          s.stumbleTimer = STUMBLE_WINDOW_SEC;
          s.stumbleDipTimer = STUMBLE_DIP_DURATION;
          s.internalInvulnTimer = STUMBLE_INVULN_DURATION;
          events.push({
            type: 'stumble',
            x: s.x,
            y: s.y + s.height * 0.5,
            z: s.distance,
            lane: s.lane,
            obstacleKind: obs.kind,
            clipHint: 'stumble',
          });
          continue;
        }

        // Second stumble inside vulnerability window OR full frontal hit -> KO!
        s.isKo = true;
        s.koReason = isSideClip ? 'stumble_ko' : obs.kind;
        events.push({
          type: 'ko',
          x: s.x,
          y: s.y + s.height * 0.5,
          z: s.distance,
          lane: s.lane,
          obstacleKind: obs.kind,
          reason: s.koReason,
          clipHint: 'ko',
        });
        return;
      }

      // Clean slide directly beneath an overhead obstacle (barrier_high / laser_beam / billboard).
      if (
        !obs.hit &&
        obs.requiresSlide &&
        s.isSliding &&
        overlapZ &&
        overlapX &&
        playerMaxY <= obsMinY
      ) {
        obs.hit = true;
        this.nearMissedIds.add(obs.id);
        events.push({
          type: 'near_miss',
          x: obsX,
          y: s.y + s.height * 0.6,
          z: obs.z,
          lane: s.lane,
          obstacleKind: obs.kind,
          reason: 'slide_clear',
          comboDelta: NEAR_MISS_COMBO,
          scoreDelta: NEAR_MISS_BASE_SCORE,
        });
        continue;
      }

      // Near-miss check right as the player clears an unhit obstacle within 0.85m horizontally or vertically.
      if (
        !obs.hit &&
        !this.nearMissedIds.has(obs.id) &&
        s.distance >= obs.z &&
        s.prevDistance <= obs.z + Math.max(0.8, s.speed * 0.04)
      ) {
        const dxGap = Math.max(0, obsMinX - playerMaxX, playerMinX - obsMaxX);
        const dyGap = Math.max(0, obsMinY - playerMaxY, playerMinY - obsMaxY);
        const closeHorizontal = overlapY && dxGap > 0 && dxGap <= NEAR_MISS_MARGIN;
        const closeVertical = overlapX && dyGap > 0 && dyGap <= NEAR_MISS_MARGIN;
        if (closeHorizontal || closeVertical) {
          this.nearMissedIds.add(obs.id);
          events.push({
            type: 'near_miss',
            x: obsX,
            y: s.y + s.height * 0.6,
            z: obs.z,
            lane: s.lane,
            obstacleKind: obs.kind,
            comboDelta: NEAR_MISS_COMBO,
            scoreDelta: NEAR_MISS_BASE_SCORE,
          });
        }
      }
    }

    // Prune tracking maps for far-behind obstacles.
    const pruneZ = s.distance - 35;
    if (this.prevObstacleZ.size > 160) {
      for (const [id, z] of this.prevObstacleZ) {
        if (z < pruneZ) {
          this.prevObstacleZ.delete(id);
          this.nearMissedIds.delete(id);
        }
      }
    }
  }

  private updateActiveClip(): void {
    const s = this.state;
    if (s.isKo) {
      s.activeClip = 'ko';
    } else if (s.stumbleDipTimer > 0) {
      s.activeClip = 'stumble';
    } else if (s.isSliding) {
      s.activeClip = 'slide';
    } else if (s.isAttacking) {
      s.activeClip = 'attack';
    } else if (s.runMode === 'web_swing') {
      s.activeClip = s.isSwinging ? 'web_swing' : s.isFlipping ? 'flip' : 'web_swing';
    } else if (s.runMode === 'wall_crawl') {
      s.activeClip = 'wall_crawl';
    } else if (s.runMode === 'free_fall') {
      s.activeClip = 'free_fall';
    } else if (s.isFastFalling) {
      s.activeClip = 'fast_fall';
    } else if (s.isFlipping && s.isAirborne) {
      s.activeClip = 'flip';
    } else if (s.isAirborne) {
      if (s.isSwitchingLane) {
        s.activeClip = laneToX(s.targetLane) > s.prevLaneX ? 'air_dodge_right' : 'air_dodge_left';
      } else {
        s.activeClip = 'jump';
      }
    } else if (s.isSwitchingLane) {
      s.activeClip = laneToX(s.targetLane) > s.prevLaneX ? 'dodge_right' : 'dodge_left';
    } else {
      s.activeClip = 'run';
    }
  }
}
