import * as THREE from 'three';
import type { TraversalStyle } from '../types/game';

/** Poolable burst effect presets for combat, pickups, and traversal. */
export type BurstKind =
  | 'wood_shatter'
  | 'metal_sparks'
  | 'electric_blue'
  | 'vial_sparkle'
  | 'iso8_burst'
  | 'shield_shatter'
  | 'portal_warp'
  | 'punch_impact'
  | 'ring_burst'
  | 'dust_land'
  | 'slide_sparks'
  | 'enemy_knockback'
  | 'iso_overdrive';

/** Parameters updating the active character-themed web/energy tether. */
export interface TetherUpdateOptions {
  active: boolean;
  style: TraversalStyle;
  start: { x: number; y: number; z: number };
  end: { x: number; y: number; z: number };
  color?: string;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  gravity: number;
  baseScale: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  mat: THREE.MeshBasicMaterial;
}

const DEBRIS_POOL_SIZE = 150;
const SPARK_POOL_SIZE = 110;
const RING_POOL_SIZE = 16;

function createSpeedLinesTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;
    const count = 64;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ((i * 37) % 13) * 0.015;
      const innerR = 168 + ((i * 19) % 42);
      const outerR = 365;
      const halfSpread = 0.006 + ((i * 11) % 7) * 0.0018;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
      ctx.lineTo(cx + Math.cos(a - halfSpread) * outerR, cy + Math.sin(a - halfSpread) * outerR);
      ctx.lineTo(cx + Math.cos(a + halfSpread) * outerR, cy + Math.sin(a + halfSpread) * outerR);
      ctx.closePath();
      const alpha = 0.35 + ((i * 23) % 50) * 0.01;
      ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSparkTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const r = i % 2 === 0 ? 28 : 8;
      const x = cx + Math.cos(ang) * r;
      const y = cx + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled 3D VFX system for SpiderDash:
 * - Character-themed web, laser-web, glider, portal, and tentacle tether visuals
 * - Zero-GC pooled shatter debris, electric blue sparks, vial sparkles, and shockwave rings
 * - Subtle radial camera-edge speed lines overlay
 * - Normalized screen-space projection helper for comic word popups
 */
export class VfxManager {
  readonly group = new THREE.Group();

  private readonly debrisPool: DebrisParticle[] = [];
  private readonly sparkPool: DebrisParticle[] = [];
  private readonly ringPool: ShockwaveRing[] = [];
  private readonly debrisGroup = new THREE.Group();
  private readonly ringGroup = new THREE.Group();

  // Reusable tether visuals (zero allocations per frame).
  private readonly tetherGroup = new THREE.Group();
  private readonly webCoreMesh: THREE.Mesh;
  private readonly webOutlineMesh: THREE.Mesh;
  private readonly webGlowMesh: THREE.Mesh;
  private readonly webCoreMat: THREE.MeshBasicMaterial;
  private readonly webOutlineMat: THREE.MeshBasicMaterial;
  private readonly webGlowMat: THREE.MeshBasicMaterial;
  private readonly gliderLeftMesh: THREE.Mesh;
  private readonly gliderRightMesh: THREE.Mesh;
  private readonly gliderLeftCoreMesh: THREE.Mesh;
  private readonly gliderRightCoreMesh: THREE.Mesh;
  private readonly gliderMat: THREE.MeshBasicMaterial;
  private readonly gliderCoreMat: THREE.MeshBasicMaterial;
  private gliderAnchorZ = 0;
  private gliderRibbonLen = 3.0;
  private readonly portalRingStart: THREE.Mesh;
  private readonly portalRingEnd: THREE.Mesh;
  private readonly portalRingMat: THREE.MeshBasicMaterial;

  // Shared geometries & materials disposed together.
  private readonly plankGeo: THREE.BoxGeometry;
  private readonly sparkGeo: THREE.PlaneGeometry;
  private readonly shockGeo: THREE.RingGeometry;
  private readonly sparkTex: THREE.CanvasTexture;
  private readonly speedLinesTex: THREE.CanvasTexture;
  private readonly speedLinesMesh: THREE.Mesh;
  private readonly speedLinesMat: THREE.MeshBasicMaterial;
  private attachedCamera: THREE.Camera | null = null;
  private targetSpeedIntensity = 0;
  private currentSpeedIntensity = 0;

