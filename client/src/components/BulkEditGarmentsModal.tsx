import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, X } from 'lucide-react';
import {
  GARMENT_CONDITIONS,
  GARMENT_CONDITION_LABELS,
  GARMENT_SILHOUETTES,
  GARMENT_WARMTHS,
  getCategoryLabel,
  getConditionLabel,
  type BulkGarmentPatch,
  type BulkUpdateGarmentsResponse,
  type CategoryOption,
  type CustomCategory,
  type Garment,
  type GarmentCareStatus,
  type GarmentCategory,
  type GarmentCondition,
  type GarmentSilhouette,
  type GarmentWarmth,
} from '@tansu/shared';
import { api } from '../api/client';
import {
  describeBulkPatch,
  formatBulkPatchSummary,
  summarizeSelectionField,
} from '../utils/bulkGarments';
import { capitalize } from '../utils/garmentDisplay';

interface BulkEditGarmentsModalProps {
  garments: Garment[];
  customCategories?: CustomCategory[];
  activeCategories: CategoryOption[];
  onClose: () => void;
  onApplied: (res: BulkUpdateGarmentsResponse, summary: string) => void;
}

interface FieldCardProps {
  label: string;
  summary: string;
  enabled: boolean;
  onToggle: (next: boolean) => void;
  children: React.ReactNode;
}

