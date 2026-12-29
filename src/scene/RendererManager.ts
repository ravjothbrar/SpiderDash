import * as THREE from 'three';
import type { DimensionId, DimensionWeather, GraphicsQuality } from '../types/game';
import { getDimensionPalette } from '../data/issues';

/** Camera rig presets matching gameplay modes and cinematic moments. */
export type CameraMode =
  | 'title'
  | 'rooftop'
  | 'web_swing'
  | 'wall_crawl'
  | 'free_fall'
  | 'boss_intro'
  | 'boss_flurry'
  | 'tag_in';

/** Accepts contract GraphicsQuality plus 'balanced' alias. */
export type QualitySetting = GraphicsQuality | 'balanced';

/** Minimal 3D vector shape accepted by camera helpers. */
export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Per-frame inputs driving the adaptive desktop/mobile chase camera. */
export interface CameraFrameInput {
  mode: CameraMode;
  playerPos: Vec3Like;
  /** Normalized horizontal lane offset (-1 left .. +1 right). */
  playerLaneNorm?: number;
  /** Height of player above the active rooftop deck in meters. */
  playerAirborneHeight?: number;
  /** Normalized run speed (0..1) for subtle FOV expansion. */
  speedRatio?: number;
  /** Optional boss world position for framing intro and flurry shots. */
  bossPos?: Vec3Like | null;
  /** Forward world sign (-1 standard Three.js chase down -Z, +1 for +Z). */
  forwardSign?: -1 | 1;
  elapsedSec?: number;
  /** Immediately snap camera without exponential smoothing. */
  snap?: boolean;
}

/** Sunlit comic visual tuning derived from each DimensionPalette. */
export interface DimensionVisualProfile {
  id: DimensionId;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  skyBottom: string;
  sunDiskColor: string;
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
  rimIntensity: number;
  deckBase: string;
  deckAlt: string;
  parapetColor: string;
  buildingColors: readonly string[];
  windowLit: string;
  windowDark: string;
  accentColor: string;
  secondaryAccent: string;
  neonColors: readonly string[];
  inkColor: string;
  exposure: number;
  weather: DimensionWeather;
}

/**
 * Art-directed sunlit comic profiles for all 7 dimensions.
 * Ensures Spider-Man Unlimited visual vibrancy while keeping characters crisp and never darkened.
 */
