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
  const dateLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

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
                  <CloudRain size={12} /> {weather.precipitation_prob}% rain
                </span>
              )}
              {weather.is_windy && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-muted inline-flex items-center gap-1 tabular-nums">
                  <Wind size={12} /> {weather.wind_speed}
                </span>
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
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-white border border-[var(--border)]">
            {OCCASIONS.map((occ) => (
              <button
                key={occ}
                type="button"
                onClick={() => {
                  if (focusGarmentId) setSearchParams({});
                  setOccasion(occ);
                }}
                className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  occasion === occ
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-muted hover:text-[var(--ink)]'
                }`}
              >
                {occ}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void fetchPull({ force: true })}
            className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs bg-white"
            title="Generate fresh pull"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>Refresh</span>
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
        tag={pull?.source === 'llm' ? `${occasion} · AI` : occasion}
      />

      {/* Recommendations */}
      {loading ? (
        <div className="tansu-card p-8 text-center text-sm text-muted">
          {activeValet.microcopy.loading}
        </div>
      ) : pull && pull.recommendations.length > 0 ? (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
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
            void fetchPull({ force: true });
            void refreshCareBadge();
          }}
        />
      )}
    </div>
  );
}
