import React, { useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { useValet } from '../context/ValetContext';

const OCCASION_PRESETS = [
  'Everyday',
  'Dinner / Date',
  'Meeting / Office',
  'Wedding / Formal',
  'Rainy Commute',
  'Gym / Errands',
];

export function ValetCallInModal() {
  const {
    callInModalOpen,
    setCallInModalOpen,
    valets,
    primaryValet,
    activeValet,
    isCalledIn,
    callInValet,
    showToast,
  } = useValet();

  const [occasion, setOccasion] = useState('Dinner / Date');

  if (!callInModalOpen) return null;

  const handleSelect = (valetId: string) => {
    const picked = valets.find((v) => v.id === valetId);
    if (!picked) return;
    if (valetId === primaryValet?.id) {
      callInValet(null);
      showToast(`Returned to ${picked.name}.`);
    } else {
      callInValet(valetId, occasion);
      showToast(`${picked.name} called in for ${occasion}.`);
    }
    setCallInModalOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="manga-panel bg-[var(--bg)] w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-4 pb-3 mb-4 hairline-b">
          <div>
            <p className="font-mono-meta text-xs uppercase tracking-wider opacity-70 m-0">
              OCCASION CALL-IN
            </p>
            <h2 className="text-xl font-bold m-0 mt-0.5">
              Summon a Specialist Valet
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setCallInModalOpen(false)}
            className="manga-btn manga-btn-surface p-1.5"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mb-4">
          <label className="block font-mono-meta text-xs uppercase mb-1.5">
            Occasion Context
          </label>
          <div className="flex flex-wrap gap-1.5">
            {OCCASION_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setOccasion(preset)}
                className={`px-2.5 py-1 text-xs font-mono-meta border border-[var(--ink)] cursor-pointer ${
                  occasion === preset
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                    : 'bg-[var(--surface)] text-[var(--ink)]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {valets.map((v) => {
            const isPrimary = v.id === primaryValet?.id;
            const isCurrent = v.id === activeValet?.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => handleSelect(v.id)}
                className="text-left p-3 border border-[var(--ink)] flex items-start gap-3 cursor-pointer transition-transform hover:-translate-y-0.5"
                style={{
                  backgroundColor: v.theme.surface,
                  color: v.theme.ink,
                  boxShadow: isCurrent ? `3px 3px 0 ${v.theme.accent}` : undefined,
                }}
              >
                <img
                  src={`/api/valets/${v.id}/avatar/default`}
                  alt={v.name}
                  className="w-14 h-15 shrink-0 border"
                  style={{
                    borderColor: v.theme.ink,
                    backgroundColor: v.theme.bg,
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm uppercase">
                      {v.name}
                    </span>
                    <span
                      className="font-mono-meta text-[10px] px-1.5 py-0.5 border"
                      style={{
                        borderColor: v.theme.ink,
                        backgroundColor: isCurrent ? v.theme.accent : v.theme.bg,
                        color: isCurrent
                          ? v.theme.accentInk || '#FFFFFF'
                          : v.theme.ink,
                      }}
                    >
                      {isPrimary ? 'PRIMARY' : isCurrent ? 'ON CALL' : 'CALL IN'}
                    </span>
                  </div>
                  <p className="font-mono-meta text-[11px] opacity-80 mt-0.5 mb-1">
                    {v.tagline}
                  </p>
                  <p className="text-xs leading-snug m-0 opacity-90">
                    {v.microcopy.call_in_greeting}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {isCalledIn && primaryValet && (
          <div className="mt-4 pt-3 hairline-b border-b-0 flex justify-end">
            <button
              type="button"
              onClick={() => {
                callInValet(null);
                setCallInModalOpen(false);
                showToast(`Returned to ${primaryValet.name}.`);
              }}
              className="manga-btn manga-btn-surface px-3 py-1.5 text-xs"
            >
              <RotateCcw size={14} />
              Return to {primaryValet.name} (Primary)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
