import * as THREE from 'three';
import { getCharacterTheme } from '../data/characterThemes';
import type { CharacterId, DimensionId, DimensionWeather, TrackSegment, WorldSnapshot } from '../types/game';
import { DIMENSION_VISUALS, type DimensionVisualProfile } from './RendererManager';

type BillboardSetKey = 'nyc' | 'mumbattan' | 'earth65' | 'ny2099' | 'stark';

interface RooftopTextures {
  deck: THREE.CanvasTexture;
  parapet: THREE.CanvasTexture;
  road: THREE.CanvasTexture;
  brickFacade: THREE.CanvasTexture;
  glassFacade: THREE.CanvasTexture;
  watercolorFacade: THREE.CanvasTexture;
  mumbattanFacade: THREE.CanvasTexture;
  neonFacade: THREE.CanvasTexture;
  wallCrawlFacade: THREE.CanvasTexture;
  billboardSets: Record<BillboardSetKey, THREE.CanvasTexture[]>;
  rampDeck: THREE.CanvasTexture;
  tunnelDeck: THREE.CanvasTexture;
  tunnelWall: THREE.CanvasTexture;
  blastDoor: THREE.CanvasTexture;
  blastHeader: THREE.CanvasTexture;
  curbHazard: THREE.CanvasTexture;
  glassRunway: THREE.CanvasTexture;
  catwalkDeck: THREE.CanvasTexture;
  mutagenPool: THREE.CanvasTexture;
  orangeTank: THREE.CanvasTexture;
  yellowRamp: THREE.CanvasTexture;
  redWhiteStripe: THREE.CanvasTexture;
  corrugatedMetal: THREE.CanvasTexture;
  subwayCar: THREE.CanvasTexture;
}

interface PooledBuilding {
  group: THREE.Group;
  body: THREE.Mesh;
  crown: THREE.Mesh;
  spire: THREE.Mesh;
  billboard: THREE.Mesh | null;
  side: -1 | 1;
  offsetZ: number;
  baseX: number;
  width: number;
  depth: number;
  height: number;
  styleIndex: number;
}

interface PooledCar {
  mesh: THREE.Group;
  laneX: number;
  dir: -1 | 1;
  speed: number;
  offsetZ: number;
  isFlying: boolean;
}

interface SubwayTrain {
  mesh: THREE.Group;
  trackX: number;
  dir: -1 | 1;
  speed: number;
  offsetZ: number;
}

interface BlastDoorRefs {
  group: THREE.Group;
  leftLeaf: THREE.Object3D;
  rightLeaf: THREE.Object3D;
  warnBeacon: THREE.Object3D;
  openBeacon: THREE.Object3D;
  closedX: number;
  openOffset: number;
  doorLogicalOffset: number;
}

interface ExitPortalRefs {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
}

interface PopPropRef {
  obj: THREE.Object3D;
  tx: number;
  ty: number;
  tz: number;
}

interface SegmentMeshEntry {
  key: string;
  group: THREE.Group;
  lastUsedFrame: number;
  propsSeed: number;
  mode: TrackSegment['mode'];
  environmentStyle: NonNullable<TrackSegment['environmentStyle']>;
  rooftopPropsGroup: THREE.Group | null;
  tunnelGroup: THREE.Group | null;
  blastDoor: BlastDoorRefs | null;
  exitPortal: ExitPortalRefs | null;
  popProps: PopPropRef[];
}

const SKY_RADIUS = 320;
const CANYON_Y = -28;
const BUILDING_POOL_COUNT = 34;
const CAR_COUNT = 34;
const PORTAL_RING_COUNT = 12;
const WEATHER_COUNT = 220;
const SUBWAY_VIADUCT_DROP = 4.5;

