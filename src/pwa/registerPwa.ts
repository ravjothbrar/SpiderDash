/**
 * SpiderDash PWA registration & install-prompt manager.
 * Subpath-safe (`./sw.js` scoped to `./`) and safe in SSR / Node / Vitest environments.
 */

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface PwaState {
  isInstalled: boolean;
  canPromptInstall: boolean;
  isIosManualInstall: boolean;
  swRegistered: boolean;
}

type PwaListener = (state: PwaState) => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;
let state: PwaState = {
  isInstalled: false,
  canPromptInstall: false,
  isIosManualInstall: false,
  swRegistered: false,
};

const listeners = new Set<PwaListener>();
let detachFns: Array<() => void> = [];

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaMatch =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(mediaMatch || iosStandalone);
}

export function detectIosSafari(userAgent?: string, maxTouchPoints?: number): boolean {
  if (typeof navigator === 'undefined' && userAgent === undefined) return false;
  const ua = userAgent ?? navigator.userAgent ?? '';
  const touchPoints = maxTouchPoints ?? navigator.maxTouchPoints ?? 0;
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1);
  if (!isIosDevice) return false;
  const isOtherBrowser = /CriOS|FxiOS|OPiOS|EdgiOS|DuckDuckGo/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !isOtherBrowser;
  return isSafari;
}

function notify(): void {
  const snapshot = { ...state };
  listeners.forEach((cb) => cb(snapshot));
}

function updateState(partial: Partial<PwaState>): void {
  const next: PwaState = { ...state, ...partial };
  if (
    next.isInstalled === state.isInstalled &&
    next.canPromptInstall === state.canPromptInstall &&
    next.isIosManualInstall === state.isIosManualInstall &&
    next.swRegistered === state.swRegistered
  ) {
    return;
  }
  state = next;
  notify();
}

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const standalone = detectStandalone();
  updateState({
    isInstalled: standalone,
    canPromptInstall: false,
    isIosManualInstall: !standalone && detectIosSafari(),
  });

  const handleBeforeInstall = (ev: Event) => {
    ev.preventDefault();
    deferredPrompt = ev as BeforeInstallPromptEvent;
    updateState({
      canPromptInstall: !state.isInstalled,
      isIosManualInstall: false,
    });
  };

  const handleAppInstalled = () => {
    deferredPrompt = null;
    updateState({
      isInstalled: true,
      canPromptInstall: false,
      isIosManualInstall: false,
    });
  };

  window.addEventListener('beforeinstallprompt', handleBeforeInstall);
  window.addEventListener('appinstalled', handleAppInstalled);
  detachFns.push(
    () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall),
    () => window.removeEventListener('appinstalled', handleAppInstalled),
  );

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onMqChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        deferredPrompt = null;
        updateState({
          isInstalled: true,
          canPromptInstall: false,
          isIosManualInstall: false,
        });
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onMqChange);
      detachFns.push(() => mq.removeEventListener('change', onMqChange));
    }
  }

  // Register Service Worker in production builds so Vite HMR dev mode is never stale-cached.
  if (
    import.meta.env.PROD &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator
  ) {
    const register = () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './' })
        .then(() => {
          updateState({ swRegistered: true });
        })
        .catch(() => {
          // Silently ignore registration failures (e.g., restricted browser contexts)
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
      detachFns.push(() => window.removeEventListener('load', register));
    }
  }
}

export function getPwaState(): PwaState {
  return { ...state };
}

export function subscribePwa(listener: PwaListener): () => void {
  listeners.add(listener);
  listener(getPwaState());
  return () => {
    listeners.delete(listener);
  };
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  updateState({ canPromptInstall: false });
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') {
    updateState({ isInstalled: true, canPromptInstall: false, isIosManualInstall: false });
  }
  return choice.outcome;
}

/** Test-only reset helper for deterministic Vitest runs. */
export function _resetPwaStateForTests(): void {
  detachFns.forEach((fn) => fn());
  detachFns = [];
  listeners.clear();
  deferredPrompt = null;
  initialized = false;
  state = {
    isInstalled: false,
    canPromptInstall: false,
    isIosManualInstall: false,
    swRegistered: false,
  };
}
