import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getCharacterDef } from '../data/characters';
import type { CharacterId } from '../types/game';

export type PreviewAnimCategory = 'idle' | 'sprint' | 'jump' | 'swing' | 'attack' | 'boss';

export interface HangarViewportStatus {
  loading: boolean;
  hasModel: boolean;
  isPlaceholder: boolean;
  activeClip: string | null;
  availableClips: string[];
  message?: string;
}

const CLIP_PRIORITIES: Record<PreviewAnimCategory, readonly string[]> = {
  idle: ['idle'],
  sprint: ['run'],
  jump: ['flip', 'jump'],
  swing: ['web_swing', 'free_fall'],
  attack: ['attack', 'counter', 'flurry'],
  boss: ['boss_hover', 'boss_attack', 'boss_stagger'],
};

function setTextureAnisotropy(mat: THREE.MeshStandardMaterial, anisotropy: number): void {
  const maps: Array<THREE.Texture | null> = [
    mat.map,
    mat.normalMap,
    mat.roughnessMap,
    mat.metalnessMap,
    mat.emissiveMap,
    mat.aoMap,
  ];
  for (const tex of maps) {
    if (tex) {
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
    }
  }
}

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
function createOutlineMaterial(thickness: number, inkColor = 0x0c0c12): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    transparent: false,
    uniforms: {
      uColor: { value: new THREE.Color(inkColor) },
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

function disposeObjectTree(obj: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      if (child.geometry) {
        geometries.add(child.geometry);
      }
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (!m) continue;
        materials.add(m);
        if (m instanceof THREE.MeshStandardMaterial) {
          if (m.map) textures.add(m.map);
          if (m.normalMap) textures.add(m.normalMap);
          if (m.roughnessMap) textures.add(m.roughnessMap);
          if (m.metalnessMap) textures.add(m.metalnessMap);
          if (m.emissiveMap) textures.add(m.emissiveMap);
          if (m.aoMap) textures.add(m.aoMap);
        }
      }
    }
  });

  for (const tex of textures) tex.dispose();
  for (const mat of materials) mat.dispose();
  for (const geo of geometries) geo.dispose();
}

interface GoblinThrusterFlame {
  outer: THREE.Mesh;
  inner: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  innerMat: THREE.MeshBasicMaterial;
  phase: number;
}

/**
 * Interactive Three.js 3D Character Showcase for the Characters screen.
 * Preserves V2 GLB textures faithfully (opaque, crisp anisotropy, PMREM studio+sunlit rig)
 * and supports drag-to-orbit, pinch/wheel zoom, turntable toggle, and GLB clip previews.
 */
export class HangarViewport {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly loader = new GLTFLoader();
  private readonly resizeObserver: ResizeObserver;
  private readonly maxAnisotropy: number;

  private readonly pedestalRingMat: THREE.MeshBasicMaterial;
  private readonly accentLight: THREE.PointLight;
  private readonly turntableGroup = new THREE.Group();
  private currentModel: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private activeAction: THREE.AnimationAction | null = null;
  private activeClipName: string | null = null;
  private currentAnimCategory: PreviewAnimCategory = 'idle';
  private goblinFlames: GoblinThrusterFlame[] = [];

  private static readonly DEFAULT_YAW = 0.25;
  private static readonly DEFAULT_PITCH = 0.14;
  private static readonly DEFAULT_DISTANCE = 4.2;

  private defaultTargetY = 1.05;
  private defaultDistance = HangarViewport.DEFAULT_DISTANCE;
  private autoRotate = true;
  private yaw = HangarViewport.DEFAULT_YAW;
  private pitch = HangarViewport.DEFAULT_PITCH;
  private distance = HangarViewport.DEFAULT_DISTANCE;
  private readonly target = new THREE.Vector3(0, 1.05, 0);

  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private rafId: number | null = null;
  private clock = new THREE.Clock();
  private loadToken = 0;
  private disposed = false;
  private statusCb: (status: HangarViewportStatus) => void;

  constructor(canvas: HTMLCanvasElement, onStatus: (status: HangarViewportStatus) => void) {
    this.canvas = canvas;
    this.statusCb = onStatus;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);

    this.scene = new THREE.Scene();
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.85;

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
    this.updateCameraTransform();

