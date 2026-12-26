import { useId } from 'react';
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

/** Tilted glowing violet-purple comic ISO-8 Vial icon with specular highlight and aura. */
export function PurpleIsoVialIcon({ size = 26, className }: IconProps) {
  const uid = useId().replace(/:/g, '');
  const auraId = `iso-vial-aura-${uid}`;
  const liquidId = `iso-vial-liq-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={auraId} cx="50%" cy="52%" r="48%">
          <stop offset="0%" stopColor="#d966ff" stopOpacity="0.88" />
          <stop offset="60%" stopColor="#8f2bff" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#8f2bff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={liquidId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f39bff" />
          <stop offset="45%" stopColor="#b03dff" />
          <stop offset="100%" stopColor="#6510b8" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16.5" r="14.5" fill={`url(#${auraId})`} />
      <g transform="rotate(-18 16 16)">
        <rect x="11" y="2.8" width="10" height="4.8" rx="1.4" fill="#d9dfe8" stroke="#111" strokeWidth="2.1" />
        <line x1="13.5" y1="3.4" x2="13.5" y2="7" stroke="#8592a6" strokeWidth="1.2" />
        <line x1="18.5" y1="3.4" x2="18.5" y2="7" stroke="#8592a6" strokeWidth="1.2" />
        <rect x="9.5" y="7.5" width="13" height="21" rx="5.2" fill="#230d38" stroke="#111" strokeWidth="2.2" />
        <rect x="11.2" y="10.8" width="9.6" height="16" rx="3.8" fill={`url(#${liquidId})`} />
        <path d="M10.4 11h11.2" stroke="#111" strokeWidth="1.4" />
        <rect x="12.2" y="12" width="2.7" height="13.2" rx="1.35" fill="#fff" opacity="0.82" />
        <circle cx="17.8" cy="16.2" r="1.45" fill="#ffd9ff" />
        <circle cx="16.5" cy="21.8" r="1.1" fill="#f7c4ff" />
        <circle cx="18.5" cy="24.2" r="0.85" fill="#fff" opacity="0.85" />
      </g>
    </svg>
  );
}