  // Scratch vectors to keep hot paths allocation-free.
  private readonly vStart = new THREE.Vector3();
  private readonly vEnd = new THREE.Vector3();
  private readonly vDir = new THREE.Vector3();
  private readonly vMid = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3(0, 1, 0);
  private readonly vProj = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly tmpColor = new THREE.Color();

  constructor() {
    this.group.name = 'SpiderDashVfxRoot';
    this.debrisGroup.name = 'VfxDebrisPool';
    this.ringGroup.name = 'VfxRingPool';
    this.tetherGroup.name = 'VfxTether';
    this.group.add(this.debrisGroup, this.ringGroup, this.tetherGroup);

    this.plankGeo = new THREE.BoxGeometry(0.46, 0.14, 0.08);
    this.sparkGeo = new THREE.PlaneGeometry(0.32, 0.32);
    this.shockGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    this.sparkTex = createSparkTexture();
    this.speedLinesTex = createSpeedLinesTexture();

    // Debris pool (wood planks, metal chunks, turret bits).
    for (let i = 0; i < DEBRIS_POOL_SIZE; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#ffcf24',
        roughness: 0.45,
        metalness: 0.15,
      });
      const mesh = new THREE.Mesh(this.plankGeo, mat);
      mesh.visible = false;
      this.debrisGroup.add(mesh);
      this.debrisPool.push({
        mesh,
        active: false,
        age: 0,
        life: 0.6,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        gravity: 26,
        baseScale: 1,
      });
    }

    // Sparkle / hit star pool.
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#fff480',
        map: this.sparkTex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.visible = false;
      this.debrisGroup.add(mesh);
      this.sparkPool.push({
        mesh,
        active: false,
        age: 0,
        life: 0.45,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        gravity: 4,
        baseScale: 1,
      });
    }

    // Shockwave / portal ring pool.
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#4de8ff',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.shockGeo, mat);
      mesh.visible = false;
      this.ringGroup.add(mesh);
      this.ringPool.push({
        mesh,
        active: false,
        age: 0,
        life: 0.4,
        startScale: 0.3,
        endScale: 2.5,
        mat,
      });
    }

    // Tether line components (unit height cylinder aligned between start -> end).
    const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8, 1);
    this.webCoreMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
    this.webOutlineMat = new THREE.MeshBasicMaterial({ color: '#111118', side: THREE.BackSide });
    this.webGlowMat = new THREE.MeshBasicMaterial({
      color: '#ff2244',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.webCoreMesh = new THREE.Mesh(unitCyl, this.webCoreMat);
    this.webOutlineMesh = new THREE.Mesh(unitCyl, this.webOutlineMat);
    this.webGlowMesh = new THREE.Mesh(unitCyl, this.webGlowMat);
    this.tetherGroup.add(this.webOutlineMesh, this.webCoreMesh, this.webGlowMesh);

    // After rotation.x = +PI/2, local -Y (radiusBottom) sits at nozzle (-Z) and local +Y (radiusTop) trails rearward (+Z).
    const ribbonGeo = new THREE.CylinderGeometry(0.015, 0.105, 1, 8, 1);
    this.gliderMat = new THREE.MeshBasicMaterial({
      color: '#59ff38',
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.gliderLeftMesh = new THREE.Mesh(ribbonGeo, this.gliderMat);
    this.gliderRightMesh = new THREE.Mesh(ribbonGeo, this.gliderMat);
    this.gliderLeftMesh.renderOrder = 6;
    this.gliderRightMesh.renderOrder = 6;

    const gliderCoreGeo = new THREE.CylinderGeometry(0.008, 0.052, 1, 8, 1);
    this.gliderCoreMat = new THREE.MeshBasicMaterial({
      color: '#d9ff9e',
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.gliderLeftCoreMesh = new THREE.Mesh(gliderCoreGeo, this.gliderCoreMat);
    this.gliderRightCoreMesh = new THREE.Mesh(gliderCoreGeo, this.gliderCoreMat);
    this.gliderLeftCoreMesh.renderOrder = 7;
    this.gliderRightCoreMesh.renderOrder = 7;

    this.tetherGroup.add(
      this.gliderLeftMesh,
      this.gliderRightMesh,
      this.gliderLeftCoreMesh,
      this.gliderRightCoreMesh,
    );

    const pRingGeo = new THREE.TorusGeometry(0.55, 0.08, 8, 24);
    this.portalRingMat = new THREE.MeshBasicMaterial({
      color: '#a366ff',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.portalRingStart = new THREE.Mesh(pRingGeo, this.portalRingMat);
    this.portalRingEnd = new THREE.Mesh(pRingGeo, this.portalRingMat);
    this.tetherGroup.add(this.portalRingStart, this.portalRingEnd);
    this.tetherGroup.visible = false;

    // Camera-attached radial speed lines overlay plane.
    const speedGeo = new THREE.PlaneGeometry(3.4, 2.2);
    this.speedLinesMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      map: this.speedLinesTex,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });
    this.speedLinesMesh = new THREE.Mesh(speedGeo, this.speedLinesMat);
    this.speedLinesMesh.position.set(0, 0, -1.05);
    this.speedLinesMesh.renderOrder = 999;
    this.speedLinesMesh.frustumCulled = false;
    this.speedLinesMesh.visible = false;
  }

  /** Attaches the subtle radial speed-lines overlay to the camera. */
  attachCameraOverlay(camera: THREE.Camera): void {
    if (this.attachedCamera === camera) return;
    if (this.attachedCamera) {
      this.attachedCamera.remove(this.speedLinesMesh);
    }
    camera.add(this.speedLinesMesh);
    this.attachedCamera = camera;
  }

  /** Sets desired radial speed-lines intensity (0 = hidden, 1 = intense launch/near miss). */
  setSpeedLinesIntensity(intensity: number, colorHex = '#ffffff'): void {
    this.targetSpeedIntensity = Math.max(0, Math.min(1, intensity));
    this.speedLinesMat.color.set(colorHex);
  }

  /** Updates the character-themed web, laser-web, glider, portal, or tentacle tether. */
  updateTether(opts: TetherUpdateOptions): void {
    if (!opts.active) {
      this.tetherGroup.visible = false;
      return;
    }

    this.vStart.set(opts.start.x, opts.start.y, opts.start.z);
    this.vEnd.set(opts.end.x, opts.end.y, opts.end.z);
    this.vDir.subVectors(this.vEnd, this.vStart);
    const len = Math.max(0.05, this.vDir.length());
    this.vMid.addVectors(this.vStart, this.vEnd).multiplyScalar(0.5);
    this.vDir.normalize();
    this.quat.setFromUnitVectors(this.vUp, this.vDir);

    this.tetherGroup.visible = true;
    const isGlider = opts.style === 'glider';
    const isPortal = opts.style === 'portal';
    const isLaser = opts.style === 'laser_web';
    const isTentacle = opts.style === 'tentacle';

    this.webCoreMesh.visible = !isGlider && !isPortal;
    this.webOutlineMesh.visible = !isGlider && !isPortal;
    this.webGlowMesh.visible = isLaser;
    this.gliderLeftMesh.visible = isGlider;
    this.gliderRightMesh.visible = isGlider;
    this.gliderLeftCoreMesh.visible = isGlider;
    this.gliderRightCoreMesh.visible = isGlider;
    this.portalRingStart.visible = isPortal;
    this.portalRingEnd.visible = isPortal;

    if (isGlider) {
      const ribbonLen = Math.min(7.2, Math.max(0.8, len));
      const coreLen = ribbonLen * 0.58;
      const nozzleOffsetZ = 0.22;
      const nozzleOffsetY = -0.03;
      const wingHalfSpanX = 0.42;

      this.gliderAnchorZ = this.vStart.z + nozzleOffsetZ;
      this.gliderRibbonLen = ribbonLen;
      this.gliderMat.color.set(opts.color ?? '#59ff38');

      this.gliderLeftMesh.position.set(
        this.vStart.x - wingHalfSpanX,
        this.vStart.y + nozzleOffsetY,
        this.gliderAnchorZ + ribbonLen * 0.5,
      );
      this.gliderRightMesh.position.set(
        this.vStart.x + wingHalfSpanX,
        this.vStart.y + nozzleOffsetY,
        this.gliderAnchorZ + ribbonLen * 0.5,
      );
      this.gliderLeftMesh.rotation.set(Math.PI * 0.5, 0, 0);
      this.gliderRightMesh.rotation.set(Math.PI * 0.5, 0, 0);
      this.gliderLeftMesh.scale.set(1, ribbonLen, 1);
      this.gliderRightMesh.scale.set(1, ribbonLen, 1);

      this.gliderLeftCoreMesh.position.set(
        this.vStart.x - wingHalfSpanX,
        this.vStart.y + nozzleOffsetY,
        this.gliderAnchorZ + coreLen * 0.5,
      );
      this.gliderRightCoreMesh.position.set(
        this.vStart.x + wingHalfSpanX,
        this.vStart.y + nozzleOffsetY,
        this.gliderAnchorZ + coreLen * 0.5,
      );
      this.gliderLeftCoreMesh.rotation.set(Math.PI * 0.5, 0, 0);
      this.gliderRightCoreMesh.rotation.set(Math.PI * 0.5, 0, 0);
      this.gliderLeftCoreMesh.scale.set(1, coreLen, 1);
      this.gliderRightCoreMesh.scale.set(1, coreLen, 1);
      return;
    }

    if (isPortal) {
      this.portalRingMat.color.set(opts.color ?? '#9d6dff');
      this.portalRingStart.position.copy(this.vStart);
      this.portalRingEnd.position.copy(this.vEnd);
      this.portalRingStart.lookAt(this.vEnd);
      this.portalRingEnd.lookAt(this.vStart);
      return;
    }

    const radius = isTentacle ? 0.095 : isLaser ? 0.042 : 0.025;
    const resolvedColor = isLaser
      ? '#ff2244'
      : opts.style === 'web'
        ? '#f8fafc'
        : (opts.color ?? (isTentacle ? '#7e8a9c' : '#f8fafc'));
    this.webCoreMat.color.set(resolvedColor);
    this.webCoreMesh.position.copy(this.vMid);
    this.webCoreMesh.quaternion.copy(this.quat);
    this.webCoreMesh.scale.set(radius, len, radius);

    this.webOutlineMesh.position.copy(this.vMid);
    this.webOutlineMesh.quaternion.copy(this.quat);
    const outlineMul = isLaser ? 1.55 : isTentacle ? 1.35 : 1.62;
    this.webOutlineMesh.scale.set(radius * outlineMul, len, radius * outlineMul);

    if (isLaser) {
      this.webGlowMat.color.set('#ff2244');
      this.webGlowMesh.position.copy(this.vMid);
      this.webGlowMesh.quaternion.copy(this.quat);
      this.webGlowMesh.scale.set(radius * 3.1, len, radius * 3.1);
    }
  }

  /** Emits pooled comic shatter debris, sparks, or pickup sparkles. */
  emitBurst(
    kind: BurstKind,
    position: { x: number; y: number; z: number },
    count?: number,
    colorOverride?: string,
  ): void {
    switch (kind) {
      case 'wood_shatter':
        this.spawnDebris(position, count ?? 12, colorOverride ?? '#ffd124', '#18181f', 1.15, 7.5, 26, 0.7);
        this.spawnSparks(position, 6, '#fff29e', 5.5, 0.35);
        this.emitShockwave(position, '#ffd124', 1.9, 0.28);
        break;
      case 'metal_sparks':
        this.spawnDebris(position, count ?? 8, colorOverride ?? '#5f7082', '#c73a32', 0.8, 8.5, 28, 0.62);
        this.spawnSparks(position, 10, '#ffae33', 9.0, 0.34);
        break;
      case 'electric_blue':
        this.spawnDebris(position, count ?? 10, colorOverride ?? '#2882d6', '#ffd242', 0.95, 8.8, 26, 0.65);
        this.spawnSparks(position, 12, '#5ce6ff', 10.5, 0.36);
        this.emitShockwave(position, '#2fd8ff', 2.4, 0.32);
        break;
      case 'vial_sparkle':
        this.spawnSparks(position, count ?? 6, colorOverride ?? '#ffe842', 4.5, 0.4);
        break;
      case 'iso8_burst':
        this.spawnSparks(position, count ?? 12, colorOverride ?? '#7bf2ff', 6.5, 0.48);
        this.emitShockwave(position, '#b86bff', 2.1, 0.38);
        break;
      case 'shield_shatter':
        this.spawnDebris(position, count ?? 14, colorOverride ?? '#35caff', '#aef2ff', 0.82, 8.2, 18, 0.56);
        this.spawnSparks(position, 10, '#9bf0ff', 7.5, 0.38);
        this.emitShockwave(position, '#25c8ff', 2.9, 0.36);
        break;
      case 'portal_warp':
        this.spawnSparks(position, count ?? 12, colorOverride ?? '#d66bff', 6.8, 0.45);
        this.emitShockwave(position, '#5ef0ff', 3.4, 0.42);
        break;
      case 'punch_impact':
        this.spawnSparks(position, count ?? 9, colorOverride ?? '#ffe052', 8.0, 0.28);
        this.emitShockwave(position, '#ffffff', 1.75, 0.22);
        break;
      case 'ring_burst':
        this.spawnSparks(position, count ?? 10, colorOverride ?? '#ffd845', 6.2, 0.44);
        this.emitShockwave(position, '#ffe46b', 3.1, 0.36);
        break;
      case 'dust_land':
        this.spawnSparks(position, count ?? 6, colorOverride ?? '#e8dec8', 3.8, 0.32);
        break;
      case 'slide_sparks':
        this.spawnSlideSparks(position, count ?? 6, colorOverride ?? '#ffbe30', '#fff8d6');
        break;
      case 'enemy_knockback':
        this.spawnDebris(position, count ?? 10, colorOverride ?? '#3b4454', '#c42336', 0.92, 9.8, 25, 0.58);
        this.spawnSparks(position, 9, '#ffe838', 10.5, 0.3);
        this.spawnSparks(position, 6, '#ff3344', 11.5, 0.28);
        this.spawnSparks(position, 5, '#ffffff', 9.0, 0.22);
        this.emitShockwave(position, '#ffdf38', 2.8, 0.24);
        break;
      case 'iso_overdrive':
        this.spawnSparks(position, count ?? 20, colorOverride ?? '#d45aff', 11.5, 0.52);
        this.spawnSparks(position, 10, '#ffffff', 9.2, 0.34);
        this.spawnSparks(position, 10, '#ff47d1', 10.2, 0.46);
        this.emitShockwave(position, '#c940ff', 4.6, 0.44);
        this.emitShockwave(position, '#ffffff', 3.1, 0.28);
        break;
    }
  }

  /** Emits an expanding glowing shockwave or portal warp ring. */
  emitShockwave(
    position: { x: number; y: number; z: number },
    color = '#4de8ff',
    maxRadius = 2.4,
    durationSec = 0.32,
  ): void {
    const slot = this.ringPool.find((r) => !r.active) ?? this.ringPool[0];
    slot.active = true;
    slot.age = 0;
    slot.life = Math.max(0.08, durationSec);
    slot.startScale = 0.28;
    slot.endScale = maxRadius;
    slot.mat.color.set(color);
    slot.mat.opacity = 0.92;
    slot.mesh.position.set(position.x, position.y, position.z);
    slot.mesh.rotation.set(0, 0, Math.random() * Math.PI);
    slot.mesh.scale.setScalar(slot.startScale);
    slot.mesh.visible = true;
  }

  /** Pulses a bright swing ring highlight when a web anchor grabs. */
  emitSwingAnchorPulse(position: { x: number; y: number; z: number }, color = '#ffffff'): void {
    this.emitShockwave(position, color, 1.35, 0.25);
  }

  private spawnDebris(
    pos: { x: number; y: number; z: number },
    count: number,
    colorA: string,
    colorB: string,
    scale: number,
    speed: number,
    gravity: number,
    life: number,
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.debrisPool.length && spawned < count; i++) {
      const p = this.debrisPool[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.life = life * (0.75 + Math.random() * 0.45);
      p.gravity = gravity;
      p.baseScale = scale * (0.65 + Math.random() * 0.65);

      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.75);
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.5 + Math.random() * speed * 0.85;
      p.vz = Math.sin(ang) * spd;
      p.rx = (Math.random() - 0.5) * 14;
      p.ry = (Math.random() - 0.5) * 14;
      p.rz = (Math.random() - 0.5) * 14;

      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.7,
        pos.y + Math.random() * 0.6,
        pos.z + (Math.random() - 0.5) * 0.5,
      );
      p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      p.mesh.scale.set(p.baseScale, p.baseScale * 0.9, p.baseScale);
      const mat = p.mesh.material as THREE.MeshStandardMaterial;
      mat.color.copy(this.tmpColor.set(spawned % 2 === 0 ? colorA : colorB));
      p.mesh.visible = true;
      spawned++;
    }
  }

  private spawnSparks(
    pos: { x: number; y: number; z: number },
    count: number,
    color: string,
    speed: number,
    life: number,
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.sparkPool.length && spawned < count; i++) {
      const p = this.sparkPool[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.life = life * (0.7 + Math.random() * 0.55);
      p.gravity = 3.5;
      p.baseScale = 0.75 + Math.random() * 0.75;

      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      p.vx = Math.cos(ang) * spd;
      p.vy = (Math.random() - 0.15) * speed * 0.9;
      p.vz = Math.sin(ang) * spd;
      p.rx = 0;
      p.ry = 0;
      p.rz = (Math.random() - 0.5) * 10;

      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.35,
        pos.y + Math.random() * 0.35,
        pos.z + (Math.random() - 0.5) * 0.35,
      );
      p.mesh.scale.setScalar(p.baseScale);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.set(color);
      mat.opacity = 1;
      p.mesh.visible = true;
      spawned++;
    }
  }

  private spawnSlideSparks(
    pos: { x: number; y: number; z: number },
    count: number,
    colorA: string,
    colorB: string,
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.sparkPool.length && spawned < count; i++) {
      const p = this.sparkPool[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.life = 0.16 + Math.random() * 0.12;
      p.gravity = 9.5;
      p.baseScale = 0.42 + Math.random() * 0.3;

      p.vx = (Math.random() - 0.5) * 2.8;
      p.vy = 0.8 + Math.random() * 2.1;
      // Trail backward low along the deck opposite hero travel direction (-Z).
      p.vz = 2.8 + Math.random() * 4.2;
      p.rx = 0;
      p.ry = 0;
      p.rz = (Math.random() - 0.5) * 14;

      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.52,
        pos.y + 0.06 + Math.random() * 0.14,
        pos.z + 0.18 + Math.random() * 0.32,
      );
      p.mesh.scale.setScalar(p.baseScale);
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.set(spawned % 3 === 0 ? colorB : colorA);
      mat.opacity = 1;
      p.mesh.visible = true;
      spawned++;
    }
  }

  /** Projects a 3D world position to normalized [0..1, 0..1] screen coords for comic popups. */
  projectToScreen(
    worldPos: { x: number; y: number; z: number },
    camera: THREE.Camera,
  ): { x: number; y: number; visible: boolean } {
    this.vProj.set(worldPos.x, worldPos.y, worldPos.z).project(camera);
    const inFront = this.vProj.z >= -1 && this.vProj.z <= 1;
    const x = Math.max(0.08, Math.min(0.92, (this.vProj.x + 1) * 0.5));
    const y = Math.max(0.1, Math.min(0.88, (-this.vProj.y + 1) * 0.5));
    return { x, y, visible: inFront };
  }

  /** Advances all active particles, shockwave rings, and speed-lines overlay. */
  update(dt: number, elapsedSec: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    for (let i = 0; i < this.debrisPool.length; i++) {
      const p = this.debrisPool[i];
      if (!p.active) continue;
      p.age += safeDt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= p.gravity * safeDt;
      p.mesh.position.x += p.vx * safeDt;
      p.mesh.position.y += p.vy * safeDt;
      p.mesh.position.z += p.vz * safeDt;
      p.mesh.rotation.x += p.rx * safeDt;
      p.mesh.rotation.y += p.ry * safeDt;
      p.mesh.rotation.z += p.rz * safeDt;
      const fade = 1 - p.age / p.life;
      p.mesh.scale.setScalar(p.baseScale * (0.35 + 0.65 * fade));
    }

    const camQuat = this.attachedCamera?.quaternion;
    for (let i = 0; i < this.sparkPool.length; i++) {
      const p = this.sparkPool[i];
      if (!p.active) continue;
      p.age += safeDt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= p.gravity * safeDt;
      p.mesh.position.x += p.vx * safeDt;
      p.mesh.position.y += p.vy * safeDt;
      p.mesh.position.z += p.vz * safeDt;
      if (camQuat) {
        p.mesh.quaternion.copy(camQuat);
        p.mesh.rotateZ(p.rz * p.age);
      } else {
        p.mesh.rotation.z += p.rz * safeDt;
      }
      const k = p.age / p.life;
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - k * k;
      p.mesh.scale.setScalar(p.baseScale * (1 - 0.55 * k));
    }

    for (let i = 0; i < this.ringPool.length; i++) {
      const r = this.ringPool[i];
      if (!r.active) continue;
      r.age += safeDt;
      if (r.age >= r.life) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const k = r.age / r.life;
      const easeOut = 1 - (1 - k) * (1 - k);
      const s = r.startScale + (r.endScale - r.startScale) * easeOut;
      r.mesh.scale.setScalar(s);
      if (camQuat) {
        r.mesh.quaternion.copy(camQuat);
      }
      r.mat.opacity = (1 - k) * 0.9;
    }

    // Pulse radial speed lines smoothly.
    const rate = this.targetSpeedIntensity > this.currentSpeedIntensity ? 12 : 6;
    this.currentSpeedIntensity += (this.targetSpeedIntensity - this.currentSpeedIntensity) * (1 - Math.exp(-safeDt * rate));
    if (this.currentSpeedIntensity > 0.01) {
      this.speedLinesMesh.visible = true;
      this.speedLinesMat.opacity = this.currentSpeedIntensity * 0.42;
      this.speedLinesMesh.rotation.z = Math.sin(elapsedSec * 22.0) * 0.04;
      const scalePulse = 1.0 + Math.sin(elapsedSec * 31.0) * 0.035;
      this.speedLinesMesh.scale.set(scalePulse, scalePulse, 1);
    } else {
      this.speedLinesMesh.visible = false;
    }

    if (this.portalRingStart.visible) {
      this.portalRingStart.rotation.z += safeDt * 6.0;
      this.portalRingEnd.rotation.z -= safeDt * 6.0;
    }

    if (this.tetherGroup.visible && this.gliderLeftMesh.visible) {
      const pulseLen = 0.94 + Math.sin(elapsedSec * 38.0) * 0.07 + Math.sin(elapsedSec * 67.0) * 0.04;
      const pulseRad = 0.94 + Math.sin(elapsedSec * 44.0) * 0.09;
      const outerLen = this.gliderRibbonLen * pulseLen;
      const coreLen = outerLen * 0.58;

      this.gliderLeftMesh.scale.set(pulseRad, outerLen, pulseRad);
      this.gliderRightMesh.scale.set(pulseRad, outerLen, pulseRad);
      this.gliderLeftMesh.position.z = this.gliderAnchorZ + outerLen * 0.5;
      this.gliderRightMesh.position.z = this.gliderAnchorZ + outerLen * 0.5;

      const coreRad = 0.92 + Math.sin(elapsedSec * 52.0) * 0.1;
      this.gliderLeftCoreMesh.scale.set(coreRad, coreLen, coreRad);
      this.gliderRightCoreMesh.scale.set(coreRad, coreLen, coreRad);
      this.gliderLeftCoreMesh.position.z = this.gliderAnchorZ + coreLen * 0.5;
      this.gliderRightCoreMesh.position.z = this.gliderAnchorZ + coreLen * 0.5;

      this.gliderMat.opacity = 0.62 + Math.sin(elapsedSec * 48.0) * 0.11;
      this.gliderCoreMat.opacity = 0.78 + Math.sin(elapsedSec * 61.0) * 0.14;
    }
  }

  /** Immediately hides all active particles, shockwaves, tethers, and speed lines. */
  clear(): void {
    for (const p of this.debrisPool) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const p of this.sparkPool) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const r of this.ringPool) {
      r.active = false;
      r.mesh.visible = false;
    }
    this.tetherGroup.visible = false;
    this.targetSpeedIntensity = 0;
    this.currentSpeedIntensity = 0;
    this.speedLinesMesh.visible = false;
  }

  /** Disposes all GPU geometries, materials, and textures cleanly. */
  dispose(): void {
    this.clear();
    if (this.attachedCamera) {
      this.attachedCamera.remove(this.speedLinesMesh);
      this.attachedCamera = null;
    }
    for (const p of this.debrisPool) (p.mesh.material as THREE.Material).dispose();
    for (const p of this.sparkPool) (p.mesh.material as THREE.Material).dispose();
    for (const r of this.ringPool) r.mat.dispose();
    this.plankGeo.dispose();
    this.sparkGeo.dispose();
    this.shockGeo.dispose();
    this.sparkTex.dispose();
    this.speedLinesTex.dispose();
    this.speedLinesMat.dispose();
    this.speedLinesMesh.geometry.dispose();
    this.webCoreMesh.geometry.dispose();
    this.webCoreMat.dispose();
    this.webOutlineMat.dispose();
    this.webGlowMat.dispose();
    this.gliderLeftMesh.geometry.dispose();
    this.gliderMat.dispose();
    this.gliderLeftCoreMesh.geometry.dispose();
    this.gliderCoreMat.dispose();
    this.portalRingStart.geometry.dispose();
    this.portalRingMat.dispose();
  }
}
