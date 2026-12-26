import { useEffect, useState } from 'react';
import type { TutorialStepInfo } from '../types/game';

interface TutorialOverlayProps {
  step: TutorialStepInfo;
  onSkip: () => void;
}

const ACTION_LABELS: Record<TutorialStepInfo['action'], string> = {
  dodge: 'LANE',
  jump: 'JUMP',
  slide: 'SLIDE',
  iso: 'ISO-8',
  swing: 'SWING',
  complete: 'READY',
};

function detectCompactTouch(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return coarse || window.innerWidth <= 700;
}

export function TutorialOverlay({ step, onSkip }: TutorialOverlayProps) {
  const [isTouchOrNarrow, setIsTouchOrNarrow] = useState<boolean>(() => detectCompactTouch());

  useEffect(() => {
    const update = () => setIsTouchOrNarrow(detectCompactTouch());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const total = Math.max(1, step.total);
  const clampedIndex = Math.max(1, Math.min(total, step.index));
  const primaryHint = isTouchOrNarrow ? step.mobileHint : step.desktopHint;
  const secondaryHint = isTouchOrNarrow ? step.desktopHint : step.mobileHint;

  return (
    <aside
      className="sd-tutorial-wrap"
      role="status"
      aria-live="polite"
      aria-label={`Tutorial step ${clampedIndex} of ${total}: ${step.title}`}
    >
      <div key={`${clampedIndex}-${step.action}`} className="sd-tutorial-card">
        <div className="sd-tutorial-top">
          <div className="sd-tutorial-badges">
            <span className="sd-tutorial-counter">
              {clampedIndex}/{total}
            </span>
            <span className={`sd-tutorial-action is-${step.action}`}>
              {ACTION_LABELS[step.action] ?? step.action.toUpperCase()}
            </span>
          </div>

          <button
            type="button"
            className="sd-tutorial-skip"
            onClick={(e) => {
              e.stopPropagation();
              onSkip();
            }}
          >
            SKIP
          </button>
        </div>

        <div className="sd-tutorial-title">{step.title}</div>

        <div className="sd-tutorial-hint-row">
          <span className="sd-tutorial-hint-main">{primaryHint}</span>
          {!isTouchOrNarrow && secondaryHint && secondaryHint !== primaryHint && (
            <span className="sd-tutorial-hint-alt">{secondaryHint}</span>
          )}
        </div>

        <div className="sd-tutorial-dots" aria-hidden="true">
          {Array.from({ length: total }).map((_, idx) => {
            const num = idx + 1;
            const stateClass =
              num < clampedIndex ? 'is-done' : num === clampedIndex ? 'is-active' : '';
            return <span key={num} className={`sd-tutorial-dot ${stateClass}`} />;
          })}
        </div>
      </div>
    </aside>
  );
}
