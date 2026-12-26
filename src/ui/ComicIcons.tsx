import type { CharacterId, IssueDef, PowerUpType } from '../types/game';
import { CHARACTERS } from '../data/characters';
import { DIMENSIONS } from '../data/issues';

interface IconProps {
  size?: number;
  className?: string;
}

export function SpiderEmblem({ size = 20, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 7c-2.2 0-3.6 1.8-3.6 3.7 0 1.1.4 2.1 1.1 2.7C11.9 14.3 11 16.5 11 19c0 3.2 2.2 6.2 5 6.8 2.8-.6 5-3.6 5-6.8 0-2.5-.9-4.7-2.5-5.6.7-.6 1.1-1.6 1.1-2.7C19.6 8.8 18.2 7 16 7Z"
        fill="currentColor"
      />
      <path
        d="M12.5 13 6.5 8.5 5 12M12 15.8 5 14 4 17.5M12 19 6 20.5 5.5 24M12.8 22 9 25.5 9.8 28.5M19.5 13l6-4.5 1.5 3.5M20 15.8l7-1.8 1 3.5M20 19l6 1.5.5 3.5M19.2 22l3.8 3.5-.8 3"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Vertical glowing yellow comic Vial icon matching Spider-Man Unlimited. */
export function VialIcon({ size = 26, className }: IconProps) {
  return (
    <svg
      width={size * 0.68}
      height={size}
      viewBox="0 0 22 34"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="6" y="1" width="10" height="4.5" rx="1.5" fill="#d9dfe8" stroke="#111" strokeWidth="2.2" />
      <rect x="4.5" y="5.5" width="13" height="25.5" rx="5.5" fill="#2b2615" stroke="#111" strokeWidth="2.4" />
      <rect x="6.5" y="11" width="9" height="17.8" rx="3.8" fill="#ffd926" />
      <rect x="7.8" y="12.5" width="3" height="14" rx="1.5" fill="#fff9b0" opacity="0.88" />
      <circle cx="13.2" cy="18" r="1.4" fill="#fff599" />
      <circle cx="11.5" cy="23.5" r="1.1" fill="#fff599" />
      <path d="M5.5 11h11" stroke="#111" strokeWidth="1.6" />
    </svg>
  );
}

/** Faceted ISO-8 crystal prism badge. */
export function Iso8Icon({ size = 22, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 26 26"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <polygon points="13,2 23,9 19,24 7,24 3,9" fill="#b73bff" stroke="#111" strokeWidth="2.2" />
      <polygon points="13,2 23,9 13,13" fill="#ff73f5" />
      <polygon points="13,2 3,9 13,13" fill="#63d8ff" />
      <polygon points="13,13 19,24 7,24" fill="#6d1cb3" />
    </svg>
  );
}

export function StarIcon({
  size = 20,
  filled = true,
  className,
}: IconProps & { filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? '#ffd926' : '#3b374d'}
      stroke="#111"
      strokeWidth="2.1"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <polygon points="12,2.2 15,8.6 22,9.4 16.8,14.1 18.2,21 12,17.5 5.8,21 7.2,14.1 2,9.4 9,8.6" />
    </svg>
  );
}

export function PowerUpIcon({
  type,
  size = 24,
}: {
  type: PowerUpType;
  size?: number;
}) {
  switch (type) {
    case 'shield':
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <path
            d="M14 2.5 24 6.5v7.5c0 6-4.2 10.2-10 11.8C8.2 24.2 4 20 4 14V6.5L14 2.5Z"
            fill="#8ce8ff"
            stroke="#111"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M14 6.5v15" stroke="#0055aa" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M8.5 11.5h11" stroke="#0055aa" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'gauntlets':
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <path
            d="M6 12c0-2 1.6-3.5 3.6-3.5h8.8C20.4 8.5 22 10 22 12v6.5c0 3.3-2.7 6-6 6h-4c-3.3 0-6-2.7-6-6V12Z"
            fill="#ffd926"
            stroke="#111"
            strokeWidth="2.4"
          />
          <path d="M9.5 8.5V5.5M14 8.5V4.5M18.5 8.5V5.5M6 15.5h16" stroke="#111" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M9.5 19h9" stroke="#e61e32" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    case 'magnet':
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <path
            d="M7 6v9a7 7 0 0 0 14 0V6"
            stroke="#ff3049"
            strokeWidth="5.5"
            strokeLinecap="butt"
          />
          <path d="M4.2 6h5.6M18.2 6h5.6" stroke="#e8edf5" strokeWidth="4.2" />
          <path d="M7 6v9a7 7 0 0 0 14 0V6" stroke="#111" strokeWidth="1.4" />
        </svg>
      );
    case 'slowmo':
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <circle cx="14" cy="15" r="9.5" fill="#9df8ff" stroke="#111" strokeWidth="2.4" />
          <path d="M11 3.5h6M14 9v6l4 2.5" stroke="#111" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'boost2x':
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
          <polygon points="15,2 5,16 13,16 11,26 23,11 15,11" fill="#ffe84d" stroke="#111" strokeWidth="2.3" strokeLinejoin="round" />
        </svg>
      );
  }
}

