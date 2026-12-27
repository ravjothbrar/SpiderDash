import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CharacterId, ClipName } from '../types/game';
import { getCharacterDef } from '../data/characters';
import type { QualitySetting } from './RendererManager';

/** Playback options for character animation clips. */
export interface CharacterPlayOptions {
  /** Override default loop behavior for the clip. */
  loop?: boolean;
  /** Crossfade transition duration in seconds (default 0.11s). */
  fadeSec?: number;
  /** Playback speed multiplier (default 1.0). */
  speed?: number;
  /** Force restart even if the same clip is already active. */
  forceRestart?: boolean;
  /** Optional callback fired when a non-looping clip finishes. */
  onFinish?: () => void;
}

/** Public handle for one rigged playable hero, boss, or Hangar showcase clone. */
export interface CharacterInstance {
  readonly id: CharacterId;
  /** Outer transform root placed in world space. */
  readonly root: THREE.Group;
  /** Inner visual pivot carrying procedural lean/bank tilts. */
  readonly modelRoot: THREE.Group;
  /** True once the real V2 GLB rig has loaded and swapped in. */
  readonly isLoaded: boolean;
  /** Canonical clip names present on the loaded rig (or fallback list). */
  readonly clipNames: string[];
  /** Currently playing clip name. */
  readonly activeClip: ClipName | null;
  playClip(name: ClipName, opts?: CharacterPlayOptions): void;
  setProceduralPose(leanForward: number, bankRoll: number, headYaw?: number, headPitch?: number): void;
  setGauntletsVisible(visible: boolean): void;
  setShieldVisible(visible: boolean, strength?: number): void;
  setSpiderSenseVisible(visible: boolean, intensity?: number, color?: 'yellow' | 'red'): void;
  setOutlineVisible(visible: boolean): void;
  setInvulnerableFlash(active: boolean, ringOpacity?: number): void;
  triggerLandingSquash(): void;
  getBoneWorldPosition(boneName: string, target: THREE.Vector3): boolean;
  update(dt: number, elapsedSec?: number): void;
  dispose(): void;
}

interface CachedCharacterAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  clipMap: Map<string, THREE.AnimationClip>;
}

const LOOPING_CLIPS = new Set<string>([
  'idle',
  'run',
  'web_swing',
  'wall_crawl',
  'free_fall',
  'flurry',
  'boss_hover',
]);

/** Snappy fades for reactive moves, smooth fades for locomotion loops. */
const CLIP_FADE_SEC: Partial<Record<ClipName, number>> = {
  dodge_left: 0.07,
  dodge_right: 0.07,
  air_dodge_left: 0.07,
  air_dodge_right: 0.07,
  slide: 0.07,
  jump: 0.07,
  attack: 0.07,
  run: 0.18,
  web_swing: 0.18,
  idle: 0.18,
  wall_crawl: 0.18,
  free_fall: 0.18,
};

const SQUASH_DURATION_SEC = 0.18;

const BONE_ALIASES: Record<string, string[]> = {
  LeftHand: ['LeftHand', 'mixamorigLeftHand', 'mixamorig:LeftHand', 'hand_l', 'l_hand'],
  RightHand: ['RightHand', 'mixamorigRightHand', 'mixamorig:RightHand', 'hand_r', 'r_hand'],
  Head: ['Head', 'mixamorigHead', 'mixamorig:Head', 'head'],
  Hips: ['Hips', 'mixamorigHips', 'mixamorig:Hips', 'hips', 'pelvis'],
  Spine1: ['Spine1', 'Spine2', 'Spine', 'mixamorigSpine1', 'spine'],
  GliderRoot: ['GliderRoot', 'glider_root'],
};

/**
 * Computes position-welded smooth vertex normals so inverted-hull comic outlines
 * never split open along UV seams or poke into eye sockets.
 */
