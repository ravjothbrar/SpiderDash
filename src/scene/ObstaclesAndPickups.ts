import * as THREE from 'three';
import type {
  BossSnapshot,
  ObstacleEntity,
  ObstacleKind,
  PickupEntity,
  PickupKind,
} from '../types/game';

interface PooledEntry<K extends string> {
  kind: K;
  group: THREE.Group;
  active: boolean;
  entityId: number;
  sparkLines?: THREE.LineSegments;
  rotor?: THREE.Object3D;
  reticle?: THREE.Object3D;
  chevron?: THREE.Object3D;
  flame?: THREE.Object3D;
  plume?: THREE.Object3D;
  halo?: THREE.Object3D;
  groundMarker?: THREE.Group;
  groundBeam?: THREE.Mesh;
  counterHalo?: THREE.Group;
}

/** Elastic ease-out curve with ~1.07 overshoot peak around t=0.61. */
function backOutOvershoot(t: number): number {
  const c1 = 1.38;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

function makeHazardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffd019';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#15151d';
    for (let x = -128; x < 384; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 24, 0);
      ctx.lineTo(x + 72, 128);
      ctx.lineTo(x + 48, 128);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#111118';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 120);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeRedWhiteStripeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#dc2626';
    for (let x = -128; x < 256; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 18, 0);
      ctx.lineTo(x + 74, 128);
      ctx.lineTo(x + 56, 128);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#111118';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 120, 120);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeCrackedDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const cx = 128;
    const cy = 128;
    ctx.strokeStyle = '#141219';
    ctx.fillStyle = 'rgba(22, 18, 28, 0.35)';
    ctx.beginPath();
    ctx.arc(cx, cy, 86, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
      ctx.lineTo(cx + Math.cos(a + 0.16) * 112, cy + Math.sin(a + 0.16) * 112);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeBoost2xTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffcb1f';
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#12121a';
    ctx.stroke();
    ctx.font = '900 58px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.strokeText('2X', 64, 68);
    ctx.fillText('2X', 64, 68);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeBossDangerStripTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(255, 28, 58, 0.36)';
    ctx.fillRect(0, 0, 128, 256);
    // Bold bright lane border stripes.
    ctx.fillStyle = '#ffdf38';
    ctx.fillRect(0, 0, 10, 256);
    ctx.fillRect(118, 0, 10, 256);
    // High-contrast warning chevrons pointing toward the player (+Y in UV scrolls down).
    ctx.strokeStyle = '#ffec4a';
    ctx.lineWidth = 14;
    ctx.lineCap = 'square';
    for (let y = -32; y < 320; y += 64) {
      ctx.beginPath();
      ctx.moveTo(18, y);
      ctx.lineTo(64, y + 32);
      ctx.lineTo(110, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 4;
    for (let y = -32; y < 320; y += 64) {
      ctx.beginPath();
      ctx.moveTo(22, y + 6);
      ctx.lineTo(64, y + 36);
      ctx.lineTo(106, y + 6);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3.2);
  tex.needsUpdate = true;
  return tex;
}

function makeBossSafeStripTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(32, 238, 122, 0.2)';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#38ff98';
    ctx.fillRect(0, 0, 8, 128);
    ctx.fillRect(120, 0, 8, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled comic-outlined 3D meshes for every ObstacleKind, PickupKind,
 * boss projectile, and pulsing lane telegraph ground marker.
 */
export class ObstaclesAndPickups {
  readonly group = new THREE.Group();

  private readonly obstaclePools = new Map<ObstacleKind, PooledEntry<ObstacleKind>[]>();
  private readonly pickupPools = new Map<PickupKind, PooledEntry<PickupKind>[]>();

  // Shared comic-ink materials (low draw calls, zero per-frame allocation).
  private readonly inkMat = new THREE.MeshBasicMaterial({ color: '#0d0c14', side: THREE.BackSide });
  private readonly redPipeMat = new THREE.MeshStandardMaterial({ color: '#de2b38', roughness: 0.35, metalness: 0.32 });
  private readonly darkSteelMat = new THREE.MeshStandardMaterial({ color: '#2b3342', roughness: 0.42, metalness: 0.65 });
  private readonly gunmetalMat = new THREE.MeshStandardMaterial({ color: '#3b4454', roughness: 0.38, metalness: 0.58 });
  private readonly turretBlueMat = new THREE.MeshStandardMaterial({ color: '#1b60ba', roughness: 0.28, metalness: 0.68 });
  private readonly turretRedMat = new THREE.MeshStandardMaterial({ color: '#c42336', roughness: 0.3, metalness: 0.62 });
  private readonly turretArmorTrimMat = new THREE.MeshStandardMaterial({ color: '#1e2636', roughness: 0.38, metalness: 0.78 });
  private readonly amberGlowMat = new THREE.MeshBasicMaterial({ color: '#ffc828' });
  private readonly laserRedMat = new THREE.MeshBasicMaterial({ color: '#ff2442' });
  private readonly electricBlueMat = new THREE.MeshBasicMaterial({ color: '#5ce6ff' });
  private readonly hazardTex = makeHazardTexture();
  private readonly hazardMat: THREE.MeshStandardMaterial;
  private readonly redWhiteStripeTex = makeRedWhiteStripeTexture();
  private readonly redWhiteStripeMat: THREE.MeshStandardMaterial;
  private readonly crackedTex = makeCrackedDecalTexture();
  private readonly crackedMat: THREE.MeshBasicMaterial;
  private readonly boostTex = makeBoost2xTexture();
  private readonly boostMat: THREE.MeshBasicMaterial;
  private readonly vialLiquidMat = new THREE.MeshStandardMaterial({
    color: '#ffd600',
    emissive: '#ff9500',
    emissiveIntensity: 0.35,
    roughness: 0.22,
    metalness: 0.08,
    toneMapped: false,
  });
  private readonly vialGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffaa00',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly isoVialLiquidMat = new THREE.MeshStandardMaterial({
    color: '#c940ff',
    emissive: '#9214ff',
    emissiveIntensity: 0.55,
    roughness: 0.18,
    metalness: 0.1,
    toneMapped: false,
  });
  private readonly isoVialGlowMat = new THREE.MeshBasicMaterial({
    color: '#d45aff',
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly isoVialCoreMat = new THREE.MeshBasicMaterial({
    color: '#f5b8ff',
  });
  private readonly flameOuterMat = new THREE.MeshBasicMaterial({
    color: '#ff6a00',
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly flameInnerMat = new THREE.MeshBasicMaterial({
    color: '#fff04d',
  });
  private readonly toxicGasMat = new THREE.MeshBasicMaterial({
    color: '#48ff3c',
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  private readonly toxicGasInnerMat = new THREE.MeshBasicMaterial({
    color: '#c8ff6e',
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  private readonly vialSpecMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.92,
  });
  private readonly reticleMat = new THREE.MeshBasicMaterial({
    color: '#ff2240',
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private readonly mineCoreMat = new THREE.MeshStandardMaterial({
    color: '#ff3322',
    emissive: '#ff1100',
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.2,
  });
  private readonly mineSpikeMat = new THREE.MeshStandardMaterial({
    color: '#ff7314',
    emissive: '#ff3800',
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.35,
  });
  private lastBoost2xActive: boolean | null = null;
  private readonly chromeMat = new THREE.MeshStandardMaterial({ color: '#d7e0eb', roughness: 0.18, metalness: 0.88 });
  private readonly goldMat = new THREE.MeshStandardMaterial({
    color: '#ffd236',
    roughness: 0.2,
    metalness: 0.82,
    emissive: '#ff9d00',
    emissiveIntensity: 0.35,
  });
  private readonly iso8Mat = new THREE.MeshStandardMaterial({
    color: '#4de8ff',
    emissive: '#9b4dff',
    emissiveIntensity: 0.55,
    roughness: 0.15,
    metalness: 0.35,
  });
  private readonly shieldOrbMat = new THREE.MeshBasicMaterial({
    color: '#1fc4ff',
    transparent: true,
    opacity: 0.78,
  });
  private readonly pumpkinMat = new THREE.MeshStandardMaterial({
    color: '#ff6a00',
    emissive: '#ff3800',
    emissiveIntensity: 1.15,
    roughness: 0.25,
    toneMapped: false,
  });
  private readonly bossPumpkinGreenMat = new THREE.MeshBasicMaterial({
    color: '#59ff38',
    toneMapped: false,
  });
  private readonly bossWhiteCoreMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    toneMapped: false,
  });
  private readonly bossLaserMat = new THREE.MeshBasicMaterial({
    color: '#ff1f40',
    toneMapped: false,
  });
  private readonly bossCounterCyanMat = new THREE.MeshBasicMaterial({
    color: '#48f5ff',
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  private readonly bossCounterGoldMat = new THREE.MeshBasicMaterial({
    color: '#ffe133',
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  private readonly voidMat = new THREE.MeshBasicMaterial({ color: '#0c0814' });
  private readonly portalHaloMat = new THREE.MeshBasicMaterial({
    color: '#d278ff',
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  // Boss telegraph lane ground warning strips + safe lane contrast strips + overhead beam warning.
  private readonly telegraphGroup = new THREE.Group();
  private readonly telegraphStrips: THREE.Mesh[] = [];
  private readonly safeStrips: THREE.Mesh[] = [];
  private readonly dangerStripTex = makeBossDangerStripTexture();
  private readonly safeStripTex = makeBossSafeStripTexture();
  private readonly telegraphMat: THREE.MeshBasicMaterial;
  private readonly safeStripMat: THREE.MeshBasicMaterial;
  private readonly overheadBarGroup = new THREE.Group();
  private readonly overheadBarMat = new THREE.MeshBasicMaterial({
    color: '#ff2442',
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly groundMarkerMats: THREE.MeshBasicMaterial[] = [];

  constructor() {
    this.group.name = 'SpiderDashEntitiesRoot';
    this.hazardMat = new THREE.MeshStandardMaterial({
      map: this.hazardTex,
      roughness: 0.5,
      metalness: 0.12,
    });
    this.redWhiteStripeMat = new THREE.MeshStandardMaterial({
      map: this.redWhiteStripeTex,
      roughness: 0.45,
      metalness: 0.15,
    });
    this.crackedMat = new THREE.MeshBasicMaterial({
      map: this.crackedTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.boostMat = new THREE.MeshBasicMaterial({ map: this.boostTex, side: THREE.DoubleSide });
    this.telegraphMat = new THREE.MeshBasicMaterial({
      map: this.dangerStripTex,
      color: '#ff2b4a',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.safeStripMat = new THREE.MeshBasicMaterial({
      map: this.safeStripTex,
      color: '#34ff92',
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    // Pre-build 3 scrolling red/gold danger strips + 3 emerald safe-lane strips covering 0..28m ahead.
    const stripGeo = new THREE.PlaneGeometry(2.35, 28);
    const safeGeo = new THREE.PlaneGeometry(2.2, 28);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(stripGeo, this.telegraphMat);
      m.rotation.x = -Math.PI * 0.5;
      m.renderOrder = 2;
      m.visible = false;
      this.telegraphGroup.add(m);
      this.telegraphStrips.push(m);

      const s = new THREE.Mesh(safeGeo, this.safeStripMat);
      s.rotation.x = -Math.PI * 0.5;
      s.renderOrder = 1;
      s.visible = false;
      this.telegraphGroup.add(s);
      this.safeStrips.push(s);
    }

    // Elevated crimson laser warning bar spanning all 3 lanes for Spider-Man 2099's overhead beam.
    const beamMesh = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.24, 0.22), this.overheadBarMat);
    const coreLine = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.08, 0.26), this.bossWhiteCoreMat);
    this.overheadBarGroup.add(beamMesh, coreLine);
    this.overheadBarGroup.visible = false;
    this.telegraphGroup.add(this.overheadBarGroup);

    this.group.add(this.telegraphGroup);
  }

  private attachBossGroundMarker(
    parent: THREE.Group,
    colorHex: string,
  ): { groundMarker: THREE.Group; groundBeam: THREE.Mesh } {
    const marker = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.groundMarkerMats.push(outerMat, beamMat);

    const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.92, 24), outerMat);
    outerRing.rotation.x = -Math.PI * 0.5;
    outerRing.renderOrder = 3;
    const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.36, 18), this.bossWhiteCoreMat);
    innerRing.rotation.x = -Math.PI * 0.5;
    innerRing.position.y = 0.01;
    innerRing.renderOrder = 4;
    marker.add(outerRing, innerRing);

    const groundBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 1, 10), beamMat);
    groundBeam.position.y = 0.5;
    marker.add(groundBeam);

    parent.add(marker);
    return { groundMarker: marker, groundBeam };
  }

  private attachCounterHalo(parent: THREE.Group, yOffset: number): THREE.Group {
    const halo = new THREE.Group();
    halo.position.y = yOffset;
    const outer = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.11, 8, 26), this.bossCounterCyanMat);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.075, 8, 22), this.bossCounterGoldMat);
    inner.rotation.y = Math.PI * 0.5;
    const cross = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.055, 6, 20), this.bossWhiteCoreMat);
    cross.rotation.x = Math.PI * 0.35;
    halo.add(outer, inner, cross);
    halo.visible = false;
    parent.add(halo);
    return halo;
  }

  private addOutlined(
    parent: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    rot?: [number, number, number],
    outlineScale = 1.07,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.castShadow = true;
    const ink = new THREE.Mesh(geo, this.inkMat);
    ink.position.copy(mesh.position);
    ink.rotation.copy(mesh.rotation);
    ink.scale.setScalar(outlineScale);
    parent.add(mesh, ink);
    return mesh;
  }

  private createObstacleMesh(kind: ObstacleKind): PooledEntry<ObstacleKind> {
    const g = new THREE.Group();
    g.name = `Obs_${kind}`;
    let sparkLines: THREE.LineSegments | undefined;
    let rotor: THREE.Object3D | undefined;
    let reticle: THREE.Object3D | undefined;
    let chevron: THREE.Object3D | undefined;
    let flame: THREE.Object3D | undefined;
    let plume: THREE.Object3D | undefined;
    let groundMarker: THREE.Group | undefined;
    let groundBeam: THREE.Mesh | undefined;
    let counterHalo: THREE.Group | undefined;

    switch (kind) {
      case 'barrier_low': {
        // Low riveted Twin Red Pipe Barrier with red/white caution stripe feet (image_3.png).
        const pipeGeo = new THREE.CylinderGeometry(0.145, 0.145, 2.28, 12);
        this.addOutlined(g, pipeGeo, this.redPipeMat, [0, 0.78, 0], [0, 0, Math.PI * 0.5], 1.12);
        this.addOutlined(g, pipeGeo, this.redPipeMat, [0, 0.42, 0], [0, 0, Math.PI * 0.5], 1.12);
        const collarGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.16, 12);
        this.addOutlined(g, collarGeo, this.redPipeMat, [0, 0.78, 0], [0, 0, Math.PI * 0.5], 1.1);
        this.addOutlined(g, collarGeo, this.redPipeMat, [0, 0.42, 0], [0, 0, Math.PI * 0.5], 1.1);
        const footGeo = new THREE.BoxGeometry(0.32, 0.88, 0.42);
        this.addOutlined(g, footGeo, this.redWhiteStripeMat, [-0.96, 0.44, 0], undefined, 1.07);
        this.addOutlined(g, footGeo, this.redWhiteStripeMat, [0.96, 0.44, 0], undefined, 1.07);
        const baseGeo = new THREE.BoxGeometry(0.42, 0.12, 0.56);
        this.addOutlined(g, baseGeo, this.darkSteelMat, [-0.96, 0.06, 0]);
        this.addOutlined(g, baseGeo, this.darkSteelMat, [0.96, 0.06, 0]);
        const capGeo = new THREE.BoxGeometry(0.36, 0.14, 0.48);
        this.addOutlined(g, capGeo, this.darkSteelMat, [-0.96, 0.94, 0]);
        this.addOutlined(g, capGeo, this.darkSteelMat, [0.96, 0.94, 0]);
        break;
      }
      case 'barrier_high': {
        // Overhead caution steel beam filling collider y=1.05..2.10 with wide open slide-under gap!
        const beamGeo = new THREE.BoxGeometry(2.44, 0.95, 0.36);
        this.addOutlined(g, beamGeo, this.hazardMat, [0, 1.545, 0], undefined, 1.045);
        const lipGeo = new THREE.BoxGeometry(2.46, 0.08, 0.4);
        const botLip = new THREE.Mesh(lipGeo, this.amberGlowMat);
        botLip.position.set(0, 1.09, 0);
        const topCap = this.addOutlined(g, lipGeo, this.darkSteelMat, [0, 2.06, 0], undefined, 1.05);
        topCap.castShadow = false;
        g.add(botLip);
        const postGeo = new THREE.BoxGeometry(0.14, 2.1, 0.18);
        this.addOutlined(g, postGeo, this.darkSteelMat, [-1.2, 1.05, 0]);
        this.addOutlined(g, postGeo, this.darkSteelMat, [1.2, 1.05, 0]);
        break;
      }
      case 'laser_beam': {
        // Overhead glowing red Oscorp Laser Gate (slide underneath!).
        const postGeo = new THREE.BoxGeometry(0.28, 2.35, 0.34);
        this.addOutlined(g, postGeo, this.darkSteelMat, [-1.16, 1.18, 0]);
        this.addOutlined(g, postGeo, this.darkSteelMat, [1.16, 1.18, 0]);
        const emitterGeo = new THREE.SphereGeometry(0.14, 8, 8);
        this.addOutlined(g, emitterGeo, this.amberGlowMat, [-1.02, 1.48, 0]);
        this.addOutlined(g, emitterGeo, this.amberGlowMat, [1.02, 1.48, 0]);
        const laserGeo = new THREE.CylinderGeometry(0.085, 0.085, 2.16, 8);
        const bar1 = new THREE.Mesh(laserGeo, this.laserRedMat);
        bar1.rotation.z = Math.PI * 0.5;
        bar1.position.set(0, 1.42, 0);
        const bar2 = new THREE.Mesh(laserGeo, this.laserRedMat);
        bar2.rotation.z = Math.PI * 0.5;
        bar2.position.set(0, 1.88, 0);
        g.add(bar1, bar2);
        break;
      }
      case 'turret_blue':
      case 'turret_red': {
        // Badass twin-core segmented Oscorp Mech-Turret with armored pods, recessed amber cores, exhausts & crackling arcs!
        const isBlue = kind === 'turret_blue';
        const bodyMat = isBlue ? this.turretBlueMat : this.turretRedMat;

        const decal = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), this.crackedMat);
        decal.rotation.x = -Math.PI * 0.5;
        decal.position.y = 0.025;
        g.add(decal);

        // Heavy beveled octagonal base plinth + cross-bridge chassis.
        const baseGeo = new THREE.CylinderGeometry(0.95, 1.18, 0.34, 8);
        this.addOutlined(g, baseGeo, this.turretArmorTrimMat, [0, 0.17, 0], [0, Math.PI / 8, 0], 1.055);
        const bridgeGeo = new THREE.BoxGeometry(1.66, 0.42, 0.96);
        this.addOutlined(g, bridgeGeo, this.darkSteelMat, [0, 0.52, 0], undefined, 1.055);
        const crossBandGeo = new THREE.BoxGeometry(1.16, 0.16, 0.46);
        this.addOutlined(g, crossBandGeo, this.turretArmorTrimMat, [0, 1.08, 0], undefined, 1.06);

        // Twin tall segmented armored metallic vertical pods side-by-side.
        const lowerPodGeo = new THREE.CylinderGeometry(0.35, 0.42, 0.72, 8);
        const collarGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.14, 8);
        const upperPodGeo = new THREE.CylinderGeometry(0.29, 0.37, 0.62, 8);
        const capGeo = new THREE.CylinderGeometry(0.18, 0.3, 0.2, 8);
        const antennaGeo = new THREE.CylinderGeometry(0.025, 0.045, 0.42, 6);
        const bezelGeo = new THREE.BoxGeometry(0.34, 0.44, 0.14);
        const coreBarGeo = new THREE.BoxGeometry(0.2, 0.32, 0.08);
        const slitGeo = new THREE.BoxGeometry(0.26, 0.09, 0.1);
        const exhaustGeo = new THREE.CylinderGeometry(0.085, 0.115, 0.58, 8);
        const exhaustRimGeo = new THREE.CylinderGeometry(0.098, 0.098, 0.07, 8);

        for (const side of [-1, 1] as const) {
          const px = side * 0.52;
          // Lower & upper segmented armored barrels.
          this.addOutlined(g, lowerPodGeo, bodyMat, [px, 0.7, 0], [0, Math.PI / 8, 0], 1.07);
          this.addOutlined(g, collarGeo, this.turretArmorTrimMat, [px, 1.09, 0], [0, Math.PI / 8, 0], 1.07);
          this.addOutlined(g, upperPodGeo, bodyMat, [px, 1.44, 0], [0, Math.PI / 8, 0], 1.07);
          this.addOutlined(g, capGeo, this.turretArmorTrimMat, [px, 1.84, 0], [0, Math.PI / 8, 0], 1.07);
          this.addOutlined(g, antennaGeo, this.gunmetalMat, [px + side * 0.1, 2.08, -0.08], undefined, 1.12);

          // Recessed bright glowing amber-gold power core + upper visor slit on front (+Z).
          this.addOutlined(g, bezelGeo, this.turretArmorTrimMat, [px, 1.24, 0.34], undefined, 1.06);
          const core = new THREE.Mesh(coreBarGeo, this.amberGlowMat);
          core.position.set(px, 1.24, 0.39);
          const slit = new THREE.Mesh(slitGeo, this.amberGlowMat);
          slit.position.set(px, 1.56, 0.32);
          g.add(core, slit);

          // Rear bezel & core glow too so silhouette reads crisp from all angles.
          this.addOutlined(g, bezelGeo, this.turretArmorTrimMat, [px, 1.24, -0.34], undefined, 1.06);
          const coreBack = new THREE.Mesh(coreBarGeo, this.amberGlowMat);
          coreBack.position.set(px, 1.24, -0.39);
          g.add(coreBack);

          // Angled side exhaust pipes flaring outward-back.
          this.addOutlined(
            g,
            exhaustGeo,
            this.gunmetalMat,
            [px + side * 0.42, 1.42, -0.16],
            [-0.24, 0, -side * 0.46],
            1.09,
          );
          const rim = new THREE.Mesh(exhaustRimGeo, this.amberGlowMat);
          rim.position.set(px + side * 0.54, 1.67, -0.22);
          rim.rotation.set(-0.24, 0, -side * 0.46);
          g.add(rim);
        }

        // Dual jagged crackling electric arcs leaping between the twin tall pods (10 connected segments = 20 verts).
        const pts = new Float32Array(20 * 3);
        const arcGeo = new THREE.BufferGeometry();
        arcGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
        sparkLines = new THREE.LineSegments(
          arcGeo,
          isBlue ? this.electricBlueMat : this.amberGlowMat,
        );
        sparkLines.position.set(0, 1.38, 0.16);
        g.add(sparkLines);
        break;
      }
      case 'drone_hover': {
        // Sleek comic jetpack fire-trooper / hover-unit with animated thruster flame cones & target ring!
        const dronePivot = new THREE.Group();

        // Armored torso & beveled chest harness.
        const torsoGeo = new THREE.BoxGeometry(0.68, 0.72, 0.44);
        this.addOutlined(dronePivot, torsoGeo, this.gunmetalMat, [0, 0.08, 0], [0.22, 0, 0], 1.07);
        const chestGeo = new THREE.BoxGeometry(0.52, 0.34, 0.16);
        this.addOutlined(dronePivot, chestGeo, this.turretRedMat, [0, 0.18, 0.24], [0.22, 0, 0], 1.07);
        const coreGeo = new THREE.BoxGeometry(0.24, 0.14, 0.08);
        const core = new THREE.Mesh(coreGeo, this.amberGlowMat);
        core.position.set(0, 0.2, 0.33);
        core.rotation.x = 0.22;
        dronePivot.add(core);

        // Shoulder armor pauldrons & swept stabilizer wings.
        const shGeo = new THREE.BoxGeometry(0.28, 0.26, 0.36);
        this.addOutlined(dronePivot, shGeo, this.turretRedMat, [-0.46, 0.32, 0], [0.2, 0, 0.22]);
        this.addOutlined(dronePivot, shGeo, this.turretRedMat, [0.46, 0.32, 0], [0.2, 0, -0.22]);
        const wingGeo = new THREE.BoxGeometry(0.92, 0.11, 0.38);
        this.addOutlined(dronePivot, wingGeo, this.darkSteelMat, [-0.82, 0.26, -0.18], [0.1, -0.18, 0.34]);
        this.addOutlined(dronePivot, wingGeo, this.darkSteelMat, [0.82, 0.26, -0.18], [0.1, 0.18, -0.34]);
        const wingTrimGeo = new THREE.BoxGeometry(0.58, 0.07, 0.14);
        const wtL = new THREE.Mesh(wingTrimGeo, this.amberGlowMat);
        wtL.position.set(-0.95, 0.33, -0.22);
        wtL.rotation.set(0.1, -0.18, 0.34);
        const wtR = new THREE.Mesh(wingTrimGeo, this.amberGlowMat);
        wtR.position.set(0.95, 0.33, -0.22);
        wtR.rotation.set(0.1, 0.18, -0.34);
        dronePivot.add(wtL, wtR);

        // Compact hovering legs/greaves trailing downward slightly.
        const legGeo = new THREE.BoxGeometry(0.2, 0.5, 0.22);
        this.addOutlined(dronePivot, legGeo, this.darkSteelMat, [-0.18, -0.44, -0.06], [0.35, 0, -0.06]);
        this.addOutlined(dronePivot, legGeo, this.darkSteelMat, [0.18, -0.44, -0.06], [0.35, 0, 0.06]);

        // Armored helmet & glowing crimson visor.
        const headGeo = new THREE.SphereGeometry(0.23, 12, 10);
        this.addOutlined(dronePivot, headGeo, this.turretArmorTrimMat, [0, 0.62, 0.08], undefined, 1.09);
        const visorGeo = new THREE.BoxGeometry(0.32, 0.11, 0.14);
        const visor = new THREE.Mesh(visorGeo, this.laserRedMat);
        visor.position.set(0, 0.6, 0.26);
        dronePivot.add(visor);

        // Twin rear jetpack thruster pods + animated orange/yellow flame exhaust cones underneath!
        const podGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.58, 10);
        this.addOutlined(dronePivot, podGeo, this.turretArmorTrimMat, [-0.28, 0.12, -0.32]);
        this.addOutlined(dronePivot, podGeo, this.turretArmorTrimMat, [0.28, 0.12, -0.32]);

        const flameGrp = new THREE.Group();
        const outerFlameGeo = new THREE.ConeGeometry(0.17, 0.92, 8);
        const innerFlameGeo = new THREE.ConeGeometry(0.095, 0.56, 8);
        for (const fx of [-0.28, 0.28]) {
          const outer = new THREE.Mesh(outerFlameGeo, this.flameOuterMat);
          outer.rotation.x = Math.PI;
          outer.position.set(fx, -0.62, -0.32);
          const inner = new THREE.Mesh(innerFlameGeo, this.flameInnerMat);
          inner.rotation.x = Math.PI;
          inner.position.set(fx, -0.46, -0.32);
          flameGrp.add(outer, inner);
        }
        dronePivot.add(flameGrp);
        dronePivot.position.y = 1.5;
        g.add(dronePivot);
        rotor = dronePivot;
        flame = flameGrp;

        // Subtle airborne amber/red target ring framing the hover-trooper.
        const airRet = new THREE.Group();
        airRet.position.set(0, 1.52, 0.52);
        const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.04, 6, 24), this.reticleMat);
        const innerArc = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.028, 6, 20), this.amberGlowMat);
        airRet.add(outerRing, innerArc);
        g.add(airRet);
        reticle = airRet;
        break;
      }
      case 'block_full': {
        // Bold armored Oscorp Trooper/Enforcer with pulsing red slide-kick reticle + downward chevron!
        const thug = new THREE.Group();
        // Sturdy wide combat stance boots & armored greaves.
        const bootGeo = new THREE.BoxGeometry(0.32, 0.22, 0.44);
        this.addOutlined(thug, bootGeo, this.turretArmorTrimMat, [-0.26, 0.11, 0.04]);
        this.addOutlined(thug, bootGeo, this.turretArmorTrimMat, [0.26, 0.11, 0.04]);
        const legGeo = new THREE.BoxGeometry(0.29, 0.56, 0.32);
        this.addOutlined(thug, legGeo, this.darkSteelMat, [-0.24, 0.48, 0], [0, 0, -0.06]);
        this.addOutlined(thug, legGeo, this.darkSteelMat, [0.24, 0.48, 0], [0, 0, 0.06]);
        const kneeGeo = new THREE.BoxGeometry(0.28, 0.18, 0.14);
        this.addOutlined(thug, kneeGeo, this.turretRedMat, [-0.23, 0.48, 0.18]);
        this.addOutlined(thug, kneeGeo, this.turretRedMat, [0.23, 0.48, 0.18]);

        // Broad armored torso & beveled riot shield chest plate.
        const torsoGeo = new THREE.BoxGeometry(0.92, 0.82, 0.56);
        this.addOutlined(thug, torsoGeo, this.gunmetalMat, [0, 1.12, 0], undefined, 1.06);
        const beltGeo = new THREE.BoxGeometry(0.86, 0.16, 0.58);
        this.addOutlined(thug, beltGeo, this.turretArmorTrimMat, [0, 0.78, 0]);
        const chestPlateGeo = new THREE.BoxGeometry(0.68, 0.56, 0.2);
        this.addOutlined(thug, chestPlateGeo, this.darkSteelMat, [0, 1.16, 0.28], undefined, 1.06);
        const chestStripeGeo = new THREE.BoxGeometry(0.54, 0.18, 0.08);
        const chestStripe = new THREE.Mesh(chestStripeGeo, this.amberGlowMat);
        chestStripe.position.set(0, 1.24, 0.38);
        thug.add(chestStripe);

        // Bold crimson armored shoulder pauldrons & braced arms.
        const shGeo = new THREE.BoxGeometry(0.4, 0.34, 0.54);
        this.addOutlined(thug, shGeo, this.turretRedMat, [-0.62, 1.38, 0.02], [0, 0, 0.18], 1.07);
        this.addOutlined(thug, shGeo, this.turretRedMat, [0.62, 1.38, 0.02], [0, 0, -0.18], 1.07);
        const armGeo = new THREE.BoxGeometry(0.28, 0.64, 0.32);
        this.addOutlined(thug, armGeo, this.gunmetalMat, [-0.66, 0.94, 0.16], [-0.52, 0, 0.08]);
        this.addOutlined(thug, armGeo, this.gunmetalMat, [0.66, 0.94, 0.16], [-0.52, 0, -0.08]);
        const gauntGeo = new THREE.BoxGeometry(0.32, 0.26, 0.36);
        this.addOutlined(thug, gauntGeo, this.turretArmorTrimMat, [-0.64, 0.72, 0.34]);
        this.addOutlined(thug, gauntGeo, this.turretArmorTrimMat, [0.64, 0.72, 0.34]);

        // Armored helmet with crest & menacing glowing crimson visor.
        const headGeo = new THREE.SphereGeometry(0.27, 12, 10);
        this.addOutlined(thug, headGeo, this.darkSteelMat, [0, 1.76, 0], undefined, 1.08);
        const crestGeo = new THREE.BoxGeometry(0.14, 0.16, 0.42);
        this.addOutlined(thug, crestGeo, this.turretRedMat, [0, 1.98, -0.02]);
        const visorGeo = new THREE.BoxGeometry(0.38, 0.13, 0.18);
        const visor = new THREE.Mesh(visorGeo, this.laserRedMat);
        visor.position.set(0, 1.76, 0.21);
        thug.add(visor);
        g.add(thug);
        rotor = thug;

        // Pulsing red comic slide-kick target reticle ring hovering at waist/chest level.
        const retGrp = new THREE.Group();
        retGrp.position.set(0, 1.04, 0.56);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.048, 6, 24), this.reticleMat);
        const tickH = new THREE.BoxGeometry(0.22, 0.06, 0.04);
        const tickV = new THREE.BoxGeometry(0.06, 0.22, 0.04);
        const tL = new THREE.Mesh(tickH, this.reticleMat);
        tL.position.set(-0.52, 0, 0);
        const tR = new THREE.Mesh(tickH, this.reticleMat);
        tR.position.set(0.52, 0, 0);
        const tT = new THREE.Mesh(tickV, this.reticleMat);
        tT.position.set(0, 0.52, 0);
        const tB = new THREE.Mesh(tickV, this.reticleMat);
        tB.position.set(0, -0.52, 0);
        retGrp.add(ring, tL, tR, tT, tB);
        g.add(retGrp);
        reticle = retGrp;

        // Crisp downward chevron cue indicating SWIPE DOWN TO SLIDE-KICK.
        const chevGrp = new THREE.Group();
        chevGrp.position.set(0, 1.56, 0.58);
        const legC = new THREE.BoxGeometry(0.32, 0.085, 0.04);
        const cL = new THREE.Mesh(legC, this.reticleMat);
        cL.position.set(-0.1, 0, 0);
        cL.rotation.z = -0.68;
        const cR = new THREE.Mesh(legC, this.reticleMat);
        cR.position.set(0.1, 0, 0);
        cR.rotation.z = 0.68;
        chevGrp.add(cL, cR);
        g.add(chevGrp);
        chevron = chevGrp;
        break;
      }
      case 'ac_unit': {
        // Tall solid full-lane industrial HVAC blocker (must switch lanes — no crawl gap, too tall to jump!).
        const baseGeo = new THREE.BoxGeometry(1.88, 2.55, 1.05);
        this.addOutlined(g, baseGeo, this.chromeMat, [0, 1.275, 0], undefined, 1.045);
        const stripeGeo = new THREE.BoxGeometry(1.94, 0.34, 1.1);
        this.addOutlined(g, stripeGeo, this.hazardMat, [0, 0.38, 0], undefined, 1.03);
        const topStripe = new THREE.Mesh(stripeGeo, this.hazardMat);
        topStripe.position.set(0, 2.22, 0);
        g.add(topStripe);
        const grilleGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.14, 10);
        const grille = new THREE.Mesh(grilleGeo, this.darkSteelMat);
        grille.position.set(0, 1.48, 0.52);
        grille.rotation.x = Math.PI * 0.5;
        const fan = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.12), this.amberGlowMat);
        fan.position.set(0, 1.48, 0.58);
        g.add(grille, fan);
        rotor = fan;
        const acMarker = this.attachBossGroundMarker(g, '#ffae00');
        groundMarker = acMarker.groundMarker;
        groundBeam = acMarker.groundBeam;
        groundMarker.visible = false;
        counterHalo = this.attachCounterHalo(g, 1.25);
        break;
      }
      case 'billboard': {
        const frameGeo = new THREE.BoxGeometry(2.4, 1.4, 0.26);
        this.addOutlined(g, frameGeo, this.hazardMat, [0, 1.68, 0], undefined, 1.05);
        const poleGeo = new THREE.BoxGeometry(0.2, 2.2, 0.22);
        this.addOutlined(g, poleGeo, this.darkSteelMat, [-0.95, 1.1, 0]);
        this.addOutlined(g, poleGeo, this.darkSteelMat, [0.95, 1.1, 0]);
        break;
      }
      case 'vent_steam': {
        const baseGeo = new THREE.BoxGeometry(1.32, 0.92, 1.32);
        this.addOutlined(g, baseGeo, this.chromeMat, [0, 0.46, 0]);
        const grateGeo = new THREE.BoxGeometry(1.06, 0.08, 1.06);
        this.addOutlined(g, grateGeo, this.darkSteelMat, [0, 0.93, 0]);
        const slitGeo = new THREE.BoxGeometry(0.92, 0.09, 0.14);
        for (const sz of [-0.3, 0, 0.3]) {
          const slit = new THREE.Mesh(slitGeo, this.toxicGasMat);
          slit.position.set(0, 0.96, sz);
          g.add(slit);
        }
        const pipeGeo = new THREE.TorusGeometry(0.42, 0.22, 8, 12, Math.PI);
        this.addOutlined(g, pipeGeo, this.pumpkinMat, [0, 0.92, 0.22], [0, Math.PI * 0.5, 0]);

        // Vivid rising neon-green toxic gas plume puffs above the vent grate.
        const plumeGrp = new THREE.Group();
        plumeGrp.position.set(0, 0.98, 0);
        const puffGeo = new THREE.IcosahedronGeometry(0.32, 1);
        for (let i = 0; i < 6; i++) {
          const puff = new THREE.Mesh(puffGeo, i % 2 === 0 ? this.toxicGasMat : this.toxicGasInnerMat);
          puff.position.set(
            ((i % 3) - 1) * 0.24,
            0.25 + i * 0.34,
            (i % 2 === 0 ? 1 : -1) * 0.12,
          );
          puff.scale.setScalar(0.75 + (i % 3) * 0.22);
          plumeGrp.add(puff);
        }
        g.add(plumeGrp);
        plume = plumeGrp;
        break;
      }
      case 'pumpkin_bomb': {
        const pivot = new THREE.Group();
        pivot.position.y = 0.72;
        const sphereGeo = new THREE.SphereGeometry(0.68, 16, 14);
        this.addOutlined(pivot, sphereGeo, this.pumpkinMat, [0, 0, 0], undefined, 1.09);
        // Neon-green Jack-o'-lantern stem & glowing eyes facing player (+Z).
        this.addOutlined(pivot, new THREE.CylinderGeometry(0.08, 0.14, 0.28, 7), this.bossPumpkinGreenMat, [0, 0.72, 0]);
        const eyeGeo = new THREE.ConeGeometry(0.14, 0.2, 4);
        const eyeL = new THREE.Mesh(eyeGeo, this.bossPumpkinGreenMat);
        eyeL.position.set(-0.24, 0.16, 0.58);
        eyeL.rotation.set(Math.PI * 0.5, 0, 0.25);
        const eyeR = new THREE.Mesh(eyeGeo, this.bossPumpkinGreenMat);
        eyeR.position.set(0.24, 0.16, 0.58);
        eyeR.rotation.set(Math.PI * 0.5, 0, -0.25);
        const grin = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.1), this.bossPumpkinGreenMat);
        grin.position.set(0, -0.14, 0.62);
        // Dual counter-rotating bright amber & neon-green energy rings.
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.085, 8, 22), this.bossCounterGoldMat);
        const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.065, 8, 20), this.bossPumpkinGreenMat);
        ring2.rotation.x = Math.PI * 0.5;
        pivot.add(eyeL, eyeR, grin, ring, ring2);
        g.add(pivot);
        rotor = pivot;
        const pMarker = this.attachBossGroundMarker(g, '#ff7b00');
        groundMarker = pMarker.groundMarker;
        groundBeam = pMarker.groundBeam;
        counterHalo = this.attachCounterHalo(g, 0.72);
        break;
      }
      case 'spot_portal': {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 24), this.voidMat);
        disc.position.y = 0.92;
        const haloGrp = new THREE.Group();
        haloGrp.position.y = 0.92;
        const innerWhite = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.085, 8, 26), this.bossWhiteCoreMat);
        const outerViolet = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.15, 8, 26), this.portalHaloMat);
        haloGrp.add(innerWhite, outerViolet);
        g.add(disc, haloGrp);
        rotor = haloGrp;
        const sMarker = this.attachBossGroundMarker(g, '#c864ff');
        groundMarker = sMarker.groundMarker;
        groundBeam = sMarker.groundBeam;
        counterHalo = this.attachCounterHalo(g, 0.92);
        break;
      }
      case 'portal_hazard': {
        // Unmistakable spinning neon-crimson/orange spiky energy mine contrasting against bright portal rings!
        const minePivot = new THREE.Group();
        minePivot.position.y = 0.92;
        const coreGeo = new THREE.OctahedronGeometry(0.42, 0);
        this.addOutlined(minePivot, coreGeo, this.mineCoreMat, [0, 0, 0], undefined, 1.12);

        const spikeGeo = new THREE.ConeGeometry(0.155, 0.72, 4);
        const spikeSpecs: Array<[[number, number, number], [number, number, number]]> = [
          [[0, 0.56, 0], [0, 0, 0]],
          [[0, -0.56, 0], [Math.PI, 0, 0]],
          [[0.56, 0, 0], [0, 0, -Math.PI * 0.5]],
          [[-0.56, 0, 0], [0, 0, Math.PI * 0.5]],
          [[0, 0, 0.56], [Math.PI * 0.5, 0, 0]],
          [[0, 0, -0.56], [-Math.PI * 0.5, 0, 0]],
        ];
        for (const [pos, rot] of spikeSpecs) {
          this.addOutlined(minePivot, spikeGeo, this.mineSpikeMat, pos, rot, 1.14);
        }

        const warnRing = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.08, 8, 24), this.laserRedMat);
        const warnRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.055, 6, 22), this.amberGlowMat);
        warnRing2.rotation.x = Math.PI * 0.5;
        minePivot.add(warnRing, warnRing2);
        g.add(minePivot);
        rotor = minePivot;
        break;
      }
      case 'tentacle_slam': {
        const armGeo = new THREE.CylinderGeometry(0.3, 0.42, 2.35, 10);
        this.addOutlined(g, armGeo, this.gunmetalMat, [0, 0.95, 0], [0.45, 0, 0]);
        // Bright glowing golden-amber warning collar stripes along the mechanical tentacle.
        const bandGeo = new THREE.TorusGeometry(0.4, 0.075, 8, 16);
        for (const by of [0.55, 1.05, 1.5]) {
          const band = new THREE.Mesh(bandGeo, this.bossCounterGoldMat);
          band.position.set(0, by, (0.95 - by) * 0.45);
          band.rotation.x = Math.PI * 0.5 + 0.45;
          g.add(band);
        }
        const clawGeo = new THREE.ConeGeometry(0.24, 0.78, 6);
        this.addOutlined(g, clawGeo, this.bossCounterGoldMat, [-0.32, 0.36, 0.72], [1.1, 0, -0.35]);
        this.addOutlined(g, clawGeo, this.bossCounterGoldMat, [0.32, 0.36, 0.72], [1.1, 0, 0.35]);
        const tMarker = this.attachBossGroundMarker(g, '#ffae00');
        groundMarker = tMarker.groundMarker;
        groundBeam = tMarker.groundBeam;
        counterHalo = this.attachCounterHalo(g, 0.95);
        break;
      }
      case 'laser_web_wall': {
        const grid = new THREE.Group();
        const barGeo = new THREE.CylinderGeometry(0.095, 0.095, 2.3, 8);
        const coreGeo = new THREE.CylinderGeometry(0.036, 0.036, 2.32, 6);
        for (const y of [0.45, 0.95, 1.45, 1.95]) {
          const b = new THREE.Mesh(barGeo, this.bossLaserMat);
          b.rotation.z = Math.PI * 0.5;
          b.position.y = y;
          const core = new THREE.Mesh(coreGeo, this.bossWhiteCoreMat);
          core.rotation.z = Math.PI * 0.5;
          core.position.y = y;
          grid.add(b, core);
        }
        const diag1 = new THREE.Mesh(barGeo, this.bossLaserMat);
        diag1.position.y = 1.2;
        diag1.rotation.z = 0.72;
        const diag2 = new THREE.Mesh(barGeo, this.bossLaserMat);
        diag2.position.y = 1.2;
        diag2.rotation.z = -0.72;
        const diag1Core = new THREE.Mesh(coreGeo, this.bossWhiteCoreMat);
        diag1Core.position.y = 1.2;
        diag1Core.rotation.z = 0.72;
        const diag2Core = new THREE.Mesh(coreGeo, this.bossWhiteCoreMat);
        diag2Core.position.y = 1.2;
        diag2Core.rotation.z = -0.72;
        // Glowing corner emitter nodes.
        const emitterGeo = new THREE.SphereGeometry(0.16, 10, 8);
        for (const ex of [-1.1, 1.1]) {
          for (const ey of [0.45, 1.95]) {
            const em = new THREE.Mesh(emitterGeo, this.bossWhiteCoreMat);
            em.position.set(ex, ey, 0);
            grid.add(em);
          }
        }
        grid.add(diag1, diag2, diag1Core, diag2Core);
        g.add(grid);
        const lMarker = this.attachBossGroundMarker(g, '#ff2b4a');
        groundMarker = lMarker.groundMarker;
        groundBeam = lMarker.groundBeam;
        counterHalo = this.attachCounterHalo(g, 1.2);
        break;
      }
    }

    g.visible = false;
    this.group.add(g);
    return {
      kind,
      group: g,
      active: false,
      entityId: -1,
      sparkLines,
      rotor,
      reticle,
      chevron,
      flame,
      plume,
      groundMarker,
      groundBeam,
      counterHalo,
    };
  }

  private createPickupMesh(kind: PickupKind): PooledEntry<PickupKind> {
    const g = new THREE.Group();
    g.name = `Pickup_${kind}`;
    let rotor: THREE.Object3D | undefined;
    let halo: THREE.Object3D | undefined;

    switch (kind) {
      case 'vial':
      case 'vial_cluster': {
        // Vibrant glossy tilted glowing vial with bold comic ink outline, specular highlight strip & base halo ring!
        const inner = new THREE.Group();
        const tilt = new THREE.Group();
        tilt.rotation.z = 0.21; // ~12° stylish diagonal tilt preserved while spinning on Y!
        const cylGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.8, 12);
        this.addOutlined(tilt, cylGeo, this.vialLiquidMat, [0, 0, 0], undefined, 1.2);
        const capGeo = new THREE.CylinderGeometry(0.175, 0.175, 0.115, 12);
        this.addOutlined(tilt, capGeo, this.darkSteelMat, [0, 0.44, 0], undefined, 1.15);
        this.addOutlined(tilt, capGeo, this.darkSteelMat, [0, -0.44, 0], undefined, 1.15);
        const collarGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.05, 12);
        this.addOutlined(tilt, collarGeo, this.gunmetalMat, [0, 0.36, 0], undefined, 1.13);
        this.addOutlined(tilt, collarGeo, this.gunmetalMat, [0, -0.36, 0], undefined, 1.13);

        // Crisp glossy white specular highlight strip & catchlight dot on glass cylinder (front & back).
        const specStripGeo = new THREE.BoxGeometry(0.044, 0.46, 0.02);
        const specDotGeo = new THREE.BoxGeometry(0.046, 0.08, 0.02);
        const specF = new THREE.Mesh(specStripGeo, this.vialSpecMat);
        specF.position.set(-0.055, 0.06, 0.146);
        specF.rotation.y = -0.35;
        const dotF = new THREE.Mesh(specDotGeo, this.vialSpecMat);
        dotF.position.set(-0.055, -0.24, 0.146);
        dotF.rotation.y = -0.35;
        const specB = new THREE.Mesh(specStripGeo, this.vialSpecMat);
        specB.position.set(0.055, 0.06, -0.146);
        specB.rotation.y = -0.35;
        tilt.add(specF, dotF, specB);

        const glow = new THREE.Mesh(new THREE.CapsuleGeometry(0.195, 0.74, 6, 10), this.vialGlowMat);
        tilt.add(glow);
        inner.add(tilt);

        // Subtle glowing base halo ring lying flat beneath the tilted vial.
        const baseHalo = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.036, 6, 22), this.vialGlowMat);
        baseHalo.rotation.x = Math.PI * 0.5;
        baseHalo.position.y = -0.54;
        inner.add(baseHalo);

        if (kind === 'vial_cluster') {
          inner.scale.setScalar(1.22);
        }
        g.add(inner);
        rotor = inner;
        break;
      }
      case 'iso_vial': {
        // Radiant electric violet-purple ISO-Vial unmistakably distinct from yellow/blue vials even from 50m away!
        const inner = new THREE.Group();
        const tilt = new THREE.Group();
        tilt.rotation.z = 0.21;
        const cylGeo = new THREE.CylinderGeometry(0.175, 0.175, 0.9, 12);
        this.addOutlined(tilt, cylGeo, this.isoVialLiquidMat, [0, 0, 0], undefined, 1.22);
        const capGeo = new THREE.CylinderGeometry(0.205, 0.205, 0.13, 12);
        this.addOutlined(tilt, capGeo, this.darkSteelMat, [0, 0.49, 0], undefined, 1.16);
        this.addOutlined(tilt, capGeo, this.darkSteelMat, [0, -0.49, 0], undefined, 1.16);
        const collarGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.055, 12);
        this.addOutlined(tilt, collarGeo, this.gunmetalMat, [0, 0.4, 0], undefined, 1.14);
        this.addOutlined(tilt, collarGeo, this.gunmetalMat, [0, -0.4, 0], undefined, 1.14);

        const specStripGeo = new THREE.BoxGeometry(0.052, 0.52, 0.022);
        const specDotGeo = new THREE.BoxGeometry(0.054, 0.09, 0.022);
        const specF = new THREE.Mesh(specStripGeo, this.vialSpecMat);
        specF.position.set(-0.068, 0.07, 0.176);
        specF.rotation.y = -0.35;
        const dotF = new THREE.Mesh(specDotGeo, this.vialSpecMat);
        dotF.position.set(-0.068, -0.26, 0.176);
        dotF.rotation.y = -0.35;
        const specB = new THREE.Mesh(specStripGeo, this.vialSpecMat);
        specB.position.set(0.068, 0.07, -0.176);
        specB.rotation.y = -0.35;
        tilt.add(specF, dotF, specB);

        const glow = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.86, 6, 10), this.isoVialGlowMat);
        tilt.add(glow);
        inner.add(tilt);

        // Pulsing purple energy halo ring + orbiting tilted sparkle ring + floating diamond cores!
        const haloGrp = new THREE.Group();
        const baseHalo = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.048, 6, 24), this.isoVialGlowMat);
        baseHalo.rotation.x = Math.PI * 0.5;
        baseHalo.position.y = -0.62;
        const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.042, 6, 24), this.isoVialGlowMat);
        orbitRing.rotation.set(Math.PI * 0.34, 0.35, 0);
        const gemGeo = new THREE.OctahedronGeometry(0.145, 0);
        gemGeo.scale(0.85, 1.35, 0.85);
        const topGem = this.addOutlined(haloGrp, gemGeo, this.isoVialCoreMat, [0, 0.78, 0], undefined, 1.2);
        topGem.castShadow = false;
        const sideGemA = new THREE.Mesh(gemGeo, this.isoVialCoreMat);
        sideGemA.position.set(0.48, 0.18, 0);
        sideGemA.scale.setScalar(0.75);
        const sideGemB = new THREE.Mesh(gemGeo, this.isoVialCoreMat);
        sideGemB.position.set(-0.48, -0.12, 0);
        sideGemB.scale.setScalar(0.75);
        haloGrp.add(baseHalo, orbitRing, sideGemA, sideGemB);
        inner.add(haloGrp);

        g.add(inner);
        rotor = inner;
        halo = haloGrp;
        break;
      }
      case 'iso8': {
        // Glowing faceted cyan-violet ISO-8 diamond prism.
        const inner = new THREE.Group();
        const gemGeo = new THREE.OctahedronGeometry(0.44, 0);
        gemGeo.scale(0.82, 1.25, 0.82);
        this.addOutlined(inner, gemGeo, this.iso8Mat, [0, 0, 0], undefined, 1.12);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.04, 6, 20), this.electricBlueMat);
        ring.rotation.x = Math.PI * 0.35;
        inner.add(ring);
        g.add(inner);
        rotor = inner;
        break;
      }
      case 'golden_ring': {
        // Bright beveled Golden Swing Ring!
        const ring = new THREE.Group();
        const torusGeo = new THREE.TorusGeometry(1.75, 0.2, 12, 32);
        this.addOutlined(ring, torusGeo, this.goldMat, [0, 0, 0], undefined, 1.07);
        const innerShine = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.06, 8, 28), this.amberGlowMat);
        ring.add(innerShine);
        g.add(ring);
        rotor = ring;
        break;
      }
      case 'portal_orb': {
        const inner = new THREE.Group();
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.48, 16, 12), this.portalHaloMat);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.07, 8, 24), this.electricBlueMat);
        inner.add(orb, ring);
        g.add(inner);
        rotor = inner;
        break;
      }
      case 'shield': {
        const inner = new THREE.Group();
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.52, 16, 14), this.shieldOrbMat);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.055, 8, 24), this.electricBlueMat);
        inner.add(orb, ring);
        g.add(inner);
        rotor = inner;
        break;
      }
      case 'gauntlets': {
        const inner = new THREE.Group();
        const fistGeo = new THREE.OctahedronGeometry(0.36, 1);
        this.addOutlined(inner, fistGeo, this.chromeMat, [-0.22, 0, 0]);
        this.addOutlined(inner, fistGeo, this.chromeMat, [0.22, 0, 0]);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.05, 8, 24), this.electricBlueMat);
        inner.add(ring);
        g.add(inner);
        rotor = inner;
        break;
      }
      case 'magnet': {
        const inner = new THREE.Group();
        const uGeo = new THREE.TorusGeometry(0.36, 0.13, 8, 18, Math.PI);
        this.addOutlined(inner, uGeo, this.electricBlueMat, [0, -0.05, 0], [0, 0, Math.PI]);
        const tipGeo = new THREE.BoxGeometry(0.24, 0.2, 0.24);
        this.addOutlined(inner, tipGeo, this.redPipeMat, [-0.36, 0.06, 0]);
        this.addOutlined(inner, tipGeo, this.redPipeMat, [0.36, 0.06, 0]);
        g.add(inner);
        rotor = inner;
        break;
      }
      case 'slowmo': {
        const inner = new THREE.Group();
        const clockGeo = new THREE.TorusGeometry(0.46, 0.09, 8, 22);
        this.addOutlined(inner, clockGeo, this.electricBlueMat, [0, 0, 0]);
        const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.08), this.amberGlowMat);
        h1.position.y = 0.14;
        const h2 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.08), this.amberGlowMat);
        h2.position.x = 0.1;
        inner.add(h1, h2);
        g.add(inner);
        rotor = inner;
        break;
      }
      case 'boost2x': {
        const inner = new THREE.Group();
        const badge = new THREE.Mesh(new THREE.CircleGeometry(0.56, 22), this.boostMat);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.06, 8, 24), this.goldMat);
        inner.add(badge, rim);
        g.add(inner);
        rotor = inner;
        break;
      }
    }

    g.visible = false;
    this.group.add(g);
    return { kind, group: g, active: false, entityId: -1, rotor, halo };
  }

  private acquireObstacle(kind: ObstacleKind): PooledEntry<ObstacleKind> {
    let pool = this.obstaclePools.get(kind);
    if (!pool) {
      pool = [];
      this.obstaclePools.set(kind, pool);
    }
    const free = pool.find((p) => !p.active);
    if (free) {
      free.active = true;
      return free;
    }
    const created = this.createObstacleMesh(kind);
    created.active = true;
    pool.push(created);
    return created;
  }

  private acquirePickup(kind: PickupKind): PooledEntry<PickupKind> {
    let pool = this.pickupPools.get(kind);
    if (!pool) {
      pool = [];
      this.pickupPools.set(kind, pool);
    }
    const free = pool.find((p) => !p.active);
    if (free) {
      free.active = true;
      return free;
    }
    const created = this.createPickupMesh(kind);
    created.active = true;
    pool.push(created);
    return created;
  }

  /**
   * Updates all pooled obstacles and pickups to match the current WorldSnapshot.
   * Pass `originZ = snapshot.distance` to place entities relative to world Z=0 (`(z - originZ) * zSign`).
   */
  sync(
    obstacles: readonly ObstacleEntity[],
    pickups: readonly PickupEntity[],
    elapsedSec: number,
    laneWidth = 2.6,
    zSign: -1 | 1 = -1,
    originZ = 0,
    boost2xActive = false,
    deckY = 0,
  ): void {
    // Shift vial liquid & halo dynamically to electric neon blue while 2X boost is active.
    if (this.lastBoost2xActive !== boost2xActive) {
      this.lastBoost2xActive = boost2xActive;
      if (boost2xActive) {
        this.vialLiquidMat.color.set('#00dcff');
        this.vialLiquidMat.emissive.set('#0088ff');
        this.vialLiquidMat.emissiveIntensity = 0.42;
        this.vialGlowMat.color.set('#00b4ff');
        this.vialGlowMat.opacity = 0.38;
      } else {
        this.vialLiquidMat.color.set('#ffd600');
        this.vialLiquidMat.emissive.set('#ff9500');
        this.vialLiquidMat.emissiveIntensity = 0.35;
        this.vialGlowMat.color.set('#ffaa00');
        this.vialGlowMat.opacity = 0.34;
      }
    }

    // Reset active flags without reallocating.
    for (const pool of this.obstaclePools.values()) {
      for (const e of pool) e.active = false;
    }
    for (const pool of this.pickupPools.values()) {
      for (const e of pool) e.active = false;
    }

    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (obs.destroyed) continue;
      const entry = this.acquireObstacle(obs.kind);
      entry.entityId = obs.id;
      const x = obs.lane === 'all' ? 0 : obs.lane * laneWidth;
      let visualY = obs.y;
      if (!obs.isProjectile && obs.kind === 'barrier_high') {
        visualY = obs.y - 1.12;
      } else if (!obs.isProjectile && (obs.kind === 'laser_beam' || obs.kind === 'billboard')) {
        visualY = obs.y - 1.16;
      } else if (obs.isProjectile && obs.kind === 'laser_beam') {
        visualY = obs.y - 1.35;
      }
      entry.group.position.set(x, visualY, (obs.z - originZ) * zSign);

      // Dynamic elastic pop-up for approaching grounded rooftop/tunnel obstacles (34m..54m ahead).
      let popY = 1;
      if (obs.kind !== 'portal_hazard' && !obs.isProjectile) {
        const distAhead = obs.z - originZ;
        if (distAhead >= 54) {
          popY = 0.15;
        } else if (distAhead > 34) {
          const t = Math.max(0, Math.min(1, (54 - distAhead) / 20));
          popY = Math.max(0.15, backOutOvershoot(t));
        }
      }
      const isCounterProj = Boolean(obs.isProjectile && obs.requiresAttack);
      const projScale = isCounterProj ? 1.28 : obs.isProjectile && obs.kind === 'ac_unit' ? 1.18 : 1;
      entry.group.scale.set(
        obs.lane === 'all' ? Math.max(1, obs.widthLanes * 1.15) : projScale,
        popY * projScale,
        projScale,
      );
      entry.group.visible = true;

      if (entry.groundMarker) {
        const showMarker = Boolean(obs.isProjectile || obs.kind !== 'ac_unit');
        entry.groundMarker.visible = showMarker;
        if (showMarker) {
          const invScale = projScale > 0 ? 1 / projScale : 1;
          const relGroundY = (deckY - obs.y) * invScale + 0.08;
          entry.groundMarker.position.y = relGroundY;
          const pulse = 0.94 + Math.sin(elapsedSec * 12 + obs.id) * 0.12;
          entry.groundMarker.scale.set(pulse, 1, pulse);
          if (entry.groundBeam) {
            const beamHeight = Math.max(0.15, -relGroundY + 0.65);
            entry.groundBeam.scale.set(1, beamHeight, 1);
            entry.groundBeam.position.y = beamHeight * 0.5;
          }
        }
      }
      if (entry.counterHalo) {
        entry.counterHalo.visible = isCounterProj;
        if (isCounterProj) {
          const hp = 1 + Math.sin(elapsedSec * 14) * 0.12;
          entry.counterHalo.scale.setScalar(hp);
          entry.counterHalo.rotation.z = elapsedSec * 4.5;
          entry.counterHalo.rotation.y = elapsedSec * 3.1;
        }
      }

      if (entry.sparkLines) {
        const attr = entry.sparkLines.geometry.attributes.position as THREE.BufferAttribute;
        // Two jagged crackling electric arcs (5 connected segments each = 20 verts).
        const segsPerArc = 5;
        let vi = 0;
        for (let arc = 0; arc < 2; arc++) {
          const baseY = arc === 0 ? 0.16 : -0.18;
          const baseZ = arc === 0 ? 0.08 : -0.06;
          const freq = arc === 0 ? 44 : 37;
          for (let s = 0; s < segsPerArc; s++) {
            const t0 = s / segsPerArc;
            const t1 = (s + 1) / segsPerArc;
            const x0 = -0.44 + t0 * 0.88;
            const x1 = -0.44 + t1 * 0.88;
            const m0 = s === 0 ? 0 : 1;
            const m1 = s + 1 === segsPerArc ? 0 : 1;
            const y0 = baseY + Math.sin(elapsedSec * freq + s * 3.1 + arc * 2.2 + obs.id) * 0.18 * m0;
            const z0 = baseZ + Math.cos(elapsedSec * 31 + s * 2.4 + arc * 1.9 + obs.id) * 0.12 * m0;
            const y1 = baseY + Math.sin(elapsedSec * freq + (s + 1) * 3.1 + arc * 2.2 + obs.id) * 0.18 * m1;
            const z1 = baseZ + Math.cos(elapsedSec * 31 + (s + 1) * 2.4 + arc * 1.9 + obs.id) * 0.12 * m1;
            attr.setXYZ(vi++, x0, y0, z0);
            attr.setXYZ(vi++, x1, y1, z1);
          }
        }
        attr.needsUpdate = true;
      }
      if (entry.rotor) {
        if (obs.kind === 'drone_hover') {
          entry.rotor.position.y = 1.5 + Math.sin(elapsedSec * 4.2 + obs.id) * 0.16;
          entry.rotor.rotation.z = Math.sin(elapsedSec * 2.8 + obs.id) * 0.14;
        } else if (obs.kind === 'ac_unit') {
          entry.rotor.rotation.y = elapsedSec * 14;
        } else if (obs.kind === 'portal_hazard') {
          entry.rotor.rotation.z = elapsedSec * 5.2 + obs.id * 0.4;
          entry.rotor.rotation.y = elapsedSec * 4.4 + obs.id * 0.3;
          entry.rotor.rotation.x = elapsedSec * 2.1;
          entry.rotor.scale.setScalar(1 + Math.sin(elapsedSec * 10 + obs.id) * 0.08);
        } else if (obs.kind === 'pumpkin_bomb') {
          entry.rotor.rotation.y = elapsedSec * 2.6 + obs.id * 0.4;
          entry.rotor.rotation.z = Math.sin(elapsedSec * 8 + obs.id) * 0.25;
        } else if (obs.kind === 'spot_portal') {
          entry.rotor.rotation.z = elapsedSec * 5.8;
          entry.rotor.rotation.y = Math.sin(elapsedSec * 3.2) * 0.2;
        } else if (obs.kind === 'block_full') {
          entry.rotor.position.y = Math.abs(Math.sin(elapsedSec * 3.5 + obs.id)) * 0.06;
        }
      }
      if (entry.flame) {
        const flicker = 0.85 + Math.sin(elapsedSec * 38 + obs.id * 1.7) * 0.28 + Math.cos(elapsedSec * 23) * 0.14;
        entry.flame.scale.set(0.95 + (flicker - 0.85) * 0.2, Math.max(0.55, flicker), 0.95 + (flicker - 0.85) * 0.2);
      }
      if (entry.plume) {
        const children = entry.plume.children;
        for (let ci = 0; ci < children.length; ci++) {
          const puff = children[ci];
          const phase = (elapsedSec * 1.35 + ci / children.length + obs.id * 0.19) % 1;
          puff.position.y = 0.18 + phase * 2.15;
          puff.position.x = Math.sin(phase * 4.8 + ci * 1.9 + obs.id) * (0.14 + phase * 0.26);
          puff.position.z = Math.cos(phase * 4.2 + ci * 2.3) * (0.1 + phase * 0.18);
          const s = (0.48 + phase * 0.95) * (1 - phase * phase * 0.35);
          puff.scale.setScalar(Math.max(0.1, s));
        }
      }
      if (entry.reticle) {
        const pulse = 1 + Math.sin(elapsedSec * 9.5 + obs.id) * 0.11;
        entry.reticle.scale.setScalar(pulse);
        entry.reticle.rotation.z = obs.kind === 'drone_hover' ? -elapsedSec * 1.2 : elapsedSec * 1.4;
      }
      if (entry.chevron) {
        entry.chevron.position.y = 1.56 - Math.abs(Math.sin(elapsedSec * 7.2 + obs.id)) * 0.16;
      }
    }

    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (p.collected) continue;
      const entry = this.acquirePickup(p.kind);
      entry.entityId = p.id;
      const bob =
        p.kind === 'golden_ring' ? 0 : Math.sin(elapsedSec * 4.4 + p.id * 0.7) * 0.16;
      entry.group.position.set(p.lane * laneWidth, p.y + bob, (p.z - originZ) * zSign);
      if (p.kind === 'golden_ring' && p.ringRadius) {
        entry.group.scale.setScalar(p.ringRadius / 1.75);
      } else {
        entry.group.scale.setScalar(1);
      }
      entry.group.visible = true;

      if (entry.rotor) {
        if (p.kind === 'golden_ring') {
          entry.rotor.rotation.z = elapsedSec * 1.8;
        } else {
          entry.rotor.rotation.y = elapsedSec * 2.8 + p.id * 0.4;
        }
      }
      if (entry.halo) {
        const pulse = 1 + Math.sin(elapsedSec * 7.5 + p.id) * 0.14;
        entry.halo.scale.setScalar(pulse);
        entry.halo.rotation.y = -elapsedSec * 3.8;
      }
    }

    for (const pool of this.obstaclePools.values()) {
      for (const e of pool) if (!e.active) e.group.visible = false;
    }
    for (const pool of this.pickupPools.values()) {
      for (const e of pool) if (!e.active) e.group.visible = false;
    }
  }

  /** Shows bold scrolling danger-chevron strips, emerald safe-lane guides, and overhead beam warning. */
  syncBossTelegraph(
    boss: BossSnapshot | null,
    playerZ: number,
    deckY = 0,
    laneWidth = 2.6,
    zSign: -1 | 1 = -1,
    elapsedSec = 0,
  ): void {
    const hasDangerLanes = Boolean(boss?.activeDangerLanes && boss.activeDangerLanes.length > 0);
    const hasTelegraph = Boolean(
      boss &&
        !boss.isDefeated &&
        (hasDangerLanes ||
          boss.counterWindowOpen ||
          (boss.telegraphLane !== undefined && boss.telegraphProgress > 0.04)),
    );

    if (!hasTelegraph || !boss) {
      for (const m of this.telegraphStrips) m.visible = false;
      for (const s of this.safeStrips) s.visible = false;
      this.overheadBarGroup.visible = false;
      return;
    }

    // Resolve the full set of threatened lanes (supporting multi-lane & live in-flight projectiles).
    const threatened = new Set<number>();
    if (boss.activeDangerLanes && boss.activeDangerLanes.length > 0) {
      for (const l of boss.activeDangerLanes) threatened.add(l);
    } else if (boss.telegraphLanes && boss.telegraphLanes.length > 0) {
      for (const l of boss.telegraphLanes) threatened.add(l);
    } else if (boss.telegraphLane === 'all' || boss.telegraphLane === 'overhead') {
      threatened.add(-1);
      threatened.add(0);
      threatened.add(1);
    } else if (boss.telegraphLane !== undefined) {
      threatened.add(boss.telegraphLane);
    }

    // Scroll hazard chevrons smoothly toward the player.
    this.dangerStripTex.offset.y = (elapsedSec * 2.2) % 1;
    const pulse = 0.55 + 0.4 * Math.abs(Math.sin(elapsedSec * (9 + boss.telegraphProgress * 12)));
    if (boss.counterWindowOpen) {
      this.telegraphMat.color.set('#48f5ff');
      this.telegraphMat.opacity = 0.58 + Math.sin(elapsedSec * 14) * 0.2;
    } else {
      this.telegraphMat.color.set('#ff3652');
      this.telegraphMat.opacity = Math.min(0.92, pulse * (0.68 + boss.telegraphProgress * 0.28));
    }

    const aheadZ = playerZ + zSign * 14;
    const showSafeContrast = !boss.counterWindowOpen && threatened.size >= 1 && threatened.size <= 2;
    this.safeStripMat.opacity = 0.42 + Math.sin(elapsedSec * 7) * 0.1;

    for (let i = 0; i < 3; i++) {
      const laneIdx = i - 1;
      const isDanger = threatened.has(laneIdx);
      const strip = this.telegraphStrips[i];
      strip.visible = isDanger;
      if (isDanger) {
        strip.position.set(laneIdx * laneWidth, deckY + 0.06, aheadZ);
      }

      const safeStrip = this.safeStrips[i];
      const isSafe = showSafeContrast && !isDanger;
      safeStrip.visible = isSafe;
      if (isSafe) {
        safeStrip.position.set(laneIdx * laneWidth, deckY + 0.05, aheadZ);
      }
    }

    // Overhead crimson laser warning bar for Spider-Man 2099's slide-under beam.
    const showOverhead = Boolean(boss.incomingOverhead || boss.telegraphLane === 'overhead');
    this.overheadBarGroup.visible = showOverhead;
    if (showOverhead) {
      this.overheadBarMat.opacity = 0.62 + Math.abs(Math.sin(elapsedSec * 14)) * 0.34;
      this.overheadBarGroup.position.set(0, deckY + 1.65, playerZ + zSign * 9.5);
    }
  }

  /** Releases all pooled geometries, textures, and materials cleanly. */
  dispose(): void {
    const disposePool = <K extends string>(map: Map<K, PooledEntry<K>[]>) => {
      for (const pool of map.values()) {
        for (const e of pool) {
          e.group.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh && m.geometry) m.geometry.dispose();
          });
          e.sparkLines?.geometry.dispose();
        }
      }
      map.clear();
    };
    disposePool(this.obstaclePools);
    disposePool(this.pickupPools);

    if (this.telegraphStrips[0]) this.telegraphStrips[0].geometry.dispose();
    if (this.safeStrips[0]) this.safeStrips[0].geometry.dispose();
    this.overheadBarGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    this.dangerStripTex.dispose();
    this.safeStripTex.dispose();
    this.telegraphMat.dispose();
    this.safeStripMat.dispose();
    this.overheadBarMat.dispose();
    for (const mat of this.groundMarkerMats) mat.dispose();
    this.groundMarkerMats.length = 0;

    this.inkMat.dispose();
    this.redPipeMat.dispose();
    this.darkSteelMat.dispose();
    this.gunmetalMat.dispose();
    this.turretBlueMat.dispose();
    this.turretRedMat.dispose();
    this.turretArmorTrimMat.dispose();
    this.amberGlowMat.dispose();
    this.laserRedMat.dispose();
    this.electricBlueMat.dispose();
    this.hazardMat.dispose();
    this.hazardTex.dispose();
    this.redWhiteStripeMat.dispose();
    this.redWhiteStripeTex.dispose();
    this.crackedMat.dispose();
    this.crackedTex.dispose();
    this.boostMat.dispose();
    this.boostTex.dispose();
    this.vialLiquidMat.dispose();
    this.vialGlowMat.dispose();
    this.isoVialLiquidMat.dispose();
    this.isoVialGlowMat.dispose();
    this.isoVialCoreMat.dispose();
    this.flameOuterMat.dispose();
    this.flameInnerMat.dispose();
    this.toxicGasMat.dispose();
    this.toxicGasInnerMat.dispose();
    this.vialSpecMat.dispose();
    this.reticleMat.dispose();
    this.mineCoreMat.dispose();
    this.mineSpikeMat.dispose();
    this.chromeMat.dispose();
    this.goldMat.dispose();
    this.iso8Mat.dispose();
    this.shieldOrbMat.dispose();
    this.pumpkinMat.dispose();
    this.bossPumpkinGreenMat.dispose();
    this.bossWhiteCoreMat.dispose();
    this.bossLaserMat.dispose();
    this.bossCounterCyanMat.dispose();
    this.bossCounterGoldMat.dispose();
    this.voidMat.dispose();
    this.portalHaloMat.dispose();
  }
}
