import React, { useEffect, useMemo, useState } from 'react';
import { Check, Droplets, Search, Wind, X } from 'lucide-react';
import {
  MAX_CHAT_ATTACHED_GARMENTS,
  getCategoryLabel,
  type CustomCategory,
  type Garment,
} from '@tansu/shared';
import { api } from '../api/client';
import { swatchHex } from '../utils/garmentDisplay';

interface ChatGarmentPickerProps {
  selectedGarments: Garment[];
  onChange: (next: Garment[]) => void;
  onClose: () => void;
  onDismiss?: () => void;
  maxSelection?: number;
  cachedGarments?: Garment[] | null;
  onGarmentsLoaded?: (garments: Garment[]) => void;
  customCategories?: CustomCategory[];
  onLimitReached?: () => void;
}

export function ChatGarmentPicker({
  selectedGarments,
  onChange,
  onClose,
  onDismiss,
  maxSelection = MAX_CHAT_ATTACHED_GARMENTS,
  cachedGarments,
  onGarmentsLoaded,
  customCategories,
  onLimitReached,
}: ChatGarmentPickerProps) {
  const handleDismiss = onDismiss ?? onClose;
  const [garments, setGarments] = useState<Garment[]>(cachedGarments ?? []);
  const [loading, setLoading] = useState(!cachedGarments);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  useEffect(() => {
    let cancelled = false;
    if (!cachedGarments) {
      setLoading(true);
    }
    setLoadError(null);

    api
      .listGarments()
      .then((res) => {
        if (cancelled) return;
        setGarments(res.garments);
        onGarmentsLoaded?.(res.garments);
      })
      .catch((err) => {
        if (cancelled) return;
        if (!cachedGarments) {
          setLoadError(
            err instanceof Error ? err.message : 'Failed to load wardrobe'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const selectedIds = useMemo(
    () => new Set(selectedGarments.map((g) => g.id)),
    [selectedGarments]
  );

  const presentCategories = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ id: string; label: string }> = [];
    for (const g of garments) {
      if (seen.has(g.category)) continue;
      seen.add(g.category);
      out.push({
        id: g.category,
        label: getCategoryLabel(g.category, customCategories),
      });
    }
    return out;
  }, [garments, customCategories]);

  const filteredGarments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return garments.filter((g) => {
      if (categoryFilter !== 'all' && g.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const catLabel = getCategoryLabel(g.category, customCategories).toLowerCase();
      return (
        g.name.toLowerCase().includes(q) ||
        (g.brand ?? '').toLowerCase().includes(q) ||
        g.fabric.toLowerCase().includes(q) ||
        g.colors.some((c) => c.toLowerCase().includes(q)) ||
        catLabel.includes(q)
      );
    });
  }, [garments, categoryFilter, search, customCategories]);

  const toggleGarment = (garment: Garment) => {
    if (selectedIds.has(garment.id)) {
      onChange(selectedGarments.filter((item) => item.id !== garment.id));
      return;
    }
    if (selectedGarments.length >= maxSelection) {
      onLimitReached?.();
      return;
    }
    onChange([...selectedGarments, garment]);
  };

  return (
    <div
      className="absolute inset-0 z-20 bg-black/30 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-3"
      onClick={handleDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pick wardrobe pieces"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-full sm:max-h-[82%] bg-white border border-[var(--border-strong)] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <div>
            <h3 className="text-sm font-semibold m-0 text-[var(--ink)]">
              Pick wardrobe pieces
            </h3>
            <p className="text-[11px] text-muted m-0 mt-0.5">
              Attach pieces to ask about styling, combos, or care
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close piece picker"
            className="tansu-btn tansu-btn-secondary p-1.5"
          >
            <X size={14} />
          </button>
        </div>

        {/* Search & Category Pills */}
        <div className="px-3.5 py-2.5 border-b border-[var(--border)] space-y-2 bg-[var(--bg)]/60 shrink-0">
          <div className="relative">
            <Search
              size={13}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, brand, fabric, color..."
              className="tansu-input pl-8 pr-7 py-1.5 text-base sm:text-xs bg-white"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {presentCategories.length > 1 && (
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-white border border-[var(--border)] text-muted hover:text-[var(--ink)]'
                }`}
              >
                All
              </button>
              {presentCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                    categoryFilter === cat.id
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-white border border-[var(--border)] text-muted hover:text-[var(--ink)]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Garment List */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 space-y-1.5">
          {loading ? (
            <p className="text-xs text-muted p-3 m-0 text-center">
              Loading wardrobe...
            </p>
          ) : loadError ? (
            <p className="text-xs text-red-700 p-3 m-0 text-center">
              {loadError}
            </p>
          ) : garments.length === 0 ? (
            <p className="text-xs text-muted p-4 m-0 text-center">
              Your wardrobe is empty. Add pieces first to attach them here.
            </p>
          ) : filteredGarments.length === 0 ? (
            <p className="text-xs text-muted p-4 m-0 text-center">
              No pieces match your filter.
            </p>
          ) : (
            filteredGarments.map((g) => {
              const isSelected = selectedIds.has(g.id);
              const primaryColor = g.colors[0]?.trim()
                ? swatchHex(g.colors[0])
                : '#EAE8E1';
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleGarment(g)}
                  aria-pressed={isSelected}
                  className={`w-full text-left px-2.5 py-2 rounded-xl border flex items-center gap-2.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-soft)]/55 border-[var(--accent)]'
                      : 'bg-white border-[var(--border)] hover:bg-[var(--bg)]'
                  }`}
                >
                  {g.thumb_path || g.image_path ? (
                    <img
                      src={g.thumb_path || g.image_path || ''}
                      alt={g.name}
                      className="w-9 h-9 rounded-lg object-cover border border-[var(--border)] bg-[var(--surface)] shrink-0"
                    />
                  ) : (
                    <span
                      className="w-9 h-9 rounded-lg border border-black/10 shrink-0"
                      style={{ backgroundColor: primaryColor }}
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--ink)] truncate">
                        {g.name}
                      </span>
                      {g.care_status === 'in_laundry' && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--surface)] text-muted shrink-0">
                          <Droplets size={9} /> In laundry
                        </span>
                      )}
                      {g.care_status === 'needs_refresh' && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                          <Wind size={9} /> Refresh
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted m-0 mt-0.5 truncate">
                      {g.brand ? `${g.brand} · ` : ''}
                      {g.fabric}
                      {g.colors.length > 0 ? ` · ${g.colors.join(', ')}` : ''}
                    </p>
                  </div>

                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                        : 'bg-white border-[var(--border-strong)] text-transparent'
                    }`}
                  >
                    <Check size={12} strokeWidth={2.5} />
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-3.5 py-2.5 border-t border-[var(--border)] bg-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-medium text-muted tabular-nums">
              {selectedGarments.length} / {maxSelection} selected
            </span>
            {selectedGarments.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-xs font-medium text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
              >
                Clear
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="tansu-btn tansu-btn-primary px-4 py-1.5 text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
