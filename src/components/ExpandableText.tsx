import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface ExpandableTextProps {
  text: string;
  className?: string;
  /** Number of lines shown while collapsed (default: 1 = single-line ellipsis). */
  lines?: 1 | 2 | 3;
  /** Optional class override for the subtle [+]/[-] toggle badge. */
  cueClassName?: string;
  /** Automatically collapses when this value changes (e.g. tutorial beat or turn). */
  resetKey?: string | number;
  /** Stop click events from bubbling to parent cards/overlays (default: true). */
  stopPropagation?: boolean;
}

const CLAMP_CLASS: Record<1 | 2 | 3, string> = {
  1: 'truncate',
  2: 'line-clamp-2',
  3: 'line-clamp-3',
};

/**
 * Native HTML <details>/<summary> overflow handler.
 * Measures real layout overflow via ResizeObserver:
 * - If the text fits comfortably, renders normally with zero extra chrome.
 * - If the text overflows due to narrow space, upgrades to a native HTML <details>
 *   disclosure so desktop & mobile users can tap/click to read the full text and
 *   tap again to collapse it.
 */
export const ExpandableText: React.FC<ExpandableTextProps> = ({
  text,
  className = '',
  lines = 1,
  cueClassName = '',
  resetKey,
  stopPropagation = true,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setExpanded(false);
  }, [resetKey, text]);

  useLayoutEffect(() => {
    const el = measureRef.current;
    const container = containerRef.current;
    if (!el || !container) return;

    const checkOverflow = () => {
      if (expanded) return;
      const horiz = el.scrollWidth > el.clientWidth + 1;
      const vert = el.scrollHeight > el.clientHeight + 1;
      setIsOverflowing(horiz || vert);
    };

    checkOverflow();
    const rafId = window.requestAnimationFrame(checkOverflow);
    let cancelled = false;
    document.fonts?.ready?.then(() => {
      if (!cancelled) checkOverflow();
    });

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', checkOverflow);
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(rafId);
        window.removeEventListener('resize', checkOverflow);
      };
    }

    const ro = new ResizeObserver(checkOverflow);
    ro.observe(container);
    ro.observe(el);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [text, lines, expanded, className]);

  const clampClass = CLAMP_CLASS[lines];

  if (!isOverflowing && !expanded) {
    return (
      <div ref={containerRef} className="min-w-0 max-w-full">
        <span ref={measureRef} title={text} className={`block min-w-0 ${clampClass} ${className}`}>
          {text}
        </span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="min-w-0 max-w-full">
      <details open={expanded} className="min-w-0 max-w-full">
        <summary
          title={expanded ? 'Tap to collapse' : `${text} (Tap to expand)`}
          onClick={(e) => {
            e.preventDefault();
            if (stopPropagation) e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          className="expandable-summary flex items-start gap-1.5 min-w-0 max-w-full cursor-pointer select-text"
        >
          <span
            ref={measureRef}
            className={`min-w-0 flex-1 ${
              expanded ? 'whitespace-normal break-words' : clampClass
            } ${className}`}
          >
            {text}
          </span>
          <span
            aria-hidden="true"
            className={`shrink-0 font-px text-[7px] leading-none px-1 py-0.5 border border-current/45 opacity-75 mt-0.5 select-none ${cueClassName}`}
          >
            {expanded ? '−' : '+'}
          </span>
        </summary>
      </details>
    </div>
  );
};