function buildSmoothNormalAttribute(geometry: THREE.BufferGeometry): THREE.BufferAttribute {
  const posAttr = geometry.getAttribute('position');
  const normAttr = geometry.getAttribute('normal');
  const count = posAttr.count;
  const smooth = new Float32Array(count * 3);

  const buckets = new Map<string, [number, number, number]>();
  const key = (x: number, y: number, z: number): string =>
    `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;

  for (let i = 0; i < count; i++) {
    const k = key(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    const nx = normAttr ? normAttr.getX(i) : 0;
    const ny = normAttr ? normAttr.getY(i) : 1;
    const nz = normAttr ? normAttr.getZ(i) : 0;
    const acc = buckets.get(k);
    if (acc) {
      acc[0] += nx;
      acc[1] += ny;
      acc[2] += nz;
    } else {
      buckets.set(k, [nx, ny, nz]);
    }
  }

  for (let i = 0; i < count; i++) {
    const k = key(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    const acc = buckets.get(k) ?? [0, 1, 0];
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    smooth[i * 3] = acc[0] / len;
    smooth[i * 3 + 1] = acc[1] / len;
    smooth[i * 3 + 2] = acc[2] / len;
  }

  return new THREE.BufferAttribute(smooth, 3);
}

/** Creates a crisp thin comic inverted-hull ShaderMaterial supporting skinned meshes. */
function createOutlineMaterial(thickness = 0.0045): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    transparent: false,
    uniforms: {
      uColor: { value: new THREE.Color('#0c0c12') },
      uThickness: { value: thickness },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec3 aSmoothNormal;
      uniform float uThickness;
      void main() {
        vec3 objectNormal = dot(aSmoothNormal, aSmoothNormal) > 1e-6 ? normalize(aSmoothNormal) : vec3(0.0);
        #include <skinbase_vertex>
        vec3 transformed = position + objectNormal * uThickness;
        #ifdef USE_SKINNING
          vec4 skinVertex = bindMatrix * vec4(transformed, 1.0);
          vec4 skinned = vec4(0.0);
          skinned += boneMatX * skinVertex * skinWeight.x;
          skinned += boneMatY * skinVertex * skinWeight.y;
          skinned += boneMatZ * skinVertex * skinWeight.z;
          skinned += boneMatW * skinVertex * skinWeight.w;
          transformed = (bindMatrixInverse * skinned).xyz;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
}

/**
 * Custom Fresnel + animated geodesic hex-web ShaderMaterial for the iconic
 * Blue Spherical Web-Shield power-up. Keeps the character inside 100% sharp & vivid!
 */
function createWebShieldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 1 },
      uColorInner: { value: new THREE.Color('#12a8ff') },
      uColorRim: { value: new THREE.Color('#96f2ff') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      uniform vec3 uColorInner;
      uniform vec3 uColorRim;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      float hexEdge(vec2 p) {
        p = abs(p);
        float c = dot(p, normalize(vec2(1.0, 1.73205)));
        return max(c, p.x);
      }

      float hexGrid(vec2 uv) {
        vec2 r = vec2(1.0, 1.73205);
        vec2 h = r * 0.5;
        vec2 a = mod(uv, r) - h;
        vec2 b = mod(uv - h, r) - h;
        vec2 gv = length(a) < length(b) ? a : b;
        float d = 0.5 - hexEdge(gv);
        return smoothstep(0.055, 0.012, d);
      }

      void main() {
        float ndotv = clamp(dot(normalize(vNormalW), normalize(vViewDir)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.35);

        // Spherical UV for crisp geodesic spider-web hex lattice.
        float phi = atan(vLocalPos.z, vLocalPos.x);
        float theta = acos(clamp(vLocalPos.y, -1.0, 1.0));
        vec2 suv = vec2(phi * 2.2, theta * 4.4 + uTime * 0.18);
        float webLine = hexGrid(suv);
        float meridian = smoothstep(0.06, 0.015, abs(sin(phi * 6.0)));
        float lattice = max(webLine * 0.85, meridian * 0.35);

        float pulse = 0.84 + 0.16 * sin(uTime * 5.2 + vLocalPos.y * 6.0);
        float alpha = (0.03 + fresnel * 0.72 + lattice * (0.14 + fresnel * 0.42)) * pulse * uStrength;
        vec3 col = mix(uColorInner, uColorRim, clamp(fresnel * 1.15 + lattice * 0.45, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
      }
    `,
  });
}

/** Builds one iconic faceted Spiked White Comic Web-Gauntlet attached to a hand bone. */
function buildSpikedGauntletMesh(side: 'left' | 'right'): THREE.Group {
  const group = new THREE.Group();
  group.name = `WebGauntlet_${side}`;

  const whiteMat = new THREE.MeshStandardMaterial({
    color: '#f2f7ff',
    roughness: 0.25,
    metalness: 0.28,
    emissive: '#38b6ff',
    emissiveIntensity: 0.18,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: '#18b8ff',
    roughness: 0.22,
    metalness: 0.5,
    emissive: '#0e85ff',
    emissiveIntensity: 0.55,
  });
  const inkMat = new THREE.MeshBasicMaterial({
    color: '#0c0c12',
    side: THREE.BackSide,
  });

  // Faceted fist shell.
  const fistGeo = new THREE.OctahedronGeometry(0.165, 1);
  fistGeo.scale(1.05, 1.15, 0.92);
  const fist = new THREE.Mesh(fistGeo, whiteMat);
  const fistOutline = new THREE.Mesh(fistGeo, inkMat);
  fistOutline.scale.setScalar(1.07);
  group.add(fist, fistOutline);

  // Glowing cyan comic cuff band around wrist.
  const cuffGeo = new THREE.CylinderGeometry(0.125, 0.11, 0.095, 8);
  const cuff = new THREE.Mesh(cuffGeo, cuffMat);
  cuff.position.set(0, -0.13, 0);
  const cuffOutline = new THREE.Mesh(cuffGeo, inkMat);
  cuffOutline.position.copy(cuff.position);
  cuffOutline.scale.set(1.08, 1.08, 1.08);
  group.add(cuff, cuffOutline);

  // Faceted radiating comic knuckle & forearm spikes.
  const spikeGeo = new THREE.ConeGeometry(0.048, 0.17, 4);
  const spikePositions: Array<[number, number, number, number, number, number]> = [
    [0.09, 0.06, 0.12, 0.95, 0.0, -0.5],
    [-0.09, 0.06, 0.12, 0.95, 0.0, 0.5],
    [0.0, 0.11, 0.13, 1.08, 0.0, 0.0],
    [0.14, -0.02, 0.0, 0.0, 0.0, -1.45],
    [-0.14, -0.02, 0.0, 0.0, 0.0, 1.45],
    [0.0, -0.08, -0.13, -1.15, 0.0, 0.0],
  ];

  for (const [x, y, z, rx, ry, rz] of spikePositions) {
    const spike = new THREE.Mesh(spikeGeo, whiteMat);
    spike.position.set(x, y, z);
    spike.rotation.set(rx, ry, rz);
    const sOut = new THREE.Mesh(spikeGeo, inkMat);
    sOut.position.copy(spike.position);
    sOut.rotation.copy(spike.rotation);
    sOut.scale.set(1.16, 1.08, 1.16);
    group.add(spike, sOut);
  }

  group.position.set(0, 0.04, 0);
  group.rotation.y = side === 'left' ? 0.12 : -0.12;
  group.visible = false;
  return group;
}

