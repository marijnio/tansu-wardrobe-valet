import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CloudRain,
  Thermometer,
  Wind,
  RefreshCw,
  Plus,
  Sparkles,
  Droplets,
  Bookmark,
  X,
  BarChart3,
  Umbrella,
} from 'lucide-react';
import {
  DAY_WINDOW_RANGES,
  DEFAULT_AI_EXCLUDED_CATEGORIES,
  DEFAULT_OCCASIONS,
  OUTFIT_COUNT_OPTIONS,
  isActiveOccasion,
  summarizeWeatherWindow,
  type DailyPullResponse,
  type DayWindow,
  type LlmModelMode,
  type OutfitCount,
  type RainExposureLevel,
} from '@tansu/shared';
import { api } from '../api/client';
import { AiRequestInspector } from '../components/AiRequestInspector';
import { DailyPullCard } from '../components/DailyPullCard';
import { GarmentFormModal } from '../components/GarmentFormModal';
import {
  LlmModelToggle,
  getModelLabelForMode,
} from '../components/LlmModelToggle';
import { ValetAvatarPanel } from '../components/ValetAvatarPanel';
import { WeatherForecastChart } from '../components/WeatherForecastChart';
import { useValet } from '../context/ValetContext';

const OCCASIONS: readonly string[] = DEFAULT_OCCASIONS;

const OUTFIT_COUNT_STORAGE_KEY = 'tansu.dailyPull.outfitCount';

function readStoredOutfitCount(): OutfitCount {
  try {
    const raw = window.localStorage.getItem(OUTFIT_COUNT_STORAGE_KEY);
    if (raw === '1') return 1;
    if (raw === '2') return 2;
    if (raw === '3') return 3;
  } catch {
    // Ignore storage errors
  }
  return 2;
}

const RAIN_EXPOSURE_OPTIONS: Array<{
  value: RainExposureLevel;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    value: 'avoid',
    label: 'Dodging rain',
    shortLabel: 'dodging rain',
    hint: 'Indoors, car, or timing trips between showers — suede & delicate pieces are fine.',
  },
  {
    value: 'light',
    label: 'Light / brief',
    shortLabel: 'light rain',
    hint: 'Quick walk or umbrella — light layering, no full rain gear needed.',
  },
  {
    value: 'heavy',
    label: 'Out in the rain',
    shortLabel: 'heavy rain',
    hint: 'Biking or long walks in rain — prioritize weather-ready layers & avoid delicate fabrics.',
  },
];

interface PullOptionsControlsProps {
  rainExposure: RainExposureLevel;
  onRainExposureChange: (next: RainExposureLevel) => void;
  suggestedExposure: RainExposureLevel;
  outfitCount: OutfitCount;
  onOutfitCountChange: (next: OutfitCount) => void;
  extraNote: string;
  onExtraNoteChange: (next: string) => void;
  disabled?: boolean;
  align?: 'center' | 'left';
}

