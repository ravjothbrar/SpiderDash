import { useEffect, useMemo, useRef, useState } from 'react';
import { getCharacterDef } from '../data/characters';
import { DIMENSIONS, ISSUES } from '../data/issues';
import { isCharacterUnlocked, isIssueUnlocked } from '../data/storage';
import type { SaveData } from '../types/game';
import {
  BackIcon,
  CharacterEmblem,
  LockIcon,
  PlayIcon,
  PurpleIsoVialIcon,
  SkullIcon,
  SpiderMedalIcon,
  VialIcon,
} from './ComicIcons';

interface StoryMapProps {
  save: SaveData;
  onBack: () => void;
  onPlayIssue: (issueNumber: number) => void;
}

interface Point {
  x: number;
  y: number;
}

interface CollarJoint {
  x: number;
  y: number;
  vertical: boolean;
}

const MAP_W = 600;
const MAP_H = 1140;

/** Node centers climbing bottom (#1) → top (#8) along a Manhattan rooftop S-curve. */
const ISSUE_NODES: Record<number, Point> = {
  1: { x: 255, y: 1005 },
  2: { x: 430, y: 865 },
  3: { x: 185, y: 730 },
  4: { x: 425, y: 595 },
  5: { x: 180, y: 460 },
  6: { x: 420, y: 330 },
  7: { x: 200, y: 205 },
  8: { x: 355, y: 88 },
};

const PIPE_POINTS: Point[] = [
  { x: 145, y: 1148 },
  { x: 145, y: 1005 },
  { x: 430, y: 1005 },
  { x: 430, y: 730 },
  { x: 185, y: 730 },
  { x: 185, y: 595 },
  { x: 425, y: 595 },
  { x: 425, y: 460 },
  { x: 180, y: 460 },
  { x: 180, y: 330 },
  { x: 420, y: 330 },
  { x: 420, y: 205 },
  { x: 200, y: 205 },
  { x: 200, y: 88 },
  { x: 472, y: 88 },
  { x: 472, y: -12 },
];

const COLLAR_JOINTS: CollarJoint[] = [
  { x: 145, y: 1078, vertical: true },
  { x: 190, y: 1005, vertical: false },
  { x: 344, y: 1005, vertical: false },
  { x: 430, y: 944, vertical: true },
  { x: 430, y: 792, vertical: true },
  { x: 306, y: 730, vertical: false },
  { x: 185, y: 662, vertical: true },
  { x: 306, y: 595, vertical: false },
  { x: 425, y: 528, vertical: true },
  { x: 302, y: 460, vertical: false },
  { x: 180, y: 395, vertical: true },
  { x: 300, y: 330, vertical: false },
  { x: 420, y: 268, vertical: true },
  { x: 310, y: 205, vertical: false },
  { x: 200, y: 146, vertical: true },
  { x: 278, y: 88, vertical: false },
  { x: 432, y: 88, vertical: false },
];

function buildRoundedPipePath(points: Point[], radius = 26): string {
  if (points.length === 0) {
    return '';
  }
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y) || 1;

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y) || 1;

    const r = Math.min(radius, len1 * 0.45, len2 * 0.45);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr.x} ${curr.y} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

const PIPE_D = buildRoundedPipePath(PIPE_POINTS, 26);

function pickDefaultIssue(save: SaveData): number {
  const nextUnclear = ISSUES.find(
    (issue) => isIssueUnlocked(save, issue.number) && (save.issueStars[issue.number] ?? 0) === 0,
  );
  if (nextUnclear) {
    return nextUnclear.number;
  }
  const lastUnlocked = [...ISSUES]
    .reverse()
    .find((issue) => isIssueUnlocked(save, issue.number));
  return lastUnlocked?.number ?? 1;
}