export function PauseIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="5" y="4" width="5.5" height="16" rx="1.5" stroke="#111" strokeWidth="1.5" />
      <rect x="13.5" y="4" width="5.5" height="16" rx="1.5" stroke="#111" strokeWidth="1.5" />
    </svg>
  );
}

export function PlayIcon({ size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="6,4 20,12 6,20" stroke="#111" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function VolumeIcon({ size = 20, muted = false }: IconProps & { muted?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11,5 6,9 2,9 2,15 6,15 11,19" fill="currentColor" stroke="none" />
      {muted ? (
        <>
          <line x1="16" y1="9" x2="22" y2="15" />
          <line x1="22" y1="9" x2="16" y2="15" />
        </>
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.8 5.8a9 9 0 0 1 0 12.4" />
        </>
      )}
    </svg>
  );
}

export function LockIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10.5" rx="2" fill="#ffd926" stroke="#111" strokeWidth="2.2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" stroke="#111" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="12" cy="15.5" r="1.6" fill="#111" />
    </svg>
  );
}

export function RotateIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <polyline points="3 3 3 8 8 8" />
    </svg>
  );
}

export function BackIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="15 5 8 12 15 19" />
    </svg>
  );
}

export function BoltIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="13,2 4,14 11,14 10,22 20,10 13,10" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function SkullIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3c-4.4 0-8 3.2-8 7.3 0 2.6 1.4 4.8 3.5 6.1V20h9v-3.6c2.1-1.3 3.5-3.5 3.5-6.1C20 6.2 16.4 3 12 3Z"
        fill="currentColor"
        stroke="#111"
        strokeWidth="1.8"
      />
      <circle cx="9.2" cy="10.8" r="1.8" fill="#111" />
      <circle cx="14.8" cy="10.8" r="1.8" fill="#111" />
    </svg>
  );
}