export const DIMENSION_VISUALS: Record<DimensionId, DimensionVisualProfile> = {
  brooklyn_sunset: {
    id: 'brooklyn_sunset',
    skyTop: '#2a4c8c',
    skyMid: '#d97868',
    skyHorizon: '#ffb870',
    skyBottom: '#ffe6ad',
    sunDiskColor: '#fff2c2',
    fogColor: '#e8a87e',
    fogNear: 75,
    fogFar: 255,
    sunColor: '#ffe0a8',
    sunIntensity: 2.35,
    sunDirection: [-0.48, 0.44, -0.76],
    hemiSkyColor: '#9fd0ff',
    hemiGroundColor: '#8d6c58',
    hemiIntensity: 1.25,
    ambientColor: '#ffffff',
    ambientIntensity: 0.34,
    rimColor: '#ffaa55',
    rimIntensity: 0.95,
    deckBase: '#c7b8a3',
    deckAlt: '#b0a291',
    parapetColor: '#948678',
    buildingColors: ['#b56c54', '#c9936d', '#9e5d4b', '#8798ad'],
    windowLit: '#ffe7a6',
    windowDark: '#3f536e',
    accentColor: '#ff2e54',
    secondaryAccent: '#ffb84d',
    neonColors: ['#ff3b6b', '#ffbc42', '#33e6ff'],
    inkColor: '#14111c',
    exposure: 1.07,
    weather: 'sunset_dust',
  },
  midtown_skybridges: {
    id: 'midtown_skybridges',
    skyTop: '#2466b8',
    skyMid: '#68a4e3',
    skyHorizon: '#cbe5fa',
    skyBottom: '#ffe4c4',
    sunDiskColor: '#fffbe0',
    fogColor: '#a6cceb',
    fogNear: 82,
    fogFar: 270,
    sunColor: '#fff1d1',
    sunIntensity: 2.45,
    sunDirection: [0.46, 0.56, -0.68],
    hemiSkyColor: '#a8d8ff',
    hemiGroundColor: '#6f7f94',
    hemiIntensity: 1.3,
    ambientColor: '#f7faff',
    ambientIntensity: 0.36,
    rimColor: '#c9ecff',
    rimIntensity: 0.9,
    deckBase: '#b8bec4',
    deckAlt: '#9aa4ae',
    parapetColor: '#7b8591',
    buildingColors: ['#7da5c9', '#99b8d4', '#8e847b', '#698db0'],
    windowLit: '#e6f7ff',
    windowDark: '#2f5278',
    accentColor: '#59ff38',
    secondaryAccent: '#ff9233',
    neonColors: ['#59ff38', '#ff9233', '#38d9ff'],
    inkColor: '#101420',
    exposure: 1.06,
    weather: 'clear',
  },
  earth65_watercolor: {
    id: 'earth65_watercolor',
    skyTop: '#6b4cb5',
    skyMid: '#eb80be',
    skyHorizon: '#94f2ff',
    skyBottom: '#fff0f7',
    sunDiskColor: '#fff8fc',
    fogColor: '#dfaae0',
    fogNear: 68,
    fogFar: 240,
    sunColor: '#fff4fa',
    sunIntensity: 2.25,
    sunDirection: [-0.35, 0.55, -0.75],
    hemiSkyColor: '#ffbae6',
    hemiGroundColor: '#6cb8d4',
    hemiIntensity: 1.38,
    ambientColor: '#fff5fb',
    ambientIntensity: 0.4,
    rimColor: '#5df5ff',
    rimIntensity: 1.0,
    deckBase: '#c9bed9',
    deckAlt: '#a8c6de',
    parapetColor: '#9c83b3',
    buildingColors: ['#e089bd', '#72cce3', '#a186d9', '#f2b8a0'],
    windowLit: '#c9fdff',
    windowDark: '#4f3a75',
    accentColor: '#ff4fae',
    secondaryAccent: '#48f0ff',
    neonColors: ['#ff4fae', '#48f0ff', '#fff078'],
    inkColor: '#1b1130',
    exposure: 1.08,
    weather: 'petals',
  },
  mumbattan_festival: {
    id: 'mumbattan_festival',
    skyTop: '#24638c',
    skyMid: '#ff9640',
    skyHorizon: '#ffd966',
    skyBottom: '#fff2b8',
    sunDiskColor: '#fff7c4',
    fogColor: '#e8b366',
    fogNear: 74,
    fogFar: 250,
    sunColor: '#ffe79e',
    sunIntensity: 2.45,
    sunDirection: [0.32, 0.5, -0.8],
    hemiSkyColor: '#ffbe73',
    hemiGroundColor: '#2d7d8a',
    hemiIntensity: 1.3,
    ambientColor: '#fff8eb',
    ambientIntensity: 0.35,
    rimColor: '#2eeeff',
    rimIntensity: 0.95,
    deckBase: '#cfb597',
    deckAlt: '#b39578',
    parapetColor: '#b86e3b',
    buildingColors: ['#d98841', '#2f969e', '#c95e55', '#e3b254'],
    windowLit: '#ffef99',
    windowDark: '#2a4d5c',
    accentColor: '#00d9ff',
    secondaryAccent: '#ff8b1a',
    neonColors: ['#ff9d1c', '#00e5ff', '#ff3ea5'],
    inkColor: '#1a111a',
    exposure: 1.07,
    weather: 'petals',
  },
  oscorp_reactor: {
    id: 'oscorp_reactor',
    skyTop: '#0f2f3d',
    skyMid: '#1f5e68',
    skyHorizon: '#3cc2a5',
    skyBottom: '#8af0cd',
    sunDiskColor: '#c9fff0',
    fogColor: '#277a78',
    fogNear: 64,
    fogFar: 225,
    sunColor: '#dcfff5',
    sunIntensity: 2.2,
    sunDirection: [0.1, 0.62, -0.78],
    hemiSkyColor: '#7ae8d5',
    hemiGroundColor: '#2d404d',
    hemiIntensity: 1.28,
    ambientColor: '#e8fffb',
    ambientIntensity: 0.38,
    rimColor: '#3affb4',
    rimIntensity: 1.05,
    deckBase: '#637882',
    deckAlt: '#4f626c',
    parapetColor: '#3c4d57',
    buildingColors: ['#3b515c', '#4a6570', '#314652', '#4c706b'],
    windowLit: '#6bffd1',
    windowDark: '#162830',
    accentColor: '#26b4ff',
    secondaryAccent: '#38ff9e',
    neonColors: ['#26b4ff', '#38ff9e', '#ff3a5c'],
    inkColor: '#091217',
    exposure: 1.08,
    weather: 'sparks',
  },
  times_square_storm: {
    id: 'times_square_storm',
    skyTop: '#161b3d',
    skyMid: '#2f356e',
    skyHorizon: '#6753a6',
    skyBottom: '#a675cc',
    sunDiskColor: '#d9ecff',
    fogColor: '#3b3873',
    fogNear: 62,
    fogFar: 220,
    sunColor: '#dcebff',
    sunIntensity: 2.1,
    sunDirection: [-0.4, 0.56, -0.72],
    hemiSkyColor: '#91adff',
    hemiGroundColor: '#3a2b54',
    hemiIntensity: 1.22,
    ambientColor: '#eef2ff',
    ambientIntensity: 0.42,
    rimColor: '#ffbe33',
    rimIntensity: 1.08,
    deckBase: '#5c6278',
    deckAlt: '#484e63',
    parapetColor: '#363b4f',
    buildingColors: ['#383e61', '#464d75', '#2f3352', '#523d73'],
    windowLit: '#fff08a',
    windowDark: '#191d33',
    accentColor: '#ffae00',
    secondaryAccent: '#ff3668',
    neonColors: ['#ffae00', '#00e5ff', '#ff2d78', '#66ff44'],
    inkColor: '#090a14',
    exposure: 1.1,
    weather: 'rain',
  },
  nueva_york_2099: {
    id: 'nueva_york_2099',
    skyTop: '#121442',
    skyMid: '#2c3b85',
    skyHorizon: '#ff4261',
    skyBottom: '#ffaa78',
    sunDiskColor: '#ffd4c7',
    fogColor: '#42367d',
    fogNear: 68,
    fogFar: 245,
    sunColor: '#ffe8ed',
    sunIntensity: 2.25,
    sunDirection: [0.36, 0.42, -0.83],
    hemiSkyColor: '#75a8ff',
    hemiGroundColor: '#5c264a',
    hemiIntensity: 1.28,
    ambientColor: '#f2f0ff',
    ambientIntensity: 0.4,
    rimColor: '#ff3355',
    rimIntensity: 1.08,
    deckBase: '#505b85',
    deckAlt: '#3b466e',
    parapetColor: '#2d3559',
    buildingColors: ['#313f73', '#41528c', '#3d2d6b', '#4d65a3'],
    windowLit: '#70e0ff',
    windowDark: '#151c40',
    accentColor: '#ff2b4a',
    secondaryAccent: '#1f70ff',
    neonColors: ['#ff2b4a', '#1f70ff', '#00f0ff'],
    inkColor: '#090a1c',
    exposure: 1.09,
    weather: 'data_streams',
  },
};

