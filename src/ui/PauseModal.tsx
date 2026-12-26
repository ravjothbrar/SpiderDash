import { PlayIcon, RotateIcon } from './ComicIcons';

interface PauseModalProps {
  issueTitle: string;
  issueNumber: number;
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onQuitToMenu: () => void;
}

export function PauseModal({
  issueTitle,
  issueNumber,
  onResume,
  onRestart,
  onOpenSettings,
  onQuitToMenu,
}: PauseModalProps) {
  return (
    <div className="sd-modal-backdrop" role="dialog" aria-modal="true" aria-label="Game Paused">
      <div className="sd-modal-card" style={{ width: 'min(420px, 100%)' }}>
        <div className="sd-modal-header">
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 900, color: '#555068' }}>
              {issueNumber > 0 ? `ISSUE #${issueNumber} • ${issueTitle.toUpperCase()}` : 'UNLIMITED RUN'}
            </div>
            <h2 className="sd-modal-title">PAUSED</h2>
          </div>
          <span className="comic-pill" style={{ background: '#ffd926' }}>
            HOLD
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button type="button" className="comic-btn comic-btn-green" onClick={onResume} style={{ fontSize: '1.25rem', padding: '12px' }}>
            <PlayIcon size={18} />
            <span>RESUME</span>
          </button>
          <button type="button" className="comic-btn comic-btn-yellow" onClick={onRestart}>
            <RotateIcon size={17} />
            <span>RESTART</span>
          </button>
          <button type="button" className="comic-btn comic-btn-blue" onClick={onOpenSettings}>
            <span>SETTINGS</span>
          </button>
          <button type="button" className="comic-btn comic-btn-dark" onClick={onQuitToMenu}>
            <span>QUIT TO MENU</span>
          </button>
        </div>

        <div>
          <div className="sd-setting-title" style={{ fontSize: '0.84rem', marginBottom: 6, color: '#3b374d' }}>
            QUICK CONTROLS
          </div>
          <div className="sd-legend-grid">
            <span>A / D / ← → : Lane</span>
            <span>Swipe L / R : Lane</span>
            <span>W / ↑ / Space : Jump</span>
            <span>Swipe Up : Jump</span>
            <span>S / ↓ : Slide / Drop</span>
            <span>F / Tap : Attack / Counter</span>
            <span>Hold Space : Web-Swing</span>
            <span>P / Esc : Pause</span>
          </div>
        </div>
      </div>
    </div>
  );
}
