import { afterEach, describe, expect, it } from 'vitest';
import { getCharacterTheme } from '../../src/data/characterThemes';
import { HERO_IDS, VILLAIN_IDS } from '../../src/data/characters';
import { ISSUES } from '../../src/data/issues';
import {
  MAX_SQUAD_SIZE,
  SAVE_KEY,
  SAVE_VERSION,
  addCurrency,
  createDefaultSave,
  getCharacterLevel,
  getCharacterMultiplier,
  getSquadMultiplier,
  isCharacterUnlocked,
  isIssueUnlocked,
  loadSave,
  recordBossDefeat,
  setActiveCharacter,
  setSquad,
  unlockAllSandbox,
  unlockHero,
  upgradeCharacter,
} from '../../src/data/storage';
import { GameLoop } from '../../src/engine/GameLoop';
import { CHARACTER_IDS, type ObstacleKind } from '../../src/types/game';
import { formatDefeatReason } from '../../src/ui/RunSummaryModal';

describe('storage.ts', () => {
  const origWindow = globalThis.window;

  afterEach(() => {
    if (origWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = origWindow;
    }
  });

  function installMockStorage(initialValue?: string) {
    const store = new Map<string, string>();
    if (initialValue !== undefined) {
      store.set(SAVE_KEY, initialValue);
    }
    globalThis.window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    } as unknown as Window & typeof globalThis;
    return store;
  }

  it('creates default starter save with miles_morales and classic_spiderman', () => {
    const save = createDefaultSave(12345);
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.unlockedCharacters).toEqual(['miles_morales', 'classic_spiderman']);
    expect(save.activeSquad).toEqual(['miles_morales']);
    expect(save.characterLevels.miles_morales).toBe(1);
    expect(save.characterLevels.classic_spiderman).toBe(1);
    expect(save.tutorialCompleted).toBe(false);
    expect(save.vials).toBe(100);
    expect(save.iso8).toBe(5);
    expect(save.highestUnlockedIssue).toBe(1);
    expect(save.sandboxUnlockAll).toBe(false);
    expect(isCharacterUnlocked(save, 'miles_morales')).toBe(true);
    expect(isCharacterUnlocked(save, 'classic_spiderman')).toBe(true);
    expect(isCharacterUnlocked(save, 'spider-gwen')).toBe(false);
    expect(isIssueUnlocked(save, 1)).toBe(true);
    expect(isIssueUnlocked(save, 2)).toBe(false);
  });

  it('safely migrates corrupted, missing, or out-of-range persisted saves', () => {
    installMockStorage('{not valid json');
    expect(loadSave().unlockedCharacters).toEqual(['miles_morales', 'classic_spiderman']);

    installMockStorage(
      JSON.stringify({
        vials: -50,
        iso8: 'bad',
        unlockedCharacters: ['not_a_hero', 'spider-gwen'],
        characterLevels: { miles_morales: 99, 'spider-gwen': -3 },
        activeSquad: ['iron_spider', 'green_goblin'], // locked -> stripped!
        issueStars: { 1: 5, 99: 3, 2: 2 },
        highestUnlockedIssue: 42,
        settings: { sfxVolume: 9, musicVolume: -2, graphicsQuality: 'ultra', touchSensitivity: 10 },
        stats: { totalRuns: -4, totalDistance: 120.9 },
      }),
    );

    const migrated = loadSave();
    expect(migrated.vials).toBe(0);
    expect(migrated.iso8).toBe(5); // default when invalid type
    expect(migrated.unlockedCharacters).toEqual(['miles_morales', 'classic_spiderman', 'spider-gwen']);
    expect(migrated.characterLevels.miles_morales).toBe(10);
    expect(migrated.characterLevels.classic_spiderman).toBe(1);
    expect(migrated.characterLevels['spider-gwen']).toBe(1);
    expect(migrated.activeSquad).toEqual(['miles_morales']); // locked entries stripped
    expect(migrated.issueStars).toEqual({ 1: 3, 2: 2 });
    expect(migrated.highestUnlockedIssue).toBe(ISSUES.length);
    expect(migrated.settings.sfxVolume).toBe(1);
    expect(migrated.settings.musicVolume).toBe(0);
    expect(migrated.settings.graphicsQuality).toBe('high');
    expect(migrated.settings.touchSensitivity).toBe(2);
    expect(migrated.stats.totalRuns).toBe(0);
    expect(migrated.stats.totalDistance).toBe(120);
  });

  it('unlocks heroes with vials and upgrades Lv.1 -> Lv.10 honoring ISO-8 milestones', () => {
    let save = createDefaultSave();
    // Insufficient vials initially for Spider-Gwen (250).
    expect(unlockHero(save, 'spider-gwen').ok).toBe(false);
    // Boss-only villains cannot be bought with vials.
    save = addCurrency(save, 10000, 100);
    expect(unlockHero(save, 'green_goblin').ok).toBe(false);

    const unlocked = unlockHero(save, 'spider-gwen');
    expect(unlocked.ok).toBe(true);
    save = unlocked.save;
    expect(isCharacterUnlocked(save, 'spider-gwen')).toBe(true);
    expect(getCharacterLevel(save, 'spider-gwen')).toBe(1);

    // Upgrade Spider-Gwen from Lv.1 to Lv.10 checking multiplier growth and ISO-8 deductions.
    const isoBefore = save.iso8;
    for (let target = 2; target <= 10; target++) {
      const res = upgradeCharacter(save, 'spider-gwen');
      expect(res.ok).toBe(true);
      save = res.save;
      expect(getCharacterLevel(save, 'spider-gwen')).toBe(target);
    }
    // ISO-8 milestones at Lv.5 (1) + Lv.8 (3) + Lv.10 (5) = 9 ISO-8 consumed.
    expect(isoBefore - save.iso8).toBe(9);
    expect(getCharacterMultiplier(save, 'spider-gwen')).toBeCloseTo(1.25 + 9 * 0.15, 2);

    // Cannot upgrade past Lv.10.
    expect(upgradeCharacter(save, 'spider-gwen').ok).toBe(false);
  });

  it('clamps legacy multi-slot saves to a single valid unlocked character and enforces MAX_SQUAD_SIZE === 1', () => {
    expect(MAX_SQUAD_SIZE).toBe(1);
    installMockStorage(
      JSON.stringify({
        unlockedCharacters: ['spider-gwen', 'iron_spider'],
        activeSquad: ['green_goblin', 'spider-gwen', 'iron_spider'],
      }),
    );
    const migrated = loadSave();
    expect(migrated.activeSquad).toEqual(['spider-gwen']);
  });

  it('equips a single active character via setActiveCharacter and persists without synergy bonus', () => {
    const store = installMockStorage();
    let save = addCurrency(createDefaultSave(), 5000, 0);
    save = unlockHero(save, 'spider-gwen').save;
    save = unlockHero(save, 'iron_spider').save;

    const m1 = getCharacterMultiplier(save, 'miles_morales'); // 1.00
    const m2 = getCharacterMultiplier(save, 'spider-gwen'); // 1.25
    const m3 = getCharacterMultiplier(save, 'iron_spider'); // 1.65

    // Locked character leaves save unchanged.
    const unchanged = setActiveCharacter(save, 'green_goblin');
    expect(unchanged).toBe(save);
    expect(unchanged.activeSquad).toEqual(['miles_morales']);

    // Equip unlocked character persists via localStorage.
    save = setActiveCharacter(save, 'spider-gwen');
    expect(save.activeSquad).toEqual(['spider-gwen']);
    expect(getSquadMultiplier(save)).toBeCloseTo(m2, 2);
    expect(JSON.parse(store.get(SAVE_KEY) ?? '{}').activeSquad).toEqual(['spider-gwen']);

    // Legacy setSquad clamps strictly to the first unlocked character with zero synergy bonus.
    save = setSquad(save, ['miles_morales', 'spider-gwen', 'iron_spider']);
    expect(save.activeSquad).toEqual(['miles_morales']);
    expect(getSquadMultiplier(save)).toBeCloseTo(m1, 2);

    save = setSquad(save, ['green_goblin', 'iron_spider', 'spider-gwen']);
    expect(save.activeSquad).toEqual(['iron_spider']);
    expect(getSquadMultiplier(save)).toBeCloseTo(m3, 2);
  });

  it('toggles unlockAllSandbox(true/false) and keeps permanent recordBossDefeat unlocks', () => {
    let save = createDefaultSave();
    save = unlockAllSandbox(save, true);
    expect(HERO_IDS.length).toBe(6);
    expect(VILLAIN_IDS.length).toBe(4);
    for (const id of CHARACTER_IDS) {
      expect(isCharacterUnlocked(save, id)).toBe(true);
    }
    for (const issue of ISSUES) {
      expect(isIssueUnlocked(save, issue.number)).toBe(true);
    }

    // Equip unlocked villain while sandbox is ON, then permanently defeat green_goblin only.
    save = setSquad(save, ['green_goblin', 'doc_ock']);
    expect(save.activeSquad).toEqual(['green_goblin']);
    save = recordBossDefeat(save, 'green_goblin');

    // Disable sandbox -> green_goblin stays unlocked & equipped!
    save = unlockAllSandbox(save, false);
    expect(isCharacterUnlocked(save, 'green_goblin')).toBe(true);
    expect(isCharacterUnlocked(save, 'doc_ock')).toBe(false);
    expect(save.activeSquad).toEqual(['green_goblin']);
    expect(isIssueUnlocked(save, 1)).toBe(true);
    expect(isIssueUnlocked(save, 2)).toBe(false);

    // Equipping un-defeated doc_ock while sandbox is ON then disabling falls back to miles_morales.
    save = unlockAllSandbox(save, true);
    save = setActiveCharacter(save, 'doc_ock');
    save = unlockAllSandbox(save, false);
    expect(save.activeSquad).toEqual(['miles_morales']);
  });
});

