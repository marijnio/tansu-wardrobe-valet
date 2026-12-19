import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { DEFAULT_OCCASIONS, getOccasionDescription } from '@tansu/shared';
import { useValet } from '../context/ValetContext';
import { ValetPortrait } from './ValetPortrait';

const OCCASION_PRESETS: readonly string[] = DEFAULT_OCCASIONS;

export function ValetCallInModal() {
  const navigate = useNavigate();
  const {
    callInModalOpen,
    setCallInModalOpen,
    visibleValets,
    primaryValet,
    activeValet,
    settings,
    isCalledIn,
    callInValet,
    showToast,
  } = useValet();

  const [occasion, setOccasion] = useState('Date Night');

  if (!callInModalOpen) return null;

  const presets = Array.from(
    new Set([...OCCASION_PRESETS, ...(settings?.custom_occasions ?? [])])
  );
  const resolvedOccasion = occasion.trim() || 'Everyday';

  const handleSelect = (valetId: string) => {
    const picked = visibleValets.find((v) => v.id === valetId);
    if (!picked) return;
    if (valetId === primaryValet?.id) {
      callInValet(null);
      showToast(`Returned to ${picked.name}.`);
    } else {
      callInValet(valetId, resolvedOccasion);
      showToast(`${picked.name} called in for ${resolvedOccasion}.`);
    }
    setCallInModalOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="tansu-modal w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 pb-4 mb-4 soft-divider">
          <div>
            <p className="text-xs font-medium text-muted m-0">
              Occasion call-in
            </p>
            <h2 className="text-lg font-semibold m-0 mt-0.5">
              Switch valet for a specific occasion
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setCallInModalOpen(false)}
            className="tansu-btn tansu-btn-secondary p-2"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mb-5 space-y-2.5">
          <label className="block text-xs font-medium text-muted">
            Occasion
          </label>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                title={getOccasionDescription(preset)}
                onClick={() => setOccasion(preset)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  occasion === preset
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-[var(--surface)] text-[var(--ink)] hover:opacity-85'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
          {getOccasionDescription(occasion) && (
            <p className="text-[11px] text-muted m-0">
              {getOccasionDescription(occasion)}
            </p>
          )}
          <input
            type="text"
            value={occasion}
            onChange={(e) => setOccasion(e.target.value)}
            maxLength={160}
            placeholder="Or describe a custom day (e.g. At home with kids, forest walk)"
            className="tansu-input w-full text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {visibleValets.map((v) => {
            const isPrimary = v.id === primaryValet?.id;
            const isCurrent = v.id === activeValet?.id;
            const isTuned = Boolean(v.direction_notes?.trim());
            return (
              <div
                key={v.id}
                onClick={() => handleSelect(v.id)}
                className="text-left p-3.5 rounded-2xl flex items-start gap-3.5 cursor-pointer transition-all hover:shadow-md"
                style={{
                  backgroundColor: v.theme.surface,
                  color: v.theme.ink,
                  border: isCurrent
                    ? `2px solid ${v.theme.accent}`
                    : '1px solid rgba(17, 24, 39, 0.08)',
                }}
              >
                <ValetPortrait
                  valet={v}
                  surface="white"
                  className="w-16 h-20 px-0.5 pt-0.5 pb-0"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelect(v.id);
                  }}
                  className="min-w-0 flex-1 text-left cursor-pointer bg-transparent border-0 p-0 text-inherit"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: v.theme.accent }}
                      />
                      {v.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {isTuned && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/80 font-medium">
                          Tuned
                        </span>
                      )}
                      <span
                        className="text-xs px-2 py-0.5 rounded-full font-medium"
                        style={{
                          backgroundColor: isCurrent ? v.theme.accent : '#FFFFFF',
                          color: isCurrent
                            ? v.theme.accentInk || '#FFFFFF'
                            : v.theme.ink,
                        }}
                      >
                        {isPrimary ? 'Primary' : isCurrent ? 'On call' : 'Call in'}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs opacity-70 mt-0.5 mb-1.5">
                    {v.tagline}
                  </p>
                  <p className="text-xs leading-snug m-0 opacity-90">
                    {v.microcopy.call_in_greeting}
                  </p>
                </button>
              </div>
            );
          })}
        </div>

        <div className="mt-5 pt-4 border-t border-[var(--border)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setCallInModalOpen(false);
              navigate('/settings');
            }}
            className="tansu-btn tansu-btn-ghost px-3 py-2 text-xs"
          >
            <SlidersHorizontal size={13} />
            Tune staff
          </button>

          {isCalledIn && primaryValet && (
            <button
              type="button"
              onClick={() => {
                callInValet(null);
                setCallInModalOpen(false);
                showToast(`Returned to ${primaryValet.name}.`);
              }}
              className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
            >
              <RotateCcw size={13} />
              Return to {primaryValet.name}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
