import React from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';
import type { Garment } from '@tansu/shared';

interface BulkDeleteConfirmModalProps {
  garments: Garment[];
  deleting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function BulkDeleteConfirmModal({
  garments,
  deleting,
  error,
  onClose,
  onConfirm,
}: BulkDeleteConfirmModalProps) {
  const count = garments.length;
  const preview = garments.slice(0, 6);
  const remaining = Math.max(0, count - preview.length);

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-delete-title"
        className="tansu-modal w-full max-w-md p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-red-50 border border-red-200 text-red-700 flex items-center justify-center shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div>
              <p className="text-xs font-medium text-muted m-0">
                Permanent removal
              </p>
              <h2
                id="bulk-delete-title"
                className="text-base font-semibold m-0 mt-0.5 text-[var(--ink)]"
              >
                Delete {count} {count === 1 ? 'piece' : 'pieces'}?
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="tansu-btn tansu-btn-secondary p-2"
            aria-label="Close delete confirmation"
          >
            <X size={15} />
          </button>
        </div>

        <p className="text-xs text-muted m-0 leading-relaxed">
          This permanently deletes the selected garments, their uploaded photos, and their links in outfit history. This action cannot be undone.
        </p>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1">
          {preview.map((g) => (
            <p
              key={g.id}
              className="text-xs font-medium text-[var(--ink)] m-0 truncate"
            >
              • {g.name}
            </p>
          ))}
          {remaining > 0 && (
            <p className="text-xs text-muted m-0 pt-0.5 tabular-nums">
              + {remaining} more {remaining === 1 ? 'piece' : 'pieces'}
            </p>
          )}
        </div>

        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting || count === 0}
            className="tansu-btn px-4 py-2 text-xs bg-red-600 text-white border border-transparent hover:bg-red-700"
          >
            {deleting ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                Deleting...
              </>
            ) : (
              <>
                <Trash2 size={13} />
                Delete {count} {count === 1 ? 'piece' : 'pieces'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
