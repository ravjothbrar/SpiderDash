import { describe, expect, it } from 'vitest';
import {
  BOSS_IDS,
  BossController,
  COUNTER_SLOWMO_SCALE,
  type BossEvent,
  type BossId,
} from '../../src/bosses/BossController';

function advanceUntil(
  boss: BossController,
  predicate: (events: BossEvent[]) => boolean,
  maxSteps = 400,
  dt = 0.05,
  playerState: { lane?: -1 | 0 | 1; jump?: boolean; slide?: boolean; shield?: boolean } = {},
): BossEvent[] {
  const all: BossEvent[] = [];
  for (let i = 0; i < maxSteps; i++) {
    const evts = boss.update(
      dt,
      playerState.lane ?? 0,
      playerState.jump ?? false,
      playerState.slide ?? false,
      playerState.shield ?? false,
    );
    all.push(...evts);
    if (predicate(evts)) {
      break;
    }
  }
  return all;
}

describe('BossController', () => {
  it.each(BOSS_IDS)(
    'runs %s through intro -> approach -> attack -> vulnerable with 0.35x slow-mo',
    (bossId: BossId) => {
      const boss = new BossController();
      const start = boss.startBoss(bossId, 1.0, { rngSeed: 42 });
      expect(start.characterId).toBe(bossId);
      expect(start.phase).toBe('intro');
      expect(boss.getTimeScale()).toBe(1);

      const seenPhases = new Set<string>(['intro']);
      const evts = advanceUntil(boss, (batch) => {
        for (const e of batch) {
          if (e.type === 'phase_change') {
            seenPhases.add(e.phase);
          }
        }
        return boss.getSnapshot()?.phase === 'vulnerable';
      });

      expect(seenPhases.has('approach')).toBe(true);
      expect(seenPhases.has('attack')).toBe(true);
      expect(seenPhases.has('vulnerable')).toBe(true);

      const snap = boss.getSnapshot()!;
      expect(snap.counterWindowOpen).toBe(true);
      expect(boss.getTimeScale()).toBe(COUNTER_SLOWMO_SCALE);
      expect(COUNTER_SLOWMO_SCALE).toBe(0.35);
      expect(evts.some((e) => e.type === 'counter_window_open')).toBe(true);
    },
  );

  it('reflects the counterable projectile, deals damage, scores +1500, and staggers the boss', () => {
    const boss = new BossController();
    const start = boss.startBoss('green_goblin', 1.0, { rngSeed: 7 });
    advanceUntil(boss, () => boss.getSnapshot()?.counterWindowOpen === true);

    const counterOk = boss.tryCounter();
    expect(counterOk).toBe(true);

    const events = boss.getPendingEvents();
    expect(events.some((e) => e.type === 'projectile_reflected')).toBe(true);
    const counterEvt = events.find((e) => e.type === 'counter_success');
    expect(counterEvt?.type === 'counter_success' && counterEvt.scoreBonus).toBe(1500);
    expect(counterEvt?.type === 'counter_success' && counterEvt.comboBonus).toBe(3);

    const snap = boss.getSnapshot()!;
    expect(snap.phase).toBe('stagger');
    expect(snap.hp).toBeLessThan(start.maxHp);
    expect(snap.counterWindowOpen).toBe(false);

    const reflected = boss.getActiveProjectiles().filter((p) => p.reflected);
    expect(reflected.length).toBeGreaterThanOrEqual(1);
    expect(reflected[0].speedZ).toBeLessThan(0);

    // Countering while not vulnerable returns false.
    expect(boss.tryCounter()).toBe(false);
  });

  it('shifts The Spot across lanes via portal warp events', () => {
    const boss = new BossController();
    boss.startBoss('the_spot', 1.0, { rngSeed: 123 });
    const events = advanceUntil(
      boss,
      (batch) => batch.some((e) => e.type === 'boss_portal_shift'),
      300,
    );
    const shift = events.find((e) => e.type === 'boss_portal_shift');
    expect(shift).toBeDefined();
    if (shift && shift.type === 'boss_portal_shift') {
      expect(shift.bossId).toBe('the_spot');
      expect(shift.fromLane).not.toBe(shift.toLane);
    }
  });

  it('spawns a slide-dodgeable hardlight_beam for Spider-Man 2099', () => {
    // Pass 1: standing player gets hit by hardlight_beam.
    const bossHit = new BossController();
    bossHit.startBoss('spiderman_2099', 1.0, { rngSeed: 9 });
    const hitEvents = advanceUntil(
      bossHit,
      (batch) => batch.some((e) => e.type === 'player_hit' && e.kind === 'hardlight_beam'),
      400,
      0.05,
      { lane: 0, slide: false },
    );
    const beamHit = hitEvents.find((e) => e.type === 'player_hit' && e.kind === 'hardlight_beam');
    expect(beamHit).toBeDefined();
    if (beamHit && beamHit.type === 'player_hit') {
      expect(beamHit.lane).toBe('all');
      expect(beamHit.damage).toBe(1);
    }

    // Pass 2: sliding player dodges the exact same hardlight_beam cleanly!
    const bossDodge = new BossController();
    bossDodge.startBoss('spiderman_2099', 1.0, { rngSeed: 9 });
    const dodgeEvents = advanceUntil(
      bossDodge,
      (batch) => batch.some((e) => e.type === 'projectile_dodged' && e.kind === 'hardlight_beam'),
      400,
      0.05,
      { lane: 0, slide: true },
    );
    expect(
      dodgeEvents.some((e) => e.type === 'player_hit' && e.kind === 'hardlight_beam'),
    ).toBe(false);
    expect(
      dodgeEvents.some((e) => e.type === 'projectile_dodged' && e.kind === 'hardlight_beam'),
    ).toBe(true);
  });

  it('completes 3-phase -> flurry -> rapid registerFlurryTap() -> defeated with unlockCharacterId', () => {
    const boss = new BossController();
    const start = boss.startBoss('doc_ock', 1.0, { rngSeed: 55, flurryTargetTaps: 8 });
    expect(start.flurryTargetTaps).toBe(8);

    // Land 3 counters across Phases 1 -> 2 -> 3.
    for (let c = 0; c < 3; c++) {
      advanceUntil(boss, () => boss.getSnapshot()?.counterWindowOpen === true, 400);
      expect(boss.getSnapshot()?.counterWindowOpen).toBe(true);
      expect(boss.tryCounter()).toBe(true);
    }

    const flurrySnap = boss.getSnapshot()!;
    expect(flurrySnap.phase).toBe('flurry');
    expect(boss.getTimeScale()).toBe(0.45);

    // Rapid flurry taps defeat boss with perfectFlurry + unlockCharacterId!
    for (let t = 0; t < 8; t++) {
      expect(boss.registerFlurryTap()).toBe(true);
    }
    const events = boss.getPendingEvents();
    const defeatEvt = events.find((e) => e.type === 'boss_defeated');
    expect(defeatEvt).toBeDefined();
    if (defeatEvt && defeatEvt.type === 'boss_defeated') {
      expect(defeatEvt.unlockCharacterId).toBe('doc_ock');
      expect(defeatEvt.perfectFlurry).toBe(true);
      expect(defeatEvt.countersLanded).toBe(3);
      expect(defeatEvt.flurryTaps).toBe(8);
    }
    expect(boss.getSnapshot()?.phase).toBe('defeated');
    expect(boss.getSnapshot()?.isDefeated).toBe(true);
    expect(boss.registerFlurryTap()).toBe(false);
  });

  it('clears active projectiles, flags, and timeScale on abort()', () => {
    const boss = new BossController();
    boss.startBoss('green_goblin', 1.0, { rngSeed: 1 });
    advanceUntil(boss, () => boss.getSnapshot()?.counterWindowOpen === true);
    expect(boss.isActive()).toBe(true);
    expect(boss.getActiveProjectiles().length).toBeGreaterThan(0);
    expect(boss.getTimeScale()).toBe(0.35);

    boss.abort();
    expect(boss.isActive()).toBe(false);
    expect(boss.getSnapshot()).toBeNull();
    expect(boss.getActiveProjectiles()).toEqual([]);
    expect(boss.getTimeScale()).toBe(1);
    expect(boss.tryCounter()).toBe(false);
  });
});
