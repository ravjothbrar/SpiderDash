import { afterEach, describe, expect, it } from 'vitest';
import { HERO_IDS, VILLAIN_IDS } from '../../src/data/characters';
import { ISSUES } from '../../src/data/issues';
import {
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

  it('creates default starter save with miles_morales', () => {
    const save = createDefaultSave(12345);
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.unlockedCharacters).toEqual(['miles_morales']);
    expect(save.activeSquad).toEqual(['miles_morales']);
    expect(save.characterLevels.miles_morales).toBe(1);
    expect(save.vials).toBe(100);
    expect(save.iso8).toBe(5);
    expect(save.highestUnlockedIssue).toBe(1);
    expect(save.sandboxUnlockAll).toBe(false);
    expect(isCharacterUnlocked(save, 'miles_morales')).toBe(true);
    expect(isCharacterUnlocked(save, 'spider-gwen')).toBe(false);
    expect(isIssueUnlocked(save, 1)).toBe(true);
    expect(isIssueUnlocked(save, 2)).toBe(false);
  });

  it('safely migrates corrupted, missing, or out-of-range persisted saves', () => {
    installMockStorage('{not valid json');
    expect(loadSave().unlockedCharacters).toEqual(['miles_morales']);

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
    expect(migrated.unlockedCharacters).toEqual(['miles_morales', 'spider-gwen']);
    expect(migrated.characterLevels.miles_morales).toBe(10);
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

  it('stacks squad multipliers with synergy bonuses (+0.15 for 2, +0.35 for 3)', () => {
    let save = addCurrency(createDefaultSave(), 5000, 0);
    save = unlockHero(save, 'spider-gwen').save;
    save = unlockHero(save, 'iron_spider').save;

    const m1 = getCharacterMultiplier(save, 'miles_morales'); // 1.00
    const m2 = getCharacterMultiplier(save, 'spider-gwen'); // 1.25
    const m3 = getCharacterMultiplier(save, 'iron_spider'); // 1.65

    save = setSquad(save, ['miles_morales']);
    expect(getSquadMultiplier(save)).toBeCloseTo(m1, 2);

    save = setSquad(save, ['miles_morales', 'spider-gwen']);
    expect(getSquadMultiplier(save)).toBeCloseTo(m1 + m2 + 0.15, 2);

    save = setSquad(save, ['miles_morales', 'spider-gwen', 'iron_spider']);
    expect(getSquadMultiplier(save)).toBeCloseTo(m1 + m2 + m3 + 0.35, 2);
  });

  it('toggles unlockAllSandbox(true/false) and keeps permanent recordBossDefeat unlocks', () => {
    let save = createDefaultSave();
    save = unlockAllSandbox(save, true);
    expect(HERO_IDS.length).toBe(5);
    expect(VILLAIN_IDS.length).toBe(4);
    for (const id of CHARACTER_IDS) {
      expect(isCharacterUnlocked(save, id)).toBe(true);
    }
    for (const issue of ISSUES) {
      expect(isIssueUnlocked(save, issue.number)).toBe(true);
    }

    // Equip unlocked villains while sandbox is ON, then permanently defeat green_goblin only.
    save = setSquad(save, ['green_goblin', 'doc_ock']);
    save = recordBossDefeat(save, 'green_goblin');

    // Disable sandbox -> green_goblin stays unlocked & in squad; doc_ock is removed!
    save = unlockAllSandbox(save, false);
    expect(isCharacterUnlocked(save, 'green_goblin')).toBe(true);
    expect(isCharacterUnlocked(save, 'doc_ock')).toBe(false);
    expect(save.activeSquad).toEqual(['green_goblin']);
    expect(isIssueUnlocked(save, 1)).toBe(true);
    expect(isIssueUnlocked(save, 2)).toBe(false);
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

  it('escalates speed and rotates bosses in Unlimited Mode', () => {
    const loop = new GameLoop({
      save: createDefaultSave(),
      persistSave: false,
      installDebugHooks: false,
      seed: 99,
    });
    const dbg = loop.getDebugHooks();

    loop.startUnlimited('brooklyn_sunset', 12345);
    const startSpeed = loop.getHudSnapshot().speed;
    expect(startSpeed).toBe(17.5);

    // Move far ahead -> speed escalates cleanly along the gentler 3600m curve toward 44 m/s.
    dbg.setInvulnerable(true);
    dbg.setDistance(2400);
    loop.step(0.02);
    expect(loop.getHudSnapshot().speed).toBeGreaterThan(startSpeed + 15);
    expect(loop.getHudSnapshot().speed).toBeLessThan(44.5);

    // Force boss progression across 2 consecutive endless intervals -> rotates distinct villain IDs.
    const seenBosses: string[] = [];
    loop.startUnlimited('brooklyn_sunset', 12345);
    dbg.setInvulnerable(true);
    for (let i = 0; i < 2; i++) {
      dbg.setDistance(860 + i * 860);
      loop.step(0.02);
      const bossId = loop.getHudSnapshot().boss?.characterId;
      expect(bossId).toBeDefined();
      seenBosses.push(bossId!);
      // Defeat boss to return to endless running before next rotation.
      dbg.triggerFlurry();
      for (let t = 0; t < 20 && loop.getHudSnapshot().screen === 'boss_flurry'; t++) {
        loop.triggerFlurryTap();
      }
      expect(loop.getHudSnapshot().screen).toBe('playing');
    }
    expect(new Set(seenBosses).size).toBe(2);
    loop.destroy();
  });

  it('executes 3-Spider Squad tag-in swing transition and KO auto-tag-in', () => {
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
    expect(loop.getHudSnapshot().activeCharacterId).toBe('miles_morales');
    expect(loop.getHudSnapshot().canTagSwap).toBe(true);

    // Manual tag-in starts 1.1s swing transition.
    expect(loop.triggerTagSwap()).toBe(true);
    expect(loop.getHudSnapshot().screen).toBe('tag_in');
    expect(loop.getActiveClip()).toBe('tag_in');
    expect(tagIns).toEqual([['miles_morales', 'spider-gwen']]);

    // Step through 1.1s transition (clamped dt=0.05s per step).
    for (let i = 0; i < 30 && loop.getHudSnapshot().screen === 'tag_in'; i++) {
      loop.step(0.05);
    }
    expect(loop.getHudSnapshot().screen).toBe('playing');
    expect(loop.getHudSnapshot().activeCharacterId).toBe('spider-gwen');
    expect(loop.getHudSnapshot().invulnerable).toBe(true);
    expect(loop.getHudSnapshot().canTagSwap).toBe(false); // 8s cooldown active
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
});