/** Elastic ease-out curve peaking around ~1.07 overshoot. */
function backOutOvershoot(t: number): number {
  const c1 = 1.38;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

/** Dimension-harmonized glowing vat & accent colors for enclosed tunnel segments. */
function getTunnelVatColors(id: DimensionId): { liquid: string; emissive: string; accent: string } {
  switch (id) {
    case 'oscorp_reactor':
      return { liquid: '#39ff6a', emissive: '#1fe855', accent: '#39ff6a' };
    case 'midtown_skybridges':
      return { liquid: '#39ff6a', emissive: '#19d65c', accent: '#00d9ff' };
    case 'brooklyn_sunset':
      return { liquid: '#5eff4a', emissive: '#35d936', accent: '#ffb82e' };
    case 'earth65_watercolor':
      return { liquid: '#48f0ff', emissive: '#00bfff', accent: '#ff4fae' };
    case 'mumbattan_festival':
      return { liquid: '#ffe14d', emissive: '#ffb800', accent: '#00d9ff' };
    case 'times_square_storm':
      return { liquid: '#39ff6a', emissive: '#22d955', accent: '#ff9d1c' };
    case 'nueva_york_2099':
      return { liquid: '#ff2b4a', emissive: '#e01235', accent: '#00e5ff' };
  }
}

/** Dimension-harmonized bubbling mutagen pool / holo chasm palette for narrow catwalks. */
function getMutagenPoolColors(id: DimensionId): { color: string; emissive: string; grate: string } {
  switch (id) {
    case 'earth65_watercolor':
      return { color: '#ff9ee8', emissive: '#ff3fa8', grate: '#48f0ff' };
    case 'mumbattan_festival':
      return { color: '#ffe878', emissive: '#ff9d1a', grate: '#00e5ff' };
    case 'nueva_york_2099':
      return { color: '#ff667e', emissive: '#e0163b', grate: '#00f0ff' };
    case 'oscorp_reactor':
    case 'brooklyn_sunset':
    case 'midtown_skybridges':
    case 'times_square_storm':
      return { color: '#9aff8a', emissive: '#2ce040', grate: '#7bff2e' };
  }
}

/** Deterministic PRNG (Mulberry32) so rooftop props stay consistent per segment seed. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function setupRepeatTex(canvas: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Generates all crisp comic-inked procedural canvas textures once on startup. */
function createComicTextures(): RooftopTextures {
  // 1. Warm sunlit sandstone/beige riveted metal rooftop deck plate with clean comic seams & ink lines.
  const [deckC, dCtx] = makeCanvas(512, 512);
  if (dCtx) {
    dCtx.fillStyle = '#dec7a6';
    dCtx.fillRect(0, 0, 512, 512);

    // Subtle alternating warm sheet panels.
    const cols = 4;
    const rows = 4;
    const pw = 512 / cols;
    const ph = 512 / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        dCtx.fillStyle = (x + y) % 2 === 0 ? '#e8d4b7' : '#d5bc98';
        dCtx.fillRect(x * pw + 2, y * ph + 2, pw - 4, ph - 4);
        // Subtle warm sunlit bevel sheen.
        dCtx.fillStyle = 'rgba(255,248,228,0.26)';
        dCtx.fillRect(x * pw + 4, y * ph + 4, pw - 8, 8);
        dCtx.strokeStyle = 'rgba(255,250,235,0.34)';
        dCtx.lineWidth = 3.5;
        dCtx.beginPath();
        dCtx.moveTo(x * pw + 10, y * ph + 24);
        dCtx.lineTo(x * pw + 34, y * ph + 8);
        dCtx.stroke();
        // Clean comic panel ink seam.
        dCtx.strokeStyle = '#241c24';
        dCtx.lineWidth = 2.6;
        dCtx.strokeRect(x * pw + 1.3, y * ph + 1.3, pw - 2.6, ph - 2.6);
        // Crisp corner rivets.
        for (const [rx, ry] of [
          [12, 12],
          [pw - 12, 12],
          [12, ph - 12],
          [pw - 12, ph - 12],
        ]) {
          dCtx.fillStyle = '#5c4b3d';
          dCtx.beginPath();
          dCtx.arc(x * pw + rx, y * ph + ry, 3.0, 0, Math.PI * 2);
          dCtx.fill();
          dCtx.fillStyle = 'rgba(255,244,218,0.55)';
          dCtx.beginPath();
          dCtx.arc(x * pw + rx - 0.9, y * ph + ry - 0.9, 1.1, 0, Math.PI * 2);
          dCtx.fill();
        }
      }
    }

    // Crisp subtle lane guide strips painted onto rooftop deck.
    dCtx.fillStyle = 'rgba(255, 249, 232, 0.34)';
    dCtx.fillRect(166, 0, 8, 512);
    dCtx.fillRect(338, 0, 8, 512);
    // Hazard border edges.
    dCtx.fillStyle = '#ffb82e';
    dCtx.fillRect(0, 0, 18, 512);
    dCtx.fillRect(494, 0, 18, 512);
    dCtx.fillStyle = '#18151f';
    for (let y = 0; y < 512; y += 36) {
      dCtx.fillRect(0, y, 18, 16);
      dCtx.fillRect(494, y + 14, 18, 16);
    }
  }

  // 2. Concrete parapet trim.
  const [parC, pCtx] = makeCanvas(256, 256);
  if (pCtx) {
    pCtx.fillStyle = '#cbc4b8';
    pCtx.fillRect(0, 0, 256, 256);
    pCtx.strokeStyle = '#1c1824';
    pCtx.lineWidth = 4;
    for (let y = 0; y < 256; y += 64) {
      pCtx.beginPath();
      pCtx.moveTo(0, y);
      pCtx.lineTo(256, y);
      pCtx.stroke();
      const offset = (y / 64) % 2 === 0 ? 0 : 42;
      for (let x = offset; x < 256; x += 84) {
        pCtx.beginPath();
        pCtx.moveTo(x, y);
        pCtx.lineTo(x, y + 64);
        pCtx.stroke();
      }
    }
    pCtx.fillStyle = 'rgba(255,255,255,0.22)';
    pCtx.fillRect(0, 0, 256, 22);
  }

  // 3. Jump ramp chevron deck.
  const [rampC, rCtx] = makeCanvas(512, 512);
  if (rCtx) {
    rCtx.fillStyle = '#525e70';
    rCtx.fillRect(0, 0, 512, 512);
    rCtx.strokeStyle = '#12151e';
    rCtx.lineWidth = 5;
    rCtx.strokeRect(4, 4, 504, 504);
    for (let y = 40; y < 512; y += 110) {
      rCtx.fillStyle = '#ffd236';
      rCtx.beginPath();
      rCtx.moveTo(256, y);
      rCtx.lineTo(428, y + 68);
      rCtx.lineTo(428, y + 102);
      rCtx.lineTo(256, y + 36);
      rCtx.lineTo(84, y + 102);
      rCtx.lineTo(84, y + 68);
      rCtx.closePath();
      rCtx.fill();
      rCtx.stroke();
    }
  }

  // 4. Sunlit street canyon road.
  const [roadC, rdCtx] = makeCanvas(512, 512);
  if (rdCtx) {
    rdCtx.fillStyle = '#474c57';
    rdCtx.fillRect(0, 0, 512, 512);
    // Sidewalks.
    rdCtx.fillStyle = '#a8a298';
    rdCtx.fillRect(0, 0, 68, 512);
    rdCtx.fillRect(444, 0, 68, 512);
    rdCtx.strokeStyle = '#1b1d24';
    rdCtx.lineWidth = 4;
    rdCtx.beginPath();
    rdCtx.moveTo(68, 0);
    rdCtx.lineTo(68, 512);
    rdCtx.moveTo(444, 0);
    rdCtx.lineTo(444, 512);
    rdCtx.stroke();
    // Double yellow divider + lane dashes.
    rdCtx.fillStyle = '#ffd447';
    rdCtx.fillRect(249, 0, 5, 512);
    rdCtx.fillRect(258, 0, 5, 512);
    rdCtx.fillStyle = '#f4f6fa';
    for (let y = 0; y < 512; y += 96) {
      rdCtx.fillRect(156, y, 7, 46);
      rdCtx.fillRect(349, y, 7, 46);
    }
    // Crosswalk bars.
    for (let x = 84; x < 428; x += 28) {
      rdCtx.fillRect(x, 224, 16, 48);
    }
  }

  // Helper to paint stylized skyscraper window grids.
  const makeFacade = (
    base: string,
    stripe: string,
    winLit: string,
    winDark: string,
    mode: 'brick' | 'glass' | 'watercolor' | 'mumbattan' | 'neon',
  ): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(512, 512);
    if (ctx) {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 512, 512);

      if (mode === 'brick') {
        ctx.fillStyle = stripe;
        for (let y = 0; y < 512; y += 32) {
          ctx.fillRect(0, y, 512, 3);
        }
      } else if (mode === 'watercolor') {
        const grad = ctx.createLinearGradient(0, 0, 512, 512);
        grad.addColorStop(0, '#ec8ec2');
        grad.addColorStop(0.5, '#9d82e0');
        grad.addColorStop(1, '#75d6eb');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);
        // Subtle comic halftone dots.
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        for (let y = 8; y < 512; y += 22) {
          for (let x = 8; x < 512; x += 22) {
            ctx.beginPath();
            ctx.arc(x, y, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (mode === 'mumbattan') {
        const grad = ctx.createLinearGradient(0, 0, 0, 512);
        grad.addColorStop(0, '#e3963e');
        grad.addColorStop(0.55, '#d16b41');
        grad.addColorStop(1, '#268a91');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);
      } else if (mode === 'glass') {
        const grad = ctx.createLinearGradient(0, 0, 512, 512);
        grad.addColorStop(0, '#72a8d8');
        grad.addColorStop(0.45, '#b6dcf5');
        grad.addColorStop(1, '#4c7fad');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);
      } else {
        ctx.fillStyle = '#2a335e';
        ctx.fillRect(0, 0, 512, 512);
        ctx.fillStyle = '#ff2b4a';
        ctx.fillRect(0, 22, 512, 10);
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(0, 240, 512, 8);
        ctx.fillStyle = '#ffba26';
        ctx.fillRect(0, 446, 512, 10);
      }

      const cols = mode === 'glass' ? 8 : 6;
      const rows = mode === 'glass' ? 12 : 9;
      const padX = mode === 'glass' ? 6 : 16;
      const padY = mode === 'glass' ? 5 : 14;
      const cw = 512 / cols;
      const ch = 512 / rows;

      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const lit = ((r * 7 + col * 13) % 5) < (mode === 'neon' ? 3 : 2);
          const wx = col * cw + padX * 0.5;
          const wy = r * ch + padY * 0.5;
          const ww = cw - padX;
          const wh = ch - padY;

          ctx.fillStyle = lit ? winLit : winDark;
          ctx.fillRect(wx, wy, ww, wh);
          if (mode === 'glass' && lit) {
            ctx.fillStyle = 'rgba(255,255,255,0.45)';
            ctx.beginPath();
            ctx.moveTo(wx, wy + wh);
            ctx.lineTo(wx + ww * 0.55, wy);
            ctx.lineTo(wx + ww * 0.85, wy);
            ctx.lineTo(wx + ww * 0.3, wy + wh);
            ctx.closePath();
            ctx.fill();
          }
          ctx.strokeStyle = '#15121f';
          ctx.lineWidth = mode === 'glass' ? 2.5 : 3;
          ctx.strokeRect(wx, wy, ww, wh);

          if (mode === 'mumbattan') {
            ctx.fillStyle = '#ffe073';
            ctx.fillRect(wx - 2, wy + wh, ww + 4, 4);
          }
        }
      }
      ctx.strokeStyle = '#13101d';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, 506, 506);
    }
    return setupRepeatTex(c, 1, 1);
  };

  // 5. Crisp vertical skyscraper glass-window & steel-mullion facade for wall-crawl sections.
  const [wcC, wcCtx] = makeCanvas(512, 512);
  if (wcCtx) {
    // Deep steel curtain-wall backing.
    wcCtx.fillStyle = '#1f2937';
    wcCtx.fillRect(0, 0, 512, 512);

    const cols = 3; // Aligns cleanly with the 3 playable lanes!
    const rows = 4;
    const cellW = 512 / cols;
    const cellH = 512 / rows;
    const mullionX = 14;
    const spandrelY = 20;

    for (let r = 0; r < rows; r++) {
      // Horizontal floor spandrel beam + dark rivet strip.
      wcCtx.fillStyle = '#263244';
      wcCtx.fillRect(0, r * cellH, 512, spandrelY);
      wcCtx.fillStyle = '#3b4c63';
      wcCtx.fillRect(0, r * cellH + 2, 512, 4);
      wcCtx.fillStyle = '#141923';
      wcCtx.fillRect(0, r * cellH + spandrelY - 3, 512, 3);

      for (let col = 0; col < cols; col++) {
        const wx = col * cellW + mullionX * 0.5;
        const wy = r * cellH + spandrelY;
        const ww = cellW - mullionX;
        const wh = cellH - spandrelY - 6;

        // Reflective blue-slate & occasional warm golden comic sunset window pane.
        const isGold = (r * 3 + col * 5) % 4 === 1;
        const grad = wcCtx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        if (isGold) {
          grad.addColorStop(0, '#ffe394');
          grad.addColorStop(0.55, '#f2b149');
          grad.addColorStop(1, '#688cb3');
        } else {
          grad.addColorStop(0, '#7cc6f5');
          grad.addColorStop(0.42, '#417ab0');
          grad.addColorStop(1, '#1d3c66');
        }
        wcCtx.fillStyle = grad;
        wcCtx.fillRect(wx, wy, ww, wh);

        // Crisp diagonal specular glass reflection slashes.
        wcCtx.fillStyle = isGold ? 'rgba(255,252,230,0.48)' : 'rgba(215,245,255,0.36)';
        wcCtx.beginPath();
        wcCtx.moveTo(wx + ww * 0.14, wy + wh);
        wcCtx.lineTo(wx + ww * 0.52, wy);
        wcCtx.lineTo(wx + ww * 0.72, wy);
        wcCtx.lineTo(wx + ww * 0.34, wy + wh);
        wcCtx.closePath();
        wcCtx.fill();

        wcCtx.fillStyle = 'rgba(255,255,255,0.22)';
        wcCtx.beginPath();
        wcCtx.moveTo(wx + ww * 0.62, wy + wh);
        wcCtx.lineTo(wx + ww * 0.88, wy + wh * 0.25);
        wcCtx.lineTo(wx + ww * 0.96, wy + wh * 0.25);
        wcCtx.lineTo(wx + ww * 0.72, wy + wh);
        wcCtx.closePath();
        wcCtx.fill();

        // Subtle inner vertical sub-mullion.
        wcCtx.fillStyle = 'rgba(20,28,42,0.45)';
        wcCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);

        // Protruding window ledge / sill highlight & drop shadow.
        wcCtx.fillStyle = '#8fa4ba';
        wcCtx.fillRect(wx - 2, wy + wh, ww + 4, 5);
        wcCtx.fillStyle = '#0f131c';
        wcCtx.fillRect(wx - 2, wy + wh + 5, ww + 4, 3);

        // Bold comic ink window border.
        wcCtx.strokeStyle = '#10141d';
        wcCtx.lineWidth = 3;
        wcCtx.strokeRect(wx + 1, wy + 1, ww - 2, wh - 2);
      }

      // Rivet dots on spandrel beams.
      wcCtx.fillStyle = '#111620';
      for (let x = 22; x < 512; x += 64) {
        wcCtx.beginPath();
        wcCtx.arc(x, r * cellH + 10, 2.5, 0, Math.PI * 2);
        wcCtx.fill();
      }
    }
    // Crisp dark steel vertical lane divider mullions.
    wcCtx.fillStyle = '#171d29';
    wcCtx.fillRect(cellW - 4, 0, 8, 512);
    wcCtx.fillRect(cellW * 2 - 4, 0, 8, 512);
    wcCtx.fillStyle = 'rgba(255,255,255,0.22)';
    wcCtx.fillRect(cellW - 1, 0, 2, 512);
    wcCtx.fillRect(cellW * 2 - 1, 0, 2, 512);
  }

  // Stylized dimension-appropriate comic billboard texture sets (no copyrighted logos!).
  type BoardSpec = { bg: string; accent: string; fg: string; title: string; sub: string };
  const makeBillboardTex = (bp: BoardSpec): THREE.CanvasTexture => {
    const [bc, bCtx] = makeCanvas(512, 256);
    if (bCtx) {
      bCtx.fillStyle = bp.bg;
      bCtx.fillRect(0, 0, 512, 256);
      // Radial starburst accent.
      bCtx.fillStyle = bp.accent;
      bCtx.beginPath();
      bCtx.moveTo(0, 0);
      bCtx.lineTo(240, 0);
      bCtx.lineTo(140, 256);
      bCtx.lineTo(0, 256);
      bCtx.closePath();
      bCtx.fill();
      bCtx.strokeStyle = '#111018';
      bCtx.lineWidth = 10;
      bCtx.strokeRect(5, 5, 502, 246);

      const titleSize = bp.title.length >= 9 ? 64 : bp.title.length >= 8 ? 72 : 84;
      bCtx.font = `900 ${titleSize}px Impact, "Arial Black", sans-serif`;
      bCtx.textAlign = 'center';
      bCtx.lineWidth = 11;
      bCtx.strokeStyle = '#111018';
      bCtx.strokeText(bp.title, 258, 118, 468);
      bCtx.fillStyle = bp.fg;
      bCtx.fillText(bp.title, 258, 118, 468);

      const subSize = bp.sub.length >= 8 ? 46 : 52;
      bCtx.font = `900 ${subSize}px Impact, "Arial Black", sans-serif`;
      bCtx.strokeText(bp.sub, 258, 192, 468);
      bCtx.fillStyle = '#ffffff';
      bCtx.fillText(bp.sub, 258, 192, 468);
    }
    return setupRepeatTex(bc, 1, 1);
  };

  const billboardSetSpecs: Record<BillboardSetKey, BoardSpec[]> = {
    nyc: [
      { bg: '#e31b3f', accent: '#ffd43b', fg: '#ffffff', title: 'DAILY', sub: 'BUGLE' },
      { bg: '#1472e6', accent: '#3ef0ff', fg: '#ffe84d', title: 'OSCORP', sub: 'ENERGY' },
      { bg: '#f27c18', accent: '#26183b', fg: '#fff4d6', title: "JOE'S", sub: 'PIZZA' },
      { bg: '#1b3166', accent: '#ffcf36', fg: '#ffffff', title: 'BROOKLYN', sub: 'VISIONS' },
    ],
    mumbattan: [
      { bg: '#e8791a', accent: '#128996', fg: '#fff5b8', title: 'MUMBATTAN', sub: 'EXPRESS' },
      { bg: '#0c7c8c', accent: '#ffb703', fg: '#ffffff', title: 'ALCHEMAX', sub: 'INDIA' },
      { bg: '#d92b70', accent: '#ffd140', fg: '#fff4d6', title: 'FESTIVAL', sub: 'NIGHT' },
      { bg: '#b8421b', accent: '#ffe16b', fg: '#ffffff', title: 'CHAI', sub: 'CO.' },
    ],
    earth65: [
      { bg: '#e84ca5', accent: '#5be9ff', fg: '#fff8fc', title: 'EARTH-65', sub: 'RADIO' },
      { bg: '#6746b8', accent: '#ff7ac6', fg: '#fff08a', title: 'THE MARY', sub: 'JANES' },
      { bg: '#2aa6c9', accent: '#f5b7e0', fg: '#ffffff', title: 'MIDTOWN', sub: 'ART' },
      { bg: '#3e2e6e', accent: '#4ef0ff', fg: '#ff8fd0', title: 'E-65', sub: 'METRO' },
    ],
    ny2099: [
      { bg: '#7d33ff', accent: '#ff4fae', fg: '#78f5ff', title: 'NY 2099', sub: 'TRANSIT' },
      { bg: '#c91c3e', accent: '#1b2c6b', fg: '#ffffff', title: 'ALCHEMAX', sub: 'CORP' },
      { bg: '#142b78', accent: '#ff2b4a', fg: '#00f0ff', title: 'CANON', sub: 'TOWER' },
      { bg: '#1b1d45', accent: '#ff3b5c', fg: '#ffe078', title: 'NUEVA', sub: 'YORK' },
    ],
    stark: [
      { bg: '#0c2340', accent: '#38f6ff', fg: '#f5b72f', title: 'STARK', sub: 'INDUSTRIES' },
      { bg: '#7a1622', accent: '#ffd04a', fg: '#38f6ff', title: 'TONY STARK', sub: 'MARK L' },
      { bg: '#081b2e', accent: '#00f0ff', fg: '#ffffff', title: 'ARC', sub: 'REACTOR' },
      { bg: '#162d47', accent: '#f5b72f', fg: '#38f6ff', title: 'STARK', sub: 'TOWER' },
    ],
  };

  const billboardSets: Record<BillboardSetKey, THREE.CanvasTexture[]> = {
    nyc: billboardSetSpecs.nyc.map(makeBillboardTex),
    mumbattan: billboardSetSpecs.mumbattan.map(makeBillboardTex),
    earth65: billboardSetSpecs.earth65.map(makeBillboardTex),
    ny2099: billboardSetSpecs.ny2099.map(makeBillboardTex),
    stark: billboardSetSpecs.stark.map(makeBillboardTex),
  };

  // 6. Metallic industrial indoor reactor tunnel deck plating.
  const [tdC, tdCtx] = makeCanvas(512, 512);
  if (tdCtx) {
    tdCtx.fillStyle = '#2d3747';
    tdCtx.fillRect(0, 0, 512, 512);
    const cols = 4;
    const rows = 4;
    const pw = 512 / cols;
    const ph = 512 / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        tdCtx.fillStyle = (x + y) % 2 === 0 ? '#364354' : '#2a3444';
        tdCtx.fillRect(x * pw + 2, y * ph + 2, pw - 4, ph - 4);
        // Brushed metallic highlight bevel.
        tdCtx.fillStyle = 'rgba(180,225,255,0.12)';
        tdCtx.fillRect(x * pw + 4, y * ph + 4, pw - 8, 6);
        // Subtle diamond-plate ribbing.
        tdCtx.fillStyle = 'rgba(200,225,245,0.08)';
        for (let dy = 24; dy < ph - 16; dy += 24) {
          tdCtx.fillRect(x * pw + 18, y * ph + dy, pw - 36, 3);
        }
        tdCtx.strokeStyle = '#111621';
        tdCtx.lineWidth = 3;
        tdCtx.strokeRect(x * pw + 1.5, y * ph + 1.5, pw - 3, ph - 3);
        for (const [rx, ry] of [
          [11, 11],
          [pw - 11, 11],
          [11, ph - 11],
          [pw - 11, ph - 11],
        ]) {
          tdCtx.fillStyle = '#1b2230';
          tdCtx.beginPath();
          tdCtx.arc(x * pw + rx, y * ph + ry, 3.2, 0, Math.PI * 2);
          tdCtx.fill();
        }
      }
    }
    // Crisp high-contrast lane guide strips.
    tdCtx.fillStyle = 'rgba(130, 255, 195, 0.45)';
    tdCtx.fillRect(166, 0, 9, 512);
    tdCtx.fillRect(337, 0, 9, 512);
    // Caution side border stripes.
    tdCtx.fillStyle = '#ffd019';
    tdCtx.fillRect(0, 0, 22, 512);
    tdCtx.fillRect(490, 0, 22, 512);
    tdCtx.fillStyle = '#141721';
    for (let y = 0; y < 512; y += 36) {
      tdCtx.fillRect(0, y, 22, 16);
      tdCtx.fillRect(490, y + 14, 22, 16);
    }
  }

  // 7. Laboratory reactor corridor bulkhead wall plating.
  const [twC, twCtx] = makeCanvas(512, 512);
  if (twCtx) {
    twCtx.fillStyle = '#1f2936';
    twCtx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 128) {
      twCtx.fillStyle = (x / 128) % 2 === 0 ? '#263242' : '#1d2734';
      twCtx.fillRect(x + 4, 8, 120, 496);
      twCtx.fillStyle = 'rgba(165,220,255,0.1)';
      twCtx.fillRect(x + 8, 12, 14, 488);
      twCtx.strokeStyle = '#0e131c';
      twCtx.lineWidth = 4;
      twCtx.strokeRect(x + 4, 8, 120, 496);
    }
    // Horizontal structural seam beams.
    twCtx.fillStyle = '#151c26';
    twCtx.fillRect(0, 120, 512, 18);
    twCtx.fillRect(0, 360, 512, 18);
    // Lower hazard band.
    twCtx.fillStyle = '#ffcb1f';
    twCtx.fillRect(0, 456, 512, 42);
    twCtx.fillStyle = '#141721';
    for (let x = -48; x < 560; x += 48) {
      twCtx.beginPath();
      twCtx.moveTo(x, 456);
      twCtx.lineTo(x + 22, 456);
      twCtx.lineTo(x + 52, 498);
      twCtx.lineTo(x + 30, 498);
      twCtx.closePath();
      twCtx.fill();
    }
    twCtx.strokeStyle = '#0e131c';
    twCtx.lineWidth = 5;
    twCtx.strokeRect(0, 456, 512, 42);
  }

  // 8. Heavy armored OSCORP 10A blast door leaf.
  const [bdC, bdCtx] = makeCanvas(512, 512);
  if (bdCtx) {
    bdCtx.fillStyle = '#33404f';
    bdCtx.fillRect(0, 0, 512, 512);
    // Recessed armored plate panels.
    bdCtx.fillStyle = '#283342';
    bdCtx.fillRect(28, 32, 456, 170);
    bdCtx.fillRect(28, 226, 456, 160);
    bdCtx.strokeStyle = '#10141e';
    bdCtx.lineWidth = 8;
    bdCtx.strokeRect(28, 32, 456, 170);
    bdCtx.strokeRect(28, 226, 456, 160);
    // Bold angled warning chevron band along lower door.
    bdCtx.fillStyle = '#ffd019';
    bdCtx.fillRect(0, 410, 512, 102);
    bdCtx.fillStyle = '#151720';
    for (let x = -96; x < 608; x += 64) {
      bdCtx.beginPath();
      bdCtx.moveTo(x, 410);
      bdCtx.lineTo(x + 30, 410);
      bdCtx.lineTo(x + 84, 512);
      bdCtx.lineTo(x + 54, 512);
      bdCtx.closePath();
      bdCtx.fill();
    }
    // Stenciled comic sector badge.
    bdCtx.fillStyle = '#161c26';
    bdCtx.fillRect(68, 72, 376, 92);
    bdCtx.strokeStyle = '#39ff6a';
    bdCtx.lineWidth = 6;
    bdCtx.strokeRect(68, 72, 376, 92);
    bdCtx.font = '900 58px Impact, "Arial Black", sans-serif';
    bdCtx.textAlign = 'center';
    bdCtx.textBaseline = 'middle';
    bdCtx.fillStyle = '#ffd019';
    bdCtx.fillText('OSCORP 10A', 256, 120, 350);
    // Heavy steel outer frame & rivets.
    bdCtx.strokeStyle = '#0c1018';
    bdCtx.lineWidth = 14;
    bdCtx.strokeRect(7, 7, 498, 498);
    bdCtx.fillStyle = '#5c6b7c';
    for (let y = 32; y < 400; y += 68) {
      bdCtx.beginPath();
      bdCtx.arc(20, y, 6, 0, Math.PI * 2);
      bdCtx.arc(492, y, 6, 0, Math.PI * 2);
      bdCtx.fill();
    }
  }

  // 9. Blast door overhead header lintel beam.
  const [bhC, bhCtx] = makeCanvas(512, 128);
  if (bhCtx) {
    bhCtx.fillStyle = '#ffd019';
    bhCtx.fillRect(0, 0, 512, 128);
    bhCtx.fillStyle = '#141721';
    for (let x = -96; x < 608; x += 56) {
      bhCtx.beginPath();
      bhCtx.moveTo(x, 0);
      bhCtx.lineTo(x + 26, 0);
      bhCtx.lineTo(x + 74, 128);
      bhCtx.lineTo(x + 48, 128);
      bhCtx.closePath();
      bhCtx.fill();
    }
    bhCtx.fillStyle = '#1b2230';
    bhCtx.fillRect(118, 16, 276, 96);
    bhCtx.strokeStyle = '#0c1018';
    bhCtx.lineWidth = 8;
    bhCtx.strokeRect(118, 16, 276, 96);
    bhCtx.strokeRect(4, 4, 504, 120);
    bhCtx.font = '900 54px Impact, "Arial Black", sans-serif';
    bhCtx.textAlign = 'center';
    bhCtx.textBaseline = 'middle';
    bhCtx.fillStyle = '#ffdf42';
    bhCtx.fillText('SECTOR 10A', 256, 66, 256);
  }

  // 10. Diagonal yellow/black caution curb texture.
  const [chC, chCtx] = makeCanvas(256, 128);
  if (chCtx) {
    chCtx.fillStyle = '#ffd019';
    chCtx.fillRect(0, 0, 256, 128);
    chCtx.fillStyle = '#151720';
    for (let x = -96; x < 352; x += 48) {
      chCtx.beginPath();
      chCtx.moveTo(x, 0);
      chCtx.lineTo(x + 24, 0);
      chCtx.lineTo(x + 68, 128);
      chCtx.lineTo(x + 44, 128);
      chCtx.closePath();
      chCtx.fill();
    }
    chCtx.strokeStyle = '#0c1018';
    chCtx.lineWidth = 6;
    chCtx.strokeRect(3, 3, 250, 122);
  }

  // 11. Glowing electric-blue segmented glass runway panel texture (image_5.png).
  const [grC, grCtx] = makeCanvas(256, 512);
  if (grCtx) {
    grCtx.fillStyle = '#0f2336';
    grCtx.fillRect(0, 0, 256, 512);
    const panelH = 128;
    for (let y = 0; y < 512; y += panelH) {
      const grad = grCtx.createLinearGradient(0, y, 256, y + panelH);
      grad.addColorStop(0, '#0ea5ff');
      grad.addColorStop(0.5, '#59e8ff');
      grad.addColorStop(1, '#1089f0');
      grCtx.fillStyle = grad;
      grCtx.fillRect(16, y + 8, 224, panelH - 16);
      // Inner glass glow rim.
      grCtx.strokeStyle = '#c9fbff';
      grCtx.lineWidth = 6;
      grCtx.strokeRect(20, y + 12, 216, panelH - 24);
      // Diagonal comic glass sheen slashes.
      grCtx.fillStyle = 'rgba(255,255,255,0.42)';
      grCtx.beginPath();
      grCtx.moveTo(42, y + panelH - 14);
      grCtx.lineTo(106, y + 14);
      grCtx.lineTo(138, y + 14);
      grCtx.lineTo(74, y + panelH - 14);
      grCtx.closePath();
      grCtx.fill();
      // Crisp lit center chevron pointing forward.
      grCtx.fillStyle = 'rgba(255,255,255,0.72)';
      grCtx.beginPath();
      grCtx.moveTo(128, y + 26);
      grCtx.lineTo(188, y + 72);
      grCtx.lineTo(188, y + 92);
      grCtx.lineTo(128, y + 48);
      grCtx.lineTo(68, y + 92);
      grCtx.lineTo(68, y + 72);
      grCtx.closePath();
      grCtx.fill();
      // Dark steel outer border & cross seam.
      grCtx.strokeStyle = '#0c1320';
      grCtx.lineWidth = 10;
      grCtx.strokeRect(5, y + 4, 246, panelH - 8);
    }
  }

  // 12. Dark industrial single-lane metallic catwalk deck (image_7.png).
  const [cwC, cwCtx] = makeCanvas(256, 512);
  if (cwCtx) {
    cwCtx.fillStyle = '#364150';
    cwCtx.fillRect(0, 0, 256, 512);
    // Raised steel tread ribs.
    for (let y = 0; y < 512; y += 32) {
      cwCtx.fillStyle = y % 64 === 0 ? '#425063' : '#2f3947';
      cwCtx.fillRect(22, y + 3, 212, 26);
      cwCtx.fillStyle = 'rgba(220,240,255,0.16)';
      cwCtx.fillRect(24, y + 5, 208, 4);
    }
    // Bold bright lane rail edge stripes.
    cwCtx.fillStyle = '#7ce2ff';
    cwCtx.fillRect(10, 0, 8, 512);
    cwCtx.fillRect(238, 0, 8, 512);
    // Crisp lit center directional chevrons.
    for (let y = 24; y < 512; y += 128) {
      cwCtx.fillStyle = 'rgba(205, 248, 255, 0.72)';
      cwCtx.beginPath();
      cwCtx.moveTo(128, y);
      cwCtx.lineTo(186, y + 46);
      cwCtx.lineTo(186, y + 66);
      cwCtx.lineTo(128, y + 22);
      cwCtx.lineTo(70, y + 66);
      cwCtx.lineTo(70, y + 46);
      cwCtx.closePath();
      cwCtx.fill();
    }
    cwCtx.strokeStyle = '#111621';
    cwCtx.lineWidth = 8;
    cwCtx.strokeRect(4, 0, 248, 512);
  }

  // 13. Bubbling neon-green mutagen acid pool surface (image_7.png).
  const [mpC, mpCtx] = makeCanvas(512, 512);
  if (mpCtx) {
    mpCtx.fillStyle = '#1d7a22';
    mpCtx.fillRect(0, 0, 512, 512);
    // Swirling luminous eddies.
    for (let i = 0; i < 24; i++) {
      const cx = (i * 113) % 512;
      const cy = (i * 197) % 512;
      const r = 46 + (i % 5) * 18;
      const g = mpCtx.createRadialGradient(cx, cy, 4, cx, cy, r);
      g.addColorStop(0, '#c8ff6b');
      g.addColorStop(0.55, '#59f24a');
      g.addColorStop(1, 'rgba(32, 138, 38, 0)');
      mpCtx.fillStyle = g;
      mpCtx.beginPath();
      mpCtx.arc(cx, cy, r, 0, Math.PI * 2);
      mpCtx.fill();
    }
    // Crisp cartoon acid bubbles.
    for (let i = 0; i < 38; i++) {
      const bx = (i * 89 + 21) % 512;
      const by = (i * 149 + 37) % 512;
      const br = 6 + (i % 4) * 5;
      mpCtx.strokeStyle = '#e5ffb0';
      mpCtx.lineWidth = 3;
      mpCtx.beginPath();
      mpCtx.arc(bx, by, br, 0, Math.PI * 2);
      mpCtx.stroke();
      mpCtx.fillStyle = '#ffffff';
      mpCtx.beginPath();
      mpCtx.arc(bx - br * 0.3, by - br * 0.3, Math.max(2, br * 0.25), 0, Math.PI * 2);
      mpCtx.fill();
    }
  }

  // 14. Orange industrial fuel silo tank with hazard diamond decals (image_6.png).
  const [otC, otCtx] = makeCanvas(512, 256);
  if (otCtx) {
    const grad = otCtx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#ff8d47');
    grad.addColorStop(0.35, '#e85a1c');
    grad.addColorStop(0.85, '#b83c12');
    grad.addColorStop(1, '#7a250b');
    otCtx.fillStyle = grad;
    otCtx.fillRect(0, 0, 512, 256);
    // Riveted tank ring seams.
    otCtx.strokeStyle = '#181014';
    otCtx.lineWidth = 6;
    for (let x = 0; x <= 512; x += 128) {
      otCtx.beginPath();
      otCtx.moveTo(x, 0);
      otCtx.lineTo(x, 256);
      otCtx.stroke();
    }
    // Bold black/yellow hazard diamond decals.
    for (const dx of [128, 384]) {
      otCtx.save();
      otCtx.translate(dx, 128);
      otCtx.rotate(Math.PI * 0.25);
      otCtx.fillStyle = '#ffcf1c';
      otCtx.fillRect(-34, -34, 68, 68);
      otCtx.strokeStyle = '#141218';
      otCtx.lineWidth = 9;
      otCtx.strokeRect(-34, -34, 68, 68);
      otCtx.fillStyle = '#141218';
      otCtx.fillRect(-10, -10, 20, 20);
      otCtx.restore();
    }
  }

  // 15. Perforated safety-yellow metal climb ramp texture (image_6.png).
  const [yrC, yrCtx] = makeCanvas(256, 512);
  if (yrCtx) {
    yrCtx.fillStyle = '#e5c828';
    yrCtx.fillRect(0, 0, 256, 512);
    // Subtle dark chevron warning arrow overlay behind holes.
    yrCtx.fillStyle = 'rgba(138, 42, 16, 0.72)';
    for (let y = 36; y < 512; y += 170) {
      yrCtx.beginPath();
      yrCtx.moveTo(128, y);
      yrCtx.lineTo(222, y + 76);
      yrCtx.lineTo(222, y + 116);
      yrCtx.lineTo(128, y + 42);
      yrCtx.lineTo(34, y + 116);
      yrCtx.lineTo(34, y + 76);
      yrCtx.closePath();
      yrCtx.fill();
    }
    // Repeating dark oval perforation grid.
    yrCtx.fillStyle = '#24221b';
    for (let y = 18; y < 512; y += 32) {
      for (let x = 22; x < 238; x += 28) {
        yrCtx.fillRect(x, y, 16, 10);
      }
    }
    // Bold steel outer frame + cross bar seam.
    yrCtx.strokeStyle = '#18181f';
    yrCtx.lineWidth = 10;
    yrCtx.strokeRect(5, 5, 246, 502);
    yrCtx.beginPath();
    yrCtx.moveTo(0, 256);
    yrCtx.lineTo(256, 256);
    yrCtx.stroke();
  }

  // 16. Red/white diagonal caution stripe cladding (image_3.png, image_6.png).
  const [rwC, rwCtx] = makeCanvas(256, 128);
  if (rwCtx) {
    rwCtx.fillStyle = '#f8fafc';
    rwCtx.fillRect(0, 0, 256, 128);
    rwCtx.fillStyle = '#d9212c';
    for (let x = -96; x < 352; x += 52) {
      rwCtx.beginPath();
      rwCtx.moveTo(x, 0);
      rwCtx.lineTo(x + 26, 0);
      rwCtx.lineTo(x + 76, 128);
      rwCtx.lineTo(x + 50, 128);
      rwCtx.closePath();
      rwCtx.fill();
    }
    rwCtx.strokeStyle = '#12121a';
    rwCtx.lineWidth = 6;
    rwCtx.strokeRect(3, 3, 250, 122);
  }

  // 17. Corrugated steel maintenance shed siding (image_6.png).
  const [cmC, cmCtx] = makeCanvas(256, 256);
  if (cmCtx) {
    cmCtx.fillStyle = '#6f8498';
    cmCtx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 16) {
      cmCtx.fillStyle = x % 32 === 0 ? '#8ba2b8' : '#53677a';
      cmCtx.fillRect(x, 0, 8, 256);
      cmCtx.fillStyle = '#24303c';
      cmCtx.fillRect(x + 8, 0, 2, 256);
    }
    cmCtx.strokeStyle = '#151c24';
    cmCtx.lineWidth = 6;
    cmCtx.strokeRect(3, 3, 250, 250);
  }

  // 18. Metallic silver ribbed NYC commuter subway car plating (image_4.png).
  const [scC, scCtx] = makeCanvas(512, 256);
  if (scCtx) {
    scCtx.fillStyle = '#c8d2de';
    scCtx.fillRect(0, 0, 512, 256);
    // Horizontal stainless steel fluting ribs.
    for (let y = 0; y < 256; y += 14) {
      scCtx.fillStyle = y % 28 === 0 ? '#e1e8f0' : '#96a4b5';
      scCtx.fillRect(0, y, 512, 6);
    }
    // Blue transit accent stripe.
    scCtx.fillStyle = '#1d56a8';
    scCtx.fillRect(0, 148, 512, 18);
    // Glowing warm commuter car windows.
    for (let x = 24; x < 488; x += 78) {
      scCtx.fillStyle = '#ffe994';
      scCtx.fillRect(x, 62, 56, 68);
      scCtx.strokeStyle = '#19212e';
      scCtx.lineWidth = 6;
      scCtx.strokeRect(x, 62, 56, 68);
    }
    scCtx.strokeStyle = '#141922';
    scCtx.lineWidth = 8;
    scCtx.strokeRect(4, 4, 504, 248);
  }

  return {
    deck: setupRepeatTex(deckC, 1, 1),
    parapet: setupRepeatTex(parC, 4, 1),
    road: setupRepeatTex(roadC, 1, 12),
    brickFacade: makeFacade('#c27d5f', '#9c5a41', '#ffe8a8', '#3c4c69', 'brick'),
    glassFacade: makeFacade('#79a6d2', '#4c7399', '#dff6ff', '#2c4a6b', 'glass'),
    watercolorFacade: makeFacade('#d984b8', '#a084d9', '#c4fcff', '#4b3870', 'watercolor'),
    mumbattanFacade: makeFacade('#d98841', '#268a91', '#fff09c', '#294c59', 'mumbattan'),
    neonFacade: makeFacade('#28325c', '#181e3b', '#ffdf6b', '#141933', 'neon'),
    wallCrawlFacade: setupRepeatTex(wcC, 1, 3),
    billboardSets,
    rampDeck: setupRepeatTex(rampC, 1, 1),
    tunnelDeck: setupRepeatTex(tdC, 1, 3),
    tunnelWall: setupRepeatTex(twC, 3, 1),
    blastDoor: setupRepeatTex(bdC, 1, 1),
    blastHeader: setupRepeatTex(bhC, 1, 1),
    curbHazard: setupRepeatTex(chC, 6, 1),
    glassRunway: setupRepeatTex(grC, 1, 2),
    catwalkDeck: setupRepeatTex(cwC, 1, 2),
    mutagenPool: setupRepeatTex(mpC, 2, 2),
    orangeTank: setupRepeatTex(otC, 1, 1),
    yellowRamp: setupRepeatTex(yrC, 1, 1),
    redWhiteStripe: setupRepeatTex(rwC, 2, 1),
    corrugatedMetal: setupRepeatTex(cmC, 2, 1),
    subwayCar: setupRepeatTex(scC, 2, 1),
  };
}

