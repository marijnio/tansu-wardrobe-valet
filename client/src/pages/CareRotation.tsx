import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Droplets, AlertTriangle, Clock, Sparkles, Check } from 'lucide-react';
import type { CareSummary } from '@tansu/shared';
import { api } from '../api/client';
import { ValetAvatarPanel } from '../components/ValetAvatarPanel';
import { useValet } from '../context/ValetContext';

export function CareRotation() {
  const { valets, activeValet, refreshCareBadge, showToast } = useValet();
  const valetNameById = new Map(valets.map((v) => [v.id, v.name]));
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
      <div>
        <p className="text-xs text-muted m-0">Rotation, laundry & care</p>
        <h1 className="text-2xl font-semibold tracking-tight m-0 mt-0.5">
          Garment care
        </h1>
      </div>

      <ValetAvatarPanel
        valet={activeValet}
        state={avatarState}
        briefing={valetNote}
        tag="Care check"
        compact
      >
        {summary && (
          <div className="flex flex-wrap gap-2 mt-3 text-xs tabular-nums">
            <span className="px-3 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
              Clean: {summary.clean_count}/{summary.total_count}
            </span>
            <span className="px-3 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
              Laundry: {summary.needs_wash.length}
            </span>
            <span className="px-3 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
              Needs rest: {summary.overworn.length}
            </span>
            <span className="px-3 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
              Unworn: {summary.dust_collectors.length}
            </span>
          </div>
        )}
      </ValetAvatarPanel>

      {loading || !summary ? (
        <div className="tansu-card p-6 text-sm text-muted text-center">
          {activeValet.microcopy.loading}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Laundry Basket */}
          <section className="tansu-card p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-3 soft-divider">
              <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
                <Droplets size={16} className="text-muted" />
                Laundry basket ({summary.needs_wash.length})
              </h2>
              {summary.needs_wash.length > 0 && (
                <button
                  type="button"
                  disabled={washing}
                  onClick={() => void handleWash()}
                  className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs"
                >
                  <Check size={13} /> Wash all
                </button>
              )}
            </div>

            {summary.needs_wash.length === 0 ? (
              <p className="text-sm text-muted m-0">
                Basket is clear. No garments currently waiting for wash.
              </p>
            ) : (
              <div className="space-y-2">
                {summary.needs_wash.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium m-0 truncate">
                        {g.name}
                      </p>
                      <p className="text-xs text-muted m-0 mt-0.5 tabular-nums">
                        {g.fabric}
                        {g.wears_since_wash !== null
                          ? ` · ${g.wears_since_wash}/${g.max_wears_before_wash} wears`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={washing}
                      onClick={() => void handleWash([g.id])}
                      className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white shrink-0"
                    >
                      Mark clean
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Overworn & Resting */}
          <section className="tansu-card p-5 space-y-3.5">
            <div className="pb-3 soft-divider">
              <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
                <AlertTriangle size={16} className="text-muted" />
                Needs rest ({summary.overworn.length})
              </h2>
            </div>

            {summary.overworn.length === 0 ? (
              <p className="text-sm text-muted m-0">
                No pieces are being over-rotated right now.
              </p>
            ) : (
              <div className="space-y-2">
                {summary.overworn.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium m-0">{g.name}</p>
                      <p className="text-xs text-muted m-0 mt-0.5 tabular-nums">
                        {g.recent_wears ?? 0} wears recently · {g.wear_count} total
                      </p>
                    </div>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-[var(--ink)] text-white font-medium">
                      Rest
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Unworn Pieces */}
          <section className="tansu-card p-5 space-y-3.5 lg:col-span-2">
            <div className="pb-3 soft-divider">
              <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
                <Clock size={16} className="text-muted" />
                Unworn pieces ({summary.dust_collectors.length})
              </h2>
            </div>

            {summary.dust_collectors.length === 0 ? (
              <p className="text-sm text-muted m-0">
                Every clean piece has seen recent rotation.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {summary.dust_collectors.map((g) => (
                  <div
                    key={g.id}
                    className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium m-0 truncate">
                        {g.name}
                      </p>
                      <p className="text-xs text-muted m-0 mt-0.5 tabular-nums">
                        {g.days_since_worn !== null && g.days_since_worn !== undefined
                          ? `Last worn ${g.days_since_worn} days ago`
                          : 'Never logged'}{' '}
                        · {g.fabric}
                      </p>
                    </div>
                    <Link
                      to={`/?focus=${encodeURIComponent(g.id)}`}
                      className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs no-underline shrink-0"
                    >
                      <Sparkles size={12} /> Style today
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Outfit History */}
          <section className="tansu-card p-5 space-y-3.5 lg:col-span-2">
            <div className="pb-3 soft-divider">
              <h2 className="text-base font-semibold m-0">
                Recent outfits ({summary.recent_logs.length})
              </h2>
            </div>

            {summary.recent_logs.length === 0 ? (
              <p className="text-sm text-muted m-0">
                Tap “Wear this” on Today’s pull to start logging outfits.
              </p>
            ) : (
              <div className="space-y-2.5">
                {summary.recent_logs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
                      <span className="font-semibold text-[var(--ink)]">
                        {new Date(log.worn_at).toLocaleDateString()}
                      </span>
                      <span>· {log.occasion}</span>
                      <span>
                        · Valet: {valetNameById.get(log.valet_id) ?? log.valet_id}
                      </span>
                      {log.weather_snapshot && (
                        <span>
                          · {log.weather_snapshot.temperature}°
                          {log.weather_snapshot.unit}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {log.garments.map((g) => (
                        <span
                          key={g.id}
                          className="text-xs px-2.5 py-1 rounded-full bg-white border border-[var(--border)] text-[var(--ink)]"
                        >
                          {g.name}
                        </span>
                      ))}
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
