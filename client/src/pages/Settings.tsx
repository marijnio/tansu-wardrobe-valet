import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Cpu,
  Download,
  Sparkles,
  LogOut,
  Check,
} from 'lucide-react';
import type { GeocodingResult, TempUnit } from '@tansu/shared';
import { api } from '../api/client';
import { useValet } from '../context/ValetContext';

export function Settings() {
  const {
    valets,
    settings,
    authStatus,
    updateAppSettings,
    refreshAuth,
    refreshCareBadge,
    showToast,
  } = useValet();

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

  const handleExportJson = async () => {
    const res = await api.listGarments();
    const blob = new Blob([JSON.stringify(res.garments, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tansu-wardrobe-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLogout = async () => {
    await api.logout();
    await refreshAuth();
  };

  if (!settings) return null;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between pb-4 hairline-b">
        <div>
          <p className="font-mono-meta text-xs uppercase tracking-wider opacity-70 m-0">
            PREFERENCES & SYSTEM
          </p>
          <h1 className="text-2xl font-bold tracking-tight m-0 mt-0.5">
            Settings
          </h1>
        </div>
        {authStatus?.auth_mode === 'password' && (
          <button
            type="button"
            onClick={handleLogout}
            className="manga-btn manga-btn-surface px-3 py-1.5 text-xs font-mono-meta"
          >
            <LogOut size={14} /> Lock / Logout
          </button>
        )}
      </div>

      {/* Primary Valet */}
      <section className="manga-card p-4 space-y-3">
        <h2 className="text-base font-bold m-0">Primary Wardrobe Valet</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {valets.map((v) => {
            const selected = settings.primary_valet_id === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() =>
                  void updateAppSettings({ primary_valet_id: v.id }).then(() =>
                    showToast(`Primary valet set to ${v.name}.`)
                  )
                }
                className="text-left p-2.5 border flex items-center gap-2.5 cursor-pointer"
                style={{
                  backgroundColor: v.theme.surface,
                  color: v.theme.ink,
                  borderColor: v.theme.ink,
                  boxShadow: selected ? `3px 3px 0 ${v.theme.accent}` : undefined,
                }}
              >
                <img
                  src={`/api/valets/${v.id}/avatar/default`}
                  alt={v.name}
                  className="w-11 h-12 border shrink-0"
                  style={{
                    borderColor: v.theme.ink,
                    backgroundColor: v.theme.bg,
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm uppercase">{v.name}</span>
                    {selected && <Check size={14} />}
                  </div>
                  <p className="font-mono-meta text-[10px] opacity-80 truncate m-0">
                    {v.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Location & Rotation Thresholds */}
      <form
        onSubmit={handleSaveThresholds}
        className="manga-card p-4 space-y-4"
      >
        <h2 className="text-base font-bold m-0">Weather & Rotation Rules</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 relative">
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Weather Location (Open-Meteo)
            </label>
            <div className="relative">
              <MapPin
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 opacity-60"
              />
              <input
                type="text"
                value={cityQuery}
                onChange={(e) => void handleCitySearch(e.target.value)}
                className="w-full pl-8 pr-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              />
            </div>
            {matches.length > 0 && (
              <div className="absolute z-20 left-0 right-0 mt-1 border border-[var(--ink)] bg-[var(--bg)] shadow-md">
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void handleSelectCity(m)}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--surface)] border-b last:border-b-0 border-[var(--ink)]/20 cursor-pointer"
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Temp Unit
            </label>
            <select
              value={tempUnit}
              onChange={(e) => setTempUnit(e.target.value as TempUnit)}
              className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
            >
              <option value="C">Celsius (°C)</option>
              <option value="F">Fahrenheit (°F)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Overworn Window (days)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={overwornWindow}
              onChange={(e) => setOverwornWindow(Number(e.target.value))}
              className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
            />
          </div>
          <div>
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Overworn Threshold (wears)
            </label>
            <input
              type="number"
              min={1}
              max={14}
              value={overwornThreshold}
              onChange={(e) => setOverwornThreshold(Number(e.target.value))}
              className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
            />
          </div>
          <div>
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Dust Collector (days unworn)
            </label>
            <input
              type="number"
              min={7}
              max={365}
              value={dustDays}
              onChange={(e) => setDustDays(Number(e.target.value))}
              className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="manga-btn manga-btn-accent px-4 py-2 text-xs uppercase font-mono-meta"
          >
            Save Preferences
          </button>
        </div>
      </form>

      {/* AI Backend & Data */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="manga-card p-4 space-y-3">
          <h2 className="text-base font-bold m-0 inline-flex items-center gap-2">
            <Cpu size={16} /> AI Backend Status
          </h2>
          <div className="font-mono-meta text-xs space-y-1 bg-[var(--surface)] p-3 border border-[var(--ink)]">
            <p className="m-0">
              PROVIDER: <strong>{settings.llm_provider}</strong>
            </p>
            <p className="m-0">
              MODEL: <strong>{settings.llm_model}</strong>
            </p>
            <p className="m-0">
              MODE:{' '}
              <strong>
                {settings.llm_configured
                  ? 'Live LLM Connected'
                  : 'Local Rule Fallback (no API key set)'}
              </strong>
            </p>
          </div>
          <button
            type="button"
            disabled={testingLlm}
            onClick={handleTestLlm}
            className="manga-btn manga-btn-surface px-3 py-1.5 text-xs font-mono-meta"
          >
            {testingLlm ? 'Testing...' : 'Test LLM Connection'}
          </button>
          {llmTestResult && (
            <p
              className={`font-mono-meta text-xs m-0 p-2 border border-[var(--ink)] ${
                llmTestResult.ok
                  ? 'bg-[var(--surface)]'
                  : 'bg-[var(--accent)] text-[var(--accent-ink)]'
              }`}
            >
              {llmTestResult.message}
            </p>
          )}
        </section>

        <section className="manga-card p-4 space-y-3">
          <h2 className="text-base font-bold m-0">Wardrobe Data & Avatars</h2>
          <p className="text-xs opacity-80 m-0">
            Drop custom PNG/WebP valet illustrations into{' '}
            <code className="font-mono-meta">/data/valets/{'{id}'}/{'{state}'}.png</code>{' '}
            on your NAS volume to replace SVG placeholders automatically.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="manga-btn manga-btn-surface px-3 py-2 text-xs font-mono-meta"
            >
              <Download size={14} /> Export JSON
            </button>
            <button
              type="button"
              onClick={handleSeedSample}
              className="manga-btn manga-btn-surface px-3 py-2 text-xs font-mono-meta"
            >
              <Sparkles size={14} /> Load Sample Capsule
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
