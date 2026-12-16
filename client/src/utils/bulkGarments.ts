import {
  getCareStatusLabel,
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

  if (patch.care_status !== undefined) {
    parts.push(`Care status → ${getCareStatusLabel(patch.care_status)}`);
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
