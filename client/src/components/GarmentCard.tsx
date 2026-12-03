import React from 'react';
import {
  Droplets,
  AlertTriangle,
  Clock,
  CloudRain,
  Pencil,
  Check,
  ExternalLink,
} from 'lucide-react';
import type { Garment } from '@tansu/shared';

interface GarmentCardProps {
  garment: Garment;
  onToggleLaundry: (garment: Garment) => void;
  onEdit: (garment: Garment) => void;
  togglingLaundry?: boolean;
}

const COLOR_MAP: Record<string, string> = {
  black: '#1A1A1A',
  'faded black': '#3A3A3A',
  charcoal: '#424549',
  ecru: '#EFECE2',
  'off-white': '#F7F5EE',
  white: '#FFFFFF',
  bone: '#E6E1D3',
  stone: '#C8C2B4',
  khaki: '#B6A789',
  sand: '#D4C3A3',
  olive: '#5A6345',
  moss: '#48523A',
  indigo: '#283A5E',
  cobalt: '#2563EB',
  slate: '#5D6B7A',
  terracotta: '#C85A3F',
  tobacco: '#8D5B34',
  brown: '#6B4423',
  mustard: '#D4A017',
  ochre: '#C68B2C',
  silver: '#B8C0C8',
};

function swatchHex(name: string): string {
  const key = name.trim().toLowerCase();
  return COLOR_MAP[key] || '#9E9B93';
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function parseSafeStoreLink(
  raw: string | null | undefined
): { href: string; label: string } | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const label = parsed.hostname.replace(/^www\./i, '') || 'Store';
    return { href: parsed.href, label };
  } catch {
    return null;
  }
}

export function GarmentCard({
  garment,
  onToggleLaundry,
  onEdit,
  togglingLaundry = false,
}: GarmentCardProps) {
  const isWash = garment.laundry_status === 'needs_wash';
  const storeLink = parseSafeStoreLink(garment.store_url);
  const primarySwatch = garment.colors[0]
    ? swatchHex(garment.colors[0])
    : '#EAE8E1';

  return (
    <article className="tansu-card flex flex-col justify-between overflow-hidden">
      <div>
        {/* Image or soft fabric & swatch tile */}
        <div className="relative aspect-[4/3] bg-[var(--surface)] overflow-hidden border-b border-[var(--border)]">
          {garment.thumb_path || garment.image_path ? (
            <img
              src={garment.thumb_path || garment.image_path || ''}
              alt={garment.name}
              className="w-full h-full object-cover block"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full p-3.5 flex flex-col justify-between bg-[var(--bg)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-white border border-[var(--border)] text-muted font-medium">
                  {capitalize(garment.category)}
                </span>
                <div className="flex items-center gap-1">
                  {garment.colors.slice(0, 3).map((c) => (
                    <span
                      key={c}
                      title={c}
                      className="w-4 h-4 rounded-full border border-black/15 inline-block"
                      style={{ backgroundColor: swatchHex(c) }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2.5 bg-white/90 rounded-xl px-3 py-2 border border-[var(--border)]">
                <span
                  className="w-5 h-5 rounded-md shrink-0 border border-black/10"
                  style={{ backgroundColor: primarySwatch }}
                />
                <span className="text-xs text-[var(--ink)] font-medium truncate">
                  {garment.fabric}
                </span>
              </div>
            </div>
          )}

          {/* Status badges */}
          <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
            {isWash && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] inline-flex items-center gap-1 font-medium">
                <Droplets size={11} /> Needs wash
              </span>
            )}
            {garment.is_overworn && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--ink)] text-white inline-flex items-center gap-1 font-medium">
                <AlertTriangle size={11} /> Rest
              </span>
            )}
            {garment.is_dust_collector && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-white/95 border border-[var(--border)] text-[var(--ink)] inline-flex items-center gap-1 font-medium">
                <Clock size={11} /> Unworn
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onEdit(garment)}
            className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 border border-[var(--border)] flex items-center justify-center text-[var(--ink)] hover:bg-white cursor-pointer shadow-xs"
            title="Edit garment"
          >
            <Pencil size={13} />
          </button>
        </div>

        {/* Details */}
        <div className="p-4">
          <h3 className="font-semibold text-sm leading-snug m-0 text-[var(--ink)]">
            {garment.name}
          </h3>
          <p className="text-xs text-muted m-0 mt-1">
            {capitalize(garment.silhouette)} · {garment.fabric}
            {garment.size ? ` · ${garment.size}` : ''}
          </p>

          <div className="flex flex-wrap items-center gap-1.5 mt-3 text-xs">
            {garment.size && (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--ink)] font-medium">
                Size {garment.size}
              </span>
            )}
            <span className="tabular-nums px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-[var(--ink)]">
              {garment.wear_count} wears
            </span>
            <span className="tabular-nums px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted">
              Cycle {garment.wears_since_wash}/{garment.max_wears_before_wash}
            </span>
            {garment.weather_sensitive && (
              <span
                className="px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted inline-flex items-center gap-1"
                title="Protect from rain"
              >
                <CloudRain size={11} /> Delicate
              </span>
            )}
            {storeLink && (
              <a
                href={storeLink.href}
                target="_blank"
                rel="noopener noreferrer"
                title={storeLink.href}
                className="px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted hover:text-[var(--ink)] hover:border-[var(--border-strong)] inline-flex items-center gap-1 max-w-[160px] no-underline transition-colors"
              >
                <ExternalLink size={11} className="shrink-0" />
                <span className="truncate">{storeLink.label}</span>
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="px-4 pb-3.5 pt-2.5 border-t border-[var(--border)] flex items-center justify-between gap-2">
        <span className="text-xs text-muted truncate tabular-nums">
          {garment.days_since_worn !== null && garment.days_since_worn !== undefined
            ? garment.days_since_worn === 0
              ? 'Worn today'
              : `${garment.days_since_worn}d ago`
            : 'Never logged'}
        </span>

        <button
          type="button"
          disabled={togglingLaundry}
          onClick={() => onToggleLaundry(garment)}
          title={isWash ? 'Mark as clean' : 'Mark as dirty'}
          aria-label={
            isWash
              ? `Mark ${garment.name} as clean`
              : `Mark ${garment.name} as dirty`
          }
          className={`tansu-btn px-3 py-1 text-xs ${
            isWash ? 'tansu-btn-primary' : 'tansu-btn-secondary'
          }`}
        >
          {isWash ? <Check size={12} /> : <Droplets size={12} />}
          {isWash ? 'Mark clean' : 'Mark dirty'}
        </button>
      </div>
    </article>
  );
}
