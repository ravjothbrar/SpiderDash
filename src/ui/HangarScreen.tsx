import { useEffect, useRef, useState } from 'react';
import {
  getCharacterDef,
  getCharacterUpgradeCost,
  HERO_IDS,
  VILLAIN_IDS,
} from '../data/characters';
import {
  getCharacterLevel,
  getCharacterMultiplier,
  getSquadMultiplier,
  isCharacterUnlocked,
  MAX_SQUAD_SIZE,
  setSquad,
  unlockHero,
  upgradeCharacter,
} from '../data/storage';
import type { CharacterId, SaveData } from '../types/game';
import {
  BackIcon,
  BoltIcon,
  CharacterEmblem,
  Iso8Icon,
  LockIcon,
  PlayIcon,
  RotateIcon,
  SkullIcon,
  VialIcon,
} from './ComicIcons';
import {
  HangarViewport,
  type HangarViewportStatus,
  type PreviewAnimCategory,
} from './HangarViewport';

interface HangarScreenProps {
  save: SaveData;
  onUpdateSave: (save: SaveData) => void;
  onBack: () => void;
  onOpenSettings: () => void;
  onPlayNow: () => void;
}

const ANIM_TABS: Array<{ id: PreviewAnimCategory; label: string; villainOnly?: boolean }> = [
  { id: 'idle', label: 'IDLE' },
  { id: 'sprint', label: 'SPRINT' },
  { id: 'jump', label: 'JUMP / FLIP' },
  { id: 'swing', label: 'SWING / FLY' },
  { id: 'attack', label: 'ATTACK' },
  { id: 'boss', label: 'BOSS', villainOnly: true },
];

