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
  type GarmentCategory,
  type GarmentCondition,
  type GarmentSilhouette,
  type GarmentWarmth,
  type LaundryStatus,
} from '@tansu/shared';
import { api } from '../api/client';
import {
  describeBulkPatch,
  formatBulkPatchSummary,
  summarizeNumericSelection,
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
    const laundry = summarizeSelectionField(
      garments,
      (g) => g.laundry_status,
      (val) =>
        val === 'clean'
          ? 'Clean'
          : val === 'needs_wash'
          ? 'Needs wash'
          : 'Not tracked'
    );
    const wearsSinceWash = summarizeNumericSelection(
      garments,
      (g) => g.wears_since_wash,
      'Not tracked'
    );
    const maxWears = summarizeNumericSelection(
      garments,
      (g) => g.max_wears_before_wash
    );
    const wearCount = summarizeNumericSelection(garments, (g) => g.wear_count);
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
      laundry,
      wearsSinceWash,
      maxWears,
      wearCount,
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

  const [laundryEnabled, setLaundryEnabled] = useState(false);
  const [laundryValue, setLaundryValue] = useState<LaundryStatus | ''>(
    summaries.laundry.uniformValue ?? 'clean'
  );

  const [wearsSinceWashEnabled, setWearsSinceWashEnabled] = useState(false);
  const [wearsSinceWashMode, setWearsSinceWashMode] = useState<'set' | 'clear'>(
    'set'
  );
  const [wearsSinceWashInput, setWearsSinceWashInput] = useState<string>(
    summaries.wearsSinceWash.min !== null &&
      summaries.wearsSinceWash.min === summaries.wearsSinceWash.max &&
      summaries.wearsSinceWash.untrackedCount === 0
      ? String(summaries.wearsSinceWash.min)
      : '0'
  );

  const [maxWearsEnabled, setMaxWearsEnabled] = useState(false);
  const [maxWearsInput, setMaxWearsInput] = useState<string>(
    summaries.maxWears.min !== null &&
      summaries.maxWears.min === summaries.maxWears.max
      ? String(summaries.maxWears.min)
      : '3'
  );

  const [wearCountEnabled, setWearCountEnabled] = useState(false);
  const [wearCountMode, setWearCountMode] = useState<'set' | 'delta'>('set');
  const [wearCountInput, setWearCountInput] = useState<string>(
    summaries.wearCount.min !== null &&
      summaries.wearCount.min === summaries.wearCount.max
      ? String(summaries.wearCount.min)
      : '0'
  );
  const [wearCountDeltaInput, setWearCountDeltaInput] = useState<string>('1');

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

  const deltaNumber = useMemo(() => {
    const trimmed = wearCountDeltaInput.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < -10000 || n > 10000) return null;
    return n;
  }, [wearCountDeltaInput]);

  const deltaPreview = useMemo(() => {
    if (
      deltaNumber === null ||
      summaries.wearCount.min === null ||
      summaries.wearCount.max === null
    ) {
      return null;
    }
    const nextMin = Math.max(0, summaries.wearCount.min + deltaNumber);
    const nextMax = Math.max(0, summaries.wearCount.max + deltaNumber);
    if (summaries.wearCount.min === summaries.wearCount.max) {
      return `${summaries.wearCount.min} → ${nextMin}`;
    }
    return `${summaries.wearCount.min}–${summaries.wearCount.max} → ${nextMin}–${nextMax}`;
  }, [deltaNumber, summaries.wearCount.max, summaries.wearCount.min]);

  const { patch, validationError } = useMemo<{
    patch: BulkGarmentPatch;
    validationError: string | null;
  }>(() => {
    const nextPatch: BulkGarmentPatch = {};

    if (conditionEnabled) {
      nextPatch.condition = conditionValue ? conditionValue : null;
    }

    if (laundryEnabled) {
      nextPatch.laundry_status = laundryValue ? laundryValue : null;
    }

    if (wearsSinceWashEnabled) {
      if (wearsSinceWashMode === 'clear') {
        nextPatch.wears_since_wash = null;
      } else {
        const trimmed = wearsSinceWashInput.trim();
        const n = Number(trimmed);
        if (!trimmed || !Number.isInteger(n) || n < 0 || n > 10000) {
          return {
            patch: nextPatch,
            validationError:
              'Wears since wash must be a whole number from 0 to 10,000.',
          };
        }
        nextPatch.wears_since_wash = n;
      }
    }

    if (maxWearsEnabled) {
      const trimmed = maxWearsInput.trim();
      const n = Number(trimmed);
      if (!trimmed || !Number.isInteger(n) || n < 1 || n > 60) {
        return {
          patch: nextPatch,
          validationError: 'Wears / wash must be a whole number from 1 to 60.',
        };
      }
      nextPatch.max_wears_before_wash = n;
    }

    if (wearCountEnabled) {
      if (wearCountMode === 'set') {
        const trimmed = wearCountInput.trim();
        const n = Number(trimmed);
        if (!trimmed || !Number.isInteger(n) || n < 0 || n > 100000) {
          return {
            patch: nextPatch,
            validationError:
              'Total wears must be a whole number from 0 to 100,000.',
          };
        }
        nextPatch.wear_count = n;
      } else {
        const trimmed = wearCountDeltaInput.trim();
        const n = Number(trimmed);
        if (!trimmed || !Number.isInteger(n) || n < -10000 || n > 10000) {
          return {
            patch: nextPatch,
            validationError:
              'Wear count adjustment must be a whole number between -10,000 and +10,000.',
          };
        }
        nextPatch.wear_count_delta = n;
      }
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
    categoryEnabled,
    categoryValue,
    conditionEnabled,
    conditionValue,
    laundryEnabled,
    laundryValue,
    maxWearsEnabled,
    maxWearsInput,
    silhouetteEnabled,
    silhouetteValue,
    sizeClear,
    sizeEnabled,
    sizeValue,
    warmthEnabled,
    warmthValue,
    wearCountDeltaInput,
    wearCountEnabled,
    wearCountInput,
    wearCountMode,
    wearsSinceWashEnabled,
    wearsSinceWashInput,
    wearsSinceWashMode,
    weatherSensitiveEnabled,
    weatherSensitiveValue,
  ]);

  const changeLabels = useMemo(
    () => describeBulkPatch(patch, { customCategories }),
    [customCategories, patch]
  );
  const hasAnyEnabledField =
    conditionEnabled ||
    laundryEnabled ||
    wearsSinceWashEnabled ||
    maxWearsEnabled ||
    wearCountEnabled ||
    extraActiveCount > 0;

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
              Condition, cleanliness &amp; wears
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

            {/* Cleanliness */}
            <BulkFieldCard
              label="Cleanliness"
              summary={summaries.laundry.summary}
              enabled={laundryEnabled}
              onToggle={setLaundryEnabled}
            >
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { value: 'clean', label: 'Clean' },
                    { value: 'needs_wash', label: 'Needs wash' },
                    { value: '', label: 'Not tracked' },
                  ] as const
                ).map((opt) => {
                  const active = laundryValue === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={!laundryEnabled || saving}
                      onClick={() => setLaundryValue(opt.value)}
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
                {laundryValue === 'clean'
                  ? 'Marking Clean resets wears since wash to 0 (unless overridden below) and stamps last washed.'
                  : laundryValue === ''
                  ? 'Setting Not tracked also clears wears since wash.'
                  : 'Moves pieces into the laundry basket without changing wears since wash.'}
              </p>
            </BulkFieldCard>

            {/* Wears since wash */}
            <BulkFieldCard
              label="Wears since wash"
              summary={summaries.wearsSinceWash.summary}
              enabled={wearsSinceWashEnabled}
              onToggle={setWearsSinceWashEnabled}
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] shrink-0">
                  <button
                    type="button"
                    disabled={!wearsSinceWashEnabled || saving}
                    onClick={() => setWearsSinceWashMode('set')}
                    className={`px-3 py-1.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors ${
                      wearsSinceWashMode === 'set'
                        ? 'bg-white text-[var(--ink)] shadow-2xs'
                        : 'bg-transparent text-muted'
                    }`}
                  >
                    Set number
                  </button>
                  <button
                    type="button"
                    disabled={!wearsSinceWashEnabled || saving}
                    onClick={() => setWearsSinceWashMode('clear')}
                    className={`px-3 py-1.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors ${
                      wearsSinceWashMode === 'clear'
                        ? 'bg-white text-[var(--ink)] shadow-2xs'
                        : 'bg-transparent text-muted'
                    }`}
                  >
                    Clear (Not tracked)
                  </button>
                </div>

                {wearsSinceWashMode === 'set' && (
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step={1}
                    disabled={!wearsSinceWashEnabled || saving}
                    value={wearsSinceWashInput}
                    onChange={(e) => setWearsSinceWashInput(e.target.value)}
                    aria-label="Wears since wash number"
                    className="tansu-input px-3 py-1.5 text-sm tabular-nums bg-white sm:max-w-[160px]"
                  />
                )}
              </div>
            </BulkFieldCard>

            {/* Wears / wash */}
            <BulkFieldCard
              label="Wears / wash"
              summary={summaries.maxWears.summary}
              enabled={maxWearsEnabled}
              onToggle={setMaxWearsEnabled}
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  disabled={!maxWearsEnabled || saving}
                  value={maxWearsInput}
                  onChange={(e) => setMaxWearsInput(e.target.value)}
                  aria-label="Wears before wash"
                  className="tansu-input px-3 py-1.5 text-sm tabular-nums bg-white max-w-[140px]"
                />
                <span className="text-xs text-muted">
                  wears before wash (1–60)
                </span>
              </div>
            </BulkFieldCard>

            {/* Total wears */}
            <BulkFieldCard
              label="Total wears"
              summary={summaries.wearCount.summary}
              enabled={wearCountEnabled}
              onToggle={setWearCountEnabled}
            >
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="inline-flex p-0.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] shrink-0">
                    <button
                      type="button"
                      disabled={!wearCountEnabled || saving}
                      onClick={() => setWearCountMode('set')}
                      className={`px-3 py-1.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors ${
                        wearCountMode === 'set'
                          ? 'bg-white text-[var(--ink)] shadow-2xs'
                          : 'bg-transparent text-muted'
                      }`}
                    >
                      Set exact
                    </button>
                    <button
                      type="button"
                      disabled={!wearCountEnabled || saving}
                      onClick={() => setWearCountMode('delta')}
                      className={`px-3 py-1.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors ${
                        wearCountMode === 'delta'
                          ? 'bg-white text-[var(--ink)] shadow-2xs'
                          : 'bg-transparent text-muted'
                      }`}
                    >
                      Adjust (+ / −)
                    </button>
                  </div>

                  {wearCountMode === 'set' ? (
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step={1}
                      disabled={!wearCountEnabled || saving}
                      value={wearCountInput}
                      onChange={(e) => setWearCountInput(e.target.value)}
                      aria-label="Total wears exact value"
                      className="tansu-input px-3 py-1.5 text-sm tabular-nums bg-white sm:max-w-[160px]"
                    />
                  ) : (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <input
                        type="number"
                        min={-10000}
                        max={10000}
                        step={1}
                        disabled={!wearCountEnabled || saving}
                        value={wearCountDeltaInput}
                        onChange={(e) => setWearCountDeltaInput(e.target.value)}
                        aria-label="Total wears adjustment"
                        className="tansu-input px-3 py-1.5 text-sm tabular-nums bg-white !w-28"
                      />
                      {[-1, 1, 5].map((step) => (
                        <button
                          key={step}
                          type="button"
                          disabled={!wearCountEnabled || saving}
                          onClick={() =>
                            setWearCountDeltaInput(String((deltaNumber ?? 0) + step))
                          }
                          className="px-2.5 py-1.5 rounded-xl text-xs font-medium bg-[var(--bg)] border border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer tabular-nums"
                        >
                          {step > 0 ? `+${step}` : step}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {wearCountMode === 'set' && wearCountInput.trim() === '0' && (
                  <p className="text-[11px] text-muted m-0">
                    Setting total wears to 0 will also clear the last worn date.
                  </p>
                )}
                {wearCountMode === 'delta' && deltaPreview && (
                  <p className="text-[11px] text-muted m-0 tabular-nums">
                    Clamped at 0 · Preview: {deltaPreview}
                  </p>
                )}
              </div>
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
