import * as THREE from 'three';
import type { DimensionId, DimensionWeather, TrackSegment, WorldSnapshot } from '../types/game';
import { DIMENSION_VISUALS, type DimensionVisualProfile } from './RendererManager';

type BillboardSetKey = 'nyc' | 'mumbattan' | 'earth65' | 'ny2099';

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

interface SegmentMeshEntry {
  key: string;
  group: THREE.Group;
  lastUsedFrame: number;
  propsSeed: number;
  mode: TrackSegment['mode'];
}

const SKY_RADIUS = 320;
const CANYON_Y = -28;
const BUILDING_POOL_COUNT = 34;
const CAR_COUNT = 34;
const PORTAL_RING_COUNT = 12;
const WEATHER_COUNT = 220;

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
  };

  const billboardSets: Record<BillboardSetKey, THREE.CanvasTexture[]> = {
    nyc: billboardSetSpecs.nyc.map(makeBillboardTex),
    mumbattan: billboardSetSpecs.mumbattan.map(makeBillboardTex),
    earth65: billboardSetSpecs.earth65.map(makeBillboardTex),
    ny2099: billboardSetSpecs.ny2099.map(makeBillboardTex),
  };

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
  private readonly portalGroup = new THREE.Group();
  private readonly canyonMesh: THREE.Mesh;
  private readonly cityGroundMesh: THREE.Mesh;
  private readonly cityGroundMat: THREE.MeshStandardMaterial;

  private readonly segmentPool = new Map<string, SegmentMeshEntry>();
  private readonly buildings: PooledBuilding[] = [];
  private readonly cars: PooledCar[] = [];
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

  // Weather particle system (rain streaks / petals / sparks / data streams / dust).
  private readonly weatherPoints: THREE.Points;
  private readonly weatherLines: THREE.LineSegments;
  private readonly weatherPositions: Float32Array;
  private readonly weatherRainPos: Float32Array;
  private readonly weatherSeeds: Float32Array;
  private currentWeather: DimensionWeather = 'sunset_dust';

  // Target sky lerp colors.
  private currentDimension: DimensionId = 'brooklyn_sunset';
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

    this.group.add(
      this.skyMesh,
      this.cityGroundMesh,
      this.canyonMesh,
      this.skylineGroup,
      this.trafficGroup,
      this.segmentGroup,
      this.portalGroup,
    );

    this.buildSkylinePool();
    this.buildTrafficPool();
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
      const baseX = side * (16.5 + tier * 17 + rng() * 10);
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
        ? (i % 2 === 0 ? -12.5 - (i % 3) * 4 : 12.5 + (i % 3) * 4)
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

  /** Switches skyline/deck/sky-dome art direction for the active DimensionId. */
  setDimension(id: DimensionId, visuals?: DimensionVisualProfile): void {
    const v = visuals ?? DIMENSION_VISUALS[id];
    this.currentDimension = id;
    this.currentWeather = v.weather;

    this.targetSkyTop.set(v.skyTop);
    this.targetSkyMid.set(v.skyMid);
    this.targetSkyHorizon.set(v.skyHorizon);
    this.targetSkyBottom.set(v.skyBottom);
    this.targetSunColor.set(v.sunDiskColor);
    this.targetSunDir.set(v.sunDirection[0], v.sunDirection[1], v.sunDirection[2]).normalize();

    this.deckMat.color.set(v.deckBase);
    this.parapetMat.color.set(v.parapetColor);
    this.inkMat.color.set(v.inkColor);
    this.cityGroundMat.color.set(v.hemiGroundColor).multiplyScalar(0.62);

    // Swap rooftop facade texture to match dimension architecture.
    if (id === 'earth65_watercolor') {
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

    // Swap billboard texture set to match active dimension (no NY 2099 signs in Brooklyn/Mumbattan!).
    const bbSetKey: BillboardSetKey =
      id === 'mumbattan_festival'
        ? 'mumbattan'
        : id === 'earth65_watercolor'
          ? 'earth65'
          : id === 'nueva_york_2099'
            ? 'ny2099'
            : 'nyc';
    const bbSet = this.textures.billboardSets[bbSetKey];
    for (let i = 0; i < this.billboardMats.length; i++) {
      this.billboardMats[i].map = bbSet[i % bbSet.length];
      this.billboardMats[i].needsUpdate = true;
    }

    // Assign flanking skyline facade materials per dimension.
    for (const b of this.buildings) {
      let matIdx = b.styleIndex;
      if (id === 'brooklyn_sunset') matIdx = b.styleIndex % 4 === 1 ? 1 : 0;
      else if (id === 'midtown_skybridges') matIdx = b.styleIndex % 3 === 0 ? 0 : 1;
      else if (id === 'earth65_watercolor') matIdx = 2;
      else if (id === 'mumbattan_festival') matIdx = b.styleIndex % 3 === 0 ? 0 : 3;
      else if (id === 'times_square_storm' || id === 'nueva_york_2099') matIdx = 4;
      else if (id === 'oscorp_reactor') matIdx = b.styleIndex % 2 === 0 ? 1 : 4;
      b.body.material = this.facadeMats[matIdx];
      if (b.billboard) {
        b.billboard.visible =
          id === 'times_square_storm' || id === 'nueva_york_2099' || (id === 'midtown_skybridges' && b.styleIndex % 2 === 0);
      }
    }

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
  ): void {
    const slabH = 0.6;
    const mat = isRamp ? this.rampMat : this.deckMat;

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

    // Main riveted metal rooftop deck plate.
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

    if (seg.mode === 'wall_crawl' || seg.isWallCrawl) {
      // Towering glass-and-steel skyscraper climbing surface + flanking canyon curtain walls!
      const wallH = Math.max(40, seg.length * 0.9);
      const sideWallGeo = new THREE.BoxGeometry(1.4, wallH, seg.length);
      const centerZ = wZ(seg.startZ + seg.length * 0.5);
      for (const side of [-1, 1] as const) {
        const wall = new THREE.Mesh(sideWallGeo, this.wallCrawlDeckMat);
        wall.position.set(side * (roadW * 0.5 + 1.25), seg.deckY + wallH * 0.42, centerZ);
        const wallInk = new THREE.Mesh(sideWallGeo, this.inkMat);
        wallInk.position.copy(wall.position);
        wallInk.scale.set(1.06, 1.01, 1.01);
        group.add(wall, wallInk);

        // Dark riveted steel vertical corner curtain-wall pilasters framing the climbing wall.
        const pilasterGeo = new THREE.BoxGeometry(0.62, 1.15, seg.length);
        const pilaster = new THREE.Mesh(pilasterGeo, this.darkSteelMat);
        pilaster.position.set(side * (roadW * 0.5 + 0.3), seg.deckY + 0.24, centerZ);
        const pInk = new THREE.Mesh(pilasterGeo, this.inkMat);
        pInk.position.copy(pilaster.position);
        pInk.scale.set(1.06, 1.06, 1.005);
        group.add(pilaster, pInk);
      }

      // Vertical skyscraper glass-window & steel-mullion climbing deck surface.
      const slabH = 0.6;
      const facadeGeo = new THREE.BoxGeometry(roadW, slabH, seg.length);
      const facadeDeck = new THREE.Mesh(facadeGeo, this.wallCrawlDeckMat);
      facadeDeck.position.set(0, seg.deckY - slabH * 0.5, centerZ);
      facadeDeck.receiveShadow = true;
      group.add(facadeDeck);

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
    } else if (seg.mode === 'web_swing') {
      // Wide open street canyon chasm bridged by dark riveted steel Manhattan skyway girder trusses!
      if (seg.length > 0 && seg.hasWebAnchor !== false) {
        const beamCount = Math.max(1, Math.floor(seg.length / 22));
        const spanW = roadW + 28;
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

          // Anchored side hanger columns tied flush into flanking skyscrapers.
          for (const side of [-1, 1] as const) {
            const col = new THREE.Mesh(hangerGeo, this.darkSteelMat);
            col.position.set(side * (roadW * 0.5 + 11.2), seg.deckY + 7.5, zMid);
            group.add(col);
          }
        }
      }
    } else if (seg.mode === 'free_fall') {
      // Portal tunnel walls frame open void downward without solid roof blocking view.
      const frameGeo = new THREE.TorusGeometry(6.8, 0.28, 8, 28);
      const zMid = wZ(seg.startZ + seg.length * 0.5);
      const frame = new THREE.Mesh(frameGeo, this.holoArchMat);
      frame.position.set(0, seg.deckY, zMid);
      group.add(frame);
    } else {
      // Standard rooftop or ramp, with genuine building gap cutout when seg.hasGap!
      const isRamp = Math.abs(seg.deckY - seg.elevation) > 0.05 && seg.length > 0;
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
        );
      } else if (
        seg.hasGap &&
        seg.gapStartOffset !== undefined &&
        seg.gapLength !== undefined &&
        seg.gapLength > 0.5
      ) {
        const deckALen = Math.max(0.5, seg.gapStartOffset);
        const deckACenter = wZ(seg.startZ + deckALen * 0.5);
        this.addDeckSlab(group, roadW, deckALen, deckACenter, seg.deckY, false, undefined, undefined, zSign);

        const gapEnd = seg.startZ + seg.gapStartOffset + seg.gapLength;
        const deckBLen = seg.endZ - gapEnd;
        if (deckBLen > 0.5) {
          this.addDeckSlab(group, roadW, deckBLen, wZ(gapEnd + deckBLen * 0.5), seg.deckY, false, undefined, undefined, zSign);
        }
      } else {
        this.addDeckSlab(group, roadW, seg.length, wZ(seg.startZ + seg.length * 0.5), seg.deckY, false, undefined, undefined, zSign);
      }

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
        const prop = this.buildRooftopProp(Math.floor(rng() * 4));
        prop.position.set(side * (roadW * 0.5 + 2.3 + rng() * 1.4), seg.deckY, wZ(propZ));
        prop.rotation.y = side === -1 ? Math.PI * 0.12 : -Math.PI * 0.12;
        group.add(prop);
      }

      // Mumbattan colorful festival garlands & ornate arches high across rooftops!
      if (this.currentDimension === 'mumbattan_festival') {
        const archGeo = new THREE.TorusGeometry(roadW * 0.56, 0.2, 6, 18, Math.PI);
        const arch = new THREE.Mesh(archGeo, this.garlandMats[seg.index % this.garlandMats.length]);
        arch.position.set(0, seg.deckY + 4.8, wZ(seg.startZ + seg.length * 0.5));
        group.add(arch);

        const pennantGeo = new THREE.ConeGeometry(0.32, 0.65, 3);
        for (let p = -3; p <= 3; p++) {
          const pen = new THREE.Mesh(
            pennantGeo,
            this.garlandMats[(seg.index + p + 8) % this.garlandMats.length],
          );
          pen.rotation.x = Math.PI;
          const t = p / 3;
          pen.position.set(t * (roadW * 0.5), seg.deckY + 5.8 - t * t * 0.9, wZ(seg.startZ + seg.length * 0.5));
          group.add(pen);
        }
      }

      // Nueva York 2099 glowing crimson/cyan holographic skyway arches!
      if (this.currentDimension === 'nueva_york_2099') {
        const archGeo = new THREE.TorusGeometry(roadW * 0.68, 0.22, 6, 24, Math.PI);
        const archMat = seg.index % 2 === 0 ? this.holoArchMat : this.oscorpGlowMat;
        const arch = new THREE.Mesh(archGeo, archMat);
        arch.position.set(0, seg.deckY + 4.2, wZ(seg.startZ + seg.length * 0.5));
        group.add(arch);
      }
    }

    return {
      key: this.getSegmentKey(seg),
      group,
      lastUsedFrame: this.frameCounter,
      propsSeed: seg.propsSeed,
      mode: seg.mode,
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
    _elapsedSec: number,
    zSign: -1 | 1 = -1,
    originZ = 0,
  ): void {
    this.frameCounter++;
    if (snapshot.dimension !== this.currentDimension) {
      this.setDimension(snapshot.dimension, visuals);
    }

    const activeKeys = new Set<string>();
    const groupShiftZ = -originZ * zSign;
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
    }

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
    const playerWorldZ = (snapshot.distance - originZ) * zSign;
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
    this.textures.road.offset.y -= safeDt * speed * 0.08 * -zSign;

    // Recycle flanking Manhattan skyscrapers seamlessly along player Z.
    const span = 260;
    if (scrollDistance !== undefined) {
      for (const b of this.buildings) {
        const wrapped = (((b.offsetZ - scrollDistance * 0.92) % span) + span) % span - 35;
        b.group.position.z = playerPos.z + zSign * wrapped;
      }
    } else {
      for (const b of this.buildings) {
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
    for (const set of Object.values(this.textures.billboardSets)) {
      for (const t of set) t.dispose();
    }
  }
}