/** Builds crisp comic Spider-Sense zig-zag lightning bolts hovering around Head bone. */
function buildSpiderSenseArcs(): {
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  group.name = 'SpiderSenseArcs';
  const material = new THREE.MeshBasicMaterial({
    color: '#ffe824',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthTest: true,
  });

  const shape = new THREE.Shape();
  shape.moveTo(-0.025, 0);
  shape.lineTo(0.032, 0.11);
  shape.lineTo(-0.012, 0.135);
  shape.lineTo(0.04, 0.25);
  shape.lineTo(-0.042, 0.125);
  shape.lineTo(0.002, 0.105);
  shape.closePath();
  const boltGeo = new THREE.ShapeGeometry(shape);

  const count = 6;
  for (let i = 0; i < count; i++) {
    const ang = -Math.PI * 0.78 + (i / (count - 1)) * (Math.PI * 1.56);
    const bolt = new THREE.Mesh(boltGeo, material);
    bolt.position.set(Math.sin(ang) * 0.34, Math.cos(ang) * 0.26 + 0.14, 0.02);
    bolt.rotation.z = -ang;
    bolt.scale.setScalar(0.95 + (i % 2) * 0.25);
    group.add(bolt);
  }
  group.visible = false;
  return { group, material };
}

interface GliderThrusterRig {
  group: THREE.Group;
  outerPivots: THREE.Group[];
  innerPivots: THREE.Group[];
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
  geometries: THREE.BufferGeometry[];
}

/**
 * Verified rest-space offsets under `green_goblin.glb`'s `GliderRoot` bone.
 * In `green_goblin.glb`, `GliderRoot` sits at char `[-0.0313, 0.4152, -0.1759]`
 * with rest rotation mapping `+X_local -> -X_char`, `+Y_local -> +Z_char` (forward),
 * and `+Z_local -> +Y_char` (up), so rear exhaust points along local `-Y`.
 * Nozzles sit symmetrically on the rear trailing edge under the wing arches at
 * char `x = ±0.42, y = 0.385, z = -0.40`.
 */
const GOBLIN_THRUSTER_LOCAL_OFFSETS: ReadonlyArray<readonly [number, number, number]> = [
  [0.389, -0.224, -0.03], // Left wing trailing edge (char x = -0.42)
  [-0.451, -0.224, -0.03], // Right wing trailing edge (char x = +0.42)
];

