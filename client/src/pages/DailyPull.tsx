import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CloudRain,
  Thermometer,
  Wind,
  RefreshCw,
  Plus,
  Sparkles,
  Droplets,
} from 'lucide-react';
import type { DailyPullResponse, OutfitRecommendation } from '@tansu/shared';
import { api } from '../api/client';
import { DailyPullCard } from '../components/DailyPullCard';
import { GarmentFormModal } from '../components/GarmentFormModal';
import { ValetAvatarPanel } from '../components/ValetAvatarPanel';
import { useValet } from '../context/ValetContext';

const OCCASIONS = [
  'Everyday',
  'Dinner / Date',
  'Meeting / Office',
  'Rainy Commute',
  'Gym / Errands',
];

export function DailyPull() {
  const [searchParams, setSearchParams] = useSearchParams();
  const focusGarmentId = searchParams.get('focus') ?? undefined;

  const {
    activeValet,
    calledInOccasion,
    refreshCareBadge,
    showToast,
  } = useValet();

  const [occasion, setOccasion] = useState(calledInOccasion || 'Everyday');
  const [pull, setPull] = useState<DailyPullResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [wearingId, setWearingId] = useState<string | null>(null);
  const [wornIds, setWornIds] = useState<Set<string>>(new Set());
  const [addModalOpen, setAddModalOpen] = useState(false);

  useEffect(() => {
    if (calledInOccasion) {
      setOccasion(calledInOccasion);
    }
  }, [calledInOccasion]);

  const fetchPull = useCallback(
    async (opts?: { force?: boolean }) => {
      if (!activeValet) return;
      if (opts?.force) setRefreshing(true);
      else setLoading(true);
      try {
        const res =
          opts?.force || focusGarmentId
            ? await api.generateDailyPull({
                valetId: activeValet.id,
                occasion,
                focusGarmentId,
              })
            : await api.getDailyPull({
                valetId: activeValet.id,
                occasion,
              });
        setPull(res);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : activeValet.microcopy.error
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeValet, occasion, focusGarmentId, showToast]
  );

  useEffect(() => {
    void fetchPull();
  }, [fetchPull]);

  const handleWearThis = async (rec: OutfitRecommendation) => {
    if (!activeValet) return;
    setWearingId(rec.id);
    try {
      await api.wearOutfit({
        garmentIds: rec.garment_ids,
        valetId: activeValet.id,
        occasion: rec.occasion,
        briefing: rec.briefing,
      });
      setWornIds((prev) => new Set(prev).add(rec.id));
      showToast(activeValet.microcopy.outfit_logged);
      await refreshCareBadge();
      if (focusGarmentId) {
        setSearchParams({});
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : activeValet.microcopy.error
      );
    } finally {
      setWearingId(null);
    }
  };

  const handleLoadSample = async () => {
    setRefreshing(true);
    try {
      await api.seedSampleWardrobe();
      await refreshCareBadge();
      await fetchPull({ force: true });
      showToast('Sample capsule wardrobe loaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load sample');
      setRefreshing(false);
    }
  };

  if (!activeValet) return null;

  const weather = pull?.weather;

  return (
    <div className="space-y-5">
      {/* Weather & Occasion Bar */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 hairline-b">
        <div>
          <p className="font-mono-meta text-xs uppercase tracking-wider opacity-70 m-0">
            THE DAILY PULL // {new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
          </p>
          {weather ? (
            <div className="flex flex-wrap items-center gap-3 mt-1">
              <span className="text-xl sm:text-2xl font-bold tracking-tight inline-flex items-center gap-1.5">
                <Thermometer size={20} />
                {weather.temperature}°{weather.unit}
              </span>
              <span className="font-mono-meta text-xs px-2 py-0.5 border border-[var(--ink)] bg-[var(--surface)]">
                {weather.location_name} · {weather.condition}
              </span>
              <span className="font-mono-meta text-xs opacity-75 inline-flex items-center gap-1">
                L {weather.temp_min}° / H {weather.temp_max}°
              </span>
              {weather.is_rainy && (
                <span className="font-mono-meta text-xs px-2 py-0.5 border border-[var(--ink)] bg-[var(--accent)] text-[var(--accent-ink)] inline-flex items-center gap-1">
                  <CloudRain size={12} /> {weather.precipitation_prob}% rain
                </span>
              )}
              {weather.is_windy && (
                <span className="font-mono-meta text-xs opacity-75 inline-flex items-center gap-1">
                  <Wind size={12} /> {weather.wind_speed}
                </span>
              )}
            </div>
          ) : (
            <p className="text-sm font-mono-meta mt-1 mb-0 opacity-75">
              {activeValet.microcopy.loading}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {OCCASIONS.map((occ) => (
            <button
              key={occ}
              type="button"
              onClick={() => {
                if (focusGarmentId) setSearchParams({});
                setOccasion(occ);
              }}
              className={`px-2.5 py-1.5 text-xs font-mono-meta border border-[var(--ink)] cursor-pointer ${
                occasion === occ
                  ? 'bg-[var(--ink)] text-[var(--bg)] font-semibold'
                  : 'bg-[var(--surface)] hover:bg-[var(--bg)]'
              }`}
            >
              {occ}
            </button>
          ))}

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void fetchPull({ force: true })}
            className="manga-btn manga-btn-surface px-3 py-1.5 text-xs font-mono-meta"
            title="Generate fresh pull"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            Re-pull
          </button>
        </div>
      </section>

      {/* Active Valet Briefing */}
      <ValetAvatarPanel
        valet={activeValet}
        state={pull?.avatar_state ?? 'default'}
        briefing={
          loading
            ? activeValet.microcopy.loading
            : pull?.summary_line ?? activeValet.microcopy.loading
        }
        tag={
          pull?.source === 'llm'
            ? `${occasion.toUpperCase()} // AI`
            : `${occasion.toUpperCase()} // RACK`
        }
      />

      {/* Recommendations */}
      {loading ? (
        <div className="manga-card p-8 text-center font-mono-meta text-sm">
          {activeValet.microcopy.loading}
        </div>
      ) : pull && pull.recommendations.length > 0 ? (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {pull.recommendations.map((rec, idx) => (
            <DailyPullCard
              key={rec.id}
              recommendation={rec}
              index={idx}
              wearing={wearingId === rec.id}
              wornSuccess={wornIds.has(rec.id)}
              onWearThis={handleWearThis}
            />
          ))}
        </section>
      ) : (
        <section className="manga-panel bg-[var(--surface)] p-6 text-center space-y-4">
          <p className="text-base font-medium m-0">
            {pull?.summary_line || activeValet.microcopy.empty_closet}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="manga-btn manga-btn-accent px-4 py-2 text-xs uppercase"
            >
              <Plus size={14} /> Log Garment
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              className="manga-btn manga-btn-surface px-4 py-2 text-xs uppercase"
            >
              <Sparkles size={14} /> Load Sample Capsule
            </button>
            <Link
              to="/care"
              className="manga-btn manga-btn-surface px-4 py-2 text-xs uppercase no-underline text-[var(--ink)]"
            >
              <Droplets size={14} /> Check Laundry
            </Link>
          </div>
        </section>
      )}

      {addModalOpen && (
        <GarmentFormModal
          onClose={() => setAddModalOpen(false)}
          onSaved={() => {
            setAddModalOpen(false);
            void fetchPull({ force: true });
            void refreshCareBadge();
          }}
        />
      )}
    </div>
  );
}
