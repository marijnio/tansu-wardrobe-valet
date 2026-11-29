import React, { useCallback, useEffect, useRef, useState } from 'react';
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
    settings,
    refreshCareBadge,
    showToast,
  } = useValet();

  const [occasion, setOccasion] = useState(calledInOccasion || 'Everyday');
  const [pull, setPull] = useState<DailyPullResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [confirmingRefresh, setConfirmingRefresh] = useState(false);
  const [wearingId, setWearingId] = useState<string | null>(null);
  const [wornIds, setWornIds] = useState<Set<string>>(new Set());
  const [addModalOpen, setAddModalOpen] = useState(false);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (calledInOccasion) {
      setOccasion(calledInOccasion);
    }
  }, [calledInOccasion]);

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

  const handleGenerate = async (mode?: 'llm' | 'local') => {
    if (!activeValet) return;
    setGenerating(true);
    try {
      const res = await api.generateDailyPull({
        valetId: activeValet.id,
        occasion,
        focusGarmentId,
        mode,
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
        setSearchParams({}, { replace: true });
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

  const llmConfigured = Boolean(settings?.llm_configured);
  const weather = pull?.weather;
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
    ? `${occasion} · AI (cached)`
    : `${occasion} · Local`;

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
            {OCCASIONS.map((occ) => {
              const isCached = pull?.cached_occasions?.includes(occ) ?? false;
              return (
                <button
                  key={occ}
                  type="button"
                  onClick={() => {
                    if (focusGarmentId) setSearchParams({});
                    setConfirmingRefresh(false);
                    setOccasion(occ);
                  }}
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
          </div>

          {hasPull && (
            <button
              type="button"
              disabled={generating || loading}
              onClick={() => {
                if (llmConfigured) {
                  setConfirmingRefresh((prev) => !prev);
                } else {
                  void handleGenerate('local');
                }
              }}
              className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs bg-white"
              title="Generate fresh pull"
            >
              <RefreshCw
                size={13}
                className={generating ? 'animate-spin' : ''}
              />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </section>

      {/* Active Valet Briefing */}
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

      {/* Recommendations / Confirmation / Empty States */}
      {loading ? (
        <div className="tansu-card p-8 text-center text-sm text-muted">
          {activeValet.microcopy.loading}
        </div>
      ) : focusGarmentId && (pull?.clean_count ?? 2) >= 2 ? (
        <section className="tansu-card p-6 sm:p-8 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold m-0 text-[var(--ink)]">
              Style selected piece for {occasion}?
            </h2>
            <p className="text-xs text-muted m-0 leading-relaxed">
              {llmConfigured
                ? `Confirm to send a prompt to ${settings?.llm_model ?? 'your LLM'} (${settings?.llm_provider ?? 'AI'}) featuring your selected piece. No tokens are spent until you confirm.`
                : 'Confirm to generate outfits featuring your selected piece using local wardrobe rules.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate(llmConfigured ? 'llm' : 'local')}
              className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
            >
              <Sparkles size={14} />
              <span>
                {generating
                  ? 'Generating...'
                  : llmConfigured
                  ? 'Confirm & generate with AI'
                  : 'Generate pull'}
              </span>
            </button>
            {llmConfigured && (
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate('local')}
                className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
              >
                Use local rules (0 tokens)
              </button>
            )}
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
      ) : pull?.needs_generation && (pull.clean_count ?? 0) >= 2 ? (
        <section className="tansu-card p-6 sm:p-8 text-center space-y-4">
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold m-0 text-[var(--ink)]">
              Generate {occasion} pull?
            </h2>
            <p className="text-xs text-muted m-0 leading-relaxed">
              {llmConfigured
                ? `No pull is cached for ${activeValet.name} · ${occasion} today. Confirm to send a prompt to ${settings?.llm_model ?? 'your LLM'} (${settings?.llm_provider ?? 'AI'}) — nothing is sent automatically.`
                : `No pull is cached for ${activeValet.name} · ${occasion} today. Generate outfits using local wardrobe rules.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate(llmConfigured ? 'llm' : 'local')}
              className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
            >
              <Sparkles size={14} />
              <span>
                {generating
                  ? 'Generating...'
                  : llmConfigured
                  ? 'Confirm & generate with AI'
                  : 'Generate pull'}
              </span>
            </button>
            {llmConfigured && (
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate('local')}
                className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
              >
                Use local rules (0 tokens)
              </button>
            )}
          </div>
        </section>
      ) : pull && pull.recommendations.length > 0 ? (
        <div className="space-y-4">
          {confirmingRefresh && (
            <div className="tansu-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--surface)]">
              <p className="text-xs text-[var(--ink)] m-0">
                Replace today’s cached {occasion} pull with a fresh prompt to{' '}
                <strong>{settings?.llm_model ?? 'your LLM'}</strong>?
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void handleGenerate('llm')}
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
                  onClick={() => void handleGenerate('local')}
                  className="tansu-btn tansu-btn-secondary px-3.5 py-1.5 text-xs bg-white"
                >
                  Use local rules (0 tokens)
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
