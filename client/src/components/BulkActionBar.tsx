import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronUp,
  Droplets,
  MinusCircle,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { LaundryStatus } from '@tansu/shared';

interface BulkActionBarProps {
  selectedCount: number;
  visibleCount: number;
  allVisibleSelected: boolean;
  hiddenSelectedCount: number;
  busy: boolean;
  valetName?: string;
  onSelectAllVisible: () => void;
  onClearSelection: () => void;
  onKeepVisibleOnly: () => void;
  onQuickCleanliness: (status: LaundryStatus | null) => void;
  onAskValet: () => void;
  onOpenBulkEdit: () => void;
  onOpenBulkDelete: () => void;
  onExitSelectionMode: () => void;
}

export function BulkActionBar({
  selectedCount,
  visibleCount,
  allVisibleSelected,
  hiddenSelectedCount,
  busy,
  valetName,
  onSelectAllVisible,
  onClearSelection,
  onKeepVisibleOnly,
  onQuickCleanliness,
  onAskValet,
  onOpenBulkEdit,
  onOpenBulkDelete,
  onExitSelectionMode,
}: BulkActionBarProps) {
  const [cleanMenuOpen, setCleanMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedCount === 0) {
      setCleanMenuOpen(false);
    }
  }, [selectedCount]);

  useEffect(() => {
    if (!cleanMenuOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setCleanMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, [cleanMenuOpen]);

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="fixed bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-4xl"
    >
      <div className="bg-white/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3">
        {selectedCount === 0 ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-xs font-medium text-[var(--ink)] truncate">
                Select pieces to edit or ask your valet
              </span>
              {visibleCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onSelectAllVisible}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer bg-transparent border-0 p-0 shrink-0 tabular-nums"
                >
                  Select all ({visibleCount})
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={onExitSelectionMode}
              className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs shrink-0"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {/* Selection count & helpers */}
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="px-2.5 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold tabular-nums shrink-0">
                {selectedCount} selected
              </span>

              {hiddenSelectedCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onKeepVisibleOnly}
                  title="Keep only currently filtered pieces selected"
                  className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--bg)] cursor-pointer tabular-nums"
                >
                  {hiddenSelectedCount} outside filter · Visible only
                </button>
              )}

              <div className="flex items-center gap-2 text-xs">
                {!allVisibleSelected && visibleCount > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onSelectAllVisible}
                    className="text-xs font-medium text-[var(--ink)] hover:text-[var(--accent)] cursor-pointer bg-transparent border-0 p-0 tabular-nums"
                  >
                    Select all ({visibleCount})
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClearSelection}
                  className="text-xs font-medium text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 flex-wrap">
              {/* Desktop 1-click Cleanliness pills */}
              <div
                role="group"
                aria-label="Quick cleanliness actions"
                className="hidden md:inline-flex items-center p-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)]"
              >
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onQuickCleanliness('clean')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[var(--ink)] hover:bg-white cursor-pointer bg-transparent border-0 transition-colors"
                >
                  <Check size={12} /> Clean
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onQuickCleanliness('needs_wash')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[var(--ink)] hover:bg-white cursor-pointer bg-transparent border-0 transition-colors"
                >
                  <Droplets size={12} /> Needs wash
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onQuickCleanliness(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-muted hover:text-[var(--ink)] hover:bg-white cursor-pointer bg-transparent border-0 transition-colors"
                >
                  <MinusCircle size={12} /> Untrack
                </button>
              </div>

              {/* Mobile / compact Cleanliness popover */}
              <div ref={menuRef} className="relative md:hidden">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCleanMenuOpen((prev) => !prev)}
                  aria-expanded={cleanMenuOpen}
                  className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs"
                >
                  <Droplets size={12} />
                  <span>Cleanliness</span>
                  <ChevronUp size={12} />
                </button>

                {cleanMenuOpen && (
                  <div className="absolute bottom-full mb-2 left-0 w-44 rounded-xl bg-white border border-[var(--border-strong)] shadow-lg p-1.5 space-y-0.5 z-50">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setCleanMenuOpen(false);
                        onQuickCleanliness('clean');
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer bg-transparent border-0 text-left"
                    >
                      <Check size={13} /> Mark clean
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setCleanMenuOpen(false);
                        onQuickCleanliness('needs_wash');
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer bg-transparent border-0 text-left"
                    >
                      <Droplets size={13} /> Needs wash
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setCleanMenuOpen(false);
                        onQuickCleanliness(null);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-muted hover:text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer bg-transparent border-0 text-left"
                    >
                      <MinusCircle size={13} /> Set untracked
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={onAskValet}
                className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs"
              >
                <Sparkles size={12} />
                <span>Ask {valetName ?? 'valet'}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={onOpenBulkEdit}
                className="tansu-btn tansu-btn-secondary bg-white px-3.5 py-1.5 text-xs"
              >
                <Pencil size={12} />
                <span>Edit fields…</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={onOpenBulkDelete}
                title="Delete selected pieces"
                aria-label="Delete selected pieces"
                className="tansu-btn px-3 py-1.5 text-xs bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
              >
                <Trash2 size={12} />
                <span className="hidden sm:inline">Delete</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={onExitSelectionMode}
                title="Exit select mode (Esc)"
                className="tansu-btn tansu-btn-ghost px-2.5 py-1.5 text-xs"
              >
                <X size={13} />
                <span className="hidden sm:inline">Done</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
