import { useEffect, useRef, useState } from 'react';
import { getCharacterDef } from '../data/characters';
import { getIssueDef } from '../data/issues';
import type { ActivePowerUp, HudSnapshot, InputAction, PowerUpType } from '../types/game';
import {
  BoltIcon,
  CharacterEmblem,
  Iso8Icon,
  PauseIcon,
  PowerUpIcon,
  PurpleIsoVialIcon,
  SpiderEmblem,
  StarIcon,
  VialIcon,
} from './ComicIcons';

interface HudOverlayProps {
  hud: HudSnapshot;
  showPopups: boolean;
  onPause: () => void;
  onAction: (action: InputAction) => void;
  onSwingHold: (active: boolean) => void;
}

const MODE_LABELS: Record<HudSnapshot['runMode'], string> = {
  rooftop: 'ROOFTOP',
  web_swing: 'WEB-SWING',
  wall_crawl: 'WALL-CRAWL',
  free_fall: 'FREE-FALL',
};

const RING_RADIUS = 30;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const COMBO_RING_RADIUS = 46;
const COMBO_RING_CIRCUMFERENCE = 2 * Math.PI * COMBO_RING_RADIUS;
const FLURRY_RING_RADIUS = 86;
const FLURRY_RING_CIRCUMFERENCE = 2 * Math.PI * FLURRY_RING_RADIUS;

function formatNum(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString('en-US');
}

function getBossIntroName(characterId: string, fallbackName: string): string {
  if (characterId === 'doc_ock') {
    return 'DOCTOR OCTOPUS!';
  }
  return `${fallbackName.toUpperCase()}!`;
}

function findActivePowerUp(list: ActivePowerUp[], types: PowerUpType[]): ActivePowerUp | undefined {
  return list.find((item) => types.includes(item.type) && item.remainingSec > 0);
}