/** Custom 4-stop comic gradient sky dome with glowing sun disk & stylized horizon clouds. */
function createSkyDome(initial: DimensionVisualProfile): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
} {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, 32, 20);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(initial.skyTop) },
      uMid: { value: new THREE.Color(initial.skyMid) },
      uHorizon: { value: new THREE.Color(initial.skyHorizon) },
      uBottom: { value: new THREE.Color(initial.skyBottom) },
      uSunColor: { value: new THREE.Color(initial.sunDiskColor) },
      uSunDir: { value: new THREE.Vector3(...initial.sunDirection).normalize() },
      uTime: { value: 0 },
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
      uniform vec3 uHorizon;
      uniform vec3 uBottom;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 col;
        if (y > 0.35) {
          col = mix(uMid, uTop, smoothstep(0.35, 0.92, y));
        } else if (y > 0.02) {
          col = mix(uHorizon, uMid, smoothstep(0.02, 0.35, y));
        } else {
          col = mix(uHorizon, uBottom, smoothstep(0.02, -0.35, y));
        }

        // Stylized painted clouds drifting near horizon.
        float cloudBand = exp(-pow((y - 0.14) * 7.5, 2.0));
        float wave = sin(d.x * 9.0 + uTime * 0.04) * cos(d.z * 7.0 - uTime * 0.03)
                   + 0.5 * sin(d.x * 19.0 - d.z * 11.0 + uTime * 0.06);
        float cloud = smoothstep(0.32, 0.62, wave) * cloudBand;
        col = mix(col, mix(uHorizon, vec3(1.0, 0.97, 0.92), 0.65), cloud * 0.38);

        // Crisp glowing comic sun disk & soft halo.
        float sunDot = dot(d, normalize(uSunDir));
        float halo = pow(max(sunDot, 0.0), 18.0) * 0.55;
        float disk = smoothstep(0.992, 0.9965, sunDot);
        col += uSunColor * halo;
        col = mix(col, uSunColor, disk);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'ComicSkyDome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, material };
}

/**
 * Builds and recycles the entire sunlit comic Manhattan skyline, rooftop deck segments,
 * edge props, street canyon traffic, wall-crawl facades, portal rings, and weather particles.
 */
export class CityBuilder {
  readonly group = new THREE.Group();

  private readonly textures: RooftopTextures;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;

  private readonly segmentGroup = new THREE.Group();
  private readonly skylineGroup = new THREE.Group();
  private readonly trafficGroup = new THREE.Group();
  private readonly subwayGroup = new THREE.Group();
  private readonly portalGroup = new THREE.Group();
  private readonly canyonMesh: THREE.Mesh;
  private readonly cityGroundMesh: THREE.Mesh;
  private readonly cityGroundMat: THREE.MeshStandardMaterial;

  private readonly segmentPool = new Map<string, SegmentMeshEntry>();
  private readonly buildings: PooledBuilding[] = [];
  private readonly cars: PooledCar[] = [];
  private readonly subwayTrains: SubwayTrain[] = [];
  private readonly portalRings: THREE.Mesh[] = [];
  private readonly facadeMats: THREE.MeshStandardMaterial[];
  private readonly billboardMats: THREE.MeshBasicMaterial[];
  private readonly inkMat: THREE.MeshBasicMaterial;
  private readonly deckMat: THREE.MeshStandardMaterial;
  private readonly wallCrawlDeckMat: THREE.MeshStandardMaterial;
  private readonly rampMat: THREE.MeshStandardMaterial;
  private readonly parapetMat: THREE.MeshStandardMaterial;
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly metalMat: THREE.MeshStandardMaterial;
  private readonly darkSteelMat: THREE.MeshStandardMaterial;
  private readonly orangeMat: THREE.MeshStandardMaterial;
  private readonly garlandMats: THREE.MeshBasicMaterial[];
  private readonly oscorpGlowMat: THREE.MeshBasicMaterial;
  private readonly holoArchMat: THREE.MeshBasicMaterial;
  private readonly tunnelDeckMat: THREE.MeshStandardMaterial;
  private readonly tunnelWallMat: THREE.MeshStandardMaterial;
  private readonly tunnelCeilingMat: THREE.MeshStandardMaterial;
  private readonly tunnelCurbMat: THREE.MeshStandardMaterial;
  private readonly tunnelLiquidMat: THREE.MeshStandardMaterial;
  private readonly tunnelAccentMat: THREE.MeshBasicMaterial;
  private readonly vatGlassMat: THREE.MeshBasicMaterial;
  private readonly blastDoorMat: THREE.MeshStandardMaterial;
  private readonly blastHeaderMat: THREE.MeshStandardMaterial;
  private readonly blastBeaconWarnMat: THREE.MeshBasicMaterial;
  private readonly blastBeaconOpenMat: THREE.MeshBasicMaterial;
  private readonly portalArchOuterMat: THREE.MeshBasicMaterial;
  private readonly portalArchInnerMat: THREE.MeshBasicMaterial;
  private readonly glassRunwayMat: THREE.MeshStandardMaterial;
  private readonly catwalkMat: THREE.MeshStandardMaterial;
  private readonly mutagenPoolMat: THREE.MeshStandardMaterial;
  private readonly mutagenGrateMat: THREE.MeshBasicMaterial;
  private readonly orangeTankMat: THREE.MeshStandardMaterial;
  private readonly yellowRampMat: THREE.MeshStandardMaterial;
  private readonly redWhiteStripeMat: THREE.MeshStandardMaterial;
  private readonly corrugatedMat: THREE.MeshStandardMaterial;
  private readonly oscorpRedPylonMat: THREE.MeshStandardMaterial;
  private readonly subwayCarMat: THREE.MeshStandardMaterial;
  private readonly subwayWindowMat: THREE.MeshBasicMaterial;
  private readonly subwayHeadlightMat: THREE.MeshBasicMaterial;
  private readonly subwayTrackMat: THREE.MeshStandardMaterial;
  private readonly subwayTieMat: THREE.MeshStandardMaterial;
  private readonly cautionGreenMat: THREE.MeshBasicMaterial;
  private readonly glassEdgeMat: THREE.MeshBasicMaterial;
  private hasActiveSubway = false;
  private activeSubwayDeckY = 0;
  private canyonExtraOffset = 0;
  private targetCanyonExtraOffset = 0;

  // Weather particle system (rain streaks / petals / sparks / data streams / dust).
  private readonly weatherPoints: THREE.Points;
  private readonly weatherLines: THREE.LineSegments;
  private readonly weatherPositions: Float32Array;
  private readonly weatherRainPos: Float32Array;
  private readonly weatherSeeds: Float32Array;
  private currentWeather: DimensionWeather = 'sunset_dust';

  // Target sky lerp colors.
  private currentDimension: DimensionId = 'brooklyn_sunset';
  private activeCharacterId: CharacterId | null = null;
  private activeBillboardSetKey: BillboardSetKey = 'nyc';
  private readonly goldenTempleGroup = new THREE.Group();
  private targetSkyTop = new THREE.Color(DIMENSION_VISUALS.brooklyn_sunset.skyTop);
  private targetSkyMid = new THREE.Color(DIMENSION_VISUALS.brooklyn_sunset.skyMid);
  private targetSkyHorizon = new THREE.Color(DIMENSION_VISUALS.brooklyn_sunset.skyHorizon);
  private targetSkyBottom = new THREE.Color(DIMENSION_VISUALS.brooklyn_sunset.skyBottom);
  private targetSunColor = new THREE.Color(DIMENSION_VISUALS.brooklyn_sunset.sunDiskColor);
  private targetSunDir = new THREE.Vector3(...DIMENSION_VISUALS.brooklyn_sunset.sunDirection).normalize();

  private frameCounter = 0;

