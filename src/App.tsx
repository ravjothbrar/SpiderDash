import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { getCharacterTheme } from './data/characterThemes';
import { getIssueDef } from './data/issues';
import { isCharacterUnlocked, loadSave, updateSettings } from './data/storage';
import { CHARACTER_IDS, type CharacterId, type GameSettings, type HudSnapshot, type InputAction, type SaveData } from './types/game';
import {
  createInitialHudSnapshot,
  createStandaloneGameHost,
  type GameHostAdapter,
  getRegisteredGameHost,
  subscribeGameHost,
} from './ui/GameHost';
import { SpiderEmblem } from './ui/ComicIcons';
import { HangarScreen } from './ui/HangarScreen';
import { HudOverlay } from './ui/HudOverlay';
import { PauseModal } from './ui/PauseModal';
import { RunSummaryModal } from './ui/RunSummaryModal';
import { SettingsModal } from './ui/SettingsModal';
import { StoryMap } from './ui/StoryMap';
import { TitleScreen } from './ui/TitleScreen';
import { TutorialOverlay } from './ui/TutorialOverlay';

interface ErrorBoundaryState {
  error: Error | null;
}

class SpiderDashErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('SpiderDash UI error boundary caught:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="sd-error-box">
          <div className="sd-modal-card" style={{ textAlign: 'center' }}>
            <h1 className="sd-modal-title">MULTIVERSE GLITCH!</h1>
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#333' }}>
              {this.state.error.message || 'An unexpected rendering error occurred.'}
            </p>
            <button
              type="button"
              className="comic-btn comic-btn-red"
              onClick={() => window.location.reload()}
            >
              <span>RELOAD SPIDERDASH</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type MenuView = 'menu' | 'story_map' | 'hangar';

const GAMEPLAY_SCREENS = new Set<HudSnapshot['screen']>([
  'playing',
  'boss_intro',
  'boss_flurry',
  'tag_in',
  'paused',
  'victory',
  'gameover',
]);

export interface AppProps {
  /** Optional explicit game host; falls back to `registerGameHost()` or standalone preview host. */
  host?: GameHostAdapter;
}

export function App({ host: hostProp }: AppProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const standaloneRef = useRef<GameHostAdapter | null>(null);
  const [registeredHost, setRegisteredHost] = useState<GameHostAdapter | null>(() =>
    getRegisteredGameHost(),
  );

  // Track run-start snapshots so RunSummaryModal accurately reports earned deltas & new boss unlocks
  const runStartRef = useRef<{
    vials: number;
    iso8: number;
    defeatedBosses: Set<CharacterId>;
    issueNumber: number;
  } | null>(null);

  useEffect(() => subscribeGameHost((next) => setRegisteredHost(next)), []);

  const activeHost: GameHostAdapter = (() => {
    if (hostProp) {
      return hostProp;
    }
    if (registeredHost) {
      return registeredHost;
    }
    if (!standaloneRef.current) {
      standaloneRef.current = createStandaloneGameHost();
    }
    return standaloneRef.current;
  })();

  useEffect(() => {
    return () => {
      standaloneRef.current?.dispose();
      standaloneRef.current = null;
    };
  }, []);

  const [save, setSave] = useState<SaveData>(() => {
    try {
      return activeHost.getSave();
    } catch {
      return loadSave();
    }
  });
  const [hud, setHud] = useState<HudSnapshot>(() => createInitialHudSnapshot(save));
  const [curtainFallbackReady, setCurtainFallbackReady] = useState(false);
  const [menuView, setMenuView] = useState<MenuView>('menu');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [titlePreviewId, setTitlePreviewId] = useState<CharacterId>(
    save.activeSquad[0] ?? 'miles_morales',
  );
  const [runSummaryMeta, setRunSummaryMeta] = useState<{
    vialsEarned: number;
    iso8Earned: number;
    newlyUnlockedBossId: CharacterId | null;
  }>({ vialsEarned: 0, iso8Earned: 0, newlyUnlockedBossId: null });

  const prevScreenRef = useRef<HudSnapshot['screen']>(hud.screen);

  // Fallback timeout so the comic loading curtain never hangs in standalone/test hosts
  useEffect(() => {
    if (hud.heroReady) {
      return;
    }
    const timer = window.setTimeout(() => {
      setCurtainFallbackReady(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [hud.heroReady]);

  // Bind persistent canvas & HUD subscription whenever activeHost swaps
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      activeHost.attachCanvas(canvas);
    }
    setSave(activeHost.getSave());
    activeHost.applySettings(activeHost.getSave().settings);

    const unsubscribe = activeHost.onHudUpdate((nextHud) => {
      setHud(nextHud);
      const prev = prevScreenRef.current;
      prevScreenRef.current = nextHud.screen;

      if (nextHud.screen === 'playing' && !GAMEPLAY_SCREENS.has(prev)) {
        const s = activeHost.getSave();
        runStartRef.current = {
          vials: s.vials,
          iso8: s.iso8,
          defeatedBosses: new Set(s.defeatedBosses),
          issueNumber: nextHud.issueNumber,
        };
      }

      if (
        (nextHud.screen === 'victory' || nextHud.screen === 'gameover') &&
        prev !== 'victory' &&
        prev !== 'gameover'
      ) {
        const s = activeHost.getSave();
        setSave(s);
        const start = runStartRef.current;
        const deltaVials = start ? Math.max(nextHud.vials, s.vials - start.vials) : nextHud.vials;
        const deltaIso8 = start ? Math.max(nextHud.iso8, s.iso8 - start.iso8) : nextHud.iso8;
        let newlyUnlocked: CharacterId | null = null;
        if (nextHud.screen === 'victory' && start) {
          for (const bossId of s.defeatedBosses) {
            if (!start.defeatedBosses.has(bossId)) {
              newlyUnlocked = bossId;
              break;
            }
          }
          if (!newlyUnlocked && nextHud.boss?.isDefeated && !start.defeatedBosses.has(nextHud.boss.characterId)) {
            newlyUnlocked = nextHud.boss.characterId;
          }
        }
        setRunSummaryMeta({
          vialsEarned: deltaVials,
          iso8Earned: deltaIso8,
          newlyUnlockedBossId: newlyUnlocked,
        });
      }

      if (nextHud.screen === 'menu' && GAMEPLAY_SCREENS.has(prev)) {
        setSave(activeHost.getSave());
      }
    });

    return () => {
      unsubscribe();
      activeHost.detachCanvas();
    };
  }, [activeHost]);

  // Allow Escape to close SettingsModal cleanly without disrupting paused state
  useEffect(() => {
    if (!settingsOpen) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [settingsOpen]);

  const handleUpdateSave = useCallback(
    (nextSave: SaveData) => {
      setSave(nextSave);
      activeHost.updateSave(nextSave);
      const nextLead = nextSave.activeSquad[0] ?? 'miles_morales';
      setTitlePreviewId(nextLead);
      activeHost.previewCharacterOnTitle(nextLead);
    },
    [activeHost],
  );

  const handleApplySettings = useCallback(
    (settings: GameSettings) => {
      activeHost.applySettings(settings);
    },
    [activeHost],
  );

  const handleToggleMute = useCallback(() => {
    const nextSave = updateSettings(save, { muted: !save.settings.muted });
    handleUpdateSave(nextSave);
    handleApplySettings(nextSave.settings);
  }, [save, handleUpdateSave, handleApplySettings]);

  const handleCycleTitlePreview = useCallback(() => {
    const unlocked = CHARACTER_IDS.filter((id) => isCharacterUnlocked(save, id));
    const pool = unlocked.length > 0 ? unlocked : (['miles_morales'] as CharacterId[]);
    const idx = pool.indexOf(titlePreviewId);
    const next = pool[(idx + 1) % pool.length];
    setTitlePreviewId(next);
    activeHost.previewCharacterOnTitle(next);
  }, [save, titlePreviewId, activeHost]);

  const recordRunStart = useCallback(
    (issueNumber: number) => {
      const s = activeHost.getSave();
      runStartRef.current = {
        vials: s.vials,
        iso8: s.iso8,
        defeatedBosses: new Set(s.defeatedBosses),
        issueNumber,
      };
    },
    [activeHost],
  );

  const handleStartIssue = useCallback(
    (issueNumber: number) => {
      recordRunStart(issueNumber);
      setMenuView('menu');
      setSettingsOpen(false);
      activeHost.startStoryIssue(issueNumber);
    },
    [activeHost, recordRunStart],
  );

  const handleStartUnlimited = useCallback(() => {
    recordRunStart(0);
    setMenuView('menu');
    setSettingsOpen(false);
    activeHost.startUnlimited();
  }, [activeHost, recordRunStart]);

  const handleStartTutorial = useCallback(() => {
    recordRunStart(1);
    setMenuView('menu');
    setSettingsOpen(false);
    if (activeHost.startTutorial) {
      activeHost.startTutorial();
    } else {
      activeHost.startStoryIssue(1);
    }
  }, [activeHost, recordRunStart]);

  const handleSkipTutorial = useCallback(() => {
    if (activeHost.skipTutorial) {
      activeHost.skipTutorial();
      setSave(activeHost.getSave());
    } else {
      const nextSave: SaveData = {
        ...activeHost.getSave(),
        tutorialCompleted: true,
        updatedAt: Date.now(),
      };
      handleUpdateSave(nextSave);
    }
  }, [activeHost, handleUpdateSave]);

  const handleQuitToMenu = useCallback(() => {
    setSettingsOpen(false);
    setMenuView('menu');
    activeHost.quitToMenu();
    setSave(activeHost.getSave());
  }, [activeHost]);

  const handleOpenHangarFromSummary = useCallback(() => {
    setSettingsOpen(false);
    activeHost.quitToMenu();
    setSave(activeHost.getSave());
    setMenuView('hangar');
  }, [activeHost]);

  const handleRetry = useCallback(() => {
    if (hud.issueNumber > 0) {
      handleStartIssue(hud.issueNumber);
    } else {
      handleStartUnlimited();
    }
  }, [hud.issueNumber, handleStartIssue, handleStartUnlimited]);

  const handleNextIssue = useCallback(() => {
    const nextNum = Math.min(8, hud.issueNumber + 1);
    handleStartIssue(nextNum);
  }, [hud.issueNumber, handleStartIssue]);

  const handleAction = useCallback(
    (action: InputAction) => {
      activeHost.triggerAction(action);
    },
    [activeHost],
  );

  const handleSwingHold = useCallback(
    (active: boolean) => {
      activeHost.setSwingHold(active);
    },
    [activeHost],
  );

  // Determine which top-level screen is active
  const inEngineRun = GAMEPLAY_SCREENS.has(hud.screen);
  const effectiveMenuView: MenuView =
    hud.screen === 'story_map' ? 'story_map' : hud.screen === 'hangar' ? 'hangar' : menuView;

  useEffect(() => {
    if (!inEngineRun) {
      activeHost.setMenuView?.(effectiveMenuView);
    }
  }, [activeHost, inEngineRun, effectiveMenuView]);

  const issueTitle = hud.issueNumber > 0 ? getIssueDef(hud.issueNumber).title : 'Unlimited Run';
  const curtainHidden = Boolean(hud.heroReady) || curtainFallbackReady;
  const showTutorial =
    inEngineRun &&
    hud.screen !== 'paused' &&
    hud.screen !== 'victory' &&
    hud.screen !== 'gameover' &&
    Boolean(hud.tutorialStep);

  const activeTheme = inEngineRun ? getCharacterTheme(hud.activeCharacterId) : null;

  return (
    <SpiderDashErrorBoundary>
      <main className="sd-app">
        {/* Persistent full-bleed WebGL canvas mounted across every screen */}
        <canvas
          ref={canvasRef}
          className="sd-canvas"
          aria-label="SpiderDash 3D Game Canvas"
          style={
            activeTheme && activeTheme.canvasFilter !== 'none'
              ? { filter: activeTheme.canvasFilter }
              : undefined
          }
        />

        {/* Per-character Easter egg visual atmosphere overlay (active during gameplay runs only) */}
        {activeTheme?.overlayClass && (
          <div className={`sd-theme-overlay ${activeTheme.overlayClass}`} aria-hidden="true" />
        )}
        {activeTheme?.hudTag && inEngineRun && hud.screen === 'playing' && (
          <div
            className="sd-theme-tag"
            style={{ '--theme-accent': activeTheme.accentHex ?? '#38f6ff' } as React.CSSProperties}
            aria-hidden="true"
          >
            {activeTheme.hudTag}
          </div>
        )}

        {/* Menu / Story Pipe Board / Hangar */}
        {!inEngineRun && effectiveMenuView === 'menu' && (
          <TitleScreen
            save={save}
            activePreviewId={titlePreviewId}
            onStartStory={() => setMenuView('story_map')}
            onStartUnlimited={handleStartUnlimited}
            onOpenHangar={() => setMenuView('hangar')}
            onOpenSettings={() => setSettingsOpen(true)}
            onStartTutorial={handleStartTutorial}
            onToggleMute={handleToggleMute}
            onCyclePreview={handleCycleTitlePreview}
          />
        )}

        {!inEngineRun && effectiveMenuView === 'story_map' && (
          <StoryMap
            save={save}
            onBack={() => setMenuView('menu')}
            onPlayIssue={handleStartIssue}
          />
        )}

        {!inEngineRun && effectiveMenuView === 'hangar' && (
          <HangarScreen
            save={save}
            onUpdateSave={handleUpdateSave}
            onBack={() => setMenuView('menu')}
            onOpenSettings={() => setSettingsOpen(true)}
            onPlayNow={handleStartUnlimited}
          />
        )}

        {/* Active Gameplay HUD (kept visible underneath Pause / Summary for comic continuity) */}
        {inEngineRun && (
          <HudOverlay
            hud={hud}
            showPopups={save.settings.comicPopups}
            onPause={() => activeHost.pause()}
            onAction={handleAction}
            onSwingHold={handleSwingHold}
          />
        )}

        {/* Non-blocking Interactive First-Run Tutorial Overlay */}
        {showTutorial && hud.tutorialStep && (
          <TutorialOverlay step={hud.tutorialStep} onSkip={handleSkipTutorial} />
        )}

        {/* Pause Modal */}
        {hud.screen === 'paused' && !settingsOpen && (
          <PauseModal
            issueTitle={issueTitle}
            issueNumber={hud.issueNumber}
            onResume={() => activeHost.resume()}
            onRestart={handleRetry}
            onOpenSettings={() => setSettingsOpen(true)}
            onQuitToMenu={handleQuitToMenu}
          />
        )}

        {/* Run Summary Modal (Victory / Game Over) */}
        {(hud.screen === 'victory' || hud.screen === 'gameover') && !settingsOpen && (
          <RunSummaryModal
            hud={hud}
            vialsEarned={runSummaryMeta.vialsEarned}
            iso8Earned={runSummaryMeta.iso8Earned}
            newlyUnlockedBossId={runSummaryMeta.newlyUnlockedBossId}
            onRetry={handleRetry}
            onNextIssue={handleNextIssue}
            onOpenHangar={handleOpenHangarFromSummary}
            onMenu={handleQuitToMenu}
          />
        )}

        {/* Settings Modal (accessible from Title, Hangar, Pause) */}
        {settingsOpen && (
          <SettingsModal
            save={save}
            onUpdateSave={handleUpdateSave}
            onApplySettings={handleApplySettings}
            onReplayTutorial={handleStartTutorial}
            onClose={() => setSettingsOpen(false)}
          />
        )}

        {/* Comic Loading Curtain — prevents raw/stick-figure flash while hero GLB loads */}
        <div
          className={`sd-loading-curtain ${curtainHidden ? 'is-hidden' : ''}`}
          aria-hidden={curtainHidden}
          role={curtainHidden ? undefined : 'status'}
          aria-live={curtainHidden ? undefined : 'polite'}
        >
          <div className="sd-loading-card">
            <div className="sd-loading-emblem">
              <SpiderEmblem size={54} />
            </div>
            <div className="sd-loading-wordmark">SPIDERDASH</div>
            <div className="sd-loading-rail" aria-hidden="true">
              <div className="sd-loading-bar" />
            </div>
            <div className="sd-loading-label">LOADING SPIDER-VERSE...</div>
          </div>
        </div>
      </main>
    </SpiderDashErrorBoundary>
  );
}

export default App;
