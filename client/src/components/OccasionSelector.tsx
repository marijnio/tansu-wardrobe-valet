import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  Tag,
  X,
} from 'lucide-react';
import {
  DEFAULT_OCCASION_OPTIONS,
  OCCASION_GROUPS,
  getOccasionDescription,
} from '@tansu/shared';

interface OccasionSelectorProps {
  occasion: string;
  cachedOccasions: string[];
  savedOccasions: string[];
  dateHint: string;
  savingPreset: boolean;
  onSelect: (occasion: string) => void;
  onSavePreset: () => Promise<void> | void;
  onRemovePreset: (occasion: string) => Promise<void> | void;
  onInvalidCustom?: (message: string) => void;
}

export function OccasionSelector({
  occasion,
  cachedOccasions,
  savedOccasions,
  dateHint,
  savingPreset,
  onSelect,
  onSavePreset,
  onRemovePreset,
  onInvalidCustom,
}: OccasionSelectorProps) {
  const [open, setOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const builtInNames = DEFAULT_OCCASION_OPTIONS.map((o) => o.name as string);
  const isCustomActive =
    !builtInNames.includes(occasion) && !savedOccasions.includes(occasion);
  const isActiveCached = cachedOccasions.includes(occasion);
  const activeDescription = getOccasionDescription(occasion);

  const handleChoose = (next: string) => {
    onSelect(next);
    setOpen(false);
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customDraft.trim();
    if (!trimmed) return;
    if (trimmed.length > 200) {
      onInvalidCustom?.('Keep your day description under 200 characters.');
      return;
    }
    onSelect(trimmed);
    setCustomDraft('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={
          activeDescription
            ? `${occasion} — ${activeDescription}`
            : occasion
        }
        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs bg-white border transition-colors cursor-pointer ${
          open
            ? 'border-[var(--ink)] text-[var(--ink)] shadow-xs'
            : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
        }`}
      >
        <Tag size={12} className="text-muted shrink-0" />
        <span className="text-muted font-normal hidden sm:inline">Occasion</span>
        <span className="font-semibold max-w-[160px] truncate">
          {occasion}
        </span>
        {isActiveCached && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0"
            title={`Cached for ${dateHint}`}
          />
        )}
        <ChevronDown
          size={13}
          className={`text-muted shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose occasion"
          className="absolute left-0 lg:left-auto lg:right-0 mt-2 z-40 w-[min(92vw,540px)] max-h-[78vh] overflow-y-auto rounded-2xl bg-white border border-[var(--border)] shadow-xl p-4 space-y-4"
        >
          {/* Grouped built-in occasions */}
          {OCCASION_GROUPS.map((group) => {
            const items = DEFAULT_OCCASION_OPTIONS.filter(
              (o) => o.group === group
            );
            return (
              <div key={group} className="space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted m-0 px-1">
                  {group}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {items.map((item) => {
                    const selected = occasion === item.name;
                    const cached = cachedOccasions.includes(item.name);
                    return (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() => handleChoose(item.name)}
                        title={
                          cached
                            ? `Cached for ${dateHint} — no tokens needed`
                            : item.description
                        }
                        className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                          selected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--ink)]'
                            : 'bg-[var(--bg)]/60 border-transparent hover:bg-[var(--surface)] hover:border-[var(--border)] text-[var(--ink)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold leading-tight">
                            <span>{item.name}</span>
                            {cached && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0"
                                title={`Cached for ${dateHint}`}
                              />
                            )}
                          </div>
                          <p className="text-[11px] text-muted m-0 mt-0.5 leading-snug">
                            {item.description}
                          </p>
                        </div>
                        {selected && (
                          <Check
                            size={13}
                            className="text-[var(--accent)] shrink-0 mt-0.5"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Saved custom presets */}
          {savedOccasions.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted m-0 px-1">
                Saved custom
              </p>
              <div className="flex flex-wrap gap-1.5">
                {savedOccasions.map((occ) => {
                  const selected = occasion === occ;
                  const cached = cachedOccasions.includes(occ);
                  return (
                    <span
                      key={occ}
                      className={`inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full text-xs font-medium transition-colors ${
                        selected
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'bg-[var(--surface)] text-[var(--ink)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleChoose(occ)}
                        className="inline-flex items-center gap-1.5 cursor-pointer bg-transparent border-0 p-0 text-inherit font-inherit"
                      >
                        <span className="max-w-[180px] truncate">{occ}</span>
                        {cached && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              selected
                                ? 'bg-[var(--accent-ink)]'
                                : 'bg-[var(--accent)]'
                            }`}
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onRemovePreset(occ)}
                        aria-label={`Remove ${occ}`}
                        title="Remove saved preset"
                        className="p-0.5 rounded-full hover:bg-black/10 cursor-pointer bg-transparent border-0 text-inherit opacity-70 hover:opacity-100"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Custom occasion footer */}
          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            {isCustomActive && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--accent-soft)] text-xs">
                <span className="truncate font-medium text-[var(--ink)]">
                  Custom: {occasion}
                </span>
                {occasion.length <= 120 && (
                  <button
                    type="button"
                    disabled={savingPreset}
                    onClick={() => void onSavePreset()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-white border border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)] cursor-pointer shrink-0"
                  >
                    <Bookmark size={11} />
                    <span>{savingPreset ? 'Saving...' : 'Save preset'}</span>
                  </button>
                )}
              </div>
            )}

            <form
              onSubmit={handleCustomSubmit}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
                maxLength={200}
                placeholder="Or describe a custom day (e.g. Kids at home, gallery opening)"
                className="tansu-input flex-1 text-xs bg-[var(--bg)]/50 py-1.5"
              />
              <button
                type="submit"
                disabled={!customDraft.trim()}
                className="tansu-btn tansu-btn-primary px-3 py-1.5 text-xs shrink-0"
              >
                Set
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