function PullOptionsControls({
  rainExposure,
  onRainExposureChange,
  suggestedExposure,
  outfitCount,
  onOutfitCountChange,
  extraNote,
  onExtraNoteChange,
  disabled = false,
  align = 'center',
}: PullOptionsControlsProps) {
  const activeRainOption =
    RAIN_EXPOSURE_OPTIONS.find((o) => o.value === rainExposure) ??
    RAIN_EXPOSURE_OPTIONS[0]!;
  const isCentered = align === 'center';

  return (
    <div
      className={`space-y-3 ${
        isCentered ? 'max-w-xl mx-auto text-center' : 'text-left'
      }`}
    >
      <div
        className={`flex flex-wrap items-center gap-3 ${
          isCentered ? 'justify-center' : 'justify-start'
        }`}
      >
        {/* Rain Exposure */}
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted inline-flex items-center gap-1">
            <Umbrella size={12} /> Rain:
          </span>
          <div
            className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)]"
            role="group"
            aria-label="Expected rain exposure"
          >
            {RAIN_EXPOSURE_OPTIONS.map((opt) => {
              const active = rainExposure === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => onRainExposureChange(opt.value)}
                  title={
                    opt.value === suggestedExposure
                      ? `${opt.hint} (Suggested for today)`
                      : opt.hint
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors border-0 ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-transparent text-muted hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Outfit Count */}
        <div className="inline-flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted">Outfits:</span>
          <div
            className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)]"
            role="group"
            aria-label="Number of outfits"
          >
            {OUTFIT_COUNT_OPTIONS.map((count) => {
              const active = outfitCount === count;
              return (
                <button
                  key={count}
                  type="button"
                  disabled={disabled}
                  onClick={() => onOutfitCountChange(count)}
                  className={`w-7 py-1 rounded-full text-[11px] font-semibold tabular-nums cursor-pointer transition-colors border-0 ${
                    active
                      ? 'bg-[var(--ink)] text-white'
                      : 'bg-transparent text-muted hover:text-[var(--ink)]'
                  }`}
                >
                  {count}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <p className="text-[11px] text-muted m-0">{activeRainOption.hint}</p>

      {/* Optional 1-line extra note */}
      <div className={isCentered ? 'max-w-md mx-auto' : 'max-w-lg'}>
        <input
          type="text"
          disabled={disabled}
          value={extraNote}
          onChange={(e) => onExtraNoteChange(e.target.value)}
          maxLength={200}
          placeholder="Optional note for today (e.g. biking 20 min, cold office AC, want to wear boots)"
          className="tansu-input px-3 py-1.5 text-xs bg-white"
        />
      </div>
    </div>
  );
}

export function DailyPull() {
  const [searchParams, setSearchParams] = useSearchParams();
  const focusGarmentId = searchParams.get('focus') ?? undefined;

  const {
    activeValet,
    calledInOccasion,
    settings,
    updateAppSettings,
    refreshCareBadge,
    showToast,
  } = useValet();

  const [occasion, setOccasion] = useState(calledInOccasion || 'Everyday');
  const [customInputOpen, setCustomInputOpen] = useState(false);
  const [customNote, setCustomNote] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [pull, setPull] = useState<DailyPullResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [confirmingRefresh, setConfirmingRefresh] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(true);
  const [dayWindow, setDayWindow] = useState<DayWindow>('all_day');
  const [rainExposure, setRainExposure] = useState<RainExposureLevel>('avoid');
  const [rainExposureTouched, setRainExposureTouched] = useState(false);
  const [outfitCount, setOutfitCount] = useState<OutfitCount>(
    readStoredOutfitCount
  );
  const [extraNote, setExtraNote] = useState('');
  const [selectingLookId, setSelectingLookId] = useState<string | null>(null);
  const [pullLlmMode, setPullLlmMode] = useState<LlmModelMode>(
    settings?.llm_default_mode ?? 'default'
  );
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (settings?.llm_default_mode) {
      setPullLlmMode(settings.llm_default_mode);
    }
  }, [settings?.llm_default_mode]);

  useEffect(() => {
    if (calledInOccasion) {
      setOccasion(calledInOccasion);
    }
  }, [calledInOccasion]);

  const weather = pull?.weather;
  const windowSummary = useMemo(
    () => (weather ? summarizeWeatherWindow(weather, dayWindow) : null),
    [weather, dayWindow]
  );

  // Auto-suggest rain exposure from forecast unless the user explicitly picked one
  useEffect(() => {
    if (windowSummary && !rainExposureTouched) {
      setRainExposure(windowSummary.suggestedExposure);
    }
  }, [windowSummary, rainExposureTouched]);

  const handleOutfitCountChange = (next: OutfitCount) => {
    setOutfitCount(next);
    try {
      window.localStorage.setItem(OUTFIT_COUNT_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const handleRainExposureChange = (next: RainExposureLevel) => {
    setRainExposureTouched(true);
    setRainExposure(next);
  };

  const loadPull = useCallback(async () => {
    if (!activeValet) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setConfirmingRefresh(false);
    try {
      const res = await api.getDailyPull({
        valetId: activeValet.id,
        occasion,
      });
      if (seq !== loadSeqRef.current) return;
      setPull(res);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      showToast(
        err instanceof Error ? err.message : activeValet.microcopy.error
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeValet, occasion, showToast]);

  useEffect(() => {
    void loadPull();
  }, [loadPull]);

  const handleGenerate = async () => {
    if (!activeValet) return;
    setGenerating(true);
    try {
      const trimmedExtra = extraNote.trim();
      const res = await api.generateDailyPull({
        valetId: activeValet.id,
        occasion,
        focusGarmentId,
        llm_mode: pullLlmMode,
        outfit_count: outfitCount,
        rain_exposure: rainExposure,
        day_window: dayWindow,
        ...(trimmedExtra ? { extra_note: trimmedExtra } : {}),
      });
      setPull(res);
      setConfirmingRefresh(false);
      if (focusGarmentId) {
        setSearchParams({}, { replace: true });
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : activeValet.microcopy.error
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleSelectLook = async (recommendationId: string) => {
    if (!activeValet || !pull) return;
    const nextId =
      pull.selected_recommendation_id === recommendationId
        ? null
        : recommendationId;
    const prevId = pull.selected_recommendation_id ?? null;

    setSelectingLookId(recommendationId);
    setPull((prev) =>
      prev ? { ...prev, selected_recommendation_id: nextId } : prev
    );
    try {
      await api.selectDailyPullLook({
        valetId: activeValet.id,
        occasion,
        recommendationId: nextId,
      });
    } catch (err) {
      setPull((prev) =>
        prev ? { ...prev, selected_recommendation_id: prevId } : prev
      );
      showToast(
        err instanceof Error ? err.message : 'Failed to save selected look'
      );
    } finally {
      setSelectingLookId(null);
    }
  };

  const handleLoadSample = async () => {
    setGenerating(true);
    try {
      await api.seedSampleWardrobe();
      await refreshCareBadge();
      await loadPull();
      showToast('Sample capsule wardrobe loaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load sample');
    } finally {
      setGenerating(false);
    }
  };

  if (!activeValet) return null;

  const savedOccasions = settings?.custom_occasions ?? [];
  const allPresets = [...OCCASIONS, ...savedOccasions];
  const isCustomActive = !allPresets.includes(occasion);

  const selectOccasion = (next: string) => {
    if (focusGarmentId) setSearchParams({});
    setConfirmingRefresh(false);
    setOccasion(next);
  };

  const handleApplyCustom = () => {
    const trimmed = customNote.trim();
    if (!trimmed) return;
    if (trimmed.length > 200) {
      showToast('Keep your day description under 200 characters.');
      return;
    }
    selectOccasion(trimmed);
    setCustomInputOpen(false);
  };

  const handleSavePreset = async () => {
    const target = occasion.trim();
    if (!target) return;
    if (target.length > 120) {
      showToast('Saved presets must be 120 characters or less.');
      return;
    }
    if (allPresets.includes(target)) {
      return;
    }
    if (savedOccasions.length >= 12) {
      showToast('You can save up to 12 custom day presets.');
      return;
    }
    setSavingPreset(true);
    try {
      await updateAppSettings({
        custom_occasions: [...savedOccasions, target],
      });
      showToast('Custom day preset saved.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to save preset'
      );
    } finally {
      setSavingPreset(false);
    }
  };

  const handleRemovePreset = async (presetToRemove: string) => {
    const nextList = savedOccasions.filter((p) => p !== presetToRemove);
    try {
      await updateAppSettings({ custom_occasions: nextList });
      if (occasion === presetToRemove) {
        selectOccasion('Everyday');
      }
      showToast('Preset removed.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to remove preset'
      );
    }
  };

  const targetModelName = getModelLabelForMode(settings, pullLlmMode);
  const canGenerateWithSelectedModel =
    pullLlmMode === 'gemini_neon'
      ? Boolean(settings?.gemini_neon_available)
      : Boolean(settings?.llm_env_configured ?? settings?.llm_configured);
  const dateLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const hasPull = Boolean(
    !loading &&
      !focusGarmentId &&
      pull &&
      !pull.needs_generation &&
      pull.recommendations.length > 0
  );

  const panelTag = focusGarmentId
    ? `${occasion} · Confirm piece`
    : pull?.needs_generation
    ? `${occasion} · Ready`
    : pull?.source === 'llm'
    ? pull?.llm_model
      ? `${occasion} · ${pull.llm_model} (cached)`
      : `${occasion} · AI (cached)`
    : `${occasion} · Local`;

  const excludedCats =
    settings?.ai_excluded_categories ?? [...DEFAULT_AI_EXCLUDED_CATEGORIES];
  const effectiveExcludedCats = isActiveOccasion(occasion)
    ? excludedCats.filter((c) => c !== 'activewear')
    : excludedCats;
  const aiExclusionNote =
    effectiveExcludedCats.length > 0
      ? ` (excl. ${effectiveExcludedCats.join(', ')})`
      : '';

  const activeRainShort =
    RAIN_EXPOSURE_OPTIONS.find((o) => o.value === rainExposure)?.shortLabel ??
    rainExposure;
  const windowLabel = DAY_WINDOW_RANGES[dayWindow].label.toLowerCase();
  const willSendSummary = `${pull?.available_count ?? 'wearable'} wearable items (text)${aiExclusionNote} · ${outfitCount} ${
    outfitCount === 1 ? 'outfit' : 'outfits'
  } · ${windowLabel} · ${activeRainShort}${
    extraNote.trim() ? ' · +note' : ''
  } · no photos`;

  const hasHourlyForecast = Boolean(weather?.hourly && weather.hourly.length > 0);
  const recCount = pull?.recommendations.length ?? 0;
  const gridClassName =
    recCount === 1
      ? 'grid grid-cols-1 max-w-2xl gap-5'
      : recCount >= 3
      ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5'
      : 'grid grid-cols-1 lg:grid-cols-2 gap-5';

  return (
    <div className="space-y-6">
      {/* Header & Weather Row */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-muted m-0">{dateLabel}</p>
          <h1 className="text-2xl font-semibold tracking-tight m-0 mt-0.5">
            Today’s pull
          </h1>
          {weather ? (
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-sm text-[var(--ink)] tabular-nums">
                <Thermometer size={15} className="text-muted" />
                {weather.temperature}°{weather.unit}
              </span>
              <span className="text-muted">
                {weather.location_name} · {weather.condition} · Low{' '}
                {weather.temp_min}° / High {weather.temp_max}°
              </span>
              {weather.is_rainy && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--ink)] inline-flex items-center gap-1 font-medium tabular-nums">
                  <CloudRain size={12} />
                  {weather.precipitation_sum_mm !== undefined &&
                  weather.precipitation_sum_mm > 0
                    ? `${weather.precipitation_sum_mm} mm (${weather.precipitation_prob}%)`
                    : `${weather.precipitation_prob}% rain`}
                </span>
              )}
              {weather.is_windy && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-muted inline-flex items-center gap-1 tabular-nums">
                  <Wind size={12} /> {weather.wind_speed}
                </span>
              )}
              {hasHourlyForecast && (
                <button
                  type="button"
                  onClick={() => setChartOpen((prev) => !prev)}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors border ${
                    chartOpen
                      ? 'bg-[var(--ink)] text-white border-transparent'
                      : 'bg-white text-muted border-[var(--border)] hover:text-[var(--ink)]'
                  }`}
                >
                  <BarChart3 size={11} />
                  <span>{chartOpen ? 'Hide chart' : 'Forecast chart'}</span>
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted mt-1.5 mb-0">
              {activeValet.microcopy.loading}
            </p>
          )}
        </div>

        {/* Occasion Pill Strip */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl sm:rounded-full bg-white border border-[var(--border)]">
            {OCCASIONS.map((occ) => {
              const isCached = pull?.cached_occasions?.includes(occ) ?? false;
              return (
                <button
                  key={occ}
                  type="button"
                  onClick={() => selectOccasion(occ)}
                  title={
                    isCached
                      ? 'Cached today — no tokens needed'
                      : 'Not generated yet — will ask to confirm'
                  }
                  className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                    occasion === occ
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-muted hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>{occ}</span>
                    {isCached && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          occasion === occ
                            ? 'bg-[var(--accent-ink)]'
                            : 'bg-[var(--accent)]'
                        }`}
                      />
                    )}
                  </span>
                </button>
              );
            })}

            {savedOccasions.map((occ) => {
              const isCached = pull?.cached_occasions?.includes(occ) ?? false;
              const isSelected = occasion === occ;
              return (
                <span
                  key={occ}
                  className={`inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[var(--surface)] text-[var(--ink)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectOccasion(occ)}
                    title={
                      isCached
                        ? 'Cached today — no tokens needed'
                        : 'Saved custom day — click to select'
                    }
                    className="inline-flex items-center gap-1.5 cursor-pointer bg-transparent border-0 p-0 text-inherit font-inherit"
                  >
                    <span className="max-w-[160px] truncate">{occ}</span>
                    {isCached && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected
                            ? 'bg-[var(--accent-ink)]'
                            : 'bg-[var(--accent)]'
                        }`}
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemovePreset(occ)}
                    aria-label={`Remove ${occ}`}
                    title="Remove saved preset"
                    className="p-0.5 rounded-full hover:bg-black/10 cursor-pointer bg-transparent border-0 text-inherit opacity-70 hover:opacity-100"
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}

            {isCustomActive && (
              <span className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-medium bg-[var(--accent)] text-[var(--accent-ink)]">
                <span className="max-w-[180px] truncate" title={occasion}>
                  {occasion}
                </span>
                {occasion.length <= 120 && (
                  <button
                    type="button"
                    disabled={savingPreset}
                    onClick={() => void handleSavePreset()}
                    title="Save as preset"
                    aria-label="Save as preset"
                    className="p-0.5 rounded-full hover:bg-black/15 cursor-pointer bg-transparent border-0 text-inherit opacity-85 hover:opacity-100"
                  >
                    <Bookmark size={11} />
                  </button>
                )}
              </span>
            )}

            <button
              type="button"
              onClick={() => setCustomInputOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                customInputOpen
                  ? 'bg-[var(--ink)] text-white'
                  : 'text-muted hover:text-[var(--ink)]'
              }`}
            >
              <Plus size={12} />
              <span>Custom</span>
            </button>
          </div>

          {hasPull && (
            <button
              type="button"
              disabled={generating || loading}
              onClick={() => setConfirmingRefresh((prev) => !prev)}
              className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs bg-white"
              title="Ask your valet for new outfit ideas (uses AI)"
            >
              <RefreshCw
                size={13}
                className={generating ? 'animate-spin' : ''}
              />
              <span>New outfits</span>
            </button>
          )}
        </div>
      </section>

      {customInputOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleApplyCustom();
          }}
          className="flex items-center gap-2 max-w-xl"
        >
          <input
            type="text"
            autoFocus
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            maxLength={200}
            placeholder="Describe your day (e.g. Kids at home, forest walk, coffee at grandparents)"
            className="tansu-input flex-1 text-xs bg-white"
          />
          <button
            type="submit"
            disabled={!customNote.trim()}
            className="tansu-btn tansu-btn-primary px-3.5 py-2 text-xs shrink-0"
          >
            Set day
          </button>
          <button
            type="button"
            onClick={() => setCustomInputOpen(false)}
            className="tansu-btn tansu-btn-ghost p-2 shrink-0"
            aria-label="Cancel custom day"
          >
            <X size={14} />
          </button>
        </form>
      )}

      {/* Hourly Temperature & Precipitation Chart */}
      {weather && chartOpen && hasHourlyForecast && (
        <WeatherForecastChart
          weather={weather}
          dayWindow={dayWindow}
          onDayWindowChange={setDayWindow}
        />
      )}

      {/* Active Valet Briefing */}
      <div className="space-y-2">
        <ValetAvatarPanel
          valet={activeValet}
          state={pull?.avatar_state ?? 'default'}
          briefing={
            loading || generating
              ? activeValet.microcopy.loading
              : pull?.summary_line ?? activeValet.microcopy.loading
          }
          tag={panelTag}
        />
        {!loading && !generating && pull?.ai_trace && (
          <AiRequestInspector trace={pull.ai_trace} className="px-1" />
        )}
      </div>

      {/* Recommendations / Confirmation / Empty States */}
      {loading ? (
        <div className="tansu-card p-8 text-center text-sm text-muted">
          {activeValet.microcopy.loading}
        </div>
      ) : focusGarmentId && (pull?.available_count ?? 2) >= 2 ? (
        <section className="tansu-card p-6 sm:p-8 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold m-0 text-[var(--ink)]">
              Style selected piece for {occasion}?
            </h2>
            <p className="text-xs text-muted m-0 leading-relaxed">
              {canGenerateWithSelectedModel
                ? `Confirm to send a prompt to ${targetModelName} (${
                    pullLlmMode === 'gemini_neon'
                      ? 'gemini'
                      : settings?.llm_provider ?? 'AI'
                  }) featuring your selected piece. No tokens are spent until you confirm.`
                : settings?.gemini_neon_available
                ? 'Primary environment LLM key is not configured — switch to Gemini 4 Neon below or add a key in .env.'
                : 'Configure an LLM provider and API key in .env to generate outfits.'}
            </p>
            {canGenerateWithSelectedModel && (
              <p className="text-[11px] text-muted m-0 pt-1">
                Will send: {willSendSummary}
              </p>
            )}
          </div>
          <PullOptionsControls
            rainExposure={rainExposure}
            onRainExposureChange={handleRainExposureChange}
            suggestedExposure={windowSummary?.suggestedExposure ?? 'avoid'}
            outfitCount={outfitCount}
            onOutfitCountChange={handleOutfitCountChange}
            extraNote={extraNote}
            onExtraNoteChange={setExtraNote}
            disabled={generating}
            align="center"
          />
          <div className="flex justify-center">
            <LlmModelToggle
              value={pullLlmMode}
              onChange={setPullLlmMode}
              disabled={generating}
              size="sm"
              showThinkingHint
            />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={generating || !canGenerateWithSelectedModel}
              onClick={() => void handleGenerate()}
              className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
            >
              <Sparkles size={14} />
              <span>
                {generating ? 'Generating...' : 'Confirm & generate with AI'}
              </span>
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={() => setSearchParams({})}
              className="tansu-btn tansu-btn-ghost px-3.5 py-2 text-xs"
            >
              Cancel
            </button>
          </div>
        </section>
      ) : pull?.needs_generation && (pull.available_count ?? 0) >= 2 ? (
        <section className="tansu-card p-6 sm:p-8 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold m-0 text-[var(--ink)]">
              Generate {occasion} pull?
            </h2>
            <p className="text-xs text-muted m-0 leading-relaxed">
              {canGenerateWithSelectedModel
                ? `No pull is cached for ${activeValet.name} · ${occasion} today. Confirm to send a prompt to ${targetModelName} (${
                    pullLlmMode === 'gemini_neon'
                      ? 'gemini'
                      : settings?.llm_provider ?? 'AI'
                  }) — nothing is sent automatically.`
                : settings?.gemini_neon_available
                ? `Primary environment LLM key is not configured — switch to Gemini 4 Neon below to generate ${occasion} outfits.`
                : `Configure an LLM provider and API key in .env to generate ${occasion} outfits.`}
            </p>
            {canGenerateWithSelectedModel && (
              <p className="text-[11px] text-muted m-0 pt-1">
                Will send: {willSendSummary}
              </p>
            )}
          </div>
          <PullOptionsControls
            rainExposure={rainExposure}
            onRainExposureChange={handleRainExposureChange}
            suggestedExposure={windowSummary?.suggestedExposure ?? 'avoid'}
            outfitCount={outfitCount}
            onOutfitCountChange={handleOutfitCountChange}
            extraNote={extraNote}
            onExtraNoteChange={setExtraNote}
            disabled={generating}
            align="center"
          />
          <div className="flex justify-center">
            <LlmModelToggle
              value={pullLlmMode}
              onChange={setPullLlmMode}
              disabled={generating}
              size="sm"
              showThinkingHint
            />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={generating || !canGenerateWithSelectedModel}
              onClick={() => void handleGenerate()}
              className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
            >
              <Sparkles size={14} />
              <span>
                {generating ? 'Generating...' : 'Confirm & generate with AI'}
              </span>
            </button>
          </div>
        </section>
      ) : pull && pull.recommendations.length > 0 ? (
        <div className="space-y-4">
          {confirmingRefresh && (
            <div className="tansu-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-[var(--surface)]">
              <div className="space-y-3 flex-1">
                <div className="space-y-1">
                  <p className="text-xs text-[var(--ink)] m-0">
                    {canGenerateWithSelectedModel ? (
                      <>
                        Replace today’s cached {occasion} pull with a fresh prompt to{' '}
                        <strong>{targetModelName}</strong>?
                      </>
                    ) : settings?.gemini_neon_available ? (
                      'Primary .env model is unconfigured — switch to Gemini 4 Neon to refresh with AI.'
                    ) : (
                      'Configure an LLM key in .env to refresh with AI.'
                    )}
                  </p>
                  {canGenerateWithSelectedModel && (
                    <p className="text-[11px] text-muted m-0">
                      Will send: {willSendSummary}
                    </p>
                  )}
                </div>
                <PullOptionsControls
                  rainExposure={rainExposure}
                  onRainExposureChange={handleRainExposureChange}
                  suggestedExposure={windowSummary?.suggestedExposure ?? 'avoid'}
                  outfitCount={outfitCount}
                  onOutfitCountChange={handleOutfitCountChange}
                  extraNote={extraNote}
                  onExtraNoteChange={setExtraNote}
                  disabled={generating}
                  align="left"
                />
                <LlmModelToggle
                  value={pullLlmMode}
                  onChange={setPullLlmMode}
                  disabled={generating}
                  size="sm"
                  showThinkingHint
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-center">
                <button
                  type="button"
                  disabled={generating || !canGenerateWithSelectedModel}
                  onClick={() => void handleGenerate()}
                  className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs"
                >
                  <Sparkles size={13} />
                  <span>
                    {generating ? 'Refreshing...' : 'Confirm AI refresh'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => setConfirmingRefresh(false)}
                  className="tansu-btn tansu-btn-ghost px-3 py-1.5 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <section className={gridClassName}>
            {pull.recommendations.map((rec, idx) => (
              <DailyPullCard
                key={rec.id}
                recommendation={rec}
                index={idx}
                isSelected={pull.selected_recommendation_id === rec.id}
                selecting={selectingLookId === rec.id}
                onToggleSelect={() => void handleToggleSelectLook(rec.id)}
              />
            ))}
          </section>
        </div>
      ) : (
        <section className="tansu-card p-8 text-center space-y-4">
          <p className="text-sm text-[var(--ink)] max-w-md mx-auto m-0">
            {pull?.summary_line || activeValet.microcopy.empty_closet}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
            >
              <Plus size={14} /> Add piece
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={handleLoadSample}
              className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
            >
              <Sparkles size={14} /> Load sample capsule
            </button>
            <Link
              to="/care"
              className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs no-underline"
            >
              <Droplets size={14} /> Check laundry
            </Link>
          </div>
        </section>
      )}

      {addModalOpen && (
        <GarmentFormModal
          onClose={() => setAddModalOpen(false)}
          onSaved={() => {
            setAddModalOpen(false);
            void loadPull();
            void refreshCareBadge();
          }}
        />
      )}
    </div>
  );
}