/** Stylized vector character portrait emblem (mask eyes / villain silhouette). */
export function CharacterEmblem({
  id,
  size = 44,
}: {
  id: CharacterId;
  size?: number;
}) {
  const def = CHARACTERS[id];

  const renderMaskDetail = () => {
    switch (id) {
      case 'miles_morales':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#171928" />
            <path d="M24 3v42M3 24h42M9 9l30 30M39 9L9 39" stroke="#e61e32" strokeWidth="1.6" opacity="0.7" />
            <path d="M8.5 21c4.2-1 9.5 2.5 11.2 7.5-4.8 1.5-9.5-.5-11.2-7.5Z" fill="#fff" stroke="#e61e32" strokeWidth="2.4" />
            <path d="M39.5 21c-4.2-1-9.5 2.5-11.2 7.5 4.8 1.5 9.5-.5 11.2-7.5Z" fill="#fff" stroke="#e61e32" strokeWidth="2.4" />
          </>
        );
      case 'spider-gwen':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#f7f4fb" />
            <path d="M5 18c2-8 10-14 19-14s17 6 19 14c-6-6-13-8-19-8S11 12 5 18Z" fill="#ff4fae" opacity="0.28" />
            <path d="M8.5 21c4.4-1 9.6 2.3 11.2 7.3-4.6 1.5-9.6-.4-11.2-7.3Z" fill="#181226" stroke="#ff4fae" strokeWidth="2.2" />
            <path d="M39.5 21c-4.4-1-9.6 2.3-11.2 7.3 4.6 1.5 9.6-.4 11.2-7.3Z" fill="#181226" stroke="#48f0ff" strokeWidth="2.2" />
          </>
        );
      case 'indian_spiderman':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#0d4e66" />
            <path d="M24 3 45 24 24 45 3 24Z" fill="#ff8b1a" opacity="0.85" />
            <path d="M8.5 21c4.4-1.2 9.5 2.5 11 7.2-4.4 1.5-9.5-.5-11-7.2Z" fill="#fff" stroke="#111" strokeWidth="2.2" />
            <path d="M39.5 21c-4.4-1.2-9.5 2.5-11 7.2 4.4 1.5 9.5-.5 11-7.2Z" fill="#fff" stroke="#111" strokeWidth="2.2" />
            <circle cx="24" cy="14" r="3.2" fill="#00e5ff" stroke="#111" strokeWidth="1.8" />
          </>
        );
      case 'spiderman_noir':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#20232b" />
            <path d="M5 17h38l-4-8H9l-4 8Z" fill="#111318" stroke="#858c9e" strokeWidth="1.6" />
            <circle cx="15.5" cy="25.5" r="5.5" fill="#e8e8f0" stroke="#111" strokeWidth="2.2" />
            <circle cx="32.5" cy="25.5" r="5.5" fill="#e8e8f0" stroke="#111" strokeWidth="2.2" />
          </>
        );
      case 'iron_spider':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#d91e36" />
            <path d="M24 4v40M7 15h34M9 32h30" stroke="#ffc928" strokeWidth="2.5" />
            <path d="M8.5 21c4.5-1 9.5 2.2 11.2 7.2-4.8 1.5-9.5-.5-11.2-7.2Z" fill="#9ffaff" stroke="#ffc928" strokeWidth="2.4" />
            <path d="M39.5 21c-4.5-1-9.5 2.2-11.2 7.2 4.8 1.5 9.5-.5 11.2-7.2Z" fill="#9ffaff" stroke="#ffc928" strokeWidth="2.4" />
          </>
        );
      case 'green_goblin':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#3a165e" />
            <path d="M12 15c5-4 19-4 24 0l-2 19c-6 5-14 5-20 0l-2-19Z" fill="#59ff38" stroke="#111" strokeWidth="2" />
            <polygon points="13,20 21,23 15,25" fill="#ff9233" stroke="#111" strokeWidth="1.5" />
            <polygon points="35,20 27,23 33,25" fill="#ff9233" stroke="#111" strokeWidth="1.5" />
            <path d="M14 29c4 4 16 4 20 0" stroke="#111" strokeWidth="2.6" strokeLinecap="round" />
          </>
        );
      case 'the_spot':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#ffffff" />
            <ellipse cx="16" cy="22" rx="5.2" ry="6.4" fill="#120c1c" />
            <ellipse cx="32" cy="22" rx="5.2" ry="6.4" fill="#120c1c" />
            <circle cx="24" cy="34" r="3.8" fill="#120c1c" />
            <circle cx="25" cy="12" r="2.8" fill="#7d4dff" />
            <circle cx="10" cy="33" r="2.4" fill="#120c1c" />
          </>
        );
      case 'doc_ock':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#1f5e48" />
            <path d="M6 12l8 8M42 12l-8 8M6 35l8-7M42 35l-8-7" stroke="#ffae00" strokeWidth="4" strokeLinecap="round" />
            <rect x="8" y="18" width="32" height="10" rx="5" fill="#1c1f29" stroke="#111" strokeWidth="2" />
            <circle cx="16.5" cy="23" r="4" fill="#ffae00" />
            <circle cx="31.5" cy="23" r="4" fill="#ffae00" />
          </>
        );
      case 'spiderman_2099':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#14328f" />
            <path d="M13 13l11 9 11-9-4 17-7-5-7 5-4-17Z" fill="#ff2b4a" stroke="#111" strokeWidth="1.6" />
            <path d="M10 19l9 6-9 2Z" fill="#ff2b4a" stroke="#fff" strokeWidth="1.2" />
            <path d="M38 19l-9 6 9 2Z" fill="#ff2b4a" stroke="#fff" strokeWidth="1.2" />
          </>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-label={def.name}
      style={{ flexShrink: 0 }}
    >
      {renderMaskDetail()}
      <circle cx="24" cy="24" r="21.5" stroke="#111" strokeWidth="3.2" />
    </svg>
  );
}

