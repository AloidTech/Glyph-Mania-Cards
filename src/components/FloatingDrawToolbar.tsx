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
  onSelectTool: (tool: DrawTool) => void;
  onClear: () => void;
  onToggleGuides: () => void;
}

const UndoIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
    <path d="M6 4L2.5 7.5L6 11" />
    <path d="M3.5 7.5H10C12 7.5 13.5 8.8 13.5 10.5C13.5 12 12.2 13 10.5 13H8" />
  </svg>
);

const RedoIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
    <path d="M10 4L13.5 7.5L10 11" />
    <path d="M12.5 7.5H6C4 7.5 2.5 8.8 2.5 10.5C2.5 12 3.8 13 5.5 13H8" />
  </svg>
);

const PenDrawIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
    <path d="M11 2.2L13.8 5L6 12.8L2.2 13.8L3.2 10L11 2.2Z" />
    <path d="M9.4 3.8L12.2 6.6" />
  </svg>
);

const EraserIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
    <path d="M8.8 3.2L13.2 7.6L8.2 12.6H4.6L2.4 10.4L8.8 3.2Z" />
    <path d="M5.6 6.8L9.6 10.8" />
    <path d="M8.2 12.6H13.8" />
  </svg>
);

const ClearTrashIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
    <path d="M2.5 4.5H13.5" />
    <path d="M6 4.5V2.6H10V4.5" />
    <path d="M4.2 4.5L4.8 13.2H11.2L11.8 4.5" />
    <path d="M6.8 7V10.8M9.2 7V10.8" />
  </svg>
);

const GuidesGridIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden="true">
    <rect x="2.2" y="2.2" width="11.6" height="11.6" />
    <rect x="5.8" y="5.8" width="4.4" height="4.4" strokeDasharray="1.5 1.2" />
    <path d="M8 2.2V4.2M8 11.8V13.8M2.2 8H4.2M11.8 8H13.8" />
  </svg>
);

const MinimizeIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
    <path d="M3.5 8H12.5" />
  </svg>
);

const ExpandToolsIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 mland:w-3 mland:h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" aria-hidden="true">
    <path d="M8 3.2V12.8M3.2 8H12.8" />
  </svg>
);

/**
 * Spaced-out icon drawing toolbar docked cleanly above the Spell Card drawing pad.
 * Provides Undo, Redo, mutually exclusive Draw and Eraser buttons, Clear, Guides, and Collapse/Expand.
 */
