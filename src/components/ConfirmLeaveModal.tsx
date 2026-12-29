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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d0805]/75 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-[380px] border-[4px] border-[#1f150d] outline outline-2 outline-[#8b7257] bg-[#efe0c2] p-5 pixel-shadow space-y-4 text-[#1f150d]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 shrink-0 border-[3px] border-[#1f150d] bg-[#f9e4df] text-[#b91c1c] flex items-center justify-center">
            <AlertTriangle className="w-5 h-5 stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <h2 id="confirm-leave-title" className="font-px text-[11px] leading-snug text-[#1f150d]">
              {title}
            </h2>
            <p className="mt-1.5 text-[18px] leading-snug text-[#4f3a26]">{description}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="pixel-btn text-[8.5px] px-3.5 py-2.5 bg-[#fbf4e4] hover:bg-[#e7d4b0] text-[#1f150d] cursor-pointer whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`pixel-btn text-[8.5px] px-3.5 py-2.5 text-[#fbf4e4] cursor-pointer whitespace-nowrap ${
              danger
                ? 'bg-[#b91c1c] hover:bg-[#991b1b] pixel-shadow-red-sm'
                : 'bg-[#241a11] hover:bg-[#34261a]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
