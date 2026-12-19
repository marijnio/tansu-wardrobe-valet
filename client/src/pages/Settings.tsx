import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  Cpu,
  Download,
  Upload,
  Sparkles,
  LogOut,
  Check,
  SlidersHorizontal,
  Eye,
  EyeOff,
  Tags,
  Plus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  CURRENCY_OPTIONS,
  DEFAULT_AI_EXCLUDED_CATEGORIES,
  DEFAULT_GARMENT_CATEGORIES,
  GEMINI_NEON_MODEL_ID,
  GEMINI_NEON_THINKING_LEVELS,
  getActiveCategories,
  slugifyCategoryLabel,
  type CurrencyCode,
  type CustomCategory,
  type GeminiNeonThinkingLevel,
  type GeocodingResult,
  type LlmModelMode,
  type LlmModelOption,
  type TempUnit,
  type ValetPublicConfig,
} from '@tansu/shared';
import { api } from '../api/client';
import {
  getAvailableModelOptions,
  isEnvModelAlreadyNeon,
  isGeminiNeonModelName,
} from '../components/LlmModelToggle';
import { ValetDirectionModal } from '../components/ValetDirectionModal';
import { ValetPortrait } from '../components/ValetPortrait';
import {
  WardrobeBackupModal,
  formatImportSummary,
} from '../components/WardrobeBackupModal';
import { useValet } from '../context/ValetContext';

