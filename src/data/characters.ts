import type { CharacterDef, CharacterId } from '../types/game';

/** Upgrade ISO-8 milestone levels shared across all characters. */
export const ISO_MILESTONE_LEVELS = [5, 8, 10] as const;

/** Maximum character upgrade level. */
export const MAX_CHARACTER_LEVEL = 10;

/**
 * Full SpiderDash roster: 5 heroes + 4 playable/boss villains.
 * Every `modelUrl` points to `./models/<id>.glb` for GitHub Pages compatibility.
 */
export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  miles_morales: {
    id: 'miles_morales',
    name: 'Miles Morales',
    shortName: 'Miles',
    title: 'Brooklyn Spider-Man',
    team: 'hero',
    traversalStyle: 'web',
    modelUrl: './models/miles_morales.glb',
    accentColor: '#ff2344',
    secondaryColor: '#1b1f33',
    webColor: '#ff4866',
    portraitAccent: '#ff2344',
    comicTag: 'EARTH-1610',
    baseMultiplier: 1.0,
    perk: {
      type: 'combo_shield',
      label: 'Venom Buffer',
      description: 'Extends combo timer and cushions one stumble break every burst.',
      value: 1.2,
      perLevel: 0.15,
    },
    unlock: {
      method: 'starter',
      hint: 'Starter hero unlocked from Issue #1.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 50,
    upgradeVialGrowth: 1.38,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Balancing Brooklyn rooftops with bio-electric Venom strikes, Miles thrives on tight near-miss combos and fast recoveries.',
  },
  'spider-gwen': {
    id: 'spider-gwen',
    name: 'Spider-Gwen',
    shortName: 'Gwen',
    title: 'Ghost-Spider',
    team: 'hero',
    traversalStyle: 'web',
    modelUrl: './models/spider-gwen.glb',
    accentColor: '#ff4fae',
    secondaryColor: '#48f0ff',
    webColor: '#ff8fd0',
    portraitAccent: '#ff4fae',
    comicTag: 'EARTH-65',
    baseMultiplier: 1.25,
    perk: {
      type: 'counter_window',
      label: 'Tempo Sense',
      description: 'Widens boss counter windows and speeds up air dodge recovery.',
      value: 0.18,
      perLevel: 0.03,
    },
    unlock: {
      method: 'vials',
      vialCost: 250,
      hint: 'Recruit for 250 Vials.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 60,
    upgradeVialGrowth: 1.4,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Acrobatic drummer turned Ghost-Spider, Gwen carves through pastel watercolor skylines with pinpoint rhythm and razor-sharp counters.',
  },
  indian_spiderman: {
    id: 'indian_spiderman',
    name: 'Pavitr Prabhakar',
    shortName: 'Pavitr',
    title: 'Spider-Man India',
    team: 'hero',
    traversalStyle: 'web',
    modelUrl: './models/indian_spiderman.glb',
    accentColor: '#00d9ff',
    secondaryColor: '#ff8b1a',
    webColor: '#3ef0ff',
    portraitAccent: '#ff8b1a',
    comicTag: 'EARTH-50101',
    baseMultiplier: 1.35,
    perk: {
      type: 'vial_magnet',
      label: 'Bangle Pull',
      description: 'Wider natural Vial pull radius during rooftop runs and web swings.',
      value: 2.2,
      perLevel: 0.28,
    },
    unlock: {
      method: 'vials',
      vialCost: 400,
      hint: 'Recruit for 400 Vials.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 70,
    upgradeVialGrowth: 1.42,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Armed with mystical bangles above vibrant Mumbattan, Pavitr makes effortless golden arcs look easy while sweeping every vial in sight.',
  },
  spiderman_noir: {
    id: 'spiderman_noir',
    name: 'Spider-Man Noir',
    shortName: 'Noir',
    title: 'Shadow Gumshoe',
    team: 'hero',
    traversalStyle: 'web',
    modelUrl: './models/spiderman_noir.glb',
    accentColor: '#d9d9e0',
    secondaryColor: '#4f5568',
    webColor: '#e8e8f0',
    portraitAccent: '#9da5b8',
    comicTag: 'EARTH-90214',
    baseMultiplier: 1.45,
    perk: {
      type: 'slowmo_bonus',
      label: 'Hardboiled Focus',
      description: 'Slow-Mo power-ups last longer and boost score during dodge chains.',
      value: 1.8,
      perLevel: 0.25,
    },
    unlock: {
      method: 'vials',
      vialCost: 550,
      hint: 'Recruit for 550 Vials.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 80,
    upgradeVialGrowth: 1.42,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Monochrome detective from 1933 who reads enemy tells in slow motion before closing the case with a trench-coat dropkick.',
  },
  iron_spider: {
    id: 'iron_spider',
    name: 'Iron Spider',
    shortName: 'Iron',
    title: 'Armored Sentinel',
    team: 'hero',
    traversalStyle: 'web',
    modelUrl: './models/iron_spider.glb',
    accentColor: '#ffc928',
    secondaryColor: '#e01e37',
    webColor: '#ffd95e',
    portraitAccent: '#ffc928',
    comicTag: 'EARTH-616',
    baseMultiplier: 1.65,
    perk: {
      type: 'starting_shield',
      label: 'Nano Waldoes',
      description: 'Starts every run with an armor Shield and amplified Gauntlet hits.',
      value: 1.0,
      perLevel: 0.2,
    },
    unlock: {
      method: 'vials',
      vialCost: 850,
      hint: 'Recruit for 850 Vials.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 95,
    upgradeVialGrowth: 1.45,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Four articulated gold waldoes reinforce a crimson-gold nano suit built to shrug off Oscorp lasers and smash heavy twin-core turrets.',
  },
  green_goblin: {
    id: 'green_goblin',
    name: 'Green Goblin',
    shortName: 'Goblin',
    title: 'Glider Menace',
    team: 'villain',
    traversalStyle: 'glider',
    modelUrl: './models/green_goblin.glb',
    accentColor: '#59ff38',
    secondaryColor: '#8d2eff',
    webColor: '#76ff45',
    portraitAccent: '#59ff38',
    comicTag: 'SINISTER BOSS',
    baseMultiplier: 1.5,
    perk: {
      type: 'gauntlet_power',
      label: 'Pumpkin Overdrive',
      description: 'Bonus score for every destructible turret, crate, and drone smashed.',
      value: 0.35,
      perLevel: 0.08,
    },
    unlock: {
      method: 'defeat_boss',
      bossId: 'green_goblin',
      issueNumber: 2,
      hint: 'Defeat Green Goblin in Issue #2.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 90,
    upgradeVialGrowth: 1.44,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Cackling atop a razor-winged Oscorp glider, Norman turns Midtown skybridges into a flying gauntlet of emerald plasma and pumpkin bombs.',
    bossProfile: {
      attackPattern: 'Glider sweeps tossing arcing Pumpkin Bombs across 1–2 lanes.',
      projectileLabel: 'PUMPKIN BOMB',
      tagline: 'Midtown burns tonight!',
      maxHp: 120,
      flurryTarget: 10,
      phases: 2,
      issueNumber: 2,
    },
  },
  the_spot: {
    id: 'the_spot',
    name: 'The Spot',
    shortName: 'Spot',
    title: 'Abyssal Walker',
    team: 'villain',
    traversalStyle: 'portal',
    modelUrl: './models/the_spot.glb',
    accentColor: '#ffffff',
    secondaryColor: '#161124',
    webColor: '#7d4dff',
    portraitAccent: '#9d6dff',
    comicTag: 'ANOMALY BOSS',
    baseMultiplier: 1.65,
    perk: {
      type: 'portal_dash',
      label: 'Dimensional Slip',
      description: 'Increases free-fall portal ring bonus and grants longer dodge invulnerability.',
      value: 0.25,
      perLevel: 0.05,
    },
    unlock: {
      method: 'defeat_boss',
      bossId: 'the_spot',
      issueNumber: 4,
      hint: 'Defeat The Spot in Issue #4.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 100,
    upgradeVialGrowth: 1.45,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'A living fracture in the multiverse, The Spot drops void portals ahead of your stride and leaps straight between rooftops with eerie speed.',
    bossProfile: {
      attackPattern: 'Opens void portals that fire displaced energy orbs and swap lanes.',
      projectileLabel: 'VOID ORB',
      tagline: 'I am going to crease your skyline!',
      maxHp: 160,
      flurryTarget: 12,
      phases: 2,
      issueNumber: 4,
    },
  },
  doc_ock: {
    id: 'doc_ock',
    name: 'Doc Ock',
    shortName: 'Ock',
    title: 'Storm Architect',
    team: 'villain',
    traversalStyle: 'tentacle',
    modelUrl: './models/doc_ock.glb',
    accentColor: '#ffae00',
    secondaryColor: '#1e6e50',
    webColor: '#ffcf48',
    portraitAccent: '#ffae00',
    comicTag: 'MASTERMIND',
    baseMultiplier: 1.8,
    perk: {
      type: 'score_boost',
      label: 'Calculated Surge',
      description: 'Amplifies base combo multiplier with every clean consecutive dodge.',
      value: 0.2,
      perLevel: 0.05,
    },
    unlock: {
      method: 'defeat_boss',
      bossId: 'doc_ock',
      issueNumber: 6,
      hint: 'Defeat Doc Ock in Issue #6.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 115,
    upgradeVialGrowth: 1.46,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Four heavy titanium tentacles vault Doc Ock across rain-lashed Times Square girders, slamming steel arcs right through neon storm clouds.',
    bossProfile: {
      attackPattern: 'Alternates sweeping overhead tentacles with twin-lane ground slams.',
      projectileLabel: 'CLAW SLAM',
      tagline: 'The power of precision!',
      maxHp: 210,
      flurryTarget: 14,
      phases: 3,
      issueNumber: 6,
    },
  },
  spiderman_2099: {
    id: 'spiderman_2099',
    name: 'Spider-Man 2099',
    shortName: 'Miguel',
    title: 'Canon Enforcer',
    team: 'villain',
    traversalStyle: 'laser_web',
    modelUrl: './models/spiderman_2099.glb',
    accentColor: '#ff2b4a',
    secondaryColor: '#1c5bff',
    webColor: '#ff2b4a',
    portraitAccent: '#ff2b4a',
    comicTag: 'EARTH-928',
    baseMultiplier: 2.0,
    perk: {
      type: 'speed_multiplier',
      label: 'Canon Acceleration',
      description: 'Converts top running speed directly into huge extra score multiplier.',
      value: 0.35,
      perLevel: 0.07,
    },
    unlock: {
      method: 'defeat_boss',
      bossId: 'spiderman_2099',
      issueNumber: 8,
      hint: 'Defeat Spider-Man 2099 in Issue #8.',
    },
    maxLevel: MAX_CHARACTER_LEVEL,
    baseUpgradeVials: 135,
    upgradeVialGrowth: 1.48,
    isoMilestoneLevels: ISO_MILESTONE_LEVELS,
    bio: 'Miguel O’Hara hunts anomalies across Nueva York 2099 using crimson laser-webs, talon strikes, and blistering kinetic speed.',
    bossProfile: {
      attackPattern: 'Weaves crimson laser-web walls and lunging talon dives during dimension hops.',
      projectileLabel: 'LASER WEB',
      tagline: 'You are breaking the canon!',
      maxHp: 280,
      flurryTarget: 16,
      phases: 3,
      issueNumber: 8,
    },
  },
};

export const CHARACTER_LIST: readonly CharacterDef[] = [
  CHARACTERS.miles_morales,
  CHARACTERS['spider-gwen'],
  CHARACTERS.indian_spiderman,
  CHARACTERS.spiderman_noir,
  CHARACTERS.iron_spider,
  CHARACTERS.green_goblin,
  CHARACTERS.the_spot,
  CHARACTERS.doc_ock,
  CHARACTERS.spiderman_2099,
];

export const HERO_IDS: readonly CharacterId[] = CHARACTER_LIST.filter(
  (c) => c.team === 'hero',
).map((c) => c.id);

export const VILLAIN_IDS: readonly CharacterId[] = CHARACTER_LIST.filter(
  (c) => c.team === 'villain',
).map((c) => c.id);

export function getCharacterDef(id: CharacterId): CharacterDef {
  return CHARACTERS[id];
}

export function getCharacterUpgradeCost(
  id: CharacterId,
  currentLevel: number,
): { vials: number; iso8: number } {
  const def = CHARACTERS[id];
  if (currentLevel >= def.maxLevel) {
    return { vials: 0, iso8: 0 };
  }
  const nextLevel = currentLevel + 1;
  const vials = Math.round(
    (def.baseUpgradeVials * Math.pow(def.upgradeVialGrowth, currentLevel - 1)) / 5,
  ) * 5;
  const iso8 = def.isoMilestoneLevels.includes(nextLevel)
    ? nextLevel === 10
      ? 5
      : nextLevel === 8
        ? 3
        : 1
    : 0;
  return { vials, iso8 };
}