/** Builds twin emerald additive thruster cones + nozzle rings attached to GliderRoot. */
function buildGliderThrusters(): GliderThrusterRig {
  const group = new THREE.Group();
  group.name = 'GliderThrusterFlames';

  const outerLen = 0.74;
  const innerLen = 0.44;
  const outerGeo = new THREE.ConeGeometry(0.105, outerLen, 12);
  const innerGeo = new THREE.ConeGeometry(0.056, innerLen, 10);
  const ringGeo = new THREE.TorusGeometry(0.082, 0.016, 8, 20);

  const outerMat = new THREE.MeshBasicMaterial({
    color: '#3dff2e',
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: '#d9ff9e',
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#59ff38',
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const outerPivots: THREE.Group[] = [];
  const innerPivots: THREE.Group[] = [];

  for (let i = 0; i < GOBLIN_THRUSTER_LOCAL_OFFSETS.length; i++) {
    const [ox, oy, oz] = GOBLIN_THRUSTER_LOCAL_OFFSETS[i];
    const nozzle = new THREE.Group();
    nozzle.name = `GliderThruster_${i === 0 ? 'L' : 'R'}`;
    nozzle.position.set(ox, oy, oz);

    // Nozzle rim lies in local XZ plane so opening faces local -Y (rearward).
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.renderOrder = 6;
    nozzle.add(ring);

    // Rotate cone 180 deg around X so base stays at y=0 and apex points along local -Y (rearward).
    const outerPivot = new THREE.Group();
    const outerCone = new THREE.Mesh(outerGeo, outerMat);
    outerCone.rotation.x = Math.PI;
    outerCone.position.y = -outerLen * 0.5;
    outerCone.renderOrder = 7;
    outerPivot.add(outerCone);
    nozzle.add(outerPivot);
    outerPivots.push(outerPivot);

    const innerPivot = new THREE.Group();
    const innerCone = new THREE.Mesh(innerGeo, innerMat);
    innerCone.rotation.x = Math.PI;
    innerCone.position.y = -innerLen * 0.5;
    innerCone.renderOrder = 8;
    innerPivot.add(innerCone);
    nozzle.add(innerPivot);
    innerPivots.push(innerPivot);

    group.add(nozzle);
  }

  group.visible = false;
  return {
    group,
    outerPivots,
    innerPivots,
    outerMat,
    innerMat,
    ringMat,
    geometries: [outerGeo, innerGeo, ringGeo],
  };
}

/** Builds an invisible bone-anchor-only rig so zero placeholder geometry renders while a GLB loads. */
function buildFallbackCharacter(id: CharacterId): {
  group: THREE.Group;
  bones: Map<string, THREE.Object3D>;
} {
  const group = new THREE.Group();
  group.name = `FallbackRig_${id}`;

  const hips = new THREE.Object3D();
  hips.name = 'Hips';
  hips.position.set(0, 0.94, 0);
  group.add(hips);

  const spine = new THREE.Object3D();
  spine.name = 'Spine1';
  spine.position.set(0, 0.16, 0);
  hips.add(spine);

  const head = new THREE.Object3D();
  head.name = 'Head';
  head.position.set(0, 0.58, 0);
  spine.add(head);

  const leftHand = new THREE.Object3D();
  leftHand.name = 'LeftHand';
  leftHand.position.set(-0.27, -0.1, 0);
  spine.add(leftHand);

  const rightHand = new THREE.Object3D();
  rightHand.name = 'RightHand';
  rightHand.position.set(0.27, -0.1, 0);
  spine.add(rightHand);

  const bones = new Map<string, THREE.Object3D>([
    ['Hips', hips],
    ['Spine1', spine],
    ['Head', head],
    ['LeftHand', leftHand],
    ['RightHand', rightHand],
  ]);

  return { group, bones };
}

/** Ensures every mesh material in a loaded V2 GLB stays 100% opaque, vivid, and un-tinted. */
function enforceSacredCharacterFidelity(root: THREE.Object3D, maxAnisotropy: number): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const rawMat of mats) {
      const mat = rawMat as THREE.MeshStandardMaterial;
      if (!mat) continue;

      // Sacred visual invariant: never alter colors, opacity, or make semi-transparent.
      mat.transparent = false;
      mat.opacity = 1.0;
      mat.depthWrite = true;
      mat.alphaTest = 0;

      const texList: Array<{ tex: THREE.Texture | null | undefined; srgb: boolean }> = [
        { tex: mat.map, srgb: true },
        { tex: mat.emissiveMap, srgb: true },
        { tex: mat.normalMap, srgb: false },
        { tex: mat.roughnessMap, srgb: false },
        { tex: mat.metalnessMap, srgb: false },
      ];
      for (const entry of texList) {
        if (!entry.tex) continue;
        entry.tex.anisotropy = Math.max(entry.tex.anisotropy || 1, maxAnisotropy);
        if (entry.srgb && entry.tex.colorSpace !== THREE.SRGBColorSpace) {
          entry.tex.colorSpace = THREE.SRGBColorSpace;
          entry.tex.needsUpdate = true;
        } else if (!entry.srgb && entry.tex.colorSpace === THREE.SRGBColorSpace) {
          entry.tex.colorSpace = THREE.NoColorSpace;
          entry.tex.needsUpdate = true;
        }
      }
      mat.needsUpdate = true;
    }
  });
}

function findBone(root: THREE.Object3D, canonical: string): THREE.Object3D | null {
  const candidates = BONE_ALIASES[canonical] ?? [canonical];
  let exact: THREE.Object3D | null = null;
  let fuzzy: THREE.Object3D | null = null;
  const targetLower = canonical.toLowerCase();

  root.traverse((obj) => {
    if (exact) return;
    if (candidates.includes(obj.name)) {
      exact = obj;
      return;
    }
    if (!fuzzy && obj.name.toLowerCase().includes(targetLower)) {
      fuzzy = obj;
    }
  });

  return exact ?? fuzzy;
}

class ManagedCharacterInstance implements CharacterInstance {
  readonly id: CharacterId;
  readonly root = new THREE.Group();
  readonly modelRoot = new THREE.Group();

  private loaded = false;
  private disposed = false;
  private outlineVisible: boolean;
  private invulnFlash = false;
  private invulnRingOpacity = 1;
  private gauntletsVisible = false;
  private shieldVisible = false;
  private shieldStrength = 1;
  private spiderSenseVisible = false;
  private spiderSenseIntensity = 1;
  private spiderSenseColor: 'yellow' | 'red' = 'yellow';

  private desiredClip: ClipName = 'idle';
  private desiredOpts: CharacterPlayOptions = { loop: true, fadeSec: 0.1 };
  private activeClipName: ClipName | null = 'idle';
  private loadedClipNames: string[] = [];

  private activeGroup: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;
  private finishListener: ((e: { action: THREE.AnimationAction }) => void) | null = null;
  private finishCallback: (() => void) | null = null;

  private outlineMeshes: THREE.Object3D[] = [];
  private outlineGeometries: THREE.BufferGeometry[] = [];
  private outlineMaterial: THREE.ShaderMaterial | null = null;

  private leftHandBone: THREE.Object3D | null = null;
  private rightHandBone: THREE.Object3D | null = null;
  private headBone: THREE.Object3D | null = null;
  private hipsBone: THREE.Object3D | null = null;
  private gliderRootBone: THREE.Object3D | null = null;
  private gliderThrusters: GliderThrusterRig | null = null;
  private fallbackBones = new Map<string, THREE.Object3D>();

  private readonly leftGauntlet: THREE.Group;
  private readonly rightGauntlet: THREE.Group;
  private readonly shieldMesh: THREE.Mesh;
  private readonly shieldMat: THREE.ShaderMaterial;
  private readonly senseGroup: THREE.Group;
  private readonly senseMat: THREE.MeshBasicMaterial;
  private readonly invulnRing: THREE.Mesh;
  private readonly invulnRingMat: THREE.MeshBasicMaterial;

