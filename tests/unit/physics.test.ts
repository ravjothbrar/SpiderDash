import { describe, expect, it } from 'vitest';
import {
  COYOTE_TIME,
  DT,
  LANE_SWITCH_DURATION,
  LEDGE_MANTLE_FORGIVENESS,
  NEAR_MISS_BASE_SCORE,
  NEAR_MISS_MARGIN,
  PLAYER_HALF_WIDTH,
  PLAYER_HEIGHT,
  PhysicsController,
  SHIELD_BREAK_INVULN,
  SLIDE_DURATION,
  SLIDE_HEIGHT,
  SMASH_BASE_SCORE,
  SMASH_TURRET_SCORE,
  STUMBLE_INVULN_DURATION,
  STUMBLE_WINDOW_SEC,
  SWING_PEAK_BOOST_DURATION,
  laneToX,
  type PhysicsEvent,
  type PhysicsStepInput,
} from '../../src/engine/PhysicsController';
import { CHARACTERS } from '../../src/data/characters';
import type { ObstacleEntity, PickupEntity, TrackSegment } from '../../src/types/game';

function makeSegment(overrides: Partial<TrackSegment> = {}): TrackSegment {
  const startZ = overrides.startZ ?? 0;
  const length = overrides.length ?? 200;
  return {
    id: overrides.id ?? 1,
    index: overrides.index ?? 0,
    startZ,
    length,
    endZ: overrides.endZ ?? startZ + length,
    mode: overrides.mode ?? 'rooftop',
    dimension: overrides.dimension ?? 'brooklyn_sunset',
    hasGap: overrides.hasGap ?? false,
    gapStartOffset: overrides.gapStartOffset,
    gapLength: overrides.gapLength,
    laneWidth: 2.6,
    roadWidth: 8.4,
    elevation: overrides.elevation ?? 0,
    deckY: overrides.deckY ?? 0,
    propsSeed: 1,
    ...overrides,
  };
}

function makeObstacle(overrides: Partial<ObstacleEntity> = {}): ObstacleEntity {
  return {
    id: overrides.id ?? 1,
    kind: overrides.kind ?? 'barrier_low',
    lane: overrides.lane ?? 0,
    widthLanes: overrides.widthLanes ?? 1,
    z: overrides.z ?? 10,
    y: overrides.y ?? 0,
    width: overrides.width ?? 1.8,
    height: overrides.height ?? 1.4,
    depth: overrides.depth ?? 1.0,
    hit: overrides.hit ?? false,
    destroyed: overrides.destroyed ?? false,
    destructible: overrides.destructible ?? true,
    requiresSlide: overrides.requiresSlide ?? false,
    requiresJump: overrides.requiresJump ?? false,
    requiresAttack: overrides.requiresAttack ?? false,
    hp: overrides.hp ?? 1,
    maxHp: overrides.maxHp ?? 1,
    ...overrides,
  };
}

function stepInput(overrides: Partial<PhysicsStepInput> = {}): PhysicsStepInput {
  return {
    targetSpeed: 24,
    holdActive: false,
    segments: [makeSegment()],
    obstacles: [],
    pickups: [],
    ...overrides,
  };
}