export function Settings() {
  const {
    valets,
    visibleValets,
    settings,
    authStatus,
    updateAppSettings,
    refreshValets,
    refreshSettings,
    refreshAuth,
    refreshCareBadge,
    showToast,
  } = useValet();

  const [editingValet, setEditingValet] = useState<ValetPublicConfig | null>(
    null
  );
  const [backupModalTab, setBackupModalTab] = useState<
    'export' | 'import' | null
  >(null);

  const [cityQuery, setCityQuery] = useState(settings?.location_name ?? '');
  const [matches, setMatches] = useState<GeocodingResult[]>([]);
  const [tempUnit, setTempUnit] = useState<TempUnit>(settings?.temp_unit ?? 'C');
  const [currency, setCurrency] = useState<CurrencyCode>(
    settings?.currency ?? 'EUR'
  );
  const [llmTestResult, setLlmTestResult] = useState<{
    ok: boolean;
    model?: string;
    message: string;
  } | null>(null);
  const [testingLlmMode, setTestingLlmMode] = useState<string | null>(null);
  const [savingLlmPrefs, setSavingLlmPrefs] = useState(false);

  // Wardrobe categories state
  const [categoryCounts, setCategoryCounts] = useState<Map<string, number>>(
    () => new Map()
  );
  const [newCategoryLabel, setNewCategoryLabel] = useState('');
  const [savingCategories, setSavingCategories] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(
    null
  );
  const [editingCategoryLabel, setEditingCategoryLabel] = useState('');
  const [removingCategoryId, setRemovingCategoryId] = useState<string | null>(
    null
  );
  const [reassignTargetId, setReassignTargetId] = useState<string>('t-shirts');

  const refreshCategoryCounts = useCallback(async () => {
    try {
      const res = await api.listGarments();
      const counts = new Map<string, number>();
      for (const g of res.garments) {
        counts.set(g.category, (counts.get(g.category) ?? 0) + 1);
      }
      setCategoryCounts(counts);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    void refreshCategoryCounts();
  }, [refreshCategoryCounts]);

  useEffect(() => {
    if (!settings) return;
    setCityQuery(settings.location_name);
    setTempUnit(settings.temp_unit);
    setCurrency(settings.currency ?? 'EUR');
  }, [settings]);

  const handleCitySearch = async (val: string) => {
    setCityQuery(val);
    if (val.trim().length < 2) {
      setMatches([]);
      return;
    }
    try {
      const res = await api.searchLocations(val);
      setMatches(res.results.slice(0, 5));
    } catch {
      setMatches([]);
    }
  };

  const handleSelectCity = async (loc: GeocodingResult) => {
    setCityQuery(loc.label);
    setMatches([]);
    await updateAppSettings({
      location_name: loc.label,
      latitude: loc.latitude,
      longitude: loc.longitude,
    });
    showToast(`Weather location updated to ${loc.label}.`);
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateAppSettings({
      temp_unit: tempUnit,
      currency,
    });
    await refreshCareBadge();
    showToast('Settings saved.');
  };

  const handleTestLlm = async (mode?: LlmModelMode, modelId?: string) => {
    setTestingLlmMode(modelId ?? mode ?? 'active');
    try {
      const res = await api.testLlm(mode, modelId);
      setLlmTestResult({
        ok: res.ok,
        model: res.model,
        message: res.message,
      });
    } catch (err) {
      setLlmTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingLlmMode(null);
    }
  };

  const handleChangeDefaultLlmModel = async (option: LlmModelOption) => {
    const currentModel = settings?.llm_default_model || settings?.llm_model;
    if (savingLlmPrefs || currentModel?.toLowerCase() === option.id.toLowerCase()) {
      return;
    }
    setSavingLlmPrefs(true);
    try {
      await updateAppSettings({
        llm_default_model: option.id,
        llm_default_mode: option.mode,
      });
      showToast(`Default AI model set to ${option.label} (${option.id}).`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to update default AI model'
      );
    } finally {
      setSavingLlmPrefs(false);
    }
  };

  const handleChangeNeonThinkingLevel = async (
    level: GeminiNeonThinkingLevel
  ) => {
    if (savingLlmPrefs || settings?.gemini_neon_thinking_level === level) {
      return;
    }
    setSavingLlmPrefs(true);
    try {
      await updateAppSettings({ gemini_neon_thinking_level: level });
      showToast(`Gemini 4 Neon thinking depth set to ${level}.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to update thinking depth'
      );
    } finally {
      setSavingLlmPrefs(false);
    }
  };

  const handleSeedSample = async () => {
    const res = await api.seedSampleWardrobe();
    if (res.skipped) {
      showToast('Closet already has items—sample seed only runs on an empty closet.');
    } else {
      await refreshCareBadge();
      await refreshCategoryCounts();
      showToast(`Loaded ${res.count} sample pieces.`);
    }
  };

  const handleLogout = async () => {
    await api.logout();
    await refreshAuth();
  };

  const handleBringBackValet = async (v: ValetPublicConfig) => {
    try {
      await api.updateValetPreferences(v.id, { hidden: false });
      await refreshValets();
      showToast(`${v.name} is back in your active staff.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update valet');
    }
  };

  const hiddenCategoriesSet = useMemo(
    () => new Set(settings?.hidden_categories ?? []),
    [settings?.hidden_categories]
  );

  const aiExcludedCategoriesSet = useMemo(
    () =>
      new Set(
        settings?.ai_excluded_categories ?? DEFAULT_AI_EXCLUDED_CATEGORIES
      ),
    [settings?.ai_excluded_categories]
  );

  const customCategories = useMemo(
    () => settings?.custom_categories ?? [],
    [settings?.custom_categories]
  );

  const activeCategoryOptions = useMemo(
    () => getActiveCategories(settings),
    [settings]
  );

  const handleToggleAiExcludedCategory = async (categoryId: string) => {
    if (!settings || savingCategories) return;
    const isExcluded = aiExcludedCategoriesSet.has(categoryId);
    const current =
      settings.ai_excluded_categories ?? [...DEFAULT_AI_EXCLUDED_CATEGORIES];
    const next = isExcluded
      ? current.filter((id) => id !== categoryId)
      : [...current, categoryId];

    setSavingCategories(true);
    try {
      await updateAppSettings({ ai_excluded_categories: next });
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Failed to update AI excluded categories'
      );
    } finally {
      setSavingCategories(false);
    }
  };

  const handleToggleBuiltInCategory = async (categoryId: string) => {
    if (!settings || savingCategories) return;
    const isCurrentlyHidden = hiddenCategoriesSet.has(categoryId);
    if (!isCurrentlyHidden && activeCategoryOptions.length <= 1) {
      showToast('Keep at least one wardrobe category visible.');
      return;
    }

    const nextHidden = isCurrentlyHidden
      ? (settings.hidden_categories ?? []).filter((id) => id !== categoryId)
      : [...(settings.hidden_categories ?? []), categoryId];

    setSavingCategories(true);
    try {
      await updateAppSettings({ hidden_categories: nextHidden });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to update categories'
      );
    } finally {
      setSavingCategories(false);
    }
  };

  const handleAddCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || savingCategories) return;
    const label = newCategoryLabel.trim();
    if (!label) return;
    if (label.length > 40) {
      showToast('Category name must be 40 characters or less.');
      return;
    }
    if (customCategories.length >= 24) {
      showToast('You can create up to 24 custom categories.');
      return;
    }

    const duplicateLabel =
      DEFAULT_GARMENT_CATEGORIES.some(
        (c) => c.label.toLowerCase() === label.toLowerCase()
      ) ||
      customCategories.some(
        (c) => c.label.toLowerCase() === label.toLowerCase()
      );
    if (duplicateLabel) {
      showToast('A category with that name already exists.');
      return;
    }

    const existingIds = new Set<string>([
      ...DEFAULT_GARMENT_CATEGORIES.map((c) => c.id),
      ...customCategories.map((c) => c.id),
    ]);
    let candidateId = slugifyCategoryLabel(label);
    let suffix = 2;
    while (existingIds.has(candidateId)) {
      candidateId = `${slugifyCategoryLabel(label)}-${suffix}`;
      suffix += 1;
    }

    setSavingCategories(true);
    try {
      await updateAppSettings({
        custom_categories: [...customCategories, { id: candidateId, label }],
      });
      setNewCategoryLabel('');
      showToast(`Added "${label}" category.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add category');
    } finally {
      setSavingCategories(false);
    }
  };

  const handleSaveCategoryRename = async (categoryId: string) => {
    if (!settings || savingCategories) return;
    const trimmed = editingCategoryLabel.trim();
    if (!trimmed) return;
    if (trimmed.length > 40) {
      showToast('Category name must be 40 characters or less.');
      return;
    }

    const duplicate =
      DEFAULT_GARMENT_CATEGORIES.some(
        (c) => c.label.toLowerCase() === trimmed.toLowerCase()
      ) ||
      customCategories.some(
        (c) =>
          c.id !== categoryId &&
          c.label.toLowerCase() === trimmed.toLowerCase()
      );
    if (duplicate) {
      showToast('Another category already uses that name.');
      return;
    }

    setSavingCategories(true);
    try {
      const next = customCategories.map((c) =>
        c.id === categoryId ? { ...c, label: trimmed } : c
      );
      await updateAppSettings({ custom_categories: next });
      setEditingCategoryId(null);
      setEditingCategoryLabel('');
      showToast('Category renamed.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to rename category'
      );
    } finally {
      setSavingCategories(false);
    }
  };

  const handleRequestDeleteCustomCategory = (cat: CustomCategory) => {
    const count = categoryCounts.get(cat.id) ?? 0;
    if (count === 0) {
      void handleConfirmDeleteCustomCategory(cat.id);
      return;
    }
    const fallbackTarget =
      activeCategoryOptions.find((c) => c.id !== cat.id)?.id ??
      DEFAULT_GARMENT_CATEGORIES[0].id;
    setReassignTargetId(fallbackTarget);
    setRemovingCategoryId(cat.id);
  };

  const handleConfirmDeleteCustomCategory = async (
    categoryId: string,
    reassignTo?: string
  ) => {
    if (!settings || savingCategories) return;
    setSavingCategories(true);
    try {
      if (reassignTo) {
        await api.reassignGarmentCategory(categoryId, reassignTo);
        await refreshCategoryCounts();
      }
      const next = customCategories.filter((c) => c.id !== categoryId);
      await updateAppSettings({ custom_categories: next });
      setRemovingCategoryId(null);
      showToast('Custom category removed.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to remove category'
      );
    } finally {
      setSavingCategories(false);
    }
  };

  if (!settings) return null;

  const activeValets = valets.filter((v) => !v.hidden);
  const benchedValets = valets.filter((v) => v.hidden);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-muted m-0">Preferences & system</p>
          <h1 className="text-2xl font-semibold tracking-tight m-0 mt-0.5">
            Settings
          </h1>
        </div>
        {authStatus?.auth_mode === 'password' && (
          <button
            type="button"
            onClick={handleLogout}
            className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs bg-white"
          >
            <LogOut size={14} /> Lock / Logout
          </button>
        )}
      </div>

      {/* Valet Staff */}
      <section className="tansu-card p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold m-0">Valet staff</h2>
          <p className="text-xs text-muted m-0 mt-0.5">
            Choose your primary valet, tune their styling direction to your
            tastes, or bench valets you rarely use.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {activeValets.map((v) => {
            const selected = settings.primary_valet_id === v.id;
            const isTuned = Boolean(v.direction_notes?.trim());
            const selectPrimary = () => {
              if (selected) return;
              void updateAppSettings({ primary_valet_id: v.id }).then(() =>
                showToast(`Primary valet set to ${v.name}.`)
              );
            };
            return (
              <div
                key={v.id}
                onClick={selectPrimary}
                className={`p-3 rounded-2xl flex flex-col gap-2.5 transition-all hover:shadow-sm ${
                  selected ? '' : 'cursor-pointer'
                }`}
                style={{
                  backgroundColor: v.theme.surface,
                  color: v.theme.ink,
                  border: selected
                    ? `2px solid ${v.theme.accent}`
                    : '1px solid rgba(17, 24, 39, 0.08)',
                }}
              >
                <div className="flex items-center gap-3 w-full">
                  <ValetPortrait
                    valet={v}
                    surface="white"
                    allowPoseBrowse
                    className="w-16 h-20 px-0.5 pt-0.5 pb-0"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      selectPrimary();
                    }}
                    className={`text-left min-w-0 flex-1 bg-transparent border-0 p-0 text-inherit ${
                      selected ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: v.theme.accent }}
                        />
                        <span className="truncate">{v.name}</span>
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isTuned && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/85 font-medium">
                            Tuned
                          </span>
                        )}
                        {selected && <Check size={14} />}
                      </div>
                    </div>
                    <p className="text-xs opacity-75 truncate m-0 mt-0.5">
                      {v.tagline}
                    </p>
                  </button>
                </div>

                {isTuned && (
                  <p className="text-[11px] opacity-80 truncate m-0 px-0.5">
                    “{v.direction_notes}”
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/10">
                  <span className="text-[11px] opacity-70 font-medium">
                    {selected ? 'Primary valet' : 'Click card to set primary'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingValet(v);
                    }}
                    className="text-xs px-2.5 py-1 rounded-full bg-white/90 hover:bg-white font-medium inline-flex items-center gap-1 cursor-pointer border border-black/10"
                  >
                    <SlidersHorizontal size={11} /> Tune
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {benchedValets.length > 0 && (
          <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
            <p className="text-xs font-medium text-muted m-0">
              Benched ({benchedValets.length}) — hidden from Call-In picker
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {benchedValets.map((v) => (
                <div
                  key={v.id}
                  className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ValetPortrait
                      valet={v}
                      surface="white"
                      showZoomHint={false}
                      allowPoseBrowse
                      className="w-11 h-14 px-0.5 pt-0.5 pb-0 opacity-80 hover:opacity-100 rounded-lg"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold m-0 truncate">
                        {v.name}
                      </p>
                      <p className="text-[11px] text-muted m-0 truncate">
                        {v.tagline}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleBringBackValet(v)}
                      className="tansu-btn tansu-btn-secondary px-2.5 py-1 text-[11px] bg-white"
                      title="Bring back to active staff"
                    >
                      <Eye size={11} /> Bring back
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingValet(v)}
                      className="tansu-btn tansu-btn-ghost p-1.5 text-[11px]"
                      title="Tune direction"
                      aria-label={`Tune ${v.name}`}
                    >
                      <SlidersHorizontal size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Location & Display Preferences */}
      <form
        onSubmit={handleSaveThresholds}
        className="tansu-card p-5 space-y-4"
      >
        <h2 className="text-base font-semibold m-0">Weather &amp; display</h2>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
          <div className="sm:col-span-2 relative">
            <label className="block text-xs font-medium text-muted mb-1">
              Weather location (Open-Meteo)
            </label>
            <div className="relative">
              <MapPin
                size={14}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={cityQuery}
                onChange={(e) => void handleCitySearch(e.target.value)}
                className="tansu-input pl-9 pr-3.5 py-2 text-sm"
              />
            </div>
            {matches.length > 0 && (
              <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-[var(--border)] bg-white shadow-lg overflow-hidden">
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void handleSelectCity(m)}
                    className="w-full text-left px-3.5 py-2 text-xs hover:bg-[var(--surface)] border-b last:border-b-0 border-[var(--border)] cursor-pointer"
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Temperature unit
            </label>
            <select
              value={tempUnit}
              onChange={(e) => setTempUnit(e.target.value as TempUnit)}
              className="tansu-input px-3 py-2 text-sm"
            >
              <option value="C">Celsius (°C)</option>
              <option value="F">Fahrenheit (°F)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Currency
            </label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="tansu-input px-3 py-2 text-sm"
            >
              {CURRENCY_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
          >
            Save preferences
          </button>
        </div>
      </form>

      {/* Wardrobe Categories */}
      <section className="tansu-card p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
            <Tags size={16} className="text-muted" /> Wardrobe categories
          </h2>
          <p className="text-xs text-muted m-0 mt-0.5">
            Toggle built-in categories you don’t need or add custom categories for your closet and valet checks.
          </p>
        </div>

        {/* Built-in categories */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted m-0">
            Built-in categories (click to show or hide)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_GARMENT_CATEGORIES.map((cat) => {
              const isHidden = hiddenCategoriesSet.has(cat.id);
              const count = categoryCounts.get(cat.id) ?? 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  disabled={savingCategories}
                  onClick={() => void handleToggleBuiltInCategory(cat.id)}
                  aria-pressed={!isHidden}
                  title={
                    isHidden
                      ? `Show ${cat.label} in closet filters`
                      : `Hide ${cat.label} from closet filters`
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors border ${
                    isHidden
                      ? 'bg-[var(--bg)] border-[var(--border)] text-muted opacity-65 line-through'
                      : 'bg-white border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface)]'
                  }`}
                >
                  {isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                  <span>{cat.label}</span>
                  {count > 0 && (
                    <span className="text-[11px] opacity-65 tabular-nums no-underline">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom categories */}
        <div className="pt-3 border-t border-[var(--border)] space-y-3">
          <p className="text-xs font-medium text-muted m-0">
            Custom categories ({customCategories.length}/24)
          </p>

          <form
            onSubmit={handleAddCustomCategory}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              maxLength={40}
              value={newCategoryLabel}
              onChange={(e) => setNewCategoryLabel(e.target.value)}
              placeholder="e.g. Loungewear, Bags, Swimwear..."
              className="tansu-input flex-1 px-3.5 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={savingCategories || !newCategoryLabel.trim()}
              className="tansu-btn tansu-btn-primary px-4 py-2 text-xs shrink-0"
            >
              <Plus size={14} /> Add category
            </button>
          </form>

          {customCategories.length === 0 ? (
            <p className="text-xs text-muted m-0">
              No custom categories added yet.
            </p>
          ) : (
            <div className="space-y-2">
              {customCategories.map((cat) => {
                const count = categoryCounts.get(cat.id) ?? 0;
                const isEditing = editingCategoryId === cat.id;
                const isRemoving = removingCategoryId === cat.id;

                return (
                  <div
                    key={cat.id}
                    className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      {isEditing ? (
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <input
                            type="text"
                            maxLength={40}
                            value={editingCategoryLabel}
                            onChange={(e) =>
                              setEditingCategoryLabel(e.target.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveCategoryRename(cat.id);
                              } else if (e.key === 'Escape') {
                                setEditingCategoryId(null);
                              }
                            }}
                            className="tansu-input px-3 py-1 text-xs bg-white flex-1 min-w-0"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={
                              savingCategories || !editingCategoryLabel.trim()
                            }
                            onClick={() =>
                              void handleSaveCategoryRename(cat.id)
                            }
                            className="tansu-btn tansu-btn-primary px-3 py-1 text-xs"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCategoryId(null)}
                            className="tansu-btn tansu-btn-ghost p-1 text-xs"
                            aria-label="Cancel rename"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-semibold text-[var(--ink)] truncate">
                              {cat.label}
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white border border-[var(--border)] text-muted tabular-nums">
                              {count} {count === 1 ? 'piece' : 'pieces'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={savingCategories}
                              onClick={() => {
                                setRemovingCategoryId(null);
                                setEditingCategoryId(cat.id);
                                setEditingCategoryLabel(cat.label);
                              }}
                              className="tansu-btn tansu-btn-ghost p-1.5 text-xs"
                              title={`Rename ${cat.label}`}
                              aria-label={`Rename ${cat.label}`}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              disabled={savingCategories}
                              onClick={() =>
                                handleRequestDeleteCustomCategory(cat)
                              }
                              className="tansu-btn tansu-btn-ghost p-1.5 text-xs text-red-700"
                              title={`Remove ${cat.label}`}
                              aria-label={`Remove ${cat.label}`}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {isRemoving && (
                      <div className="pt-2 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <span className="text-muted">
                          Move {count} {count === 1 ? 'piece' : 'pieces'} to:
                        </span>
                        <div className="flex items-center gap-2">
                          <select
                            value={reassignTargetId}
                            onChange={(e) =>
                              setReassignTargetId(e.target.value)
                            }
                            className="tansu-input px-2.5 py-1 text-xs bg-white"
                          >
                            {activeCategoryOptions
                              .filter((opt) => opt.id !== cat.id)
                              .map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            disabled={savingCategories}
                            onClick={() =>
                              void handleConfirmDeleteCustomCategory(
                                cat.id,
                                reassignTargetId
                              )
                            }
                            className="tansu-btn tansu-btn-primary px-3 py-1 text-xs shrink-0"
                          >
                            Move &amp; remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setRemovingCategoryId(null)}
                            className="tansu-btn tansu-btn-secondary px-2.5 py-1 text-xs bg-white shrink-0"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* AI-excluded categories */}
        <div className="pt-3 border-t border-[var(--border)] space-y-2">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-muted m-0">
              Excluded from AI analyses by default (click to toggle)
            </p>
            <p className="text-[11px] text-muted m-0 leading-relaxed">
              Excluded categories stay in your closet and are still auto-included when relevant — sporty occasions (like Gym / Errands), matching Purchase Checks, or pieces you attach in Chat.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {activeCategoryOptions.map((cat) => {
              const isExcluded = aiExcludedCategoriesSet.has(cat.id);
              const count = categoryCounts.get(cat.id) ?? 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  disabled={savingCategories}
                  onClick={() => void handleToggleAiExcludedCategory(cat.id)}
                  aria-pressed={isExcluded}
                  title={
                    isExcluded
                      ? `Include ${cat.label} in everyday AI analyses`
                      : `Exclude ${cat.label} from everyday AI analyses by default`
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors border ${
                    isExcluded
                      ? 'bg-[var(--bg)] border-[var(--border)] text-muted'
                      : 'bg-white border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface)]'
                  }`}
                >
                  {isExcluded ? <EyeOff size={12} /> : <Sparkles size={12} />}
                  <span>{cat.label}</span>
                  <span className="text-[10px] opacity-70">
                    {isExcluded ? 'Excluded' : 'Included'}
                  </span>
                  {count > 0 && (
                    <span className="text-[11px] opacity-60 tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* AI Backend & Data */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="tansu-card p-5 space-y-3.5">
          <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
            <Cpu size={16} className="text-muted" /> AI backend
          </h2>
          {(() => {
            const envAlreadyNeon = isEnvModelAlreadyNeon(settings);
            const modelOptions = getAvailableModelOptions(settings);
            const activeModelId =
              settings.llm_default_model || settings.llm_model || '';
            const activeIsNeon =
              envAlreadyNeon || isGeminiNeonModelName(activeModelId);
            const hasThinkingModel =
              envAlreadyNeon ||
              modelOptions.some((opt) => opt.supports_thinking) ||
              settings.gemini_neon_available;
            const envSummary = settings.llm_env_configured
              ? `${settings.llm_env_model || settings.llm_model} (${settings.llm_env_provider || settings.llm_provider})`
              : settings.gemini_neon_available
              ? 'Not configured (hybrid GEMINI_API_KEY only)'
              : 'Not configured (local rule fallback)';
            const THINKING_LABELS: Record<GeminiNeonThinkingLevel, string> = {
              low: 'Low',
              medium: 'Medium',
              high: 'High',
            };
            const alternateOption = modelOptions.find(
              (opt) => opt.id.toLowerCase() !== activeModelId.toLowerCase()
            );

            return (
              <>
                <div className="text-xs space-y-1.5 bg-[var(--bg)] p-3.5 rounded-xl border border-[var(--border)]">
                  <p className="m-0">
                    <span className="text-muted">Active default:</span>{' '}
                    <strong>{settings.llm_model}</strong>{' '}
                    <span className="text-muted">({settings.llm_provider})</span>
                  </p>
                  <p className="m-0">
                    <span className="text-muted">Environment (.env):</span>{' '}
                    <strong>{envSummary}</strong>
                  </p>
                  <p className="m-0">
                    <span className="text-muted">Mode:</span>{' '}
                    <strong>
                      {settings.llm_configured
                        ? activeIsNeon
                          ? `Live LLM · Gemini 4 Neon (${settings.gemini_neon_thinking_level} thinking)`
                          : 'Live LLM connected'
                        : settings.gemini_neon_available
                        ? 'Local fallback by default (Gemini ready per request)'
                        : 'Local rule fallback (no API key set)'}
                    </strong>
                  </p>
                </div>

                {/* Default model selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink)]">
                      Default AI model
                    </span>
                    <span className="text-[11px] text-muted">
                      Overrideable per chat & request
                    </span>
                  </div>
                  {modelOptions.length > 0 ? (
                    <div
                      className={`grid gap-1.5 p-1 rounded-xl bg-[var(--bg)] border border-[var(--border)] ${
                        modelOptions.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                      }`}
                      role="group"
                      aria-label="Default AI model"
                    >
                      {modelOptions.map((option) => {
                        const selected =
                          option.id.toLowerCase() === activeModelId.toLowerCase();
                        const isNeon = isGeminiNeonModelName(option.id);
                        return (
                          <button
                            key={option.id}
                            type="button"
                            disabled={savingLlmPrefs || !option.available}
                            onClick={() => void handleChangeDefaultLlmModel(option)}
                            aria-pressed={selected}
                            className={`px-3 py-2 rounded-lg text-xs text-left transition-colors cursor-pointer border-0 ${
                              selected
                                ? 'bg-white text-[var(--ink)] font-semibold shadow-sm'
                                : 'bg-transparent text-muted hover:text-[var(--ink)]'
                            } disabled:opacity-50 disabled:cursor-not-allowed`}
                          >
                            <span className="flex items-center justify-between gap-1.5">
                              <span className="truncate">
                                {isNeon ? '✦ ' : ''}
                                {option.label}
                              </span>
                              {option.is_env_default && (
                                <span className="text-[10px] font-normal text-muted shrink-0">
                                  .env
                                </span>
                              )}
                            </span>
                            <span className="block text-[11px] font-normal text-muted truncate">
                              {option.id}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-muted m-0 p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                      No live AI models configured yet. Add an API key in{' '}
                      <code>.env</code> or your container config.
                    </p>
                  )}
                </div>

                {/* Gemini 4 Thinking Depth */}
                {hasThinkingModel ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--ink)]">
                        Gemini 4 Neon thinking depth
                      </span>
                      <span className="text-[11px] text-muted tabular-nums">
                        {THINKING_LABELS[settings.gemini_neon_thinking_level]}
                      </span>
                    </div>
                    <div
                      className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--bg)] border border-[var(--border)]"
                      role="group"
                      aria-label="Gemini 4 Neon thinking depth"
                    >
                      {GEMINI_NEON_THINKING_LEVELS.map((level) => {
                        const active =
                          settings.gemini_neon_thinking_level === level;
                        return (
                          <button
                            key={level}
                            type="button"
                            disabled={savingLlmPrefs}
                            onClick={() =>
                              void handleChangeNeonThinkingLevel(level)
                            }
                            aria-pressed={active}
                            className={`py-1.5 px-2.5 rounded-lg text-xs transition-colors cursor-pointer border-0 ${
                              active
                                ? 'bg-white text-[var(--ink)] font-semibold shadow-sm'
                                : 'bg-transparent text-muted hover:text-[var(--ink)]'
                            } disabled:opacity-60`}
                          >
                            {THINKING_LABELS[level]}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-muted m-0">
                      Maps to Gemini 4 Neon reasoning depth (<code>medium</code>{' '}
                      balanced default). Temperature is omitted automatically on
                      all Gemini 4 models.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted m-0 p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] leading-relaxed">
                    To enable <strong className="text-[var(--ink)]">Gemini 4 models</strong>{' '}
                    (e.g. <code>{GEMINI_NEON_MODEL_ID}</code>), set{' '}
                    <code>LLM_PROVIDER=gemini</code> with your{' '}
                    <code>LLM_API_KEY</code>, or add <code>GEMINI_API_KEY</code> alongside
                    your existing provider in <code>.env</code>.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={testingLlmMode !== null}
                    onClick={() => void handleTestLlm()}
                    className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
                  >
                    {testingLlmMode === 'active'
                      ? 'Testing...'
                      : 'Test LLM connection'}
                  </button>
                  {alternateOption && (
                    <button
                      type="button"
                      disabled={testingLlmMode !== null}
                      onClick={() =>
                        void handleTestLlm(alternateOption.mode, alternateOption.id)
                      }
                      className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
                    >
                      {testingLlmMode === alternateOption.id
                        ? `Testing ${alternateOption.label}...`
                        : `Test ${alternateOption.label}`}
                    </button>
                  )}
                </div>

                {llmTestResult && (
                  <div
                    className={`text-xs p-3 rounded-xl border ${
                      llmTestResult.ok
                        ? 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink)]'
                        : 'bg-[var(--accent-soft)] border-[var(--border)] text-[var(--ink)]'
                    }`}
                  >
                    {llmTestResult.model && (
                      <p className="m-0 mb-0.5 font-semibold">
                        Model tested: {llmTestResult.model}
                      </p>
                    )}
                    <p className="m-0">{llmTestResult.message}</p>
                  </div>
                )}
              </>
            );
          })()}
        </section>

        <section className="tansu-card p-5 space-y-3.5">
          <h2 className="text-base font-semibold m-0">Wardrobe data & artwork</h2>
          <p className="text-xs text-muted leading-relaxed m-0">
            Drop custom PNG or WebP valet illustrations into{' '}
            <code className="px-1.5 py-0.5 rounded bg-[var(--surface)] text-[var(--ink)]">
              /data/valets/{'{id}'}/{'{state}'}.png
            </code>{' '}
            on your NAS volume to replace placeholders automatically.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setBackupModalTab('export')}
              className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
            >
              <Download size={14} /> Export backup
            </button>
            <button
              type="button"
              onClick={() => setBackupModalTab('import')}
              className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
            >
              <Upload size={14} /> Import backup
            </button>
            <button
              type="button"
              onClick={handleSeedSample}
              className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
            >
              <Sparkles size={14} /> Load sample capsule
            </button>
          </div>
        </section>
      </div>

      {editingValet && (
        <ValetDirectionModal
          valet={editingValet}
          isPrimary={settings.primary_valet_id === editingValet.id}
          canHide={activeValets.length > 1}
          nextActiveValetName={
            visibleValets.find((v) => v.id !== editingValet.id)?.name
          }
          llmConfigured={settings.llm_configured}
          onClose={() => setEditingValet(null)}
          onSaved={async (msg) => {
            await Promise.all([refreshValets(), refreshSettings()]);
            setEditingValet(null);
            showToast(msg);
          }}
        />
      )}

      {backupModalTab !== null && (
        <WardrobeBackupModal
          initialTab={backupModalTab}
          onClose={() => setBackupModalTab(null)}
          onExported={() => {
            showToast('Wardrobe backup downloaded.');
          }}
          onImported={async (result) => {
            await refreshCareBadge();
            setBackupModalTab(null);
            showToast(formatImportSummary(result));
          }}
        />
      )}
    </div>
  );
}