  private leanForward = 0;
  private bankRoll = 0;
  private headYaw = 0;
  private headPitch = 0;
  private animClock = 0;
  private squashTimer = 0;
  private readonly baseModelScale = new THREE.Vector3(1, 1, 1);

  constructor(id: CharacterId, outlineVisible: boolean) {
    this.id = id;
    this.outlineVisible = outlineVisible;
    this.root.name = `Character_${id}`;
    this.modelRoot.name = `CharacterPivot_${id}`;
    this.root.add(this.modelRoot);

    this.leftGauntlet = buildSpikedGauntletMesh('left');
    this.rightGauntlet = buildSpikedGauntletMesh('right');

    const shieldGeo = new THREE.SphereGeometry(1.18, 28, 20);
    this.shieldMat = createWebShieldMaterial();
    this.shieldMesh = new THREE.Mesh(shieldGeo, this.shieldMat);
    this.shieldMesh.position.set(0, 0.96, 0);
    this.shieldMesh.visible = false;
    this.shieldMesh.renderOrder = 10;
    this.root.add(this.shieldMesh);

    const sense = buildSpiderSenseArcs();
    this.senseGroup = sense.group;
    this.senseMat = sense.material;

    const ringGeo = new THREE.TorusGeometry(0.68, 0.045, 8, 28);
    this.invulnRingMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.invulnRing = new THREE.Mesh(ringGeo, this.invulnRingMat);
    this.invulnRing.rotation.x = Math.PI * 0.5;
    this.invulnRing.position.set(0, 0.08, 0);
    this.invulnRing.visible = false;
    this.root.add(this.invulnRing);

    // Mount sleek fallback rig immediately so frame 0 never crashes or stalls.
    this.mountFallback();
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  get clipNames(): string[] {
    return this.loadedClipNames;
  }

  get activeClip(): ClipName | null {
    return this.activeClipName;
  }

  private mountFallback(): void {
    const fb = buildFallbackCharacter(this.id);
    this.activeGroup = fb.group;
    this.fallbackBones = fb.bones;
    this.modelRoot.add(fb.group);
    this.leftHandBone = fb.bones.get('LeftHand') ?? null;
    this.rightHandBone = fb.bones.get('RightHand') ?? null;
    this.headBone = fb.bones.get('Head') ?? null;
    this.hipsBone = fb.bones.get('Hips') ?? null;
    this.attachPowerUps();
  }

  /** Atomically swaps the fallback pose to the cloned V2 rigged GLB instance. */
  hydrateFromAsset(asset: CachedCharacterAsset, maxAnisotropy: number): void {
    if (this.disposed) return;

    // Detach attachments safely before replacing fallback group.
    this.leftGauntlet.parent?.remove(this.leftGauntlet);
    this.rightGauntlet.parent?.remove(this.rightGauntlet);
    this.senseGroup.parent?.remove(this.senseGroup);

    if (this.activeGroup) {
      this.modelRoot.remove(this.activeGroup);
      this.disposeFallback(this.activeGroup);
    }

    const cloned = SkeletonUtils.clone(asset.scene) as THREE.Group;
    enforceSacredCharacterFidelity(cloned, maxAnisotropy);
    this.modelRoot.add(cloned);
    this.activeGroup = cloned;

    // Attach crisp thin smoothed inverted-hull outlines per mesh/skinnedMesh.
    this.outlineMaterial = createOutlineMaterial(0.0045);
    const meshesToOutline: THREE.Mesh[] = [];
    cloned.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) {
        meshesToOutline.push(m);
      }
    });

    for (const mesh of meshesToOutline) {
      const oGeo = mesh.geometry.clone();
      oGeo.setAttribute('aSmoothNormal', buildSmoothNormalAttribute(oGeo));
      this.outlineGeometries.push(oGeo);

      let outlineObj: THREE.Object3D;
      const skinned = mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && skinned.skeleton) {
        const oSkinned = new THREE.SkinnedMesh(oGeo, this.outlineMaterial);
        oSkinned.bind(skinned.skeleton, skinned.bindMatrix);
        oSkinned.frustumCulled = false;
        outlineObj = oSkinned;
      } else {
        const oMesh = new THREE.Mesh(oGeo, this.outlineMaterial);
        oMesh.frustumCulled = false;
        outlineObj = oMesh;
      }
      outlineObj.position.copy(mesh.position);
      outlineObj.quaternion.copy(mesh.quaternion);
      outlineObj.scale.copy(mesh.scale);
      outlineObj.visible = this.outlineVisible;
      outlineObj.name = `${mesh.name}_ComicOutline`;
      mesh.parent?.add(outlineObj);
      this.outlineMeshes.push(outlineObj);
    }

    this.leftHandBone = findBone(cloned, 'LeftHand');
    this.rightHandBone = findBone(cloned, 'RightHand');
    this.headBone = findBone(cloned, 'Head');
    this.hipsBone = findBone(cloned, 'Hips');
    this.gliderRootBone = findBone(cloned, 'GliderRoot');
    if (this.id === 'green_goblin' && this.gliderRootBone) {
      this.gliderThrusters = buildGliderThrusters();
      this.gliderRootBone.add(this.gliderThrusters.group);
    }
    this.fallbackBones.clear();
    this.attachPowerUps();

    // Set up isolated AnimationMixer + clip actions.
    this.mixer = new THREE.AnimationMixer(cloned);
    this.actions.clear();
    this.loadedClipNames = [];
    for (const clip of asset.animations) {
      const action = this.mixer.clipAction(clip);
      this.actions.set(clip.name, action);
      this.loadedClipNames.push(clip.name);
    }

    this.finishListener = (event) => {
      if (event.action === this.activeAction && this.finishCallback) {
        const cb = this.finishCallback;
        this.finishCallback = null;
        cb();
      }
    };
    this.mixer.addEventListener('finished', this.finishListener);

    this.loaded = true;
    this.syncAttachmentVisibility();
    this.playClip(this.desiredClip, { ...this.desiredOpts, fadeSec: 0, forceRestart: true });
  }

  private syncAttachmentVisibility(): void {
    const ready = this.loaded;
    this.leftGauntlet.visible = ready && this.gauntletsVisible;
    this.rightGauntlet.visible = ready && this.gauntletsVisible;
    this.senseGroup.visible = ready && this.spiderSenseVisible;
    this.shieldMesh.visible = ready && this.shieldVisible;
    if (this.gliderThrusters) {
      this.gliderThrusters.group.visible = ready;
    }
    if (!ready || !this.invulnFlash || this.invulnRingOpacity <= 0.02) {
      this.invulnRing.visible = false;
    }
  }

  private attachPowerUps(): void {
    if (this.leftHandBone) {
      this.leftHandBone.add(this.leftGauntlet);
    } else {
      this.leftGauntlet.position.set(-0.42, 0.96, 0.16);
      this.modelRoot.add(this.leftGauntlet);
    }
    if (this.rightHandBone) {
      this.rightHandBone.add(this.rightGauntlet);
    } else {
      this.rightGauntlet.position.set(0.42, 0.96, 0.16);
      this.modelRoot.add(this.rightGauntlet);
    }
    if (this.headBone) {
      this.senseGroup.position.set(0, 0.12, 0);
      this.headBone.add(this.senseGroup);
    } else {
      this.senseGroup.position.set(0, 1.72, 0);
      this.modelRoot.add(this.senseGroup);
    }
    this.syncAttachmentVisibility();
  }

  private disposeFallback(group: THREE.Group): void {
    group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat.dispose();
      }
    });
  }

  playClip(name: ClipName, opts?: CharacterPlayOptions): void {
    this.desiredClip = name;
    this.desiredOpts = opts ?? {};
    this.activeClipName = name;
    this.finishCallback = opts?.onFinish ?? null;

    if (!this.mixer || !this.loaded) return;

    const action =
      this.actions.get(name) ??
      this.actions.get('run') ??
      this.actions.get('idle') ??
      null;
    if (!action) return;

    const isLoop = opts?.loop ?? LOOPING_CLIPS.has(name);
    const fadeSec = opts?.fadeSec ?? CLIP_FADE_SEC[name] ?? 0.11;
    const speed = opts?.speed ?? 1.0;

    if (this.activeAction === action && !opts?.forceRestart) {
      action.enabled = true;
      if (!action.isRunning()) {
        action.play();
      }
      action.setEffectiveTimeScale(speed);
      return;
    }

    for (const other of this.actions.values()) {
      if (other !== action && other !== this.activeAction) {
        other.stop();
      }
    }

    action.stopFading();
    action.enabled = true;
    action.reset();
    action.setEffectiveTimeScale(speed);
    action.setEffectiveWeight(1);
    action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
    action.clampWhenFinished = !isLoop;

    if (this.activeAction && fadeSec > 0) {
      this.activeAction.stopFading();
      this.activeAction.enabled = true;
      this.activeAction.crossFadeTo(action, fadeSec, false);
      action.play();
    } else {
      this.mixer.stopAllAction();
      action.play();
    }
    this.activeAction = action;
  }

  setProceduralPose(leanForward: number, bankRoll: number, headYaw = 0, headPitch = 0): void {
    this.leanForward = leanForward;
    this.bankRoll = bankRoll;
    this.headYaw = headYaw;
    this.headPitch = headPitch;
  }

  setGauntletsVisible(visible: boolean): void {
    this.gauntletsVisible = visible;
    const show = this.loaded && visible;
    this.leftGauntlet.visible = show;
    this.rightGauntlet.visible = show;
  }

  setShieldVisible(visible: boolean, strength = 1): void {
    this.shieldVisible = visible;
    this.shieldStrength = Math.max(0.2, Math.min(1, strength));
    this.shieldMesh.visible = this.loaded && visible;
  }

  setSpiderSenseVisible(visible: boolean, intensity = 1, color: 'yellow' | 'red' = 'yellow'): void {
    this.spiderSenseVisible = visible;
    this.spiderSenseIntensity = Math.max(0.2, Math.min(1.5, intensity));
    this.spiderSenseColor = color;
    this.senseGroup.visible = this.loaded && visible;
    this.senseMat.color.set(color === 'red' ? '#ff334b' : '#ffe824');
  }

  setOutlineVisible(visible: boolean): void {
    this.outlineVisible = visible;
    for (const o of this.outlineMeshes) {
      o.visible = visible;
    }
  }

  setInvulnerableFlash(active: boolean, ringOpacity = 1): void {
    this.invulnFlash = active;
    this.invulnRingOpacity = Math.max(0, Math.min(1, ringOpacity));
    if (!this.loaded || !active || this.invulnRingOpacity <= 0.02) {
      this.invulnRing.visible = false;
    }
    if (!active && this.outlineMaterial) {
      this.outlineMaterial.uniforms.uColor.value.set('#0c0c12');
    }
  }

  triggerLandingSquash(): void {
    if (this.squashTimer <= 0) {
      this.baseModelScale.copy(this.modelRoot.scale);
    }
    this.squashTimer = SQUASH_DURATION_SEC;
  }

  getBoneWorldPosition(boneName: string, target: THREE.Vector3): boolean {
    let bone: THREE.Object3D | null = null;
    if (boneName === 'LeftHand') bone = this.leftHandBone;
    else if (boneName === 'RightHand') bone = this.rightHandBone;
    else if (boneName === 'Head') bone = this.headBone;
    else if (boneName === 'Hips') bone = this.hipsBone;
    else if (boneName === 'GliderRoot') bone = this.gliderRootBone;
    else if (this.activeGroup) bone = findBone(this.activeGroup, boneName);

    if (bone) {
      bone.getWorldPosition(target);
      return true;
    }
    this.root.getWorldPosition(target);
    target.y += 1.0;
    return false;
  }

  update(dt: number, elapsedSec = 0): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    this.animClock += safeDt;

    if (this.mixer && this.loaded) {
      this.mixer.update(safeDt);
    } else if (this.fallbackBones.size > 0) {
      // Smooth athletic fallback animation while GLB loads.
      const hips = this.fallbackBones.get('Hips');
      const spine = this.fallbackBones.get('Spine1');
      if (hips && spine) {
        const running = this.desiredClip === 'run' || this.desiredClip === 'wall_crawl';
        hips.position.y = 0.94 + (running ? Math.abs(Math.sin(this.animClock * 11)) * 0.08 : Math.sin(this.animClock * 2.5) * 0.025);
        spine.rotation.x = running ? 0.24 : 0.04;
      }
    }

    // Additive lean/bank on model pivot (never fights AnimationMixer root bone).
    const k = 1 - Math.exp(-safeDt * 14);
    this.modelRoot.rotation.x += (this.leanForward - this.modelRoot.rotation.x) * k;
    this.modelRoot.rotation.z += (this.bankRoll - this.modelRoot.rotation.z) * k;

    // Damped landing squash spring (0.18s): y -> 0.86, x/z -> 1.08, then cleanly back to base scale.
    if (this.squashTimer > 0) {
      this.squashTimer = Math.max(0, this.squashTimer - safeDt);
      if (this.squashTimer <= 0) {
        this.modelRoot.scale.copy(this.baseModelScale);
      } else {
        const u = 1 - this.squashTimer / SQUASH_DURATION_SEC;
        const wave = Math.cos(u * Math.PI * 1.5) * (1 - u * u) * Math.exp(-1.6 * u);
        const sy = 1 - 0.14 * wave;
        const sxz = 1 + 0.08 * wave;
        this.modelRoot.scale.set(
          this.baseModelScale.x * sxz,
          this.baseModelScale.y * sy,
          this.baseModelScale.z * sxz,
        );
      }
    }

    if (this.headBone && !this.loaded) {
      this.headBone.rotation.y = this.headYaw;
      this.headBone.rotation.x = this.headPitch;
    }

    if (this.loaded && this.shieldVisible) {
      this.shieldMat.uniforms.uTime.value = elapsedSec || this.animClock;
      this.shieldMat.uniforms.uStrength.value = this.shieldStrength;
      this.shieldMesh.rotation.y += safeDt * 0.45;
    }

    if (this.loaded && this.spiderSenseVisible) {
      const pulse = 0.9 + Math.sin((elapsedSec || this.animClock) * 28.0) * 0.18;
      this.senseGroup.scale.setScalar(pulse * this.spiderSenseIntensity);
      this.senseGroup.rotation.z = Math.sin((elapsedSec || this.animClock) * 19.0) * 0.16;
      this.senseMat.opacity = this.spiderSenseColor === 'red' ? 1.0 : 0.92;
    }

    if (this.loaded && this.gliderThrusters) {
      const t = elapsedSec || this.animClock;
      const flyingFast = this.desiredClip === 'run' || this.desiredClip === 'web_swing' || this.desiredClip === 'free_fall';
      const thrustBoost = flyingFast ? 0.22 : 0;
      const { outerPivots, innerPivots, outerMat, innerMat, ringMat } = this.gliderThrusters;
      for (let i = 0; i < outerPivots.length; i++) {
        const flicker = Math.sin(t * 42.0 + i * 1.9) * 0.11 + Math.sin(t * 73.0 + i * 3.1) * 0.06;
        const lenScale = 0.94 + thrustBoost + flicker;
        const radScale = 0.95 + Math.sin(t * 36.0 + i * 2.3) * 0.06;
        outerPivots[i].scale.set(radScale, lenScale, radScale);
        innerPivots[i].scale.set(radScale * 0.96, lenScale * 1.05, radScale * 0.96);
      }
      outerMat.opacity = 0.56 + Math.sin(t * 54.0) * 0.12;
      innerMat.opacity = 0.88 + Math.sin(t * 68.0) * 0.09;
      ringMat.opacity = 0.85 + Math.sin(t * 32.0) * 0.13;
    }

    // Non-destructive invulnerability pulse (character stays 100% opaque & vivid!).
    if (this.loaded && this.invulnFlash) {
      const blink = Math.sin((elapsedSec || this.animClock) * 26.0) > 0;
      if (this.invulnRingOpacity > 0.02) {
        this.invulnRing.visible = true;
        this.invulnRingMat.opacity = (blink ? 0.85 : 0.25) * this.invulnRingOpacity;
        this.invulnRing.scale.setScalar(blink ? 1.06 : 0.94);
      } else {
        this.invulnRing.visible = false;
      }
      if (this.outlineMaterial) {
        this.outlineMaterial.uniforms.uColor.value.set(blink ? '#5ce6ff' : '#0c0c12');
      }
    } else if (!this.loaded) {
      this.invulnRing.visible = false;
      this.shieldMesh.visible = false;
      this.leftGauntlet.visible = false;
      this.rightGauntlet.visible = false;
      this.senseGroup.visible = false;
      if (this.gliderThrusters) {
        this.gliderThrusters.group.visible = false;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.mixer) {
      if (this.finishListener) {
        this.mixer.removeEventListener('finished', this.finishListener);
      }
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    if (this.activeGroup && !this.loaded) {
      this.disposeFallback(this.activeGroup);
    }
    for (const g of this.outlineGeometries) g.dispose();
    this.outlineGeometries = [];
    this.outlineMeshes = [];
    this.outlineMaterial?.dispose();
    this.outlineMaterial = null;

    this.shieldMesh.geometry.dispose();
    this.shieldMat.dispose();
    this.senseMat.dispose();
    this.invulnRing.geometry.dispose();
    this.invulnRingMat.dispose();

    if (this.gliderThrusters) {
      for (const geo of this.gliderThrusters.geometries) geo.dispose();
      this.gliderThrusters.outerMat.dispose();
      this.gliderThrusters.innerMat.dispose();
      this.gliderThrusters.ringMat.dispose();
      this.gliderThrusters.group.parent?.remove(this.gliderThrusters.group);
      this.gliderThrusters = null;
    }
    this.gliderRootBone = null;

    const disposeGroup = (grp: THREE.Group) => {
      grp.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) mat.dispose();
        }
      });
    };
    disposeGroup(this.leftGauntlet);
    disposeGroup(this.rightGauntlet);
    this.senseGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}