const FloatingDrawToolbarInner: React.FC<FloatingDrawToolbarProps> = ({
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
  onSelectTool,
  onClear,
  onToggleGuides,
}) => {
  const stopPadLeak = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const isP1 = activePlayer === 0;
  const barFrameCls = isP1
    ? 'border-[#7f1d1d] bg-[#efe0c2]/95 pixel-shadow-red-sm'
    : 'border-[#1e3a8a] bg-[#efe0c2]/95 pixel-shadow-blue-sm';
  const btnBaseCls = isP1
    ? 'border-[#8b7257] bg-[#fbf4e4] hover:bg-[#f2d6cf] text-[#7f1d1d]'
    : 'border-[#8b7257] bg-[#fbf4e4] hover:bg-[#d6deec] text-[#1e3a8a]';
  const drawActiveCls = isP1
    ? 'border-[#120b06] bg-[#b91c1c] text-[#fbf4e4]'
    : 'border-[#120b06] bg-[#1d4ed8] text-[#fbf4e4]';
  const eraseActiveCls = isP1
    ? 'border-[#120b06] bg-[#201710] text-[#fca5a5]'
    : 'border-[#120b06] bg-[#201710] text-[#93c5fd]';
  const guidesActiveCls = isP1
    ? 'border-[#7f1d1d] bg-[#991b1b] text-[#fbf4e4]'
    : 'border-[#1e3a8a] bg-[#1e40af] text-[#fbf4e4]';
  const minBtnCls = isP1
    ? 'border-[#7f1d1d] bg-[#f2d6cf] hover:bg-[#e8beb5] text-[#7f1d1d]'
    : 'border-[#1e3a8a] bg-[#d6deec] hover:bg-[#c0cce2] text-[#1e3a8a]';
  const dividerCls = isP1 ? 'bg-[#b58d7a]' : 'bg-[#7d91b2]';

  if (minimized) {
    return (
      <div
        onPointerDown={stopPadLeak}
        onMouseDown={stopPadLeak}
        className="pointer-events-auto flex flex-nowrap items-center justify-end gap-2 mland:gap-1 ml-auto"
      >
        <button
          type="button"
          disabled={disabled}
          onClick={() => onSelectTool(drawTool === 'erase' ? 'draw' : 'erase')}
          aria-label={drawTool === 'erase' ? 'Eraser active — switch to Draw' : 'Draw active — switch to Eraser'}
          title={drawTool === 'erase' ? 'Eraser active (click for Draw)' : 'Draw active (click for Eraser)'}
          className={`h-[32px] w-[32px] mland:h-[24px] mland:w-[24px] flex items-center justify-center border-2 cursor-pointer disabled:opacity-50 ${
            drawTool === 'erase' ? eraseActiveCls : drawActiveCls
          } ${isP1 ? 'pixel-shadow-red-sm' : 'pixel-shadow-blue-sm'}`}
        >
          {drawTool === 'erase' ? <EraserIcon /> : <PenDrawIcon />}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onToggleMinimized}
          aria-expanded={false}
          aria-label="Expand drawing toolbar"
          title="Expand drawing toolbar"
          className={`h-[32px] w-[32px] mland:h-[24px] mland:w-[24px] flex items-center justify-center border-2 cursor-pointer disabled:opacity-50 ${barFrameCls} ${
            isP1 ? 'text-[#7f1d1d] hover:bg-[#f2d6cf]' : 'text-[#1e3a8a] hover:bg-[#d6deec]'
          }`}
        >
          <ExpandToolsIcon />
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
      className={`pointer-events-auto w-full flex flex-nowrap items-center justify-between gap-1 sm:gap-2 mland:gap-0.5 border-2 px-1.5 sm:px-2 mland:px-1 py-1.5 mland:py-1 max-w-full overflow-hidden transition-colors ${barFrameCls}`}
    >
      {/* History group */}
      <div className="inline-flex items-center gap-1.5 sm:gap-2 mland:gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onUndo}
          disabled={disabled || !canUndo}
          aria-label="Undo last stroke"
          title="Undo (Ctrl+Z)"
          className={`h-[28px] w-[28px] sm:h-[31px] sm:w-[31px] mland:h-[22px] mland:w-[22px] flex items-center justify-center border-2 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0 ${btnBaseCls}`}
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={disabled || !canRedo}
          aria-label="Redo stroke"
          title="Redo (Ctrl+Y)"
          className={`h-[28px] w-[28px] sm:h-[31px] sm:w-[31px] mland:h-[22px] mland:w-[22px] flex items-center justify-center border-2 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0 ${btnBaseCls}`}
        >
          <RedoIcon />
        </button>
      </div>

      <span aria-hidden="true" className={`w-[2px] h-[20px] mland:h-[15px] shrink-0 ${dividerCls}`} />

      {/* Brush group */}
      <div role="radiogroup" aria-label="Brush mode" className="inline-flex items-center gap-1.5 sm:gap-2 mland:gap-0.5 shrink-0">
        <button
          type="button"
          role="radio"
          aria-checked={drawTool === 'draw'}
          aria-label="Draw tool"
          title="Draw tool (D)"
          disabled={disabled}
          onClick={() => onSelectTool('draw')}
          className={`h-[28px] w-[28px] sm:h-[31px] sm:w-[31px] mland:h-[22px] mland:w-[22px] flex items-center justify-center border-2 cursor-pointer disabled:opacity-40 shrink-0 ${
            drawTool === 'draw' ? drawActiveCls : btnBaseCls
          }`}
        >
          <PenDrawIcon />
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={drawTool === 'erase'}
          aria-label="Eraser tool"
          title="Eraser tool (E)"
          disabled={disabled}
          onClick={() => onSelectTool('erase')}
          className={`h-[28px] w-[28px] sm:h-[31px] sm:w-[31px] mland:h-[22px] mland:w-[22px] flex items-center justify-center border-2 cursor-pointer disabled:opacity-40 shrink-0 ${
            drawTool === 'erase' ? eraseActiveCls : btnBaseCls
          }`}
        >
          <EraserIcon />
        </button>
      </div>

      <span aria-hidden="true" className={`w-[2px] h-[20px] mland:h-[15px] shrink-0 ${dividerCls}`} />

      {/* Utility group */}
      <div className="inline-flex items-center gap-1.5 sm:gap-2 mland:gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onClear}
          disabled={disabled || !hasStrokes}
          aria-label="Clear card pad"
          title="Clear card pad"
          className={`h-[28px] w-[28px] sm:h-[31px] sm:w-[31px] mland:h-[22px] mland:w-[22px] flex items-center justify-center border-2 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0 ${btnBaseCls}`}
        >
          <ClearTrashIcon />
        </button>
        <button
          type="button"
          onClick={onToggleGuides}
          disabled={disabled}
          aria-pressed={showGuides}
          aria-label="Toggle slot drawing guides"
          title={showGuides ? 'Hide slot guides' : 'Show slot guides'}
          className={`h-[28px] w-[28px] sm:h-[31px] sm:w-[31px] mland:h-[22px] mland:w-[22px] flex items-center justify-center border-2 cursor-pointer disabled:opacity-40 shrink-0 ${
            showGuides ? guidesActiveCls : btnBaseCls
          }`}
        >
          <GuidesGridIcon />
        </button>
        <button
          type="button"
          onClick={onToggleMinimized}
          aria-expanded={true}
          aria-label="Minimize drawing toolbar"
          title="Minimize toolbar"
          className={`h-[28px] w-[26px] sm:h-[31px] sm:w-[29px] mland:h-[22px] mland:w-[20px] flex items-center justify-center border-2 cursor-pointer shrink-0 ${minBtnCls}`}
        >
          <MinimizeIcon />
        </button>
      </div>
    </div>
  );
};

export const FloatingDrawToolbar = React.memo(FloatingDrawToolbarInner);
