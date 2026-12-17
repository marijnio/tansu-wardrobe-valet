import React, { useEffect, useState } from 'react';
import {
  X,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  Maximize2,
} from 'lucide-react';
import type { ValetPublicConfig } from '@tansu/shared';
import { api } from '../api/client';
import { useValet } from '../context/ValetContext';
import {
  VALET_POSE_META,
  VALET_POSE_ORDER,
  getValetAvatarUrl,
} from '../utils/valetPoses';
import { ValetPortrait } from './ValetPortrait';

const DIRECTION_MAX_LENGTH = 600;

const QUICK_INSPIRATION_CHIPS = [
  'Favor earth tones & neutrals',
  'Keep silhouettes relaxed',
  'More polished for office days',
  'Prioritize rain-safe fabrics',
  'Avoid loud graphics or logos',
  'Be stricter on duplicate purchases',
];

interface ValetDirectionModalProps {
  valet: ValetPublicConfig;
  isPrimary: boolean;
  canHide: boolean;
  nextActiveValetName?: string;
  llmConfigured?: boolean;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}

export function ValetDirectionModal({
  valet,
  isPrimary,
  canHide,
  nextActiveValetName,
  llmConfigured,
  onClose,
  onSaved,
}: ValetDirectionModalProps) {
  const { openPortraitLightbox } = useValet();
  const [directionNotes, setDirectionNotes] = useState(
    valet.direction_notes ?? ''
  );
  const [hidden, setHidden] = useState(Boolean(valet.hidden));
  const [basePersona, setBasePersona] = useState<string>('');
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [showBasePersona, setShowBasePersona] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingDetail(true);
    api
      .getValetPreferences(valet.id)
      .then((res) => {
        if (cancelled) return;
        setBasePersona(res.base_persona);
        setDirectionNotes(res.preference.direction_notes);
        setHidden(res.preference.hidden);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load valet direction'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [valet.id]);

  const handleAddChip = (chip: string) => {
    const trimmed = directionNotes.trim();
    if (trimmed.toLowerCase().includes(chip.toLowerCase())) return;
    const next = trimmed ? `${trimmed} · ${chip}` : chip;
    if (next.length > DIRECTION_MAX_LENGTH) return;
    setDirectionNotes(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await api.updateValetPreferences(valet.id, {
        direction_notes: directionNotes.trim(),
        hidden,
      });
      const msg = res.primary_reassigned
        ? `${valet.name} benched. Primary valet switched to ${nextActiveValetName ?? 'next active valet'}.`
        : hidden
        ? `${valet.name} saved and benched.`
        : `Updated styling direction for ${valet.name}.`;
      await onSaved(msg);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save valet direction'
      );
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setError(null);
    setSaving(true);
    try {
      await api.resetValetPreferences(valet.id);
      await onSaved(`Reset ${valet.name} to developer defaults.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to reset valet direction'
      );
      setSaving(false);
    }
  };

  const hasCustomizations =
    directionNotes.trim().length > 0 ||
    hidden ||
    Boolean(valet.direction_notes?.trim()) ||
    Boolean(valet.hidden);

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="tansu-modal w-full max-w-xl max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 mb-4 soft-divider">
          <div className="flex items-center gap-3.5 min-w-0">
            <ValetPortrait
              valet={valet}
              state="default"
              surface="valet-accent"
              allowPoseBrowse
              className="w-16 h-20 px-1 pt-1 pb-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: valet.theme.accent }}
                />
                <h2 className="text-lg font-semibold m-0 truncate">
                  {valet.name}
                </h2>
                {isPrimary && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--surface)] text-[var(--ink)] font-medium">
                    Primary
                  </span>
                )}
              </div>
              <p className="text-xs text-muted m-0 mt-0.5">{valet.tagline}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="tansu-btn tansu-btn-secondary p-2 shrink-0"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* All Poses Gallery */}
        <div className="mb-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-medium text-[var(--ink)]">
              Poses ({VALET_POSE_ORDER.length})
            </span>
            <span className="text-[11px] text-muted">
              Tap any pose to enlarge
            </span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {VALET_POSE_ORDER.map((poseState) => {
              const meta = VALET_POSE_META[poseState];
              return (
                <button
                  key={poseState}
                  type="button"
                  onClick={() =>
                    openPortraitLightbox(valet, poseState, {
                      allowPoseBrowse: true,
                    })
                  }
                  aria-label={`View ${valet.name} (${meta.label}) portrait larger`}
                  className="group valet-portrait-trigger rounded-xl p-1.5 pb-2 flex flex-col items-center gap-1.5 text-center cursor-zoom-in border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface)]/70"
                >
                  <div
                    className="relative w-full aspect-[4/5] rounded-lg px-1 pt-1 pb-0 flex items-end justify-center overflow-hidden"
                    style={{
                      backgroundColor: valet.theme.surface,
                      border: '1px solid rgba(17, 24, 39, 0.06)',
                    }}
                  >
                    <img
                      src={getValetAvatarUrl(valet.id, poseState)}
                      alt={`${valet.name} — ${meta.label}`}
                      className="valet-portrait-img w-full h-full object-contain object-bottom block transition-transform duration-200 group-hover:scale-[1.04]"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1 w-4.5 h-4.5 rounded-full bg-white/85 text-[var(--ink)] border border-black/10 shadow-xs flex items-center justify-center pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
                    >
                      <Maximize2 size={9} />
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--ink)] leading-tight truncate w-full">
                    {meta.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Collapsible Base Personality */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowBasePersona((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[var(--ink)] cursor-pointer hover:bg-[var(--surface)]/60 transition-colors"
            >
              <span>View base personality</span>
              {showBasePersona ? (
                <ChevronUp size={14} className="text-muted" />
              ) : (
                <ChevronDown size={14} className="text-muted" />
              )}
            </button>
            {showBasePersona && (
              <div className="px-3.5 pb-3 pt-1 border-t border-[var(--border)] space-y-1.5">
                <p className="text-[11px] text-muted m-0">
                  Your direction is layered on top of this core persona so{' '}
                  {valet.name} keeps their voice.
                </p>
                <p className="text-xs leading-relaxed text-[var(--ink)] m-0">
                  {loadingDetail
                    ? 'Loading persona...'
                    : basePersona || valet.tagline}
                </p>
              </div>
            )}
          </div>

          {/* Styling Direction */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="valet-direction-notes"
                className="block text-xs font-medium text-[var(--ink)]"
              >
                Your styling direction
              </label>
              <span className="text-[11px] text-muted tabular-nums">
                {directionNotes.length}/{DIRECTION_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="valet-direction-notes"
              rows={4}
              maxLength={DIRECTION_MAX_LENGTH}
              value={directionNotes}
              onChange={(e) => setDirectionNotes(e.target.value)}
              placeholder="e.g. Lean more smart-casual than workwear, favor earth tones and textured knitwear, avoid distressed denim or shorts for evening."
              className="tansu-input px-3.5 py-2.5 text-sm leading-relaxed"
            />

            {/* Quick inspiration chips */}
            <div className="mt-2.5">
              <p className="text-[11px] text-muted m-0 mb-1.5 inline-flex items-center gap-1">
                <Sparkles size={11} /> Quick inspiration (tap to append):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_INSPIRATION_CHIPS.map((chip) => {
                  const alreadyAdded = directionNotes
                    .toLowerCase()
                    .includes(chip.toLowerCase());
                  return (
                    <button
                      key={chip}
                      type="button"
                      disabled={
                        alreadyAdded ||
                        directionNotes.trim().length + chip.length + 3 >
                          DIRECTION_MAX_LENGTH
                      }
                      onClick={() => handleAddChip(chip)}
                      className={`text-[11px] px-2.5 py-1 rounded-full border transition-colors ${
                        alreadyAdded
                          ? 'bg-[var(--surface)] border-[var(--border)] text-muted opacity-60 cursor-default'
                          : 'bg-[var(--bg)] border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer'
                      }`}
                    >
                      + {chip}
                    </button>
                  );
                })}
              </div>
            </div>

            {llmConfigured === false && (
              <p className="text-[11px] text-muted mt-2.5 mb-0">
                Direction notes guide AI recommendations when an LLM provider is
                configured.
              </p>
            )}
          </div>

          {/* Roster Visibility */}
          <div className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] space-y-1.5">
            <label
              className={`flex items-start gap-2.5 ${
                !canHide && !hidden ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                checked={hidden}
                disabled={!canHide && !hidden}
                onChange={(e) => setHidden(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[var(--accent)] rounded"
              />
              <span className="text-xs leading-snug">
                <strong className="font-semibold text-[var(--ink)] block">
                  Bench this valet (hide from Call-In picker)
                </strong>
                <span className="text-muted block mt-0.5">
                  Keeps this valet out of your quick switcher while preserving
                  past outfit history.
                </span>
              </span>
            </label>

            {!canHide && !hidden && (
              <p className="text-[11px] text-muted m-0 pl-6.5">
                At least one valet must stay active.
              </p>
            )}

            {isPrimary && hidden && nextActiveValetName && (
              <p className="text-[11px] text-[var(--ink)] font-medium m-0 pl-6.5">
                Saving will switch your primary valet to {nextActiveValetName}.
              </p>
            )}
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
              {error}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between pt-2 gap-3">
            {hasCustomizations ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleReset}
                className="tansu-btn tansu-btn-ghost px-3 py-2 text-xs"
              >
                <RotateCcw size={13} /> Reset to default
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
              >
                {saving ? 'Saving...' : 'Save direction'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
