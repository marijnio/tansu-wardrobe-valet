import React, { useState } from 'react';
import { MapPin, Sparkles, Check, ArrowRight } from 'lucide-react';
import type { GeocodingResult, TempUnit } from '@tansu/shared';
import { api } from '../api/client';
import { useValet } from '../context/ValetContext';

export function Onboarding() {
  const {
    visibleValets,
    previewValetTheme,
    updateAppSettings,
    refreshCareBadge,
    showToast,
  } = useValet();

  const [selectedValetId, setSelectedValetId] = useState<string>(
    visibleValets[0]?.id ?? 'chino'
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
    visibleValets.find((v) => v.id === selectedValetId) ?? visibleValets[0];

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
    <div className="min-h-screen bg-[var(--bg)] py-8 px-4">
      <div className="max-w-4xl mx-auto">
        <div className="tansu-card rounded-3xl p-6 sm:p-8 space-y-7">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 soft-divider">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-muted">
                <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                <span>Self-hosted capsule wardrobe</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight m-0 mt-1">
                Welcome to Tansu
              </h1>
            </div>

            {selectedValet && (
              <div className="flex items-center gap-3 rounded-2xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2">
                <div className="valet-portrait-well w-11 h-13 px-0.5 pt-0.5 pb-0 flex items-end justify-center">
                  <img
                    src={`/api/valets/${selectedValet.id}/avatar/default`}
                    alt={selectedValet.name}
                    className="valet-portrait-img w-full h-full object-contain object-bottom"
                  />
                </div>
                <div>
                  <p className="font-semibold text-sm m-0">
                    {selectedValet.name}
                  </p>
                  <p className="text-xs text-muted m-0">
                    {selectedValet.tagline}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Step 1: Choose Primary Valet */}
          <div>
            <h2 className="text-sm font-semibold m-0 mb-1">
              1. Choose your primary valet
            </h2>
            <p className="text-xs text-muted m-0 mb-3.5">
              Each valet has their own styling philosophy and palette. You can switch or call in another anytime.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleValets.map((v) => {
                const active = v.id === selectedValetId;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleSelectValet(v.id)}
                    className="text-left p-3.5 rounded-2xl transition-all hover:shadow-md cursor-pointer flex gap-3 items-start"
                    style={{
                      backgroundColor: v.theme.surface,
                      color: v.theme.ink,
                      border: active
                        ? `2px solid ${v.theme.accent}`
                        : '1px solid rgba(17, 24, 39, 0.08)',
                    }}
                  >
                    <div
                      className="w-14 h-17 rounded-xl shrink-0 px-0.5 pt-0.5 pb-0 flex items-end justify-center overflow-hidden"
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
                        <span className="font-semibold text-sm flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: v.theme.accent }}
                          />
                          {v.name}
                        </span>
                        {active && (
                          <span
                            className="w-5 h-5 rounded-full flex items-center justify-center"
                            style={{
                              backgroundColor: v.theme.accent,
                              color: v.theme.accentInk || '#FFFFFF',
                            }}
                          >
                            <Check size={12} />
                          </span>
                        )}
                      </div>
                      <p className="text-xs opacity-70 mt-0.5 mb-1.5">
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
          </div>

          {/* Step 2: Location & Unit */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-[var(--border)]">
            <div className="sm:col-span-2 relative">
              <label className="block text-xs font-medium text-muted mb-1.5">
                2. Local weather city (Open-Meteo, no API key needed)
              </label>
              <div className="relative">
                <MapPin
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  type="text"
                  value={cityQuery}
                  onChange={(e) => void handleCityInput(e.target.value)}
                  placeholder="Search your city..."
                  className="tansu-input pl-9 pr-3.5 py-2 text-sm"
                />
              </div>
              {matches.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-[var(--border)] bg-white shadow-lg overflow-hidden">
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
                      className="w-full text-left px-3.5 py-2 text-xs hover:bg-[var(--surface)] border-b last:border-b-0 border-[var(--border)] cursor-pointer"
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted mt-1.5 mb-0 tabular-nums">
                Selected: {location.name} ({location.lat.toFixed(2)},{' '}
                {location.lon.toFixed(2)})
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">
                Temperature unit
              </label>
              <div className="grid grid-cols-2 p-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
                {(['C', 'F'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setTempUnit(u)}
                    className={`py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                      tempUnit === u
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-muted'
                    }`}
                  >
                    °{u}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Step 3: Starting Wardrobe */}
          <div className="pt-5 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="flex items-start gap-3 cursor-pointer max-w-xl p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)]">
              <input
                type="checkbox"
                checked={seedSample}
                onChange={(e) => setSeedSample(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[var(--accent)] rounded"
              />
              <span className="text-sm">
                <strong className="inline-flex items-center gap-1.5 font-semibold">
                  <Sparkles size={14} /> Load sample capsule wardrobe (13 pieces)
                </strong>
                <span className="block text-xs text-muted mt-1">
                  Includes workwear, tailoring, athleisure, 1 in-laundry item, and 2 needing a quick refresh so you can try Daily Pull right away.
                </span>
              </span>
            </label>

            <button
              type="button"
              disabled={submitting}
              onClick={handleFinish}
              className="tansu-btn tansu-btn-primary px-6 py-3 text-sm shrink-0"
            >
              {submitting ? 'Setting up...' : 'Get started'}
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
