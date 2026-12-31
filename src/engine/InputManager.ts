import type { GameScreenState, InputAction, RunMode } from '../types/game';

/** Default rolling window (ms) during which buffered actions stay eligible. */
export const INPUT_BUFFER_WINDOW_MS = 160;

/** Ring-buffer capacity for queued inputs. */
const INPUT_BUFFER_CAPACITY = 16;

/** Touch displacement (px) required to fire an immediate swipe during touchmove. */
export const TOUCH_SWIPE_THRESHOLD_PX = 24;

/** Touch displacement (px) from the last swipe anchor required to chain a direction flip. */
export const TOUCH_CHAIN_FLIP_PX = 55;

/** Minimum press duration (ms) before a touch/mouse press activates swing/glider hold. */
export const HOLD_ACTIVATION_MS = 110;

export interface BufferedInput {
  action: InputAction;
  timeMs: number;
}

export interface InputContext {
  screen: GameScreenState;
  runMode: RunMode;
  bossCounterWindowOpen: boolean;
  hasAttackableInRange: boolean;
  isAirborne: boolean;
  isInSwingZone: boolean;
}

export interface InputManagerOptions {
  bufferWindowMs?: number;
  touchSensitivity?: number;
  contextResolver?: () => InputContext;
  onImmediateAction?: (action: InputAction) => void;
  now?: () => number;
}

const DEFAULT_CONTEXT: InputContext = {
  screen: 'menu',
  runMode: 'rooftop',
  bossCounterWindowOpen: false,
  hasAttackableInRange: false,
  isAirborne: false,
  isInSwingZone: false,
};

type SwipeDir = 'left' | 'right' | 'up' | 'down';

function defaultNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') {
    return false;
  }
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function swipeDirToAction(dir: SwipeDir): InputAction {
  switch (dir) {
    case 'left':
      return 'left';
    case 'right':
      return 'right';
    case 'up':
      return 'jump';
    case 'down':
      return 'slide';
  }
}

/**
 * Low-latency keyboard, touch-swipe, hold-to-swing, and 160ms ring-buffer input controller.
 * Safe to instantiate in headless Node/Vitest environments without DOM globals.
 */
export class InputManager {
  private readonly bufferWindowMs: number;
  private readonly nowFn: () => number;
  private contextResolver: () => InputContext;
  private onImmediateAction?: (action: InputAction) => void;
  private touchSensitivity: number;

  // Fixed-size ring buffer storing oldest-to-newest timestamped actions.
  private readonly ring: Array<BufferedInput | null> = new Array(INPUT_BUFFER_CAPACITY).fill(null);
  private head = 0;
  private count = 0;

  // Key and hold state tracking.
  private readonly downKeys = new Set<string>();
  private spaceHeld = false;
  private jumpKeyHeld = false;
  private touchHoldActive = false;
  private mouseHoldActive = false;
  private touchHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private mouseHoldTimer: ReturnType<typeof setTimeout> | null = null;

  // Active gesture state for zero-latency touchmove swiping & chained direction flips.
  private activeTouchId: number | null = null;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchAnchorX = 0;
  private touchAnchorY = 0;
  private touchStartTimeMs = 0;
  private touchDidSwipe = false;
  private lastSwipeDir: SwipeDir | null = null;

  // Mouse fallback gesture state (desktop click-to-attack / click-hold-to-swing).
  private mouseDown = false;
  private mouseStartTimeMs = 0;

  private attachedEl: HTMLElement | null = null;
  private active = true;
  private listenersAttached = false;

  constructor(options: InputManagerOptions = {}) {
    this.bufferWindowMs = options.bufferWindowMs ?? INPUT_BUFFER_WINDOW_MS;
    this.touchSensitivity = clamp(options.touchSensitivity ?? 1.0, 0.5, 2.0);
    this.contextResolver = options.contextResolver ?? (() => DEFAULT_CONTEXT);
    this.onImmediateAction = options.onImmediateAction;
    this.nowFn = options.now ?? defaultNowMs;
  }

