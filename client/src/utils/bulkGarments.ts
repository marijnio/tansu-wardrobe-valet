import {
  getCategoryLabel,
  getConditionLabel,
  type BulkGarmentPatch,
  type CustomCategory,
  type Garment,
} from '@tansu/shared';
import { capitalize } from './garmentDisplay';

export interface SelectionFieldSummary<T> {
  kind: 'empty' | 'uniform' | 'mixed';
  summary: string;
  uniformValue?: T;
}

export function summarizeSelectionField<T>(
  garments: readonly Garment[],
  getter: (g: Garment) => T,
  formatValue: (val: T) => string
): SelectionFieldSummary<T> {
  if (garments.length === 0) {
    return { kind: 'empty', summary: 'None selected' };
  }

  const buckets = new Map<string, { val: T; label: string; count: number }>();
  for (const g of garments) {
    const val = getter(g);
    const label = formatValue(val);
    const existing = buckets.get(label);
    if (existing) {
      existing.count += 1;
    } else {
      buckets.set(label, { val, label, count: 1 });
    }
  }

  if (buckets.size === 1) {
    const only = Array.from(buckets.values())[0]!;
    return {
      kind: 'uniform',
      summary: `All: ${only.label}`,
      uniformValue: only.val,
    };
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
  const top = sorted
    .slice(0, 2)
    .map((entry) => `${entry.count} ${entry.label}`);
  const remaining = sorted.length - 2;
  const suffix = remaining > 0 ? ` + ${remaining} more` : '';
  return {
    kind: 'mixed',
    summary: `Mixed: ${top.join(', ')}${suffix}`,
  };
}

export interface NumericSelectionSummary {
  summary: string;
  min: number | null;
  max: number | null;
  untrackedCount: number;
}

export function summarizeNumericSelection(
  garments: readonly Garment[],
  getter: (g: Garment) => number | null,
  emptyLabel = 'Not tracked'
): NumericSelectionSummary {
  if (garments.length === 0) {
    return {
      summary: 'None selected',
      min: null,
      max: null,
      untrackedCount: 0,
    };
  }

  let min: number | null = null;
  let max: number | null = null;
  let untrackedCount = 0;

  for (const g of garments) {
    const val = getter(g);
    if (val === null || val === undefined || !Number.isFinite(val)) {
      untrackedCount += 1;
      continue;
    }
    if (min === null || val < min) min = val;
    if (max === null || val > max) max = val;
  }

  if (min === null || max === null) {
    return {
      summary: `All: ${emptyLabel}`,
      min: null,
      max: null,
      untrackedCount,
    };
  }

  const untrackedNote =
    untrackedCount > 0 ? ` (${untrackedCount} ${emptyLabel.toLowerCase()})` : '';

  if (min === max) {
    const summary =
      untrackedCount === 0 ? `All: ${min}` : `${min}${untrackedNote}`;
    return { summary, min, max, untrackedCount };
  }

  return {
    summary: `Range: ${min}–${max}${untrackedNote}`,
    min,
    max,
    untrackedCount,
  };
}

export function describeBulkPatch(
  patch: BulkGarmentPatch,
  options?: { customCategories?: CustomCategory[] }
): string[] {
  const parts: string[] = [];

  if (patch.condition !== undefined) {
    parts.push(
      patch.condition === null
        ? 'Condition → Not specified'
        : `Condition → ${getConditionLabel(patch.condition) ?? patch.condition}`
    );
  }

  if (patch.laundry_status !== undefined) {
    parts.push(
      patch.laundry_status === 'clean'
        ? 'Cleanliness → Clean'
        : patch.laundry_status === 'needs_wash'
        ? 'Cleanliness → Needs wash'
        : 'Cleanliness → Not tracked'
    );
  }

  if (patch.wears_since_wash !== undefined) {
    parts.push(
      patch.wears_since_wash === null
        ? 'Wears since wash → Not tracked'
        : `Wears since wash → ${patch.wears_since_wash}`
    );
  }

  if (patch.max_wears_before_wash !== undefined) {
    parts.push(`Wears / wash → ${patch.max_wears_before_wash}`);
  }

  if (patch.wear_count !== undefined) {
    parts.push(`Total wears → ${patch.wear_count}`);
  } else if (patch.wear_count_delta !== undefined) {
    const sign = patch.wear_count_delta >= 0 ? '+' : '';
    parts.push(`Total wears → ${sign}${patch.wear_count_delta}`);
  }

  if (patch.category !== undefined) {
    parts.push(
      `Category → ${getCategoryLabel(patch.category, options?.customCategories)}`
    );
  }

  if (patch.warmth !== undefined) {
    parts.push(`Warmth → ${capitalize(patch.warmth)}`);
  }

  if (patch.silhouette !== undefined) {
    parts.push(`Silhouette → ${capitalize(patch.silhouette)}`);
  }

  if (patch.weather_sensitive !== undefined) {
    parts.push(
      patch.weather_sensitive ? 'Weather → Delicate' : 'Weather → Standard'
    );
  }

  if (patch.brand !== undefined) {
    parts.push(
      patch.brand === null ? 'Brand → Cleared' : `Brand → ${patch.brand}`
    );
  }

  if (patch.size !== undefined) {
    parts.push(
      patch.size === null ? 'Size → Cleared' : `Size → ${patch.size}`
    );
  }

  return parts;
}

export function formatBulkPatchSummary(
  patch: BulkGarmentPatch,
  options?: { customCategories?: CustomCategory[] }
): string {
  const parts = describeBulkPatch(patch, options);
  if (parts.length === 0) return '';
  if (parts.length <= 3) return parts.join(', ');
  return `${parts.slice(0, 3).join(', ')} + ${parts.length - 3} more`;
}
