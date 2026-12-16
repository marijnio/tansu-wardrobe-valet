import type { CareSummary, Garment } from '@tansu/shared';
import { listGarments } from '../db/repositories.js';

const DELICATE_FABRIC_PATTERN =
  /suede|nubuck|raw denim|selvedge|silk|cashmere|leather|velvet|corduroy/i;

export function isFabricWeatherSensitive(garment: Garment): boolean {
  return (
    garment.weather_sensitive || DELICATE_FABRIC_PATTERN.test(garment.fabric)
  );
}

export function enrichGarmentsWithCare(garments: Garment[]): Garment[] {
  return garments.map((g) => ({
    ...g,
    weather_sensitive: isFabricWeatherSensitive(g),
  }));
}

export function getCareSummary(): CareSummary {
  const garments = enrichGarmentsWithCare(listGarments());
  const in_laundry = garments.filter((g) => g.care_status === 'in_laundry');
  const needs_refresh = garments.filter(
    (g) => g.care_status === 'needs_refresh'
  );
  const ready_count = garments.filter((g) => g.care_status === 'ready').length;
  const available_count = garments.length - in_laundry.length;

  return {
    in_laundry,
    needs_refresh,
    ready_count,
    available_count,
    total_count: garments.length,
  };
}