function BulkFieldCard({
  label,
  summary,
  enabled,
  onToggle,
  children,
}: FieldCardProps) {
  return (
    <div
      className={`rounded-2xl border p-3.5 transition-colors ${
        enabled
          ? 'border-[var(--accent)] bg-white shadow-2xs'
          : 'border-[var(--border)] bg-[var(--bg)]/65'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none min-w-0">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onToggle(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)] rounded shrink-0 cursor-pointer"
          />
          <span className="text-xs font-semibold text-[var(--ink)]">
            {label}
          </span>
        </label>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] text-muted truncate tabular-nums">
            {summary}
          </span>
          {!enabled && (
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white border border-[var(--border)] text-muted shrink-0">
              Leave unchanged
            </span>
          )}
        </div>
      </div>

      <div className={`mt-2.5 ${enabled ? '' : 'opacity-55 pointer-events-none'}`}>
        {children}
      </div>
    </div>
  );
}

export function BulkEditGarmentsModal({
  garments,
  customCategories,
  activeCategories,
  onClose,
  onApplied,
}: BulkEditGarmentsModalProps) {
  const count = garments.length;

  const summaries = useMemo(() => {
    const condition = summarizeSelectionField(
      garments,
      (g) => g.condition,
      (val) => getConditionLabel(val) ?? 'Not specified'
    );
    const careStatus = summarizeSelectionField(
      garments,
      (g) => g.care_status,
      (val) =>
        val === 'ready'
          ? 'Ready to wear'
          : val === 'needs_refresh'
          ? 'Needs refreshing'
          : 'In laundry'
    );
    const category = summarizeSelectionField(
      garments,
      (g) => g.category,
      (val) => getCategoryLabel(val, customCategories)
    );
    const warmth = summarizeSelectionField(
      garments,
      (g) => g.warmth,
      (val) => capitalize(val)
    );
    const silhouette = summarizeSelectionField(
      garments,
      (g) => g.silhouette,
      (val) => capitalize(val)
    );
    const weatherSensitive = summarizeSelectionField(
      garments,
      (g) => g.weather_sensitive,
      (val) => (val ? 'Delicate' : 'Standard')
    );
    const brand = summarizeSelectionField(
      garments,
      (g) => g.brand ?? '',
      (val) => val || 'Not specified'
    );
    const size = summarizeSelectionField(
      garments,
      (g) => g.size ?? '',
      (val) => val || 'Not specified'
    );

    return {
      condition,
      careStatus,
      category,
      warmth,
      silhouette,
      weatherSensitive,
      brand,
      size,
    };
  }, [customCategories, garments]);

  // Primary fields
  const [conditionEnabled, setConditionEnabled] = useState(false);
  const [conditionValue, setConditionValue] = useState<GarmentCondition | ''>(
    summaries.condition.uniformValue ?? ''
  );

  const [careStatusEnabled, setCareStatusEnabled] = useState(false);
  const [careStatusValue, setCareStatusValue] = useState<GarmentCareStatus>(
    summaries.careStatus.uniformValue ?? 'ready'
  );

  // More fields (collapsible)
  const [moreOpen, setMoreOpen] = useState(false);

  const [categoryEnabled, setCategoryEnabled] = useState(false);
  const [categoryValue, setCategoryValue] = useState<GarmentCategory>(
    summaries.category.uniformValue ?? activeCategories[0]?.id ?? 't-shirts'
  );

  const [warmthEnabled, setWarmthEnabled] = useState(false);
  const [warmthValue, setWarmthValue] = useState<GarmentWarmth>(
    summaries.warmth.uniformValue ?? 'mid'
  );

  const [silhouetteEnabled, setSilhouetteEnabled] = useState(false);
  const [silhouetteValue, setSilhouetteValue] = useState<GarmentSilhouette>(
    summaries.silhouette.uniformValue ?? 'relaxed'
  );

  const [weatherSensitiveEnabled, setWeatherSensitiveEnabled] = useState(false);
  const [weatherSensitiveValue, setWeatherSensitiveValue] = useState<boolean>(
    summaries.weatherSensitive.uniformValue ?? true
  );

  const [brandEnabled, setBrandEnabled] = useState(false);
  const [brandClear, setBrandClear] = useState(false);
  const [brandValue, setBrandValue] = useState<string>(
    summaries.brand.uniformValue ?? ''
  );

  const [sizeEnabled, setSizeEnabled] = useState(false);
  const [sizeClear, setSizeClear] = useState(false);
  const [sizeValue, setSizeValue] = useState<string>(
    summaries.size.uniformValue ?? ''
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const extraActiveCount =
    Number(categoryEnabled) +
    Number(warmthEnabled) +
    Number(silhouetteEnabled) +
    Number(weatherSensitiveEnabled) +
    Number(brandEnabled) +
    Number(sizeEnabled);

  const { patch, validationError } = useMemo<{
    patch: BulkGarmentPatch;
    validationError: string | null;
  }>(() => {
    const nextPatch: BulkGarmentPatch = {};

    if (conditionEnabled) {
      nextPatch.condition = conditionValue ? conditionValue : null;
    }

    if (careStatusEnabled) {
      nextPatch.care_status = careStatusValue;
    }

    if (categoryEnabled) {
      nextPatch.category = categoryValue;
    }
    if (warmthEnabled) {
      nextPatch.warmth = warmthValue;
    }
    if (silhouetteEnabled) {
      nextPatch.silhouette = silhouetteValue;
    }
    if (weatherSensitiveEnabled) {
      nextPatch.weather_sensitive = weatherSensitiveValue;
    }
    if (brandEnabled) {
      if (brandClear) {
        nextPatch.brand = null;
      } else {
        const trimmed = brandValue.trim();
        if (!trimmed) {
          return {
            patch: nextPatch,
            validationError:
              'Enter a brand name or select "Clear brand" to remove it.',
          };
        }
        nextPatch.brand = trimmed;
      }
    }
    if (sizeEnabled) {
      if (sizeClear) {
        nextPatch.size = null;
      } else {
        const trimmed = sizeValue.trim();
        if (!trimmed) {
          return {
            patch: nextPatch,
            validationError:
              'Enter a size or select "Clear size" to remove it.',
          };
        }
        nextPatch.size = trimmed;
      }
    }

    return { patch: nextPatch, validationError: null };
  }, [
    brandClear,
    brandEnabled,
    brandValue,
    careStatusEnabled,
    careStatusValue,
    categoryEnabled,
    categoryValue,
    conditionEnabled,
    conditionValue,
    silhouetteEnabled,
    silhouetteValue,
    sizeClear,
    sizeEnabled,
    sizeValue,
    warmthEnabled,
    warmthValue,
    weatherSensitiveEnabled,
    weatherSensitiveValue,
  ]);

  const changeLabels = useMemo(
    () => describeBulkPatch(patch, { customCategories }),
    [customCategories, patch]
  );
  const hasAnyEnabledField =
    conditionEnabled || careStatusEnabled || extraActiveCount > 0;

  const canSubmit =
    !saving &&
    count > 0 &&
    hasAnyEnabledField &&
    !validationError &&
    changeLabels.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) {
      if (validationError) setError(validationError);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await api.bulkUpdateGarments({
        ids: garments.map((g) => g.id),
        patch,
      });
      const summary = formatBulkPatchSummary(patch, { customCategories });
      onApplied(res, summary);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to apply bulk updates'
      );
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-edit-title"
        className="tansu-modal w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6"
      >
        <div className="flex items-center justify-between pb-3.5 mb-4 soft-divider">
          <div>
            <p className="text-xs font-medium text-muted m-0">
              Bulk edit · {count} {count === 1 ? 'piece' : 'pieces'} selected
            </p>
            <h2 id="bulk-edit-title" className="text-lg font-semibold m-0">
              Update selected wardrobe items
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="tansu-btn tansu-btn-secondary p-2"
            aria-label="Close bulk edit modal"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="text-xs text-muted m-0">
            Check the fields you want to modify. Unchecked fields stay untouched on every selected garment.
          </p>

          {/* Primary section */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted m-0">
              Condition &amp; care status
            </h3>

            {/* Condition */}
            <BulkFieldCard
              label="Condition"
              summary={summaries.condition.summary}
              enabled={conditionEnabled}
              onToggle={setConditionEnabled}
            >
              <select
                disabled={!conditionEnabled || saving}
                value={conditionValue}
                onChange={(e) =>
                  setConditionValue(e.target.value as GarmentCondition | '')
                }
                aria-label="Bulk condition value"
                className="tansu-input px-3 py-2 text-sm bg-white"
              >
                <option value="">Not specified (clear)</option>
                {GARMENT_CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {GARMENT_CONDITION_LABELS[c]}
                  </option>
                ))}
              </select>
            </BulkFieldCard>

            {/* Care status */}
            <BulkFieldCard
              label="Care status"
              summary={summaries.careStatus.summary}
              enabled={careStatusEnabled}
              onToggle={setCareStatusEnabled}
            >
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { value: 'ready', label: 'Ready to wear' },
                    { value: 'needs_refresh', label: 'Needs refreshing' },
                    { value: 'in_laundry', label: 'In laundry' },
                  ] as const
                ).map((opt) => {
                  const active = careStatusValue === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!careStatusEnabled || saving}
                      onClick={() => setCareStatusValue(opt.value)}
                      className={`px-3 py-2 rounded-xl text-xs font-medium border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                          : 'bg-white border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted m-0 mt-2">
                {careStatusValue === 'ready'
                  ? 'Marks pieces ready to wear in Daily Pull and Packing.'
                  : careStatusValue === 'needs_refresh'
                  ? 'Marks pieces as needing refreshing (e.g. steaming or airing out); still viable to wear today.'
                  : 'Marks pieces as in laundry and unavailable until marked ready.'}
              </p>
            </BulkFieldCard>
          </div>

          {/* Collapsible More fields */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setMoreOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface)]/70 cursor-pointer text-left transition-colors"
            >
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                <span>More fields (category, warmth, silhouette, brand, size)</span>
                {extraActiveCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--accent)] text-[var(--accent-ink)] tabular-nums">
                    {extraActiveCount} active
                  </span>
                )}
              </span>
              {moreOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>

            {moreOpen && (
              <div className="mt-3 space-y-3">
                {/* Category */}
                <BulkFieldCard
                  label="Category"
                  summary={summaries.category.summary}
                  enabled={categoryEnabled}
                  onToggle={setCategoryEnabled}
                >
                  <select
                    disabled={!categoryEnabled || saving}
                    value={categoryValue}
                    onChange={(e) =>
                      setCategoryValue(e.target.value as GarmentCategory)
                    }
                    aria-label="Bulk category value"
                    className="tansu-input px-3 py-2 text-sm bg-white"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </BulkFieldCard>

                {/* Warmth */}
                <BulkFieldCard
                  label="Warmth"
                  summary={summaries.warmth.summary}
                  enabled={warmthEnabled}
                  onToggle={setWarmthEnabled}
                >
                  <div className="grid grid-cols-3 gap-1.5">
                    {GARMENT_WARMTHS.map((w) => {
                      const active = warmthValue === w;
                      return (
                        <button
                          key={w}
                          type="button"
                          disabled={!warmthEnabled || saving}
                          onClick={() => setWarmthValue(w)}
                          className={`px-3 py-2 rounded-xl text-xs font-medium border capitalize cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                              : 'bg-white border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface)]'
                          }`}
                        >
                          {w}
                        </button>
                      );
                    })}
                  </div>
                </BulkFieldCard>

                {/* Silhouette */}
                <BulkFieldCard
                  label="Silhouette"
                  summary={summaries.silhouette.summary}
                  enabled={silhouetteEnabled}
                  onToggle={setSilhouetteEnabled}
                >
                  <select
                    disabled={!silhouetteEnabled || saving}
                    value={silhouetteValue}
                    onChange={(e) =>
                      setSilhouetteValue(e.target.value as GarmentSilhouette)
                    }
                    aria-label="Bulk silhouette value"
                    className="tansu-input px-3 py-2 text-sm capitalize bg-white"
                  >
                    {GARMENT_SILHOUETTES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </BulkFieldCard>

                {/* Weather-sensitive */}
                <BulkFieldCard
                  label="Weather sensitivity"
                  summary={summaries.weatherSensitive.summary}
                  enabled={weatherSensitiveEnabled}
                  onToggle={setWeatherSensitiveEnabled}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      {
                        value: true,
                        label: 'Delicate / protect from rain',
                      },
                      { value: false, label: 'Standard' },
                    ].map((opt) => {
                      const active = weatherSensitiveValue === opt.value;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          disabled={!weatherSensitiveEnabled || saving}
                          onClick={() => setWeatherSensitiveValue(opt.value)}
                          className={`px-3 py-2 rounded-xl text-xs font-medium border cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                              : 'bg-white border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </BulkFieldCard>

                {/* Brand */}
                <BulkFieldCard
                  label="Brand"
                  summary={summaries.brand.summary}
                  enabled={brandEnabled}
                  onToggle={setBrandEnabled}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <input
                      type="text"
                      maxLength={80}
                      disabled={!brandEnabled || brandClear || saving}
                      value={brandClear ? '' : brandValue}
                      onChange={(e) => setBrandValue(e.target.value)}
                      placeholder="e.g. Carhartt WIP"
                      aria-label="Bulk brand value"
                      className="tansu-input px-3 py-1.5 text-sm bg-white flex-1"
                    />
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer shrink-0 select-none">
                      <input
                        type="checkbox"
                        disabled={!brandEnabled || saving}
                        checked={brandClear}
                        onChange={(e) => setBrandClear(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[var(--accent)] rounded"
                      />
                      <span>Clear brand</span>
                    </label>
                  </div>
                </BulkFieldCard>

                {/* Size */}
                <BulkFieldCard
                  label="Size"
                  summary={summaries.size.summary}
                  enabled={sizeEnabled}
                  onToggle={setSizeEnabled}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <input
                      type="text"
                      maxLength={40}
                      disabled={!sizeEnabled || sizeClear || saving}
                      value={sizeClear ? '' : sizeValue}
                      onChange={(e) => setSizeValue(e.target.value)}
                      placeholder="e.g. M, 32x30, EU 43"
                      aria-label="Bulk size value"
                      className="tansu-input px-3 py-1.5 text-sm bg-white flex-1"
                    />
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer shrink-0 select-none">
                      <input
                        type="checkbox"
                        disabled={!sizeEnabled || saving}
                        checked={sizeClear}
                        onChange={(e) => setSizeClear(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[var(--accent)] rounded"
                      />
                      <span>Clear size</span>
                    </label>
                  </div>
                </BulkFieldCard>
              </div>
            )}
          </div>

          {hasAnyEnabledField && validationError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              {validationError}
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
              {error}
            </div>
          )}

          {/* Footer */}
          <div className="pt-3 soft-divider border-b-0 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-muted min-w-0">
              {changeLabels.length > 0 ? (
                <span className="truncate block">
                  Changes: {changeLabels.join(' · ')}
                </span>
              ) : (
                <span>Select at least one field above to apply.</span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
              >
                {saving ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    Applying...
                  </>
                ) : (
                  `Apply to ${count} ${count === 1 ? 'piece' : 'pieces'}`
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