  public setContextResolver(resolver: () => InputContext): void {
    this.contextResolver = resolver;
  }

  public setImmediateActionListener(listener: ((action: InputAction) => void) | undefined): void {
    this.onImmediateAction = listener;
  }

  public setTouchSensitivity(sensitivity: number): void {
    this.touchSensitivity = clamp(sensitivity, 0.5, 2.0);
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.clearHeldState();
    }
  }

  /** Attaches keyboard listeners on window and touch/mouse listeners on the target element. */
  public attach(el?: HTMLElement | null): void {
    this.detach();
    if (typeof window === 'undefined') {
      return;
    }
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp, { passive: true });
    window.addEventListener('blur', this.handleWindowBlur);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.listenersAttached = true;

    if (el) {
      this.attachedEl = el;
      el.addEventListener('touchstart', this.handleTouchStart, { passive: false });
      el.addEventListener('touchmove', this.handleTouchMove, { passive: false });
      el.addEventListener('touchend', this.handleTouchEnd, { passive: false });
      el.addEventListener('touchcancel', this.handleTouchCancel, { passive: true });
      el.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
      el.addEventListener('pointerup', this.handlePointerUp, { passive: true });
      el.addEventListener('pointercancel', this.handlePointerCancel, { passive: true });
    }
  }

  public detach(): void {
    if (this.listenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
      window.removeEventListener('keyup', this.handleKeyUp);
      window.removeEventListener('blur', this.handleWindowBlur);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      }
      this.listenersAttached = false;
    }
    if (this.attachedEl) {
      const el = this.attachedEl;
      el.removeEventListener('touchstart', this.handleTouchStart);
      el.removeEventListener('touchmove', this.handleTouchMove);
      el.removeEventListener('touchend', this.handleTouchEnd);
      el.removeEventListener('touchcancel', this.handleTouchCancel);
      el.removeEventListener('pointerdown', this.handlePointerDown);
      el.removeEventListener('pointerup', this.handlePointerUp);
      el.removeEventListener('pointercancel', this.handlePointerCancel);
      this.attachedEl = null;
    }
    this.clearHeldState();
  }

  public destroy(): void {
    this.detach();
    this.reset();
  }

  /** Clears buffered inputs and all active key/touch hold states. */
  public reset(): void {
    this.ring.fill(null);
    this.head = 0;
    this.count = 0;
    this.clearHeldState();
  }

  /** Pushes an action directly into the ring buffer (also used by tests & debug hooks). */
  public injectAction(action: InputAction, nowMs = this.nowFn()): void {
    this.enqueue(action, nowMs);
    this.onImmediateAction?.(action);
  }

  /** Sets simulated hold state (useful for unit tests). */
  public setSimulatedHold(held: boolean): void {
    this.spaceHeld = held;
    if (!held) {
      this.jumpKeyHeld = false;
      this.touchHoldActive = false;
      this.mouseHoldActive = false;
    }
  }

  /** True when the player is holding jump/space/touch/mouse for Web-Swing or Glider-Fly. */
  public isHoldActive(): boolean {
    return this.spaceHeld || this.jumpKeyHeld || this.touchHoldActive || this.mouseHoldActive;
  }

  public isJumpKeyHeld(): boolean {
    return this.jumpKeyHeld || this.spaceHeld;
  }

  public isKeyDown(code: string): boolean {
    return this.downKeys.has(code);
  }

  /**
   * Pops the oldest buffered action matching `allowedActions` that is still within the 160ms window.
   * Non-matching newer actions remain in order so chained combos never drop.
   */
  public consumeBuffered(
    allowedActions: readonly InputAction[],
    nowMs = this.nowFn(),
  ): InputAction | null {
    this.purgeExpired(nowMs);
    if (this.count === 0) {
      return null;
    }
    const allowedSet = new Set(allowedActions);
    let matchedIndex = -1;
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head + i) % INPUT_BUFFER_CAPACITY;
      const entry = this.ring[idx];
      if (entry && allowedSet.has(entry.action)) {
        matchedIndex = i;
        break;
      }
    }
    if (matchedIndex === -1) {
      return null;
    }
    const matchedSlot = (this.head + matchedIndex) % INPUT_BUFFER_CAPACITY;
    const action = this.ring[matchedSlot]!.action;

    // Shift subsequent items left to preserve FIFO order across the ring buffer.
    for (let i = matchedIndex; i < this.count - 1; i++) {
      const dst = (this.head + i) % INPUT_BUFFER_CAPACITY;
      const src = (this.head + i + 1) % INPUT_BUFFER_CAPACITY;
      this.ring[dst] = this.ring[src];
    }
    const tail = (this.head + this.count - 1) % INPUT_BUFFER_CAPACITY;
    this.ring[tail] = null;
    this.count -= 1;
    return action;
  }

  /** Returns unexpired buffered actions in FIFO order without consuming them. */
  public peekBuffered(nowMs = this.nowFn()): InputAction[] {
    this.purgeExpired(nowMs);
    const out: InputAction[] = [];
    for (let i = 0; i < this.count; i++) {
      const entry = this.ring[(this.head + i) % INPUT_BUFFER_CAPACITY];
      if (entry) {
        out.push(entry.action);
      }
    }
    return out;
  }

  public getBufferCount(nowMs = this.nowFn()): number {
    this.purgeExpired(nowMs);
    return this.count;
  }

  private enqueue(action: InputAction, timeMs: number): void {
    this.purgeExpired(timeMs);
    if (this.count === INPUT_BUFFER_CAPACITY) {
      // Overwrite oldest entry when ring is saturated.
      this.ring[this.head] = { action, timeMs };
      this.head = (this.head + 1) % INPUT_BUFFER_CAPACITY;
      return;
    }
    const tail = (this.head + this.count) % INPUT_BUFFER_CAPACITY;
    this.ring[tail] = { action, timeMs };
    this.count += 1;
  }

  private purgeExpired(nowMs: number): void {
    while (this.count > 0) {
      const entry = this.ring[this.head];
      if (!entry || nowMs - entry.timeMs > this.bufferWindowMs) {
        this.ring[this.head] = null;
        this.head = (this.head + 1) % INPUT_BUFFER_CAPACITY;
        this.count -= 1;
      } else {
        break;
      }
    }
  }

  private resolveSpaceAction(ctx: InputContext): InputAction {
    if (ctx.screen === 'boss_flurry') {
      return 'flurry_tap';
    }
    if (ctx.screen === 'playing') {
      if (ctx.bossCounterWindowOpen) {
        return 'attack';
      }
      if (ctx.runMode === 'web_swing' || ctx.isInSwingZone) {
        return 'jump';
      }
      if (ctx.hasAttackableInRange && !ctx.isAirborne) {
        return 'attack';
      }
      return 'jump';
    }
    if (ctx.screen === 'boss_intro') {
      return 'confirm';
    }
    return 'confirm';
  }

  private resolveTapAction(ctx: InputContext): InputAction {
    if (ctx.screen === 'boss_flurry') {
      return 'flurry_tap';
    }
    if (ctx.screen === 'boss_intro') {
      return 'confirm';
    }
    return 'attack';
  }

  private isGameplayScreen(screen: GameScreenState): boolean {
    return (
      screen === 'playing' ||
      screen === 'boss_intro' ||
      screen === 'boss_flurry' ||
      screen === 'tag_in'
    );
  }

  private clearTouchTimer(): void {
    if (this.touchHoldTimer !== null) {
      clearTimeout(this.touchHoldTimer);
      this.touchHoldTimer = null;
    }
  }

  private clearMouseTimer(): void {
    if (this.mouseHoldTimer !== null) {
      clearTimeout(this.mouseHoldTimer);
      this.mouseHoldTimer = null;
    }
  }

  private clearHeldState(): void {
    this.downKeys.clear();
    this.spaceHeld = false;
    this.jumpKeyHeld = false;
    this.touchHoldActive = false;
    this.mouseHoldActive = false;
    this.activeTouchId = null;
    this.touchDidSwipe = false;
    this.lastSwipeDir = null;
    this.mouseDown = false;
    this.clearTouchTimer();
    this.clearMouseTimer();
  }

  private readonly handleWindowBlur = (): void => {
    this.clearHeldState();
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.clearHeldState();
    }
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.active || isEditableTarget(e.target)) {
      return;
    }

    const code = e.code;
    const isScrollKey =
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'Space';

    const ctx = this.contextResolver();
    const gameplay = this.isGameplayScreen(ctx.screen);

    if (isScrollKey && (gameplay || ctx.screen === 'paused')) {
      e.preventDefault();
    }

    this.downKeys.add(code);

    if (code === 'Space') {
      this.spaceHeld = true;
    } else if (code === 'ArrowUp' || code === 'KeyW') {
      this.jumpKeyHeld = true;
    }

    if (e.repeat) {
      return;
    }

    const nowMs = this.nowFn();
    let action: InputAction | null = null;

    switch (code) {
      case 'ArrowLeft':
      case 'KeyA':
        action = 'left';
        break;
      case 'ArrowRight':
      case 'KeyD':
        action = 'right';
        break;
      case 'ArrowUp':
      case 'KeyW':
        action = ctx.screen === 'boss_flurry' ? 'flurry_tap' : 'jump';
        break;
      case 'ArrowDown':
      case 'KeyS':
        action = 'slide';
        break;
      case 'Space':
        action = this.resolveSpaceAction(ctx);
        break;
      case 'KeyF':
      case 'KeyJ':
      case 'KeyX':
        action = ctx.screen === 'boss_flurry' ? 'flurry_tap' : 'attack';
        break;
      case 'Escape':
      case 'KeyP':
        action = 'pause';
        break;
      case 'KeyQ':
      case 'KeyE':
        action = 'tag_swap';
        break;
      case 'Enter':
        action = ctx.screen === 'boss_flurry' ? 'flurry_tap' : 'confirm';
        break;
      default:
        break;
    }

    if (action) {
      this.enqueue(action, nowMs);
      this.onImmediateAction?.(action);
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    this.downKeys.delete(code);
    if (code === 'Space') {
      this.spaceHeld = false;
    } else if (code === 'ArrowUp' || code === 'KeyW') {
      this.jumpKeyHeld = this.downKeys.has('ArrowUp') || this.downKeys.has('KeyW');
    }
  };

  private readonly handleTouchStart = (e: TouchEvent): void => {
    if (!this.active) {
      return;
    }
    const ctx = this.contextResolver();
    if (!this.isGameplayScreen(ctx.screen)) {
      return;
    }
    if (this.activeTouchId !== null || e.changedTouches.length === 0) {
      return;
    }
    const touch = e.changedTouches[0];
    this.activeTouchId = touch.identifier;
    this.touchStartX = touch.clientX;
    this.touchStartY = touch.clientY;
    this.touchAnchorX = touch.clientX;
    this.touchAnchorY = touch.clientY;
    this.touchStartTimeMs = this.nowFn();
    this.touchDidSwipe = false;
    this.lastSwipeDir = null;

    this.clearTouchTimer();
    this.touchHoldTimer = setTimeout(() => {
      if (this.activeTouchId !== null && this.active) {
        this.touchHoldActive = true;
      }
    }, HOLD_ACTIVATION_MS);
  };

  private readonly handleTouchMove = (e: TouchEvent): void => {
    if (!this.active || this.activeTouchId === null) {
      return;
    }
    const ctx = this.contextResolver();
    if (this.isGameplayScreen(ctx.screen)) {
      e.preventDefault();
    }

    let touch: Touch | null = null;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeTouchId) {
        touch = e.changedTouches[i];
        break;
      }
    }
    if (!touch) {
      return;
    }

    const baseThreshold = TOUCH_SWIPE_THRESHOLD_PX / this.touchSensitivity;
    const flipThreshold = TOUCH_CHAIN_FLIP_PX / this.touchSensitivity;

    const dx = touch.clientX - this.touchAnchorX;
    const dy = touch.clientY - this.touchAnchorY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    const required = this.lastSwipeDir === null ? baseThreshold : flipThreshold;
    if (absX < required && absY < required) {
      return;
    }

    const dir: SwipeDir =
      absX >= absY ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';

    // Lock one swipe per gesture until lifted, or allow rapid chained re-swipes after 55px direction flip.
    if (this.lastSwipeDir !== null && dir === this.lastSwipeDir) {
      return;
    }

    this.touchDidSwipe = true;
    this.lastSwipeDir = dir;
    this.touchAnchorX = touch.clientX;
    this.touchAnchorY = touch.clientY;

    // Swiping up and continuing to hold also enables seamless hold-swing transition.
    if (dir === 'up') {
      this.touchHoldActive = true;
    }

    const action = swipeDirToAction(dir);
    const nowMs = this.nowFn();
    this.enqueue(action, nowMs);
    this.onImmediateAction?.(action);
  };

  private readonly handleTouchEnd = (e: TouchEvent): void => {
    if (this.activeTouchId === null) {
      return;
    }
    let ended = false;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeTouchId) {
        ended = true;
        break;
      }
    }
    if (!ended) {
      return;
    }

    const nowMs = this.nowFn();
    const heldMs = nowMs - this.touchStartTimeMs;
    const wasTap = !this.touchDidSwipe && heldMs < HOLD_ACTIVATION_MS + 140;

    this.clearTouchTimer();
    this.touchHoldActive = false;
    this.activeTouchId = null;
    this.lastSwipeDir = null;

    if (!this.active) {
      return;
    }
    const ctx = this.contextResolver();
    if (!this.isGameplayScreen(ctx.screen)) {
      return;
    }
    if (wasTap) {
      const action = this.resolveTapAction(ctx);
      this.enqueue(action, nowMs);
      this.onImmediateAction?.(action);
    }
    void this.touchStartX;
    void this.touchStartY;
  };

  private readonly handleTouchCancel = (): void => {
    this.clearTouchTimer();
    this.touchHoldActive = false;
    this.activeTouchId = null;
    this.touchDidSwipe = false;
    this.lastSwipeDir = null;
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (!this.active || e.pointerType !== 'mouse' || e.button !== 0) {
      return;
    }
    const ctx = this.contextResolver();
    if (!this.isGameplayScreen(ctx.screen)) {
      return;
    }
    this.mouseDown = true;
    this.mouseStartTimeMs = this.nowFn();
    this.clearMouseTimer();
    this.mouseHoldTimer = setTimeout(() => {
      if (this.mouseDown && this.active) {
        this.mouseHoldActive = true;
      }
    }, HOLD_ACTIVATION_MS);
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || !this.mouseDown) {
      return;
    }
    const nowMs = this.nowFn();
    const heldMs = nowMs - this.mouseStartTimeMs;
    this.clearMouseTimer();
    this.mouseDown = false;
    this.mouseHoldActive = false;

    if (!this.active) {
      return;
    }
    const ctx = this.contextResolver();
    if (!this.isGameplayScreen(ctx.screen)) {
      return;
    }
    if (heldMs < HOLD_ACTIVATION_MS + 140) {
      const action = this.resolveTapAction(ctx);
      this.enqueue(action, nowMs);
      this.onImmediateAction?.(action);
    }
  };

  private readonly handlePointerCancel = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      this.clearMouseTimer();
      this.mouseDown = false;
      this.mouseHoldActive = false;
    }
  };
}
