import type { AppSettings, CareSummary, Garment } from '@tansu/shared';
import {
  getRecentWearEvents,
  listGarments,
  listOutfitLogs,
} from '../db/repositories.js';

const DELICATE_FABRIC_PATTERN =
  /suede|nubuck|raw denim|selvedge|silk|cashmere|leather|velvet|corduroy/i;

export function isFabricWeatherSensitive(garment: Garment): boolean {
  return (
    garment.weather_sensitive || DELICATE_FABRIC_PATTERN.test(garment.fabric)
  );
}

export function enrichGarmentsWithRotation(
  garments: Garment[],
  settings: AppSettings
): Garment[] {
  const now = Date.now();
  const windowMs = settings.overworn_days_window * 24 * 60 * 60 * 1000;
  const sinceIso = new Date(now - windowMs).toISOString();
  const events = getRecentWearEvents(sinceIso);

  const recentCounts = new Map<string, number>();
  const recentDaySets = new Map<string, Set<string>>();

  for (const ev of events) {
    recentCounts.set(ev.garment_id, (recentCounts.get(ev.garment_id) ?? 0) + 1);
    const dayKey = ev.worn_at.slice(0, 10);
    const set = recentDaySets.get(ev.garment_id) ?? new Set<string>();
    set.add(dayKey);
    recentDaySets.set(ev.garment_id, set);
  }

  const todayKey = new Date(now).toISOString().slice(0, 10);
  const yesterdayKey = new Date(now - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  return garments.map((g) => {
    const recentWears = recentCounts.get(g.id) ?? 0;
    const daySet = recentDaySets.get(g.id);
    const wornConsecutive =
      Boolean(daySet?.has(todayKey)) && Boolean(daySet?.has(yesterdayKey));

    const daysSinceWorn = g.last_worn_at
      ? Math.max(
          0,
          Math.floor((now - new Date(g.last_worn_at).getTime()) / (24 * 60 * 60 * 1000))
        )
      : null;

    const daysSinceCreated = Math.max(
      0,
      Math.floor((now - new Date(g.created_at).getTime()) / (24 * 60 * 60 * 1000))
    );

    const isOverworn =
      recentWears >= settings.overworn_threshold || wornConsecutive;

    const isDustCollector =
      g.laundry_status !== 'needs_wash' &&
      ((daysSinceWorn !== null &&
        daysSinceWorn >= settings.dust_collector_days) ||
        (daysSinceWorn === null && daysSinceCreated >= 7));

    return {
      ...g,
      weather_sensitive: isFabricWeatherSensitive(g),
      recent_wears: recentWears,
      is_overworn: isOverworn,
      is_dust_collector: isDustCollector,
      days_since_worn: daysSinceWorn,
    };
  });
}

export function getCareSummary(settings: AppSettings): CareSummary {
  const garments = enrichGarmentsWithRotation(listGarments(), settings);
  const needs_wash = garments.filter((g) => g.laundry_status === 'needs_wash');
  const overworn = garments.filter((g) => g.is_overworn);
  const dust_collectors = garments.filter((g) => g.is_dust_collector);
  const clean_count = garments.filter((g) => g.laundry_status === 'clean').length;
  const recent_logs = listOutfitLogs(15);

  return {
    needs_wash,
    overworn,
    dust_collectors,
    clean_count,
    total_count: garments.length,
    recent_logs,
  };
}
