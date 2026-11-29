import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import type {
  GeocodingResult,
  TempUnit,
  ValetPublicConfig,
} from '@tansu/shared';
import { api } from '../api/client';
import { ValetDirectionModal } from '../components/ValetDirectionModal';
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
  const [overwornWindow, setOverwornWindow] = useState(
    settings?.overworn_days_window ?? 7
  );
  const [overwornThreshold, setOverwornThreshold] = useState(
    settings?.overworn_threshold ?? 3
  );
  const [dustDays, setDustDays] = useState(settings?.dust_collector_days ?? 30);
  const [llmTestResult, setLlmTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingLlm, setTestingLlm] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setCityQuery(settings.location_name);
    setTempUnit(settings.temp_unit);
    setOverwornWindow(settings.overworn_days_window);
    setOverwornThreshold(settings.overworn_threshold);
    setDustDays(settings.dust_collector_days);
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
      overworn_days_window: overwornWindow,
      overworn_threshold: overwornThreshold,
      dust_collector_days: dustDays,
    });
    await refreshCareBadge();
    showToast('Settings saved.');
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    try {
      const res = await api.testLlm();
      setLlmTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setLlmTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingLlm(false);
    }
  };

  const handleSeedSample = async () => {
    const res = await api.seedSampleWardrobe();
    if (res.skipped) {
      showToast('Closet already has items—sample seed only runs on an empty closet.');
    } else {
      await refreshCareBadge();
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
            return (
              <div
                key={v.id}
                className="p-3 rounded-2xl flex flex-col gap-2.5 transition-all hover:shadow-sm"
                style={{
                  backgroundColor: v.theme.surface,
                  color: v.theme.ink,
                  border: selected
                    ? `2px solid ${v.theme.accent}`
                    : '1px solid rgba(17, 24, 39, 0.08)',
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    void updateAppSettings({ primary_valet_id: v.id }).then(
                      () => showToast(`Primary valet set to ${v.name}.`)
                    )
                  }
                  className="text-left flex items-center gap-3 cursor-pointer w-full"
                >
                  <div
                    className="w-12 h-14 rounded-xl shrink-0 px-0.5 pt-0.5 pb-0 flex items-end justify-center overflow-hidden"
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid rgba(17, 24, 39, 0.06)',
                    }}
                  >
                    <img
                      src={`/api/valets/${v.id}/avatar/default`}
                      alt={v.name}
                      className="valet-portrait-img w-full h-full object-contain object-bottom"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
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
                  </div>
                </button>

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
                    onClick={() => setEditingValet(v)}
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
                    <div className="w-9 h-10 rounded-lg bg-white border border-[var(--border)] px-0.5 pt-0.5 pb-0 shrink-0 flex items-end justify-center overflow-hidden opacity-75">
                      <img
                        src={`/api/valets/${v.id}/avatar/default`}
                        alt={v.name}
                        className="valet-portrait-img w-full h-full object-contain object-bottom"
                      />
                    </div>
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

      {/* Location & Rotation Thresholds */}
      <form
        onSubmit={handleSaveThresholds}
        className="tansu-card p-5 space-y-4"
      >
        <h2 className="text-base font-semibold m-0">Weather & rotation rules</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Overworn window (days)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={overwornWindow}
              onChange={(e) => setOverwornWindow(Number(e.target.value))}
              className="tansu-input px-3.5 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Overworn threshold (wears)
            </label>
            <input
              type="number"
              min={1}
              max={14}
              value={overwornThreshold}
              onChange={(e) => setOverwornThreshold(Number(e.target.value))}
              className="tansu-input px-3.5 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Unworn alert (days)
            </label>
            <input
              type="number"
              min={7}
              max={365}
              value={dustDays}
              onChange={(e) => setDustDays(Number(e.target.value))}
              className="tansu-input px-3.5 py-2 text-sm tabular-nums"
            />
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

      {/* AI Backend & Data */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="tansu-card p-5 space-y-3.5">
          <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
            <Cpu size={16} className="text-muted" /> AI backend
          </h2>
          <div className="text-xs space-y-1.5 bg-[var(--bg)] p-3.5 rounded-xl border border-[var(--border)]">
            <p className="m-0">
              <span className="text-muted">Provider:</span>{' '}
              <strong>{settings.llm_provider}</strong>
            </p>
            <p className="m-0">
              <span className="text-muted">Model:</span>{' '}
              <strong>{settings.llm_model}</strong>
            </p>
            <p className="m-0">
              <span className="text-muted">Mode:</span>{' '}
              <strong>
                {settings.llm_configured
                  ? 'Live LLM connected'
                  : 'Local rule fallback (no API key set)'}
              </strong>
            </p>
          </div>
          <button
            type="button"
            disabled={testingLlm}
            onClick={handleTestLlm}
            className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
          >
            {testingLlm ? 'Testing...' : 'Test LLM connection'}
          </button>
          {llmTestResult && (
            <p
              className={`text-xs m-0 p-3 rounded-xl border ${
                llmTestResult.ok
                  ? 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink)]'
                  : 'bg-[var(--accent-soft)] border-[var(--border)] text-[var(--ink)]'
              }`}
            >
              {llmTestResult.message}
            </p>
          )}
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