    // Balanced studio + sunlit comic lighting rig
    const hemi = new THREE.HemisphereLight(0xd9e9ff, 0x3b2c54, 1.05);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.3);
    keyLight.position.set(3.5, 5.5, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 16;
    const s = 2.6;
    keyLight.shadow.camera.left = -s;
    keyLight.shadow.camera.right = s;
    keyLight.shadow.camera.top = s;
    keyLight.shadow.camera.bottom = -s;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6bd4ff, 1.15);
    rimLight.position.set(-4, 3.2, -3.5);
    this.scene.add(rimLight);

    this.accentLight = new THREE.PointLight(0xff2344, 1.6, 8);
    this.accentLight.position.set(-1.8, 1.6, 2.2);
    this.scene.add(this.accentLight);

    // Bold comic turntable pedestal
    const discGeo = new THREE.CylinderGeometry(1.18, 1.32, 0.16, 40);
    const discMat = new THREE.MeshStandardMaterial({
      color: 0x1a1829,
      roughness: 0.55,
      metalness: 0.25,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -0.08;
    disc.receiveShadow = true;
    this.scene.add(disc);

    const rimGeo = new THREE.TorusGeometry(1.19, 0.045, 10, 48);
    this.pedestalRingMat = new THREE.MeshBasicMaterial({ color: 0xff2344 });
    const rim = new THREE.Mesh(rimGeo, this.pedestalRingMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.01;
    this.scene.add(rim);

    const inkOuterGeo = new THREE.TorusGeometry(1.26, 0.028, 8, 48);
    const inkOuter = new THREE.Mesh(inkOuterGeo, new THREE.MeshBasicMaterial({ color: 0x111116 }));
    inkOuter.rotation.x = Math.PI / 2;
    inkOuter.position.y = -0.01;
    this.scene.add(inkOuter);

    this.scene.add(this.turntableGroup);

    this.handleResize();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (canvas.parentElement) {
      this.resizeObserver.observe(canvas.parentElement);
    }

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('dblclick', this.onDoubleClick);

    this.startLoop();
  }

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    if (!parent || this.disposed) {
      return;
    }
    const width = Math.max(1, parent.clientWidth);
    const height = Math.max(1, parent.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private updateCameraTransform(): void {
    const clampedPitch = Math.max(-0.22, Math.min(0.68, this.pitch));
    const cosP = Math.cos(clampedPitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cosP * this.distance,
      this.target.y + Math.sin(clampedPitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cosP * this.distance,
    );
    this.camera.lookAt(this.target);
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.canvas.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const prev = this.activePointers.get(e.pointerId);
    if (!prev) {
      return;
    }
    const next = { x: e.clientX, y: e.clientY };
    this.activePointers.set(e.pointerId, next);

    if (this.activePointers.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      this.yaw -= dx * 0.011;
      this.pitch = Math.max(-0.22, Math.min(0.68, this.pitch + dy * 0.007));
      this.updateCameraTransform();
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (this.lastPinchDist > 0) {
        const delta = this.lastPinchDist - dist;
        this.distance = Math.max(2.3, Math.min(6.8, this.distance + delta * 0.01));
        this.updateCameraTransform();
      }
      this.lastPinchDist = dist;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.distance = Math.max(2.3, Math.min(6.8, this.distance + e.deltaY * 0.0028));
    this.updateCameraTransform();
  };

  private onDoubleClick = (): void => {
    this.resetView();
  };

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
  }

  public resetView(): void {
    this.yaw = HangarViewport.DEFAULT_YAW;
    this.pitch = HangarViewport.DEFAULT_PITCH;
    this.distance = this.defaultDistance;
    this.target.y = this.defaultTargetY;
    this.updateCameraTransform();
  }

  public loadCharacter(id: CharacterId, initialAnim: PreviewAnimCategory = 'idle'): void {
    const token = ++this.loadToken;
    const def = getCharacterDef(id);
    this.currentAnimCategory = initialAnim;
    this.defaultTargetY = id === 'green_goblin' ? 1.36 : 1.05;
    this.defaultDistance = id === 'green_goblin' ? 4.85 : HangarViewport.DEFAULT_DISTANCE;
    this.resetView();

    this.pedestalRingMat.color.set(def.accentColor);
    this.accentLight.color.set(def.accentColor);

    this.statusCb({
      loading: true,
      hasModel: false,
      isPlaceholder: false,
      activeClip: null,
      availableClips: [],
      message: `Loading ${def.shortName}...`,
    });

    this.loader.load(
      def.modelUrl,
      (gltf: GLTF) => {
        if (this.disposed || token !== this.loadToken) {
          disposeObjectTree(gltf.scene);
          return;
        }
        this.installLoadedModel(gltf, id);
      },
      undefined,
      () => {
        if (this.disposed || token !== this.loadToken) {
          return;
        }
        this.clearCurrentModel();
        this.resetView();
        this.clips = [];
        this.activeClipName = null;
        this.statusCb({
          loading: false,
          hasModel: false,
          isPlaceholder: false,
          activeClip: null,
          availableClips: [],
          message: `FAILED TO LOAD ${def.shortName.toUpperCase()} 3D MODEL`,
        });
      },
    );
  }

  private clearCurrentModel(): void {
    this.goblinFlames = [];
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.activeAction = null;
    if (this.currentModel) {
      this.turntableGroup.remove(this.currentModel);
      disposeObjectTree(this.currentModel);
      this.currentModel = null;
    }
  }

  private attachGoblinGliderFlames(root: THREE.Object3D): void {
    let gliderRoot: THREE.Object3D | null = null;
    root.traverse((obj) => {
      if (!gliderRoot && obj.name === 'GliderRoot') {
        gliderRoot = obj;
      }
    });
    if (!gliderRoot) {
      return;
    }
    const targetBone = gliderRoot as THREE.Object3D;
    // Verified from green_goblin.glb: GliderRoot rest rotation maps +X_local -> -X_char,
    // +Y_local -> +Z_char (forward), +Z_local -> +Y_char (up), so rearward exhaust points
    // along local -Y with twin wing vents at [0.389, -0.224, -0.03] and [-0.451, -0.224, -0.03].
    const ringGeo = new THREE.TorusGeometry(0.068, 0.014, 8, 20);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x2a2f3a,
      emissive: 0x1aff3a,
      emissiveIntensity: 0.42,
      roughness: 0.35,
      metalness: 0.72,
    });
    const outerGeo = new THREE.ConeGeometry(0.072, 0.52, 12, 1, true);
    outerGeo.translate(0, 0.26, 0);
    const innerGeo = new THREE.ConeGeometry(0.036, 0.32, 10);
    innerGeo.translate(0, 0.16, 0);

    const nozzles: Array<{ pos: [number, number, number]; phase: number }> = [
      { pos: [0.389, -0.224, -0.03], phase: 0.0 },
      { pos: [-0.451, -0.224, -0.03], phase: 2.35 },
    ];

    for (const nozzle of nozzles) {
      const mount = new THREE.Group();
      mount.name = 'GoblinGliderThrusterFX';
      mount.position.set(nozzle.pos[0], nozzle.pos[1], nozzle.pos[2]);
      mount.rotation.x = Math.PI;

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      mount.add(ring);

      const outerMat = new THREE.MeshBasicMaterial({
        color: 0x2aff4a,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xeaffb8,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const outer = new THREE.Mesh(outerGeo, outerMat);
      outer.position.y = 0;
      const inner = new THREE.Mesh(innerGeo, innerMat);
      inner.position.y = 0;
      mount.add(outer, inner);

      targetBone.add(mount);
      this.goblinFlames.push({ outer, inner, outerMat, innerMat, phase: nozzle.phase });
    }
  }

  private installLoadedModel(gltf: GLTF, id: CharacterId): void {
    this.clearCurrentModel();

    const root = gltf.scene;
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    box.getSize(size);
    const height = Math.max(0.01, size.y);
    const targetHeight = 2.18;
    const scale = targetHeight / height;
    root.scale.setScalar(scale);

    // Recompute scaled bounds to center & rest feet cleanly at y = 0
    root.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(root);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    root.position.set(-center.x, -scaledBox.min.y, -center.z);

    // Preserve V2 textures 100% faithfully: opaque, crisp anisotropy, smooth comic ink outline
    const localOutlineWidth = 0.0042 / Math.max(0.01, scale);
    const outlineMat = createOutlineMaterial(localOutlineWidth, 0x0c0c12);
    const outlinesToAdd: Array<{ parent: THREE.Object3D; mesh: THREE.Mesh }> = [];

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) {
        return;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.transparent = false;
          m.depthWrite = true;
          m.opacity = 1;
          m.alphaTest = 0;
          setTextureAnisotropy(m, this.maxAnisotropy);
          m.needsUpdate = true;
        }
      }

      const lowerName = obj.name.toLowerCase();
      if (
        !lowerName.includes('outline') &&
        !lowerName.includes('glow') &&
        !lowerName.includes('fx') &&
        obj.parent &&
        obj.geometry
      ) {
        try {
          const oGeo = obj.geometry.clone();
          oGeo.setAttribute('aSmoothNormal', buildSmoothNormalAttribute(oGeo));
          if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
            const outline = new THREE.SkinnedMesh(oGeo, outlineMat);
            outline.bind(obj.skeleton, obj.bindMatrix);
            outline.position.copy(obj.position);
            outline.quaternion.copy(obj.quaternion);
            outline.scale.copy(obj.scale);
            outline.userData.sdOutline = true;
            outline.frustumCulled = false;
            outlinesToAdd.push({ parent: obj.parent, mesh: outline });
          } else {
            const outline = new THREE.Mesh(oGeo, outlineMat);
            outline.position.copy(obj.position);
            outline.quaternion.copy(obj.quaternion);
            outline.scale.copy(obj.scale);
            outline.userData.sdOutline = true;
            outline.frustumCulled = false;
            outlinesToAdd.push({ parent: obj.parent, mesh: outline });
          }
        } catch {
          // Skip outline if mesh lacks normals or skin attributes
        }
      }
    });

    for (const item of outlinesToAdd) {
      item.parent.add(item.mesh);
    }

    this.currentModel = root;
    this.turntableGroup.add(root);

    if (id === 'green_goblin') {
      this.attachGoblinGliderFlames(root);
    }

    this.resetView();

    this.clips = gltf.animations ?? [];
    if (this.clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(root);
    }
    this.playCategory(this.currentAnimCategory);
  }

  public playCategory(category: PreviewAnimCategory): void {
    this.currentAnimCategory = category;
    const names = this.clips.map((c) => c.name);

    if (!this.mixer || this.clips.length === 0) {
      this.statusCb({
        loading: false,
        hasModel: this.currentModel !== null,
        isPlaceholder: false,
        activeClip: null,
        availableClips: names,
        message: this.currentModel
          ? `POSE PREVIEW: ${category.toUpperCase()}`
          : '3D MODEL UNAVAILABLE',
      });
      return;
    }

    const candidates = CLIP_PRIORITIES[category];
    let chosen: THREE.AnimationClip | undefined;
    for (const cand of candidates) {
      chosen = this.clips.find((c) => c.name.toLowerCase() === cand.toLowerCase());
      if (chosen) {
        break;
      }
    }
    if (!chosen) {
      chosen = this.clips.find((c) => c.name.toLowerCase() === 'idle') ?? this.clips[0];
    }

    if (chosen) {
      const nextAction = this.mixer.clipAction(chosen);
      nextAction.reset();
      nextAction.enabled = true;
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
      nextAction.play();
      if (this.activeAction && this.activeAction !== nextAction) {
        this.activeAction.crossFadeTo(nextAction, 0.2, false);
      }
      this.activeAction = nextAction;
      this.activeClipName = chosen.name;
    }

    this.statusCb({
      loading: false,
      hasModel: true,
      isPlaceholder: false,
      activeClip: this.activeClipName,
      availableClips: names,
      message: chosen ? undefined : `CLIP "${category}" MISSING — SHOWING POSE`,
    });
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) {
        return;
      }
      this.rafId = window.requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());

      if (this.mixer) {
        this.mixer.update(dt);
      }

      if (this.goblinFlames.length > 0) {
        const t = this.clock.elapsedTime;
        for (const f of this.goblinFlames) {
          const fast = Math.sin(t * 36 + f.phase) * 0.16 + Math.sin(t * 61 + f.phase * 1.7) * 0.08;
          const lenScale = Math.max(0.72, 1.0 + fast);
          const widthScale = Math.max(0.84, 1.0 - fast * 0.35);
          f.outer.scale.set(widthScale, lenScale, widthScale);
          f.inner.scale.set(widthScale * 0.96, Math.max(0.7, 0.98 + fast * 1.15), widthScale * 0.96);
          f.outerMat.opacity = Math.max(0.55, Math.min(0.92, 0.76 + fast * 0.45));
          f.innerMat.opacity = Math.max(0.78, Math.min(1.0, 0.92 + fast * 0.35));
        }
      }

      if (this.autoRotate && this.activePointers.size === 0) {
        this.yaw += dt * 0.42;
        this.updateCameraTransform();
      }

      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.clearCurrentModel();
    this.envRT.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
