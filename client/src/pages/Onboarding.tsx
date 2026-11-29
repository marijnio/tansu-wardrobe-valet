import React, { useState } from 'react';
import { MapPin, Sparkles, Check, ArrowRight } from 'lucide-react';
import type { GeocodingResult, TempUnit } from '@tansu/shared';
import { api } from '../api/client';
import { useValet } from '../context/ValetContext';

export function Onboarding() {
  const {
    valets,
    previewValetTheme,
    updateAppSettings,
    refreshCareBadge,
    showToast,
  } = useValet();

  const [selectedValetId, setSelectedValetId] = useState<string>(
    valets[0]?.id ?? 'chino'
  );
  const [cityQuery, setCityQuery] = useState('Tokyo, Japan');
  const [matches, setMatches] = useState<GeocodingResult[]>([]);
  const [location, setLocation] = useState({
    name: 'Tokyo, Japan',
    lat: 35.6762,
    lon: 139.6503,
  });
  const [tempUnit, setTempUnit] = useState<TempUnit>('C');
  const [seedSample, setSeedSample] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const selectedValet =
    valets.find((v) => v.id === selectedValetId) ?? valets[0];

  const handleSelectValet = (id: string) => {
    setSelectedValetId(id);
    previewValetTheme(id);
  };

  const handleCityInput = async (val: string) => {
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

  const handleFinish = async () => {
    setSubmitting(true);
    try {
      await updateAppSettings({
        primary_valet_id: selectedValetId,
        location_name: location.name,
        latitude: location.lat,
        longitude: location.lon,
        temp_unit: tempUnit,
        onboarding_completed: true,
      });
      if (seedSample) {
        await api.seedSampleWardrobe();
        await refreshCareBadge();
      }
      previewValetTheme(null);
      showToast(`${selectedValet?.name ?? 'Valet'} is ready.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Setup failed');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen screentone-bg py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Masthead */}
        <div className="manga-panel bg-[var(--bg)] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 hairline-b">
            <div>
              <p className="font-mono-meta text-xs uppercase tracking-widest opacity-70 m-0">
                SELF-HOSTED AI CAPSULE WARDROBE
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight m-0 mt-1">
                Welcome to Tansu (箪笥)
              </h1>
            </div>
            {selectedValet && (
              <div className="flex items-center gap-3 border border-[var(--ink)] bg-[var(--surface)] px-3 py-2">
                <img
                  src={`/api/valets/${selectedValet.id}/avatar/default`}
                  alt={selectedValet.name}
                  className="w-11 h-12 border border-[var(--ink)] bg-[var(--bg)]"
                />
                <div>
                  <p className="font-bold text-sm uppercase m-0">
                    {selectedValet.name}
                  </p>
                  <p className="font-mono-meta text-[10px] opacity-75 m-0">
                    {selectedValet.tagline}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Step 1: Choose Primary Valet */}
          <div className="mb-6">
            <h2 className="font-mono-meta text-xs uppercase tracking-wider mb-3">
              01 // Choose Your Primary Wardrobe Valet
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {valets.map((v) => {
                const active = v.id === selectedValetId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleSelectValet(v.id)}
                    className="text-left p-3 border transition-transform hover:-translate-y-0.5 cursor-pointer flex gap-3 items-start"
                    style={{
                      backgroundColor: v.theme.surface,
                      color: v.theme.ink,
                      borderColor: v.theme.ink,
                      boxShadow: active
                        ? `3px 3px 0 ${v.theme.accent}`
                        : '1px 1px 0 transparent',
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
                        {active && (
                          <span
                            className="w-5 h-5 flex items-center justify-center border"
                            style={{
                              borderColor: v.theme.ink,
                              backgroundColor: v.theme.accent,
                              color: v.theme.accentInk || '#FFFFFF',
                            }}
                          >
                            <Check size={12} />
                          </span>
                        )}
                      </div>
                      <p className="font-mono-meta text-[10px] opacity-80 mt-0.5 mb-1.5">
                        {v.tagline}
                      </p>
                      <p className="text-xs leading-snug m-0 opacity-90">
                        “{v.microcopy.call_in_greeting}”
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Location & Unit */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6 pt-4 border-t border-[var(--ink)]/20">
            <div className="sm:col-span-2 relative">
              <label className="block font-mono-meta text-xs uppercase mb-1.5">
                02 // Local Weather City (Open-Meteo, no API key)
              </label>
              <div className="relative">
                <MapPin
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 opacity-60"
                />
                <input
                  type="text"
                  value={cityQuery}
                  onChange={(e) => void handleCityInput(e.target.value)}
                  placeholder="Search your city..."
                  className="w-full pl-9 pr-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                />
              </div>
              {matches.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 border border-[var(--ink)] bg-[var(--bg)] shadow-md">
                  {matches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setLocation({
                          name: m.label,
                          lat: m.latitude,
                          lon: m.longitude,
                        });
                        setCityQuery(m.label);
                        setMatches([]);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--surface)] border-b last:border-b-0 border-[var(--ink)]/20 cursor-pointer"
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
              <p className="font-mono-meta text-[11px] opacity-75 mt-1 mb-0">
                Selected: {location.name} ({location.lat.toFixed(2)},{' '}
                {location.lon.toFixed(2)})
              </p>
            </div>

            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1.5">
                Temperature Unit
              </label>
              <div className="grid grid-cols-2 border border-[var(--ink)]">
                {(['C', 'F'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setTempUnit(u)}
                    className={`py-2 font-mono-meta text-sm cursor-pointer ${
                      tempUnit === u
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                        : 'bg-[var(--surface)]'
                    }`}
                  >
                    °{u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Step 3: Starting Wardrobe */}
          <div className="pt-4 border-t border-[var(--ink)]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="flex items-start gap-2.5 cursor-pointer max-w-xl">
              <input
                type="checkbox"
                checked={seedSample}
                onChange={(e) => setSeedSample(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[var(--accent)]"
              />
              <span className="text-sm">
                <strong className="inline-flex items-center gap-1">
                  <Sparkles size={14} /> Load Sample Capsule Wardrobe (13 pieces)
                </strong>
                <span className="block font-mono-meta text-[11px] opacity-75 mt-0.5">
                  Includes workwear, tailoring, athleisure, 1 laundry item, and 1
                  unworn piece so you can test Daily Pull immediately.
                </span>
              </span>
            </label>

            <button
              type="button"
              disabled={submitting}
              onClick={handleFinish}
              className="manga-btn manga-btn-accent px-6 py-3 text-sm uppercase tracking-wide shrink-0"
            >
              {submitting ? 'Setting Up...' : 'Enter Tansu'}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