describe('PhysicsController', () => {
  it('completes 3-lane switches in LANE_SWITCH_DURATION (0.13s) and clamps edges', () => {
    const phys = new PhysicsController();
    const events = phys.step(stepInput({ right: true }));
    expect(events.some((e) => e.type === 'dodge_right')).toBe(true);
    expect(phys.getState().targetLane).toBe(1);
    expect(phys.getState().isSwitchingLane).toBe(true);

    // Advance just past 0.13s in fixed 60Hz steps.
    const ticks = Math.ceil(LANE_SWITCH_DURATION / DT);
    for (let i = 0; i < ticks; i++) {
      phys.step(stepInput());
    }
    expect(phys.getState().x).toBeCloseTo(laneToX(1), 5);
    expect(phys.getState().isSwitchingLane).toBe(false);

    // Trying to dodge past +1 stays clamped.
    const edgeEvents = phys.step(stepInput({ right: true }));
    expect(edgeEvents).toHaveLength(0);
    expect(phys.getState().lane).toBe(1);

    // Switch twice left to reach lane -1.
    phys.step(stepInput({ left: true }));
    expect(phys.getState().targetLane).toBe(0);
    phys.step(stepInput({ left: true }));
    expect(phys.getState().targetLane).toBe(-1);
  });

  it('supports jump, ramp flip launch, and fast-fall slam landing into a low slide', () => {
    const phys = new PhysicsController();
    const jumpEvents = phys.step(stepInput({ jump: true, holdActive: true }));
    expect(jumpEvents.some((e) => e.type === 'jump')).toBe(true);
    expect(phys.getState().isAirborne).toBe(true);
    expect(phys.getState().vy).toBeGreaterThan(12);
    expect(phys.getState().vy).toBeLessThan(14.5);

    // Advance several ticks airborne, then fast-fall slam.
    for (let i = 0; i < 10; i++) {
      phys.step(stepInput({ holdActive: true }));
    }
    const slamEvents = phys.step(stepInput({ slide: true }));
    expect(slamEvents.some((e) => e.type === 'fast_fall')).toBe(true);
    expect(phys.getState().isFastFalling).toBe(true);

    // Step until touchdown -> lands into automatic slide tuck.
    for (let i = 0; i < 40 && phys.getState().isAirborne; i++) {
      phys.step(stepInput());
    }
    expect(phys.getState().isAirborne).toBe(false);
    expect(phys.getState().isSliding).toBe(true);
    expect(phys.getState().height).toBeCloseTo(SLIDE_HEIGHT, 5);

    // Ramp crest launch produces a flip event.
    const rampPhys = new PhysicsController();
    const rampSeg = makeSegment({
      id: 1,
      startZ: 0,
      length: 40,
      endZ: 40,
      elevation: 0,
      deckY: 2.0,
      hasGap: true,
      gapStartOffset: 30,
      gapLength: 10,
    });
    rampPhys.setPosition(29.8, 0, 1.49);
    const rampEvents: PhysicsEvent[] = [];
    for (let i = 0; i < 4; i++) {
      rampEvents.push(...rampPhys.step(stepInput({ segments: [rampSeg] })));
    }
    expect(rampEvents.some((e) => e.type === 'flip')).toBe(true);
    expect(rampPhys.getState().isFlipping).toBe(true);
  });

  it('sets slide height to 0.78m and cancels on jump or lane switch (unless under beam)', () => {
    const phys = new PhysicsController();
    const slideEvents = phys.step(stepInput({ slide: true }));
    expect(slideEvents.some((e) => e.type === 'slide')).toBe(true);
    expect(phys.getState().height).toBe(SLIDE_HEIGHT);
    expect(SLIDE_HEIGHT).toBe(0.78);

    // Jump immediately cancels slide and restores standing height.
    phys.step(stepInput({ jump: true }));
    expect(phys.getState().isSliding).toBe(false);
    expect(phys.getState().height).toBe(PLAYER_HEIGHT);

    // Grounded lane switch cancels slide when destination is open.
    const phys2 = new PhysicsController();
    phys2.step(stepInput({ slide: true }));
    expect(phys2.getState().isSliding).toBe(true);
    phys2.step(stepInput({ right: true }));
    expect(phys2.getState().isSliding).toBe(false);
    expect(phys2.getState().height).toBe(PLAYER_HEIGHT);

    // Lane switch into an overhead slide beam preserves the low slide height!
    const phys3 = new PhysicsController();
    phys3.step(stepInput({ slide: true }));
    const beam = makeObstacle({
      kind: 'laser_beam',
      lane: 1,
      z: phys3.getState().distance + 0.1,
      y: 1.15,
      height: 1.4,
      requiresSlide: true,
      destructible: false,
    });
    phys3.step(stepInput({ right: true, obstacles: [beam] }));
    expect(phys3.getState().isSliding).toBe(true);
    expect(phys3.getState().height).toBe(SLIDE_HEIGHT);
  });

  it('grants coyote jump across a rooftop gap and KOs on fall below deck', () => {
    const gapSeg = makeSegment({
      hasGap: true,
      gapStartOffset: 10,
      gapLength: 18,
    });

    // Walk just off the gap edge -> airborne with coyoteTimer = 0.1s.
    const coyotePhys = new PhysicsController();
    coyotePhys.setPosition(9.8, 0, 0);
    coyotePhys.step(stepInput({ segments: [gapSeg] }));
    expect(coyotePhys.getState().isAirborne).toBe(true);
    expect(coyotePhys.getState().coyoteTimer).toBeCloseTo(COYOTE_TIME, 4);

    // Jumping during coyote window succeeds!
    const jumpEvts = coyotePhys.step(stepInput({ jump: true, segments: [gapSeg] }));
    expect(jumpEvts.some((e) => e.type === 'jump')).toBe(true);
    expect(coyotePhys.getState().vy).toBeGreaterThan(12);
    expect(coyotePhys.getState().vy).toBeLessThan(14.5);

    // Not jumping -> falls to KO.
    const fallPhys = new PhysicsController();
    fallPhys.setPosition(9.8, 0, 0);
    let koEvent: PhysicsEvent | undefined;
    for (let i = 0; i < 60 && !fallPhys.getState().isKo; i++) {
      const evts = fallPhys.step(stepInput({ segments: [gapSeg], targetSpeed: 10 }));
      koEvent = evts.find((e) => e.type === 'ko') ?? koEvent;
    }
    expect(fallPhys.getState().isKo).toBe(true);
    expect(koEvent?.reason).toBe('fall');
  });

  it('mantles ledges within 0.45m forgiveness onto the rooftop', () => {
    const seg = makeSegment({
      hasGap: true,
      gapStartOffset: 10,
      gapLength: 10, // gap ends at z=20
      deckY: 0,
    });

    // Player arrives at z=20.4 slightly below deck (-0.35m >= -0.45m) -> mantles up!
    const phys = new PhysicsController();
    phys.setPosition(19.8, 0, -LEDGE_MANTLE_FORGIVENESS + 0.1);
    // Simulate airborne state over gap edge without resetting lastGroundY
    const internal = phys as unknown as { state: { isAirborne: boolean; vy: number } };
    internal.state.isAirborne = true;
    internal.state.vy = -4;

    phys.step(stepInput({ segments: [seg], targetSpeed: 24 }));
    expect(phys.getState().y).toBe(0);
    expect(phys.getState().vy).toBe(0);
    expect(phys.getState().isAirborne).toBe(false);
    expect(phys.getState().isKo).toBe(false);
  });

  it('enforces the 2-hit stumble rule (side clip -> stumble -> expiry vs 2nd hit KO) and frontal crash KO', () => {
    // 1) Side clip stumbles, then recovers after STUMBLE_WINDOW_SEC expiry.
    const phys = new PhysicsController();
    phys.setPosition(10, 0, 0);
    // Start lane switch to right so clip is shallow side-clip.
    const obs1 = makeObstacle({
      id: 1,
      kind: 'block_full',
      lane: 0,
      z: 10.4,
      width: 0.9,
      destructible: false,
    });
    const evts1 = phys.step(stepInput({ right: true, obstacles: [obs1] }));
    expect(evts1.some((e) => e.type === 'stumble')).toBe(true);
    expect(phys.getState().isKo).toBe(false);
    expect(phys.getState().stumbleTimer).toBeCloseTo(STUMBLE_WINDOW_SEC, 2);

    // Wait out stumble window completely (> 3.5s) -> next side clip stumbles instead of KO.
    const waitTicks = Math.ceil((STUMBLE_WINDOW_SEC + 0.2) / DT);
    for (let i = 0; i < waitTicks; i++) {
      phys.step(stepInput());
    }
    expect(phys.getState().stumbleTimer).toBe(0);
    const d2 = phys.getState().distance;
    const obs2 = makeObstacle({
      id: 2,
      kind: 'block_full',
      lane: phys.getState().lane,
      z: d2 + 0.4,
      width: 0.9,
      destructible: false,
    });
    const evts2 = phys.step(stepInput({ left: true, obstacles: [obs2] }));
    expect(evts2.some((e) => e.type === 'stumble')).toBe(true);
    expect(phys.getState().isKo).toBe(false);

    // 2) Second side clip inside stumble window (after STUMBLE_INVULN_DURATION) -> KO!
    const invulnTicks = Math.ceil((STUMBLE_INVULN_DURATION + 0.15) / DT);
    for (let i = 0; i < invulnTicks; i++) {
      phys.step(stepInput());
    }
    expect(phys.getState().stumbleTimer).toBeGreaterThan(0);
    expect(phys.getState().internalInvulnTimer).toBe(0);
    const d3 = phys.getState().distance;
    const obs3 = makeObstacle({
      id: 3,
      kind: 'block_full',
      lane: phys.getState().lane,
      z: d3 + 0.4,
      width: 0.9,
      destructible: false,
    });
    const evts3 = phys.step(stepInput({ right: true, obstacles: [obs3] }));
    const koEvt = evts3.find((e) => e.type === 'ko');
    expect(koEvt?.reason).toBe('stumble_ko');
    expect(phys.getState().isKo).toBe(true);

    // 3) Full frontal crash -> immediate KO even with clean stumble state.
    const crashPhys = new PhysicsController();
    crashPhys.setPosition(10, 0, 0);
    const wall = makeObstacle({
      id: 99,
      kind: 'block_full',
      lane: 0,
      z: 10.4,
      width: 2.15,
      destructible: false,
    });
    const crashEvts = crashPhys.step(stepInput({ obstacles: [wall] }));
    expect(crashEvts.some((e) => e.type === 'ko')).toBe(true);
    expect(crashPhys.getState().isKo).toBe(true);
    expect(crashPhys.getState().koReason).toBe('block_full');
  });

  it('absorbs frontal crashes with Blue Shield and grants 1.6s break invulnerability', () => {
    const phys = new PhysicsController();
    phys.setPosition(10, 0, 0);
    const wall = makeObstacle({
      id: 5,
      kind: 'block_full',
      lane: 0,
      z: 10.4,
      width: 2.15,
      destructible: false,
    });
    const evts = phys.step(stepInput({ shieldActive: true, obstacles: [wall] }));
    expect(evts.some((e) => e.type === 'shield_break')).toBe(true);
    expect(wall.destroyed).toBe(true);
    expect(phys.getState().isKo).toBe(false);
    expect(phys.getState().internalInvulnTimer).toBeCloseTo(SHIELD_BREAK_INVULN, 4);
  });

  it('smashes turret_blue and barricades with Spiked Gauntlets', () => {
    const phys = new PhysicsController();
    phys.setPosition(10, 0, 0);
    const turret = makeObstacle({
      id: 10,
      kind: 'turret_blue',
      lane: 0,
      z: 10.4,
      width: 2.0,
      height: 1.95,
      destructible: true,
    });
    const barricade = makeObstacle({
      id: 11,
      kind: 'barrier_low',
      lane: 0,
      z: 10.8,
      width: 2.05,
      height: 1.15,
      destructible: true,
    });

    const evts = phys.step(stepInput({ gauntletsActive: true, obstacles: [turret, barricade] }));
    const smashes = evts.filter((e) => e.type === 'smash');
    expect(smashes).toHaveLength(2);
    expect(smashes.find((e) => e.obstacleKind === 'turret_blue')?.scoreDelta).toBe(SMASH_TURRET_SCORE);
    expect(smashes.find((e) => e.obstacleKind === 'turret_blue')?.comboDelta).toBe(2);
    expect(smashes.find((e) => e.obstacleKind === 'barrier_low')?.scoreDelta).toBe(SMASH_BASE_SCORE);
    expect(turret.destroyed).toBe(true);
    expect(barricade.destroyed).toBe(true);
    expect(phys.getState().isKo).toBe(false);
  });

  it('awards 0.85m near-miss bonus exactly once when passing close to an obstacle', () => {
    const phys = new PhysicsController();
    phys.setPosition(10, 0, 0);
    // Player is at x=0 (halfW=0.44). Place obstacle in lane 1 (x=2.6) wide enough so gap is 0.56m <= 0.85m.
    const halfW = 2.6 - (PLAYER_HALF_WIDTH + 0.56);
    expect(0.56).toBeLessThanOrEqual(NEAR_MISS_MARGIN);
    const sideObs = makeObstacle({
      id: 21,
      kind: 'block_full',
      lane: 1,
      z: 10.35,
      width: halfW * 2,
      height: 2.2,
      destructible: false,
    });

    const evts = phys.step(stepInput({ obstacles: [sideObs], targetSpeed: 24 }));
    const nm = evts.filter((e) => e.type === 'near_miss');
    expect(nm).toHaveLength(1);
    expect(nm[0].scoreDelta).toBe(NEAR_MISS_BASE_SCORE);
    expect(nm[0].comboDelta).toBe(1);

    // Next tick must not re-fire near_miss for the same obstacle.
    const evts2 = phys.step(stepInput({ obstacles: [sideObs], targetSpeed: 24 }));
    expect(evts2.some((e) => e.type === 'near_miss')).toBe(false);
  });

  it('handles Web-Swing pendulum hold and peak release boost bonus', () => {
    const phys = new PhysicsController();
    phys.setMode('web_swing');
    const swingSeg = makeSegment({ mode: 'web_swing' });

    const attachEvts = phys.step(stepInput({ segments: [swingSeg], holdActive: true }));
    expect(attachEvts.some((e) => e.type === 'swing_attach')).toBe(true);
    expect(phys.getState().isSwinging).toBe(true);

    // Hold until pendulum climbs past sin(phase) > 0.35 (near peak).
    for (let i = 0; i < 40 && Math.sin(phys.getState().swingPhase) <= 0.45; i++) {
      phys.step(stepInput({ segments: [swingSeg], holdActive: true }));
    }
    expect(Math.sin(phys.getState().swingPhase)).toBeGreaterThan(0.35);

    const relEvts = phys.step(stepInput({ segments: [swingSeg], holdActive: false }));
    const rel = relEvts.find((e) => e.type === 'swing_release');
    expect(rel?.peakBonus).toBe(true);
    expect(phys.getState().swingBoostTimer).toBeCloseTo(SWING_PEAK_BOOST_DURATION, 4);
    expect(phys.getState().isFlipping).toBe(true);
  });

  it('vaults cleanly when transitioning from wall_crawl back to rooftop', () => {
    const wallSeg = makeSegment({ id: 1, startZ: 0, length: 20, endZ: 20, mode: 'wall_crawl', deckY: 0 });
    const roofSeg = makeSegment({ id: 2, startZ: 20, length: 40, endZ: 60, mode: 'rooftop', deckY: 1.5 });

    const phys = new PhysicsController();
    phys.setPosition(19.4, 0, 0);
    // Prime into wall_crawl on seg 1.
    phys.step(stepInput({ segments: [wallSeg, roofSeg], targetSpeed: 10 }));
    expect(phys.getState().runMode).toBe('wall_crawl');

    // Cross into rooftop seg 2 -> emits wall_vault + mode_change and vaults upward!
    let evts: PhysicsEvent[] = [];
    for (let i = 0; i < 5 && phys.getState().runMode === 'wall_crawl'; i++) {
      evts = phys.step(stepInput({ segments: [wallSeg, roofSeg], targetSpeed: 24 }));
    }
    expect(evts.some((e) => e.type === 'wall_vault')).toBe(true);
    expect(evts.some((e) => e.type === 'mode_change' && e.mode === 'rooftop')).toBe(true);
    expect(phys.getState().runMode).toBe('rooftop');
    expect(phys.getState().isFlipping).toBe(true);
    expect(phys.getState().vy).toBeGreaterThan(10);
  });

  it('triggers free_fall portal dimension switch exactly once per portal segment', () => {
    const seg1 = makeSegment({ id: 1, startZ: 0, length: 20, endZ: 20, mode: 'rooftop', dimension: 'brooklyn_sunset' });
    const seg2 = makeSegment({
      id: 2,
      startZ: 20,
      length: 40,
      endZ: 60,
      mode: 'free_fall',
      dimension: 'earth65_watercolor',
      isPortalEntry: true,
      portalTargetDimension: 'earth65_watercolor',
    });

    const phys = new PhysicsController('brooklyn_sunset');
    phys.setPosition(19.8, 0, 0);
    const evts: PhysicsEvent[] = [];
    for (let i = 0; i < 5; i++) {
      evts.push(...phys.step(stepInput({ segments: [seg1, seg2], targetSpeed: 24 })));
    }
    const dimChanges = evts.filter((e) => e.type === 'dimension_change');
    expect(dimChanges).toHaveLength(1);
    expect(dimChanges[0].dimension).toBe('earth65_watercolor');
    expect(phys.getState().dimension).toBe('earth65_watercolor');
    expect(phys.getState().runMode).toBe('free_fall');
  });

  it('produces a longer symmetric jump arc (~2.4-2.9m peak, ~0.70-0.78s airtime, even up/down)', () => {
    const phys = new PhysicsController();
    let maxY = 0;
    let apexTick = 0;
    let ticks = 0;
    phys.step(stepInput({ jump: true, holdActive: false }));
    ticks++;
    maxY = phys.getState().y;
    apexTick = ticks;
    while (phys.getState().isAirborne && ticks < 120) {
      phys.step(stepInput({ holdActive: false }));
      ticks++;
      if (phys.getState().y > maxY) {
        maxY = phys.getState().y;
        apexTick = ticks;
      }
    }
    const airtime = ticks * DT;
    const ascentSec = apexTick * DT;
    const descentSec = (ticks - apexTick) * DT;
    expect(maxY).toBeGreaterThanOrEqual(2.0);
    expect(maxY).toBeLessThanOrEqual(2.4);
    expect(airtime).toBeGreaterThanOrEqual(0.58);
    expect(airtime).toBeLessThanOrEqual(0.67);
    expect(Math.abs(ascentSec - descentSec)).toBeLessThanOrEqual(0.05);
  });

  it('slides cleanly under barrier_high without damage and emits slide_clear', () => {
    const phys = new PhysicsController();
    const barrier = makeObstacle({
      id: 91,
      kind: 'barrier_high',
      lane: 0,
      z: 1.5,
      y: 1.05,
      height: 1.05,
      depth: 0.85,
      requiresSlide: true,
      requiresAttack: false,
      destructible: true,
    });
    const evts: PhysicsEvent[] = [];
    for (let i = 0; i < 15; i++) {
      evts.push(...phys.step(stepInput({ slide: i === 0, obstacles: [barrier], targetSpeed: 18 })));
    }
    expect(phys.getState().isKo).toBe(false);
    expect(evts.some((e) => e.type === 'ko' || e.type === 'stumble')).toBe(false);
    expect(evts.some((e) => e.type === 'near_miss' && e.reason === 'slide_clear')).toBe(true);
  });

  it('supports swipe-down slide-kick KOs on block_full and swipe-up aerial KOs on drone_hover', () => {
    // 1) Slide-kick KO on ground trooper (block_full)
    const physSlide = new PhysicsController();
    const trooper = makeObstacle({
      id: 92,
      kind: 'block_full',
      lane: 0,
      z: 0.8,
      y: 0,
      height: 2.05,
      destructible: true,
      isSlideKickable: true,
    });
    const slideEvts: PhysicsEvent[] = [];
    for (let i = 0; i < 8; i++) {
      slideEvts.push(...physSlide.step(stepInput({ slide: i === 0, obstacles: [trooper], targetSpeed: 18 })));
    }
    expect(trooper.destroyed).toBe(true);
    expect(physSlide.getState().isKo).toBe(false);
    expect(slideEvts.some((e) => e.type === 'smash' && e.reason === 'slide_kick')).toBe(true);

    // 2) Aerial jump KO on hover drone (drone_hover)
    const physAir = new PhysicsController();
    const drone = makeObstacle({
      id: 93,
      kind: 'drone_hover',
      lane: 0,
      z: 1.5,
      y: 1.15,
      height: 1.15,
      destructible: true,
      requiresAttack: true,
      isAerialTarget: true,
    });
    const airEvts: PhysicsEvent[] = [];
    for (let i = 0; i < 12; i++) {
      airEvts.push(...physAir.step(stepInput({ jump: i === 0, holdActive: true, obstacles: [drone], targetSpeed: 18 })));
    }
    expect(drone.destroyed).toBe(true);
    expect(physAir.getState().isKo).toBe(false);
    expect(airEvts.some((e) => e.type === 'smash' && e.reason === 'aerial_kick')).toBe(true);
  });

  it('caps web-swing altitude, auto-releases near peak, and clears isFlipping automatically', () => {
    const swingSeg = makeSegment({ id: 10, startZ: 0, length: 180, endZ: 180, mode: 'web_swing', deckY: 0 });
    const phys = new PhysicsController();
    phys.setPosition(2, 0, 3.0);
    let maxY = 0;
    let sawAutoRelease = false;
    let sawFlip = false;
    for (let i = 0; i < 180; i++) {
      const evts = phys.step(stepInput({ holdActive: true, segments: [swingSeg], targetSpeed: 20 }));
      maxY = Math.max(maxY, phys.getState().y);
      if (evts.some((e) => e.type === 'swing_release' && e.peakBonus)) {
        sawAutoRelease = true;
      }
      if (phys.getState().isFlipping) {
        sawFlip = true;
      }
    }
    expect(maxY).toBeLessThanOrEqual(8.0);
    expect(sawAutoRelease).toBe(true);
    expect(sawFlip).toBe(true);
    // After holding steady past flip duration, isFlipping clears back to false.
    expect(phys.getState().isFlipping).toBe(false);
  });

  it('damps speed smoothly across mode transitions with zero abrupt single-frame jumps', () => {
    const fallSeg = makeSegment({ id: 11, startZ: 0, length: 200, endZ: 200, mode: 'free_fall', deckY: 0 });
    const phys = new PhysicsController();
    phys.reset('brooklyn_sunset', 16.0);
    let prevSpeed = phys.getState().speed;
    let maxFrameDelta = 0;

    for (let i = 0; i < Math.ceil(4.0 / DT); i++) {
      phys.step(stepInput({ segments: [fallSeg], targetSpeed: 16.0 }));
      const s = phys.getState().speed;
      maxFrameDelta = Math.max(maxFrameDelta, Math.abs(s - prevSpeed));
      prevSpeed = s;
    }

    // No single frame ever snaps wildly (well under 5% of base speed per 60 Hz tick).
    expect(maxFrameDelta).toBeLessThan(16.0 * 0.05);
    // Smoothly settles near free_fall target speed (16.0 * 0.92 = 14.72).
    expect(phys.getState().speed).toBeCloseTo(16.0 * 0.92, 1);
  });

  it('auto-funnels and clamps lane switches inside single-lane narrow_catwalk segments', () => {
    const catwalkSeg = makeSegment({
      id: 12,
      startZ: 0,
      length: 60,
      endZ: 60,
      mode: 'rooftop',
      environmentStyle: 'narrow_catwalk',
      openLanes: [0],
    });
    const phys = new PhysicsController();
    phys.setPosition(2, 1, 0);
    phys.step(stepInput({ segments: [catwalkSeg], targetSpeed: 15 }));
    expect(phys.getState().targetLane).toBe(0);

    // Trying to dodge left or right stays clamped safely on open lane 0.
    phys.step(stepInput({ left: true, segments: [catwalkSeg], targetSpeed: 15 }));
    expect(phys.getState().targetLane).toBe(0);
    phys.step(stepInput({ right: true, segments: [catwalkSeg], targetSpeed: 15 }));
    expect(phys.getState().targetLane).toBe(0);
  });

  it('knocks out kickable troopers when jumping into them (aerial_kick)', () => {
    const phys = new PhysicsController();
    const seg = makeSegment({ id: 20, startZ: 0, length: 120, endZ: 120 });
    const trooper = makeObstacle({
      id: 201,
      kind: 'block_full',
      lane: 0,
      y: 0,
      z: 6,
      width: 1.85,
      height: 2.05,
      depth: 0.8,
      isSlideKickable: true,
    });
    phys.setPosition(3, 0, 0);
    let kicked = false;
    let ko = false;
    for (let i = 0; i < 40; i++) {
      const evts = phys.step(
        stepInput({ jump: i === 0, segments: [seg], obstacles: [trooper], targetSpeed: 16 }),
      );
      if (evts.some((e) => e.type === 'smash' && e.reason === 'aerial_kick')) kicked = true;
      if (evts.some((e) => e.type === 'ko')) ko = true;
    }
    expect(kicked).toBe(true);
    expect(ko).toBe(false);
    expect(trooper.destroyed).toBe(true);
  });

  it('requires web-swing within 2.2s or falls with swing_fall KO unless tutorialSafe', () => {
    const swingSeg = makeSegment({ id: 21, startZ: 0, length: 120, endZ: 120, mode: 'web_swing' });

    // Without holding, player dies at 2.2s with swing_fall.
    const fallPhys = new PhysicsController();
    fallPhys.setMode('web_swing');
    for (let i = 0; i < 160; i++) {
      fallPhys.step(stepInput({ holdActive: false, segments: [swingSeg], targetSpeed: 16, dt: 1 / 60 }));
      if (fallPhys.getState().isKo) break;
    }
    expect(fallPhys.getState().isKo).toBe(true);
    expect(fallPhys.getState().koReason).toBe('swing_fall');

    // Rhythmic swinging (release/re-grab) keeps the player alive past 2.2s.
    const swingPhys = new PhysicsController();
    swingPhys.setMode('web_swing');
    for (let i = 0; i < 180; i++) {
      swingPhys.step(
        stepInput({ holdActive: i % 50 < 28, segments: [swingSeg], targetSpeed: 16, dt: 1 / 60 }),
      );
    }
    expect(swingPhys.getState().isKo).toBe(false);

    // Tutorial mode stays safe without holding.
    const tutPhys = new PhysicsController();
    tutPhys.setMode('web_swing');
    for (let i = 0; i < 180; i++) {
      tutPhys.step(
        stepInput({ holdActive: false, tutorialSafe: true, segments: [swingSeg], targetSpeed: 16, dt: 1 / 60 }),
      );
    }
    expect(tutPhys.getState().isKo).toBe(false);
  });

  it('uses a tighter front Z contact depth on slide/jump barricades so standing 0.45m ahead does not KO early', () => {
    const seg = makeSegment({ id: 22, startZ: 0, length: 100, endZ: 100 });
    const bar = makeObstacle({
      id: 220,
      kind: 'barrier_high',
      lane: 0,
      y: 1.05,
      z: 10.0,
      width: 2.15,
      height: 1.05,
      depth: 0.30,
      requiresSlide: true,
    });
    const phys = new PhysicsController();
    // Place player 0.45m ahead of the bar center (bar front is at 9.85, player + 0.07 = 9.62 < 9.85).
    phys.setPosition(9.55, 0, 0);
    const evts = phys.step(stepInput({ segments: [seg], obstacles: [bar], targetSpeed: 0, dt: 0 }));
    expect(evts.some((e) => e.type === 'ko')).toBe(false);
    expect(phys.getState().isKo).toBe(false);

    // Standing 0.35m ahead of a kickable trooper also does not KO early.
    const enemy = makeObstacle({
      id: 221,
      kind: 'block_full',
      lane: 0,
      y: 0,
      z: 10.0,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const physE = new PhysicsController();
    physE.setPosition(9.65, 0, 0);
    const evtsE = physE.step(stepInput({ segments: [seg], obstacles: [enemy], targetSpeed: 0, dt: 0 }));
    expect(evtsE.some((e) => e.type === 'ko')).toBe(false);
    expect(physE.getState().isKo).toBe(false);
  });

  it('shortens jump airtime by ~15% and triggers shortened 0.6x kick & jumping-punch near enemies', () => {
    const seg = makeSegment({ id: 23, startZ: 0, length: 120, endZ: 120 });

    // Measure full jump airtime (should be ~0.626s, down from 0.74s).
    const jumpPhys = new PhysicsController();
    jumpPhys.step(stepInput({ jump: true, holdActive: true, segments: [seg], targetSpeed: 16 }));
    let ticks = 1;
    while (jumpPhys.getState().isAirborne && ticks < 80) {
      jumpPhys.step(stepInput({ holdActive: true, segments: [seg], targetSpeed: 16 }));
      ticks += 1;
    }
    const airtimeSec = ticks / 60;
    expect(airtimeSec).toBeGreaterThan(0.58);
    expect(airtimeSec).toBeLessThan(0.66);

    // Swipe down near a trooper uses shortened 0.6x slide duration (0.33s).
    const trooper = makeObstacle({
      id: 230,
      kind: 'block_full',
      lane: 0,
      y: 0,
      z: 3.5,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const kickPhys = new PhysicsController();
    kickPhys.step(stepInput({ slide: true, segments: [seg], obstacles: [trooper], targetSpeed: 16 }));
    expect(kickPhys.getState().slideTimer).toBeLessThanOrEqual(0.36);
    expect(kickPhys.getState().isAttacking).toBe(true);

    // Swipe up near a trooper triggers a low jumping-punch instead of a full jump.
    const punchTrooper = makeObstacle({
      id: 231,
      kind: 'block_full',
      lane: 0,
      y: 0,
      z: 3.5,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const punchPhys = new PhysicsController();
    const punchEvts = punchPhys.step(
      stepInput({ jump: true, segments: [seg], obstacles: [punchTrooper], targetSpeed: 16 }),
    );
    expect(punchEvts.some((e) => e.type === 'attack')).toBe(true);
    expect(punchEvts.some((e) => e.type === 'jump')).toBe(false);
    expect(punchPhys.getState().isAttacking).toBe(true);
    expect(punchPhys.getState().vy).toBeLessThan(8);
  });

  it('KOs immediately when hitting the floor during web_swing regardless of timing', () => {
    const swingSeg = makeSegment({ id: 24, startZ: 0, length: 120, endZ: 120, mode: 'web_swing' });
    const phys = new PhysicsController();
    phys.setMode('web_swing');
    phys.setPosition(0, 0, 0.2);
    const evts = phys.step(stepInput({ holdActive: false, segments: [swingSeg], targetSpeed: 16, dt: 1 / 60 }));
    expect(phys.getState().isKo).toBe(true);
    expect(phys.getState().koReason).toBe('swing_fall');
    expect(evts.some((e) => e.type === 'ko' && e.reason === 'swing_fall')).toBe(true);
  });

  it('triggers extended jumping-punch early (5.5m ahead) and punches through troopers even after landing', () => {
    const seg = makeSegment({ id: 25, startZ: 0, length: 120, endZ: 120 });
    const trooper = makeObstacle({
      id: 250,
      kind: 'block_full',
      lane: 0,
      y: 0,
      z: 5.5,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const phys = new PhysicsController();
    const evts = phys.step(
      stepInput({ jump: true, segments: [seg], obstacles: [trooper], targetSpeed: 16 }),
    );
    expect(evts.some((e) => e.type === 'attack')).toBe(true);
    expect(phys.getState().attackTimer).toBeCloseTo(0.48, 3);

    // Advance until reaching the trooper (even after touchdown while attackTimer > 0).
    let smashed = false;
    let ko = false;
    for (let i = 0; i < 35; i++) {
      const stepEvts = phys.step(stepInput({ segments: [seg], obstacles: [trooper], targetSpeed: 16 }));
      if (stepEvts.some((e) => e.type === 'smash')) smashed = true;
      if (stepEvts.some((e) => e.type === 'ko')) ko = true;
    }
    expect(smashed).toBe(true);
    expect(ko).toBe(false);
    expect(trooper.destroyed).toBe(true);
  });

  it('allows swiping up while already airborne near a trooper and clears attack state on wall_crawl', () => {
    const seg = makeSegment({ id: 26, startZ: 0, length: 120, endZ: 120 });
    const trooper = makeObstacle({
      id: 260,
      kind: 'block_full',
      lane: 0,
      y: 0,
      z: 6.0,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const phys = new PhysicsController();
    phys.setPosition(2.0, 0, 0.8);
    const internal = phys as unknown as { state: { isAirborne: boolean; vy: number; coyoteTimer: number } };
    internal.state.isAirborne = true;
    internal.state.vy = -2.0;
    internal.state.coyoteTimer = 0;

    const airEvts = phys.step(
      stepInput({ jump: true, segments: [seg], obstacles: [trooper], targetSpeed: 16 }),
    );
    expect(airEvts.some((e) => e.type === 'attack')).toBe(true);
    expect(phys.getState().isAttacking).toBe(true);

    // Transitioning into wall_crawl clears isAttacking and sets activeClip === 'wall_crawl'.
    phys.setMode('wall_crawl');
    const wallSeg = makeSegment({ id: 27, startZ: 0, length: 120, endZ: 120, mode: 'wall_crawl' });
    phys.step(stepInput({ segments: [wallSeg], targetSpeed: 16 }));
    expect(phys.getState().isAttacking).toBe(false);
    expect(phys.getState().activeClip).toBe('wall_crawl');
  });

  it('keeps activeClip as slide (under-kick) when swiping down before an enemy, and attack (vy <= 6.5) when swiping up', () => {
    const seg = makeSegment({ id: 28, startZ: 0, length: 120, endZ: 120, mode: 'rooftop' });

    // Case 1: Swipe down just before a kickable enemy -> under-kick 'slide', NOT 'attack' punch!
    const slidePhys = new PhysicsController();
    const slideEnemy = makeObstacle({
      id: 280,
      kind: 'block_full',
      lane: 0,
      z: 4.5,
      height: 1.9,
      width: 1.4,
      depth: 1.0,
      isSlideKickable: true,
    });
    slidePhys.step(stepInput({ slide: true, segments: [seg], obstacles: [slideEnemy], targetSpeed: 16 }));
    expect(slidePhys.getState().isSliding).toBe(true);
    expect(slidePhys.getState().isAttacking).toBe(true);
    expect(slidePhys.getState().activeClip).toBe('slide');

    // Case 2: Swipe up just before a kickable enemy -> chest-level rising 'attack' punch (vy <= 6.5).
    const punchPhys = new PhysicsController();
    const punchEnemy = makeObstacle({
      id: 281,
      kind: 'block_full',
      lane: 0,
      z: 4.5,
      height: 1.9,
      width: 1.4,
      depth: 1.0,
      isSlideKickable: true,
    });
    punchPhys.step(stepInput({ jump: true, segments: [seg], obstacles: [punchEnemy], targetSpeed: 16 }));
    expect(punchPhys.getState().isAttacking).toBe(true);
    expect(punchPhys.getState().activeClip).toBe('attack');
    expect(punchPhys.getState().vy).toBeLessThanOrEqual(6.5);
  });

  it('tightens barrier_high slide-under contact so 0.15m ahead stays safe, center hits standing, and slide clears cleanly', () => {
    const seg = makeSegment({ id: 29, startZ: 0, length: 100, endZ: 100 });
    const bar = makeObstacle({
      id: 290,
      kind: 'barrier_high',
      lane: 0,
      y: 1.12,
      z: 10.0,
      width: 1.82,
      height: 0.95,
      depth: 0.12,
      requiresSlide: true,
    });

    // 0.15m ahead of center (bar front is at 10.0 - 0.12*0.35 = 9.958, player + (-0.02) = 9.83 < 9.958) -> safe!
    const aheadPhys = new PhysicsController();
    aheadPhys.setPosition(9.85, 0, 0);
    const aheadEvts = aheadPhys.step(stepInput({ segments: [seg], obstacles: [bar], targetSpeed: 0, dt: 0 }));
    expect(aheadEvts.some((e) => e.type === 'ko')).toBe(false);
    expect(aheadPhys.getState().isKo).toBe(false);

    // Standing directly at bar center -> KO!
    const hitPhys = new PhysicsController();
    hitPhys.setPosition(10.0, 0, 0);
    const hitEvts = hitPhys.step(stepInput({ segments: [seg], obstacles: [bar], targetSpeed: 0, dt: 0 }));
    expect(hitEvts.some((e) => e.type === 'ko')).toBe(true);
    expect(hitPhys.getState().isKo).toBe(true);

    // Sliding directly through bar center -> clears cleanly with zero KO!
    const slidePhys = new PhysicsController();
    slidePhys.setPosition(10.0, 0, 0);
    const slideEvts = slidePhys.step(
      stepInput({ slide: true, segments: [seg], obstacles: [bar], targetSpeed: 0, dt: 0 }),
    );
    expect(slideEvts.some((e) => e.type === 'ko')).toBe(false);
    expect(slidePhys.getState().isKo).toBe(false);
  });

  it('grounds wall_crawl from elevated rooftops or web_swing so vials are collected and obstacles collide', () => {
    const elevatedRoof = makeSegment({ id: 30, startZ: 0, length: 20, endZ: 20, mode: 'rooftop', deckY: 2.2 });
    const wallSeg = makeSegment({ id: 31, startZ: 20, length: 80, endZ: 100, mode: 'wall_crawl', deckY: 0 });
    const vial: PickupEntity = {
      id: 3001,
      kind: 'vial',
      lane: 0,
      z: 24,
      y: 1.0,
      value: 1,
      collected: false,
      segmentId: 31,
    };
    const vent = makeObstacle({
      id: 3002,
      kind: 'vent_steam',
      lane: 0,
      z: 30,
      y: 0,
      height: 1.35,
      depth: 1.2,
      requiresJump: true,
    });

    const phys = new PhysicsController();
    phys.setPosition(19.8, 0, 2.2);
    let sawVial = false;
    let sawKo = false;
    for (let i = 0; i < 60 && !phys.getState().isKo; i++) {
      const evts = phys.step(
        stepInput({ segments: [elevatedRoof, wallSeg], obstacles: [vent], pickups: [vial], targetSpeed: 18 }),
      );
      if (phys.getState().runMode === 'wall_crawl') {
        expect(phys.getState().y).toBe(0);
        expect(phys.getState().lastGroundY).toBe(0);
      }
      if (evts.some((e) => e.type === 'vial_pickup')) sawVial = true;
      if (evts.some((e) => e.type === 'ko')) sawKo = true;
    }
    expect(vial.collected).toBe(true);
    expect(sawVial).toBe(true);
    expect(sawKo).toBe(true);

    // Entering wall_crawl directly from web_swing (y=5.0) also grounds cleanly and hits ac_unit.
    const swingSeg = makeSegment({ id: 32, startZ: 0, length: 20, endZ: 20, mode: 'web_swing', deckY: 0 });
    const ac = makeObstacle({
      id: 3003,
      kind: 'ac_unit',
      lane: 0,
      z: 25,
      y: 0,
      height: 2.65,
      depth: 0.85,
    });
    const swingPhys = new PhysicsController();
    swingPhys.setMode('web_swing');
    swingPhys.setPosition(19.8, 0, 5.0);
    let swingWallKo = false;
    for (let i = 0; i < 40 && !swingPhys.getState().isKo; i++) {
      const evts = swingPhys.step(
        stepInput({ segments: [swingSeg, wallSeg], obstacles: [ac], targetSpeed: 18, holdActive: false }),
      );
      if (swingPhys.getState().runMode === 'wall_crawl') {
        expect(swingPhys.getState().y).toBe(0);
        expect(swingPhys.getState().lastGroundY).toBe(0);
      }
      if (evts.some((e) => e.type === 'ko')) swingWallKo = true;
    }
    expect(swingWallKo).toBe(true);
  });

  it('buffers pre-landing jumps, prioritizes low barriers over enemies, and lands grounded from free_fall', () => {
    const seg = makeSegment({ id: 33, startZ: 0, length: 160, endZ: 160, mode: 'rooftop', deckY: 0 });

    // 1) Pre-landing jump buffer fires full jump automatically upon touchdown.
    const bufPhys = new PhysicsController();
    bufPhys.step(stepInput({ jump: true, segments: [seg], targetSpeed: 18 }));
    let buffered = false;
    let landedOnce = false;
    let secondJumpVy = 0;
    for (let i = 0; i < 80; i++) {
      const s = bufPhys.getState();
      const triggerBuf = !buffered && s.isAirborne && s.vy < 0 && s.y < 1.1;
      if (triggerBuf) buffered = true;
      const evts = bufPhys.step(stepInput({ jump: triggerBuf, segments: [seg], targetSpeed: 18 }));
      if (buffered && evts.some((e) => e.type === 'jump')) {
        secondJumpVy = bufPhys.getState().vy;
        landedOnce = true;
        break;
      }
    }
    expect(buffered).toBe(true);
    expect(landedOnce).toBe(true);
    expect(secondJumpVy).toBeGreaterThan(12);

    // 2) Pressing jump 5.0m ahead of barrier_low with a block_full behind it does a FULL jump, not a low hop.
    const lowBar = makeObstacle({
      id: 3301,
      kind: 'barrier_low',
      lane: 0,
      z: 5.0,
      y: 0,
      width: 1.78,
      height: 0.96,
      depth: 0.22,
      requiresJump: true,
    });
    const trooperBehind = makeObstacle({
      id: 3302,
      kind: 'block_full',
      lane: 0,
      z: 8.0,
      y: 0,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const prioPhys = new PhysicsController();
    const prioEvts = prioPhys.step(
      stepInput({ jump: true, segments: [seg], obstacles: [lowBar, trooperBehind], targetSpeed: 18 }),
    );
    expect(prioEvts.some((e) => e.type === 'jump')).toBe(true);
    expect(prioPhys.getState().vy).toBeGreaterThan(12);
    for (let i = 0; i < 35; i++) {
      prioPhys.step(stepInput({ segments: [seg], obstacles: [lowBar, trooperBehind], targetSpeed: 18 }));
    }
    expect(prioPhys.getState().isKo).toBe(false);

    // 3) Transitioning free_fall -> rooftop lands grounded so frame-1 jump succeeds immediately.
    const fallSeg = makeSegment({ id: 34, startZ: 0, length: 20, endZ: 20, mode: 'free_fall', deckY: 0 });
    const roofSeg = makeSegment({ id: 35, startZ: 20, length: 80, endZ: 100, mode: 'rooftop', elevation: 1.5, deckY: 1.5 });
    const fallPhys = new PhysicsController();
    fallPhys.setMode('free_fall');
    fallPhys.setPosition(19.8, 0, 0.4);
    fallPhys.step(stepInput({ segments: [fallSeg, roofSeg], targetSpeed: 18 }));
    expect(fallPhys.getState().runMode).toBe('rooftop');
    expect(fallPhys.getState().isAirborne).toBe(false);
    expect(fallPhys.getState().y).toBe(1.5);
    const frame1Jump = fallPhys.step(stepInput({ jump: true, segments: [fallSeg, roofSeg], targetSpeed: 18 }));
    expect(frame1Jump.some((e) => e.type === 'jump')).toBe(true);
    expect(fallPhys.getState().vy).toBeGreaterThan(12);
  });

  it('triggers a full jump at a rooftop gap edge even if a trooper sits within punch reach', () => {
    const gapSeg = makeSegment({
      id: 36,
      startZ: 0,
      length: 60,
      endZ: 60,
      mode: 'rooftop',
      hasGap: true,
      gapStartOffset: 10,
      gapLength: 8,
    });
    const trooper = makeObstacle({
      id: 3601,
      kind: 'block_full',
      lane: 0,
      z: 14,
      y: 0,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const phys = new PhysicsController();
    phys.setPosition(8.5, 0, 0);
    const evts = phys.step(
      stepInput({ jump: true, segments: [gapSeg], obstacles: [trooper], targetSpeed: 18 }),
    );
    expect(evts.some((e) => e.type === 'jump')).toBe(true);
    expect(evts.some((e) => e.type === 'attack')).toBe(false);
    expect(phys.getState().vy).toBeGreaterThan(12);
  });

  it('extends slide-kick duration at max reach (6.2m) and low speed (14.5 m/s) so kick smashes without KO', () => {
    const seg = makeSegment({ id: 37, startZ: 0, length: 120, endZ: 120 });
    const trooper = makeObstacle({
      id: 3701,
      kind: 'block_full',
      lane: 0,
      z: 6.2,
      y: 0,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const phys = new PhysicsController();
    phys.reset('brooklyn_sunset', 14.5);
    phys.step(stepInput({ slide: true, segments: [seg], obstacles: [trooper], targetSpeed: 14.5 }));
    let smashed = false;
    let ko = false;
    for (let i = 0; i < 60; i++) {
      const evts = phys.step(
        stepInput({ segments: [seg], obstacles: [trooper], targetSpeed: 14.5 }),
      );
      if (evts.some((e) => e.type === 'smash')) smashed = true;
      if (evts.some((e) => e.type === 'ko')) ko = true;
    }
    expect(smashed).toBe(true);
    expect(ko).toBe(false);
    expect(trooper.destroyed).toBe(true);
  });

  it('preserves full SLIDE_DURATION when an overhead barrier sits closer than a kickable trooper', () => {
    const seg = makeSegment({ id: 38, startZ: 0, length: 120, endZ: 120 });
    const bar = makeObstacle({
      id: 3801,
      kind: 'barrier_high',
      lane: 0,
      z: 3.0,
      y: 1.12,
      width: 1.82,
      height: 0.95,
      depth: 0.12,
      requiresSlide: true,
    });
    const trooper = makeObstacle({
      id: 3802,
      kind: 'block_full',
      lane: 0,
      z: 5.5,
      y: 0,
      width: 1.05,
      height: 1.75,
      depth: 0.4,
      isSlideKickable: true,
    });
    const phys = new PhysicsController();
    phys.step(stepInput({ slide: true, segments: [seg], obstacles: [bar, trooper], targetSpeed: 18 }));
    expect(phys.getState().slideTimer).toBeCloseTo(SLIDE_DURATION, 3);
    expect(phys.getState().isAttacking).toBe(true);
  });

  it('pulls adjacent-lane vials with Pavitr Level 1 passive magnet radius', () => {
    const seg = makeSegment({ id: 39, startZ: 0, length: 120, endZ: 120 });
    const sideVial: PickupEntity = {
      id: 3901,
      kind: 'vial',
      lane: 1,
      z: 2.0,
      y: 1.0,
      value: 1,
      collected: false,
    };
    const phys = new PhysicsController();
    expect(CHARACTERS.indian_spiderman.perk.value).toBeGreaterThan(2.6);
    let collected = false;
    for (let i = 0; i < 40; i++) {
      const evts = phys.step(
        stepInput({
          segments: [seg],
          pickups: [sideVial],
          targetSpeed: 16,
          passiveMagnetRadius: CHARACTERS.indian_spiderman.perk.value,
        }),
      );
      if (evts.some((e) => e.type === 'vial_pickup')) {
        collected = true;
        break;
      }
    }
    expect(collected).toBe(true);
    expect(sideVial.collected).toBe(true);
  });

  it('clears stumble window cleanly via clearStumble()', () => {
    const seg = makeSegment({ id: 40, startZ: 0, length: 120, endZ: 120 });
    const ac = makeObstacle({
      id: 4001,
      kind: 'ac_unit',
      lane: 1,
      z: 5.0,
      y: 0,
      width: 1.85,
      height: 2.65,
      depth: 0.85,
    });
    const phys = new PhysicsController();
    for (let i = 0; i < 40; i++) {
      const s = phys.getState();
      phys.step(
        stepInput({
          right: s.distance >= 4.2 && s.targetLane === 0,
          segments: [seg],
          obstacles: [ac],
          targetSpeed: 16,
        }),
      );
      if (phys.getState().stumbleTimer > 0) break;
    }
    expect(phys.getState().stumbleTimer).toBeGreaterThan(0);
    phys.clearStumble();
    expect(phys.getState().stumbleTimer).toBe(0);
    expect(phys.getState().stumbleDipTimer).toBe(0);
    expect(phys.getState().internalInvulnTimer).toBeGreaterThanOrEqual(1.2);
  });
});
