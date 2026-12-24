import React from 'react';
import type { DrawTool } from './SpellCard';

interface FloatingDrawToolbarProps {
  activePlayer?: 0 | 1;
  minimized: boolean;
  disabled: boolean;
  drawTool: DrawTool;
  canUndo: boolean;
  canRedo: boolean;
  hasStrokes: boolean;
  showGuides: boolean;
  onToggleMinimized: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleErase: () => void;
  onClear: () => void;
  onToggleGuides: () => void;
}

/**
 * Compact single-row floating drawing toolbar overlaid inside the top-right corner of the Spell Card pad.
 * Keeps Undo, Redo, Erase/Draw, Clear, Guides, and Minimize (−) on a single row without blocking vertical layout.
 */
export const FloatingDrawToolbar: React.FC<FloatingDrawToolbarProps> = ({
  activePlayer = 0,
  minimized,
  disabled,
  drawTool,
  canUndo,
  canRedo,
  hasStrokes,
  showGuides,
  onToggleMinimized,
  onUndo,
  onRedo,
  onToggleErase,
  onClear,
  onToggleGuides,
}) => {
  const stopPadLeak = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const isP1 = activePlayer === 0;
  const barFrameCls = isP1
    ? 'border-[#7f1d1d] bg-[#fff5f5]/95 pixel-shadow-red-sm'
    : 'border-[#1e3a8a] bg-[#eff6ff]/95 pixel-shadow-blue-sm';
  const btnBaseCls = isP1
    ? 'border-[#7f1d1d] bg-white hover:bg-[#fee2e2] text-[#7f1d1d]'
    : 'border-[#1e3a8a] bg-white hover:bg-[#dbeafe] text-[#1e3a8a]';
  const guidesActiveCls = isP1
    ? 'border-[#7f1d1d] bg-[#b91c1c] text-white'
    : 'border-[#1e3a8a] bg-[#1d4ed8] text-white';
  const eraseActiveCls = isP1
    ? 'border-[#111] bg-[#111] text-[#fca5a5]'
    : 'border-[#111] bg-[#d62828] text-white';
  const minBtnCls = isP1
    ? 'border-[#7f1d1d] bg-[#fee2e2] hover:bg-[#fecaca] text-[#7f1d1d]'
    : 'border-[#1e3a8a] bg-[#dbeafe] hover:bg-[#bfdbfe] text-[#1e3a8a]';

  if (minimized) {
    return (
      <div
        onPointerDown={stopPadLeak}
        onMouseDown={stopPadLeak}
        className="pointer-events-auto flex flex-nowrap items-center justify-end gap-1"
      >
        {drawTool === 'erase' && (
          <button
            type="button"
            disabled={disabled}
            onClick={onToggleErase}
            title="Switch back to Draw tool"
            className={`font-px text-[6.5px] h-[26px] px-1.5 border-2 whitespace-nowrap cursor-pointer disabled:opacity-50 ${eraseActiveCls} ${
              isP1 ? 'pixel-shadow-red-sm' : 'pixel-shadow-blue-sm'
            }`}
          >
            Erase
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={onToggleMinimized}
          aria-expanded={false}
          title="Expand drawing toolbar"
          className={`font-px text-[6.5px] h-[26px] px-2 border-2 whitespace-nowrap cursor-pointer disabled:opacity-50 ${barFrameCls} ${
            isP1 ? 'text-[#7f1d1d] hover:bg-[#fee2e2]' : 'text-[#1e3a8a] hover:bg-[#dbeafe]'
          }`}
        >
          Tools +
        </button>
      </div>
    );
  }

  return (
    <div
      role="toolbar"
      aria-label="Drawing tools"
      onPointerDown={stopPadLeak}
      onMouseDown={stopPadLeak}
      className={`pointer-events-auto inline-flex w-full sm:w-auto flex-nowrap items-center justify-between sm:justify-end gap-0.5 border-2 p-0.5 max-w-full overflow-x-auto transition-colors ${barFrameCls}`}
    >
      <button
        type="button"
        onClick={onUndo}
        disabled={disabled || !canUndo}
        title="Undo last stroke (Ctrl+Z)"
        className={`font-px text-[6.5px] h-[24px] px-1.5 border disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer shrink-0 ${btnBaseCls}`}
      >
        Undo
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={disabled || !canRedo}
        title="Redo stroke (Ctrl+Y)"
        className={`font-px text-[6.5px] h-[24px] px-1.5 border disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer shrink-0 ${btnBaseCls}`}
      >
        Redo
      </button>
      <button
        type="button"
        onClick={onToggleErase}
        disabled={disabled}
        aria-pressed={drawTool === 'erase'}
        title={drawTool === 'erase' ? 'Switch back to Draw tool (E)' : 'Paint Eraser (E)'}
        className={`font-px text-[6.5px] h-[24px] px-1.5 border whitespace-nowrap cursor-pointer disabled:opacity-40 shrink-0 ${
          drawTool === 'erase' ? eraseActiveCls : btnBaseCls
        }`}
      >
        {drawTool === 'erase' ? 'Draw' : 'Erase'}
      </button>
      <button
        type="button"
        onClick={onClear}
        disabled={disabled || !hasStrokes}
        title="Clear card pad"
        className={`font-px text-[6.5px] h-[24px] px-1.5 border disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer shrink-0 ${btnBaseCls}`}
      >
        Clear
      </button>
      <button
        type="button"
        onClick={onToggleGuides}
        disabled={disabled}
        aria-pressed={showGuides}
        title="Toggle slot drawing guides"
        className={`font-px text-[6.5px] h-[24px] px-1.5 border whitespace-nowrap cursor-pointer disabled:opacity-40 shrink-0 ${
          showGuides ? guidesActiveCls : btnBaseCls
        }`}
      >
        Guides
      </button>
      <button
        type="button"
        onClick={onToggleMinimized}
        aria-expanded={true}
        aria-label="Minimize drawing toolbar"
        title="Minimize toolbar"
        className={`font-px text-[8px] h-[24px] w-[22px] flex items-center justify-center border whitespace-nowrap cursor-pointer shrink-0 ${minBtnCls}`}
      >
        −
      </button>
    </div>
  );
};
