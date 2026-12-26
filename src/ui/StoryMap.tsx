import { getCharacterDef } from '../data/characters';
import { ISSUES } from '../data/issues';
import { isCharacterUnlocked, isIssueUnlocked } from '../data/storage';
import type { SaveData } from '../types/game';
import {
  BackIcon,
  CharacterEmblem,
  Iso8Icon,
  IssueCoverArt,
  LockIcon,
  PlayIcon,
  SkullIcon,
  StarIcon,
  VialIcon,
} from './ComicIcons';

interface StoryMapProps {
  save: SaveData;
  onBack: () => void;
  onPlayIssue: (issueNumber: number) => void;
}

export function StoryMap({ save, onBack, onPlayIssue }: StoryMapProps) {
  const totalStars = ISSUES.reduce((sum, issue) => sum + (save.issueStars[issue.number] ?? 0), 0);

  return (
    <div className="sd-screen-layer sd-overlay-page sd-halftone-bg">
      <div className="sd-page-header">
        <div className="sd-page-title-group">
          <button type="button" className="comic-btn comic-btn-yellow" onClick={onBack} style={{ padding: '8px 14px' }}>
            <BackIcon size={18} />
            <span>MENU</span>
          </button>
          <h1 className="sd-page-title">STORY ISSUES</h1>
        </div>

        <div className="sd-wallet-group">
          <div className="sd-currency-chip" style={{ background: '#ffd926' }}>
            <StarIcon size={18} filled />
            <span>{totalStars} / {ISSUES.length * 3}</span>
          </div>
          <div className="sd-currency-chip">
            <VialIcon size={20} />
            <span>{save.vials.toLocaleString('en-US')}</span>
          </div>
          <div className="sd-currency-chip">
            <Iso8Icon size={17} />
            <span>{save.iso8}</span>
          </div>
          {save.sandboxUnlockAll && (
            <div className="sd-sandbox-badge">
              <span>SANDBOX</span>
            </div>
          )}
        </div>
      </div>

      <div className="sd-story-scroll">
        <div className="sd-issue-grid">
          {ISSUES.map((issue) => {
            const unlocked = isIssueUnlocked(save, issue.number);
            const stars = save.issueStars[issue.number] ?? 0;
            const best = save.bestScores[issue.number] ?? 0;
            const bossDef = issue.bossId ? getCharacterDef(issue.bossId) : null;
            const bossPlayable = issue.bossId
              ? save.defeatedBosses.includes(issue.bossId) || isCharacterUnlocked(save, issue.bossId)
              : false;

            return (
              <article
                key={issue.id}
                className={`sd-issue-card ${unlocked ? '' : 'is-locked'}`}
              >
                <div className="sd-issue-cover-wrap">
                  <IssueCoverArt issue={issue} />

                  {/* Crisp portrait overlay for boss issues */}
                  {bossDef && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 8,
                        right: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 2,
                      }}
                    >
                      <div
                        style={{
                          background: bossDef.accentColor,
                          borderRadius: '50%',
                          padding: 2,
                          border: '3px solid #111',
                          boxShadow: '2px 2px 0 #111',
                        }}
                      >
                        <CharacterEmblem id={bossDef.id} size={46} />
                      </div>
                    </div>
                  )}

                  {!unlocked && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'rgba(10, 10, 18, 0.62)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        color: '#ffd926',
                      }}
                    >
                      <LockIcon size={34} />
                      <span className="comic-font" style={{ fontSize: '0.95rem' }}>
                        CLEAR ISSUE #{issue.number - 1}
                      </span>
                    </div>
                  )}
                </div>

                <div className="sd-issue-body">
                  <div className="sd-issue-meta-row">
                    <span className="comic-pill" style={{ background: issue.coverPrimary, color: issue.number === 2 ? '#111' : '#fff' }}>
                      ISSUE #{issue.number}
                    </span>
                    <div className="sd-target-stars" aria-label={`${stars} stars`}>
                      {[1, 2, 3].map((n) => (
                        <StarIcon key={n} size={18} filled={stars >= n} />
                      ))}
                    </div>
                  </div>

                  <h2 className="sd-issue-card-title">{issue.title}</h2>
                  <div className="sd-issue-tagline">{issue.tagline}</div>
                  <div className="sd-issue-card-sub">{issue.subtitle} • {issue.targetDistance}m</div>

                  {bossDef && (
                    <div className={`sd-boss-chip ${bossPlayable ? 'is-playable' : ''}`}>
                      <SkullIcon size={14} />
                      <span>
                        {bossPlayable
                          ? `VILLAIN PLAYABLE: ${bossDef.shortName.toUpperCase()}!`
                          : `BOSS: ${bossDef.name.toUpperCase()}`}
                      </span>
                    </div>
                  )}

                  <div className="sd-issue-stars-row">
                    <div className="sd-issue-thresholds">
                      <span>1★ {(issue.starThresholds[0] / 1000).toFixed(1)}k</span>
                      <span>2★ {(issue.starThresholds[1] / 1000).toFixed(1)}k</span>
                      <span>3★ {(issue.starThresholds[2] / 1000).toFixed(1)}k</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: 6 }}>
                    <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#3b374d' }}>
                      {best > 0 ? `BEST: ${best.toLocaleString('en-US')}` : `+${issue.rewards.vials} VIALS • +${issue.rewards.iso8} ISO-8`}
                    </span>
                    <button
                      type="button"
                      className={`comic-btn ${unlocked ? 'comic-btn-red' : 'comic-btn-dark'}`}
                      disabled={!unlocked}
                      onClick={() => onPlayIssue(issue.number)}
                      style={{ padding: '7px 14px', fontSize: '0.95rem' }}
                    >
                      <PlayIcon size={14} />
                      <span>{unlocked ? (stars > 0 ? 'REPLAY' : 'PLAY') : 'LOCKED'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
