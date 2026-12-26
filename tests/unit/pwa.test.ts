import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  _resetPwaStateForTests,
  detectIosSafari,
  getPwaState,
  initPwa,
  promptPwaInstall,
  subscribePwa,
  type BeforeInstallPromptEvent,
} from '../../src/pwa/registerPwa';

interface MinimalBuffer {
  subarray(start: number, end: number): { toString(encoding: string): string };
  readUInt32BE(offset: number): number;
}
interface FsModule {
  readFileSync(path: string): MinimalBuffer;
  readFileSync(path: string, encoding: string): string;
  existsSync(path: string): boolean;
}
interface PathModule {
  resolve(...segments: string[]): string;
}
const g = globalThis as unknown as {
  process: { cwd(): string; getBuiltinModule?(id: string): unknown };
};
const loadBuiltin = async <T>(specifier: string): Promise<T> => {
  if (typeof g.process.getBuiltinModule === 'function') {
    return g.process.getBuiltinModule(specifier) as T;
  }
  return (await import(/* @vite-ignore */ specifier)) as T;
};
const fs = await loadBuiltin<FsModule>('node:fs');
const path = await loadBuiltin<PathModule>('node:path');

const ROOT = g.process.cwd();
const PUBLIC_DIR = path.resolve(ROOT, 'public');

function readPngSize(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('PWA assets & manifest', () => {
  it('ships a valid subpath-safe manifest with existing PNG icons', () => {
    const manifestPath = path.resolve(PUBLIC_DIR, 'manifest.webmanifest');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.id).toBe('./');
    expect(manifest.name).toBe('SpiderDash');
    expect(manifest.short_name).toBe('SpiderDash');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(4);

    const purposes = new Set(manifest.icons.map((i) => i.purpose));
    expect(purposes.has('any')).toBe(true);
    expect(purposes.has('maskable')).toBe(true);

    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('./')).toBe(true);
      expect(icon.type).toBe('image/png');
      const [ew, eh] = icon.sizes.split('x').map(Number);
      const diskPath = path.resolve(PUBLIC_DIR, icon.src.replace(/^\.\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
      expect(readPngSize(diskPath)).toEqual({ width: ew, height: eh });
    }

    const appleIcon = path.resolve(PUBLIC_DIR, 'icons/apple-touch-icon.png');
    expect(fs.existsSync(appleIcon)).toBe(true);
    expect(readPngSize(appleIcon)).toEqual({ width: 180, height: 180 });
  });

  it('ships a syntactically valid subpath-safe service worker', () => {
    const swPath = path.resolve(PUBLIC_DIR, 'sw.js');
    expect(fs.existsSync(swPath)).toBe(true);
    const code = fs.readFileSync(swPath, 'utf8');
    expect(() => new Function(code)).not.toThrow();
    expect(code).toContain('self.registration.scope');
    expect(code).toContain('spiderdash-shell-v1');
    expect(code).toContain('spiderdash-models-v1');
  });
});

describe('registerPwa state machine', () => {
  afterEach(() => {
    _resetPwaStateForTests();
    vi.unstubAllGlobals();
  });

  it('detects iOS Safari accurately without matching Chrome or Android', () => {
    expect(
      detectIosSafari(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
        5,
      ),
    ).toBe(true);
    expect(
      detectIosSafari(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/122.0 Mobile/15E148 Safari/604.1',
        5,
      ),
    ).toBe(false);
    expect(
      detectIosSafari(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36',
        5,
      ),
    ).toBe(false);
    expect(
      detectIosSafari(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
        5,
      ),
    ).toBe(true);
  });

  it('tracks beforeinstallprompt -> accept -> installed transitions', async () => {
    const handlers = new Map<string, Set<EventListener>>();
    const mockWin = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!handlers.has(type)) handlers.set(type, new Set());
        handlers.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        handlers.get(type)?.delete(fn);
      },
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    };
    vi.stubGlobal('window', mockWin);
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/122.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
    });

    const snapshots: Array<{ isInstalled: boolean; canPromptInstall: boolean }> = [];
    const unsub = subscribePwa((s) =>
      snapshots.push({ isInstalled: s.isInstalled, canPromptInstall: s.canPromptInstall }),
    );
    initPwa();
    expect(getPwaState().canPromptInstall).toBe(false);
    expect(getPwaState().isInstalled).toBe(false);

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const preventDefault = vi.fn();
    const bipEvent = {
      preventDefault,
      prompt: promptMock,
      userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'web' }),
    } as unknown as BeforeInstallPromptEvent;

    handlers.get('beforeinstallprompt')?.forEach((fn) => fn(bipEvent));
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(getPwaState().canPromptInstall).toBe(true);

    const outcome = await promptPwaInstall();
    expect(outcome).toBe('accepted');
    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(getPwaState().isInstalled).toBe(true);
    expect(getPwaState().canPromptInstall).toBe(false);

    handlers.get('appinstalled')?.forEach((fn) => fn(new Event('appinstalled')));
    expect(getPwaState().isInstalled).toBe(true);
    expect(snapshots.length).toBeGreaterThanOrEqual(3);
    unsub();
  });
});