/** Pure SVG/CSS comic book cover art tailored per Story Issue #1–#8. */
export function IssueCoverArt({ issue }: { issue: IssueDef }) {
  const dim = DIMENSIONS[issue.dimension];
  const gradId = `cover-grad-${issue.number}`;
  const dotId = `cover-dots-${issue.number}`;
  return (
    <svg
      viewBox="0 0 320 200"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0%" stopColor={dim.skyTop} />
          <stop offset="52%" stopColor={dim.skyMid} />
          <stop offset="100%" stopColor={dim.skyHorizon} />
        </linearGradient>
        <pattern id={dotId} width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.7" fill={issue.coverAccent} opacity="0.22" />
        </pattern>
      </defs>

      <rect width="320" height="200" fill={`url(#${gradId})`} />
      <rect width="320" height="200" fill={`url(#${dotId})`} />

      {/* Action starburst rays */}
      <g opacity="0.28" fill={issue.coverPrimary}>
        <polygon points="160,110 0,0 50,0" />
        <polygon points="160,110 110,0 165,0" />
        <polygon points="160,110 220,0 280,0" />
        <polygon points="160,110 320,25 320,85" />
      </g>

      {/* Stylized city skyline silhouette */}
      <path
        d="M0 200V128h28v-24h24v34h18V82h34v60h22V98h30v44h18V66h38v84h20V92h28v56h18v-38h42v90Z"
        fill={dim.comicInkColor}
      />
      {/* Lit window highlights */}
      <g fill={dim.windowGlowColor} opacity="0.85">
        <rect x="78" y="96" width="5" height="9" />
        <rect x="88" y="96" width="5" height="9" />
        <rect x="78" y="114" width="5" height="9" />
        <rect x="182" y="80" width="6" height="10" />
        <rect x="194" y="80" width="6" height="10" />
        <rect x="182" y="98" width="6" height="10" />
        <rect x="242" y="108" width="5" height="8" />
        <rect x="252" y="108" width="5" height="8" />
      </g>

      {/* Multiverse Portal ring motif for Issues 3, 4, 7, 8 */}
      {(issue.number === 3 || issue.number === 4 || issue.number === 7 || issue.number === 8) && (
        <g transform="translate(226 90)">
          <ellipse rx="48" ry="42" fill="none" stroke={issue.coverAccent} strokeWidth="6" strokeDasharray="16 8" opacity="0.9" />
          <ellipse rx="34" ry="30" fill="none" stroke={issue.coverPrimary} strokeWidth="4" />
        </g>
      )}

      {/* Web arc accent */}
      <path
        d="M0 16 Q96 86 240 0M16 0Q120 112 318 32"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        opacity="0.58"
      />

      {/* Comic Issue Corner Box */}
      <g transform="translate(10 10)">
        <rect width="60" height="32" fill="#ffd926" stroke="#111" strokeWidth="3.5" />
        <text
          x="30"
          y="22"
          textAnchor="middle"
          fontFamily="Bangers, Impact, Arial Black, sans-serif"
          fontSize="19"
          fill="#111"
        >
          {issue.issueCode}
        </text>
      </g>

      {/* Emblem accent on non-boss covers (StoryMap overlays crisp CharacterEmblem on boss covers) */}
      {!issue.bossId && (
        <g transform="translate(232 46)" fill={issue.coverAccent} opacity="0.95">
          <SpiderEmblem size={58} />
        </g>
      )}

      {/* Bottom Dimension Strip */}
      <rect x="0" y="168" width="320" height="32" fill="#111" opacity="0.86" />
      <text
        x="12"
        y="189"
        fontFamily="Bangers, Impact, Arial Black, sans-serif"
        fontSize="15"
        letterSpacing="1.2"
        fill={dim.accentColor}
      >
        {dim.name.toUpperCase()}
      </text>
    </svg>
  );
}
