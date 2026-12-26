import { useEffect, useState } from 'react';
import { resetSave, unlockAllSandbox, updateSettings } from '../data/storage';
import {
  getPwaState,
  promptPwaInstall,
  subscribePwa,
  type PwaState,
} from '../pwa/registerPwa';
import type { GameSettings, GraphicsQuality, SaveData } from '../types/game';
import { VolumeIcon } from './ComicIcons';

interface SettingsModalProps {
  save: SaveData;
  onUpdateSave: (save: SaveData) => void;
  onApplySettings: (settings: GameSettings) => void;
  onReplayTutorial?: () => void;
  onClose: () => void;
}

export function SettingsModal({
  save,
  onUpdateSave,
  onApplySettings,
  onReplayTutorial,
  onClose,
}: SettingsModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [pwa, setPwa] = useState<PwaState>(() => getPwaState());
  const s = save.settings;

  useEffect(() => subscribePwa(setPwa), []);

  const patchSettings = (partial: Partial<GameSettings>) => {
    const nextSave = updateSettings(save, partial);
    onUpdateSave(nextSave);
    onApplySettings(nextSave.settings);
  };

  const handleToggleSandbox = () => {
    const nextSave = unlockAllSandbox(save, !save.sandboxUnlockAll);
    onUpdateSave(nextSave);
  };

  const handleConfirmReset = () => {
    const fresh = resetSave();
    onUpdateSave(fresh);
    onApplySettings(fresh.settings);
    setConfirmReset(false);
  };

  const setQuality = (q: GraphicsQuality) => {
    patchSettings({ graphicsQuality: q });
  };

  return (
    <div className="sd-modal-backdrop" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="sd-modal-card sd-settings-card">
        <div className="sd-modal-header">
          <h2 className="sd-modal-title">SETTINGS</h2>
          <button
            type="button"
            className="comic-btn comic-btn-yellow"
            onClick={onClose}
            style={{ padding: '6px 14px', fontSize: '0.95rem' }}
          >
            <span>DONE</span>
          </button>
        </div>

        {/* Sandbox Unlock-All Toggle */}
        <div className="sd-setting-row sd-setting-sandbox">
          <div>
            <div className="sd-setting-title">UNLOCK ALL (SANDBOX MODE)</div>
            <div className="sd-setting-desc" style={{ color: '#1f4a19' }}>
              Instantly unlocks all 6 heroes, all 4 playable villains, and all 8 Story Issues.
            </div>
          </div>
          <button
            type="button"
            className={`comic-btn ${save.sandboxUnlockAll ? 'comic-btn-green' : 'comic-btn-dark'}`}
            onClick={handleToggleSandbox}
            style={{ padding: '7px 14px', fontSize: '0.92rem', flexShrink: 0 }}
          >
            <span>{save.sandboxUnlockAll ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        {/* Master Mute */}
        <div className="sd-setting-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <VolumeIcon size={20} muted={s.muted} />
            <span className="sd-setting-title">AUDIO MASTER</span>
          </div>
          <button
            type="button"
            className={`comic-btn ${s.muted ? 'comic-btn-red' : 'comic-btn-blue'}`}
            onClick={() => patchSettings({ muted: !s.muted })}
            style={{ padding: '6px 14px', fontSize: '0.9rem' }}
          >
            <span>{s.muted ? 'MUTED' : 'ON'}</span>
          </button>
        </div>

        {/* Music Volume */}
        <div className="sd-setting-row">
          <div>
            <div className="sd-setting-title">MUSIC VOLUME</div>
            <div className="sd-setting-desc">{Math.round(s.musicVolume * 100)}%</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.musicVolume}
              aria-label="Music Volume"
              className="sd-slider"
              onChange={(e) => patchSettings({ musicVolume: Number(e.target.value) })}
            />
            <button
              type="button"
              className="comic-pill"
              style={{ cursor: 'pointer', background: s.musicVolume > 0 ? '#ffd926' : '#ccc' }}
              onClick={() => patchSettings({ musicVolume: s.musicVolume > 0 ? 0 : 0.55 })}
            >
              {s.musicVolume > 0 ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* SFX Volume */}
        <div className="sd-setting-row">
          <div>
            <div className="sd-setting-title">SFX VOLUME</div>
            <div className="sd-setting-desc">{Math.round(s.sfxVolume * 100)}%</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.sfxVolume}
              aria-label="SFX Volume"
              className="sd-slider"
              onChange={(e) => patchSettings({ sfxVolume: Number(e.target.value) })}
            />
            <button
              type="button"
              className="comic-pill"
              style={{ cursor: 'pointer', background: s.sfxVolume > 0 ? '#ffd926' : '#ccc' }}
              onClick={() => patchSettings({ sfxVolume: s.sfxVolume > 0 ? 0 : 0.85 })}
            >
              {s.sfxVolume > 0 ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* Graphics Quality */}
        <div className="sd-setting-row">
          <div className="sd-setting-title">GRAPHICS QUALITY</div>
          <div className="sd-setting-btn-group">
            <button
              type="button"
              className={`comic-btn ${s.graphicsQuality === 'high' ? 'comic-btn-yellow' : 'comic-btn-dark'}`}
              style={{ padding: '6px 11px', fontSize: '0.84rem' }}
              onClick={() => setQuality('high')}
            >
              <span>HIGH</span>
            </button>
            <button
              type="button"
              className={`comic-btn ${s.graphicsQuality === 'medium' ? 'comic-btn-yellow' : 'comic-btn-dark'}`}
              style={{ padding: '6px 11px', fontSize: '0.84rem' }}
              onClick={() => setQuality('medium')}
            >
              <span>BALANCED</span>
            </button>
            <button
              type="button"
              className={`comic-btn ${s.graphicsQuality === 'low' ? 'comic-btn-yellow' : 'comic-btn-dark'}`}
              style={{ padding: '6px 11px', fontSize: '0.84rem' }}
              onClick={() => setQuality('low')}
            >
              <span>LITE</span>
            </button>
          </div>
        </div>

        {/* Visual Feel Toggles */}
        <div className="sd-setting-row">
          <div className="sd-setting-title">SCREEN SHAKE &amp; POPUPS</div>
          <div className="sd-setting-btn-group">
            <button
              type="button"
              className={`comic-btn ${s.screenShake ? 'comic-btn-blue' : 'comic-btn-dark'}`}
              style={{ padding: '5px 10px', fontSize: '0.8rem' }}
              onClick={() => patchSettings({ screenShake: !s.screenShake })}
            >
              <span>SHAKE: {s.screenShake ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`comic-btn ${s.comicPopups ? 'comic-btn-blue' : 'comic-btn-dark'}`}
              style={{ padding: '5px 10px', fontSize: '0.8rem' }}
              onClick={() => patchSettings({ comicPopups: !s.comicPopups })}
            >
              <span>POPUPS: {s.comicPopups ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {/* Touch Sensitivity */}
        <div className="sd-setting-row">
          <div>
            <div className="sd-setting-title">SWIPE SENSITIVITY</div>
            <div className="sd-setting-desc">{s.touchSensitivity.toFixed(1)}×</div>
          </div>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={s.touchSensitivity}
            aria-label="Touch Sensitivity"
            className="sd-slider"
            onChange={(e) => patchSettings({ touchSensitivity: Number(e.target.value) })}
          />
        </div>

        {/* Mobile PWA Install Row */}
        <div className="sd-setting-row">
          <div>
            <div className="sd-setting-title">INSTALL AS MOBILE APP (PWA)</div>
            <div className="sd-setting-desc">
              {pwa.isInstalled
                ? 'Running in standalone app mode with offline cache ready.'
                : pwa.canPromptInstall
                  ? 'Add SpiderDash to your home screen for full-screen play.'
                  : 'Android: Chrome menu → Install app • iOS Safari: Share → Add to Home Screen'}
            </div>
          </div>
          {pwa.isInstalled ? (
            <span
              className="comic-pill"
              style={{ background: '#52e838', color: '#111', flexShrink: 0 }}
            >
              INSTALLED
            </span>
          ) : pwa.canPromptInstall ? (
            <button
              type="button"
              className="comic-btn comic-btn-green"
              style={{ padding: '6px 12px', fontSize: '0.84rem', flexShrink: 0 }}
              onClick={() => void promptPwaInstall()}
            >
              <span>INSTALL APP</span>
            </button>
          ) : null}
        </div>

        {/* Replay Tutorial Row */}
        <div className="sd-setting-row" style={{ background: '#e9f4ff' }}>
          <div>
            <div className="sd-setting-title" style={{ color: '#0d3f75' }}>
              REPLAY TUTORIAL
            </div>
            <div className="sd-setting-desc" style={{ color: '#214266' }}>
              Practice lane dodges, jumps, slide-kicks, Purple ISO overdrive, and web-swinging.
            </div>
          </div>
          <button
            type="button"
            className="comic-btn comic-btn-blue"
            style={{ padding: '6px 14px', fontSize: '0.86rem', flexShrink: 0 }}
            disabled={!onReplayTutorial}
            onClick={() => onReplayTutorial?.()}
          >
            <span>PLAY</span>
          </button>
        </div>

        {/* Two-Step Reset Save Confirmation */}
        <div className="sd-setting-row" style={{ background: '#ffecef' }}>
          <div>
            <div className="sd-setting-title" style={{ color: '#a60f20' }}>
              RESET SAVE DATA
            </div>
            <div className="sd-setting-desc" style={{ color: '#6b222c' }}>
              Clears unlocked roster, stars, scores, and currency.
            </div>
          </div>
          {!confirmReset ? (
            <button
              type="button"
              className="comic-btn comic-btn-red"
              style={{ padding: '6px 12px', fontSize: '0.84rem', flexShrink: 0 }}
              onClick={() => setConfirmReset(true)}
            >
              <span>RESET SAVE</span>
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="comic-btn comic-btn-red"
                style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                onClick={handleConfirmReset}
              >
                <span>CONFIRM</span>
              </button>
              <button
                type="button"
                className="comic-btn comic-btn-dark"
                style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                onClick={() => setConfirmReset(false)}
              >
                <span>CANCEL</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