function isHighQuality(q: QualitySetting): boolean {
  return q === 'high';
}

function makeFallbackVisual(id: DimensionId): DimensionVisualProfile {
  if (id in DIMENSION_VISUALS) {
    return DIMENSION_VISUALS[id];
  }
  const p = getDimensionPalette(id);
  return {
    id: p.id,
    skyTop: p.skyTop,
    skyMid: p.skyMid,
    skyHorizon: p.skyHorizon,
    skyBottom: p.skyBottom,
    sunDiskColor: p.sunColor,
    fogColor: p.fogColor,
    fogNear: p.fogNear,
    fogFar: p.fogFar,
    sunColor: p.sunColor,
    sunIntensity: p.sunIntensity,
    sunDirection: p.sunDirection,
    hemiSkyColor: p.hemiSkyColor,
    hemiGroundColor: p.hemiGroundColor,
    hemiIntensity: p.hemiIntensity,
    ambientColor: p.ambientColor,
    ambientIntensity: p.ambientIntensity,
    rimColor: p.rimColor,
    rimIntensity: 0.9,
    deckBase: p.deckColor,
    deckAlt: p.deckEdgeColor,
    parapetColor: p.deckColor,
    buildingColors: p.buildingColors,
    windowLit: p.windowGlowColor,
    windowDark: '#263042',
    accentColor: p.accentColor,
    secondaryAccent: p.secondaryAccent,
    neonColors: p.neonColors,
    inkColor: p.comicInkColor,
    exposure: 1.06,
    weather: p.weather,
  };
}

/**
 * Manages WebGL2 rendering, studio+sunlit PMREM environment lighting,
 * smooth dimension lighting transitions, adaptive desktop/mobile camera rig,
 * and micro screen-shake.
 */
