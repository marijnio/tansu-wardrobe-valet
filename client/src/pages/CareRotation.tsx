import React, { useCallback, useEffect, useState } from 'react';
import { Droplets, Wind, Check } from 'lucide-react';
import type { CareSummary, GarmentCareStatus } from '@tansu/shared';
import { api } from '../api/client';
import { ValetAvatarPanel } from '../components/ValetAvatarPanel';
import { useValet } from '../context/ValetContext';

export function CareRotation() {
  const { activeValet, refreshCareBadge, showToast } = useValet();
  const [summary, setSummary] = useState<CareSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getCareSummary();
      setSummary(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load care view');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleStatusUpdate = async (params: {
    garmentIds?: string[];
    fromStatus?: GarmentCareStatus;
    toStatus: GarmentCareStatus;
    toastMessage: (count: number) => string;
  }) => {
    setUpdating(true);
    try {
      const res = await api.updateCareStatus({
        garmentIds: params.garmentIds,
        fromStatus: params.fromStatus,
        toStatus: params.toStatus,
      });
      setSummary(res.summary);
      await refreshCareBadge();
      showToast(params.toastMessage(res.updated_count));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Care update failed');
    } finally {
      setUpdating(false);
    }
  };

  if (!activeValet) return null;

  const avatarState =
    summary && summary.in_laundry.length > 0
      ? 'laundry_alert'
      : summary && summary.needs_refresh.length > 0
      ? 'default'
      : 'approved';

  const valetNote =
    summary && summary.in_laundry.length > 0
      ? activeValet.microcopy.laundry_alert
      : summary && summary.needs_refresh.length > 0
      ? activeValet.microcopy.refresh_alert ??
        'A few pieces could use a quick steam or airing out, though they are still wearable today.'
      : 'Everything is fresh and ready to wear.';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-muted m-0">Laundry &amp; garment care</p>
        <h1 className="text-2xl font-semibold tracking-tight m-0 mt-0.5">
          Laundry &amp; care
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
              Wearable now: {summary.available_count}/{summary.total_count}
            </span>
            <span className="px-3 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
              Needs refreshing: {summary.needs_refresh.length}
            </span>
            <span className="px-3 py-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
              In laundry: {summary.in_laundry.length}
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
          {/* In Laundry */}
          <section className="tansu-card p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2 pb-3 soft-divider">
              <div>
                <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
                  <Droplets size={16} className="text-muted" />
                  In laundry ({summary.in_laundry.length})
                </h2>
                <p className="text-xs text-muted m-0 mt-0.5">
                  Unavailable to wear right now.
                </p>
              </div>
              {summary.in_laundry.length > 0 && (
                <button
                  type="button"
                  disabled={updating}
                  onClick={() =>
                    void handleStatusUpdate({
                      fromStatus: 'in_laundry',
                      toStatus: 'ready',
                      toastMessage: (count) =>
                        `Marked ${count} ${count === 1 ? 'piece' : 'pieces'} ready.`,
                    })
                  }
                  className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs shrink-0"
                >
                  <Check size={13} /> Mark all ready
                </button>
              )}
            </div>

            {summary.in_laundry.length === 0 ? (
              <p className="text-sm text-muted m-0">
                Basket is clear. No garments currently in laundry.
              </p>
            ) : (
              <div className="space-y-2">
                {summary.in_laundry.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium m-0 truncate">
                        {g.name}
                      </p>
                      <p className="text-xs text-muted m-0 mt-0.5 truncate">
                        {g.brand ? `${g.brand} · ` : ''}
                        {g.fabric}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() =>
                        void handleStatusUpdate({
                          garmentIds: [g.id],
                          toStatus: 'ready',
                          toastMessage: () => `${g.name} marked ready.`,
                        })
                      }
                      className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white shrink-0"
                    >
                      <Check size={12} /> Mark ready
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Needs Refreshing */}
          <section className="tansu-card p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2 pb-3 soft-divider">
              <div>
                <h2 className="text-base font-semibold m-0 inline-flex items-center gap-2">
                  <Wind size={16} className="text-muted" />
                  Needs refreshing ({summary.needs_refresh.length})
                </h2>
                <p className="text-xs text-muted m-0 mt-0.5">
                  Wearable right now — steam, hang outside, or air out when convenient.
                </p>
              </div>
              {summary.needs_refresh.length > 0 && (
                <button
                  type="button"
                  disabled={updating}
                  onClick={() =>
                    void handleStatusUpdate({
                      fromStatus: 'needs_refresh',
                      toStatus: 'ready',
                      toastMessage: (count) =>
                        `Marked ${count} ${count === 1 ? 'piece' : 'pieces'} ready.`,
                    })
                  }
                  className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs shrink-0"
                >
                  <Check size={13} /> Mark all ready
                </button>
              )}
            </div>

            {summary.needs_refresh.length === 0 ? (
              <p className="text-sm text-muted m-0">
                Nothing needs steaming or airing out right now.
              </p>
            ) : (
              <div className="space-y-2">
                {summary.needs_refresh.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium m-0 truncate">
                        {g.name}
                      </p>
                      <p className="text-xs text-muted m-0 mt-0.5 truncate">
                        {g.brand ? `${g.brand} · ` : ''}
                        {g.fabric}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() =>
                          void handleStatusUpdate({
                            garmentIds: [g.id],
                            toStatus: 'in_laundry',
                            toastMessage: () => `${g.name} moved to laundry.`,
                          })
                        }
                        title="Move to laundry (unavailable)"
                        className="tansu-btn tansu-btn-secondary px-2.5 py-1.5 text-xs bg-white"
                      >
                        <Droplets size={12} /> In laundry
                      </button>
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() =>
                          void handleStatusUpdate({
                            garmentIds: [g.id],
                            toStatus: 'ready',
                            toastMessage: () => `${g.name} marked ready.`,
                          })
                        }
                        className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white"
                      >
                        <Check size={12} /> Mark ready
                      </button>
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