export function HudOverlay({ hud, showPopups, onPause, onAction, onSwingHold }: HudOverlayProps) {
  const [comboPopKey, setComboPopKey] = useState(0);
  const [showHint, setShowHint] = useState(true);
  const prevComboRef = useRef(hud.combo);
  const hintDismissedRef = useRef(false);

  useEffect(() => {
    if (hud.combo > prevComboRef.current && hud.combo > 0) {
      setComboPopKey((k) => k + 1);
    }
    prevComboRef.current = hud.combo;
  }, [hud.combo]);

  // Auto-dismiss first-run control hint after 4s or on first swipe/key.
  useEffect(() => {
    if (hintDismissedRef.current) {
      return;
    }
    const dismiss = () => {
      if (!hintDismissedRef.current) {
        hintDismissedRef.current = true;
        setShowHint(false);
      }
    };
    const timer = window.setTimeout(dismiss, 4100);
    window.addEventListener('keydown', dismiss, { once: true });
    window.addEventListener('pointerdown', dismiss, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', dismiss);
      window.removeEventListener('pointerdown', dismiss);
    };
  }, []);

  const issue = hud.issueNumber > 0 ? getIssueDef(hud.issueNumber) : null;
  const activeChar = getCharacterDef(hud.activeCharacterId);
  const nextStarTarget = issue
    ? issue.starThresholds.find((threshold) => hud.score < threshold) ?? issue.starThresholds[2]
    : hud.bestScore;
  const targetLabel = issue ? (hud.starsEarned >= 3 ? '3★ MAX' : 'TARGET') : 'BEST';

  // Power-up slots: [Shield, Gauntlets, Utility (Magnet / SlowMo / 2x)]
  const shieldPu = findActivePowerUp(hud.activePowerUps, ['shield']);
  const gauntletPu = findActivePowerUp(hud.activePowerUps, ['gauntlets']);
  const utilityPu = findActivePowerUp(hud.activePowerUps, ['magnet', 'slowmo', 'boost2x']);
  const sortedTimers = [...hud.activePowerUps]
    .filter((p) => p.remainingSec > 0)
    .sort((a, b) => b.remainingSec - a.remainingSec)
    .slice(0, 3);

  const hpPct = hud.maxHp > 0 ? Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100)) : 0;
  const progressPct = Math.max(0, Math.min(100, hud.progress * 100));
  const comboRingOffset = COMBO_RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, hud.comboTimer)));

  const boss = hud.boss;
  const showBossIntro = Boolean(boss && (boss.phase === 'intro' || hud.screen === 'boss_intro'));
  const showFlurry = Boolean(
    boss && (boss.phase === 'flurry' || hud.screen === 'boss_flurry') && !boss.isDefeated,
  );
  const bossBars = boss?.maxBars ?? 2;
  const bossHpRatio = boss && boss.maxHp > 0 ? Math.max(0, Math.min(1, boss.hp / boss.maxHp)) : 0;

  return (
    <div className="sd-hud" data-screen={hud.screen}>
      {/* Top-Left: Slim Story Progress + HP */}
      <div className="sd-hud-topleft">
        <div className="sd-issue-strip">
          <span className="sd-issue-num">{issue ? issue.issueCode : '∞'}</span>
          <span className="sd-issue-title">{issue ? issue.title : 'UNLIMITED RUN'}</span>
        </div>

        {issue && (
          <div className="sd-progress-rail" aria-label={`Progress ${Math.round(progressPct)}%`}>
            <div className="sd-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        )}

        <div className="sd-hp-row">
          <div className="sd-hp-bar" aria-label={`HP ${Math.round(hpPct)}%`}>
            <div
              className="sd-hp-fill"
              style={{
                width: `${hpPct}%`,
                background: hud.invulnerable
                  ? 'linear-gradient(90deg, #2cf2ff, #ffd926)'
                  : 'linear-gradient(90deg, #ff2f4b, #ff8b33)',
              }}
            />
          </div>
          {hud.runMode !== 'rooftop' && (
            <div className="sd-mode-badge">
              <span>{MODE_LABELS[hud.runMode]}</span>
            </div>
          )}
        </div>

        {/* Purple ISO Overdrive Charge Pill + optional Single-Lane Lock Indicator */}
        <div className="sd-hud-sub-badges">
          {(() => {
            const isoMax = Math.max(1, hud.isoChargeMax ?? 3);
            const isoVal = Math.max(0, Math.min(isoMax, hud.isoCharge ?? 0));
            const odSec = Math.max(0, hud.overdriveRemainingSec ?? 0);
            const isOverdrive = odSec > 0;
            return (
              <div
                className={`sd-iso-charge-pill ${isOverdrive ? 'is-overdrive' : isoVal > 0 ? 'is-charging' : ''}`}
                aria-label={
                  isOverdrive
                    ? `ISO Overdrive ${Math.ceil(odSec)} seconds remaining`
                    : `ISO Charge ${isoVal} of ${isoMax}`
                }
              >
                <PurpleIsoVialIcon size={17} />
                {isOverdrive ? (
                  <span className="sd-iso-charge-text">OVERDRIVE! {Math.ceil(odSec)}s</span>
                ) : (
                  <div className="sd-iso-charge-segs" aria-hidden="true">
                    {Array.from({ length: isoMax }).map((_, i) => (
                      <span
                        key={i}
                        className={`sd-iso-charge-seg ${i < isoVal ? 'is-lit' : ''}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {hud.activeOpenLanes?.length === 1 && (
            <div className="sd-lane-lock-chip" aria-label="Single lane section">
              <span>SINGLE LANE</span>
            </div>
          )}
        </div>
      </div>

      {/* Top-Center: Blue Radial Power-Up Timers + Boss HP Bar & Intro Banner */}
      <div className="sd-hud-topcenter">
        {sortedTimers.length > 0 && (
          <div className="sd-powerup-timers">
            {sortedTimers.map((pu, idx) => {
              const frac = pu.durationSec > 0 ? Math.max(0, Math.min(1, pu.remainingSec / pu.durationSec)) : 0;
              const offset = RING_CIRCUMFERENCE * (1 - frac);
              return (
                <div
                  key={`${pu.type}-${idx}`}
                  className={`sd-radial-timer ${idx > 0 ? 'is-secondary' : ''}`}
                  aria-label={`${pu.type} ${Math.ceil(pu.remainingSec)}s`}
                >
                  <svg className="sd-ring-svg" viewBox="0 0 68 68">
                    <circle cx="34" cy="34" r={RING_RADIUS} fill="none" stroke="rgba(17,17,22,0.55)" strokeWidth="6" />
                    <circle
                      cx="34"
                      cy="34"
                      r={RING_RADIUS}
                      fill="none"
                      stroke={idx === 0 ? '#6ef2ff' : '#ffd926'}
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={offset}
                    />
                  </svg>
                  <div className="sd-radial-timer-inner">
                    <PowerUpIcon type={pu.type} size={idx === 0 ? 28 : 20} />
                    <span className="sd-radial-sec">{Math.ceil(pu.remainingSec)}s</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {boss && !boss.isDefeated && (
          <div className="sd-boss-hud">
            <div className="sd-boss-header">
              <div className="sd-boss-portrait" style={{ background: boss.accentColor }}>
                <CharacterEmblem id={boss.characterId} size={36} />
              </div>
              <div className="sd-boss-name-bar">
                <div className="sd-boss-label-row">
                  <span className="sd-boss-name">{boss.name}</span>
                  <span className="sd-boss-phase-tag">
                    {boss.phase === 'vulnerable' || boss.counterWindowOpen
                      ? 'COUNTER!'
                      : boss.phase === 'stagger'
                        ? 'STAGGERED'
                        : `PHASE ${Math.min(bossBars, Math.max(1, bossBars - (boss.currentBar ?? bossBars) + 1))}/${bossBars}`}
                  </span>
                </div>
                <div className="sd-boss-hp-segments">
                  {Array.from({ length: bossBars }).map((_, segIdx) => {
                    const segStart = segIdx / bossBars;
                    const segFill = Math.max(0, Math.min(1, (bossHpRatio - segStart) * bossBars));
                    return (
                      <div key={segIdx} className="sd-boss-hp-seg">
                        <div
                          className="sd-boss-hp-seg-fill"
                          style={{
                            width: `${segFill * 100}%`,
                            background: `linear-gradient(90deg, ${boss.accentColor}, #ffd926)`,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {boss && !boss.isDefeated && !showBossIntro && !showFlurry && !boss.counterWindowOpen && (
          boss.incomingOverhead ? (
            <div className="sd-boss-cue is-overhead" role="status">
              ▼ SLIDE UNDER! ▼
            </div>
          ) : boss.activeDangerLanes && boss.activeDangerLanes.length > 0 && boss.activeDangerLanes.length < 3 ? (
            <div className="sd-boss-cue" role="status">
              <div className="sd-boss-lanes">
                {([-1, 0, 1] as const).map((laneIdx) => {
                  const isDanger = boss.activeDangerLanes?.includes(laneIdx) ?? false;
                  const label = laneIdx === -1 ? 'L' : laneIdx === 0 ? 'MID' : 'R';
                  return (
                    <span
                      key={laneIdx}
                      className={`sd-boss-lane-pill ${isDanger ? 'is-danger' : 'is-safe'}`}
                    >
                      {isDanger ? `! ${label} !` : `SAFE`}
                    </span>
                  );
                })}
              </div>
              <span className="sd-boss-cue-hint">
                {boss.telegraphActionHint ?? 'MOVE TO SAFE LANE!'}
              </span>
            </div>
          ) : null
        )}

        {showBossIntro && boss && (
          <div className="sd-boss-intro-banner" style={{ borderColor: '#111' }}>
            <div className="sd-boss-intro-kicker">BOSS ENCOUNTER</div>
            <div className="sd-boss-intro-title">{getBossIntroName(boss.characterId, boss.name)}</div>
            {boss.tagline && <div className="sd-boss-intro-tagline">{boss.tagline}</div>}
          </div>
        )}

        {hud.modeBanner && !showBossIntro && !showFlurry && (
          <div key={hud.modeBanner} className="sd-mode-entry-banner" role="status">
            <span>{hud.modeBanner}</span>
          </div>
        )}
      </div>

      {/* Top-Right: Angled White Comic Score Stack (Screenshot 2!) */}
      <div className="sd-hud-topright">
        <div className="sd-score-tab">
          <SpiderEmblem size={17} />
          <span className="sd-score-label">SCORE</span>
          <span className="sd-score-mult">×{hud.totalMultiplier.toFixed(1)}</span>
        </div>

        <div className="sd-score-value-plate">
          <span className="sd-score-value">{formatNum(hud.score)}</span>
        </div>

        <div className="sd-target-plate">
          <span>
            {targetLabel}: {formatNum(nextStarTarget)}
          </span>
          {issue && (
            <span className="sd-target-stars" aria-label={`${hud.starsEarned} of 3 stars`}>
              {[1, 2, 3].map((starNum) => (
                <StarIcon key={starNum} size={14} filled={hud.starsEarned >= starNum} />
              ))}
            </span>
          )}
        </div>

        <div className="sd-vial-hud-row">
          <div className="sd-vial-counter" aria-label={`Vials ${hud.vials}`}>
            <VialIcon size={24} />
            <span>{formatNum(hud.vials)}</span>
          </div>
          {hud.iso8 > 0 && (
            <div className="sd-iso-counter" aria-label={`ISO-8 ${hud.iso8}`}>
              <Iso8Icon size={18} />
              <span>{hud.iso8}</span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-Left: Iconic Yellow COMBO Circle + Combo Tag Ribbon + Tucked Pause Button */}
      <div className="sd-hud-bottomleft">
        <div className="sd-combo-stack">
          <div
            key={comboPopKey}
            className={`sd-combo-circle ${hud.combo > 0 ? 'is-pop' : 'is-idle'}`}
            aria-label={`Combo ${hud.combo}`}
          >
            <svg className="sd-combo-ring-svg" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r={COMBO_RING_RADIUS} fill="none" stroke="rgba(17,17,22,0.18)" strokeWidth="5" />
              {hud.combo > 0 && (
                <circle
                  cx="50"
                  cy="50"
                  r={COMBO_RING_RADIUS}
                  fill="none"
                  stroke="#e61e32"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  strokeDasharray={COMBO_RING_CIRCUMFERENCE}
                  strokeDashoffset={comboRingOffset}
                />
              )}
            </svg>
            <span className="sd-combo-num">{hud.combo}</span>
            <span className="sd-combo-label">COMBO</span>
          </div>

          {hud.comboTag && (
            <div
              key={`${hud.comboTag}-${comboPopKey}`}
              className={`sd-combo-tag-ribbon ${
                hud.comboTag.toUpperCase().includes('OVERDRIVE') ? 'is-overdrive' : ''
              }`}
              role="status"
            >
              <span>{hud.comboTag}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          className="sd-pause-btn"
          onClick={onPause}
          aria-label="Pause Game"
          title="Pause (P / Esc)"
        >
          <PauseIcon size={20} />
        </button>
      </div>

      {/* Bottom-Center: 3 Circular Power-Up Slots + Compact 3-Spider Squad Pips */}
      <div className="sd-hud-bottomcenter">
        <div className="sd-powerup-slots" aria-label="Power-up slots">
          <div className={`sd-slot-circle is-shield ${shieldPu ? 'is-active' : ''}`} title="Spider-Shield">
            <PowerUpIcon type="shield" size={24} />
            {shieldPu && <span className="sd-slot-badge">{Math.ceil(shieldPu.remainingSec)}</span>}
          </div>
          <div className={`sd-slot-circle is-gauntlets ${gauntletPu ? 'is-active' : ''}`} title="Power Gauntlets">
            <PowerUpIcon type="gauntlets" size={24} />
            {gauntletPu && <span className="sd-slot-badge">{Math.ceil(gauntletPu.remainingSec)}</span>}
          </div>
          <div className={`sd-slot-circle is-utility ${utilityPu ? 'is-active' : ''}`} title="Gadget Slot">
            <PowerUpIcon type={utilityPu?.type ?? 'magnet'} size={24} />
            {utilityPu && <span className="sd-slot-badge">{Math.ceil(utilityPu.remainingSec)}</span>}
          </div>
        </div>
      </div>

      {/* Portal Warning / Dimension Hop Banner */}
      {(hud.portalWarning || hud.activeDimensionHop) && (
        <div className="sd-portal-banner">
          <span>{hud.activeDimensionHop ? `DIMENSION: ${hud.activeDimensionHop}` : hud.portalWarning}</span>
        </div>
      )}

      {/* Celebratory Distance Milestone Pop Banner */}
      {hud.milestoneBanner && !showBossIntro && !showFlurry && !boss?.counterWindowOpen && (
        <div key={hud.milestoneBanner} className="sd-milestone-banner" role="status">
          <span>{hud.milestoneBanner}</span>
        </div>
      )}

      {/* Contextual Comic Popups (THWIP!, POW!, WHAM!, COUNTER!) */}
      {showPopups && hud.popups.length > 0 && (
        <div className="sd-popup-layer">
          {hud.popups.map((pop) => {
            const clampedX = Math.max(12, Math.min(88, pop.x * 100));
            const clampedY = Math.max(14, Math.min(78, pop.y * 100));
            return (
              <div
                key={pop.id}
                className="sd-comic-popup"
                style={{
                  left: `${clampedX}%`,
                  top: `${clampedY}%`,
                }}
              >
                <span
                  className="sd-comic-popup-text"
                  style={{
                    color: pop.color,
                    fontSize: pop.scale ? `calc(clamp(1.45rem, 3.6vw, 2.55rem) * ${pop.scale})` : undefined,
                  }}
                >
                  {pop.text}
                </span>
                {pop.subtext && <span className="sd-comic-popup-sub">{pop.subtext}</span>}
              </div>
            );
          })}
        </div>
      )}

      {/* Spider-Sense Web-Counter Prompt */}
      {boss?.counterWindowOpen && !showFlurry && (
        <button
          type="button"
          className="sd-counter-prompt"
          onClick={() => onAction('attack')}
        >
          <BoltIcon size={26} />
          <span className="sd-counter-prompt-text">TAP / SPACE TO COUNTER!</span>
        </button>
      )}

      {/* Web-Swing / Glider-Fly Mini Cue (also pressable for mouse/touch hold!) */}
      {hud.runMode === 'web_swing' && !showFlurry && !boss?.counterWindowOpen && (
        <button
          type="button"
          className="sd-swing-cue"
          onPointerDown={() => onSwingHold(true)}
          onPointerUp={() => onSwingHold(false)}
          onPointerLeave={() => onSwingHold(false)}
          onPointerCancel={() => onSwingHold(false)}
        >
          <span>
            {activeChar.traversalStyle === 'glider'
              ? 'HOLD TO FLY'
              : 'HOLD TO SWING • RELEASE AT PEAK'}
          </span>
        </button>
      )}

      {/* Boss Flurry Finisher Rapid-Tap Overlay */}
      {showFlurry && boss && (
        <div className="sd-flurry-overlay">
          <div className="sd-flurry-banner">
            <span>TAP RAPIDLY! • {boss.flurryTimeLeft.toFixed(1)}S</span>
          </div>
          <button
            type="button"
            className="sd-flurry-meter-btn"
            onPointerDown={(e) => {
              e.stopPropagation();
              onAction('flurry_tap');
            }}
          >
            <svg className="sd-flurry-svg" viewBox="0 0 190 190">
              <circle cx="95" cy="95" r={FLURRY_RING_RADIUS} fill="none" stroke="rgba(17,17,22,0.5)" strokeWidth="10" />
              <circle
                cx="95"
                cy="95"
                r={FLURRY_RING_RADIUS}
                fill="none"
                stroke="#ffd926"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={FLURRY_RING_CIRCUMFERENCE}
                strokeDashoffset={
                  FLURRY_RING_CIRCUMFERENCE *
                  (1 -
                    Math.max(
                      0,
                      Math.min(1, boss.flurryTargetTaps > 0 ? boss.flurryTaps / boss.flurryTargetTaps : 0),
                    ))
                }
              />
            </svg>
            <span className="sd-flurry-cta">SMASH!</span>
            <span className="sd-flurry-count">
              {boss.flurryTaps} / {boss.flurryTargetTaps}
            </span>
          </button>
          <div className="comic-pill" style={{ background: '#111', color: '#ffd926' }}>
            SPACE / CLICK / TAP TO FINISH {boss.shortName.toUpperCase()}
          </div>
        </div>
      )}

      {/* First-Run Auto-Dismissing Control Hint Strip */}
      {showHint && hud.screen === 'playing' && hud.runMode === 'rooftop' && !boss?.counterWindowOpen && (
        <div className="sd-hint-strip">
          <span>A/D OR SWIPE: LANE • W/SPACE: JUMP • S/DOWN: SLIDE-KICK • F/TAP: ATTACK</span>
        </div>
      )}
    </div>
  );
}