export function StoryMap({ save, onBack, onPlayIssue }: StoryMapProps) {
  const [selectedNum, setSelectedNum] = useState<number>(() => pickDefaultIssue(save));
  const nodeRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  const totalMedals = useMemo(
    () => ISSUES.reduce((sum, issue) => sum + (save.issueStars[issue.number] ?? 0), 0),
    [save.issueStars],
  );

  // Jump immediately to the active uncompleted issue on open
  useEffect(() => {
    const el = nodeRefs.current[selectedNum];
    if (el && typeof el.scrollIntoView === 'function') {
      const id = window.setTimeout(() => {
        el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
      }, 20);
      return () => window.clearTimeout(id);
    }
    return undefined;
    // Run only once on mount so clicking nodes doesn't fight manual scrolling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeHeroId = save.activeSquad[0] ?? 'miles_morales';
  const selectedIssue = ISSUES.find((i) => i.number === selectedNum) ?? ISSUES[0];
  const selectedUnlocked = isIssueUnlocked(save, selectedIssue.number);
  const selectedStars = save.issueStars[selectedIssue.number] ?? 0;
  const selectedBest = save.bestScores[selectedIssue.number] ?? 0;
  const selectedDim = DIMENSIONS[selectedIssue.dimension];
  const selectedBossDef = selectedIssue.bossId ? getCharacterDef(selectedIssue.bossId) : null;
  const selectedBossPlayable = selectedIssue.bossId
    ? save.defeatedBosses.includes(selectedIssue.bossId) ||
      isCharacterUnlocked(save, selectedIssue.bossId)
    : false;

  const progressPct =
    selectedStars >= 3
      ? 100
      : Math.min(
          100,
          Math.max(
            selectedStars > 0 ? selectedStars * 33 : 0,
            Math.round((selectedBest / selectedIssue.starThresholds[2]) * 100),
          ),
        );

  const handleNodeClick = (issueNumber: number, unlocked: boolean) => {
    if (issueNumber === selectedNum && unlocked) {
      onPlayIssue(issueNumber);
      return;
    }
    setSelectedNum(issueNumber);
  };

  return (
    <div className="sd-screen-layer sd-overlay-page sd-story-page">
      {/* Top Wallet Header */}
      <div className="sd-page-header">
        <div className="sd-page-title-group">
          <button
            type="button"
            className="comic-btn comic-btn-yellow"
            onClick={onBack}
            style={{ padding: '8px 14px' }}
          >
            <BackIcon size={18} />
            <span>MENU</span>
          </button>
          <h1 className="sd-page-title">STORY ISSUES</h1>
        </div>

        <div className="sd-wallet-group">
          <div className="sd-currency-chip" style={{ background: '#ffd926' }}>
            <SpiderMedalIcon size={20} earned />
            <span>
              {totalMedals} / {ISSUES.length * 3}
            </span>
          </div>
          <div className="sd-currency-chip">
            <VialIcon size={20} />
            <span>{save.vials.toLocaleString('en-US')}</span>
          </div>
          <div className="sd-currency-chip">
            <PurpleIsoVialIcon size={20} />
            <span>{save.iso8}</span>
          </div>
          {save.sandboxUnlockAll && (
            <div className="sd-sandbox-badge">
              <span>SANDBOX</span>
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Overhead Rooftop Winding Pipe Stage + Slanted Issue Detail Card */}
      <div className="sd-story-workspace">
        <div className="sd-story-board-scroll" aria-label="Rooftop story map">
          <div className="sd-rooftop-board">
            {/* Concrete Grid Tile & Parapet Diorama SVG */}
            <svg
              className="sd-rooftop-svg"
              viewBox={`0 0 ${MAP_W} ${MAP_H}`}
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
            >
              <defs>
                {/* Concrete grid tile pattern */}
                <pattern id="roof-tile" width="60" height="60" patternUnits="userSpaceOnUse">
                  <rect width="60" height="60" fill="#c7bc9f" />
                  <path
                    d="M 60 0 L 0 0 0 60"
                    fill="none"
                    stroke="#8f8368"
                    strokeWidth="1.6"
                    opacity="0.7"
                  />
                  <rect x="2" y="2" width="56" height="56" fill="none" stroke="#dbd2bc" strokeWidth="1" opacity="0.4" />
                </pattern>

                {/* Brick parapet wall pattern */}
                <pattern id="brick-parapet" width="22" height="14" patternUnits="userSpaceOnUse">
                  <rect width="22" height="14" fill="#8b4e38" />
                  <rect x="1" y="1" width="9" height="5" fill="#b3684a" />
                  <rect x="12" y="1" width="9" height="5" fill="#a1593d" />
                  <rect x="-4" y="8" width="9" height="5" fill="#a65e42" />
                  <rect x="7" y="8" width="9" height="5" fill="#ba7152" />
                  <rect x="18" y="8" width="9" height="5" fill="#9a5237" />
                </pattern>

                {/* Metallic steel collar gradient */}
                <linearGradient id="collar-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#eff4fa" />
                  <stop offset="38%" stopColor="#9aa7b8" />
                  <stop offset="72%" stopColor="#65748a" />
                  <stop offset="100%" stopColor="#cfd8e3" />
                </linearGradient>

                <linearGradient id="collar-grad-h" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#eff4fa" />
                  <stop offset="38%" stopColor="#9aa7b8" />
                  <stop offset="72%" stopColor="#65748a" />
                  <stop offset="100%" stopColor="#cfd8e3" />
                </linearGradient>

                {/* Soft glowing green vent steam */}
                <radialGradient id="ac-steam-grad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#6eff45" stopOpacity="0.82" />
                  <stop offset="55%" stopColor="#35c91f" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#35c91f" stopOpacity="0" />
                </radialGradient>

                {/* Recessed skylight well interior gradient */}
                <linearGradient id="well-depth" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#1b1822" />
                  <stop offset="50%" stopColor="#383033" />
                  <stop offset="100%" stopColor="#14111a" />
                </linearGradient>

                {/* Water tower cone gradient */}
                <linearGradient id="tower-cone" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#2c2420" />
                  <stop offset="35%" stopColor="#5e4b40" />
                  <stop offset="68%" stopColor="#3e322a" />
                  <stop offset="100%" stopColor="#1c1614" />
                </linearGradient>

                {/* Metallic HVAC duct gradient */}
                <linearGradient id="duct-grad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#4f6b82" />
                  <stop offset="40%" stopColor="#b8d0e3" />
                  <stop offset="80%" stopColor="#607c94" />
                  <stop offset="100%" stopColor="#2d3e4f" />
                </linearGradient>
              </defs>

              {/* Base sunlit concrete rooftop surface */}
              <rect x="0" y="0" width={MAP_W} height={MAP_H} fill="url(#roof-tile)" />

              {/* Subtle rooftop halftone comic grit strips */}
              <rect x="0" y="0" width="22" height={MAP_H} fill="url(#brick-parapet)" stroke="#111" strokeWidth="3" />
              <rect x={MAP_W - 22} y="0" width="22" height={MAP_H} fill="url(#brick-parapet)" stroke="#111" strokeWidth="3" />

              {/* Inner parapet brick runner strip (echoes image_2.png vertical brick border) */}
              <rect x="468" y="0" width="18" height={MAP_H} fill="url(#brick-parapet)" opacity="0.78" stroke="#111" strokeWidth="2" />

              {/* Diagonal cast rooftop shadow bands */}
              <path d="M22 0 L130 0 L22 190 Z" fill="#1b1620" opacity="0.22" />
              <path d="M22 490 L180 650 L180 730 L22 570 Z" fill="#1b1620" opacity="0.16" />
              <path d="M578 120 L486 240 L486 350 L578 230 Z" fill="#1b1620" opacity="0.16" />

              {/* Top-left Steel Water Tower Support Truss */}
              <g transform="translate(26 24)">
                <rect width="88" height="106" fill="#232c36" opacity="0.32" rx="4" />
                <path
                  d="M10 10 H78 V96 H10 Z M10 10 L78 96 M78 10 L10 96 M10 52 H78 M44 10 V96"
                  fill="none"
                  stroke="#1c272e"
                  strokeWidth="5"
                />
                <path
                  d="M10 10 H78 V96 H10 Z M10 10 L78 96 M78 10 L10 96"
                  fill="none"
                  stroke="#3b525c"
                  strokeWidth="2.5"
                />
              </g>

              {/* Upper-left Recessed Brick Parapet Skylight Well */}
              <g transform="translate(28 242)">
                <rect x="4" y="6" width="84" height="154" fill="#111" opacity="0.35" />
                <rect width="84" height="154" fill="url(#brick-parapet)" stroke="#111" strokeWidth="3.5" />
                <rect x="13" y="13" width="58" height="128" fill="url(#well-depth)" stroke="#111" strokeWidth="3" />
                <line x1="20" y1="22" x2="20" y2="128" stroke="#6f7a88" strokeWidth="2.5" opacity="0.45" />
                <rect x="26" y="42" width="32" height="58" fill="#1c2938" stroke="#111" strokeWidth="2" />
                <line x1="26" y1="71" x2="58" y2="71" stroke="#425870" strokeWidth="2" />
              </g>

              {/* Mid-left Corrugated Metallic HVAC Ducts */}
              <g transform="translate(26 440)">
                <rect x="8" y="8" width="46" height="132" fill="#111" opacity="0.34" rx="4" />
                <rect width="46" height="132" fill="url(#duct-grad)" stroke="#111" strokeWidth="3" rx="3" />
                {[18, 40, 62, 84, 106].map((yy) => (
                  <g key={yy}>
                    <line x1="2" y1={yy} x2="44" y2={yy} stroke="#111" strokeWidth="2.6" />
                    <line x1="4" y1={yy + 3} x2="42" y2={yy + 3} stroke="#e3f1fc" strokeWidth="1.5" opacity="0.65" />
                  </g>
                ))}
                {/* Elbow sweeping to AC fan */}
                <path
                  d="M23 132 Q23 162 56 162 L82 162"
                  fill="none"
                  stroke="#111"
                  strokeWidth="26"
                  strokeLinecap="round"
                />
                <path
                  d="M23 132 Q23 162 56 162 L82 162"
                  fill="none"
                  stroke="#b5cde0"
                  strokeWidth="19"
                  strokeLinecap="round"
                />
              </g>

              {/* Spinning & Steaming Green AC Rooftop Fan Vent (modeled directly on image_2.png!) */}
              <g transform="translate(106 588)">
                <rect x="6" y="8" width="66" height="62" rx="4" fill="#111" opacity="0.38" />
                <rect x="0" y="0" width="66" height="62" rx="4" fill="#7a8b99" stroke="#111" strokeWidth="3" />
                <rect x="5" y="5" width="56" height="52" rx="3" fill="#b4c4cf" stroke="#111" strokeWidth="2" />
                <circle cx="33" cy="31" r="22" fill="#1f2a22" stroke="#111" strokeWidth="3" />
                {/* Green interior fan glow */}
                <circle cx="33" cy="31" r="18" fill="#2d6e22" />
                {/* Rotating blades */}
                <g className="sd-ac-fan-blades" style={{ transformOrigin: '33px 31px' }}>
                  {[0, 90, 180, 270].map((deg) => (
                    <path
                      key={deg}
                      d="M33 31 L27 14 Q33 10 39 14 Z"
                      fill="#72cf5b"
                      stroke="#111"
                      strokeWidth="1.6"
                      transform={`rotate(${deg} 33 31)`}
                    />
                  ))}
                  <circle cx="33" cy="31" r="5" fill="#dfe8ed" stroke="#111" strokeWidth="2" />
                </g>
                {/* Radioactive-green rising steam puffs */}
                <circle className="sd-ac-steam sd-ac-steam-1" cx="30" cy="24" r="18" fill="url(#ac-steam-grad)" />
                <circle className="sd-ac-steam sd-ac-steam-2" cx="42" cy="14" r="15" fill="url(#ac-steam-grad)" />
              </g>

              {/* Lower-left Recessed Brick Parapet Skylight Well */}
              <g transform="translate(28 760)">
                <rect x="5" y="6" width="84" height="176" fill="#111" opacity="0.34" />
                <rect width="84" height="176" fill="url(#brick-parapet)" stroke="#111" strokeWidth="3.5" />
                <rect x="13" y="13" width="58" height="150" fill="url(#well-depth)" stroke="#111" strokeWidth="3" />
                <line x1="22" y1="22" x2="22" y2="152" stroke="#d9dce3" strokeWidth="3" opacity="0.55" />
                <rect x="30" y="38" width="28" height="90" fill="#232c38" stroke="#111" strokeWidth="2" />
                <rect x="36" y="46" width="16" height="22" fill="#4f6070" opacity="0.45" />
              </g>

              {/* Bottom-left Cylindrical Water Tower Conical Cap */}
              <g transform="translate(68 1068)">
                <ellipse cx="8" cy="10" rx="56" ry="52" fill="#111" opacity="0.42" />
                <circle cx="0" cy="0" r="54" fill="url(#tower-cone)" stroke="#111" strokeWidth="3.5" />
                {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
                  <line
                    key={deg}
                    x1="0"
                    y1="0"
                    x2={Math.cos((deg * Math.PI) / 180) * 53}
                    y2={Math.sin((deg * Math.PI) / 180) * 53}
                    stroke="#111"
                    strokeWidth="2"
                    opacity="0.65"
                  />
                ))}
                <circle cx="0" cy="0" r="10" fill="#e6ecf2" stroke="#111" strokeWidth="2.5" />
                <circle cx="-2" cy="-2" r="3" fill="#fff" />
              </g>

              {/* Right-side Decorative Blue Junction Base Pad (matches image_2.png unused blue pad!) */}
              <g transform="translate(524 720)">
                <ellipse cx="4" cy="8" rx="40" ry="38" fill="#111" opacity="0.4" />
                <polygon points="-38,8 -28,28 -10,22" fill="#1e5fa8" stroke="#111" strokeWidth="2.5" />
                <polygon points="38,8 28,28 10,22" fill="#144985" stroke="#111" strokeWidth="2.5" />
                <circle cx="0" cy="0" r="34" fill="#2d78d6" stroke="#111" strokeWidth="3" />
                <circle cx="0" cy="-2" r="24" fill="#5da6ff" stroke="#111" strokeWidth="2.2" />
                <circle cx="0" cy="-2" r="17" fill="#1b4d8f" stroke="#c7e2ff" strokeWidth="2" />
              </g>

              {/* Right-side Steel Rooftop Hatch & Glass Skylight Boxes */}
              <g transform="translate(498 160)">
                <rect x="4" y="6" width="66" height="82" fill="#111" opacity="0.32" />
                <rect width="66" height="82" fill="#2c3e52" stroke="#111" strokeWidth="3" rx="3" />
                <rect x="7" y="7" width="23" height="68" fill="#587a9c" stroke="#111" strokeWidth="2" />
                <rect x="36" y="7" width="23" height="68" fill="#46688a" stroke="#111" strokeWidth="2" />
                <line x1="10" y1="22" x2="27" y2="12" stroke="#bfe3ff" strokeWidth="2" opacity="0.6" />
                <line x1="39" y1="22" x2="56" y2="12" stroke="#bfe3ff" strokeWidth="2" opacity="0.5" />
              </g>

              <g transform="translate(500 412)">
                <rect x="4" y="5" width="62" height="72" fill="#111" opacity="0.3" />
                <rect width="62" height="72" fill="#5e6d7a" stroke="#111" strokeWidth="3" rx="3" />
                <rect x="8" y="8" width="46" height="56" fill="#232c33" stroke="#111" strokeWidth="2" />
                {[18, 28, 38, 48, 56].map((ly) => (
                  <line key={ly} x1="12" y1={ly} x2="50" y2={ly} stroke="#8ba0ad" strokeWidth="3" />
                ))}
              </g>

              <g transform="translate(496 938)">
                <rect x="5" y="6" width="68" height="96" fill="#111" opacity="0.34" />
                <rect width="68" height="96" fill="#324152" stroke="#111" strokeWidth="3" rx="3" />
                <rect x="8" y="8" width="52" height="80" fill="#6b8fb0" stroke="#111" strokeWidth="2.5" />
                <line x1="8" y1="48" x2="60" y2="48" stroke="#111" strokeWidth="2.5" />
                <path d="M12 18 L48 12 L16 42 Z" fill="#fff" opacity="0.24" />
              </g>

              {/* =========================
                  5-LAYER COMIC RED WINDING PIPE
                  ========================= */}
              {/* 1. Deep Ground Drop Shadow */}
              <path
                d={PIPE_D}
                transform="translate(8 12)"
                fill="none"
                stroke="#0c0912"
                strokeWidth="36"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.38"
              />
              {/* 2. Bold Comic Ink Outer Stroke */}
              <path
                d={PIPE_D}
                fill="none"
                stroke="#111116"
                strokeWidth="34"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* 3. Dark Crimson Cylinder Underbelly */}
              <path
                d={PIPE_D}
                fill="none"
                stroke="#960e1c"
                strokeWidth="26"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* 4. Bright Metallic Red Pipe Core */}
              <path
                d={PIPE_D}
                transform="translate(-1.5 -1.5)"
                fill="none"
                stroke="#f22030"
                strokeWidth="19"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* 5. Specular Gloss Highlight Strip */}
              <path
                d={PIPE_D}
                transform="translate(-4.5 -4.5)"
                fill="none"
                stroke="#ffa8b0"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.92"
              />

              {/* Metallic Silver Collar Joints */}
              {COLLAR_JOINTS.map((joint, idx) =>
                joint.vertical ? (
                  <g key={idx} transform={`translate(${joint.x} ${joint.y})`}>
                    <rect
                      x="-19"
                      y="-7"
                      width="38"
                      height="14"
                      rx="3"
                      fill="url(#collar-grad-h)"
                      stroke="#111"
                      strokeWidth="2.8"
                    />
                    <line x1="-13" y1="-4.5" x2="-13" y2="4.5" stroke="#fff" strokeWidth="2.2" opacity="0.65" />
                  </g>
                ) : (
                  <g key={idx} transform={`translate(${joint.x} ${joint.y})`}>
                    <rect
                      x="-7"
                      y="-19"
                      width="14"
                      height="38"
                      rx="3"
                      fill="url(#collar-grad)"
                      stroke="#111"
                      strokeWidth="2.8"
                    />
                    <line x1="-4.5" y1="-13" x2="4.5" y2="-13" stroke="#fff" strokeWidth="2.2" opacity="0.65" />
                  </g>
                ),
              )}
            </svg>

            {/* Interactive Circular Blue-and-Red Issue Node Pads */}
            {ISSUES.map((issue) => {
              const pos = ISSUE_NODES[issue.number] ?? { x: 300, y: 500 };
              const unlocked = isIssueUnlocked(save, issue.number);
              const stars = save.issueStars[issue.number] ?? 0;
              const isSelected = selectedNum === issue.number;
              const bossDef = issue.bossId ? getCharacterDef(issue.bossId) : null;
              const bossPlayable = issue.bossId
                ? save.defeatedBosses.includes(issue.bossId) ||
                  isCharacterUnlocked(save, issue.bossId)
                : false;

              return (
                <div
                  key={issue.id}
                  className="sd-pipe-node-anchor"
                  style={{
                    left: `${(pos.x / MAP_W) * 100}%`,
                    top: `${(pos.y / MAP_H) * 100}%`,
                  }}
                >
                  {/* Floating Active Hero Marker Pin above selected pad */}
                  {isSelected && (
                    <div className="sd-pipe-hero-marker" aria-hidden="true">
                      <div className="sd-pipe-hero-marker-ring">
                        <CharacterEmblem id={activeHeroId} size={46} />
                      </div>
                      <span className="sd-pipe-hero-marker-tail" />
                    </div>
                  )}

                  <button
                    ref={(el) => {
                      nodeRefs.current[issue.number] = el;
                    }}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`Issue ${issue.number}: ${issue.title}${unlocked ? `, ${stars} of 3 medals` : ', locked'}`}
                    className={[
                      'sd-pipe-pad',
                      isSelected ? 'is-selected' : '',
                      unlocked ? 'is-unlocked' : 'is-locked',
                      stars > 0 ? 'is-cleared' : '',
                      bossDef ? 'is-boss' : '',
                    ].join(' ')}
                    onClick={() => handleNodeClick(issue.number, unlocked)}
                  >
                    <span className="sd-pipe-pad-rim">
                      <span className="sd-pipe-pad-cap">
                        {unlocked ? (
                          <span className="sd-pipe-pad-num">#{issue.number}</span>
                        ) : (
                          <LockIcon size={24} />
                        )}
                      </span>
                    </span>
                  </button>

                  {/* Villain Boss Portrait perched right on boss nodes */}
                  {bossDef && (
                    <div
                      className={`sd-pipe-boss-badge ${bossPlayable ? 'is-defeated' : ''}`}
                      style={{ background: bossDef.accentColor }}
                      title={
                        bossPlayable
                          ? `${bossDef.name} (Playable!)`
                          : `Boss: ${bossDef.name}`
                      }
                    >
                      <CharacterEmblem id={bossDef.id} size={34} />
                    </div>
                  )}

                  {/* 3 Chunky Spider-Emblem Medals arrayed beneath each pad */}
                  <div className="sd-pipe-medals" aria-hidden="true">
                    {[1, 2, 3].map((n) => (
                      <div
                        key={n}
                        className={`sd-pipe-medal ${n === 2 ? 'is-center' : ''}`}
                      >
                        <SpiderMedalIcon size={n === 2 ? 32 : 28} earned={stars >= n} />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Crisp Slanted White Comic Issue Detail Card (modeled on image_2.png bottom-right card!) */}
        <aside className="sd-story-detail-dock" aria-label="Selected Issue Details">
          <div className="sd-story-detail-card">
            <div className="sd-story-detail-unskew">
              <div className="sd-story-detail-top">
                <span
                  className="comic-pill"
                  style={{
                    background: selectedIssue.coverPrimary,
                    color: selectedIssue.number === 2 ? '#111' : '#fff',
                  }}
                >
                  ISSUE #{selectedIssue.number}
                </span>
                <span
                  className={`comic-pill ${
                    !selectedUnlocked
                      ? 'sd-status-locked'
                      : selectedStars >= 3
                        ? 'sd-status-gold'
                        : selectedStars > 0
                          ? 'sd-status-green'
                          : ''
                  }`}
                >
                  {!selectedUnlocked
                    ? `CLEAR #${selectedIssue.number - 1}`
                    : selectedStars >= 3
                      ? 'MASTERED'
                      : selectedStars > 0
                        ? 'CLEARED'
                        : 'READY'}
                </span>
              </div>

              <h2 className="sd-story-detail-title">{selectedIssue.title}</h2>
              <div className="sd-story-detail-sub">
                {selectedIssue.subtitle} • {selectedDim.vibeLabel}
              </div>

              {/* Completion Progress Bar */}
              <div className="sd-story-prog-wrap">
                <div className="sd-story-prog-bar" aria-label={`Completion ${progressPct}%`}>
                  <div className="sd-story-prog-fill" style={{ width: `${progressPct}%` }} />
                  <span className="sd-story-prog-label">{progressPct}%</span>
                </div>
                <div className="sd-story-prog-meta">
                  <span>{selectedIssue.targetDistance}m</span>
                  <span>
                    {selectedBest > 0
                      ? `BEST: ${selectedBest.toLocaleString('en-US')}`
                      : 'NO RUN YET'}
                  </span>
                </div>
              </div>

              {selectedBossDef && (
                <div
                  className={`sd-boss-chip ${selectedBossPlayable ? 'is-playable' : ''}`}
                  style={{ width: '100%', justifyContent: 'center', padding: '4px 8px' }}
                >
                  <SkullIcon size={14} />
                  <span className="sd-crisp-label" style={{ fontSize: '0.72rem' }}>
                    {selectedBossPlayable
                      ? `VILLAIN PLAYABLE: ${selectedBossDef.shortName.toUpperCase()}!`
                      : `BOSS: ${selectedBossDef.name.toUpperCase()}`}
                  </span>
                </div>
              )}

              {/* 3 Medal Thresholds */}
              <div className="sd-story-thresholds">
                {[0, 1, 2].map((idx) => {
                  const earned = selectedStars >= idx + 1;
                  return (
                    <div
                      key={idx}
                      className={`sd-story-thresh-pill ${earned ? 'is-earned' : ''}`}
                    >
                      <SpiderMedalIcon size={20} earned={earned} />
                      <span>{(selectedIssue.starThresholds[idx] / 1000).toFixed(1)}k</span>
                    </div>
                  );
                })}
              </div>

              {/* Vials + Purple ISO-8 Rewards */}
              <div className="sd-story-rewards-row">
                <span className="sd-story-reward-chip">
                  <VialIcon size={19} />+{selectedIssue.rewards.vials}
                </span>
                <span className="sd-story-reward-chip is-iso">
                  <PurpleIsoVialIcon size={21} />+{selectedIssue.rewards.iso8} ISO-8
                </span>
              </div>

              <button
                type="button"
                className={`comic-btn ${selectedUnlocked ? 'comic-btn-red' : 'comic-btn-dark'} sd-story-play-btn`}
                disabled={!selectedUnlocked}
                onClick={() => onPlayIssue(selectedIssue.number)}
              >
                <PlayIcon size={18} />
                <span>
                  {!selectedUnlocked
                    ? `LOCKED • CLEAR #${selectedIssue.number - 1}`
                    : selectedStars > 0
                      ? 'REPLAY ISSUE'
                      : 'PLAY ISSUE'}
                </span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
