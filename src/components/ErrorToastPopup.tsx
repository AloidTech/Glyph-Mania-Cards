import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { GlyphIssue } from '../engine/types';

interface ErrorToastPopupProps {
  issue: GlyphIssue | null;
  totalCount: number;
  triggerKey: number;
  onJumpToIssue: (issue: GlyphIssue) => void;
  onDismiss: () => void;
}

const HOLD_THRESHOLD_MS = 260;
const INITIAL_VISIBLE_MS = 3200;
const RESUME_VISIBLE_MS = 1800;
const FADE_DURATION_MS = 650;

export const ErrorToastPopup: React.FC<ErrorToastPopupProps> = ({
  issue,
  totalCount,
  triggerKey,
  onJumpToIssue,
  onDismiss,
}) => {
  const [fading, setFading] = useState(false);
  const [isHeld, setIsHeld] = useState(false);

  const hasBeenHeldRef = useRef(false);
  const holdStartRef = useRef(0);
  const suppressNextClickRef = useRef(false);
  const hoverHeldRef = useRef(false);
  const pointerHeldRef = useRef(false);

  useEffect(() => {
    setFading(false);
    hasBeenHeldRef.current = false;
    suppressNextClickRef.current = false;
    hoverHeldRef.current = false;
    pointerHeldRef.current = false;
    setIsHeld(false);
  }, [triggerKey]);

  useEffect(() => {
    if (!issue) return;

    if (isHeld) {
      hasBeenHeldRef.current = true;
      setFading(false);
      return;
    }

    const visibleMs = hasBeenHeldRef.current ? RESUME_VISIBLE_MS : INITIAL_VISIBLE_MS;
    const fadeTimer = window.setTimeout(() => {
      setFading(true);
    }, visibleMs);
    const dismissTimer = window.setTimeout(() => {
      onDismiss();
    }, visibleMs + FADE_DURATION_MS);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(dismissTimer);
    };
  }, [issue, triggerKey, isHeld, onDismiss]);

  if (!issue) return null;

  const isErr = issue.severity === 'error';
  const extraCount = Math.max(0, totalCount - 1);

  return (
    <div className="pointer-events-none fixed top-3 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,440px)] px-1">
      <div
        role="alert"
        aria-live="assertive"
        onMouseEnter={() => {
          hoverHeldRef.current = true;
          setIsHeld(true);
        }}
        onMouseLeave={() => {
          hoverHeldRef.current = false;
          if (!pointerHeldRef.current) {
            setIsHeld(false);
          }
        }}
        className={`pointer-events-auto relative w-full border-[3px] select-none transition-opacity duration-[650ms] ease-out ${
          fading ? 'opacity-0' : 'opacity-100'
        } ${
          isErr
            ? 'border-[#b91c1c] bg-[#faece6] text-[#1f150d] pixel-shadow-red'
            : 'border-[#b45309] bg-[#fdf4dd] text-[#1f150d] pixel-shadow-sm'
        }`}
      >
        <button
          type="button"
          onPointerDown={(e) => {
            pointerHeldRef.current = true;
            holdStartRef.current = performance.now();
            suppressNextClickRef.current = false;
            setIsHeld(true);
            if (e.pointerType !== 'mouse') {
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          }}
          onPointerUp={(e) => {
            const heldMs = performance.now() - holdStartRef.current;
            if (heldMs >= HOLD_THRESHOLD_MS) {
              suppressNextClickRef.current = true;
            }
            pointerHeldRef.current = false;
            if (e.pointerType !== 'mouse' || !hoverHeldRef.current) {
              setIsHeld(false);
            }
          }}
          onPointerCancel={() => {
            pointerHeldRef.current = false;
            if (!hoverHeldRef.current) {
              setIsHeld(false);
            }
          }}
          onFocus={() => setIsHeld(true)}
          onBlur={() => {
            if (!hoverHeldRef.current && !pointerHeldRef.current) {
              setIsHeld(false);
            }
          }}
          onClick={() => {
            if (suppressNextClickRef.current) {
              suppressNextClickRef.current = false;
              return;
            }
            onJumpToIssue(issue);
          }}
          className="w-full text-left pl-3.5 pr-10 py-2.5 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`font-px text-[8.5px] whitespace-nowrap ${
                isErr ? 'text-[#b91c1c]' : 'text-[#b45309]'
              }`}
            >
              {isErr ? 'BLOCKING' : 'WARNING'} · {issue.slots.join(' + ')}
              {extraCount > 0 ? ` (+${extraCount})` : ''}
            </span>
            <span className="text-[13px] text-[#5e4730] whitespace-nowrap shrink-0">
              {isHeld ? 'Holding…' : 'Click to view'}
            </span>
          </div>
          <p className="mt-1 text-[17px] leading-snug text-[#1f150d]">{issue.userMessage}</p>
        </button>

        <button
          type="button"
          aria-label="Dismiss alert"
          title="Dismiss"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          className={`absolute top-1.5 right-1.5 w-7 h-7 flex items-center justify-center border-2 cursor-pointer transition-colors ${
            isErr
              ? 'border-[#b91c1c] bg-[#fbf4e4] hover:bg-[#b91c1c] text-[#b91c1c] hover:text-white'
              : 'border-[#b45309] bg-[#fbf4e4] hover:bg-[#b45309] text-[#b45309] hover:text-white'
          }`}
        >
          <X className="w-3.5 h-3.5 stroke-[3]" />
        </button>
      </div>
    </div>
  );
};
