import React from 'react';
import type { DrawTool } from './SpellCard';

interface FloatingDrawToolbarProps {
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
            className="font-px text-[6.5px] h-[26px] px-1.5 border-2 border-[#111] bg-[#d62828] text-white pixel-shadow-sm whitespace-nowrap cursor-pointer disabled:opacity-50"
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
          className="font-px text-[6.5px] h-[26px] px-2 border-2 border-[#111] bg-white/95 hover:bg-[#f4f4f5] text-[#111] pixel-shadow-sm whitespace-nowrap cursor-pointer disabled:opacity-50"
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
      className="pointer-events-auto inline-flex w-full sm:w-auto flex-nowrap items-center justify-between sm:justify-end gap-0.5 border-2 border-[#111] bg-white/95 p-0.5 pixel-shadow-sm max-w-full overflow-x-auto"
    >
      <button
        type="button"
        onClick={onUndo}
        disabled={disabled || !canUndo}
        title="Undo last stroke (Ctrl+Z)"
        className="font-px text-[6.5px] h-[24px] px-1.5 border border-[#111] bg-white hover:bg-[#f4f4f5] text-[#111] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer shrink-0"
      >
        Undo
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={disabled || !canRedo}
        title="Redo stroke (Ctrl+Y)"
        className="font-px text-[6.5px] h-[24px] px-1.5 border border-[#111] bg-white hover:bg-[#f4f4f5] text-[#111] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer shrink-0"
      >
        Redo
      </button>
      <button
        type="button"
        onClick={onToggleErase}
        disabled={disabled}
        aria-pressed={drawTool === 'erase'}
        title={drawTool === 'erase' ? 'Switch back to Draw tool (E)' : 'Paint Eraser (E)'}
        className={`font-px text-[6.5px] h-[24px] px-1.5 border border-[#111] whitespace-nowrap cursor-pointer disabled:opacity-40 shrink-0 ${
          drawTool === 'erase'
            ? 'bg-[#d62828] text-white'
            : 'bg-white hover:bg-[#f4f4f5] text-[#111]'
        }`}
      >
        {drawTool === 'erase' ? 'Draw' : 'Erase'}
      </button>
      <button
        type="button"
        onClick={onClear}
        disabled={disabled || !hasStrokes}
        title="Clear card pad"
        className="font-px text-[6.5px] h-[24px] px-1.5 border border-[#111] bg-white hover:bg-[#f4f4f5] text-[#111] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer shrink-0"
      >
        Clear
      </button>
      <button
        type="button"
        onClick={onToggleGuides}
        disabled={disabled}
        aria-pressed={showGuides}
        title="Toggle slot drawing guides"
        className={`font-px text-[6.5px] h-[24px] px-1.5 border border-[#111] whitespace-nowrap cursor-pointer disabled:opacity-40 shrink-0 ${
          showGuides
            ? 'bg-[#111] text-white'
            : 'bg-white hover:bg-[#f4f4f5] text-[#111]'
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
        className="font-px text-[8px] h-[24px] w-[22px] flex items-center justify-center border border-[#111] bg-[#f4f4f5] hover:bg-[#e4e4e7] text-[#111] whitespace-nowrap cursor-pointer shrink-0"
      >
        −
      </button>
    </div>
  );
};