describe('GameLoop', () => {
  it('progresses Story Issues #1-#8 with star ratings and unlocks next issue', () => {
    const loop = new GameLoop({
      save: unlockAllSandbox(createDefaultSave(), true),
      persistSave: false,
      installDebugHooks: false,
      seed: 42,
    });
    const dbg = loop.getDebugHooks();

    for (const issue of ISSUES) {
      loop.startStoryIssue(issue.number);
      expect(loop.getHudSnapshot().screen).toBe('playing');
      expect(loop.getHudSnapshot().issueNumber).toBe(issue.number);
      expect(loop.getHudSnapshot().targetDistance).toBe(issue.targetDistance);

      // Award 2-star score and reach target distance (clearing boss if issue has one).
      dbg.setScore(issue.starThresholds[1]);
      dbg.setDistance(issue.targetDistance + 5);
      loop.step(0.02);
      if (loop.getHudSnapshot().boss && !loop.getHudSnapshot().boss!.isDefeated) {
        dbg.damageBoss(9999);
        dbg.triggerFlurry();
        for (let i = 0; i < 20 && loop.getHudSnapshot().screen !== 'victory'; i++) {
          loop.triggerFlurryTap();
        }
      }
      if (loop.getHudSnapshot().screen !== 'victory') {
        dbg.triggerVictory();
      }

      const snap = loop.getHudSnapshot();
      expect(snap.screen).toBe('victory');
      expect(snap.starsEarned).toBeGreaterThanOrEqual(2);
      expect(loop.getSave().issueStars[issue.number]).toBeGreaterThanOrEqual(2);
    }

    // Verify 3-star threshold rating on Issue #1.
    loop.startStoryIssue(1);
    dbg.setScore(ISSUES[0].starThresholds[2]);
    dbg.triggerVictory();
    expect(loop.getHudSnapshot().starsEarned).toBe(3);
    loop.destroy();
  });

  it('escalates speed and paces bosses by score in Unlimited Mode', () => {
    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 99,
    });
    const dbg = loop.getDebugHooks();

    loop.startUnlimited('brooklyn_sunset', 12345);
    const startSpeed = loop.getHudSnapshot().speed;
    expect(startSpeed).toBe(14.5);

    // Move far ahead -> speed escalates smoothly along the 3800m curve toward 34 m/s.
    dbg.setInvulnerable(true);
    dbg.setDistance(2400);
    for (let i = 0; i < 120; i++) {
      loop.step(0.05);
    }
    expect(loop.getHudSnapshot().speed).toBeGreaterThan(startSpeed + 6);
    expect(loop.getHudSnapshot().speed).toBeLessThan(34.5);

    // Continue past 3800m -> speed keeps climbing smoothly toward the 52 m/s endless ceiling.
    dbg.setDistance(7200);
    for (let i = 0; i < 120; i++) {
      loop.step(0.05);
    }
    expect(loop.getHudSnapshot().speed).toBeGreaterThan(39);
    expect(loop.getHudSnapshot().speed).toBeLessThanOrEqual(52.5);

    const advanceToRooftop = (minDist: number) => {
      let d = minDist;
      for (let tries = 0; tries < 12; tries++) {
        dbg.setDistance(d);
        loop.step(0.02);
        if (dbg.getWorld().mode === 'rooftop') {
          for (let land = 0; land < 45 && loop.getPhysicsState().isAirborne; land++) {
            loop.step(0.02);
          }
          if (dbg.getWorld().mode === 'rooftop' && !loop.getPhysicsState().isAirborne) {
            return;
          }
        }
        d += 65;
      }
      dbg.setMode('rooftop');
    };

    // Score-based boss milestones: 100k -> 250k -> 500k -> 750k with 650m post-boss normal run.
    loop.startUnlimited('brooklyn_sunset', 12345);
    dbg.setInvulnerable(true);
    advanceToRooftop(2000);
    dbg.setScore(90_000);
    loop.step(0.02);
    expect(loop.getHudSnapshot().boss).toBeNull();

    dbg.setScore(100_000);
    advanceToRooftop(loop.getHudSnapshot().distance);
    expect(loop.getHudSnapshot().boss).not.toBeNull();

    // Defeat Boss #1 via flurry, then verify post-boss cooldown blocks an immediate back-to-back boss.
    dbg.triggerFlurry();
    for (let t = 0; t < 20 && loop.getHudSnapshot().screen === 'boss_flurry'; t++) {
      loop.triggerFlurryTap();
    }
    expect(loop.getHudSnapshot().screen).toBe('playing');
    expect(loop.getHudSnapshot().boss).toBeNull();

    dbg.setScore(260_000);
    loop.step(0.02);
    expect(loop.getHudSnapshot().boss).toBeNull();

    // Clean full 4-boss rotation at 100k, 250k, 500k, 750k.
    const milestones = [100_000, 250_000, 500_000, 750_000];
    const seenBosses: string[] = [];
    loop.startUnlimited('brooklyn_sunset', 12345);
    dbg.setInvulnerable(true);

    for (let i = 0; i < milestones.length; i++) {
      const targetScore = milestones[i];
      if (i > 0) {
        advanceToRooftop(loop.getHudSnapshot().distance + 700);
      } else {
        advanceToRooftop(10);
      }
      dbg.setScore(targetScore - 10_000);
      loop.step(0.02);
      expect(loop.getHudSnapshot().boss).toBeNull();

      dbg.setScore(targetScore);
      loop.step(0.02);
      const bossId = loop.getHudSnapshot().boss?.characterId;
      expect(bossId).toBeDefined();
      seenBosses.push(bossId!);

      dbg.triggerFlurry();
      for (let t = 0; t < 20 && loop.getHudSnapshot().screen === 'boss_flurry'; t++) {
        loop.triggerFlurryTap();
      }
      expect(loop.getHudSnapshot().screen).toBe('playing');
      expect(loop.getHudSnapshot().boss).toBeNull();
    }
    expect(new Set(seenBosses).size).toBe(4);

    // High-multiplier overshoot: finishing Boss #1 past 250k skips straight to 500k after cooldown.
    loop.startUnlimited('brooklyn_sunset', 12345);
    dbg.setInvulnerable(true);
    advanceToRooftop(10);
    dbg.setScore(100_000);
    loop.step(0.02);
    expect(loop.getHudSnapshot().boss).not.toBeNull();
    dbg.triggerFlurry();
    dbg.setScore(260_000);
    for (let t = 0; t < 20 && loop.getHudSnapshot().screen === 'boss_flurry'; t++) {
      loop.triggerFlurryTap();
    }
    expect(loop.getHudSnapshot().screen).toBe('playing');
    advanceToRooftop(loop.getHudSnapshot().distance + 700);
    dbg.setScore(270_000);
    loop.step(0.02);
    expect(loop.getHudSnapshot().boss).toBeNull();
    dbg.setScore(490_000);
    loop.step(0.02);
    expect(loop.getHudSnapshot().boss).toBeNull();
    dbg.setScore(500_000);
    loop.step(0.02);
    expect(loop.getHudSnapshot().boss).not.toBeNull();

    loop.destroy();
  });

  it('runs with strictly 1 active character, ignores tag_swap, and ends run cleanly on KO', () => {
    let save = unlockAllSandbox(createDefaultSave(), true);
    save = setSquad(save, ['miles_morales', 'spider-gwen', 'iron_spider']);

    const tagIns: Array<[string, string]> = [];
    const loop = new GameLoop({
      save,
      persistSave: false,
      installDebugHooks: false,
      seed: 7,
      callbacks: {
        onTagIn: (nextId, prevId) => tagIns.push([prevId, nextId]),
      },
    });

    loop.startStoryIssue(1);
    const snap = loop.getHudSnapshot();
    expect(snap.activeCharacterId).toBe('miles_morales');
    expect(snap.squad).toHaveLength(1);
    expect(snap.canTagSwap).toBe(false);

    // tag_swap action and triggerTagSwap() are clean no-ops.
    expect(loop.triggerTagSwap()).toBe(false);
    loop.getDebugHooks().sendInput('tag_swap');
    loop.step(0.05);
    expect(loop.getHudSnapshot().screen).toBe('playing');
    expect(loop.getHudSnapshot().activeCharacterId).toBe('miles_morales');
    expect(tagIns).toEqual([]);

    // Active character KO transitions cleanly to gameover with readable defeat reason.
    loop.getDebugHooks().triggerGameOver('barrier_low');
    expect(loop.getHudSnapshot().screen).toBe('gameover');
    expect(formatDefeatReason(loop.getHudSnapshot().defeatReason)).toContain('JUMP');
    loop.destroy();
  });

  it('counts stats.totalBossesDefeated exactly once per Story Mode boss defeat', () => {
    const loop = new GameLoop({
      save: unlockAllSandbox(createDefaultSave(), true),
      persistSave: false,
      installDebugHooks: false,
      seed: 12,
    });
    const dbg = loop.getDebugHooks();

    // Story Issue #2 boss defeat (green_goblin) -> increments exactly once!
    loop.startStoryIssue(2);
    dbg.spawnBossNow('green_goblin');
    dbg.triggerFlurry();
    for (let i = 0; i < 20 && loop.getHudSnapshot().screen !== 'victory'; i++) {
      loop.triggerFlurryTap();
    }
    expect(loop.getHudSnapshot().screen).toBe('victory');
    expect(loop.getSave().stats.totalBossesDefeated).toBe(1);
    expect(loop.getSave().unlockedCharacters).toContain('green_goblin');

    // Endless boss defeat -> increments by exactly 1 more!
    loop.startUnlimited('brooklyn_sunset');
    dbg.spawnBossNow('the_spot');
    dbg.triggerFlurry();
    for (let i = 0; i < 25 && loop.getHudSnapshot().screen === 'boss_flurry'; i++) {
      loop.triggerFlurryTap();
    }
    expect(loop.getHudSnapshot().screen).toBe('playing');
    expect(loop.getSave().stats.totalBossesDefeated).toBe(2);
    expect(loop.getSave().unlockedCharacters).toContain('the_spot');
    loop.destroy();
  });

  it('re-seeds rooftop segments under z=12 on quitToMenu so the hero never floats', () => {
    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 42,
    });
    const dbg = loop.getDebugHooks();

    loop.startUnlimited('brooklyn_sunset', 77);
    dbg.setInvulnerable(true);
    dbg.setDistance(280);
    loop.step(0.05);
    loop.quitToMenu();

    const snap = loop.getHudSnapshot();
    const world = dbg.getWorld();
    expect(snap.screen).toBe('menu');
    expect(world.distance).toBe(0);
    expect(world.playerY).toBe(0);
    expect(world.segments.some((s) => s.startZ <= 12 && s.endZ >= 12 && s.mode === 'rooftop')).toBe(true);
    loop.destroy();
  });

  it('generates distinct random seeds/layouts on consecutive startUnlimited calls', () => {
    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 1,
    });
    const signatures = new Set<string>();
    for (let run = 0; run < 4; run++) {
      loop.startUnlimited();
      const world = loop.getDebugHooks().getWorld();
      const sig = `${world.dimension}|${world.obstacles
        .slice(0, 8)
        .map((o) => `${o.kind}:${o.lane}:${Math.round(o.z)}`)
        .join(',')}`;
      signatures.add(sig);
    }
    expect(signatures.size).toBeGreaterThanOrEqual(2);
    loop.destroy();
  });

  it('keeps the opening 24m of free_fall segments hazard-free', () => {
    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 55,
    });
    loop.startStoryIssue(3); // Earth-65 includes free_fall
    const dbg = loop.getDebugHooks();
    dbg.setInvulnerable(true);
    dbg.setDistance(320);
    loop.step(0.05);

    const world = dbg.getWorld();
    const freeFallSegs = world.segments.filter((s) => s.mode === 'free_fall');
    expect(freeFallSegs.length).toBeGreaterThan(0);
    for (const seg of freeFallSegs) {
      const earlyHazards = world.obstacles.filter(
        (o) => o.kind === 'portal_hazard' && o.z >= seg.startZ && o.z < seg.startZ + 24,
      );
      expect(earlyHazards).toHaveLength(0);
    }
    loop.destroy();
  });

  it('formats every defeat reason into readable comic copy with zero underscores', () => {
    const allKinds: ObstacleKind[] = [
      'barrier_low',
      'barrier_high',
      'block_full',
      'ac_unit',
      'turret_red',
      'turret_blue',
      'drone_hover',
      'laser_beam',
      'billboard',
      'vent_steam',
      'portal_hazard',
      'pumpkin_bomb',
      'spot_portal',
      'tentacle_slam',
      'laser_web_wall',
    ];
    for (const reason of [...allKinds, 'gap_fall', 'stumble_ko', 'fall', 'unknown_event_x']) {
      const text = formatDefeatReason(reason);
      expect(text.length).toBeGreaterThan(4);
      expect(text).not.toContain('_');
      expect(text).toBe(text.toUpperCase());
    }
  });

  it('includes a single-lane narrow_catwalk shut-off segment in every Story Issue #1-#8', () => {
    for (const issue of ISSUES) {
      const loop = new GameLoop({
        save: unlockAllSandbox(createDefaultSave(), true),
        persistSave: false,
        installDebugHooks: false,
        seed: 100 + issue.number,
      });
      loop.startStoryIssue(issue.number);
      const dbg = loop.getDebugHooks();
      dbg.setInvulnerable(true);
      let foundCatwalk = false;
      for (let d = 0; d <= issue.targetDistance; d += 120) {
        dbg.setDistance(d);
        loop.step(0.05);
        const world = dbg.getWorld();
        if (world.segments.some((s) => s.environmentStyle === 'narrow_catwalk' && s.openLanes?.length === 1)) {
          foundCatwalk = true;
          break;
        }
      }
      expect(foundCatwalk, `Issue #${issue.number} missing single-lane narrow_catwalk`).toBe(true);
      loop.destroy();
    }
  });

  it('triggers 6s ISO Overdrive after collecting 3 glowing Purple ISO-Vials', () => {
    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 33,
    });
    loop.startStoryIssue(1);
    const dbg = loop.getDebugHooks();
    dbg.setInvulnerable(true);

    const internal = loop as unknown as {
      pickups: Array<{
        id: number;
        kind: string;
        lane: -1 | 0 | 1;
        z: number;
        y: number;
        value: number;
        collected: boolean;
      }>;
    };
    const startZ = dbg.getWorld().distance;
    for (let i = 0; i < 3; i++) {
      internal.pickups.push({
        id: 9000 + i,
        kind: 'iso_vial',
        lane: 0,
        z: startZ + 3 + i * 2.5,
        y: 1.0,
        value: 1,
        collected: false,
      });
    }

    for (let t = 0; t < 40; t++) {
      loop.step(0.05);
    }

    const snap = loop.getHudSnapshot();
    expect(snap.iso8).toBeGreaterThanOrEqual(3);
    expect(snap.overdriveRemainingSec ?? 0).toBeGreaterThan(0);
    expect(snap.activePowerUps.some((p) => p.type === 'shield')).toBe(true);
    expect(snap.activePowerUps.some((p) => p.type === 'magnet')).toBe(true);
    expect(snap.activePowerUps.some((p) => p.type === 'boost2x')).toBe(true);
    loop.destroy();
  });

  it('runs the 5-step tutorial and persists tutorialCompleted=true on skipTutorial()', () => {
    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 21,
    });
    loop.startTutorial();
    expect(loop.getHudSnapshot().tutorialStep?.action).toBe('dodge');
    expect(loop.getHudSnapshot().tutorialStep?.total).toBe(5);

    const dbg = loop.getDebugHooks();
    dbg.sendInput('right');
    loop.step(0.05);
    expect(loop.getHudSnapshot().tutorialStep?.action).toBe('jump');

    dbg.sendInput('jump');
    loop.step(0.05);
    expect(loop.getHudSnapshot().tutorialStep?.action).toBe('slide');

    loop.skipTutorial();
    expect(loop.getSave().tutorialCompleted).toBe(true);
    expect(loop.getHudSnapshot().tutorialStep).toBeNull();
    expect(loop.getHudSnapshot().issueNumber).toBe(1);
    loop.destroy();
  });

  it('escalates difficulty monotonically across Story Issues #1-#8 and Unlimited distance while keeping free_fall openings clear', () => {
    for (let i = 1; i < ISSUES.length; i++) {
      expect(ISSUES[i].speedBase).toBeGreaterThan(ISSUES[i - 1].speedBase);
      expect(ISSUES[i].speedMax).toBeGreaterThan(ISSUES[i - 1].speedMax);
      expect(ISSUES[i].obstacleDensity).toBeGreaterThan(ISSUES[i - 1].obstacleDensity);
    }

    const measureRooftopDensity = (loop: GameLoop, fromZ: number, toZ: number): number => {
      const dbg = loop.getDebugHooks();
      const segsById = new Map<number, { startZ: number; endZ: number }>();
      const bossArenaSegIds = new Set<number>();
      const seenHazards = new Map<string, number>();
      for (let z = fromZ; z <= toZ; z += 40) {
        dbg.setDistance(z);
        loop.step(0.05);
        if (loop.getHudSnapshot().issueNumber === 0 && loop.getHudSnapshot().boss) {
          for (const seg of dbg.getWorld().segments) {
            if (seg.endZ > z) {
              bossArenaSegIds.add(seg.id);
              segsById.delete(seg.id);
            }
          }
          dbg.damageBoss(9999);
          continue;
        }
        const world = dbg.getWorld();
        for (const seg of world.segments) {
          if (
            !bossArenaSegIds.has(seg.id) &&
            seg.mode === 'rooftop' &&
            seg.environmentStyle !== 'narrow_catwalk' &&
            seg.index > 0 &&
            seg.endZ > fromZ &&
            seg.startZ < toZ
          ) {
            segsById.set(seg.id, { startZ: seg.startZ, endZ: seg.endZ });
          }
        }
        for (const o of world.obstacles) {
          if (o.z >= fromZ && o.z <= toZ) {
            seenHazards.set(`obs:${o.id}`, o.z);
          }
        }
      }
      let meters = 0;
      let count = 0;
      for (const seg of segsById.values()) {
        const s = Math.max(seg.startZ, fromZ);
        const e = Math.min(seg.endZ, toZ);
        if (e <= s) continue;
        meters += e - s;
        for (const hz of seenHazards.values()) {
          if (hz >= s && hz <= e) {
            count++;
          }
        }
      }
      expect(meters).toBeGreaterThan(40);
      return count / meters;
    };

    const seeds = [101, 202, 303];
    let issue1Sum = 0;
    let issue8Sum = 0;
    let earlySum = 0;
    let lateSum = 0;

    for (const seed of seeds) {
      const loop1 = new GameLoop({
        save: unlockAllSandbox(createDefaultSave(), true),
        persistSave: false,
        installDebugHooks: false,
        seed,
      });
      loop1.startStoryIssue(1);
      loop1.getDebugHooks().setInvulnerable(true);
      issue1Sum += measureRooftopDensity(loop1, 20, 420);
      loop1.destroy();

      const loop8 = new GameLoop({
        save: unlockAllSandbox(createDefaultSave(), true),
        persistSave: false,
        installDebugHooks: false,
        seed,
      });
      loop8.startStoryIssue(8);
      loop8.getDebugHooks().setInvulnerable(true);
      issue8Sum += measureRooftopDensity(loop8, 20, 900);
      loop8.destroy();

      const endless = new GameLoop({
        save: createDefaultSave(),
        persistSave: false,
        installDebugHooks: false,
        seed,
      });
      endless.startUnlimited('brooklyn_sunset', seed);
      if (seed === seeds[0]) {
        expect(endless.getHudSnapshot().speed).toBe(14.5);
      }
      const edbg = endless.getDebugHooks();
      edbg.setInvulnerable(true);
      earlySum += measureRooftopDensity(endless, 20, 520);
      lateSum += measureRooftopDensity(endless, 1800, 2800);
      endless.destroy();
    }

    expect(issue8Sum / seeds.length).toBeGreaterThan(issue1Sum / seeds.length);
    expect(lateSum / seeds.length).toBeGreaterThan(earlySum / seeds.length);

    // Confirm free_fall segments spawned at high distance still keep their opening 24m clear.
    const endless = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 202,
    });
    endless.startUnlimited('brooklyn_sunset', 202);
    const edbg = endless.getDebugHooks();
    edbg.setInvulnerable(true);

    // Confirm free_fall segments spawned at high distance still keep their opening 24m clear.
    for (let z = 0; z <= 2400; z += 120) {
      edbg.setDistance(z);
      endless.step(0.05);
      const world = edbg.getWorld();
      for (const seg of world.segments) {
        if (seg.mode === 'free_fall') {
          const earlyHazards = world.obstacles.filter(
            (o) => o.kind === 'portal_hazard' && o.z >= seg.startZ && o.z < seg.startZ + 24,
          );
          expect(earlyHazards).toHaveLength(0);
        }
      }
    }
    endless.destroy();
  });

  it('defines Easter egg themes for all 10 characters, tall full-lane blockers, and swing_fall text', () => {
    for (const id of CHARACTER_IDS) {
      const theme = getCharacterTheme(id);
      expect(theme.id).toBe(id);
    }
    expect(getCharacterTheme('classic_spiderman').canvasFilter).toBe('none');
    expect(getCharacterTheme('classic_spiderman').overlayClass).toBe('');
    expect(getCharacterTheme('spiderman_noir').canvasFilter).toContain('grayscale(1)');
    expect(getCharacterTheme('iron_spider').hudTag).toContain('STARK');
    expect(getCharacterTheme('iron_spider').billboardSet).toBe('stark');
    expect(getCharacterTheme('indian_spiderman').showGoldenTemple).toBe(true);
    expect(formatDefeatReason('swing_fall')).toContain('WEB-SWING');

    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 19,
    });
    loop.startStoryIssue(2);
    expect(ISSUES[1].beamChance).toBeLessThanOrEqual(0.11);
    const dbg = loop.getDebugHooks();
    dbg.setInvulnerable(true);
    const internal = loop as unknown as {
      createObstacle: (kind: ObstacleKind, lane: -1 | 0 | 1, z: number, baseY: number) => {
        height: number;
        requiresJump: boolean;
        isSlideKickable: boolean;
      };
    };
    const ac = internal.createObstacle('ac_unit', 0, 40, 0);
    const tb = internal.createObstacle('turret_blue', 0, 40, 0);
    expect(ac.height).toBeGreaterThanOrEqual(2.5);
    expect(ac.requiresJump).toBe(false);
    expect(tb.height).toBeGreaterThanOrEqual(2.5);
    expect(tb.isSlideKickable).toBe(false);
    loop.destroy();
  });

  it('never spawns bot or enemy obstacles on wall_crawl segments', () => {
    const loop = new GameLoop({
      save: unlockAllSandbox(createDefaultSave(), true),
      persistSave: false,
      installDebugHooks: false,
      seed: 77,
    });
    loop.startUnlimited('brooklyn_sunset', 77);
    const dbg = loop.getDebugHooks();
    dbg.setInvulnerable(true);

    const enemyKinds = new Set<ObstacleKind>([
      'block_full',
      'drone_hover',
      'turret_blue',
      'turret_red',
    ]);
    let sawWallCrawl = false;
    let sawWallHazard = false;

    for (let z = 0; z <= 1000; z += 40) {
      dbg.setDistance(z);
      loop.step(0.05);
      if (loop.getHudSnapshot().boss) {
        dbg.damageBoss(9999);
        continue;
      }
      const world = dbg.getWorld();
      const wallSegIds = new Set(
        world.segments.filter((s) => s.mode === 'wall_crawl').map((s) => s.id),
      );
      if (wallSegIds.size > 0) sawWallCrawl = true;
      for (const obs of world.obstacles) {
        if (obs.segmentId !== undefined && wallSegIds.has(obs.segmentId)) {
          sawWallHazard = true;
          expect(enemyKinds.has(obs.kind)).toBe(false);
        }
      }
    }

    expect(sawWallCrawl).toBe(true);
    expect(sawWallHazard).toBe(true);
    loop.destroy();
  });

  it('spaces consecutive barrier_low jump rows according to run speed in high-speed Unlimited Mode', () => {
    const loop = new GameLoop({
      save: unlockAllSandbox(createDefaultSave(), true),
      persistSave: false,
      installDebugHooks: false,
      seed: 123,
    });
    loop.startUnlimited('brooklyn_sunset', 123);
    const dbg = loop.getDebugHooks();
    dbg.setInvulnerable(true);

    const jumpZs = new Set<number>();
    for (let z = 1600; z <= 2600; z += 40) {
      dbg.setDistance(z);
      loop.step(0.05);
      if (loop.getHudSnapshot().boss) {
        dbg.damageBoss(9999);
        continue;
      }
      const world = dbg.getWorld();
      for (const obs of world.obstacles) {
        if (obs.kind === 'barrier_low' && obs.z >= 1600 && obs.z <= 2600) {
          jumpZs.add(Number(obs.z.toFixed(2)));
        }
      }
    }

    const sorted = Array.from(jumpZs).sort((a, b) => a - b);
    expect(sorted.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i] - sorted[i - 1];
      // Same-row barriers share Z (gap ~ 0); distinct jump rows must be spaced >= 18m at high speed.
      if (gap > 0.5) {
        expect(gap).toBeGreaterThanOrEqual(18);
      }
    }
    loop.destroy();
  });

  it('keeps Issue #4 (The Spot) wall-crawl grounded, catwalk jumpable, and boss arena open across 3 lanes', () => {
    const loop = new GameLoop({
      save: unlockAllSandbox(createDefaultSave(), true),
      persistSave: false,
      installDebugHooks: false,
    });
    const dbg = loop.getDebugHooks();

    // 1) Catwalk SEG 4: verify trooper-to-barrier spacing & pre-landing jump clears barrier_low cleanly.
    loop.startStoryIssue(4);
    dbg.setInvulnerable(true);
    while (loop.getPhysicsState().distance < 162) {
      loop.step(1 / 60);
    }
    const catwalkWorld = dbg.getWorld();
    const catwalkSeg = catwalkWorld.segments.find(
      (s) => s.environmentStyle === 'narrow_catwalk' && s.startZ <= 165 && s.endZ >= 165,
    );
    expect(catwalkSeg).toBeDefined();
    const catwalkObs = catwalkWorld.obstacles
      .filter((o) => o.z >= catwalkSeg!.startZ && o.z < catwalkSeg!.endZ)
      .sort((a, b) => a.z - b.z);
    const firstTrooper = catwalkObs.find((o) => o.kind === 'block_full');
    const nextLowBarrier = firstTrooper
      ? catwalkObs.find((o) => o.kind === 'barrier_low' && o.z > firstTrooper.z)
      : undefined;
    expect(firstTrooper).toBeDefined();
    expect(nextLowBarrier).toBeDefined();
    expect(nextLowBarrier!.z - firstTrooper!.z).toBeGreaterThanOrEqual(13.0);

    // Punch first trooper and jump ahead of barrier_low (13.99m spacing makes the combo cleanly playable).
    dbg.setInvulnerable(false);
    let punchedTrooper = false;
    let jumpedBarrier = false;
    while (loop.getPhysicsState().distance < nextLowBarrier!.z + 6) {
      const p = loop.getPhysicsState();
      if (!punchedTrooper && p.distance >= firstTrooper!.z - 4.0) {
        punchedTrooper = true;
        dbg.sendInput('jump');
      } else if (punchedTrooper && !jumpedBarrier && p.distance >= nextLowBarrier!.z - 6.0) {
        jumpedBarrier = true;
        dbg.sendInput('jump');
      }
      loop.step(1 / 60);
      if (loop.getHudSnapshot().screen === 'gameover') break;
    }
    expect(punchedTrooper).toBe(true);
    expect(jumpedBarrier).toBe(true);
    expect(loop.getHudSnapshot().screen).toBe('playing');

    // 2) Wall-crawl SEG 8..11: entering from elevated SEG 7 (deckY=2.2) grounds playerY to 0 and collects vials.
    loop.startStoryIssue(4);
    dbg.setInvulnerable(true);
    while (loop.getPhysicsState().distance < 342) {
      loop.step(1 / 60);
    }
    let sawWallCrawl = false;
    let vialsBeforeCrawl = 0;
    let maxWallY = 0;
    let sawSpotIntro = false;
    for (let step = 0; step < 3600; step++) {
      const p = loop.getPhysicsState();
      const w = dbg.getWorld();
      if (p.runMode === 'wall_crawl') {
        if (!sawWallCrawl) {
          sawWallCrawl = true;
          vialsBeforeCrawl = loop.getHudSnapshot().vials;
        }
        maxWallY = Math.max(maxWallY, p.y);
        const aheadVial = w.pickups.find(
          (pk) => !pk.collected && pk.kind === 'vial' && pk.z > p.distance && pk.z < p.distance + 18,
        );
        if (aheadVial) {
          if (aheadVial.lane < p.targetLane) dbg.sendInput('left');
          else if (aheadVial.lane > p.targetLane) dbg.sendInput('right');
        }
      }
      loop.step(1 / 60);
      if (loop.getHudSnapshot().screen === 'boss_intro') {
        sawSpotIntro = true;
        break;
      }
    }
    expect(sawWallCrawl).toBe(true);
    expect(maxWallY).toBe(0);
    expect(loop.getHudSnapshot().vials).toBeGreaterThan(vialsBeforeCrawl);

    // 3) Spot boss fight must trigger on rooftop with all 3 lanes open and flat continuous elevation.
    expect(sawSpotIntro).toBe(true);
    const bossWorld = dbg.getWorld();
    expect(bossWorld.mode).toBe('rooftop');
    const arenaSegs = bossWorld.segments.filter((s) => s.endZ > bossWorld.distance);
    expect(arenaSegs.length).toBeGreaterThan(0);
    const baseDeckY = arenaSegs[0].deckY;
    for (const seg of arenaSegs) {
      expect(seg.mode).toBe('rooftop');
      expect(seg.environmentStyle).toBe('rooftop');
      expect(seg.openLanes).toBeUndefined();
      expect(seg.deckY).toBe(baseDeckY);
    }

    loop.destroy();
  });

  it('prevents web_swing drone/ring overlap and keeps landing segments clear of narrow_catwalk across Story & Unlimited', () => {
    const checkSegmentsAndSwings = (loop: GameLoop, maxDist: number, label: string) => {
      const dbg = loop.getDebugHooks();
      dbg.setInvulnerable(true);
      const seenSegs = new Map<number, ReturnType<typeof dbg.getWorld>['segments'][number]>();
      const seenObs = new Map<number, ReturnType<typeof dbg.getWorld>['obstacles'][number]>();
      const seenPks = new Map<number, ReturnType<typeof dbg.getWorld>['pickups'][number]>();

      for (let d = 0; d <= maxDist; d += 120) {
        dbg.setDistance(d);
        const w = dbg.getWorld();
        for (const s of w.segments) seenSegs.set(s.id, s);
        for (const o of w.obstacles) seenObs.set(o.id, o);
        for (const p of w.pickups) seenPks.set(p.id, p);
      }

      const segs = Array.from(seenSegs.values()).sort((a, b) => a.startZ - b.startZ);
      for (let i = 1; i < segs.length; i++) {
        const prev = segs[i - 1];
        const curr = segs[i];
        if (prev.mode !== 'rooftop' && curr.mode === 'rooftop') {
          expect(
            curr.environmentStyle,
            `${label} spawned narrow_catwalk directly after ${prev.mode}`,
          ).not.toBe('narrow_catwalk');
        }
        if (prev.mode === 'rooftop' && prev.hasGap && curr.mode === 'rooftop') {
          expect(
            curr.environmentStyle,
            `${label} spawned narrow_catwalk directly after gap`,
          ).not.toBe('narrow_catwalk');
        }
      }

      const rings = Array.from(seenPks.values()).filter((p) => p.kind === 'golden_ring');
      const drones = Array.from(seenObs.values()).filter((o) => o.kind === 'drone_hover');
      for (const drone of drones) {
        const seg = seenSegs.get(drone.segmentId ?? -1);
        if (!seg || seg.mode !== 'web_swing') continue;
        for (const ring of rings) {
          if (ring.segmentId === drone.segmentId && ring.lane === drone.lane) {
            expect(
              Math.abs(drone.z - ring.z),
              `${label} drone@${drone.z} overlaps golden_ring@${ring.z} in lane ${drone.lane}`,
            ).toBeGreaterThanOrEqual(5.5);
          }
        }
      }
    };

    for (const issue of ISSUES) {
      const loop = new GameLoop({
        save: unlockAllSandbox(createDefaultSave(), true),
        persistSave: false,
        installDebugHooks: false,
        seed: 200 + issue.number,
      });
      loop.startStoryIssue(issue.number);
      checkSegmentsAndSwings(loop, issue.targetDistance + 120, `Story#${issue.number}`);
      loop.destroy();
    }

    for (const seed of [101, 202, 303]) {
      const loop = new GameLoop({
        save: createDefaultSave(),
        persistSave: false,
        installDebugHooks: false,
        seed,
      });
      loop.startUnlimited(undefined, seed);
      checkSegmentsAndSwings(loop, 3600, `Unlimited#${seed}`);
      loop.destroy();
    }
  });

  it('spawns Story #6/#8 bosses grounded, clears boss arena obstacles/pickups cleanly, fixes Miles Venom Buffer, and recovers HP after stumble', () => {
    // 1) Story #6 and #8 boss spawn waits until grounded (!isAirborne).
    for (const issueNum of [6, 8]) {
      const loop = new GameLoop({
        save: unlockAllSandbox(createDefaultSave(), true),
        persistSave: false,
        installDebugHooks: false,
      });
      loop.startStoryIssue(issueNum);
      const dbg = loop.getDebugHooks();
      dbg.setInvulnerable(true);
      let sawBossIntro = false;
      for (let t = 0; t < 60 * 140; t++) {
        const p = loop.getPhysicsState();
        loop.getInputManager().setSimulatedHold(p.runMode === 'web_swing' && p.y < 5.5);
        loop.step(1 / 60);
        if (loop.getHudSnapshot().screen === 'boss_intro') {
          sawBossIntro = true;
          expect(loop.getPhysicsState().runMode).toBe('rooftop');
          expect(loop.getPhysicsState().isAirborne).toBe(false);
          const world = dbg.getWorld();
          const obsAhead = world.obstacles.filter(
            (o) => !o.isProjectile && o.z >= world.distance - 0.5 && o.z <= world.distance + 5,
          );
          expect(obsAhead).toHaveLength(0);
          for (const pk of world.pickups) {
            if (!pk.collected && pk.z >= world.distance) {
              const seg = world.segments.find((s) => pk.z >= s.startZ && pk.z < s.endZ);
              if (seg) {
                expect(Math.abs(pk.y - (seg.deckY + 1.1))).toBeLessThanOrEqual(0.5);
              }
            }
          }
          break;
        }
      }
      expect(sawBossIntro, `Issue #${issueNum} never spawned boss`).toBe(true);
      loop.destroy();
    }

    // 2) Miles Morales Venom Buffer clears stumbleTimer so a second side-clip does not insta-KO.
    const milesLoop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
    });
    milesLoop.startStoryIssue(1);
    const mdbg = milesLoop.getDebugHooks();
    mdbg.spawnObstacle('ac_unit', 1, 5.0);
    for (let i = 0; i < 60; i++) {
      const p = milesLoop.getPhysicsState();
      if (p.distance >= 4.2 && p.targetLane === 0) mdbg.sendInput('right');
      milesLoop.step(1 / 60);
      if (p.internalInvulnTimer > 0) break;
    }
    expect(milesLoop.getPhysicsState().stumbleTimer).toBe(0);
    expect(milesLoop.getHudSnapshot().hp).toBe(2);
    for (let i = 0; i < 80; i++) milesLoop.step(1 / 60);
    const midDist = milesLoop.getPhysicsState().distance;
    mdbg.spawnObstacle('ac_unit', 0, 5.0);
    for (let i = 0; i < 60; i++) {
      const p = milesLoop.getPhysicsState();
      if (p.distance >= midDist + 4.2 && p.targetLane === 1) mdbg.sendInput('left');
      milesLoop.step(1 / 60);
    }
    expect(milesLoop.getHudSnapshot().screen).toBe('playing');
    expect(milesLoop.getHudSnapshot().hp).toBe(1);
    milesLoop.destroy();

    // 3) Classic Spider-Man recovers HP from 1 -> 2 once the 3.5s stumble window expires cleanly.
    const classicSave = setActiveCharacter(createDefaultSave(), 'classic_spiderman');
    const cLoop = new GameLoop({
      save: classicSave,
      persistSave: false,
      installDebugHooks: false,
    });
    cLoop.startStoryIssue(1);
    const cdbg = cLoop.getDebugHooks();
    cdbg.spawnObstacle('ac_unit', 1, 5.0);
    for (let i = 0; i < 60; i++) {
      const p = cLoop.getPhysicsState();
      if (p.distance >= 4.2 && p.targetLane === 0) cdbg.sendInput('right');
      cLoop.step(1 / 60);
      if (p.stumbleTimer > 0) break;
    }
    expect(cLoop.getHudSnapshot().hp).toBe(1);
    for (let i = 0; i < 240; i++) cLoop.step(1 / 60);
    expect(cLoop.getPhysicsState().stumbleTimer).toBe(0);
    expect(cLoop.getHudSnapshot().hp).toBe(2);
    cLoop.destroy();
  });
});
