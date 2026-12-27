import type { CharacterId } from '../types/game';

export type ThemeBillboardSetKey = 'nyc' | 'mumbattan' | 'earth65' | 'ny2099' | 'stark';

export interface CharacterTheme {
  id: CharacterId;
  canvasFilter: string;
  overlayClass: string;
  /** Optional subtle comic corner readout badge shown during gameplay runs. */
  hudTag?: string;
  /** Optional accent color for the HUD readout badge & edge trim. */
  accentHex?: string;
  /** Optional sky/fog color blend applied gently during active runs (omitted for Classic). */
  skyTint?: {
    top: string;
    mid: string;
    horizon: string;
    bottom: string;
    fog: string;
    blend: number;
  };
  /** Optional billboard texture set override. */
  billboardSet?: ThemeBillboardSetKey;
  /** Optional 3D deck, parapet, and facade styling overrides. */
  deckColor?: string;
  parapetColor?: string;
  facadeTint?: string;
  facadeEmissive?: string;
  facadeEmissiveIntensity?: number;
  forceFacadeStyle?: 'neon' | 'watercolor';
  /** Shows the comic Sikh Golden Temple (Harmandir Sahib) skyline landmark. */
  showGoldenTemple?: boolean;
}

export const CHARACTER_THEMES: Record<CharacterId, CharacterTheme> = {
  classic_spiderman: {
    id: 'classic_spiderman',
    canvasFilter: 'none',
    overlayClass: '',
  },
  spiderman_noir: {
    id: 'spiderman_noir',
    canvasFilter: 'grayscale(1) contrast(1.22) brightness(0.95)',
    overlayClass: 'sd-theme-noir',
    hudTag: '1933 // NOIR DETECTIVE REEL',
    accentHex: '#d4d4d8',
    skyTint: {
      top: '#18181b',
      mid: '#3f3f46',
      horizon: '#71717a',
      bottom: '#09090b',
      fog: '#52525b',
      blend: 0.72,
    },
  },
  'spider-gwen': {
    id: 'spider-gwen',
    canvasFilter: 'saturate(1.36) contrast(1.08)',
    overlayClass: 'sd-theme-gwen',
    hudTag: 'EARTH-65 // GWEN PALETTE',
    accentHex: '#ff5cc8',
    skyTint: {
      top: '#141122',
      mid: '#8c4bff',
      horizon: '#ff5cc8',
      bottom: '#ffffff',
      fog: '#e4b8ff',
      blend: 0.72,
    },
    deckColor: '#f5e6ff',
    parapetColor: '#ff48b8',
    facadeTint: '#f0abfc',
    facadeEmissive: '#c026d3',
    facadeEmissiveIntensity: 0.32,
    forceFacadeStyle: 'watercolor',
    billboardSet: 'earth65',
  },
  miles_morales: {
    id: 'miles_morales',
    canvasFilter: 'contrast(1.14) saturate(1.18)',
    overlayClass: 'sd-theme-miles',
    hudTag: 'BROOKLYN // BIO-ELECTRIC MODE',
    accentHex: '#ff2846',
    skyTint: {
      top: '#09090e',
      mid: '#1f0b14',
      horizon: '#d91636',
      bottom: '#0a0a0f',
      fog: '#2d1019',
      blend: 0.58,
    },
  },
  spiderman_2099: {
    id: 'spiderman_2099',
    canvasFilter: 'contrast(1.16) saturate(1.32) hue-rotate(-6deg)',
    overlayClass: 'sd-theme-2099',
    hudTag: 'NEURAL LINK // 2099',
    accentHex: '#00f0ff',
    skyTint: {
      top: '#09102e',
      mid: '#102e6e',
      horizon: '#ff2b55',
      bottom: '#070a1c',
      fog: '#193b75',
      blend: 0.62,
    },
    billboardSet: 'ny2099',
  },
  iron_spider: {
    id: 'iron_spider',
    canvasFilter: 'contrast(1.14) saturate(1.32)',
    overlayClass: 'sd-theme-iron',
    hudTag: 'STARK IND. // MARK L — "TRY NOT TO SCRATCH IT, KID."',
    accentHex: '#38f6ff',
    skyTint: {
      top: '#0b1830',
      mid: '#12466e',
      horizon: '#f5b72f',
      bottom: '#0a1220',
      fog: '#22658a',
      blend: 0.68,
    },
    deckColor: '#162d47',
    parapetColor: '#38f6ff',
    facadeTint: '#6ee7ff',
    facadeEmissive: '#0ea5e9',
    facadeEmissiveIntensity: 0.38,
    forceFacadeStyle: 'neon',
    billboardSet: 'stark',
  },
  indian_spiderman: {
    id: 'indian_spiderman',
    canvasFilter: 'saturate(1.42) brightness(1.06) contrast(1.06)',
    overlayClass: 'sd-theme-india',
    hudTag: 'MUMBATTAN // GOLDEN TEMPLE RUN',
    accentHex: '#ffbe2e',
    skyTint: {
      top: '#0e7490',
      mid: '#f97316',
      horizon: '#fde047',
      bottom: '#155e75',
      fog: '#fdba74',
      blend: 0.48,
    },
    billboardSet: 'mumbattan',
    showGoldenTemple: true,
  },
  green_goblin: {
    id: 'green_goblin',
    canvasFilter: 'saturate(1.25) hue-rotate(8deg)',
    overlayClass: 'sd-theme-goblin',
    hudTag: 'OSCORP // GOBLIN AIRSPACE',
    accentHex: '#46ff56',
    skyTint: {
      top: '#0d2618',
      mid: '#1b5e2e',
      horizon: '#ff7b00',
      bottom: '#0c1c12',
      fog: '#235e34',
      blend: 0.42,
    },
  },
  the_spot: {
    id: 'the_spot',
    canvasFilter: 'contrast(1.32) saturate(0.55) brightness(1.04)',
    overlayClass: 'sd-theme-spot',
    hudTag: 'VOID // SPOT COLLIDER FIELD',
    accentHex: '#f8fafc',
    skyTint: {
      top: '#e2e8f0',
      mid: '#94a3b8',
      horizon: '#f8fafc',
      bottom: '#09090b',
      fog: '#cbd5e1',
      blend: 0.45,
    },
  },
  doc_ock: {
    id: 'doc_ock',
    canvasFilter: 'contrast(1.12) sepia(0.18) saturate(1.22)',
    overlayClass: 'sd-theme-ock',
    hudTag: 'TRITIUM // OCTAVIUS LABS',
    accentHex: '#f59e0b',
    skyTint: {
      top: '#102f36',
      mid: '#1f5a57',
      horizon: '#f59e0b',
      bottom: '#0f1f24',
      fog: '#2b5f5c',
      blend: 0.4,
    },
  },
};

export function getCharacterTheme(id: CharacterId): CharacterTheme {
  return CHARACTER_THEMES[id] ?? CHARACTER_THEMES.classic_spiderman;
}
