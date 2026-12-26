import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HOLD_ACTIVATION_MS,
  INPUT_BUFFER_WINDOW_MS,
  InputManager,
  TOUCH_CHAIN_FLIP_PX,
  TOUCH_SWIPE_THRESHOLD_PX,
  type InputContext,
} from '../../src/engine/InputManager';

type ListenerFn = (event: unknown) => void;

class MockEventTarget {
  private readonly listeners = new Map<string, Set<ListenerFn>>();

  addEventListener(type: string, fn: ListenerFn): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: ListenerFn): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): { prevented: boolean } {
    let prevented = false;
    const evt = {
      type,
      preventDefault: () => {
        prevented = true;
      },
      ...event,
    };
    for (const fn of [...(this.listeners.get(type) ?? [])]) {
      fn(evt);
    }
    return { prevented };
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

function makeTouchEvent(id: number, clientX: number, clientY: number): Record<string, unknown> {
  return {
    changedTouches: [{ identifier: id, clientX, clientY }],
  };
}

function createDomMocks() {
  const win = new MockEventTarget();
  const doc = Object.assign(new MockEventTarget(), { hidden: false });
  const el = new MockEventTarget();
  return { win, doc, el };
}

const PLAYING_CTX: InputContext = {
  screen: 'playing',
  runMode: 'rooftop',
  bossCounterWindowOpen: false,
  hasAttackableInRange: false,
  isAirborne: false,
  isInSwingZone: false,
};

describe('InputManager', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = origWindow;
    }
    if (origDocument === undefined) {
      delete (globalThis as Record<string, unknown>).document;
    } else {
      globalThis.document = origDocument;
    }
  });

  it('retains combos inside the 160ms ring buffer in FIFO order', () => {
    let now = 1000;
    const input = new InputManager({ now: () => now, contextResolver: () => PLAYING_CTX });

    input.injectAction('left', 1000);
    now = 1040;
    input.injectAction('jump', 1040);
    now = 1100;
    input.injectAction('slide', 1100);
    now = 1160; // Exactly 160ms after 'left' -> still retained!

    expect(input.getBufferCount(now)).toBe(3);
    expect(input.peekBuffered(now)).toEqual(['left', 'jump', 'slide']);
    expect(input.consumeBuffered(['left', 'jump', 'slide'], now)).toBe('left');
    expect(input.consumeBuffered(['left', 'jump', 'slide'], now)).toBe('jump');
    expect(input.consumeBuffered(['left', 'jump', 'slide'], now)).toBe('slide');
    expect(input.getBufferCount(now)).toBe(0);
  });

  it('expires buffered actions strictly past 160ms', () => {
    let now = 500;
    const input = new InputManager({ now: () => now });

    input.injectAction('left', 500);
    now = 500 + INPUT_BUFFER_WINDOW_MS;
    expect(input.peekBuffered(now)).toEqual(['left']);

    now = 500 + INPUT_BUFFER_WINDOW_MS + 1;
    expect(input.getBufferCount(now)).toBe(0);
    expect(input.consumeBuffered(['left'], now)).toBeNull();
  });

  it('filters eligible actions without dropping newer non-matching actions', () => {
    const input = new InputManager({ now: () => 200 });
    input.injectAction('left', 200);
    input.injectAction('attack', 220);
    input.injectAction('jump', 240);
    input.injectAction('right', 250);

    // Request only 'jump' -> pops 'jump' from middle while preserving FIFO order for others.
    expect(input.consumeBuffered(['jump'], 260)).toBe('jump');
    expect(input.peekBuffered(260)).toEqual(['left', 'attack', 'right']);

    expect(input.consumeBuffered(['pause'], 260)).toBeNull();
    expect(input.peekBuffered(260)).toEqual(['left', 'attack', 'right']);

    expect(input.consumeBuffered(['attack', 'right'], 260)).toBe('attack');
    expect(input.peekBuffered(260)).toEqual(['left', 'right']);
  });

  it('overwrites the oldest buffered action when the 16-slot ring saturates', () => {
    const input = new InputManager({ now: () => 100 });
    for (let i = 0; i < 18; i++) {
      input.injectAction(i < 2 ? 'pause' : i % 2 === 0 ? 'left' : 'right', 100);
    }
    expect(input.getBufferCount(100)).toBe(16);
    expect(input.peekBuffered(100)).not.toContain('pause');
    expect(input.peekBuffered(100)[0]).toBe('left');
  });

  it('fires immediate touchmove swipes at >=24px and chains direction flips at >=55px', () => {
    const { win, doc, el } = createDomMocks();
    globalThis.window = win as unknown as Window & typeof globalThis;
    globalThis.document = doc as unknown as Document;

    let now = 1000;
    const immediate: string[] = [];
    const input = new InputManager({
      now: () => now,
      contextResolver: () => PLAYING_CTX,
      onImmediateAction: (a) => immediate.push(a),
    });
    input.attach(el as unknown as HTMLElement);

    // Touch start + sub-threshold move (<24px) -> no swipe.
    el.dispatch('touchstart', makeTouchEvent(7, 200, 300));
    now += 16;
    const moveSmall = el.dispatch('touchmove', makeTouchEvent(7, 200 + TOUCH_SWIPE_THRESHOLD_PX - 1, 300));
    expect(moveSmall.prevented).toBe(true);
    expect(immediate).toEqual([]);

    // Hit exactly 24px right -> fires 'right' immediately during touchmove!
    now += 16;
    el.dispatch('touchmove', makeTouchEvent(7, 200 + TOUCH_SWIPE_THRESHOLD_PX, 300));
    expect(immediate).toEqual(['right']);

    // Continuing further right in same gesture must NOT double-fire 'right'.
    now += 16;
    el.dispatch('touchmove', makeTouchEvent(7, 200 + TOUCH_SWIPE_THRESHOLD_PX + 90, 300));
    expect(immediate).toEqual(['right']);

    // Anchor is now at x=224. Flipping left by 54px (<55px) must NOT fire yet.
    now += 16;
    el.dispatch('touchmove', makeTouchEvent(7, 224 - (TOUCH_CHAIN_FLIP_PX - 1), 300));
    expect(immediate).toEqual(['right']);

    // Flipping left by 55px chains 'left' immediately!
    now += 16;
    el.dispatch('touchmove', makeTouchEvent(7, 224 - TOUCH_CHAIN_FLIP_PX, 300));
    expect(immediate).toEqual(['right', 'left']);

    // Chain upward swipe by 55px -> fires 'jump' AND enables hold-swing transition!
    now += 16;
    el.dispatch('touchmove', makeTouchEvent(7, 224 - TOUCH_CHAIN_FLIP_PX, 300 - TOUCH_CHAIN_FLIP_PX));
    expect(immediate).toEqual(['right', 'left', 'jump']);
    expect(input.isHoldActive()).toBe(true);

    // Lifting after swipe must NOT emit a tap attack.
    now += 16;
    el.dispatch('touchend', makeTouchEvent(7, 169, 245));
    expect(immediate).toEqual(['right', 'left', 'jump']);
    expect(input.isHoldActive()).toBe(false);

    input.detach();
  });

  it('scales swipe threshold with touch sensitivity', () => {
    const { win, doc, el } = createDomMocks();
    globalThis.window = win as unknown as Window & typeof globalThis;
    globalThis.document = doc as unknown as Document;

    const immediate: string[] = [];
    const input = new InputManager({
      now: () => 100,
      touchSensitivity: 2.0, // 24 / 2 = 12px threshold
      contextResolver: () => PLAYING_CTX,
      onImmediateAction: (a) => immediate.push(a),
    });
    input.attach(el as unknown as HTMLElement);

    el.dispatch('touchstart', makeTouchEvent(1, 100, 100));
    el.dispatch('touchmove', makeTouchEvent(1, 112, 100));
    expect(immediate).toEqual(['right']);
    input.detach();
  });

  it('activates hold-anywhere on sustained touch or mouse press and emits tap attack on quick release', () => {
    const { win, doc, el } = createDomMocks();
    globalThis.window = win as unknown as Window & typeof globalThis;
    globalThis.document = doc as unknown as Document;

    let now = 2000;
    let ctx: InputContext = { ...PLAYING_CTX };
    const immediate: string[] = [];
    const input = new InputManager({
      now: () => now,
      contextResolver: () => ctx,
      onImmediateAction: (a) => immediate.push(a),
    });
    input.attach(el as unknown as HTMLElement);

    // Quick touch tap -> 'attack'.
    el.dispatch('touchstart', makeTouchEvent(3, 50, 50));
    expect(input.isHoldActive()).toBe(false);
    now += 60;
    el.dispatch('touchend', makeTouchEvent(3, 50, 50));
    expect(immediate).toEqual(['attack']);

    // Hold anywhere >= HOLD_ACTIVATION_MS -> hold becomes active.
    el.dispatch('touchstart', makeTouchEvent(4, 150, 400));
    vi.advanceTimersByTime(HOLD_ACTIVATION_MS - 1);
    expect(input.isHoldActive()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(input.isHoldActive()).toBe(true);
    now += 400;
    el.dispatch('touchend', makeTouchEvent(4, 150, 400));
    expect(input.isHoldActive()).toBe(false);
    expect(immediate).toEqual(['attack']); // long hold does not fire tap attack

    // Mouse hold-anywhere & release in boss_flurry emits flurry_tap.
    ctx = { ...PLAYING_CTX, screen: 'boss_flurry' };
    el.dispatch('pointerdown', { pointerType: 'mouse', button: 0 });
    vi.advanceTimersByTime(HOLD_ACTIVATION_MS);
    expect(input.isHoldActive()).toBe(true);
    now += 80;
    el.dispatch('pointerup', { pointerType: 'mouse', button: 0 });
    expect(input.isHoldActive()).toBe(false);
    expect(immediate).toEqual(['attack', 'flurry_tap']);

    input.detach();
  });

  it('cleans up buffered inputs, held states, timers, and listeners on reset() and detach()', () => {
    const { win, doc, el } = createDomMocks();
    globalThis.window = win as unknown as Window & typeof globalThis;
    globalThis.document = doc as unknown as Document;

    const input = new InputManager({
      now: () => 500,
      contextResolver: () => PLAYING_CTX,
    });
    input.attach(el as unknown as HTMLElement);

    expect(win.listenerCount('keydown')).toBe(1);
    expect(win.listenerCount('keyup')).toBe(1);
    expect(el.listenerCount('touchstart')).toBe(1);
    expect(el.listenerCount('touchmove')).toBe(1);
    expect(el.listenerCount('pointerdown')).toBe(1);

    win.dispatch('keydown', { code: 'Space', repeat: false, target: null });
    win.dispatch('keydown', { code: 'ArrowUp', repeat: false, target: null });
    expect(input.isHoldActive()).toBe(true);
    expect(input.isJumpKeyHeld()).toBe(true);
    expect(input.isKeyDown('Space')).toBe(true);
    expect(input.getBufferCount(500)).toBe(2);

    // reset() clears buffer and held state while leaving listeners attached.
    input.reset();
    expect(input.getBufferCount(500)).toBe(0);
    expect(input.isHoldActive()).toBe(false);
    expect(input.isJumpKeyHeld()).toBe(false);
    expect(input.isKeyDown('Space')).toBe(false);
    expect(win.listenerCount('keydown')).toBe(1);

    // Start a pending touch hold timer, then detach() -> timer must NOT activate hold later!
    el.dispatch('touchstart', makeTouchEvent(9, 10, 10));
    input.detach();
    vi.advanceTimersByTime(HOLD_ACTIVATION_MS + 50);
    expect(input.isHoldActive()).toBe(false);
    expect(win.listenerCount('keydown')).toBe(0);
    expect(win.listenerCount('keyup')).toBe(0);
    expect(win.listenerCount('blur')).toBe(0);
    expect(doc.listenerCount('visibilitychange')).toBe(0);
    expect(el.listenerCount('touchstart')).toBe(0);
    expect(el.listenerCount('touchmove')).toBe(0);
    expect(el.listenerCount('touchend')).toBe(0);
    expect(el.listenerCount('pointerdown')).toBe(0);
  });
});