  constructor(initialDimension: DimensionId = 'brooklyn_sunset') {
    this.group.name = 'SpiderDashCityRoot';
    this.segmentGroup.name = 'TrackSegmentsPool';
    this.skylineGroup.name = 'SkylinePool';
    this.trafficGroup.name = 'CanyonTrafficPool';
    this.portalGroup.name = 'PortalTunnelRings';

    this.textures = createComicTextures();
    this.currentDimension = initialDimension;
    const initVis = DIMENSION_VISUALS[initialDimension];

    const sky = createSkyDome(initVis);
    this.skyMesh = sky.mesh;
    this.skyMat = sky.material;

    this.inkMat = new THREE.MeshBasicMaterial({ color: '#14111c', side: THREE.BackSide });
    this.deckMat = new THREE.MeshStandardMaterial({
      map: this.textures.deck,
      color: initVis.deckBase,
      roughness: 0.72,
      metalness: 0.14,
    });
    this.wallCrawlDeckMat = new THREE.MeshStandardMaterial({
      map: this.textures.wallCrawlFacade,
      color: '#ffffff',
      roughness: 0.28,
      metalness: 0.48,
    });
    this.rampMat = new THREE.MeshStandardMaterial({
      map: this.textures.rampDeck,
      color: '#ffffff',
      roughness: 0.55,
      metalness: 0.25,
    });
    this.parapetMat = new THREE.MeshStandardMaterial({
      map: this.textures.parapet,
      color: initVis.parapetColor,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.bodyMat = new THREE.MeshStandardMaterial({
      map: this.textures.brickFacade,
      color: '#ffffff',
      roughness: 0.78,
      metalness: 0.08,
    });
    this.woodMat = new THREE.MeshStandardMaterial({ color: '#a86e44', roughness: 0.85, metalness: 0.04 });
    this.metalMat = new THREE.MeshStandardMaterial({ color: '#c4cdd6', roughness: 0.36, metalness: 0.65 });
    this.darkSteelMat = new THREE.MeshStandardMaterial({ color: '#262d3a', roughness: 0.46, metalness: 0.72 });
    this.orangeMat = new THREE.MeshStandardMaterial({ color: '#f27824', roughness: 0.45, metalness: 0.25 });
    this.garlandMats = [
      new THREE.MeshBasicMaterial({ color: '#ff9d1c', side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({ color: '#ff3ea5', side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({ color: '#00e5ff', side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial({ color: '#ffe14d', side: THREE.DoubleSide }),
    ];
    this.oscorpGlowMat = new THREE.MeshBasicMaterial({ color: '#38ff9e' });
    this.holoArchMat = new THREE.MeshBasicMaterial({
      color: '#ff2b4a',
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    });
    const initVat = getTunnelVatColors(initialDimension);
    this.tunnelDeckMat = new THREE.MeshStandardMaterial({
      map: this.textures.tunnelDeck,
      color: '#ffffff',
      roughness: 0.36,
      metalness: 0.56,
    });
    this.tunnelWallMat = new THREE.MeshStandardMaterial({
      map: this.textures.tunnelWall,
      color: '#ffffff',
      roughness: 0.52,
      metalness: 0.44,
    });
    this.tunnelCeilingMat = new THREE.MeshStandardMaterial({
      color: '#1b2230',
      roughness: 0.58,
      metalness: 0.55,
      side: THREE.DoubleSide,
    });
    this.tunnelCurbMat = new THREE.MeshStandardMaterial({
      map: this.textures.curbHazard,
      color: '#ffffff',
      roughness: 0.48,
      metalness: 0.2,
    });
    this.tunnelLiquidMat = new THREE.MeshStandardMaterial({
      color: initVat.liquid,
      emissive: initVat.emissive,
      emissiveIntensity: 0.9,
      roughness: 0.16,
      metalness: 0.08,
    });
    this.tunnelAccentMat = new THREE.MeshBasicMaterial({
      color: initVat.accent,
    });
    this.vatGlassMat = new THREE.MeshBasicMaterial({
      color: '#e8fff2',
      transparent: true,
      opacity: 0.72,
    });
    this.blastDoorMat = new THREE.MeshStandardMaterial({
      map: this.textures.blastDoor,
      color: '#ffffff',
      roughness: 0.42,
      metalness: 0.52,
    });
    this.blastHeaderMat = new THREE.MeshStandardMaterial({
      map: this.textures.blastHeader,
      color: '#ffffff',
      roughness: 0.4,
      metalness: 0.35,
    });
    this.blastBeaconWarnMat = new THREE.MeshBasicMaterial({ color: '#ff9e1a' });
    this.blastBeaconOpenMat = new THREE.MeshBasicMaterial({ color: '#39ff6a' });
    this.portalArchOuterMat = new THREE.MeshBasicMaterial({
      color: '#a84dff',
      side: THREE.DoubleSide,
    });
    this.portalArchInnerMat = new THREE.MeshBasicMaterial({
      color: '#ee6eff',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const initMutagen = getMutagenPoolColors(initialDimension);
    this.glassRunwayMat = new THREE.MeshStandardMaterial({
      map: this.textures.glassRunway,
      color: '#b8f4ff',
      emissive: '#149eff',
      emissiveMap: this.textures.glassRunway,
      emissiveIntensity: 0.62,
      roughness: 0.14,
      metalness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.catwalkMat = new THREE.MeshStandardMaterial({
      map: this.textures.catwalkDeck,
      color: '#dde8f2',
      roughness: 0.42,
      metalness: 0.62,
    });
    this.mutagenPoolMat = new THREE.MeshStandardMaterial({
      map: this.textures.mutagenPool,
      color: initMutagen.color,
      emissive: initMutagen.emissive,
      emissiveMap: this.textures.mutagenPool,
      emissiveIntensity: 0.68,
      roughness: 0.18,
      metalness: 0.06,
    });
    this.mutagenGrateMat = new THREE.MeshBasicMaterial({
      color: initMutagen.grate,
    });
    this.orangeTankMat = new THREE.MeshStandardMaterial({
      map: this.textures.orangeTank,
      color: '#ffffff',
      roughness: 0.38,
      metalness: 0.25,
    });
    this.yellowRampMat = new THREE.MeshStandardMaterial({
      map: this.textures.yellowRamp,
      color: '#ffffff',
      roughness: 0.44,
      metalness: 0.28,
    });
    this.redWhiteStripeMat = new THREE.MeshStandardMaterial({
      map: this.textures.redWhiteStripe,
      color: '#ffffff',
      roughness: 0.48,
      metalness: 0.15,
    });
    this.corrugatedMat = new THREE.MeshStandardMaterial({
      map: this.textures.corrugatedMetal,
      color: '#ffffff',
      roughness: 0.5,
      metalness: 0.55,
    });
    this.oscorpRedPylonMat = new THREE.MeshStandardMaterial({
      color: '#c9212c',
      roughness: 0.34,
      metalness: 0.48,
    });
    this.subwayCarMat = new THREE.MeshStandardMaterial({
      map: this.textures.subwayCar,
      color: '#d8e2ec',
      roughness: 0.26,
      metalness: 0.72,
    });
    this.subwayWindowMat = new THREE.MeshBasicMaterial({ color: '#fff0a8' });
    this.subwayHeadlightMat = new THREE.MeshBasicMaterial({ color: '#fffbe0' });
    this.subwayTrackMat = new THREE.MeshStandardMaterial({
      color: '#343c48',
      roughness: 0.65,
      metalness: 0.55,
    });
    this.subwayTieMat = new THREE.MeshStandardMaterial({
      color: '#4e3726',
      roughness: 0.9,
      metalness: 0.05,
    });
    this.cautionGreenMat = new THREE.MeshBasicMaterial({ color: '#5eff4a' });
    this.glassEdgeMat = new THREE.MeshBasicMaterial({ color: '#4de8ff' });

    this.facadeMats = [
      new THREE.MeshStandardMaterial({ map: this.textures.brickFacade, roughness: 0.75, metalness: 0.06 }),
      new THREE.MeshStandardMaterial({ map: this.textures.glassFacade, roughness: 0.28, metalness: 0.48 }),
      new THREE.MeshStandardMaterial({ map: this.textures.watercolorFacade, roughness: 0.68, metalness: 0.08 }),
      new THREE.MeshStandardMaterial({ map: this.textures.mumbattanFacade, roughness: 0.66, metalness: 0.14 }),
      new THREE.MeshStandardMaterial({ map: this.textures.neonFacade, roughness: 0.42, metalness: 0.3 }),
    ];
    this.billboardMats = this.textures.billboardSets.nyc.map(
      (map) => new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }),
    );

    // Deep sunlit street canyon plane below building gaps.
    const canyonGeo = new THREE.PlaneGeometry(46, 360);
    const canyonMat = new THREE.MeshStandardMaterial({
      map: this.textures.road,
      roughness: 0.9,
      metalness: 0.05,
    });
    this.canyonMesh = new THREE.Mesh(canyonGeo, canyonMat);
    this.canyonMesh.rotation.x = -Math.PI * 0.5;
    this.canyonMesh.position.set(0, CANYON_Y, -90);
    this.canyonMesh.receiveShadow = true;

    // Wide shaded ground apron beneath the canyon road to prevent skyBottom void peeks on steep angles.
    const apronGeo = new THREE.PlaneGeometry(260, 420);
    this.cityGroundMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initVis.hemiGroundColor).multiplyScalar(0.62),
      roughness: 0.96,
      metalness: 0.04,
    });
    this.cityGroundMesh = new THREE.Mesh(apronGeo, this.cityGroundMat);
    this.cityGroundMesh.rotation.x = -Math.PI * 0.5;
    this.cityGroundMesh.position.set(0, CANYON_Y - 0.15, -90);

    this.subwayGroup.name = 'SubwayTrainPool';
    this.subwayGroup.visible = false;

    this.goldenTempleGroup.name = 'GoldenTempleLandmark';
    this.goldenTempleGroup.visible = false;

    this.group.add(
      this.skyMesh,
      this.cityGroundMesh,
      this.canyonMesh,
      this.skylineGroup,
      this.goldenTempleGroup,
      this.trafficGroup,
      this.subwayGroup,
      this.segmentGroup,
      this.portalGroup,
    );

    this.buildSkylinePool();
    this.buildGoldenTempleLandmark();
    this.buildTrafficPool();
    this.buildSubwayTrainPool();
    this.buildPortalTunnelPool();

    // Weather points + rain line streaks.
    this.weatherPositions = new Float32Array(WEATHER_COUNT * 3);
    this.weatherRainPos = new Float32Array(WEATHER_COUNT * 6);
    this.weatherSeeds = new Float32Array(WEATHER_COUNT);
    for (let i = 0; i < WEATHER_COUNT; i++) {
      this.weatherPositions[i * 3] = (Math.random() - 0.5) * 32;
      this.weatherPositions[i * 3 + 1] = Math.random() * 18 - 2;
      this.weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 48;
      this.weatherSeeds[i] = 0.6 + Math.random() * 0.8;
    }

    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(this.weatherPositions, 3));
    const ptMat = new THREE.PointsMaterial({
      color: '#ffe49e',
      size: 0.24,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(ptGeo, ptMat);
    this.weatherPoints.frustumCulled = false;

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.weatherRainPos, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: '#9ee8ff',
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.weatherLines = new THREE.LineSegments(lineGeo, lineMat);
    this.weatherLines.frustumCulled = false;
    this.weatherLines.visible = false;
    this.group.add(this.weatherPoints, this.weatherLines);

    this.setDimension(initialDimension, initVis);
  }

  getSkyMesh(): THREE.Mesh {
    return this.skyMesh;
  }

  private buildSkylinePool(): void {
    const rng = makeRng(20261225);
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const spireGeo = new THREE.CylinderGeometry(0.18, 0.45, 1, 6);
    const bbGeo = new THREE.PlaneGeometry(7.2, 3.6);

    for (let i = 0; i < BUILDING_POOL_COUNT; i++) {
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const tier = i % 4 === 0 ? 1 : 0;
      const width = 10 + rng() * 9;
      const depth = 11 + rng() * 11;
      const height = 38 + rng() * 48 + tier * 20;
      // Guarantee skyscraper inner wall faces sit strictly >= 15.2 m from center
      // (even with 0.28 m billboard overhang => >= 14.92 m > 14.5 m camera clearance!).
      const innerWallDist = 15.2 + tier * 16 + rng() * 9;
      const baseX = side * (innerWallDist + width * 0.5);
      const offsetZ = (Math.floor(i / 2) / (BUILDING_POOL_COUNT / 2)) * 260 - 20;
      const styleIndex = Math.floor(rng() * this.facadeMats.length);

      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, this.facadeMats[styleIndex]);
      body.scale.set(width, height, depth);
      body.position.y = CANYON_Y + height * 0.5;
      const bodyInk = new THREE.Mesh(bodyGeo, this.inkMat);
      bodyInk.scale.set(width + 0.35, height + 0.2, depth + 0.35);
      bodyInk.position.copy(body.position);
      group.add(body, bodyInk);

      const crown = new THREE.Mesh(bodyGeo, this.parapetMat);
      crown.scale.set(width * 0.72, 4.2, depth * 0.72);
      crown.position.y = CANYON_Y + height + 2.1;
      group.add(crown);

      const spire = new THREE.Mesh(spireGeo, this.metalMat);
      spire.scale.set(1, 8 + rng() * 10, 1);
      spire.position.y = CANYON_Y + height + 8;
      spire.visible = rng() > 0.55;
      group.add(spire);

      let billboard: THREE.Mesh | null = null;
      if (tier === 0 && rng() > 0.48) {
        billboard = new THREE.Mesh(
          bbGeo,
          this.billboardMats[Math.floor(rng() * this.billboardMats.length)],
        );
        billboard.position.set(-side * (width * 0.5 + 0.28), CANYON_Y + height * 0.62, 0);
        billboard.rotation.y = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
        group.add(billboard);
      }

      group.position.set(baseX, 0, -offsetZ);
      this.skylineGroup.add(group);
      this.buildings.push({
        group,
        body,
        crown,
        spire,
        billboard,
        side,
        offsetZ,
        baseX,
        width,
        depth,
        height,
        styleIndex,
      });
    }
  }

  private buildTrafficPool(): void {
    const bodyGeo = new THREE.BoxGeometry(1.15, 0.5, 2.3);
    const cabinGeo = new THREE.BoxGeometry(0.95, 0.38, 1.15);
    const carColors = ['#ffd424', '#f7f9fc', '#e63344', '#2eb8ff', '#ff7b24'];
    const laneXs = [-6.2, -2.1, 2.1, 6.2];

    for (let i = 0; i < CAR_COUNT; i++) {
      const grp = new THREE.Group();
      const isFlying = i >= 24;
      const col = isFlying ? (i % 2 === 0 ? '#00f0ff' : '#ff2b4a') : carColors[i % carColors.length];
      const mat = new THREE.MeshBasicMaterial({ color: col });
      const body = new THREE.Mesh(bodyGeo, mat);
      const cabin = new THREE.Mesh(cabinGeo, mat);
      cabin.position.set(0, 0.36, -0.1);
      grp.add(body, cabin);
      if (isFlying) {
        grp.scale.set(0.75, 0.55, 2.1);
      } else {
        grp.scale.setScalar(1.0);
      }
      const laneX = isFlying
        ? (i % 2 === 0 ? -16.2 - (i % 3) * 4 : 16.2 + (i % 3) * 4)
        : laneXs[i % laneXs.length];
      const dir: -1 | 1 = laneX < 0 ? 1 : -1;
      const offsetZ = (i / CAR_COUNT) * 230 - 15;
      grp.position.set(laneX, isFlying ? 12 + (i % 4) * 5 : CANYON_Y + 0.35, -offsetZ);
      grp.visible = !isFlying;
      this.trafficGroup.add(grp);
      this.cars.push({
        mesh: grp,
        laneX,
        dir,
        speed: isFlying ? 32 + (i % 5) * 6 : 12 + (i % 4) * 4,
        offsetZ,
        isFlying,
      });
    }
  }

  private buildSubwayTrainPool(): void {
    // Sleek ribbed metallic silver NYC commuter subway trains (image_4.png).
    const carLen = 9.2;
    const carW = 2.65;
    const carH = 2.55;
    const gap = 0.45;
    const carGeo = new THREE.BoxGeometry(carW, carH, carLen);
    const roofGeo = new THREE.BoxGeometry(carW * 0.92, 0.24, carLen + 0.05);
    const acGeo = new THREE.BoxGeometry(1.45, 0.22, 1.85);
    const windshieldGeo = new THREE.BoxGeometry(carW * 0.68, 0.85, 0.08);
    const headlightGeo = new THREE.CircleGeometry(0.18, 10);

    const trainSpecs: Array<{ trackX: number; dir: -1 | 1; speed: number; offsetZ: number; cars: number }> = [
      { trackX: -2.35, dir: -1, speed: 34, offsetZ: 28, cars: 3 },
      { trackX: -2.35, dir: -1, speed: 34, offsetZ: 108, cars: 2 },
      { trackX: 2.35, dir: 1, speed: 24, offsetZ: 62, cars: 3 },
      { trackX: 2.35, dir: 1, speed: 24, offsetZ: 138, cars: 2 },
    ];

    for (const spec of trainSpecs) {
      const train = new THREE.Group();
      for (let c = 0; c < spec.cars; c++) {
        const cz = (c - (spec.cars - 1) * 0.5) * (carLen + gap);
        const body = new THREE.Mesh(carGeo, this.subwayCarMat);
        body.position.set(0, carH * 0.5, cz);
        const ink = new THREE.Mesh(carGeo, this.inkMat);
        ink.position.copy(body.position);
        ink.scale.set(1.03, 1.03, 1.015);
        const roof = new THREE.Mesh(roofGeo, this.darkSteelMat);
        roof.position.set(0, carH + 0.08, cz);
        const ac1 = new THREE.Mesh(acGeo, this.metalMat);
        ac1.position.set(0, carH + 0.26, cz - 2.3);
        const ac2 = new THREE.Mesh(acGeo, this.metalMat);
        ac2.position.set(0, carH + 0.26, cz + 2.3);
        train.add(body, ink, roof, ac1, ac2);

        // Glowing cab windshield & twin headlights at both ends so trains read crisp coming or going.
        if (c === 0 || c === spec.cars - 1) {
          const endSign = c === 0 ? -1 : 1;
          const endZ = cz + endSign * (carLen * 0.5 + 0.05);
          const ws = new THREE.Mesh(windshieldGeo, this.subwayWindowMat);
          ws.position.set(0, carH * 0.64, endZ);
          const hlL = new THREE.Mesh(headlightGeo, this.subwayHeadlightMat);
          hlL.position.set(-0.78, carH * 0.28, endZ + endSign * 0.01);
          const hlR = new THREE.Mesh(headlightGeo, this.subwayHeadlightMat);
          hlR.position.set(0.78, carH * 0.28, endZ + endSign * 0.01);
          if (endSign < 0) {
            hlL.rotation.y = Math.PI;
            hlR.rotation.y = Math.PI;
          }
          train.add(ws, hlL, hlR);
        }
      }
      this.subwayGroup.add(train);
      this.subwayTrains.push({
        mesh: train,
        trackX: spec.trackX,
        dir: spec.dir,
        speed: spec.speed,
        offsetZ: spec.offsetZ,
      });
    }
  }

  private buildPortalTunnelPool(): void {
    const ringGeo = new THREE.TorusGeometry(6.4, 0.42, 10, 40);
    const colors = ['#00e5ff', '#ff4fae', '#9d6dff', '#ffd236'];
    for (let i = 0; i < PORTAL_RING_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        transparent: true,
        opacity: 0.88,
      });
      const ring = new THREE.Mesh(ringGeo, mat);
      ring.visible = false;
      this.portalGroup.add(ring);
      this.portalRings.push(ring);
    }
  }

  /** Comic-inked skyline homage to the Sikh Golden Temple (Harmandir Sahib) with Sarovar pool & marble Parikrama. */
  private buildGoldenTempleLandmark(): void {
    const g = this.goldenTempleGroup;
    const marbleMat = new THREE.MeshStandardMaterial({
      color: '#fbf6ea',
      emissive: '#d6ccb4',
      emissiveIntensity: 0.25,
      roughness: 0.55,
      fog: false,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#ffd038',
      emissive: '#d98a00',
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.72,
      fog: false,
    });
    const brightGoldMat = new THREE.MeshBasicMaterial({
      color: '#ffe57a',
      fog: false,
    });
    const waterMat = new THREE.MeshBasicMaterial({
      color: '#19c8e0',
      fog: false,
    });
    const archMat = new THREE.MeshBasicMaterial({
      color: '#3f2e17',
      fog: false,
    });

    // Raised scenic plinth framing the distant horizon terrace.
    const terraceGeo = new THREE.BoxGeometry(58, 1.4, 48);
    const terrace = new THREE.Mesh(terraceGeo, marbleMat);
    terrace.position.set(0, -0.7, 0);
    g.add(terrace);

    // Reflective turquoise Sarovar pool.
    const poolGeo = new THREE.PlaneGeometry(46, 36);
    const pool = new THREE.Mesh(poolGeo, waterMat);
    pool.rotation.x = -Math.PI * 0.5;
    pool.position.set(0, 0.08, 0);
    g.add(pool);

    // White marble Parikrama perimeter walls + subtle corner pavilions.
    const rimFrontGeo = new THREE.BoxGeometry(54, 3.2, 3.4);
    const rimSideGeo = new THREE.BoxGeometry(3.4, 3.2, 42);
    for (const rz of [-19.5, 19.5]) {
      const m = new THREE.Mesh(rimFrontGeo, marbleMat);
      m.position.set(0, 1.6, rz);
      g.add(m);
    }
    for (const rx of [-25.5, 25.5]) {
      const m = new THREE.Mesh(rimSideGeo, marbleMat);
      m.position.set(rx, 1.6, 0);
      g.add(m);
    }
    const cornerDomeGeo = new THREE.SphereGeometry(2.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    for (const cx of [-25.5, 25.5]) {
      for (const cz of [-19.5, 19.5]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(4.6, 6.2, 4.6), marbleMat);
        tower.position.set(cx, 3.1, cz);
        const cap = new THREE.Mesh(cornerDomeGeo, goldMat);
        cap.position.set(cx, 6.2, cz);
        g.add(tower, cap);
      }
    }

    // White marble Darshani Deori causeway bridge reaching the central sanctum.
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.85, 16), marbleMat);
    bridge.position.set(0, 0.52, 11.5);
    g.add(bridge);
    const gate = new THREE.Mesh(new THREE.BoxGeometry(8.5, 7.2, 4.0), marbleMat);
    gate.position.set(0, 3.6, 19.5);
    const gateTrim = new THREE.Mesh(new THREE.BoxGeometry(9.0, 1.0, 4.4), goldMat);
    gateTrim.position.set(0, 7.3, 19.5);
    g.add(gate, gateTrim);

    // Lower gleaming white marble sanctum base.
    const base = new THREE.Mesh(new THREE.BoxGeometry(16, 4.8, 16), marbleMat);
    base.position.set(0, 2.4, 0);
    g.add(base);

    // Decorative arched facade bands on front face.
    for (const ax of [-4.6, 0, 4.6]) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.0, 0.4), archMat);
      arch.position.set(ax, 1.9, 8.05);
      g.add(arch);
    }

    // Upper gleaming golden Darbar Sahib story + parapet rim.
    const upper = new THREE.Mesh(new THREE.BoxGeometry(15.2, 5.2, 15.2), goldMat);
    upper.position.set(0, 7.2, 0);
    const upperOutline = new THREE.Mesh(new THREE.BoxGeometry(15.65, 5.5, 15.65), this.inkMat);
    upperOutline.position.copy(upper.position);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(16.8, 1.0, 16.8), brightGoldMat);
    cornice.position.set(0, 10.0, 0);
    g.add(upper, upperOutline, cornice);

