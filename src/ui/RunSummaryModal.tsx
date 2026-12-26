import { getCharacterDef } from '../data/characters';
import { getIssueDef, ISSUES } from '../data/issues';
import type { CharacterId, HudSnapshot, ObstacleKind } from '../types/game';
import {
  CharacterEmblem,
  PlayIcon,
  PurpleIsoVialIcon,
  RotateIcon,
  SpiderMedalIcon,
  VialIcon,
} from './ComicIcons';

const DEFEAT_REASON_MAP: Record<ObstacleKind | 'gap_fall' | 'fall' | 'swing_fall' | 'stumble_ko', string> = {
  barrier_high: 'CLIPPED OVERHEAD BARRICADE — SWIPE DOWN TO SLIDE!',
  laser_beam: 'HIT LASER BEAM — SWIPE DOWN TO SLIDE!',
  billboard: 'CLIPPED SIGNBOARD — SWIPE DOWN TO SLIDE!',
  barrier_low: 'HIT LOW BARRICADE — SWIPE UP TO JUMP!',
  ac_unit: 'HIT ROOFTOP AC UNIT — JUMP OR DODGE!',
  vent_steam: 'BLASTED BY STEAM VENT — JUMP OR DODGE!',
  block_full: 'AMBUSSED BY TROOPER — SWIPE DOWN TO SLIDE-KICK!',
  turret_red: 'HIT BY TURRET — SLIDE-KICK OR ATTACK!',
  turret_blue: 'SMASHED BY ARMORED TURRET — USE GAUNTLETS!',
  drone_hover: 'CLIPPED HOVER-DRONE — SWIPE UP TO AERIAL KICK!',
  portal_hazard: 'HIT RED PORTAL MINE — FLY THROUGH GLOWING RINGS!',
  pumpkin_bomb: 'HIT BY PUMPKIN BOMB — COUNTER OR DODGE!',
  spot_portal: 'HIT BY VOID PORTAL — COUNTER OR DODGE!',
  tentacle_slam: 'STRUCK BY TENTACLE — DODGE OR COUNTER!',
  laser_web_wall: 'HIT LASER WEB — DODGE OR COUNTER!',
  gap_fall: 'FELL INTO THE CITY CANYON',
  fall: 'FELL INTO THE CITY CANYON',
  swing_fall: 'FELL IN CHASM — HOLD TO WEB-SWING!',
  stumble_ko: 'KNOCKED OUT AFTER STUMBLE',
};

export function formatDefeatReason(reason?: string): string {
  if (!reason) {
    return '';
  }
  const trimmed = reason.trim();
  if (!trimmed) {
    return '';
  }
  const key = trimmed.toLowerCase();
  if (key in DEFEAT_REASON_MAP) {
    return DEFEAT_REASON_MAP[key as keyof typeof DEFEAT_REASON_MAP];
  }
  const stripped = key.replace(/^(?:hit|clipped|struck_by|obstacle|ko)[_\s]+/, '');
  if (stripped in DEFEAT_REASON_MAP) {
    return DEFEAT_REASON_MAP[stripped as keyof typeof DEFEAT_REASON_MAP];
  }
  return trimmed.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
}

interface RunSummaryModalProps {
  hud: HudSnapshot;
  vialsEarned: number;
  iso8Earned: number;
  newlyUnlockedBossId: CharacterId | null;
  onRetry: () => void;
  onNextIssue: () => void;
  onOpenHangar: () => void;
  onMenu: () => void;
}

