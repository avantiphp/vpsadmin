import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  targetLabel?: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  targetLabel,
  confirmLabel = 'Confirmar Exclusão',
  busy = false,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0" />
            <h3 className="text-sm font-semibold text-white">{title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-[#CBD5E1] leading-relaxed">{description}</p>
          {targetLabel && (
            <div className="px-3 py-2 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#FCA5A5] break-all">
              {targetLabel}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-4 py-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] text-xs font-medium text-[#CBD5E1] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="px-4 py-2 rounded-lg bg-[#EF4444] hover:bg-[#DC2626] disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
            >
              {busy ? 'Excluindo...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