export class RendererManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly maxAnisotropy: number;

  private readonly canvas: HTMLCanvasElement;
  private quality: QualitySetting;
  private screenShakeEnabled = true;

  private readonly pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly sunTarget: THREE.Object3D;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly fog: THREE.Fog;

  private targetDimension: DimensionId = 'brooklyn_sunset';
  private targetVisual: DimensionVisualProfile = DIMENSION_VISUALS.brooklyn_sunset;
  private currentExposure = 1.06;

  private readonly curFogColor = new THREE.Color();
  private readonly targetFogColor = new THREE.Color();
  private readonly curSunColor = new THREE.Color();
  private readonly targetSunColor = new THREE.Color();
  private readonly curHemiSky = new THREE.Color();
  private readonly targetHemiSky = new THREE.Color();
  private readonly curHemiGround = new THREE.Color();
  private readonly targetHemiGround = new THREE.Color();
  private readonly curRimColor = new THREE.Color();
  private readonly targetRimColor = new THREE.Color();
  private readonly curAmbientColor = new THREE.Color();
  private readonly targetAmbientColor = new THREE.Color();
  private readonly curSunDir = new THREE.Vector3();
  private readonly targetSunDir = new THREE.Vector3();

  private readonly desiredCamPos = new THREE.Vector3(0, 4.4, 8.2);
  private readonly currentCamPos = new THREE.Vector3(0, 4.4, 8.2);
  private readonly desiredLookAt = new THREE.Vector3(0, 1.8, -10);
  private readonly currentLookAt = new THREE.Vector3(0, 1.8, -10);
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpBoss = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  private currentFov = 54;
  private currentRoll = 0;
  private currentAspect = 16 / 9;
  private shakeIntensity = 0;
  private shakeTimeLeft = 0;
  private shakeDuration = 0.001;
  private shakePhase = 0;
  private initializedCamera = false;

  constructor(
    canvas: HTMLCanvasElement,
    options?: {
      quality?: QualitySetting;
      dimension?: DimensionId;
      width?: number;
      height?: number;
    },
  ) {
    this.canvas = canvas;
    this.quality = options?.quality ?? 'high';
    this.targetDimension = options?.dimension ?? 'brooklyn_sunset';
    this.targetVisual = makeFallbackVisual(this.targetDimension);

    const context = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      preserveDrawingBuffer: false,
    });

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context: context ?? undefined,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.targetVisual.exposure;
    this.renderer.shadowMap.enabled = isHighQuality(this.quality);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    this.scene = new THREE.Scene();
    this.fog = new THREE.Fog(
      this.targetVisual.fogColor,
      this.targetVisual.fogNear,
      this.targetVisual.fogFar,
    );
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(this.targetVisual.skyHorizon);

    this.camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.25, 420);
    this.scene.add(this.camera);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.buildEnvironmentMap();

    // Balanced bright lighting rig so V2 character textures pop cleanly.
    this.ambientLight = new THREE.AmbientLight(
      this.targetVisual.ambientColor,
      this.targetVisual.ambientIntensity,
    );
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(
      this.targetVisual.hemiSkyColor,
      this.targetVisual.hemiGroundColor,
      this.targetVisual.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      this.targetVisual.sunColor,
      this.targetVisual.sunIntensity,
    );
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sunLight.target = this.sunTarget;
    this.sunLight.castShadow = isHighQuality(this.quality);
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 95;
    this.sunLight.shadow.camera.left = -22;
    this.sunLight.shadow.camera.right = 22;
    this.sunLight.shadow.camera.top = 24;
    this.sunLight.shadow.camera.bottom = -20;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(
      this.targetVisual.rimColor,
      this.targetVisual.rimIntensity,
    );
    this.rimLight.position.set(10, 12, -20);
    this.scene.add(this.rimLight);

    // Gentle camera-side neutral fill keeps suit backs crisp & saturated.
    this.fillLight = new THREE.DirectionalLight('#f4f7ff', 0.68);
    this.fillLight.position.set(-4, 6, 18);
    this.scene.add(this.fillLight);

    this.setDimension(this.targetDimension, true);
    this.resize(options?.width, options?.height);
  }

  /** Builds a bright studio+sky procedural PMREM environment so PBR models shine cleanly. */
  private buildEnvironmentMap(): void {
    const envScene = new THREE.Scene();

    // Soft gradient sky sphere inside env studio.
    const envGeo = new THREE.SphereGeometry(20, 24, 16);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: new THREE.Color('#78b7ff') },
        uMid: { value: new THREE.Color('#fff5eb') },
        uBottom: { value: new THREE.Color('#667080') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uBottom;
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 col = y >= 0.0
            ? mix(uMid, uTop, smoothstep(0.0, 0.85, y))
            : mix(uMid, uBottom, smoothstep(0.0, -0.7, y));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(envGeo, envMat));

    const panelGeo = new THREE.PlaneGeometry(8, 5);
    const makePanel = (
      hex: string,
      intensity: number,
      pos: [number, number, number],
      look: [number, number, number],
    ) => {
      const m = new THREE.MeshBasicMaterial({
        color: new THREE.Color(hex).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(panelGeo, m);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.lookAt(look[0], look[1], look[2]);
      envScene.add(mesh);
      return m;
    };

    const mats = [
      makePanel('#ffffff', 2.4, [0, 11, 2], [0, 0, 0]),
      makePanel('#fff0d1', 2.0, [-9, 6, 7], [0, 0, 0]),
      makePanel('#c2e5ff', 1.8, [10, 5, -6], [0, 0, 0]),
      makePanel('#ffe8f0', 1.1, [0, -7, 0], [0, 0, 0]),
    ];

    this.envRenderTarget = this.pmremGenerator.fromScene(envScene, 0.035);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.88;

    envGeo.dispose();
    envMat.dispose();
    panelGeo.dispose();
    for (const m of mats) m.dispose();
  }

  /** Gets the currently targeted dimension visual profile. */
  getCurrentVisuals(): DimensionVisualProfile {
    return this.targetVisual;
  }

  /** Gets the currently active dimension id. */
  getDimension(): DimensionId {
    return this.targetDimension;
  }

  /** Updates graphics quality (DPR cap and soft shadows). */
  setQuality(quality: QualitySetting): void {
    this.quality = quality;
    const high = isHighQuality(quality);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(dpr, high ? 2 : 1.5));
    this.renderer.shadowMap.enabled = high;
    this.sunLight.castShadow = high;
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Enables or disables micro screen-shake. */
  setScreenShakeEnabled(enabled: boolean): void {
    this.screenShakeEnabled = enabled;
    if (!enabled) {
      this.shakeIntensity = 0;
      this.shakeTimeLeft = 0;
    }
  }

  /** Triggers a brief comic impact screen-shake impulse. */
  addShake(intensity: number, durationSec = 0.22): void {
    if (!this.screenShakeEnabled) return;
    if (intensity >= this.shakeIntensity || this.shakeTimeLeft <= 0) {
      this.shakeIntensity = Math.min(0.65, Math.max(this.shakeIntensity * 0.5, intensity));
      this.shakeDuration = Math.max(0.05, durationSec);
      this.shakeTimeLeft = this.shakeDuration;
    }
  }

  /** Resizes renderer and camera aspect cleanly for desktop and portrait mobile. */
  resize(explicitWidth?: number, explicitHeight?: number): { width: number; height: number } {
    const parent = this.canvas.parentElement;
    const rawW = explicitWidth ?? parent?.clientWidth ?? this.canvas.clientWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const rawH = explicitHeight ?? parent?.clientHeight ?? this.canvas.clientHeight ?? (typeof window !== 'undefined' ? window.innerHeight : 720);
    const width = Math.max(1, Math.floor(rawW));
    const height = Math.max(1, Math.floor(rawH));

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(dpr, isHighQuality(this.quality) ? 2 : 1.5));
    this.renderer.setSize(width, height, false);

    this.currentAspect = width / height;
    this.camera.aspect = this.currentAspect;
    this.camera.updateProjectionMatrix();
    return { width, height };
  }

  /** Sets target dimension lighting/fog palette (optionally snapping instantly). */
  setDimension(id: DimensionId, instant = false): void {
    this.targetDimension = id;
    const v = makeFallbackVisual(id);
    this.targetVisual = v;

    this.targetFogColor.set(v.fogColor);
    this.targetSunColor.set(v.sunColor);
    this.targetHemiSky.set(v.hemiSkyColor);
    this.targetHemiGround.set(v.hemiGroundColor);
    this.targetRimColor.set(v.rimColor);
    this.targetAmbientColor.set(v.ambientColor);
    this.targetSunDir.set(v.sunDirection[0], v.sunDirection[1], v.sunDirection[2]).normalize();

    if (instant) {
      this.curFogColor.copy(this.targetFogColor);
      this.curSunColor.copy(this.targetSunColor);
      this.curHemiSky.copy(this.targetHemiSky);
      this.curHemiGround.copy(this.targetHemiGround);
      this.curRimColor.copy(this.targetRimColor);
      this.curAmbientColor.copy(this.targetAmbientColor);
      this.curSunDir.copy(this.targetSunDir);
      this.currentExposure = v.exposure;
      this.fog.near = v.fogNear;
      this.fog.far = v.fogFar;
      this.applyLighting();
    }
  }

  /** Smoothly lerps lighting, fog, and tone-mapping exposure toward target dimension. */
  updateDimensionLerp(dt: number, anchorPos?: Vec3Like): void {
    const t = 1 - Math.exp(-Math.min(dt, 0.1) * 3.5);
    const v = this.targetVisual;

    this.curFogColor.lerp(this.targetFogColor, t);
    this.curSunColor.lerp(this.targetSunColor, t);
    this.curHemiSky.lerp(this.targetHemiSky, t);
    this.curHemiGround.lerp(this.targetHemiGround, t);
    this.curRimColor.lerp(this.targetRimColor, t);
    this.curAmbientColor.lerp(this.targetAmbientColor, t);
    this.curSunDir.lerp(this.targetSunDir, t).normalize();

    this.fog.near += (v.fogNear - this.fog.near) * t;
    this.fog.far += (v.fogFar - this.fog.far) * t;
    this.currentExposure += (v.exposure - this.currentExposure) * t;

    this.sunLight.intensity += (v.sunIntensity - this.sunLight.intensity) * t;
    this.hemiLight.intensity += (v.hemiIntensity - this.hemiLight.intensity) * t;
    this.ambientLight.intensity += (v.ambientIntensity - this.ambientLight.intensity) * t;
    this.rimLight.intensity += (v.rimIntensity - this.rimLight.intensity) * t;

    this.applyLighting(anchorPos);
  }

  private applyLighting(anchorPos?: Vec3Like): void {
    this.fog.color.copy(this.curFogColor);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this.curFogColor);
    }
    this.sunLight.color.copy(this.curSunColor);
    this.hemiLight.color.copy(this.curHemiSky);
    this.hemiLight.groundColor.copy(this.curHemiGround);
    this.rimLight.color.copy(this.curRimColor);
    this.ambientLight.color.copy(this.curAmbientColor);
    this.renderer.toneMappingExposure = this.currentExposure;

    const ax = anchorPos?.x ?? 0;
    const ay = anchorPos?.y ?? 0;
    const az = anchorPos?.z ?? 0;

    // Position sun relative to player so shadow map frustum stays ultra-crisp.
    this.sunTarget.position.set(ax, ay, az - 8);
    this.sunLight.position.set(
      ax - this.curSunDir.x * 36,
      ay + Math.max(14, this.curSunDir.y * 42),
      az - 8 - this.curSunDir.z * 36,
    );
    this.rimLight.position.set(ax + 12, ay + 12, az - 22);
    this.fillLight.position.set(ax - 5, ay + 7, az + 16);
  }

  /** Computes responsive FOV and framing offsets across desktop landscape and mobile portrait. */
  private getPortraitBlend(): number {
    if (this.currentAspect >= 1.2) return 0;
    if (this.currentAspect <= 0.65) return 1;
    return (1.2 - this.currentAspect) / (1.2 - 0.65);
  }

  /** Updates the chase/cinematic camera smoothly with lane dodge bank, mode framing, and shake. */
  updateCamera(dt: number, input: CameraFrameInput): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    const fSign = input.forwardSign ?? -1;
    const portrait = this.getPortraitBlend();
    const laneNorm = input.playerLaneNorm ?? 0;
    const airH = Math.max(0, input.playerAirborneHeight ?? 0);
    const speedRatio = Math.max(0, Math.min(1, input.speedRatio ?? 0));
    const px = input.playerPos.x;
    const py = input.playerPos.y;
    const pz = input.playerPos.z;
    const t = input.elapsedSec ?? 0;

    // Adaptive base FOV: 54° desktop landscape -> 68° mobile portrait with minimal speed warp.
    let targetFov = THREE.MathUtils.lerp(54, 68, portrait) + speedRatio * 1.5;
    let targetRoll = 0;
    let smoothPosRate = 8.5;
    let smoothLookRate = 11.0;

    switch (input.mode) {
      case 'title': {
        const orbit = Math.sin(t * 0.35) * 0.25;
        this.desiredCamPos.set(
          px + Math.sin(orbit) * 3.8 + THREE.MathUtils.lerp(0.55, 0.0, portrait),
          py + 1.95 + portrait * 0.25,
          pz - fSign * (4.15 + portrait * 0.85),
        );
        this.desiredLookAt.set(
          px + THREE.MathUtils.lerp(0.25, 0.0, portrait),
          py + 1.05,
          pz,
        );
        targetFov = THREE.MathUtils.lerp(42, 48, portrait);
        smoothPosRate = 5.0;
        smoothLookRate = 6.0;
        break;
      }
      case 'web_swing': {
        const sideOffset = THREE.MathUtils.lerp(4.0, 2.6, portrait);
        const backDist = THREE.MathUtils.lerp(7.2, 9.2, portrait);
        const heightOff = THREE.MathUtils.lerp(1.4, 2.2, portrait);
        this.desiredCamPos.set(
          px * 0.55 + sideOffset,
          py + heightOff + airH * 0.08,
          pz - fSign * backDist,
        );
        this.desiredLookAt.set(
          px * 0.45 - 0.65,
          py + 1.15,
          pz + fSign * 14.5,
        );
        targetFov = THREE.MathUtils.lerp(60, 70, portrait);
        targetRoll = -0.055 - laneNorm * 0.04;
        smoothPosRate = 6.2;
        smoothLookRate = 8.8;
        break;
      }
      case 'wall_crawl': {
        const backDist = THREE.MathUtils.lerp(7.4, 9.4, portrait);
        const heightOff = THREE.MathUtils.lerp(5.2, 6.2, portrait);
        this.desiredCamPos.set(
          px * 0.68,
          py + heightOff,
          pz - fSign * backDist,
        );
        this.desiredLookAt.set(
          px * 0.48,
          py + 0.55,
          pz + fSign * 14.5,
        );
        targetFov = THREE.MathUtils.lerp(58, 70, portrait) + speedRatio * 1.5;
        targetRoll = -laneNorm * 0.032;
        smoothPosRate = 7.5;
        smoothLookRate = 9.0;
        break;
      }
      case 'free_fall': {
        const backDist = THREE.MathUtils.lerp(3.9, 4.9, portrait);
        this.desiredCamPos.set(
          px * 0.72,
          py + THREE.MathUtils.lerp(7.6, 9.2, portrait),
          pz - fSign * backDist,
        );
        this.desiredLookAt.set(
          px * 0.55,
          py - 6.5,
          pz + fSign * 10.5,
        );
        targetFov = THREE.MathUtils.lerp(64, 74, portrait);
        targetRoll = -laneNorm * 0.065;
        smoothPosRate = 7.5;
        smoothLookRate = 9.5;
        break;
      }
      case 'boss_intro': {
        if (input.bossPos) {
          this.tmpBoss.set(input.bossPos.x, input.bossPos.y, input.bossPos.z);
          this.desiredCamPos.set(
            px + THREE.MathUtils.lerp(3.8, 2.5, portrait),
            py + 2.4 + portrait * 0.5,
            pz - fSign * (5.2 + portrait * 1.4),
          );
          this.desiredLookAt.set(
            (px + this.tmpBoss.x) * 0.5,
            Math.max(py + 1.3, this.tmpBoss.y + 1.1),
            (pz + this.tmpBoss.z) * 0.55,
          );
        } else {
          this.desiredCamPos.set(px + 2.8, py + 2.3, pz - fSign * 5.5);
          this.desiredLookAt.set(px, py + 1.5, pz + fSign * 10);
        }
        targetFov = THREE.MathUtils.lerp(50, 62, portrait);
        targetRoll = -0.04;
        smoothPosRate = 5.5;
        smoothLookRate = 7.5;
        break;
      }
      case 'boss_flurry': {
        const bx = input.bossPos?.x ?? px;
        const by = input.bossPos?.y ?? py;
        const bz = input.bossPos?.z ?? pz + fSign * 3.0;
        const midX = (px + bx) * 0.5;
        const midY = (py + by) * 0.5 + 1.15;
        const midZ = (pz + bz) * 0.5;
        this.desiredCamPos.set(
          midX + THREE.MathUtils.lerp(3.85, 2.6, portrait) + Math.sin(t * 9.0) * 0.14,
          midY + 0.72 + portrait * 0.5,
          midZ - fSign * (4.35 + portrait * 1.5),
        );
        this.desiredLookAt.set(midX, midY + 0.1, midZ);
        targetFov = THREE.MathUtils.lerp(50, 62, portrait);
        targetRoll = Math.sin(t * 14.0) * 0.035;
        smoothPosRate = 11.0;
        smoothLookRate = 13.0;
        break;
      }
      case 'tag_in': {
        const backDist = THREE.MathUtils.lerp(6.4, 8.2, portrait);
        this.desiredCamPos.set(px + 1.9, py + 3.0, pz - fSign * backDist);
        this.desiredLookAt.set(px, py + 1.35, pz + fSign * 6.0);
        targetFov = THREE.MathUtils.lerp(58, 70, portrait);
        targetRoll = -0.045;
        smoothPosRate = 9.0;
        smoothLookRate = 10.5;
        break;
      }
      case 'rooftop':
      default: {
        // Subway Surfers-style elevated forward-looking POV: anchor to groundY so jumps
        // only lift the camera gently (0.30 * airH) instead of double-counting py + airH!
        const groundY = py - airH;
        const backDist = THREE.MathUtils.lerp(8.1, 10.4, portrait);
        const heightOff = THREE.MathUtils.lerp(5.75, 6.65, portrait);
        const lookOffY = THREE.MathUtils.lerp(0.65, 0.55, portrait);
        const lookForwardZ = 14.5;
        this.desiredCamPos.set(
          px * 0.65,
          groundY + heightOff + airH * 0.30,
          pz - fSign * backDist,
        );
        this.desiredLookAt.set(
          px * 0.42,
          groundY + lookOffY + airH * 0.14,
          pz + fSign * lookForwardZ,
        );
        targetRoll = -laneNorm * 0.024;
        smoothPosRate = 10.0;
        smoothLookRate = 12.5;
        break;
      }
    }

    if (input.snap || !this.initializedCamera) {
      this.currentCamPos.copy(this.desiredCamPos);
      this.currentLookAt.copy(this.desiredLookAt);
      this.currentFov = targetFov;
      this.currentRoll = targetRoll;
      this.initializedCamera = true;
    } else {
      const kPos = 1 - Math.exp(-safeDt * smoothPosRate);
      const kLook = 1 - Math.exp(-safeDt * smoothLookRate);
      const kFov = 1 - Math.exp(-safeDt * 7.0);
      this.currentCamPos.lerp(this.desiredCamPos, kPos);
      this.currentLookAt.lerp(this.desiredLookAt, kLook);
      this.currentFov += (targetFov - this.currentFov) * kFov;
      this.currentRoll += (targetRoll - this.currentRoll) * kFov;
    }

    // Apply decaying comic micro screen-shake offset.
    let sx = 0;
    let sy = 0;
    let sRoll = 0;
    if (this.shakeTimeLeft > 0 && this.screenShakeEnabled) {
      this.shakeTimeLeft = Math.max(0, this.shakeTimeLeft - safeDt);
      this.shakePhase += safeDt * 58.0;
      const env = this.shakeTimeLeft / this.shakeDuration;
      const amp = this.shakeIntensity * env * env;
      sx = Math.sin(this.shakePhase * 1.37) * amp;
      sy = Math.cos(this.shakePhase * 1.91) * amp * 0.85;
      sRoll = Math.sin(this.shakePhase * 1.13) * amp * 0.08;
      if (this.shakeTimeLeft === 0) {
        this.shakeIntensity = 0;
      }
    }

    if (Math.abs(this.camera.fov - this.currentFov) > 0.04) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(
      this.currentCamPos.x + sx,
      this.currentCamPos.y + sy,
      this.currentCamPos.z,
    );
    this.tmpVec.set(
      this.currentLookAt.x + sx * 0.35,
      this.currentLookAt.y + sy * 0.35,
      this.currentLookAt.z,
    );
    this.camera.up.copy(this.tmpUp);
    this.camera.lookAt(this.tmpVec);
    this.camera.rotateZ(this.currentRoll + sRoll);
  }

  /** Renders one frame. */
  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  /** Releases WebGL resources cleanly. */
  dispose(): void {
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.pmremGenerator.dispose();
    this.scene.environment = null;
    this.renderer.dispose();
  }
}