/**
 * Lazy GLTFLoader cache & factory for rigged SpiderDash characters (`./models/<id>.glb`).
 * Guarantees sacred V2 material fidelity, isolated SkeletonUtils clones, and seamless fallback rigs.
 */
export class CharacterRigManager {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<CharacterId, Promise<CachedCharacterAsset | null>>();
  private readonly maxAnisotropy: number;
  private quality: QualitySetting;

  constructor(maxAnisotropy = 4, quality: QualitySetting = 'high') {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
    this.quality = quality;
  }

  setQuality(quality: QualitySetting): void {
    this.quality = quality;
  }

  /** Lazily loads and caches a character GLB via relative path `./models/<id>.glb`. */
  loadAsset(id: CharacterId): Promise<CachedCharacterAsset | null> {
    const existing = this.cache.get(id);
    if (existing) return existing;

    const url = getCharacterDef(id).modelUrl;
    const promise = new Promise<CachedCharacterAsset | null>((resolve) => {
      this.loader.load(
        url,
        (gltf: GLTF) => {
          enforceSacredCharacterFidelity(gltf.scene, this.maxAnisotropy);
          const clipMap = new Map<string, THREE.AnimationClip>();
          for (const clip of gltf.animations) {
            clipMap.set(clip.name, clip);
          }
          resolve({
            scene: gltf.scene,
            animations: gltf.animations,
            clipMap,
          });
        },
        undefined,
        () => {
          // Graceful fallback during parallel development or offline preview.
          resolve(null);
        },
      );
    });

    this.cache.set(id, promise);
    return promise;
  }