/** Chunky circular gold/silver spider-embossed comic medal matching Story Map & Victory banners. */
export function SpiderMedalIcon({
  size = 34,
  earned = true,
  className,
}: IconProps & { earned?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const rimId = `medal-rim-${uid}`;
  const faceId = `medal-face-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={rimId} x1="0.15" y1="0.05" x2="0.85" y2="0.95">
          {earned ? (
            <>
              <stop offset="0%" stopColor="#fff7a8" />
              <stop offset="48%" stopColor="#ffd51a" />
              <stop offset="100%" stopColor="#cc7a00" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#e2eaf2" />
              <stop offset="50%" stopColor="#9aa7b8" />
              <stop offset="100%" stopColor="#5c6678" />
            </>
          )}
        </linearGradient>
        <radialGradient id={faceId} cx="35%" cy="30%" r="72%">
          {earned ? (
            <>
              <stop offset="0%" stopColor="#fff280" />
              <stop offset="65%" stopColor="#ffbf00" />
              <stop offset="100%" stopColor="#b86b00" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#cfd8e3" />
              <stop offset="65%" stopColor="#7f8da1" />
              <stop offset="100%" stopColor="#4c5566" />
            </>
          )}
        </radialGradient>
      </defs>
      <circle cx="20" cy="21.5" r="16.5" fill="#111" opacity="0.38" />
      <circle cx="20" cy="19.5" r="16.8" fill={`url(#${rimId})`} stroke="#111" strokeWidth="2.8" />
      <circle
        cx="20"
        cy="19.5"
        r="12.6"
        fill={`url(#${faceId})`}
        stroke={earned ? '#9e5700' : '#404857'}
        strokeWidth="1.8"
      />
      {/* Specular shine slash */}
      <path
        d="M11 12.5 L20 7.5 L15 19.5 Z"
        fill="#fff"
        opacity={earned ? '0.45' : '0.26'}
      />
      {/* Embossed Spider Emblem */}
      <g
        transform="translate(8 7.5) scale(0.75)"
        fill={earned ? '#7a3f00' : '#3a4250'}
        stroke={earned ? '#7a3f00' : '#3a4250'}
      >
        <path
          d="M16 7c-2.2 0-3.6 1.8-3.6 3.7 0 1.1.4 2.1 1.1 2.7C11.9 14.3 11 16.5 11 19c0 3.2 2.2 6.2 5 6.8 2.8-.6 5-3.6 5-6.8 0-2.5-.9-4.7-2.5-5.6.7-.6 1.1-1.6 1.1-2.7C19.6 8.8 18.2 7 16 7Z"
          stroke="none"
        />
        <path
          d="M12.5 13 6.5 8.5 5 12M12 15.8 5 14 4 17.5M12 19 6 20.5 5.5 24M12.8 22 9 25.5 9.8 28.5M19.5 13l6-4.5 1.5 3.5M20 15.8l7-1.8 1 3.5M20 19l6 1.5.5 3.5M19.2 22l3.8 3.5-.8 3"
          fill="none"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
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
  const uid = useId().replace(/:/g, '');
  const classicGradId = `classic-spidey-${uid}`;
  const ironMaskGradId = `iron-mask-${uid}`;
  const ironEyeGradId = `iron-eye-${uid}`;
  const milesGradId = `miles-mask-${uid}`;
  const spidey2099GradId = `s2099-mask-${uid}`;
  const ockGradId = `ock-mask-${uid}`;
  const maskLabel = def?.name ?? (id === 'classic_spiderman' ? 'Classic Spider-Man' : id);

  const renderMaskDetail = () => {
    switch (id) {
      case 'classic_spiderman':
        return (
          <>
            <defs>
              <radialGradient id={classicGradId} cx="42%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#ff3b42" />
                <stop offset="68%" stopColor="#e31722" />
                <stop offset="100%" stopColor="#9c0913" />
              </radialGradient>
            </defs>
            <circle cx="24" cy="24" r="21" fill={`url(#${classicGradId})`} />
            {/* Radial comic web lines from nose bridge (24,26) */}
            <g stroke="#111116" strokeWidth="1.25" opacity="0.88">
              <line x1="24" y1="26" x2="24" y2="3" />
              <line x1="24" y1="26" x2="12" y2="5" />
              <line x1="24" y1="26" x2="36" y2="5" />
              <line x1="24" y1="26" x2="4" y2="16" />
              <line x1="24" y1="26" x2="44" y2="16" />
              <line x1="24" y1="26" x2="4" y2="32" />
              <line x1="24" y1="26" x2="44" y2="32" />
              <line x1="24" y1="26" x2="14" y2="43" />
              <line x1="24" y1="26" x2="34" y2="43" />
              <line x1="24" y1="26" x2="24" y2="45" />
            </g>
            {/* Concentric curved comic web rings */}
            <g fill="none" stroke="#111116" strokeWidth="1.15" opacity="0.82">
              <circle cx="24" cy="26" r="6.8" />
              <circle cx="24" cy="26" r="13.2" />
              <path d="M5 18 Q24 8 43 18" />
            </g>
            {/* Sharp angled white teardrop eyes with bold black rims */}
            <path
              d="M7.8 18.6 C13 17.8 18.6 22.8 20.6 29.8 C15 32.2 8.8 28.4 7.8 18.6 Z"
              fill="#ffffff"
              stroke="#0e0e14"
              strokeWidth="2.9"
              strokeLinejoin="round"
            />
            <path
              d="M40.2 18.6 C35 17.8 29.4 22.8 27.4 29.8 C33 32.2 39.2 28.4 40.2 18.6 Z"
              fill="#ffffff"
              stroke="#0e0e14"
              strokeWidth="2.9"
              strokeLinejoin="round"
            />
          </>
        );
      case 'miles_morales':
        return (
          <>
            <defs>
              <radialGradient id={milesGradId} cx="42%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#2e3148" />
                <stop offset="70%" stopColor="#161826" />
                <stop offset="100%" stopColor="#0a0b12" />
              </radialGradient>
            </defs>
            <circle cx="24" cy="24" r="21" fill={`url(#${milesGradId})`} />
            <g stroke="#e61e32" strokeWidth="1.25" opacity="0.82">
              <line x1="24" y1="25" x2="24" y2="3" />
              <line x1="24" y1="25" x2="11" y2="6" />
              <line x1="24" y1="25" x2="37" y2="6" />
              <line x1="24" y1="25" x2="4" y2="18" />
              <line x1="24" y1="25" x2="44" y2="18" />
              <line x1="24" y1="25" x2="6" y2="35" />
              <line x1="24" y1="25" x2="42" y2="35" />
              <line x1="24" y1="25" x2="16" y2="44" />
              <line x1="24" y1="25" x2="32" y2="44" />
            </g>
            <g fill="none" stroke="#e61e32" strokeWidth="1.1" opacity="0.65">
              <circle cx="24" cy="25" r="7.5" />
              <circle cx="24" cy="25" r="14" />
            </g>
            <path d="M8.2 19.6c4.6-1 9.8 2.8 11.8 8.6-5 2-10-.8-11.8-8.6Z" fill="#fff" stroke="#e61e32" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M39.8 19.6c-4.6-1-9.8 2.8-11.8 8.6 5 2 10-.8 11.8-8.6Z" fill="#fff" stroke="#e61e32" strokeWidth="2.5" strokeLinejoin="round" />
          </>
        );
      case 'spider-gwen':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#f9f6fc" />
            <path d="M5 17c2-8 10-13.5 19-13.5S41 9 43 17c-6-5.5-12.5-7.5-19-7.5S11 11.5 5 17Z" fill="#ff4fae" opacity="0.32" />
            <path d="M8 14 Q24 4.5 40 14" fill="none" stroke="#48f0ff" strokeWidth="1.6" opacity="0.85" />
            <path d="M12 8.5 Q24 14 36 8.5" fill="none" stroke="#ff4fae" strokeWidth="1.2" opacity="0.7" />
            <path d="M8.2 20.4c4.8-1.1 10 2.5 11.8 8-5 1.8-10-.5-11.8-8Z" fill="#181226" stroke="#ff4fae" strokeWidth="2.3" strokeLinejoin="round" />
            <path d="M39.8 20.4c-4.8-1.1-10 2.5-11.8 8 5 1.8 10-.5 11.8-8Z" fill="#181226" stroke="#48f0ff" strokeWidth="2.3" strokeLinejoin="round" />
          </>
        );
      case 'indian_spiderman':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#0c5c75" />
            {/* Clean Mumbattan teal & saffron mask paneling */}
            <path d="M24 3 43.5 24 24 45 4.5 24Z" fill="#ff841a" opacity="0.92" />
            <path d="M24 3 34 24 24 45 14 24Z" fill="#e6392e" opacity="0.58" />
            <g stroke="#0e222e" strokeWidth="1.15" opacity="0.65" fill="none">
              <path d="M24 3v42" />
              <path d="M10 14 Q24 22 38 14" />
              <path d="M8 33 Q24 26 40 33" />
            </g>
            {/* Forehead cyan lotus jewel */}
            <polygon points="24,8.5 27.2,13.2 24,17.8 20.8,13.2" fill="#2cf2ff" stroke="#111" strokeWidth="1.7" strokeLinejoin="round" />
            <circle cx="24" cy="13.2" r="1.2" fill="#ffffff" />
            <path d="M8.4 20.2c4.6-1.2 9.7 2.6 11.4 7.8-4.7 1.7-9.6-.5-11.4-7.8Z" fill="#fff" stroke="#111" strokeWidth="2.3" strokeLinejoin="round" />
            <path d="M39.6 20.2c-4.6-1.2-9.7 2.6-11.4 7.8 4.7 1.7 9.6-.5 11.4-7.8Z" fill="#fff" stroke="#111" strokeWidth="2.3" strokeLinejoin="round" />
          </>
        );
      case 'spiderman_noir':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#22252f" />
            <path d="M5 17h38l-4-8H9l-4 8Z" fill="#0f1117" stroke="#9aa2b5" strokeWidth="1.5" />
            <path d="M6.5 16.5h35" stroke="#dfe4f0" strokeWidth="1.1" opacity="0.5" />
            <circle cx="15.5" cy="26" r="5.6" fill="#ececf2" stroke="#0c0d12" strokeWidth="2.5" />
            <circle cx="32.5" cy="26" r="5.6" fill="#ececf2" stroke="#0c0d12" strokeWidth="2.5" />
            <path d="M21 26h6" stroke="#7d8597" strokeWidth="2" />
            <path d="M12.5 23.5l3.5-1.5M29.5 23.5l3.5-1.5" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
          </>
        );
      case 'iron_spider':
        return (
          <>
            <defs>
              <radialGradient id={ironMaskGradId} cx="42%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#ff2e44" />
                <stop offset="56%" stopColor="#c91229" />
                <stop offset="100%" stopColor="#7a0717" />
              </radialGradient>
              <radialGradient id={ironEyeGradId} cx="50%" cy="46%" r="60%">
                <stop offset="0%" stopColor="#e6ffff" />
                <stop offset="68%" stopColor="#8ef5ff" />
                <stop offset="100%" stopColor="#19d4ff" />
              </radialGradient>
            </defs>
            <circle cx="24" cy="24" r="21" fill={`url(#${ironMaskGradId})`} />
            {/* Thin angular gold Iron Spider armor seam lines (no heavy crossbars) */}
            <g fill="none" stroke="#ffd23d" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" opacity="0.88">
              <path d="M18 4.5 L21.5 14 L24 21.5 L26.5 14 L30 4.5" />
              <path d="M6.5 15 L14.5 16.5 L21.5 14" />
              <path d="M41.5 15 L33.5 16.5 L26.5 14" />
              <path d="M11 33.5 L18.5 34.5 L24 41.5 L29.5 34.5 L37 33.5" />
              <path d="M24 21.5 L21 31.5 L24 41.5 L27 31.5 Z" opacity="0.65" />
            </g>
            {/* Dark outer contour + metallic gold rim + glowing cyan-white Iron Spider lenses */}
            <path
              d="M7.6 18.8 C13.2 17.8 18.8 22.6 20.6 29.2 C14.9 31.5 9.1 27.6 7.6 18.8 Z"
              fill={`url(#${ironEyeGradId})`}
              stroke="#ffd23d"
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            <path
              d="M7.6 18.8 C13.2 17.8 18.8 22.6 20.6 29.2 C14.9 31.5 9.1 27.6 7.6 18.8 Z"
              fill="none"
              stroke="#12090d"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            <path
              d="M40.4 18.8 C34.8 17.8 29.2 22.6 27.4 29.2 C33.1 31.5 38.9 27.6 40.4 18.8 Z"
              fill={`url(#${ironEyeGradId})`}
              stroke="#ffd23d"
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            <path
              d="M40.4 18.8 C34.8 17.8 29.2 22.6 27.4 29.2 C33.1 31.5 38.9 27.6 40.4 18.8 Z"
              fill="none"
              stroke="#12090d"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
          </>
        );
      case 'green_goblin':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#3a165e" />
            <path d="M10 14c6-5 22-5 28 0l-3 21c-6.5 6-15.5 6-22 0l-3-21Z" fill="#4fe632" stroke="#111" strokeWidth="2.1" strokeLinejoin="round" />
            <polygon points="12.5,19 22,22.8 14.5,25.5" fill="#ff9e24" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
            <polygon points="35.5,19 26,22.8 33.5,25.5" fill="#ff9e24" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M13.5 29.5c4.2 4.5 16.8 4.5 21 0" stroke="#111" strokeWidth="2.7" strokeLinecap="round" fill="none" />
            <path d="M17 31.2v2.2M21 32.5v2.2M27 32.5v2.2M31 31.2v2.2" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
          </>
        );
      case 'the_spot':
        return (
          <>
            <circle cx="24" cy="24" r="21" fill="#ffffff" />
            <ellipse cx="16.2" cy="22" rx="5.1" ry="6.2" fill="#120c1c" />
            <ellipse cx="31.8" cy="22" rx="5.1" ry="6.2" fill="#120c1c" />
            <circle cx="24" cy="34.5" r="3.7" fill="#120c1c" />
            <circle cx="25.5" cy="11.5" r="3.2" fill="#120c1c" stroke="#8f3dff" strokeWidth="1.6" />
            <circle cx="10.2" cy="33" r="2.3" fill="#120c1c" />
            <circle cx="37.8" cy="31" r="1.9" fill="#120c1c" />
          </>
        );
      case 'doc_ock':
        return (
          <>
            <defs>
              <radialGradient id={ockGradId} cx="38%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#2e8b69" />
                <stop offset="72%" stopColor="#1b5943" />
                <stop offset="100%" stopColor="#0f3427" />
              </radialGradient>
            </defs>
            <circle cx="24" cy="24" r="21" fill={`url(#${ockGradId})`} />
            <path d="M6.5 12l8 8M41.5 12l-8 8M6.5 35l8-7M41.5 35l-8-7" stroke="#ffae00" strokeWidth="4" strokeLinecap="round" />
            <rect x="7.5" y="17.8" width="33" height="10.4" rx="5.2" fill="#181b24" stroke="#111" strokeWidth="2.1" />
            <circle cx="16.5" cy="23" r="4.1" fill="#ffbe26" stroke="#111" strokeWidth="1.2" />
            <circle cx="31.5" cy="23" r="4.1" fill="#ffbe26" stroke="#111" strokeWidth="1.2" />
            <circle cx="15.2" cy="21.6" r="1.1" fill="#fff6c4" />
            <circle cx="30.2" cy="21.6" r="1.1" fill="#fff6c4" />
          </>
        );
      case 'spiderman_2099':
        return (
          <>
            <defs>
              <radialGradient id={spidey2099GradId} cx="42%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#2146b8" />
                <stop offset="68%" stopColor="#12286e" />
                <stop offset="100%" stopColor="#09153c" />
              </radialGradient>
            </defs>
            <circle cx="24" cy="24" r="21" fill={`url(#${spidey2099GradId})`} />
            <path d="M13 12l11 9.5L35 12l-3.8 18-7.2-5.2-7.2 5.2L13 12Z" fill="#ff2b4a" stroke="#111" strokeWidth="1.7" strokeLinejoin="round" />
            <path d="M8.8 18.8l10.2 6.6-9.6 2.2Z" fill="#ff2b4a" stroke="#111" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M39.2 18.8l-10.2 6.6 9.6 2.2Z" fill="#ff2b4a" stroke="#111" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M11 20.5l6.2 4.2M37 20.5l-6.2 4.2" stroke="#ffd4dc" strokeWidth="1.1" strokeLinecap="round" opacity="0.85" />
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
      aria-label={maskLabel}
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
