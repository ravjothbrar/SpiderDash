import { getCharacterDef } from '../data/characters';
import { getIssueDef, ISSUES } from '../data/issues';
import type { CharacterId, HudSnapshot } from '../types/game';
import {
  CharacterEmblem,
  Iso8Icon,
  PlayIcon,
  RotateIcon,
  StarIcon,
  VialIcon,
} from './ComicIcons';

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

  return (
    <div className="sd-modal-backdrop" role="dialog" aria-modal="true" aria-label={isVictory ? 'Issue Complete' : 'Game Over'}>
      <div className="sd-modal-card">
        <div className="sd-modal-header" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 6 }}>
          <span
            className="comic-pill"
            style={{
              background: isVictory ? '#52e838' : '#e61e32',
              color: isVictory ? '#111' : '#fff',
              fontSize: '0.86rem',
            }}
          >
            {issue ? `ISSUE ${issue.issueCode} • ${issue.title.toUpperCase()}` : 'UNLIMITED RUN'}
          </span>
          <h2
            className="sd-modal-title"
            style={{
              fontSize: '2.6rem',
              color: isVictory ? '#ffd926' : '#e61e32',
            }}
          >
            {isVictory ? 'VICTORY!' : 'KNOCKED OUT!'}
          </h2>
          {!isVictory && hud.defeatReason && (
            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#4f4a66' }}>
              {hud.defeatReason}
            </div>
          )}

          {issue && (
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }} aria-label={`Earned ${hud.starsEarned} stars`}>
              {[1, 2, 3].map((n) => (
                <StarIcon key={n} size={36} filled={hud.starsEarned >= n} />
              ))}
            </div>
          )}
        </div>

        {/* Newly Defeated Boss Unlocked Banner */}
        {unlockedVillain && (
          <div className="sd-unlock-banner">
            <CharacterEmblem id={unlockedVillain.id} size={52} />
            <div style={{ lineHeight: 1.15 }}>
              <div className="comic-font" style={{ fontSize: '1.15rem', color: '#111' }}>
                NEW PLAYABLE VILLAIN UNLOCKED!
              </div>
              <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#183b12' }}>
                {unlockedVillain.name} is now playable in Hangar!
              </div>
            </div>
          </div>
        )}

        {/* Run Stats Grid */}
        <div className="sd-stat-grid">
          <div className="sd-stat-tile" style={{ background: hud.isNewBest ? '#fff3a1' : undefined }}>
            <span className="sd-stat-label">
              SCORE {hud.isNewBest ? '• NEW BEST!' : ''}
            </span>
            <span className="sd-stat-val">{Math.floor(hud.score).toLocaleString('en-US')}</span>
          </div>
          <div className="sd-stat-tile">
            <span className="sd-stat-label">BEST</span>
            <span className="sd-stat-val">{Math.floor(Math.max(hud.bestScore, hud.score)).toLocaleString('en-US')}</span>
          </div>
          <div className="sd-stat-tile">
            <span className="sd-stat-label">MAX COMBO</span>
            <span className="sd-stat-val">{hud.maxCombo}×</span>
          </div>
          <div className="sd-stat-tile">
            <span className="sd-stat-label">DISTANCE</span>
            <span className="sd-stat-val">{Math.floor(hud.distance)}m</span>
          </div>
        </div>

        {/* Rewards Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            padding: '8px 12px',
            background: '#19162e',
            color: '#fff',
            border: '3px solid #111',
            boxShadow: '3px 3px 0 #111',
          }}
        >
          <span className="comic-font" style={{ fontSize: '0.9rem', color: '#ffd926' }}>
            REWARDS:
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: 'var(--font-comic)', fontSize: '1.15rem' }}>
            <VialIcon size={22} />+{Math.max(0, Math.floor(vialsEarned))}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: 'var(--font-comic)', fontSize: '1.15rem', color: '#f7b2ff' }}>
            <Iso8Icon size={18} />+{Math.max(0, Math.floor(iso8Earned))}
          </span>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {hasNextIssue ? (
            <button type="button" className="comic-btn comic-btn-green" onClick={onNextIssue} style={{ gridColumn: 'span 2', fontSize: '1.25rem', padding: '12px' }}>
              <PlayIcon size={18} />
              <span>NEXT ISSUE #{issue.number + 1}</span>
            </button>
          ) : (
            <button type="button" className="comic-btn comic-btn-red" onClick={onRetry} style={{ gridColumn: 'span 2', fontSize: '1.25rem', padding: '12px' }}>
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
            style={{ gridColumn: hasNextIssue ? undefined : 'span 1' }}
          >
            <span>HANGAR</span>
          </button>
          <button
            type="button"
            className="comic-btn comic-btn-dark"
            onClick={onMenu}
            style={{ gridColumn: hasNextIssue ? 'span 2' : 'span 1' }}
          >
            <span>MENU</span>
          </button>
        </div>
      </div>
    </div>
  );
}
