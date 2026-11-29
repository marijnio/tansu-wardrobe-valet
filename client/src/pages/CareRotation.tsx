import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Droplets, AlertTriangle, Clock, Sparkles, Check } from 'lucide-react';
import type { CareSummary } from '@tansu/shared';
import { api } from '../api/client';
import { ValetAvatarPanel } from '../components/ValetAvatarPanel';
import { useValet } from '../context/ValetContext';

export function CareRotation() {
  const { activeValet, refreshCareBadge, showToast } = useValet();
  const [summary, setSummary] = useState<CareSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [washing, setWashing] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getCareSummary();
      setSummary(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load care ledger');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleWash = async (garmentIds?: string[]) => {
    setWashing(true);
    try {
      const res = await api.washLaundry(
        garmentIds ? { garmentIds } : { all: true }
      );
      setSummary(res.summary);
      await refreshCareBadge();
      showToast(`Marked ${res.updated_count} item(s) clean.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Wash update failed');
    } finally {
      setWashing(false);
    }
  };

  if (!activeValet) return null;

  const avatarState =
    summary && summary.needs_wash.length > 0
      ? 'laundry_alert'
      : summary && summary.overworn.length > 0
      ? 'judging'
      : 'approved';

  const valetNote =
    summary && summary.needs_wash.length > 0
      ? activeValet.microcopy.laundry_alert
      : summary && summary.overworn.length > 0
      ? activeValet.microcopy.overworn_alert
      : summary && summary.dust_collectors.length > 0
      ? activeValet.microcopy.dust_collector
      : 'Everything is balanced. Fabrics are rested and ready.';

  return (
    <div className="space-y-6">
      <div className="pb-4 hairline-b">
        <p className="font-mono-meta text-xs uppercase tracking-wider opacity-70 m-0">
          ROTATION, LAUNDRY & CARE
        </p>
        <h1 className="text-2xl font-bold tracking-tight m-0 mt-0.5">
          Garment Longevity Ledger
        </h1>
      </div>

      <ValetAvatarPanel
        valet={activeValet}
        state={avatarState}
        briefing={valetNote}
        tag="CARE CHECK"
        compact
      >
        {summary && (
          <div className="flex flex-wrap gap-2 mt-3">
            <span className="font-mono-meta text-xs px-2 py-1 border border-[var(--ink)] bg-[var(--bg)]">
              CLEAN: {summary.clean_count}/{summary.total_count}
            </span>
            <span className="font-mono-meta text-xs px-2 py-1 border border-[var(--ink)] bg-[var(--bg)]">
              LAUNDRY: {summary.needs_wash.length}
            </span>
            <span className="font-mono-meta text-xs px-2 py-1 border border-[var(--ink)] bg-[var(--bg)]">
              OVERWORN: {summary.overworn.length}
            </span>
            <span className="font-mono-meta text-xs px-2 py-1 border border-[var(--ink)] bg-[var(--bg)]">
              DUST COLLECTORS: {summary.dust_collectors.length}
            </span>
          </div>
        )}
      </ValetAvatarPanel>

      {loading || !summary ? (
        <div className="manga-card p-6 font-mono-meta text-sm text-center">
          {activeValet.microcopy.loading}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Laundry Basket */}
          <section className="manga-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 hairline-b">
              <h2 className="text-base font-bold m-0 inline-flex items-center gap-2">
                <Droplets size={16} /> Laundry Basket ({summary.needs_wash.length})
              </h2>
              {summary.needs_wash.length > 0 && (
                <button
                  type="button"
                  disabled={washing}
                  onClick={() => void handleWash()}
                  className="manga-btn manga-btn-accent px-3 py-1 text-xs font-mono-meta uppercase"
                >
                  <Check size={13} /> Wash All
                </button>
              )}
            </div>

            {summary.needs_wash.length === 0 ? (
              <p className="text-sm opacity-75 m-0">
                Basket is clear. No garments currently waiting for wash.
              </p>
            ) : (
              <div className="space-y-2">
                {summary.needs_wash.map((g) => (
                  <div
                    key={g.id}
                    className="p-2.5 border border-[var(--ink)] bg-[var(--surface)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold m-0 truncate">
                        {g.name}
                      </p>
                      <p className="font-mono-meta text-[11px] opacity-75 m-0">
                        {g.fabric} · {g.wears_since_wash}/{g.max_wears_before_wash}{' '}
                        wears
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={washing}
                      onClick={() => void handleWash([g.id])}
                      className="manga-btn manga-btn-surface px-2.5 py-1 text-xs font-mono-meta shrink-0"
                    >
                      Mark Clean
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Overworn & Resting */}
          <section className="manga-card p-4 space-y-3">
            <div className="pb-2 hairline-b">
              <h2 className="text-base font-bold m-0 inline-flex items-center gap-2">
                <AlertTriangle size={16} /> Overworn / Needs Rest ({summary.overworn.length})
              </h2>
            </div>

            {summary.overworn.length === 0 ? (
              <p className="text-sm opacity-75 m-0">
                No pieces are being over-rotated right now.
              </p>
            ) : (
              <div className="space-y-2">
                {summary.overworn.map((g) => (
                  <div
                    key={g.id}
                    className="p-2.5 border border-[var(--ink)] bg-[var(--surface)] flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-semibold m-0">{g.name}</p>
                      <p className="font-mono-meta text-[11px] opacity-75 m-0">
                        {g.recent_wears ?? 0} wears recently · Total {g.wear_count}
                      </p>
                    </div>
                    <span className="font-mono-meta text-[10px] px-2 py-0.5 border border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]">
                      REST
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Dust Collectors */}
          <section className="manga-card p-4 space-y-3 lg:col-span-2">
            <div className="pb-2 hairline-b">
              <h2 className="text-base font-bold m-0 inline-flex items-center gap-2">
                <Clock size={16} /> Dust Collectors ({summary.dust_collectors.length})
              </h2>
            </div>

            {summary.dust_collectors.length === 0 ? (
              <p className="text-sm opacity-75 m-0">
                Every clean piece has seen recent rotation.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {summary.dust_collectors.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 border border-[var(--ink)] bg-[var(--surface)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold m-0 truncate">
                        {g.name}
                      </p>
                      <p className="font-mono-meta text-[11px] opacity-75 m-0">
                        {g.days_since_worn !== null && g.days_since_worn !== undefined
                          ? `Last worn ${g.days_since_worn} days ago`
                          : 'Never logged'}{' '}
                        · {g.fabric}
                      </p>
                    </div>
                    <Link
                      to={`/?focus=${encodeURIComponent(g.id)}`}
                      className="manga-btn manga-btn-accent px-3 py-1.5 text-xs font-mono-meta no-underline shrink-0"
                    >
                      <Sparkles size={12} /> Style Today
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Outfit History */}
          <section className="manga-card p-4 space-y-3 lg:col-span-2">
            <div className="pb-2 hairline-b">
              <h2 className="text-base font-bold m-0">
                Recent Outfit Log ({summary.recent_logs.length})
              </h2>
            </div>

            {summary.recent_logs.length === 0 ? (
              <p className="text-sm opacity-75 m-0">
                Tap “Wear This” on Daily Pull to start logging outfits.
              </p>
            ) : (
              <div className="space-y-2.5">
                {summary.recent_logs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 border border-[var(--ink)] bg-[var(--surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-mono-meta text-[11px]">
                        <span className="font-semibold uppercase">
                          {new Date(log.worn_at).toLocaleDateString()}
                        </span>
                        <span>· {log.occasion}</span>
                        <span className="uppercase opacity-75">
                          · Valet: {log.valet_id}
                        </span>
                        {log.weather_snapshot && (
                          <span className="opacity-75">
                            · {log.weather_snapshot.temperature}°
                            {log.weather_snapshot.unit}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {log.garments.map((g) => (
                          <span
                            key={g.id}
                            className="font-mono-meta text-[11px] px-2 py-0.5 border border-[var(--ink)] bg-[var(--bg)]"
                          >
                            {g.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