  /** Preloads a list of character GLBs in parallel without blocking frame rendering. */
  async preload(ids: readonly CharacterId[]): Promise<void> {
    await Promise.all(ids.map((id) => this.loadAsset(id)));
  }

  /**
   * Spawns an isolated CharacterInstance immediately (with stylized fallback pose),
   * then automatically swaps in the real rigged GLB once loaded.
   */
  spawnInstance(id: CharacterId, onLoaded?: (instance: CharacterInstance) => void): CharacterInstance {
    const outlinesOn = this.quality !== 'low';
    const instance = new ManagedCharacterInstance(id, outlinesOn);

    void this.loadAsset(id).then((asset) => {
      if (asset) {
        instance.hydrateFromAsset(asset, this.maxAnisotropy);
        onLoaded?.(instance);
      }
    });

    return instance;
  }

  /** Releases cached GLB source geometries and textures cleanly. */
  dispose(): void {
    for (const promise of this.cache.values()) {
      void promise.then((asset) => {
        if (!asset) return;
        asset.scene.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              const sm = mat as THREE.MeshStandardMaterial;
              sm.map?.dispose();
              sm.normalMap?.dispose();
              sm.roughnessMap?.dispose();
              sm.metalnessMap?.dispose();
              sm.emissiveMap?.dispose();
              sm.dispose();
            }
          }
        });
      });
    }
    this.cache.clear();
  }
}
