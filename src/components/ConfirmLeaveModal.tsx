import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConfirmLeaveModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmLeaveModal: React.FC<ConfirmLeaveModalProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Stay in Match',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-leave-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-[380px] border-[4px] border-[#111] bg-white p-5 pixel-shadow space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 shrink-0 border-[3px] border-[#111] bg-[#fef2f2] text-[#d62828] flex items-center justify-center">
            <AlertTriangle className="w-5 h-5 stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <h2 id="confirm-leave-title" className="font-px text-[11px] leading-snug text-[#111]">
              {title}
            </h2>
            <p className="mt-1.5 text-[18px] leading-snug text-[#444]">{description}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="font-px text-[8.5px] px-3.5 py-2.5 border-[3px] border-[#111] bg-white hover:bg-[#f4f4f5] text-[#111] cursor-pointer whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`font-px text-[8.5px] px-3.5 py-2.5 border-[3px] border-[#111] text-white cursor-pointer whitespace-nowrap ${
              danger
                ? 'bg-[#d62828] hover:bg-[#b91c1c] pixel-shadow-red'
                : 'bg-[#111] hover:bg-[#222] pixel-shadow-sm'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