    // Four corner golden chhatri domed kiosks.
    const chhatriBaseGeo = new THREE.CylinderGeometry(1.4, 1.6, 2.6, 8);
    const chhatriDomeGeo = new THREE.SphereGeometry(1.75, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
    for (const dx of [-5.8, 5.8]) {
      for (const dz of [-5.8, 5.8]) {
        const cb = new THREE.Mesh(chhatriBaseGeo, goldMat);
        cb.position.set(dx, 11.4, dz);
        const cd = new THREE.Mesh(chhatriDomeGeo, brightGoldMat);
        cd.position.set(dx, 12.6, dz);
        g.add(cb, cd);
      }
    }

    // Iconic central fluted golden lotus dome + spire finial.
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.1, 2.4, 16), goldMat);
    drum.position.set(0, 11.3, 0);
    const mainDome = new THREE.Mesh(
      new THREE.SphereGeometry(5.0, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.68),
      brightGoldMat,
    );
    mainDome.scale.set(1, 1.18, 1);
    mainDome.position.set(0, 12.4, 0);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.95, 4.4, 8), goldMat);
    spire.position.set(0, 19.6, 0);
    g.add(drum, mainDome, spire);

    // Soft warm golden radiance ring above the sanctum.
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(10.5, 14.5, 24),
      new THREE.MeshBasicMaterial({
        color: '#ffd65c',
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    halo.position.set(0, 11.5, -6);
    g.add(halo);

    // Slight elevated angle so the pool, Parikrama, and golden dome read vividly down the skyline.
    g.scale.setScalar(0.92);
    g.rotation.x = 0.08;
    g.position.set(0, 2.5, -138);
  }

  /** Applies optional character Easter egg tint, Stark/suit billboards, and Golden Temple visibility. */
  setCharacterTheme(characterId: CharacterId | null): void {
    if (this.activeCharacterId === characterId) {
      return;
    }
    this.activeCharacterId = characterId;
    this.applyDimensionAndThemeColors(DIMENSION_VISUALS[this.currentDimension]);
  }

  private applyDimensionAndThemeColors(v: DimensionVisualProfile): void {
    const theme = this.activeCharacterId ? getCharacterTheme(this.activeCharacterId) : null;
    this.targetSkyTop.set(v.skyTop);
    this.targetSkyMid.set(v.skyMid);
    this.targetSkyHorizon.set(v.skyHorizon);
    this.targetSkyBottom.set(v.skyBottom);

    if (theme?.skyTint) {
      const b = theme.skyTint.blend;
      this.targetSkyTop.lerp(new THREE.Color(theme.skyTint.top), b);
      this.targetSkyMid.lerp(new THREE.Color(theme.skyTint.mid), b);
      this.targetSkyHorizon.lerp(new THREE.Color(theme.skyTint.horizon), b);
      this.targetSkyBottom.lerp(new THREE.Color(theme.skyTint.bottom), b);
    }

    const dimBillboard: BillboardSetKey =
      this.currentDimension === 'mumbattan_festival'
        ? 'mumbattan'
        : this.currentDimension === 'earth65_watercolor'
          ? 'earth65'
          : this.currentDimension === 'nueva_york_2099'
            ? 'ny2099'
            : 'nyc';
    const nextBbKey: BillboardSetKey = theme?.billboardSet ?? dimBillboard;
    if (nextBbKey !== this.activeBillboardSetKey || this.billboardMats[0].map !== this.textures.billboardSets[nextBbKey][0]) {
      this.activeBillboardSetKey = nextBbKey;
      const bbSet = this.textures.billboardSets[nextBbKey];
      for (let i = 0; i < this.billboardMats.length; i++) {
        this.billboardMats[i].map = bbSet[i % bbSet.length];
        this.billboardMats[i].needsUpdate = true;
      }
    }

    this.goldenTempleGroup.visible = Boolean(
      theme?.showGoldenTemple || this.currentDimension === 'mumbattan_festival',
    );

    // Character theme surface overrides (cleanly restored to dimension palette for Classic/null).
    this.deckMat.color.set(theme?.deckColor ?? v.deckBase);
    this.parapetMat.color.set(theme?.parapetColor ?? v.parapetColor);
    const facadeColor = theme?.facadeTint ?? '#ffffff';
    const facadeEmissive = theme?.facadeEmissive ?? '#000000';
    const facadeEmissiveInt = theme?.facadeEmissiveIntensity ?? 0;
    this.bodyMat.color.set(facadeColor);
    this.bodyMat.emissive.set(facadeEmissive);
    this.bodyMat.emissiveIntensity = facadeEmissiveInt * 0.65;
    for (const fm of this.facadeMats) {
      fm.color.set(facadeColor);
      fm.emissive.set(facadeEmissive);
      fm.emissiveIntensity = facadeEmissiveInt;
    }

    const id = this.currentDimension;
    if (theme?.forceFacadeStyle === 'neon') {
      this.bodyMat.map = this.textures.neonFacade;
    } else if (theme?.forceFacadeStyle === 'watercolor') {
      this.bodyMat.map = this.textures.watercolorFacade;
    } else if (id === 'earth65_watercolor') {
      this.bodyMat.map = this.textures.watercolorFacade;
    } else if (id === 'mumbattan_festival') {
      this.bodyMat.map = this.textures.mumbattanFacade;
    } else if (id === 'midtown_skybridges') {
      this.bodyMat.map = this.textures.glassFacade;
    } else if (id === 'nueva_york_2099' || id === 'times_square_storm') {
      this.bodyMat.map = this.textures.neonFacade;
    } else {
      this.bodyMat.map = this.textures.brickFacade;
    }
    this.bodyMat.needsUpdate = true;

    for (const b of this.buildings) {
      let matIdx = b.styleIndex;
      if (theme?.forceFacadeStyle === 'neon') matIdx = 4;
      else if (theme?.forceFacadeStyle === 'watercolor') matIdx = 2;
      else if (id === 'brooklyn_sunset') matIdx = b.styleIndex % 4 === 1 ? 1 : 0;
      else if (id === 'midtown_skybridges') matIdx = b.styleIndex % 3 === 0 ? 0 : 1;
      else if (id === 'earth65_watercolor') matIdx = 2;
      else if (id === 'mumbattan_festival') matIdx = b.styleIndex % 3 === 0 ? 0 : 3;
      else if (id === 'times_square_storm' || id === 'nueva_york_2099') matIdx = 4;
      else if (id === 'oscorp_reactor') matIdx = b.styleIndex % 2 === 0 ? 1 : 4;
      b.body.material = this.facadeMats[matIdx];
      if (b.billboard) {
        b.billboard.visible =
          Boolean(theme?.billboardSet) ||
          id === 'times_square_storm' ||
          id === 'nueva_york_2099' ||
          (id === 'midtown_skybridges' && b.styleIndex % 2 === 0);
      }
    }
  }

  /** Switches skyline/deck/sky-dome art direction for the active DimensionId. */
  setDimension(id: DimensionId, visuals?: DimensionVisualProfile): void {
    const v = visuals ?? DIMENSION_VISUALS[id];
    this.currentDimension = id;
    this.currentWeather = v.weather;

    this.targetSunColor.set(v.sunDiskColor);
    this.targetSunDir.set(v.sunDirection[0], v.sunDirection[1], v.sunDirection[2]).normalize();
    this.inkMat.color.set(v.inkColor);
    this.cityGroundMat.color.set(v.hemiGroundColor).multiplyScalar(0.62);
    const vatColors = getTunnelVatColors(id);
    this.tunnelLiquidMat.color.set(vatColors.liquid);
    this.tunnelLiquidMat.emissive.set(vatColors.emissive);
    this.tunnelAccentMat.color.set(vatColors.accent);
    const mutagenColors = getMutagenPoolColors(id);
    this.mutagenPoolMat.color.set(mutagenColors.color);
    this.mutagenPoolMat.emissive.set(mutagenColors.emissive);
    this.mutagenGrateMat.color.set(mutagenColors.grate);

    this.applyDimensionAndThemeColors(v);

    // Show flying traffic streaks in 2099.
    for (const car of this.cars) {
      if (car.isFlying) {
        car.mesh.visible = id === 'nueva_york_2099';
      }
    }

    // Toggle weather visual style.
    const isRain = v.weather === 'rain' || v.weather === 'data_streams';
    this.weatherLines.visible = isRain;
    this.weatherPoints.visible = !isRain && v.weather !== 'clear';
    const ptMat = this.weatherPoints.material as THREE.PointsMaterial;
    const lnMat = this.weatherLines.material as THREE.LineBasicMaterial;
    if (v.weather === 'petals') {
      ptMat.color.set(id === 'earth65_watercolor' ? '#ff9ee0' : '#ffd242');
      ptMat.size = 0.28;
    } else if (v.weather === 'sparks') {
      ptMat.color.set('#38ff9e');
      ptMat.size = 0.22;
    } else {
      ptMat.color.set('#ffe4a6');
      ptMat.size = 0.2;
    }
    lnMat.color.set(id === 'nueva_york_2099' ? '#ff4266' : '#a6e9ff');
  }

  private buildRooftopProp(kind: number): THREE.Group {
    const g = new THREE.Group();
    if (kind === 0) {
      // Classic NYC Water Tower on wooden legs!
      const legGeo = new THREE.CylinderGeometry(0.08, 0.1, 2.2, 6);
      for (const [lx, lz] of [
        [-0.75, -0.75],
        [0.75, -0.75],
        [-0.75, 0.75],
        [0.75, 0.75],
      ]) {
        const leg = new THREE.Mesh(legGeo, this.metalMat);
        leg.position.set(lx, 1.1, lz);
        g.add(leg);
      }
      const tankGeo = new THREE.CylinderGeometry(1.18, 1.18, 2.2, 12);
      const tank = new THREE.Mesh(tankGeo, this.woodMat);
      tank.position.y = 3.25;
      const tankInk = new THREE.Mesh(tankGeo, this.inkMat);
      tankInk.position.copy(tank.position);
      tankInk.scale.setScalar(1.045);
      const roofGeo = new THREE.ConeGeometry(1.38, 1.15, 12);
      const roof = new THREE.Mesh(roofGeo, this.metalMat);
      roof.position.y = 4.9;
      const roofInk = new THREE.Mesh(roofGeo, this.inkMat);
      roofInk.position.copy(roof.position);
      roofInk.scale.setScalar(1.045);
      g.add(tank, tankInk, roof, roofInk);
    } else if (kind === 1) {
      // Curved Silver/Orange Exhaust Vent!
      const boxGeo = new THREE.BoxGeometry(1.25, 1.4, 1.25);
      const base = new THREE.Mesh(boxGeo, this.metalMat);
      base.position.y = 0.7;
      const neckGeo = new THREE.TorusGeometry(0.55, 0.34, 8, 12, Math.PI);
      const neck = new THREE.Mesh(neckGeo, this.orangeMat);
      neck.position.set(0, 1.45, 0.2);
      neck.rotation.y = Math.PI * 0.5;
      const ink = new THREE.Mesh(boxGeo, this.inkMat);
      ink.position.copy(base.position);
      ink.scale.setScalar(1.05);
      g.add(base, ink, neck);
    } else if (kind === 2) {
      // Dark Riveted Steel Billboard Truss Frame with diagonal cross-bracing.
      const legGeo = new THREE.BoxGeometry(0.24, 3.85, 0.24);
      const l1 = new THREE.Mesh(legGeo, this.darkSteelMat);
      l1.position.set(-1.35, 1.92, -0.04);
      const l2 = new THREE.Mesh(legGeo, this.darkSteelMat);
      l2.position.set(1.35, 1.92, -0.04);
      const barGeo = new THREE.BoxGeometry(3.0, 0.16, 0.18);
      const bBot = new THREE.Mesh(barGeo, this.darkSteelMat);
      bBot.position.set(0, 1.25, -0.04);
      const bTop = new THREE.Mesh(barGeo, this.darkSteelMat);
      bTop.position.set(0, 2.2, -0.04);
      const diagGeo = new THREE.BoxGeometry(0.11, 2.95, 0.11);
      const d1 = new THREE.Mesh(diagGeo, this.darkSteelMat);
      d1.position.set(0, 1.72, -0.04);
      d1.rotation.z = 1.18;
      const d2 = new THREE.Mesh(diagGeo, this.darkSteelMat);
      d2.position.set(0, 1.72, -0.04);
      d2.rotation.z = -1.18;
      const backFrameGeo = new THREE.BoxGeometry(4.56, 2.34, 0.14);
      const backFrame = new THREE.Mesh(backFrameGeo, this.darkSteelMat);
      backFrame.position.set(0, 3.4, -0.01);
      const boardGeo = new THREE.BoxGeometry(4.4, 2.2, 0.22);
      const board = new THREE.Mesh(
        boardGeo,
        this.billboardMats[Math.floor(Math.random() * this.billboardMats.length)],
      );
      board.position.set(0, 3.4, 0.14);
      const ink = new THREE.Mesh(boardGeo, this.inkMat);
      ink.position.copy(board.position);
      ink.scale.set(1.03, 1.05, 1.15);
      g.add(l1, l2, bBot, bTop, d1, d2, backFrame, board, ink);
    } else {
      // Rooftop AC unit + Antenna.
      const acGeo = new THREE.BoxGeometry(1.5, 1.05, 1.3);
      const ac = new THREE.Mesh(acGeo, this.metalMat);
      ac.position.y = 0.52;
      const ink = new THREE.Mesh(acGeo, this.inkMat);
      ink.position.copy(ac.position);
      ink.scale.setScalar(1.05);
      const antGeo = new THREE.CylinderGeometry(0.03, 0.08, 3.6, 6);
      const ant = new THREE.Mesh(antGeo, this.metalMat);
      ant.position.set(0.4, 2.6, -0.3);
      g.add(ac, ink, ant);
    }
    return g;
  }

  /** Iconic twin-fin dark-red Oscorp plasma pylon with glowing green vertical slit (image_3.png, image_5.png). */
  private buildOscorpRedPylon(): THREE.Group {
    const g = new THREE.Group();
    const baseGeo = new THREE.CylinderGeometry(0.88, 1.08, 0.56, 8);
    const base = new THREE.Mesh(baseGeo, this.darkSteelMat);
    base.position.y = 0.28;
    const baseInk = new THREE.Mesh(baseGeo, this.inkMat);
    baseInk.position.copy(base.position);
    baseInk.scale.setScalar(1.06);
    g.add(base, baseInk);

    const coreGeo = new THREE.BoxGeometry(0.82, 4.1, 0.72);
    const core = new THREE.Mesh(coreGeo, this.darkSteelMat);
    core.position.y = 2.55;
    const coreInk = new THREE.Mesh(coreGeo, this.inkMat);
    coreInk.position.copy(core.position);
    coreInk.scale.set(1.08, 1.02, 1.08);
    g.add(core, coreInk);

    const slitGeo = new THREE.BoxGeometry(0.18, 2.2, 0.8);
    const slit = new THREE.Mesh(slitGeo, this.cautionGreenMat);
    slit.position.y = 2.15;
    g.add(slit);

    // Tall angled twin red mechanical armor fins flanking core.
    const finGeo = new THREE.BoxGeometry(0.38, 4.45, 0.88);
    for (const side of [-1, 1] as const) {
      const fin = new THREE.Mesh(finGeo, this.oscorpRedPylonMat);
      fin.position.set(side * 0.64, 2.75, 0);
      fin.rotation.z = side * 0.09;
      const finInk = new THREE.Mesh(finGeo, this.inkMat);
      finInk.position.copy(fin.position);
      finInk.rotation.copy(fin.rotation);
      finInk.scale.set(1.09, 1.02, 1.08);
      g.add(fin, finInk);
    }
    const capGeo = new THREE.BoxGeometry(1.18, 0.36, 0.86);
    const cap = new THREE.Mesh(capGeo, this.oscorpRedPylonMat);
    cap.position.y = 4.78;
    const capInk = new THREE.Mesh(capGeo, this.inkMat);
    capInk.position.copy(cap.position);
    capInk.scale.setScalar(1.06);
    g.add(cap, capInk);
    return g;
  }

  /** Giant horizontal orange fuel silo on red/white striped frame + yellow perforated climb ramp (image_6.png). */
  private buildOrangeFuelTankRamp(): THREE.Group {
    const g = new THREE.Group();
    const pedW = 2.6;
    const pedL = 10.6;
    const pedH = 1.95;

    // Corrugated dark steel lower chassis with bold red/white caution stripe plinth skirt.
    const boxGeo = new THREE.BoxGeometry(pedW, pedH, pedL);
    const box = new THREE.Mesh(boxGeo, this.darkSteelMat);
    box.position.y = pedH * 0.5;
    const boxInk = new THREE.Mesh(boxGeo, this.inkMat);
    boxInk.position.copy(box.position);
    boxInk.scale.set(1.04, 1.04, 1.02);
    g.add(box, boxInk);

    const stripeGeo = new THREE.BoxGeometry(pedW + 0.14, 0.44, pedL + 0.14);
    const stripe = new THREE.Mesh(stripeGeo, this.redWhiteStripeMat);
    stripe.position.y = 0.24;
    g.add(stripe);

    // Angled dark steel A-frame trestle legs bracing silo flanks.
    const legGeo = new THREE.CylinderGeometry(0.14, 0.18, 3.8, 6);
    for (const lz of [-3.6, 0, 3.6]) {
      for (const side of [-1, 1] as const) {
        const leg = new THREE.Mesh(legGeo, this.darkSteelMat);
        leg.position.set(side * 1.48, 1.75, lz);
        leg.rotation.z = side * 0.24;
        g.add(leg);
      }
    }

    // Giant horizontal burnt-orange industrial fuel silo tank with hazard diamonds.
    const tankGeo = new THREE.CylinderGeometry(1.32, 1.32, 9.8, 16);
    const tank = new THREE.Mesh(tankGeo, this.orangeTankMat);
    tank.rotation.x = Math.PI * 0.5;
    tank.position.y = 3.2;
    const tankInk = new THREE.Mesh(tankGeo, this.inkMat);
    tankInk.position.copy(tank.position);
    tankInk.rotation.copy(tank.rotation);
    tankInk.scale.set(1.04, 1.015, 1.04);
    g.add(tank, tankInk);

    const capGeo = new THREE.SphereGeometry(1.31, 14, 10);
    for (const ez of [-4.9, 4.9]) {
      const cap = new THREE.Mesh(capGeo, this.orangeTankMat);
      cap.position.set(0, 3.2, ez);
      cap.scale.set(1, 1, 0.55);
      const capInk = new THREE.Mesh(capGeo, this.inkMat);
      capInk.position.copy(cap.position);
      capInk.scale.set(1.04, 1.04, 0.58);
      g.add(cap, capInk);
    }

    // Yellow perforated metal climb ramp sloping cleanly up the approach face!
    const rampGeo = new THREE.BoxGeometry(2.1, 0.26, 6.2);
    const ramp = new THREE.Mesh(rampGeo, this.yellowRampMat);
    ramp.position.set(0, 1.85, 7.6);
    ramp.rotation.x = 0.58;
    const rampInk = new THREE.Mesh(rampGeo, this.inkMat);
    rampInk.position.copy(ramp.position);
    rampInk.rotation.copy(ramp.rotation);
    rampInk.scale.set(1.05, 1.2, 1.02);
    g.add(ramp, rampInk);

    return g;
  }

  /** Corrugated blue-gray steel maintenance shed for elevated_overpass rooftops (image_6.png). */
  private buildMaintenanceShed(): THREE.Group {
    const g = new THREE.Group();
    const shedGeo = new THREE.BoxGeometry(3.2, 2.8, 5.2);
    const shed = new THREE.Mesh(shedGeo, this.corrugatedMat);
    shed.position.y = 1.4;
    const ink = new THREE.Mesh(shedGeo, this.inkMat);
    ink.position.copy(shed.position);
    ink.scale.set(1.04, 1.04, 1.03);
    const roofGeo = new THREE.BoxGeometry(3.6, 0.24, 5.6);
    const roof = new THREE.Mesh(roofGeo, this.darkSteelMat);
    roof.position.y = 2.9;
    roof.rotation.z = -0.14;
    const roofInk = new THREE.Mesh(roofGeo, this.inkMat);
    roofInk.position.copy(roof.position);
    roofInk.rotation.copy(roof.rotation);
    roofInk.scale.set(1.03, 1.15, 1.03);
    const ventGeo = new THREE.BoxGeometry(0.95, 0.65, 1.2);
    const vent = new THREE.Mesh(ventGeo, this.metalMat);
    vent.position.set(-0.6, 0.34, 3.15);
    g.add(shed, ink, roof, roofInk, vent);
    return g;
  }

  /** Twin elevated NYC commuter subway viaduct tracks beneath web_swing/subway_canyon (image_4.png). */
  private buildSubwayViaduct(seg: TrackSegment, zSign: -1 | 1): THREE.Group {
    const g = new THREE.Group();
    g.name = 'SubwayViaduct';
    const wZ = (z: number) => z * zSign;
    const centerZ = wZ(seg.startZ + seg.length * 0.5);
    const deckY = seg.deckY - SUBWAY_VIADUCT_DROP;
    const viaductW = 10.6;

    // Steel box girder bridge bed.
    const bedGeo = new THREE.BoxGeometry(viaductW, 0.85, seg.length);
    const bed = new THREE.Mesh(bedGeo, this.subwayTrackMat);
    bed.position.set(0, deckY - 0.425, centerZ);
    const bedInk = new THREE.Mesh(bedGeo, this.inkMat);
    bedInk.position.copy(bed.position);
    bedInk.scale.set(1.02, 1.1, 1.002);
    g.add(bed, bedInk);

    // Dual rail pairs per track (-2.35 and +2.35).
    const railGeo = new THREE.BoxGeometry(0.14, 0.18, seg.length);
    for (const trackX of [-2.35, 2.35]) {
      for (const side of [-0.72, 0.72]) {
        const rail = new THREE.Mesh(railGeo, this.metalMat);
        rail.position.set(trackX + side, deckY + 0.09, centerZ);
        g.add(rail);
      }
    }

    // Wooden cross-ties spaced cleanly along the viaduct bed.
    const tieGeo = new THREE.BoxGeometry(2.1, 0.09, 0.34);
    const tieCount = Math.max(4, Math.floor(seg.length / 2.2));
    for (let i = 0; i < tieCount; i++) {
      const tz = wZ(seg.startZ + ((i + 0.5) / tieCount) * seg.length);
      for (const trackX of [-2.35, 2.35]) {
        const tie = new THREE.Mesh(tieGeo, this.subwayTieMat);
        tie.position.set(trackX, deckY + 0.03, tz);
        g.add(tie);
      }
    }

    // Yellow/black caution grated maintenance walkways flanking both outer edges (image_4.png).
    const walkGeo = new THREE.BoxGeometry(1.15, 0.18, seg.length);
    for (const side of [-1, 1] as const) {
      const walk = new THREE.Mesh(walkGeo, this.tunnelCurbMat);
      walk.position.set(side * (viaductW * 0.5 - 0.52), deckY + 0.09, centerZ);
      g.add(walk);
    }

    // Heavy steel viaduct support columns dropping down to street canyon.
    const colH = Math.max(6, deckY - 0.85 - CANYON_Y);
    const colGeo = new THREE.BoxGeometry(0.95, colH, 0.95);
    const colCount = Math.max(1, Math.floor(seg.length / 18));
    for (let i = 0; i < colCount; i++) {
      const cz = wZ(seg.startZ + ((i + 0.5) / colCount) * seg.length);
      for (const side of [-1, 1] as const) {
        const col = new THREE.Mesh(colGeo, this.darkSteelMat);
        col.position.set(side * 4.2, CANYON_Y + colH * 0.5, cz);
        g.add(col);
      }
    }
    return g;
  }

  /**
   * Single-lane shut-off catwalk over bubbling neon-green mutagen acid pool / dimension chasm
   * (image_7.png & image_5.png). Strict visual read: ONLY 1 lane open!
   */
  private buildNarrowCatwalkSegment(
    seg: TrackSegment,
    roadW: number,
    zSign: -1 | 1,
    popProps: PopPropRef[],
  ): THREE.Group {
    const g = new THREE.Group();
    g.name = 'NarrowCatwalkSegment';
    const wZ = (z: number) => z * zSign;
    const laneW = seg.laneWidth || 2.6;
    const openLane = seg.openLanes?.[0] ?? 0;
    const laneX = openLane * laneW;
    const catwalkW = 2.85;
    const slabH = 0.52;
    const poolY = seg.deckY - 2.2;
    const centerZ = wZ(seg.startZ + seg.length * 0.5);

    // 1. Deep glowing bubbling mutagen acid pool spanning the full chasm beneath & beside closed lanes!
    const poolW = Math.max(19.0, roadW + 10.6);
    const poolGeo = new THREE.PlaneGeometry(poolW, seg.length);
    const pool = new THREE.Mesh(poolGeo, this.mutagenPoolMat);
    pool.rotation.x = -Math.PI * 0.5;
    pool.position.set(0, poolY, centerZ);
    g.add(pool);

    // Solid skyscraper substructure below poolY down to CANYON_Y so catwalk never floats.
    const baseTopY = poolY - 0.08;
    const baseH = Math.max(12, baseTopY - CANYON_Y);
    const baseW = Math.max(roadW + 9.5, 17.9);
    const baseGeo = new THREE.BoxGeometry(baseW, baseH, seg.length);
    const baseMesh = new THREE.Mesh(baseGeo, this.bodyMat);
    baseMesh.position.set(0, baseTopY - baseH * 0.5, centerZ);
    const baseInk = new THREE.Mesh(baseGeo, this.inkMat);
    baseInk.position.copy(baseMesh.position);
    baseInk.scale.set(1.01, 1.005, 1.005);
    g.add(baseMesh, baseInk);

    // Flanking industrial basin walls, glowing side grates & red pipes (image_7.png).
    const wallGeo = new THREE.BoxGeometry(1.1, 6.2, seg.length);
    const grateGeo = new THREE.BoxGeometry(1.4, 0.22, seg.length);
    const grateStripGeo = new THREE.BoxGeometry(0.18, 0.26, seg.length);
    const pipeGeo = new THREE.CylinderGeometry(0.32, 0.32, seg.length, 8);
    for (const side of [-1, 1] as const) {
      const wall = new THREE.Mesh(wallGeo, this.tunnelWallMat);
      wall.position.set(side * 8.4, poolY + 3.1, centerZ);
      g.add(wall);

      const grate = new THREE.Mesh(grateGeo, this.darkSteelMat);
      grate.position.set(side * 6.9, poolY + 0.38, centerZ);
      const glowEdge = new THREE.Mesh(grateStripGeo, this.mutagenGrateMat);
      glowEdge.position.set(side * 6.18, poolY + 0.4, centerZ);
      g.add(grate, glowEdge);

      const pipe = new THREE.Mesh(pipeGeo, this.oscorpRedPylonMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(side * 7.55, seg.deckY + 1.45, centerZ);
      g.add(pipe);
    }

    // 2. Single raised metallic catwalk OR glowing electric-blue glass runway (respects gaps!).
    const walkMat = seg.hasGlassRunway ? this.glassRunwayMat : this.catwalkMat;
    const addWalkSpan = (startLogicalZ: number, len: number): void => {
      if (len <= 0.4) return;
      const cz = wZ(startLogicalZ + len * 0.5);
      const deckGeo = new THREE.BoxGeometry(catwalkW, slabH, len);
      const deck = new THREE.Mesh(deckGeo, walkMat);
      deck.position.set(laneX, seg.deckY - slabH * 0.5, cz);
      deck.receiveShadow = true;
      const ink = new THREE.Mesh(deckGeo, this.inkMat);
      ink.position.copy(deck.position);
      ink.scale.set(1.045, 1.12, 1.005);
      g.add(deck, ink);

      // Low side steel guard rails + glowing cyan trim for glass runway.
      const railGeo = new THREE.BoxGeometry(0.11, 0.44, len);
      const trimGeo = new THREE.BoxGeometry(0.14, 0.08, len);
      for (const side of [-1, 1] as const) {
        const rail = new THREE.Mesh(railGeo, this.darkSteelMat);
        rail.position.set(laneX + side * (catwalkW * 0.5 + 0.06), seg.deckY + 0.14, cz);
        g.add(rail);
        if (seg.hasGlassRunway) {
          const trim = new THREE.Mesh(trimGeo, this.glassEdgeMat);
          trim.position.set(laneX + side * (catwalkW * 0.5 - 0.06), seg.deckY + 0.04, cz);
          g.add(trim);
        }
      }

      // Pier support struts down into the bubbling mutagen pool.
      const pierH = Math.max(0.8, seg.deckY - slabH - poolY);
      const pierGeo = new THREE.BoxGeometry(0.55, pierH, 0.65);
      const pierCount = Math.max(1, Math.floor(len / 9.5));
      for (let i = 0; i < pierCount; i++) {
        const pz = wZ(startLogicalZ + ((i + 0.5) / pierCount) * len);
        for (const side of [-0.92, 0.92]) {
          const pier = new THREE.Mesh(pierGeo, this.darkSteelMat);
          pier.position.set(laneX + side, poolY + pierH * 0.5, pz);
          g.add(pier);
        }
      }
    };

    if (
      seg.hasGap &&
      seg.gapStartOffset !== undefined &&
      seg.gapLength !== undefined &&
      seg.gapLength > 0.5
    ) {
      addWalkSpan(seg.startZ, Math.max(0.5, seg.gapStartOffset));
      const gapEnd = seg.startZ + seg.gapStartOffset + seg.gapLength;
      addWalkSpan(gapEnd, seg.endZ - gapEnd);
    } else {
      addWalkSpan(seg.startZ, seg.length);
    }

    // 3. Entry yellow/black caution gate barriers blocking off the 2 shut-off lanes!
    const gateZ = wZ(seg.startZ + 0.55);
    const barGeo = new THREE.BoxGeometry(2.35, 0.68, 0.24);
    const postGeo = new THREE.BoxGeometry(0.18, 1.55, 0.24);
    const beaconGeo = new THREE.SphereGeometry(0.16, 10, 8);
    for (const lane of [-1, 0, 1] as const) {
      if (lane === openLane) continue;
      const barrier = new THREE.Group();
      barrier.position.set(lane * laneW, seg.deckY, gateZ);
      const bar = new THREE.Mesh(barGeo, this.tunnelCurbMat);
      bar.position.y = 1.05;
      const barInk = new THREE.Mesh(barGeo, this.inkMat);
      barInk.position.copy(bar.position);
      barInk.scale.set(1.05, 1.08, 1.15);
      const postL = new THREE.Mesh(postGeo, this.darkSteelMat);
      postL.position.set(-0.98, 0.77, 0);
      const postR = new THREE.Mesh(postGeo, this.darkSteelMat);
      postR.position.set(0.98, 0.77, 0);
      const beacon = new THREE.Mesh(beaconGeo, this.blastBeaconWarnMat);
      beacon.position.set(0, 1.56, 0);
      barrier.add(bar, barInk, postL, postR, beacon);
      g.add(barrier);
      popProps.push({ obj: barrier, tx: 1, ty: 1, tz: 1 });
    }

    // Clean entry threshold lip under the active open lane.
    const lipGeo = new THREE.BoxGeometry(catwalkW + 0.3, 0.16, 0.55);
    const lip = new THREE.Mesh(lipGeo, this.tunnelCurbMat);
    lip.position.set(laneX, seg.deckY - 0.04, wZ(seg.startZ + 0.26));
    g.add(lip);

    return g;
  }

  private buildBlastDoor(seg: TrackSegment, roadW: number, zSign: -1 | 1): BlastDoorRefs {
    const group = new THREE.Group();
    group.name = 'BlastDoorPortal';
    const doorLogicalOffset = 1.2;
    const doorZ = (seg.startZ + doorLogicalOffset) * zSign;
    group.position.set(0, seg.deckY, doorZ);

    const halfRoad = roadW * 0.5;
    const leafW = halfRoad + 0.65; // 4.85 m when roadW=8.4
    const doorH = 7.35; // 7.35 m clear opening height under header beam
    const closedX = leafW * 0.5;
    const openOffset = halfRoad + 0.72; // clear opening = 2 * 4.92 = 9.84 m wide!

    // Sliding armored left & right door leaves (with OSCORP 10A warning stencil + ink border).
    const leafGeo = new THREE.BoxGeometry(leafW, doorH, 0.52);
    const makeLeaf = (xSign: -1 | 1): THREE.Group => {
      const leaf = new THREE.Group();
      const mesh = new THREE.Mesh(leafGeo, this.blastDoorMat);
      const ink = new THREE.Mesh(leafGeo, this.inkMat);
      ink.scale.set(1.015, 1.015, 1.12);
      leaf.add(mesh, ink);
      // Heavy leading-edge vertical bumper bar on inner seam.
      const edgeGeo = new THREE.BoxGeometry(0.24, doorH, 0.64);
      const edge = new THREE.Mesh(edgeGeo, this.tunnelCurbMat);
      edge.position.set(-xSign * (leafW * 0.5 - 0.12), 0, 0);
      leaf.add(edge);
      leaf.position.set(xSign * closedX, doorH * 0.5, 0);
      return leaf;
    };

    const leftLeaf = makeLeaf(-1);
    const rightLeaf = makeLeaf(1);
    group.add(leftLeaf, rightLeaf);

    // Heavy armored portal frame pylons + pocket wing housings for retracted leaves.
    const pylonGeo = new THREE.BoxGeometry(1.3, doorH + 1.6, 1.65);
    const pocketGeo = new THREE.BoxGeometry(3.8, doorH + 0.4, 1.05);
    for (const side of [-1, 1] as const) {
      const pylon = new THREE.Mesh(pylonGeo, this.darkSteelMat);
      pylon.position.set(side * (halfRoad + 1.35), (doorH + 1.6) * 0.5, 0);
      const pylonInk = new THREE.Mesh(pylonGeo, this.inkMat);
      pylonInk.position.copy(pylon.position);
      pylonInk.scale.set(1.045, 1.02, 1.05);
      group.add(pylon, pylonInk);

      const stripeGeo = new THREE.BoxGeometry(0.32, doorH * 0.85, 1.72);
      const stripe = new THREE.Mesh(stripeGeo, this.tunnelCurbMat);
      stripe.position.set(side * (halfRoad + 0.92), doorH * 0.45, 0);
      group.add(stripe);

      // Pocket housing tucking open leaves cleanly behind armored bulkheads.
      const pocket = new THREE.Mesh(pocketGeo, this.tunnelWallMat);
      pocket.position.set(side * (halfRoad + 3.9), (doorH + 0.4) * 0.5, -0.05);
      const pocketInk = new THREE.Mesh(pocketGeo, this.inkMat);
      pocketInk.position.copy(pocket.position);
      pocketInk.scale.set(1.02, 1.02, 1.06);
      group.add(pocket, pocketInk);
    }

    // Overhead armored header lintel beam (bottom at y = 7.35 m -> huge camera/hero clearance!).
    const headerGeo = new THREE.BoxGeometry(roadW + 4.4, 1.55, 1.75);
    const header = new THREE.Mesh(headerGeo, this.blastHeaderMat);
    header.position.set(0, doorH + 0.775, 0);
    const headerInk = new THREE.Mesh(headerGeo, this.inkMat);
    headerInk.position.copy(header.position);
    headerInk.scale.set(1.015, 1.04, 1.04);
    group.add(header, headerInk);

    // Status light beacons (amber while closed, reactor green while opening/open).
    const beaconGeo = new THREE.BoxGeometry(2.6, 0.24, 1.88);
    const warnBeacon = new THREE.Mesh(beaconGeo, this.blastBeaconWarnMat);
    warnBeacon.position.set(0, doorH + 1.62, 0);
    const openBeacon = new THREE.Mesh(beaconGeo, this.blastBeaconOpenMat);
    openBeacon.position.copy(warnBeacon.position);
    openBeacon.visible = false;
    group.add(warnBeacon, openBeacon);

    return {
      group,
      leftLeaf,
      rightLeaf,
      warnBeacon,
      openBeacon,
      closedX,
      openOffset,
      doorLogicalOffset,
    };
  }

  private buildTunnelEnclosure(
    seg: TrackSegment,
    roadW: number,
    zSign: -1 | 1,
    popProps: PopPropRef[],
  ): THREE.Group {
    const tunnelGroup = new THREE.Group();
    tunnelGroup.name = 'IndoorTunnelEnclosure';
    const wZ = (z: number) => z * zSign;
    const centerZ = wZ(seg.startZ + seg.length * 0.5);
    const halfRoad = roadW * 0.5;
    const wallInnerX = halfRoad + 1.35; // 5.55 m from center (11.1 m wide corridor)
    const wallH = 5.4;
    const archRise = 2.8; // inner ceiling apex = 5.4 + 2.8 = 8.2 m above deckY!

    // Solid left & right laboratory bulkhead walls.
    const wallGeo = new THREE.BoxGeometry(0.55, wallH, seg.length);
    for (const side of [-1, 1] as const) {
      const wall = new THREE.Mesh(wallGeo, this.tunnelWallMat);
      wall.position.set(side * (wallInnerX + 0.275), seg.deckY + wallH * 0.5, centerZ);
      const wallInk = new THREE.Mesh(wallGeo, this.inkMat);
      wallInk.position.copy(wall.position);
      wallInk.scale.set(1.06, 1.01, 1.005);
      tunnelGroup.add(wall, wallInk);

      // Horizontal glowing side containment pipes above & below the vats.
      const pipeGeo = new THREE.CylinderGeometry(0.11, 0.11, seg.length, 6);
      for (const py of [0.74, 4.72]) {
        const pipe = new THREE.Mesh(pipeGeo, this.tunnelAccentMat);
        pipe.rotation.x = Math.PI * 0.5;
        pipe.position.set(side * (wallInnerX - 0.14), seg.deckY + py, centerZ);
        tunnelGroup.add(pipe);
      }

      // Recessed deck edge accent runner strips strictly on curb border.
      const edgeStripGeo = new THREE.BoxGeometry(0.14, 0.04, seg.length);
      const edgeStrip = new THREE.Mesh(edgeStripGeo, this.tunnelAccentMat);
      edgeStrip.position.set(side * (halfRoad - 0.08), seg.deckY + 0.02, centerZ);
      tunnelGroup.add(edgeStrip);
    }

    // Smooth curved industrial ceiling shell spanning wall-to-wall with inner apex at y = 8.2 m.
    const ceilingGeo = new THREE.CylinderGeometry(1, 1, seg.length, 20, 1, true, Math.PI * 0.5, Math.PI);
    const ceiling = new THREE.Mesh(ceilingGeo, this.tunnelCeilingMat);
    ceiling.scale.set(wallInnerX + 0.15, 1, archRise);
    ceiling.rotation.x = Math.PI * 0.5;
    ceiling.position.set(0, seg.deckY + wallH, centerZ);
    tunnelGroup.add(ceiling);

    // Ribbed structural steel ceiling arches + overhead hazard light strips.
    const archPts: THREE.Vector3[] = [];
    const segSteps = 12;
    for (let s = 0; s <= segSteps; s++) {
      const ang = (s / segSteps) * Math.PI;
      archPts.push(new THREE.Vector3(Math.cos(ang) * (wallInnerX - 0.04), Math.sin(ang) * (archRise - 0.08), 0));
    }
    const archCurve = new THREE.CatmullRomCurve3(archPts);
    const ribGeo = new THREE.TubeGeometry(archCurve, 14, 0.24, 5, false);
    const lightGeo = new THREE.BoxGeometry(2.6, 0.14, 0.34);

    const ribCount = Math.max(2, Math.floor(seg.length / 9.5) + 1);
    for (let i = 0; i < ribCount; i++) {
      const rz = wZ(seg.startZ + ((i + 0.5) / ribCount) * seg.length);
      const rib = new THREE.Mesh(ribGeo, this.darkSteelMat);
      rib.position.set(0, seg.deckY + wallH, rz);
      const ribInk = new THREE.Mesh(ribGeo, this.inkMat);
      ribInk.position.copy(rib.position);
      ribInk.scale.set(1.01, 1.02, 1.15);
      tunnelGroup.add(rib, ribInk);

      const light = new THREE.Mesh(lightGeo, this.tunnelAccentMat);
      light.position.set(0, seg.deckY + wallH + archRise - 0.28, rz);
      tunnelGroup.add(light);
    }

    // Glowing neon mutagen vats lining left & right laboratory walls (added to popProps!).
    const vatCount = Math.max(2, Math.floor(seg.length / 8.5));
    const vatCapGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.42, 10);
    const vatCylGeo = new THREE.CylinderGeometry(0.5, 0.5, 3.15, 10);
    const vatSpecGeo = new THREE.BoxGeometry(0.11, 2.7, 0.04);

    for (let i = 0; i < vatCount; i++) {
      const vz = seg.startZ + ((i + 0.5) / vatCount) * seg.length;
      if (
        seg.hasGap &&
        seg.gapStartOffset !== undefined &&
        seg.gapLength !== undefined &&
        vz >= seg.startZ + seg.gapStartOffset - 1 &&
        vz <= seg.startZ + seg.gapStartOffset + seg.gapLength + 1
      ) {
        continue;
      }
      for (const side of [-1, 1] as const) {
        const vat = new THREE.Group();
        vat.position.set(side * (wallInnerX - 0.68), seg.deckY, wZ(vz));

        const botCap = new THREE.Mesh(vatCapGeo, this.darkSteelMat);
        botCap.position.y = 0.52;
        const botInk = new THREE.Mesh(vatCapGeo, this.inkMat);
        botInk.position.copy(botCap.position);
        botInk.scale.setScalar(1.06);

        const topCap = new THREE.Mesh(vatCapGeo, this.darkSteelMat);
        topCap.position.y = 4.1;
        const topInk = new THREE.Mesh(vatCapGeo, this.inkMat);
        topInk.position.copy(topCap.position);
        topInk.scale.setScalar(1.06);

        const liquid = new THREE.Mesh(vatCylGeo, this.tunnelLiquidMat);
        liquid.position.y = 2.31;
        const liqInk = new THREE.Mesh(vatCylGeo, this.inkMat);
        liqInk.position.copy(liquid.position);
        liqInk.scale.set(1.07, 1.01, 1.07);

        const spec = new THREE.Mesh(vatSpecGeo, this.vatGlassMat);
        spec.position.set(-side * 0.49, 2.31, 0.14);
        spec.rotation.y = side === -1 ? Math.PI * 0.35 : -Math.PI * 0.35;

        vat.add(botCap, botInk, topCap, topInk, liquid, liqInk, spec);
        tunnelGroup.add(vat);
        popProps.push({ obj: vat, tx: 1, ty: 1, tz: 1 });
      }
    }

    // Green mutagen floor-edge trough grates lining both sides of the laboratory deck (image_5.png, image_7.png).
    const troughGeo = new THREE.BoxGeometry(0.62, 0.06, seg.length);
    const barCrossGeo = new THREE.BoxGeometry(0.68, 0.09, 0.14);
    const barCount = Math.max(4, Math.floor(seg.length / 2.8));
    for (const side of [-1, 1] as const) {
      const trough = new THREE.Mesh(troughGeo, this.mutagenGrateMat);
      trough.position.set(side * (halfRoad + 0.56), seg.deckY + 0.3, centerZ);
      tunnelGroup.add(trough);
      for (let b = 0; b < barCount; b++) {
        const bz = wZ(seg.startZ + ((b + 0.5) / barCount) * seg.length);
        const cross = new THREE.Mesh(barCrossGeo, this.darkSteelMat);
        cross.position.set(side * (halfRoad + 0.56), seg.deckY + 0.32, bz);
        tunnelGroup.add(cross);
      }
    }

    // Side biohazard containment drums tucked along wall ledges.
    const drumGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.88, 10);
    const drumRimGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.09, 10);
    const drumCount = Math.max(1, Math.floor(seg.length / 16));
    for (let i = 0; i < drumCount; i++) {
      const dz = seg.startZ + ((i + 0.25) / drumCount) * seg.length;
      if (
        seg.hasGap &&
        seg.gapStartOffset !== undefined &&
        seg.gapLength !== undefined &&
        dz >= seg.startZ + seg.gapStartOffset - 1 &&
        dz <= seg.startZ + seg.gapStartOffset + seg.gapLength + 1
      ) {
        continue;
      }
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const drum = new THREE.Group();
      drum.position.set(side * (wallInnerX - 0.72), seg.deckY + 0.32, wZ(dz));
      const body = new THREE.Mesh(drumGeo, this.tunnelCurbMat);
      body.position.y = 0.44;
      const bodyInk = new THREE.Mesh(drumGeo, this.inkMat);
      bodyInk.position.copy(body.position);
      bodyInk.scale.setScalar(1.07);
      const top = new THREE.Mesh(drumRimGeo, this.darkSteelMat);
      top.position.y = 0.88;
      drum.add(body, bodyInk, top);
      tunnelGroup.add(drum);
      popProps.push({ obj: drum, tx: 1, ty: 1, tz: 1 });
    }

    // Glowing electric-blue glass center strip inside tunnel (image_5.png).
    if (seg.hasGlassRunway) {
      const stripLane = seg.openLanes?.[0] ?? 0;
      const stripX = stripLane * (seg.laneWidth || 2.6);
      const stripW = 2.75;
      const addGlassSpan = (startLogicalZ: number, len: number): void => {
        if (len <= 0.4) return;
        const gz = wZ(startLogicalZ + len * 0.5);
        const stripGeo = new THREE.BoxGeometry(stripW, 0.06, len);
        const strip = new THREE.Mesh(stripGeo, this.glassRunwayMat);
        strip.position.set(stripX, seg.deckY + 0.03, gz);
        tunnelGroup.add(strip);
        const railGeo = new THREE.BoxGeometry(0.11, 0.09, len);
        for (const side of [-1, 1] as const) {
          const rail = new THREE.Mesh(railGeo, this.darkSteelMat);
          rail.position.set(stripX + side * (stripW * 0.5 + 0.05), seg.deckY + 0.04, gz);
          tunnelGroup.add(rail);
        }
      };
      if (
        seg.hasGap &&
        seg.gapStartOffset !== undefined &&
        seg.gapLength !== undefined &&
        seg.gapLength > 0.5
      ) {
        addGlassSpan(seg.startZ, Math.max(0.5, seg.gapStartOffset));
        const gapEnd = seg.startZ + seg.gapStartOffset + seg.gapLength;
        addGlassSpan(gapEnd, seg.endZ - gapEnd);
      } else {
        addGlassSpan(seg.startZ, seg.length);
      }
    }

    return tunnelGroup;
  }

  private buildExitPortal(seg: TrackSegment, roadW: number, zSign: -1 | 1): ExitPortalRefs {
    const group = new THREE.Group();
    group.name = 'TunnelExitPortal';
    const portalZ = (seg.endZ - 1.4) * zSign;
    const centerY = seg.deckY + 3.35;
    group.position.set(0, centerY, portalZ);

    // Armored framing ring anchoring the purple rift archway into the tunnel walls/deck.
    const frameGeo = new THREE.TorusGeometry(Math.max(5.15, roadW * 0.62), 0.36, 8, 30);
    const frame = new THREE.Mesh(frameGeo, this.darkSteelMat);
    const frameInk = new THREE.Mesh(frameGeo, this.inkMat);
    frameInk.scale.setScalar(1.03);
    group.add(frame, frameInk);

    // Glowing outer purple vortex torus + counter-rotating inner violet-magenta energy ring.
    const outerGeo = new THREE.TorusGeometry(4.85, 0.24, 8, 32);
    const outerRing = new THREE.Mesh(outerGeo, this.portalArchOuterMat);
    const innerGeo = new THREE.TorusGeometry(4.52, 0.14, 8, 28);
    const innerRing = new THREE.Mesh(innerGeo, this.portalArchInnerMat);
    group.add(outerRing, innerRing);

    return { group, outerRing, innerRing };
  }

  private addDeckSlab(
    parent: THREE.Group,
    roadWidth: number,
    length: number,
    centerZ: number,
    topY: number,
    isRamp: boolean,
    startY?: number,
    endY?: number,
    zSign: -1 | 1 = -1,
    isTunnel = false,
    useYellowRamp = false,
  ): void {
    const slabH = 0.6;
    const mat = isRamp
      ? useYellowRamp
        ? this.yellowRampMat
        : this.rampMat
      : isTunnel
        ? this.tunnelDeckMat
        : this.deckMat;

    if (isRamp && startY !== undefined && endY !== undefined) {
      const rise = endY - startY;
      const slopeLen = Math.hypot(length, rise);
      const angle = Math.atan2(rise, length);
      const geo = new THREE.BoxGeometry(roadWidth, slabH, slopeLen);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, (startY + endY) * 0.5 - slabH * 0.5, centerZ);
      mesh.rotation.x = -zSign * angle;
      mesh.receiveShadow = true;
      const ink = new THREE.Mesh(geo, this.inkMat);
      ink.position.copy(mesh.position);
      ink.rotation.copy(mesh.rotation);
      ink.scale.set(1.015, 1.08, 1.01);
      parent.add(mesh, ink);
      return;
    }

    // Main riveted metal rooftop or industrial tunnel deck plate.
    const deckGeo = new THREE.BoxGeometry(roadWidth, slabH, length);
    const deck = new THREE.Mesh(deckGeo, mat);
    deck.position.set(0, topY - slabH * 0.5, centerZ);
    deck.receiveShadow = true;
    parent.add(deck);

    // Tall skyscraper drop column below the rooftop down into the street canyon.
    const colH = Math.max(12, topY - CANYON_Y);
    const colGeo = new THREE.BoxGeometry(roadWidth + 1.4, colH, length);
    const col = new THREE.Mesh(colGeo, this.bodyMat);
    col.position.set(0, topY - slabH - colH * 0.5, centerZ);
    const colInk = new THREE.Mesh(colGeo, this.inkMat);
    colInk.position.copy(col.position);
    colInk.scale.set(1.025, 1.005, 1.012);
    parent.add(col, colInk);

    if (isTunnel) {
      // Raised caution side curbs filling gap between deck edge and laboratory walls.
      const curbGeo = new THREE.BoxGeometry(1.4, 0.36, length);
      for (const side of [-1, 1] as const) {
        const curb = new THREE.Mesh(curbGeo, this.tunnelCurbMat);
        curb.position.set(side * (roadWidth * 0.5 + 0.7), topY + 0.14, centerZ);
        curb.receiveShadow = true;
        const cInk = new THREE.Mesh(curbGeo, this.inkMat);
        cInk.position.copy(curb.position);
        cInk.scale.set(1.04, 1.08, 1.005);
        parent.add(curb, cInk);
      }
      return;
    }

    // Outer concrete parapet walls strictly outside active playable lanes.
    const pGeo = new THREE.BoxGeometry(0.68, 0.92, length);
    for (const side of [-1, 1] as const) {
      const p = new THREE.Mesh(pGeo, this.parapetMat);
      p.position.set(side * (roadWidth * 0.5 + 0.34), topY + 0.14, centerZ);
      p.receiveShadow = true;
      const pInk = new THREE.Mesh(pGeo, this.inkMat);
      pInk.position.copy(p.position);
      pInk.scale.set(1.06, 1.06, 1.005);
      parent.add(p, pInk);

      // Oscorp glowing green conduits along parapets.
      if (this.currentDimension === 'oscorp_reactor') {
        const pipeGeo = new THREE.CylinderGeometry(0.14, 0.14, length, 8);
        const pipe = new THREE.Mesh(pipeGeo, this.oscorpGlowMat);
        pipe.rotation.x = Math.PI * 0.5;
        pipe.position.set(side * (roadWidth * 0.5 + 0.72), topY + 0.35, centerZ);
        parent.add(pipe);
      }
    }
  }

  private buildSegmentEntry(seg: TrackSegment, zSign: -1 | 1): SegmentMeshEntry {
    const group = new THREE.Group();
    const rng = makeRng(seg.propsSeed || seg.id * 997 + 17);
    const wZ = (z: number) => z * zSign;
    const roadW = Math.max(8.4, seg.roadWidth || 8.4);
    const environmentStyle: NonNullable<TrackSegment['environmentStyle']> =
      seg.environmentStyle ?? 'rooftop';
    const isTunnel = environmentStyle === 'indoor_tunnel';
    const isNarrowCatwalk = environmentStyle === 'narrow_catwalk';
    const isOverpass = environmentStyle === 'elevated_overpass';
    const isSubwayCanyon = environmentStyle === 'subway_canyon';
    const popProps: PopPropRef[] = [];
    let rooftopPropsGroup: THREE.Group | null = null;
    let tunnelGroup: THREE.Group | null = null;
    let blastDoor: BlastDoorRefs | null = null;
    let exitPortal: ExitPortalRefs | null = null;

    if (seg.mode === 'wall_crawl' || seg.isWallCrawl) {
      // Exterior glass-and-steel skyscraper facade: flanking walls drop BELOW the climbing face
      // so Spider-Man unmistakably clings onto an open skyscraper wall instead of floating inside a trough!
      const wallH = Math.max(36, seg.length * 0.85);
      const sideWallGeo = new THREE.BoxGeometry(1.4, wallH, seg.length);
      const centerZ = wZ(seg.startZ + seg.length * 0.5);
      for (const side of [-1, 1] as const) {
        const wall = new THREE.Mesh(sideWallGeo, this.wallCrawlDeckMat);
        wall.position.set(side * (roadW * 0.5 + 1.05), seg.deckY - wallH * 0.52, centerZ);
        const wallInk = new THREE.Mesh(sideWallGeo, this.inkMat);
        wallInk.position.copy(wall.position);
        wallInk.scale.set(1.04, 1.01, 1.01);
        group.add(wall, wallInk);

        // Crisp recessed dark steel exterior window-wall trim rail along each edge.
        const pilasterGeo = new THREE.BoxGeometry(0.48, 0.55, seg.length);
        const pilaster = new THREE.Mesh(pilasterGeo, this.darkSteelMat);
        pilaster.position.set(side * (roadW * 0.5 + 0.24), seg.deckY + 0.08, centerZ);
        const pInk = new THREE.Mesh(pilasterGeo, this.inkMat);
        pInk.position.copy(pilaster.position);
        pInk.scale.set(1.06, 1.08, 1.005);
        group.add(pilaster, pInk);
      }

      // Vertical skyscraper glass-window & steel-mullion climbing wall surface.
      const slabH = 0.6;
      const facadeGeo = new THREE.BoxGeometry(roadW, slabH, seg.length);
      const facadeDeck = new THREE.Mesh(facadeGeo, this.wallCrawlDeckMat);
      facadeDeck.position.set(0, seg.deckY - slabH * 0.5, centerZ);
      facadeDeck.receiveShadow = true;
      group.add(facadeDeck);

      // Horizontal skyscraper floor-ledge beams across the climbing facade every 8m for crisp vertical parallax.
      const ledgeGeo = new THREE.BoxGeometry(roadW + 0.4, 0.14, 0.42);
      for (let zOff = 6; zOff < seg.length - 4; zOff += 8) {
        const ledge = new THREE.Mesh(ledgeGeo, this.darkSteelMat);
        ledge.position.set(0, seg.deckY - 0.04, wZ(seg.startZ + zOff));
        group.add(ledge);
      }

      const colH = Math.max(12, seg.deckY - CANYON_Y);
      const colGeo = new THREE.BoxGeometry(roadW + 1.4, colH, seg.length);
      const col = new THREE.Mesh(colGeo, this.bodyMat);
      col.position.set(0, seg.deckY - slabH - colH * 0.5, centerZ);
      group.add(col);

      // Dramatic dark riveted steel rooftop cornice beam framing the open sky at exit!
      const corniceGeo = new THREE.BoxGeometry(roadW + 2.2, 0.9, 1.05);
      const cornice = new THREE.Mesh(corniceGeo, this.darkSteelMat);
      cornice.position.set(0, seg.deckY + 6.4, wZ(seg.endZ));
      const cInk = new THREE.Mesh(corniceGeo, this.inkMat);
      cInk.position.copy(cornice.position);
      cInk.scale.set(1.03, 1.1, 1.1);
      group.add(cornice, cInk);
    } else if (seg.mode === 'web_swing' || isSubwayCanyon) {
      // Wide open street canyon chasm bridged by widened Manhattan skyway girder trusses!
      if (seg.length > 0 && seg.hasWebAnchor !== false) {
        const beamCount = Math.max(1, Math.floor(seg.length / 22));
        const spanW = roadW + 30;
        const chordGeo = new THREE.BoxGeometry(spanW, 0.42, 0.58);
        const strutVGeo = new THREE.BoxGeometry(0.22, 1.75, 0.28);
        const strutDGeo = new THREE.BoxGeometry(0.16, 2.75, 0.2);
        const gussetGeo = new THREE.BoxGeometry(0.54, 0.54, 0.66);
        const hangerGeo = new THREE.BoxGeometry(0.95, 22, 0.95);
        for (let i = 0; i < beamCount; i++) {
          const zMid = wZ(seg.startZ + ((i + 0.5) / beamCount) * seg.length);
          const trussY = seg.deckY + 14.8;
          const topY = trussY + 1.75;

          const botChord = new THREE.Mesh(chordGeo, this.darkSteelMat);
          botChord.position.set(0, trussY, zMid);
          const botInk = new THREE.Mesh(chordGeo, this.inkMat);
          botInk.position.copy(botChord.position);
          botInk.scale.set(1.01, 1.18, 1.16);

          const topChord = new THREE.Mesh(chordGeo, this.darkSteelMat);
          topChord.position.set(0, topY, zMid);
          const topInk = new THREE.Mesh(chordGeo, this.inkMat);
          topInk.position.copy(topChord.position);
          topInk.scale.set(1.01, 1.18, 1.16);
          group.add(botChord, botInk, topChord, topInk);

          // Vertical steel web struts & X-bracing diagonals along girder span.
          const bayCount = 8;
          const bayW = (spanW - 4) / bayCount;
          for (let b = 0; b <= bayCount; b++) {
            const bx = -(spanW - 4) * 0.5 + b * bayW;
            const v = new THREE.Mesh(strutVGeo, this.darkSteelMat);
            v.position.set(bx, trussY + 0.875, zMid);
            group.add(v);
            if (b % 2 === 0) {
              const g1 = new THREE.Mesh(gussetGeo, this.darkSteelMat);
              g1.position.set(bx, trussY, zMid);
              group.add(g1);
            }
            if (b < bayCount) {
              const cx = bx + bayW * 0.5;
              const d = new THREE.Mesh(strutDGeo, this.darkSteelMat);
              d.position.set(cx, trussY + 0.875, zMid);
              d.rotation.z = b % 2 === 0 ? 1.05 : -1.05;
              group.add(d);
            }
          }

          // Anchored side hanger columns pushed wide (|x| = 16.4 m) to guarantee side-on camera clearance!
          for (const side of [-1, 1] as const) {
            const col = new THREE.Mesh(hangerGeo, this.darkSteelMat);
            col.position.set(side * (roadW * 0.5 + 12.2), seg.deckY + 7.5, zMid);
            group.add(col);
          }
        }
      }

      // Twin elevated NYC commuter subway viaduct underneath the swing arc (image_4.png).
      group.add(this.buildSubwayViaduct(seg, zSign));
    } else if (seg.mode === 'free_fall') {
      // Portal tunnel walls frame open void downward without solid roof blocking view.
      const frameGeo = new THREE.TorusGeometry(6.8, 0.28, 8, 28);
      const zMid = wZ(seg.startZ + seg.length * 0.5);
      const frame = new THREE.Mesh(frameGeo, this.holoArchMat);
      frame.position.set(0, seg.deckY, zMid);
      group.add(frame);
    } else if (isNarrowCatwalk) {
      // Single-lane shut-off catwalk over bubbling mutagen pool — hides wide rooftop deck & parapets!
      rooftopPropsGroup = this.buildNarrowCatwalkSegment(seg, roadW, zSign, popProps);
      group.add(rooftopPropsGroup);
    } else {
      // Standard rooftop, elevated overpass, ramp, or enclosed indoor reactor tunnel with genuine gap cutouts!
      const isRamp = Math.abs(seg.deckY - seg.elevation) > 0.05 && seg.length > 0;
      const useYellowRamp = isOverpass && isRamp;
      if (isRamp) {
        this.addDeckSlab(
          group,
          roadW,
          seg.length,
          wZ(seg.startZ + seg.length * 0.5),
          seg.deckY,
          true,
          seg.elevation,
          seg.deckY,
          zSign,
          isTunnel,
          useYellowRamp,
        );
      } else if (
        seg.hasGap &&
        seg.gapStartOffset !== undefined &&
        seg.gapLength !== undefined &&
        seg.gapLength > 0.5
      ) {
        const deckALen = Math.max(0.5, seg.gapStartOffset);
        const deckACenter = wZ(seg.startZ + deckALen * 0.5);
        this.addDeckSlab(group, roadW, deckALen, deckACenter, seg.deckY, false, undefined, undefined, zSign, isTunnel);

        const gapEnd = seg.startZ + seg.gapStartOffset + seg.gapLength;
        const deckBLen = seg.endZ - gapEnd;
        if (deckBLen > 0.5) {
          this.addDeckSlab(group, roadW, deckBLen, wZ(gapEnd + deckBLen * 0.5), seg.deckY, false, undefined, undefined, zSign, isTunnel);
        }
      } else {
        this.addDeckSlab(group, roadW, seg.length, wZ(seg.startZ + seg.length * 0.5), seg.deckY, false, undefined, undefined, zSign, isTunnel);
      }

      if (isTunnel) {
        tunnelGroup = this.buildTunnelEnclosure(seg, roadW, zSign, popProps);
        group.add(tunnelGroup);
      } else {
        rooftopPropsGroup = new THREE.Group();
        rooftopPropsGroup.name = isOverpass ? 'OverpassProps' : 'RooftopProps';

        if (isOverpass) {
          // Giant orange fuel-tank silos + yellow perforated climb ramps, corrugated sheds, & twin red pylons (image_6.png, image_3.png).
          const midZ = seg.startZ + seg.length * 0.5;
          const siloSide: -1 | 1 = seg.index % 2 === 0 ? -1 : 1;
          if (seg.hasOrangeTankRamp || seg.length >= 20) {
            const silo = this.buildOrangeFuelTankRamp();
            silo.position.set(siloSide * (roadW * 0.5 + 2.6), seg.deckY, wZ(midZ));
            if (zSign < 0) silo.rotation.y = 0;
            rooftopPropsGroup.add(silo);
            popProps.push({ obj: silo, tx: 1, ty: 1, tz: 1 });
          }

          const shed = this.buildMaintenanceShed();
          shed.position.set(-siloSide * (roadW * 0.5 + 2.95), seg.deckY, wZ(seg.startZ + seg.length * 0.62));
          rooftopPropsGroup.add(shed);
          popProps.push({ obj: shed, tx: 1, ty: 1, tz: 1 });

          // Twin red Oscorp plasma pylons flanking the skyline edge!
          for (const pSide of [-1, 1] as const) {
            const pylon = this.buildOscorpRedPylon();
            pylon.position.set(pSide * (roadW * 0.5 + 1.95), seg.deckY, wZ(seg.startZ + Math.min(6, seg.length * 0.22)));
            rooftopPropsGroup.add(pylon);
            popProps.push({ obj: pylon, tx: 1, ty: 1, tz: 1 });
          }
        } else {
          // Outer rooftop set-dressing props (strictly outside active lanes: |x| >= roadW*0.5 + 1.8).
          const propCount = Math.min(4, Math.max(1, Math.floor(seg.length / 18)));
          for (let i = 0; i < propCount; i++) {
            const offset = (i + 0.5) / propCount;
            const propZ = seg.startZ + offset * seg.length;
            if (
              seg.hasGap &&
              seg.gapStartOffset !== undefined &&
              seg.gapLength !== undefined &&
              propZ >= seg.startZ + seg.gapStartOffset - 1 &&
              propZ <= seg.startZ + seg.gapStartOffset + seg.gapLength + 1
            ) {
              continue;
            }
            const side: -1 | 1 = rng() > 0.5 ? 1 : -1;
            const prop = rng() < 0.22
              ? this.buildOscorpRedPylon()
              : this.buildRooftopProp(Math.floor(rng() * 4));
            prop.position.set(side * (roadW * 0.5 + 2.3 + rng() * 1.4), seg.deckY, wZ(propZ));
            prop.rotation.y = side === -1 ? Math.PI * 0.12 : -Math.PI * 0.12;
            rooftopPropsGroup.add(prop);
            popProps.push({ obj: prop, tx: 1, ty: 1, tz: 1 });
          }
        }

        // Mumbattan colorful festival garlands & ornate arches high across rooftops!
        if (this.currentDimension === 'mumbattan_festival') {
          const archGeo = new THREE.TorusGeometry(roadW * 0.56, 0.2, 6, 18, Math.PI);
          const arch = new THREE.Mesh(archGeo, this.garlandMats[seg.index % this.garlandMats.length]);
          arch.position.set(0, seg.deckY + 4.8, wZ(seg.startZ + seg.length * 0.5));
          rooftopPropsGroup.add(arch);

          const pennantGeo = new THREE.ConeGeometry(0.32, 0.65, 3);
          for (let p = -3; p <= 3; p++) {
            const pen = new THREE.Mesh(
              pennantGeo,
              this.garlandMats[(seg.index + p + 8) % this.garlandMats.length],
            );
            pen.rotation.x = Math.PI;
            const t = p / 3;
            pen.position.set(t * (roadW * 0.5), seg.deckY + 5.8 - t * t * 0.9, wZ(seg.startZ + seg.length * 0.5));
            rooftopPropsGroup.add(pen);
          }
        }

        // Nueva York 2099 glowing crimson/cyan holographic skyway arches!
        if (this.currentDimension === 'nueva_york_2099') {
          const archGeo = new THREE.TorusGeometry(roadW * 0.68, 0.22, 6, 24, Math.PI);
          const archMat = seg.index % 2 === 0 ? this.holoArchMat : this.oscorpGlowMat;
          const arch = new THREE.Mesh(archGeo, archMat);
          arch.position.set(0, seg.deckY + 4.2, wZ(seg.startZ + seg.length * 0.5));
          rooftopPropsGroup.add(arch);
        }

        group.add(rooftopPropsGroup);
      }
    }

    // Optional sliding OSCORP 10A blast door at segment entrance.
    if (seg.hasBlastDoor) {
      blastDoor = this.buildBlastDoor(seg, roadW, zSign);
      group.add(blastDoor.group);
    }

    // Optional glowing purple rift exit portal archway at segment end.
    if (seg.hasTunnelExitPortal) {
      exitPortal = this.buildExitPortal(seg, roadW, zSign);
      group.add(exitPortal.group);
    }

    return {
      key: this.getSegmentKey(seg),
      group,
      lastUsedFrame: this.frameCounter,
      propsSeed: seg.propsSeed,
      mode: seg.mode,
      environmentStyle,
      rooftopPropsGroup,
      tunnelGroup,
      blastDoor,
      exitPortal,
      popProps,
    };
  }

  /** Builds a collision-free cache key covering every geometric field used by buildSegmentEntry. */
  private getSegmentKey(seg: TrackSegment): string {
    return [
      seg.id,
      Math.round(seg.startZ * 10),
      Math.round(seg.length * 10),
      seg.dimension,
      seg.mode,
      seg.hasGap ? 1 : 0,
      Math.round((seg.gapStartOffset ?? 0) * 10),
      Math.round((seg.gapLength ?? 0) * 10),
      Math.round(seg.elevation * 100),
      Math.round(seg.deckY * 100),
      Math.round((seg.roadWidth || 8.4) * 10),
      seg.propsSeed,
      seg.environmentStyle ?? 'rooftop',
      seg.openLanes ? seg.openLanes.join(',') : '',
      seg.hasGlassRunway ? 1 : 0,
      seg.hasOrangeTankRamp ? 1 : 0,
      seg.hasBlastDoor ? 1 : 0,
      seg.hasTunnelExitPortal ? 1 : 0,
    ].join(':');
  }

  /** Immediately removes and disposes all cached track segment meshes on run transitions. */
  clearSegments(): void {
    for (const entry of this.segmentPool.values()) {
      this.segmentGroup.remove(entry.group);
      entry.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.geometry) {
          m.geometry.dispose();
        }
      });
    }
    this.segmentPool.clear();
  }

  /**
   * Synchronizes visible TrackSegment meshes with the engine's WorldSnapshot.
   * Pass `originZ = snapshot.distance` to keep the player near world Z=0 for crisp shadows,
   * or omit (`0`) to place segments directly at `z * zSign`.
   */
  syncWorld(
    snapshot: WorldSnapshot,
    visuals: DimensionVisualProfile,
    elapsedSec: number,
    zSign: -1 | 1 = -1,
    originZ = 0,
  ): void {
    this.frameCounter++;
    if (snapshot.dimension !== this.currentDimension) {
      this.setDimension(snapshot.dimension, visuals);
    }

    const activeKeys = new Set<string>();
    const groupShiftZ = -originZ * zSign;
    const playerWorldZ = (snapshot.distance - originZ) * zSign;
    let hasSubway = false;
    let bestSubwayDist = Infinity;
    let subwayDeckY = 0;

    for (const seg of snapshot.segments) {
      const key = this.getSegmentKey(seg);
      activeKeys.add(key);
      let entry = this.segmentPool.get(key);
      if (!entry) {
        entry = this.buildSegmentEntry(seg, zSign);
        this.segmentPool.set(key, entry);
        this.segmentGroup.add(entry.group);
      }
      entry.group.position.z = groupShiftZ;
      entry.group.visible = true;
      entry.lastUsedFrame = this.frameCounter;

      if (seg.mode === 'web_swing' || seg.environmentStyle === 'subway_canyon') {
        hasSubway = true;
        const dSeg = Math.abs(seg.startZ + seg.length * 0.5 - snapshot.distance);
        if (dSeg < bestSubwayDist) {
          bestSubwayDist = dSeg;
          subwayDeckY = seg.deckY;
        }
      }

      // Explicitly toggle rooftop vs tunnel vs door/portal visibility on pooled entries.
      const isTunnel = seg.environmentStyle === 'indoor_tunnel';
      if (entry.rooftopPropsGroup) entry.rooftopPropsGroup.visible = !isTunnel;
      if (entry.tunnelGroup) entry.tunnelGroup.visible = isTunnel;

      // Smoothly slide blast door leaves apart as player closes from 48 m -> 18 m.
      if (entry.blastDoor) {
        const bd = entry.blastDoor;
        bd.group.visible = Boolean(seg.hasBlastDoor);
        if (bd.group.visible) {
          const doorWorldZ = (seg.startZ + bd.doorLogicalOffset - originZ) * zSign;
          const distAhead = (doorWorldZ - playerWorldZ) * zSign;
          const rawOpen = THREE.MathUtils.clamp((48 - distAhead) / 30, 0, 1);
          const openT = 1 - Math.pow(1 - rawOpen, 3);
          bd.leftLeaf.position.x = -bd.closedX - openT * bd.openOffset;
          bd.rightLeaf.position.x = bd.closedX + openT * bd.openOffset;
          bd.warnBeacon.visible = openT < 0.25;
          bd.openBeacon.visible = openT >= 0.25;
        }
      }

      // Spin glowing purple rift exit portal rings.
      if (entry.exitPortal) {
        entry.exitPortal.group.visible = Boolean(seg.hasTunnelExitPortal);
        if (entry.exitPortal.group.visible) {
          entry.exitPortal.outerRing.rotation.z = elapsedSec * 1.1;
          entry.exitPortal.innerRing.rotation.z = -elapsedSec * 2.4;
        }
      }

      // Dynamic elastic prop pop-up as segment start enters 62 m -> 38 m ahead.
      const segDistAhead = seg.startZ - snapshot.distance;
      let propScale = 1;
      if (segDistAhead >= 62) {
        propScale = 0.01;
      } else if (segDistAhead > 38) {
        const rawT = THREE.MathUtils.clamp((62 - segDistAhead) / 24, 0, 1);
        propScale = Math.max(0.01, backOutOvershoot(rawT));
      }
      if (originZ === 12 && segDistAhead < 38) {
        propScale = 1;
      }
      for (let i = 0; i < entry.popProps.length; i++) {
        const p = entry.popProps[i];
        p.obj.scale.set(p.tx * propScale, p.ty * propScale, p.tz * propScale);
      }
    }

    this.hasActiveSubway = hasSubway;
    this.activeSubwayDeckY = subwayDeckY;
    this.subwayGroup.visible = hasSubway;
    this.targetCanyonExtraOffset = hasSubway ? 1.8 : 0;

    // Evict stale segments outside active track window to keep GPU memory tight.
    for (const [key, entry] of this.segmentPool.entries()) {
      if (!activeKeys.has(key)) {
        entry.group.visible = false;
        if (this.frameCounter - entry.lastUsedFrame > 18) {
          this.segmentGroup.remove(entry.group);
          entry.group.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh && m.geometry) {
              m.geometry.dispose();
            }
          });
          this.segmentPool.delete(key);
        }
      }
    }

    // Position spinning multiverse portal rings ahead/downward during free_fall.
    const inPortal = snapshot.mode === 'free_fall';
    for (let i = 0; i < this.portalRings.length; i++) {
      const ring = this.portalRings[i];
      ring.visible = inPortal;
      if (inPortal) {
        ring.position.set(
          Math.sin(i * 0.7) * 1.4,
          snapshot.playerY - 1.5 - i * 3.8,
          playerWorldZ + zSign * (8 + i * 7.5),
        );
        ring.rotation.x = Math.PI * 0.25;
        ring.rotation.z = this.frameCounter * 0.04 + i * 0.5;
      }
    }
  }

  /**
   * Animates sky dome lerps, parallax skyline recycling, street canyon cars, and weather.
   * When the player stays near world Z=0 (`originZ = snapshot.distance`), pass `scrollDistance = snapshot.distance`
   * so flanking skyscrapers scroll smoothly with parallax.
   */
  update(
    dt: number,
    elapsedSec: number,
    playerPos: { x: number; y: number; z: number },
    speed: number,
    zSign: -1 | 1 = -1,
    scrollDistance?: number,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    // Keep sky dome & street canyon centered around player.
    this.skyMesh.position.set(playerPos.x, playerPos.y, playerPos.z);
    this.skyMat.uniforms.uTime.value = elapsedSec;
    const t = 1 - Math.exp(-safeDt * 3.2);
    this.skyMat.uniforms.uTop.value.lerp(this.targetSkyTop, t);
    this.skyMat.uniforms.uMid.value.lerp(this.targetSkyMid, t);
    this.skyMat.uniforms.uHorizon.value.lerp(this.targetSkyHorizon, t);
    this.skyMat.uniforms.uBottom.value.lerp(this.targetSkyBottom, t);
    this.skyMat.uniforms.uSunColor.value.lerp(this.targetSunColor, t);
    this.skyMat.uniforms.uSunDir.value.lerp(this.targetSunDir, t).normalize();

    this.canyonMesh.position.set(0, CANYON_Y, playerPos.z + zSign * 95);
    this.cityGroundMesh.position.set(0, CANYON_Y - 0.15, playerPos.z + zSign * 95);
    if (this.goldenTempleGroup.visible) {
      this.goldenTempleGroup.position.set(playerPos.x * 0.15, 2.5 + Math.max(0, playerPos.y * 0.25), playerPos.z + zSign * 138);
    }
    this.textures.road.offset.y -= safeDt * speed * 0.08 * -zSign;

    // Gently churn bubbling mutagen acid pools / holo chasms.
    this.textures.mutagenPool.offset.x += safeDt * 0.08;
    this.textures.mutagenPool.offset.y += safeDt * 0.14 * -zSign;

    // Smoothly widen skyscraper canyon extra clearance on web_swing / subway_canyon segments.
    const canyonK = 1 - Math.exp(-safeDt * 4.5);
    this.canyonExtraOffset += (this.targetCanyonExtraOffset - this.canyonExtraOffset) * canyonK;

    // Recycle flanking Manhattan skyscrapers seamlessly along player Z.
    const span = 260;
    if (scrollDistance !== undefined) {
      for (const b of this.buildings) {
        const wrapped = (((b.offsetZ - scrollDistance * 0.92) % span) + span) % span - 35;
        b.group.position.x = b.baseX + b.side * this.canyonExtraOffset;
        b.group.position.z = playerPos.z + zSign * wrapped;
      }
    } else {
      for (const b of this.buildings) {
        b.group.position.x = b.baseX + b.side * this.canyonExtraOffset;
        const rel = b.group.position.z - playerPos.z;
        if (zSign < 0) {
          if (rel > 45) b.group.position.z -= span;
          else if (rel < -(span - 45)) b.group.position.z += span;
        } else {
          if (rel < -45) b.group.position.z += span;
          else if (rel > span - 45) b.group.position.z -= span;
        }
      }
    }

    // Animate tiny sunlit street canyon cars & 2099 flying traffic.
    for (const car of this.cars) {
      if (!car.mesh.visible) continue;
      car.offsetZ += car.dir * car.speed * safeDt;
      const worldZ = playerPos.z + zSign * (((car.offsetZ + 2300) % 230) - 25);
      car.mesh.position.z = worldZ;
    }

    // Animate streaking metallic silver NYC commuter subway trains below web_swing/subway_canyon!
    if (this.hasActiveSubway) {
      const trainY = this.activeSubwayDeckY - SUBWAY_VIADUCT_DROP + 0.12;
      const subwaySpan = 200;
      for (const tr of this.subwayTrains) {
        tr.offsetZ += tr.dir * tr.speed * safeDt;
        const wrapped = (((tr.offsetZ + 2000) % subwaySpan) + subwaySpan) % subwaySpan - 35;
        tr.mesh.position.set(tr.trackX, trainY, playerPos.z + zSign * wrapped);
      }
    }

    // Animate dimension weather around camera/player.
    const isRain = this.currentWeather === 'rain' || this.currentWeather === 'data_streams';
    if (isRain) {
      for (let i = 0; i < WEATHER_COUNT; i++) {
        const s = this.weatherSeeds[i];
        let x = this.weatherPositions[i * 3];
        let y = this.weatherPositions[i * 3 + 1];
        let z = this.weatherPositions[i * 3 + 2];
        y -= safeDt * (this.currentWeather === 'rain' ? 32 : 12) * s;
        z += safeDt * speed * 0.45 * -zSign;
        if (y < -4) y += 22;
        if (z > 24) z -= 48;
        if (z < -24) z += 48;
        this.weatherPositions[i * 3] = x;
        this.weatherPositions[i * 3 + 1] = y;
        this.weatherPositions[i * 3 + 2] = z;

        const base = i * 6;
        const wx = playerPos.x + x;
        const wy = playerPos.y + y;
        const wz = playerPos.z + z;
        const streakLen = this.currentWeather === 'rain' ? 1.15 : 2.1;
        this.weatherRainPos[base] = wx;
        this.weatherRainPos[base + 1] = wy;
        this.weatherRainPos[base + 2] = wz;
        this.weatherRainPos[base + 3] = wx + (this.currentWeather === 'rain' ? 0.14 : 0);
        this.weatherRainPos[base + 4] = wy + (this.currentWeather === 'rain' ? streakLen : 0);
        this.weatherRainPos[base + 5] = wz + (this.currentWeather === 'data_streams' ? streakLen : 0);
      }
      this.weatherLines.geometry.attributes.position.needsUpdate = true;
    } else if (this.weatherPoints.visible) {
      const ptAttr = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < WEATHER_COUNT; i++) {
        const s = this.weatherSeeds[i];
        let x = this.weatherPositions[i * 3] + Math.sin(elapsedSec * 1.4 + i) * safeDt * 0.9;
        let y = this.weatherPositions[i * 3 + 1];
        let z = this.weatherPositions[i * 3 + 2];
        y += (this.currentWeather === 'sparks' ? 3.8 : -1.2) * safeDt * s;
        if (y > 16) y -= 18;
        if (y < -3) y += 18;
        this.weatherPositions[i * 3] = x;
        this.weatherPositions[i * 3 + 1] = y;
        this.weatherPositions[i * 3 + 2] = z;
        ptAttr.setXYZ(i, playerPos.x + x, playerPos.y + y, playerPos.z + z);
      }
      ptAttr.needsUpdate = true;
    }
  }

  /** Releases all procedural textures, geometries, and materials cleanly. */
  dispose(): void {
    this.segmentGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    this.skylineGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    this.trafficGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat.dispose();
      }
    });
    const disposedSubwayGeos = new Set<THREE.BufferGeometry>();
    this.subwayGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry && !disposedSubwayGeos.has(m.geometry)) {
        disposedSubwayGeos.add(m.geometry);
        m.geometry.dispose();
      }
    });
    this.portalGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });

    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.canyonMesh.geometry.dispose();
    (this.canyonMesh.material as THREE.Material).dispose();
    this.cityGroundMesh.geometry.dispose();
    this.cityGroundMat.dispose();
    this.weatherPoints.geometry.dispose();
    (this.weatherPoints.material as THREE.Material).dispose();
    this.weatherLines.geometry.dispose();
    (this.weatherLines.material as THREE.Material).dispose();

    this.inkMat.dispose();
    this.deckMat.dispose();
    this.wallCrawlDeckMat.dispose();
    this.rampMat.dispose();
    this.parapetMat.dispose();
    this.bodyMat.dispose();
    this.woodMat.dispose();
    this.metalMat.dispose();
    this.darkSteelMat.dispose();
    this.orangeMat.dispose();
    for (const m of this.garlandMats) m.dispose();
    this.oscorpGlowMat.dispose();
    this.holoArchMat.dispose();
    this.tunnelDeckMat.dispose();
    this.tunnelWallMat.dispose();
    this.tunnelCeilingMat.dispose();
    this.tunnelCurbMat.dispose();
    this.tunnelLiquidMat.dispose();
    this.tunnelAccentMat.dispose();
    this.vatGlassMat.dispose();
    this.blastDoorMat.dispose();
    this.blastHeaderMat.dispose();
    this.blastBeaconWarnMat.dispose();
    this.blastBeaconOpenMat.dispose();
    this.portalArchOuterMat.dispose();
    this.portalArchInnerMat.dispose();
    this.glassRunwayMat.dispose();
    this.catwalkMat.dispose();
    this.mutagenPoolMat.dispose();
    this.mutagenGrateMat.dispose();
    this.orangeTankMat.dispose();
    this.yellowRampMat.dispose();
    this.redWhiteStripeMat.dispose();
    this.corrugatedMat.dispose();
    this.oscorpRedPylonMat.dispose();
    this.subwayCarMat.dispose();
    this.subwayWindowMat.dispose();
    this.subwayHeadlightMat.dispose();
    this.subwayTrackMat.dispose();
    this.subwayTieMat.dispose();
    this.cautionGreenMat.dispose();
    this.glassEdgeMat.dispose();
    for (const m of this.facadeMats) m.dispose();
    for (const m of this.billboardMats) m.dispose();

    this.textures.deck.dispose();
    this.textures.parapet.dispose();
    this.textures.road.dispose();
    this.textures.brickFacade.dispose();
    this.textures.glassFacade.dispose();
    this.textures.watercolorFacade.dispose();
    this.textures.mumbattanFacade.dispose();
    this.textures.neonFacade.dispose();
    this.textures.wallCrawlFacade.dispose();
    this.textures.rampDeck.dispose();
    this.textures.tunnelDeck.dispose();
    this.textures.tunnelWall.dispose();
    this.textures.blastDoor.dispose();
    this.textures.blastHeader.dispose();
    this.textures.curbHazard.dispose();
    this.textures.glassRunway.dispose();
    this.textures.catwalkDeck.dispose();
    this.textures.mutagenPool.dispose();
    this.textures.orangeTank.dispose();
    this.textures.yellowRamp.dispose();
    this.textures.redWhiteStripe.dispose();
    this.textures.corrugatedMetal.dispose();
    this.textures.subwayCar.dispose();
    for (const set of Object.values(this.textures.billboardSets)) {
      for (const t of set) t.dispose();
    }
  }
}
