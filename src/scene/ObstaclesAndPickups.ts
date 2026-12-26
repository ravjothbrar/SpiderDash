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
  private readonly crackedTex = makeCrackedDecalTexture();
  private readonly crackedMat: THREE.MeshBasicMaterial;
  private readonly boostTex = makeBoost2xTexture();
  private readonly boostMat: THREE.MeshBasicMaterial;
  private readonly vialLiquidMat = new THREE.MeshStandardMaterial({
    color: '#ffe135',
    emissive: '#ffbf00',
    emissiveIntensity: 0.62,
    roughness: 0.2,
    metalness: 0.08,
  });
  private readonly vialGlowMat = new THREE.MeshBasicMaterial({
    color: '#ffbf00',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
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
    color: '#ff7a14',
    emissive: '#ff4200',
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  private readonly voidMat = new THREE.MeshBasicMaterial({ color: '#0c0814' });
  private readonly portalHaloMat = new THREE.MeshBasicMaterial({
    color: '#b46eff',
    side: THREE.DoubleSide,
  });

  // Boss telegraph lane ground warning strips.
  private readonly telegraphGroup = new THREE.Group();
  private readonly telegraphStrips: THREE.Mesh[] = [];
  private readonly telegraphMat = new THREE.MeshBasicMaterial({
    color: '#ff2b4a',
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  constructor() {
    this.group.name = 'SpiderDashEntitiesRoot';
    this.hazardMat = new THREE.MeshStandardMaterial({
      map: this.hazardTex,
      roughness: 0.5,
      metalness: 0.12,
    });
    this.crackedMat = new THREE.MeshBasicMaterial({
      map: this.crackedTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.boostMat = new THREE.MeshBasicMaterial({ map: this.boostTex, side: THREE.DoubleSide });

    // Pre-build 3 lane telegraph markers + 1 overhead marker.
    const stripGeo = new THREE.PlaneGeometry(2.15, 22);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(stripGeo, this.telegraphMat);
      m.rotation.x = -Math.PI * 0.5;
      m.visible = false;
      this.telegraphGroup.add(m);
      this.telegraphStrips.push(m);
    }
    this.group.add(this.telegraphGroup);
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

    switch (kind) {
      case 'barrier_low': {
        // Low riveted Red Pipe Barrier (jump over!).
        const pipeGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.25, 10);
        this.addOutlined(g, pipeGeo, this.redPipeMat, [0, 0.78, 0], [0, 0, Math.PI * 0.5], 1.12);
        this.addOutlined(g, pipeGeo, this.redPipeMat, [0, 0.42, 0], [0, 0, Math.PI * 0.5], 1.12);
        const legGeo = new THREE.BoxGeometry(0.22, 0.92, 0.34);
        this.addOutlined(g, legGeo, this.darkSteelMat, [-0.95, 0.46, 0]);
        this.addOutlined(g, legGeo, this.darkSteelMat, [0.95, 0.46, 0]);
        const capGeo = new THREE.BoxGeometry(0.28, 0.14, 0.46);
        this.addOutlined(g, capGeo, this.amberGlowMat, [-0.95, 0.92, 0]);
        this.addOutlined(g, capGeo, this.amberGlowMat, [0.95, 0.92, 0]);
        break;
      }
      case 'barrier_high': {
        // Overhead caution steel beam with clear slide-under gap!
        const beamGeo = new THREE.BoxGeometry(2.45, 0.78, 0.36);
        this.addOutlined(g, beamGeo, this.hazardMat, [0, 1.56, 0], undefined, 1.05);
        const postGeo = new THREE.BoxGeometry(0.18, 2.1, 0.24);
        this.addOutlined(g, postGeo, this.darkSteelMat, [-1.18, 1.05, 0]);
        this.addOutlined(g, postGeo, this.darkSteelMat, [1.18, 1.05, 0]);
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
        // Hovering Oscorp Drone: tilted dark fuselage, twin angled wing thrusters, glowing eye!
        const dronePivot = new THREE.Group();
        const hullGeo = new THREE.OctahedronGeometry(0.55, 1);
        hullGeo.scale(1.25, 0.65, 1.1);
        this.addOutlined(dronePivot, hullGeo, this.gunmetalMat, [0, 0, 0]);
        const wingGeo = new THREE.BoxGeometry(0.95, 0.14, 0.45);
        this.addOutlined(dronePivot, wingGeo, this.darkSteelMat, [-0.72, 0.18, -0.05], [0, 0, 0.38]);
        this.addOutlined(dronePivot, wingGeo, this.darkSteelMat, [0.72, 0.18, -0.05], [0, 0, -0.38]);
        const eyeGeo = new THREE.SphereGeometry(0.18, 10, 8);
        const eye = new THREE.Mesh(eyeGeo, this.laserRedMat);
        eye.position.set(0, -0.04, 0.56);
        const jetGeo = new THREE.CylinderGeometry(0.1, 0.16, 0.28, 8);
        const jL = new THREE.Mesh(jetGeo, this.electricBlueMat);
        jL.position.set(-0.92, -0.05, -0.08);
        const jR = new THREE.Mesh(jetGeo, this.electricBlueMat);
        jR.position.set(0.92, -0.05, -0.08);
        dronePivot.add(eye, jL, jR);
        dronePivot.position.y = 1.45;
        g.add(dronePivot);
        rotor = dronePivot;
        break;
      }
      case 'block_full': {
        // Stylized comic-shaded Armored Oscorp Rooftop Thug / Enforcer waiting to be struck!
        const thug = new THREE.Group();
        const legGeo = new THREE.BoxGeometry(0.28, 0.72, 0.3);
        this.addOutlined(thug, legGeo, this.darkSteelMat, [-0.2, 0.36, 0]);
        this.addOutlined(thug, legGeo, this.darkSteelMat, [0.2, 0.36, 0]);
        const torsoGeo = new THREE.BoxGeometry(0.82, 0.78, 0.52);
        this.addOutlined(thug, torsoGeo, this.gunmetalMat, [0, 1.06, 0]);
        const chestGeo = new THREE.BoxGeometry(0.46, 0.28, 0.58);
        this.addOutlined(thug, chestGeo, this.amberGlowMat, [0, 1.15, 0]);
        const shGeo = new THREE.SphereGeometry(0.24, 10, 8);
        this.addOutlined(thug, shGeo, this.turretRedMat, [-0.56, 1.32, 0]);
        this.addOutlined(thug, shGeo, this.turretRedMat, [0.56, 1.32, 0]);
        const armGeo = new THREE.BoxGeometry(0.24, 0.62, 0.28);
        this.addOutlined(thug, armGeo, this.gunmetalMat, [-0.58, 0.92, 0.14], [-0.45, 0, 0]);
        this.addOutlined(thug, armGeo, this.gunmetalMat, [0.58, 0.92, 0.14], [-0.45, 0, 0]);
        const headGeo = new THREE.SphereGeometry(0.24, 12, 10);
        this.addOutlined(thug, headGeo, this.darkSteelMat, [0, 1.68, 0]);
        const visorGeo = new THREE.BoxGeometry(0.32, 0.12, 0.16);
        const visor = new THREE.Mesh(visorGeo, this.laserRedMat);
        visor.position.set(0, 1.69, 0.2);
        thug.add(visor);
        g.add(thug);
        rotor = thug;
        break;
      }
      case 'ac_unit': {
        const boxGeo = new THREE.BoxGeometry(1.75, 1.15, 1.45);
        this.addOutlined(g, boxGeo, this.chromeMat, [0, 0.575, 0], undefined, 1.05);
        const grilleGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.12, 10);
        const grille = new THREE.Mesh(grilleGeo, this.darkSteelMat);
        grille.position.set(0, 1.16, 0);
        const fan = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.14), this.amberGlowMat);
        fan.position.set(0, 1.24, 0);
        g.add(grille, fan);
        rotor = fan;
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
        const baseGeo = new THREE.BoxGeometry(1.2, 0.9, 1.2);
        this.addOutlined(g, baseGeo, this.chromeMat, [0, 0.45, 0]);
        const pipeGeo = new THREE.TorusGeometry(0.46, 0.28, 8, 12, Math.PI);
        this.addOutlined(g, pipeGeo, this.pumpkinMat, [0, 0.95, 0.12], [0, Math.PI * 0.5, 0]);
        break;
      }
      case 'pumpkin_bomb': {
        const sphereGeo = new THREE.SphereGeometry(0.46, 14, 12);
        this.addOutlined(g, sphereGeo, this.pumpkinMat, [0, 0.72, 0]);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.055, 6, 18), this.amberGlowMat);
        ring.position.y = 0.72;
        g.add(ring);
        rotor = ring;
        break;
      }
      case 'spot_portal':
      case 'portal_hazard': {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.75, 22), this.voidMat);
        disc.position.y = 0.92;
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.12, 8, 26), this.portalHaloMat);
        halo.position.y = 0.92;
        g.add(disc, halo);
        rotor = halo;
        break;
      }
      case 'tentacle_slam': {
        const armGeo = new THREE.CylinderGeometry(0.24, 0.34, 2.2, 10);
        this.addOutlined(g, armGeo, this.gunmetalMat, [0, 0.9, 0], [0.45, 0, 0]);
        const clawGeo = new THREE.ConeGeometry(0.18, 0.65, 6);
        this.addOutlined(g, clawGeo, this.amberGlowMat, [-0.26, 0.36, 0.65], [1.1, 0, -0.35]);
        this.addOutlined(g, clawGeo, this.amberGlowMat, [0.26, 0.36, 0.65], [1.1, 0, 0.35]);
        break;
      }
      case 'laser_web_wall': {
        const grid = new THREE.Group();
        const barGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6);
        for (const y of [0.45, 0.95, 1.45, 1.95]) {
          const b = new THREE.Mesh(barGeo, this.laserRedMat);
          b.rotation.z = Math.PI * 0.5;
          b.position.y = y;
          grid.add(b);
        }
        const diag1 = new THREE.Mesh(barGeo, this.laserRedMat);
        diag1.position.y = 1.2;
        diag1.rotation.z = 0.72;
        const diag2 = new THREE.Mesh(barGeo, this.laserRedMat);
        diag2.position.y = 1.2;
        diag2.rotation.z = -0.72;
        grid.add(diag1, diag2);
        g.add(grid);
        break;
      }
    }

    g.visible = false;
    this.group.add(g);
    return { kind, group: g, active: false, entityId: -1, sparkLines, rotor };
  }

  private createPickupMesh(kind: PickupKind): PooledEntry<PickupKind> {
    const g = new THREE.Group();
    g.name = `Pickup_${kind}`;
    let rotor: THREE.Object3D | undefined;

    switch (kind) {
      case 'vial':
      case 'vial_cluster': {
        // Sleek glowing vertical Yellow Vial with dark metallic caps, crisp comic ink outline & tight golden halo!
        const inner = new THREE.Group();
        const cylGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.78, 12);
        this.addOutlined(inner, cylGeo, this.vialLiquidMat, [0, 0, 0], undefined, 1.15);
        const capGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.11, 12);
        this.addOutlined(inner, capGeo, this.darkSteelMat, [0, 0.43, 0], undefined, 1.11);
        this.addOutlined(inner, capGeo, this.darkSteelMat, [0, -0.43, 0], undefined, 1.11);
        const collarGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.045, 12);
        this.addOutlined(inner, collarGeo, this.gunmetalMat, [0, 0.35, 0], undefined, 1.08);
        this.addOutlined(inner, collarGeo, this.gunmetalMat, [0, -0.35, 0], undefined, 1.08);
        const glow = new THREE.Mesh(new THREE.CapsuleGeometry(0.175, 0.72, 6, 10), this.vialGlowMat);
        inner.add(glow);
        if (kind === 'vial_cluster') {
          inner.scale.setScalar(1.22);
        }
        g.add(inner);
        rotor = inner;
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
        const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.08), this.vialLiquidMat);
        h1.position.y = 0.14;
        const h2 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.08), this.vialLiquidMat);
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
    return { kind, group: g, active: false, entityId: -1, rotor };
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
  ): void {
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
      entry.group.position.set(x, obs.y, (obs.z - originZ) * zSign);
      entry.group.scale.set(obs.lane === 'all' ? Math.max(1, obs.widthLanes * 1.15) : 1, 1, 1);
      entry.group.visible = true;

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
          entry.rotor.position.y = 1.45 + Math.sin(elapsedSec * 4.2 + obs.id) * 0.16;
          entry.rotor.rotation.z = Math.sin(elapsedSec * 2.8 + obs.id) * 0.14;
        } else if (obs.kind === 'ac_unit') {
          entry.rotor.rotation.y = elapsedSec * 14;
        } else if (obs.kind === 'pumpkin_bomb' || obs.kind === 'spot_portal' || obs.kind === 'portal_hazard') {
          entry.rotor.rotation.z = elapsedSec * 6.5;
          entry.rotor.rotation.y = elapsedSec * 3.2;
        } else if (obs.kind === 'block_full') {
          entry.rotor.position.y = Math.abs(Math.sin(elapsedSec * 3.5 + obs.id)) * 0.06;
        }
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
    }

    for (const pool of this.obstaclePools.values()) {
      for (const e of pool) if (!e.active) e.group.visible = false;
    }
    for (const pool of this.pickupPools.values()) {
      for (const e of pool) if (!e.active) e.group.visible = false;
    }
  }

  /** Shows clear pulsing red/gold lane telegraph strips during boss attacks. */
  syncBossTelegraph(
    boss: BossSnapshot | null,
    playerZ: number,
    deckY = 0,
    laneWidth = 2.6,
    zSign: -1 | 1 = -1,
    elapsedSec = 0,
  ): void {
    const show =
      boss !== null &&
      !boss.isDefeated &&
      boss.telegraphLane !== undefined &&
      boss.telegraphProgress > 0.04;

    if (!show || !boss) {
      for (const m of this.telegraphStrips) m.visible = false;
      return;
    }

    const pulse = 0.3 + 0.5 * Math.abs(Math.sin(elapsedSec * (8 + boss.telegraphProgress * 18)));
    this.telegraphMat.color.set(boss.counterWindowOpen ? '#ffd824' : '#ff2b4a');
    this.telegraphMat.opacity = pulse * (0.45 + boss.telegraphProgress * 0.45);

    const aheadZ = playerZ + zSign * 11;
    for (let i = 0; i < 3; i++) {
      const laneIdx = i - 1;
      const active =
        boss.telegraphLane === 'all' ||
        boss.telegraphLane === 'overhead' ||
        boss.telegraphLane === laneIdx;
      const strip = this.telegraphStrips[i];
      strip.visible = active;
      if (active) {
        strip.position.set(laneIdx * laneWidth, deckY + 0.06, aheadZ);
      }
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
    this.telegraphMat.dispose();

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
    this.crackedMat.dispose();
    this.crackedTex.dispose();
    this.boostMat.dispose();
    this.boostTex.dispose();
    this.vialLiquidMat.dispose();
    this.vialGlowMat.dispose();
    this.chromeMat.dispose();
    this.goldMat.dispose();
    this.iso8Mat.dispose();
    this.shieldOrbMat.dispose();
    this.pumpkinMat.dispose();
    this.voidMat.dispose();
    this.portalHaloMat.dispose();
  }
}