export function HangarScreen({
  save,
  onUpdateSave,
  onBack,
  onOpenSettings,
  onPlayNow,
}: HangarScreenProps) {
  const [rosterTab, setRosterTab] = useState<'hero' | 'villain'>('hero');
  const [selectedId, setSelectedId] = useState<CharacterId>(save.activeSquad[0] ?? 'miles_morales');
  const [animTab, setAnimTab] = useState<PreviewAnimCategory>('idle');
  const [autoRotate, setAutoRotate] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [burstKey, setBurstKey] = useState(0);
  const [stageStatus, setStageStatus] = useState<HangarViewportStatus>({
    loading: true,
    hasModel: false,
    isPlaceholder: false,
    activeClip: null,
    availableClips: [],
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HangarViewport | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const viewport = new HangarViewport(canvas, (status) => {
      setStageStatus(status);
    });
    viewportRef.current = viewport;
    return () => {
      viewport.dispose();
      viewportRef.current = null;
    };
  }, []);

  useEffect(() => {
    viewportRef.current?.loadCharacter(selectedId, animTab);
  }, [selectedId]);

  useEffect(() => {
    viewportRef.current?.playCategory(animTab);
  }, [animTab]);

  useEffect(() => {
    viewportRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  const showNotice = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  const selectedDef = getCharacterDef(selectedId);
  const selectedUnlocked = isCharacterUnlocked(save, selectedId);
  const selectedLevel = getCharacterLevel(save, selectedId);
  const selectedMult = getCharacterMultiplier(save, selectedId);
  const upgradeCost = getCharacterUpgradeCost(selectedId, selectedLevel);
  const inSquadIndex = save.activeSquad.indexOf(selectedId);
  const squadMult = getSquadMultiplier(save);
  const synergyBonus = save.activeSquad.length >= 3 ? 0.35 : save.activeSquad.length === 2 ? 0.15 : 0;

  const rosterIds = rosterTab === 'hero' ? HERO_IDS : VILLAIN_IDS;

  const handleSelectCharacter = (id: CharacterId) => {
    setSelectedId(id);
    const def = getCharacterDef(id);
    if (def.team === 'hero' && animTab === 'boss') {
      setAnimTab('idle');
    }
  };

  const handleUnlock = () => {
    const res = unlockHero(save, selectedId);
    if (!res.ok) {
      showNotice(res.reason ?? 'Locked');
      return;
    }
    onUpdateSave(res.save);
    setBurstKey((k) => k + 1);
    showNotice(`${selectedDef.shortName.toUpperCase()} UNLOCKED!`);
  };

  const handleUpgrade = () => {
    const res = upgradeCharacter(save, selectedId);
    if (!res.ok) {
      showNotice(res.reason ?? 'Cannot upgrade');
      return;
    }
    onUpdateSave(res.save);
    setBurstKey((k) => k + 1);
    showNotice(`LEVEL ${selectedLevel + 1}!`);
  };

  const handleToggleSquad = () => {
    if (!selectedUnlocked) {
      return;
    }
    if (inSquadIndex >= 0) {
      if (save.activeSquad.length === 1) {
        showNotice('Keep at least 1 squad member!');
        return;
      }
      onUpdateSave(setSquad(save, save.activeSquad.filter((id) => id !== selectedId)));
      showNotice(`Removed ${selectedDef.shortName} from squad.`);
    } else if (save.activeSquad.length < MAX_SQUAD_SIZE) {
      onUpdateSave(setSquad(save, [...save.activeSquad, selectedId]));
      showNotice(`${selectedDef.shortName} joined squad!`);
    } else {
      // Replace slot 3 cleanly so players can quickly swap
      const nextSquad = [...save.activeSquad.slice(0, 2), selectedId];
      onUpdateSave(setSquad(save, nextSquad));
      showNotice(`${selectedDef.shortName} assigned to Slot 3!`);
    }
  };

  const handleMakeLead = () => {
    if (!selectedUnlocked) {
      return;
    }
    const rest = save.activeSquad.filter((id) => id !== selectedId);
    onUpdateSave(setSquad(save, [selectedId, ...rest]));
    showNotice(`${selectedDef.shortName} is now LEAD!`);
  };

  const perkValue = (selectedDef.perk.value + (selectedLevel - 1) * selectedDef.perk.perLevel).toFixed(2);
  const visibleAnimTabs = ANIM_TABS.filter((tab) => !tab.villainOnly || selectedDef.team === 'villain');

  return (
    <div className="sd-screen-layer sd-overlay-page sd-halftone-bg">
      {/* Header Bar */}
      <div className="sd-page-header">
        <div className="sd-page-title-group">
          <button type="button" className="comic-btn comic-btn-yellow" onClick={onBack} style={{ padding: '8px 14px' }}>
            <BackIcon size={18} />
            <span>MENU</span>
          </button>
          <h1 className="sd-page-title">ROSTER &amp; HANGAR</h1>
        </div>

        <div className="sd-wallet-group">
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
          <button type="button" className="comic-btn comic-btn-green" onClick={onPlayNow} style={{ padding: '8px 14px', fontSize: '0.98rem' }}>
            <PlayIcon size={16} />
            <span>RUN</span>
          </button>
        </div>
      </div>

      {/* Main Split Stage & Roster */}
      <div className="sd-hangar-layout">
        {/* Left: Interactive 3D Character Showcase */}
        <section className="sd-hangar-stage-col">
          <div className="sd-hangar-stage">
            <canvas ref={canvasRef} className="sd-hangar-canvas" aria-label={`3D Showcase of ${selectedDef.name}`} />

            <div className="sd-stage-overlay-top">
              <div className="sd-stage-hero-tag">
                <div style={{ fontSize: '0.68rem', fontWeight: 900, color: selectedDef.team === 'villain' ? '#a60f20' : '#0066cc' }}>
                  {selectedDef.comicTag} • {selectedDef.traversalStyle.replace('_', ' ').toUpperCase()}
                </div>
                <div className="comic-font" style={{ fontSize: '1.35rem', lineHeight: 1.02 }}>
                  {selectedDef.name}
                </div>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#4c4761' }}>
                  {selectedDef.title}
                </div>
              </div>

              <div className="sd-stage-controls">
                <button
                  type="button"
                  className={`comic-btn comic-btn-straight ${autoRotate ? 'comic-btn-yellow' : 'comic-btn-dark'}`}
                  style={{ padding: '6px 10px', fontSize: '0.78rem' }}
                  onClick={() => setAutoRotate((v) => !v)}
                >
                  <span>{autoRotate ? 'SPIN ON' : 'SPIN OFF'}</span>
                </button>
                <button
                  type="button"
                  className="comic-btn comic-btn-straight"
                  style={{ padding: '6px 9px', fontSize: '0.78rem' }}
                  onClick={() => viewportRef.current?.resetView()}
                  title="Reset Camera View"
                >
                  <RotateIcon size={15} />
                </button>
              </div>
            </div>

            <div className="sd-stage-status">
              {stageStatus.loading
                ? 'LOADING 3D MODEL...'
                : stageStatus.message
                  ? stageStatus.message
                  : `CLIP: ${(stageStatus.activeClip ?? animTab).toUpperCase()} • DRAG TO ORBIT • SCROLL TO ZOOM`}
            </div>
          </div>

          {/* Animation Preview Pills */}
          <div className="sd-anim-pills" role="tablist" aria-label="Animation previews">
            {visibleAnimTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={animTab === tab.id}
                className={`sd-anim-pill ${animTab === tab.id ? 'is-active' : ''}`}
                onClick={() => setAnimTab(tab.id)}
              >
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Right: Roster Tabs, Cards, Inspector / Unlock / Upgrade */}
        <section className="sd-hangar-roster-col">
          <div className="sd-roster-tabs">
            <button
              type="button"
              className={`comic-btn ${rosterTab === 'hero' ? 'comic-btn-yellow' : 'comic-btn-dark'}`}
              onClick={() => setRosterTab('hero')}
              style={{ padding: '9px 10px', fontSize: '1rem' }}
            >
              <span>HEROES ({HERO_IDS.length})</span>
            </button>
            <button
              type="button"
              className={`comic-btn ${rosterTab === 'villain' ? 'comic-btn-purple' : 'comic-btn-dark'}`}
              onClick={() => setRosterTab('villain')}
              style={{ padding: '9px 10px', fontSize: '1rem' }}
            >
              <SkullIcon size={16} />
              <span>VILLAINS ({VILLAIN_IDS.length})</span>
            </button>
          </div>

          <div className="sd-roster-grid">
            {rosterIds.map((id) => {
              const def = getCharacterDef(id);
              const unlocked = isCharacterUnlocked(save, id);
              const lv = getCharacterLevel(save, id);
              const mult = getCharacterMultiplier(save, id);
              const squadIdx = save.activeSquad.indexOf(id);

              return (
                <button
                  key={id}
                  type="button"
                  className={[
                    'sd-char-card',
                    selectedId === id ? 'is-selected' : '',
                    unlocked ? '' : 'is-locked',
                  ].join(' ')}
                  onClick={() => handleSelectCharacter(id)}
                >
                  {squadIdx >= 0 && (
                    <span className="sd-char-card-slot">
                      {squadIdx === 0 ? 'LEAD' : `#${squadIdx + 1}`}
                    </span>
                  )}
                  <span className="sd-char-card-lv">
                    {unlocked ? `LV.${lv}` : <LockIcon size={11} />}
                  </span>
                  <CharacterEmblem id={id} size={46} />
                  <div className="comic-font" style={{ fontSize: '0.86rem', lineHeight: 1.05 }}>
                    {def.shortName}
                  </div>
                  <div style={{ fontSize: '0.7rem', fontWeight: 900, color: '#a60f20' }}>
                    ×{mult.toFixed(2)}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Character Inspector & Upgrade Panel */}
          <div key={burstKey} className={`sd-inspector-card ${burstKey > 0 ? 'is-upgrade-burst' : ''}`}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <CharacterEmblem id={selectedId} size={50} />
                <div>
                  <div className="comic-font" style={{ fontSize: '1.35rem', lineHeight: 1 }}>
                    {selectedDef.name}
                  </div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#4b4661' }}>
                    LV.{selectedLevel} / {selectedDef.maxLevel} • MULTIPLIER ×{selectedMult.toFixed(2)}
                  </div>
                </div>
              </div>
              {feedback && (
                <span className="comic-pill" style={{ background: '#ffd926' }}>
                  {feedback}
                </span>
              )}
            </div>

            <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.35, color: '#2b283b' }}>
              {selectedDef.bio}
            </p>

            <div className="sd-perk-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <BoltIcon size={15} />
                <span className="comic-font" style={{ fontSize: '0.92rem' }}>
                  PERK: {selectedDef.perk.label} (+{perkValue})
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: '#2e3a57', fontWeight: 600 }}>
                {selectedDef.perk.description}
              </div>
            </div>

            {/* Action Buttons: Unlock vs Upgrade / Squad */}
            {!selectedUnlocked ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {selectedDef.unlock.method === 'vials' && selectedDef.unlock.vialCost !== undefined ? (
                  <button
                    type="button"
                    className="comic-btn comic-btn-yellow"
                    onClick={handleUnlock}
                    disabled={save.vials < selectedDef.unlock.vialCost}
                  >
                    <VialIcon size={18} />
                    <span>UNLOCK FOR {selectedDef.unlock.vialCost} VIALS</span>
                  </button>
                ) : (
                  <>
                    <div className="comic-pill" style={{ background: '#ffe4ea', color: '#a60f20', justifyContent: 'center', padding: '7px 10px' }}>
                      <LockIcon size={15} />
                      <span>{selectedDef.unlock.hint}</span>
                    </div>
                    <button
                      type="button"
                      className="comic-btn comic-btn-green"
                      onClick={onOpenSettings}
                      style={{ fontSize: '0.9rem', padding: '8px 14px' }}
                    >
                      <span>OPEN SETTINGS → SANDBOX UNLOCK-ALL</span>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {selectedLevel < selectedDef.maxLevel ? (
                  <button
                    type="button"
                    className="comic-btn comic-btn-yellow"
                    onClick={handleUpgrade}
                    disabled={save.vials < upgradeCost.vials || save.iso8 < upgradeCost.iso8}
                    style={{ flex: '1 1 190px', fontSize: '0.96rem', padding: '9px 12px' }}
                  >
                    <span>UPGRADE LV.{selectedLevel + 1}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <VialIcon size={16} />
                      {upgradeCost.vials}
                      {upgradeCost.iso8 > 0 && (
                        <>
                          <Iso8Icon size={15} />
                          {upgradeCost.iso8}
                        </>
                      )}
                    </span>
                  </button>
                ) : (
                  <div className="comic-pill" style={{ background: '#52e838', padding: '8px 12px', fontSize: '0.9rem' }}>
                    MAX LEVEL 10!
                  </div>
                )}

                <button
                  type="button"
                  className={`comic-btn ${inSquadIndex >= 0 ? 'comic-btn-dark' : 'comic-btn-blue'}`}
                  onClick={handleToggleSquad}
                  style={{ padding: '9px 12px', fontSize: '0.92rem' }}
                >
                  <span>{inSquadIndex >= 0 ? 'REMOVE SQUAD' : save.activeSquad.length >= 3 ? 'SWAP SLOT 3' : 'ADD TO SQUAD'}</span>
                </button>

                {inSquadIndex !== 0 && (
                  <button
                    type="button"
                    className="comic-btn comic-btn-red"
                    onClick={handleMakeLead}
                    style={{ padding: '9px 12px', fontSize: '0.92rem' }}
                  >
                    <span>SET LEAD</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom 3-Spider Squad Strip */}
      <footer className="sd-squad-strip">
        <div className="sd-squad-slots">
          {[0, 1, 2].map((slotIdx) => {
            const memberId = save.activeSquad[slotIdx];
            if (!memberId) {
              return (
                <div key={slotIdx} className="sd-squad-slot-card is-empty">
                  <span className="comic-font" style={{ fontSize: '0.86rem' }}>
                    SLOT #{slotIdx + 1} • EMPTY
                  </span>
                </div>
              );
            }
            const def = getCharacterDef(memberId);
            const mult = getCharacterMultiplier(save, memberId);
            return (
              <button
                key={memberId}
                type="button"
                className="sd-squad-slot-card"
                onClick={() => {
                  setRosterTab(def.team);
                  setSelectedId(memberId);
                }}
                style={{ borderColor: slotIdx === 0 ? '#ffd926' : '#111' }}
              >
                <CharacterEmblem id={memberId} size={36} />
                <div style={{ textAlign: 'left', lineHeight: 1.08 }}>
                  <div className="comic-font" style={{ fontSize: '0.85rem' }}>
                    {slotIdx === 0 ? 'LEAD • ' : `#${slotIdx + 1} • `}{def.shortName}
                  </div>
                  <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#4f4a66' }}>
                    {def.perk.label} • ×{mult.toFixed(2)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="sd-squad-mult-box">
          <div style={{ textAlign: 'right' }}>
            <div className="comic-font" style={{ fontSize: '0.78rem', color: '#ffd926' }}>
              SQUAD MULTIPLIER {synergyBonus > 0 ? `(SYNERGY +${synergyBonus.toFixed(2)})` : ''}
            </div>
            <div className="comic-stroke-text" style={{ fontSize: '1.75rem', color: '#ffffff', lineHeight: 1 }}>
              ×{squadMult.toFixed(2)}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
