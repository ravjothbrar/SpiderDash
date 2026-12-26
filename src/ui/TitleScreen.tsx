import { useEffect, useState } from 'react';
import { getCharacterDef } from '../data/characters';
import { getSquadMultiplier, isCharacterUnlocked } from '../data/storage';
import {
  getPwaState,
  promptPwaInstall,
  subscribePwa,
  type PwaState,
} from '../pwa/registerPwa';
import { CHARACTER_IDS, type CharacterId, type SaveData } from '../types/game';
import {
  CharacterEmblem,
  Iso8Icon,
  PlayIcon,
  SpiderEmblem,
  VialIcon,
  VolumeIcon,
} from './ComicIcons';

interface TitleScreenProps {
  save: SaveData;
  activePreviewId: CharacterId;
  onStartStory: () => void;
  onStartUnlimited: () => void;
  onOpenHangar: () => void;
  onOpenSettings: () => void;
  onStartTutorial?: () => void;
  onToggleMute: () => void;
  onCyclePreview: () => void;
}

export function TitleScreen({
  save,
  activePreviewId,
  onStartStory,
  onStartUnlimited,
  onOpenHangar,
  onOpenSettings,
  onStartTutorial,
  onToggleMute,
  onCyclePreview: _onCyclePreview,
}: TitleScreenProps) {
  const [pwa, setPwa] = useState<PwaState>(() => getPwaState());
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => subscribePwa(setPwa), []);

  const showInstallBtn = !pwa.isInstalled && (pwa.canPromptInstall || pwa.isIosManualInstall);

  const handleInstallClick = () => {
    if (pwa.canPromptInstall) {
      void promptPwaInstall();
    } else if (pwa.isIosManualInstall) {
      setShowIosGuide((prev) => !prev);
    }
  };

  const activeId = save.activeSquad[0] ?? activePreviewId;
  const activeChar = getCharacterDef(activeId);
  const charMult = getSquadMultiplier(save);
  const bestOverall = Math.max(
    save.bestEndlessScore,
    ...Object.values(save.bestScores),
    0,
  );
  const unlockedCount = CHARACTER_IDS.filter((id) =>
    isCharacterUnlocked(save, id),
  ).length;

  return (
    <div className="sd-screen-layer sd-title-screen">
      {/* Top Wallet & Utility Bar — leaves center wide open for 3D rotating hero! */}
      <div className="sd-title-top">
        <div className="sd-wallet-group">
          <div className="sd-currency-chip" aria-label={`Vials ${save.vials}`}>
            <VialIcon size={22} />
            <span>{save.vials.toLocaleString('en-US')}</span>
          </div>
          <div className="sd-currency-chip" aria-label={`ISO-8 ${save.iso8}`}>
            <Iso8Icon size={18} />
            <span>{save.iso8}</span>
          </div>
          <div className="sd-currency-chip" style={{ background: '#ffd926' }}>
            <SpiderEmblem size={16} />
            <span>BEST {bestOverall.toLocaleString('en-US')}</span>
          </div>
          {save.sandboxUnlockAll && (
            <div className="sd-sandbox-badge">
              <span>SANDBOX: ALL UNLOCKED</span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="sd-hero-chip"
            onClick={onOpenHangar}
            title="Open Characters Screen"
          >
            <CharacterEmblem id={activeChar.id} size={34} />
            <div style={{ textAlign: 'left', lineHeight: 1.05 }}>
              <div className="comic-font" style={{ fontSize: '0.92rem' }}>{activeChar.name}</div>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#555' }}>
                ×{charMult.toFixed(2)} • CHANGE
              </div>
            </div>
          </button>

          <button
            type="button"
            className="comic-btn comic-btn-dark"
            onClick={onToggleMute}
            aria-label={save.settings.muted ? 'Unmute Audio' : 'Mute Audio'}
            style={{ padding: '10px 12px' }}
          >
            <VolumeIcon size={20} muted={save.settings.muted} />
          </button>
        </div>
      </div>

      {/* Bottom Anchored Brand Logo + Primary Actions — Center stays clean & open */}
      <div className="sd-title-main">
        <div className="sd-title-brand">
          <div className="sd-logo-burst">
            <span className="sd-logo-kicker">MULTIVERSE ISSUE #001–#008</span>
            <h1 className="sd-logo-wordmark" style={{ margin: 0 }}>
              SPIDERDASH
            </h1>
          </div>
          <div className="sd-logo-sub">
            <span>{unlockedCount}/{CHARACTER_IDS.length} PLAYABLE • SWING • SMASH • COUNTER</span>
          </div>
        </div>

        <div className="sd-title-actions">
          <button
            type="button"
            className="comic-btn comic-btn-red comic-btn-primary-wide"
            onClick={onStartStory}
          >
            <PlayIcon size={22} />
            <span>STORY MODE</span>
          </button>
          <button
            type="button"
            className="comic-btn comic-btn-yellow"
            onClick={onStartUnlimited}
          >
            <span>UNLIMITED RUN</span>
          </button>
          <button
            type="button"
            className="comic-btn comic-btn-blue"
            onClick={onOpenHangar}
          >
            <span>CHARACTERS</span>
          </button>
          <button
            type="button"
            className="comic-btn comic-btn-purple"
            style={{ padding: '10px 14px', fontSize: '0.96rem' }}
            onClick={() => onStartTutorial?.()}
          >
            <span>HOW TO PLAY</span>
          </button>
          <button
            type="button"
            className="comic-btn comic-btn-dark"
            style={{ padding: '10px 14px', fontSize: '0.96rem' }}
            onClick={onOpenSettings}
          >
            <span>SETTINGS</span>
          </button>
          {showInstallBtn && (
            <button
              type="button"
              className="comic-btn comic-btn-green"
              style={{ gridColumn: 'span 2', padding: '8px 16px', fontSize: '0.94rem' }}
              onClick={handleInstallClick}
            >
              <span>INSTALL APP</span>
            </button>
          )}
          {showIosGuide && pwa.isIosManualInstall && (
            <div
              role="note"
              aria-label="iOS Install Instructions"
              style={{
                gridColumn: 'span 2',
                background: '#fffdf8',
                color: '#111',
                border: '2.5px solid #111',
                boxShadow: '3px 3px 0 #111',
                padding: '8px 12px',
                fontSize: '0.78rem',
                fontWeight: 800,
                textAlign: 'center',
              }}
            >
              Tap <strong>Share</strong> in Safari, then choose <strong>Add to Home Screen</strong>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
