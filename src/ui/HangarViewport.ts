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

function createOutlineMaterial(thickness: number, inkColor: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    color: inkColor,
    side: THREE.BackSide,
    depthWrite: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineWidth = { value: thickness };
    shader.vertexShader = `uniform float uOutlineWidth;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n  transformed += normalize(objectNormal) * uOutlineWidth;`,
    );
  };
  mat.customProgramCacheKey = () => `sd-hangar-outline-${thickness.toFixed(5)}`;
  return mat;
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const isOutline = child.userData.sdOutline === true;
      if (!isOutline) {
        child.geometry.dispose();
      }
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.map?.dispose();
          m.normalMap?.dispose();
          m.roughnessMap?.dispose();
          m.metalnessMap?.dispose();
          m.emissiveMap?.dispose();
          m.aoMap?.dispose();
        }
        m.dispose();
      }
    }
  });
}

function buildPlaceholderFigure(accentHex: string, secondaryHex: string): THREE.Group {
  const group = new THREE.Group();
  const accent = new THREE.Color(accentHex);
  const secondary = new THREE.Color(secondaryHex);
  const suitMat = new THREE.MeshStandardMaterial({
    color: secondary,
    roughness: 0.45,
    metalness: 0.15,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accent,
    roughness: 0.35,
    metalness: 0.25,
    emissive: accent,
    emissiveIntensity: 0.18,
  });

  const makeLimb = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, x = 0, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };

  makeLimb(new THREE.CapsuleGeometry(0.105, 0.56, 6, 12), suitMat, 0.43, -0.15);
  makeLimb(new THREE.CapsuleGeometry(0.105, 0.56, 6, 12), suitMat, 0.43, 0.15);
  makeLimb(new THREE.CapsuleGeometry(0.22, 0.46, 8, 16), suitMat, 1.12);
  const chestBand = makeLimb(new THREE.SphereGeometry(0.235, 16, 12), trimMat, 1.32);
  chestBand.scale.set(1.06, 0.72, 0.94);
  const armL = makeLimb(new THREE.CapsuleGeometry(0.078, 0.48, 6, 12), trimMat, 1.16, -0.32);
  armL.rotation.z = -0.14;
  const armR = makeLimb(new THREE.CapsuleGeometry(0.078, 0.48, 6, 12), trimMat, 1.16, 0.32);
  armR.rotation.z = 0.14;
  makeLimb(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 12), suitMat, 1.54);
  const head = makeLimb(new THREE.SphereGeometry(0.205, 16, 14), trimMat, 1.76);
  head.scale.set(0.92, 1.08, 0.96);

  // Comic spider-eye lenses
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyeGeo = new THREE.SphereGeometry(0.065, 10, 8);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.scale.set(1.2, 0.65, 0.4);
  eyeL.position.set(-0.085, 1.78, 0.19);
  eyeL.rotation.z = -0.25;
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.085;
  eyeR.rotation.z = 0.25;
  group.add(eyeL, eyeR);

  return group;
}

/**
 * Interactive Three.js 3D Character Showcase for the Hangar screen.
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
  private isPlaceholder = false;

  private static readonly DEFAULT_YAW = 0.25;
  private static readonly DEFAULT_PITCH = 0.14;
  private static readonly DEFAULT_DISTANCE = 4.2;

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
    this.distance = HangarViewport.DEFAULT_DISTANCE;
    this.updateCameraTransform();
  }

  public loadCharacter(id: CharacterId, initialAnim: PreviewAnimCategory = 'idle'): void {
    const token = ++this.loadToken;
    const def = getCharacterDef(id);
    this.currentAnimCategory = initialAnim;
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
        this.installLoadedModel(gltf, def.accentColor);
      },
      undefined,
      () => {
        if (this.disposed || token !== this.loadToken) {
          return;
        }
        this.clearCurrentModel();
        this.resetView();
        this.currentModel = buildPlaceholderFigure(def.accentColor, def.secondaryColor);
        this.turntableGroup.add(this.currentModel);
        this.isPlaceholder = true;
        this.clips = [];
        this.activeClipName = null;
        this.statusCb({
          loading: false,
          hasModel: false,
          isPlaceholder: true,
          activeClip: null,
          availableClips: [],
          message: 'PRE-RIG PREVIEW • GLB NOT YET AVAILABLE',
        });
      },
    );
  }

  private clearCurrentModel(): void {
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

  private installLoadedModel(gltf: GLTF, _accentColor: string): void {
    this.clearCurrentModel();
    this.isPlaceholder = false;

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

    // Preserve V2 textures 100% faithfully: opaque, crisp anisotropy, subtle comic ink outline
    const localOutlineWidth = 0.0085 / Math.max(0.01, scale);
    const outlineMat = createOutlineMaterial(localOutlineWidth, 0x110f1a);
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
        obj.parent
      ) {
        try {
          if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
            const outline = new THREE.SkinnedMesh(obj.geometry, outlineMat);
            outline.bind(obj.skeleton, obj.bindMatrix);
            outline.userData.sdOutline = true;
            outline.frustumCulled = false;
            outlinesToAdd.push({ parent: obj.parent, mesh: outline });
          } else {
            const outline = new THREE.Mesh(obj.geometry, outlineMat);
            outline.position.copy(obj.position);
            outline.rotation.copy(obj.rotation);
            outline.scale.copy(obj.scale);
            outline.userData.sdOutline = true;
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

    if (this.isPlaceholder || !this.mixer || this.clips.length === 0) {
      this.statusCb({
        loading: false,
        hasModel: !this.isPlaceholder,
        isPlaceholder: this.isPlaceholder,
        activeClip: null,
        availableClips: names,
        message: this.isPlaceholder
          ? 'PRE-RIG PREVIEW • GLB PENDING'
          : `POSE PREVIEW: ${category.toUpperCase()}`,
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
      } else if (this.currentModel && this.isPlaceholder) {
        // Gentle stylized fallback pose bob when previewing placeholder
        const t = this.clock.elapsedTime;
        const bob = this.currentAnimCategory === 'jump' ? Math.abs(Math.sin(t * 4)) * 0.32 : Math.sin(t * 2.4) * 0.04;
        this.currentModel.position.y = bob;
        this.currentModel.rotation.x = this.currentAnimCategory === 'sprint' ? 0.22 : this.currentAnimCategory === 'swing' ? -0.18 : 0;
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