export function RunSummaryModal({
  hud,
  vialsEarned,
  iso8Earned,
  newlyUnlockedBossId,
  onRetry,
  onNextIssue,
  onOpenHangar,
  onMenu,
}: RunSummaryModalProps) {
  const isVictory = hud.screen === 'victory';
  const issue = hud.issueNumber > 0 ? getIssueDef(hud.issueNumber) : null;
  const hasNextIssue = isVictory && issue !== null && issue.number < ISSUES.length;
  const unlockedVillain = newlyUnlockedBossId ? getCharacterDef(newlyUnlockedBossId) : null;
  const formattedReason = !isVictory ? formatDefeatReason(hud.defeatReason) : '';

  return (
    <div
      className="sd-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isVictory ? 'Mission Successful' : 'Game Over'}
    >
      <div className="sd-modal-card sd-summary-card">
        <div className="sd-modal-header sd-summary-header">
          <span
            className={`comic-pill sd-summary-pill ${isVictory ? 'is-victory' : 'is-defeat'}`}
          >
            {issue ? `ISSUE ${issue.issueCode} • ${issue.title.toUpperCase()}` : 'UNLIMITED RUN'}
          </span>

          {isVictory ? (
            <div className="sd-mission-ribbon">
              <span>MISSION SUCCESSFUL</span>
            </div>
          ) : (
            <h2 className="sd-modal-title sd-summary-title is-defeat">KNOCKED OUT!</h2>
          )}

          {formattedReason && (
            <div className="sd-summary-reason">{formattedReason}</div>
          )}

          {issue && (
            <div
              className={`sd-summary-medals ${isVictory ? 'is-victory' : ''}`}
              aria-label={`Earned ${hud.starsEarned} of 3 medals`}
            >
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={`sd-summary-medal-slot ${n === 2 ? 'is-center' : ''} ${
                    hud.starsEarned >= n ? 'is-earned' : ''
                  }`}
                  style={{ animationDelay: `${(n - 1) * 90}ms` }}
                >
                  <SpiderMedalIcon size={n === 2 ? 58 : 48} earned={hud.starsEarned >= n} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Newly Defeated Boss Unlocked Banner */}
        {unlockedVillain && (
          <div className="sd-unlock-banner">
            <CharacterEmblem id={unlockedVillain.id} size={52} />
            <div style={{ lineHeight: 1.2 }}>
              <div className="sd-unlock-title">NEW PLAYABLE VILLAIN UNLOCKED!</div>
              <div className="sd-unlock-sub">
                {unlockedVillain.name} is now playable in Characters!
              </div>
            </div>
          </div>
        )}

        {/* Run Stats Grid */}
        <div className="sd-stat-grid sd-summary-stats">
          <div className={`sd-stat-tile ${hud.isNewBest ? 'is-new-best' : ''}`}>
            <span className="sd-stat-label sd-summary-stat-label">
              SCORE {hud.isNewBest ? '• NEW BEST!' : ''}
            </span>
            <span className="sd-stat-val sd-summary-stat-val">
              {Math.floor(hud.score).toLocaleString('en-US')}
            </span>
          </div>
          <div className="sd-stat-tile">
            <span className="sd-stat-label sd-summary-stat-label">BEST</span>
            <span className="sd-stat-val sd-summary-stat-val">
              {Math.floor(Math.max(hud.bestScore, hud.score)).toLocaleString('en-US')}
            </span>
          </div>
          <div className="sd-stat-tile">
            <span className="sd-stat-label sd-summary-stat-label">MAX COMBO</span>
            <span className="sd-stat-val sd-summary-stat-val">{hud.maxCombo}×</span>
          </div>
          <div className="sd-stat-tile">
            <span className="sd-stat-label sd-summary-stat-label">DISTANCE</span>
            <span className="sd-stat-val sd-summary-stat-val">
              {Math.floor(hud.distance).toLocaleString('en-US')}m
            </span>
          </div>
        </div>

        {/* Rewards Row */}
        <div className="sd-summary-rewards">
          <span className="sd-summary-rewards-label">REWARDS:</span>
          <span className="sd-summary-reward-item">
            <VialIcon size={22} />+{Math.max(0, Math.floor(vialsEarned)).toLocaleString('en-US')}
          </span>
          <span className="sd-summary-reward-item is-iso">
            <PurpleIsoVialIcon size={24} />+{Math.max(0, Math.floor(iso8Earned)).toLocaleString('en-US')}
          </span>
        </div>

        {/* Action Buttons */}
        <div className="sd-summary-actions">
          {hasNextIssue ? (
            <button
              type="button"
              className="comic-btn comic-btn-green sd-summary-primary-btn"
              onClick={onNextIssue}
            >
              <PlayIcon size={18} />
              <span>NEXT ISSUE #{issue.number + 1}</span>
            </button>
          ) : (
            <button
              type="button"
              className="comic-btn comic-btn-red sd-summary-primary-btn"
              onClick={onRetry}
            >
              <RotateIcon size={18} />
              <span>RETRY</span>
            </button>
          )}
          {hasNextIssue && (
            <button type="button" className="comic-btn comic-btn-yellow" onClick={onRetry}>
              <RotateIcon size={16} />
              <span>RETRY</span>
            </button>
          )}
          <button
            type="button"
            className="comic-btn comic-btn-blue"
            onClick={onOpenHangar}
          >
            <span>CHARACTERS</span>
          </button>
          <button
            type="button"
            className={`comic-btn comic-btn-dark ${hasNextIssue ? 'sd-summary-span-full' : ''}`}
            onClick={onMenu}
          >
            <span>MENU</span>
          </button>
        </div>
      </div>
    </div>
  );
}

