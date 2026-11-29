import React from 'react';
import { Droplets, AlertTriangle, Clock, CloudRain, Pencil } from 'lucide-react';
import type { Garment } from '@tansu/shared';

interface GarmentCardProps {
  garment: Garment;
  onToggleLaundry: (garment: Garment) => void;
  onEdit: (garment: Garment) => void;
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

export function GarmentCard({
  garment,
  onToggleLaundry,
  onEdit,
}: GarmentCardProps) {
  const isWash = garment.laundry_status === 'needs_wash';

  return (
    <article className="manga-card flex flex-col justify-between overflow-hidden">
      <div>
        {/* Image or editorial fabric swatch placeholder */}
        <div className="relative aspect-[4/3] border-b border-[var(--ink)] bg-[var(--surface)] overflow-hidden">
          {garment.thumb_path || garment.image_path ? (
            <img
              src={garment.thumb_path || garment.image_path || ''}
              alt={garment.name}
              className="w-full h-full object-cover block"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full screentone-bg flex flex-col justify-between p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono-meta text-[10px] uppercase px-1.5 py-0.5 border border-[var(--ink)] bg-[var(--bg)]">
                  {garment.category}
                </span>
                <div className="flex -space-x-1">
                  {garment.colors.slice(0, 3).map((c) => (
                    <span
                      key={c}
                      title={c}
                      className="w-4 h-4 border border-[var(--ink)] inline-block"
                      style={{ backgroundColor: swatchHex(c) }}
                    />
                  ))}
                </div>
              </div>
              <div className="font-mono-meta text-[11px] uppercase leading-tight bg-[var(--bg)]/90 border border-[var(--ink)] px-2 py-1.5">
                {garment.fabric}
              </div>
            </div>
          )}

          <div className="absolute top-2 left-2 flex flex-wrap gap-1">
            {isWash && (
              <span className="font-mono-meta text-[10px] uppercase px-1.5 py-0.5 border border-[var(--ink)] bg-[var(--accent)] text-[var(--accent-ink)] font-semibold">
                NEEDS WASH
              </span>
            )}
            {garment.is_overworn && (
              <span className="font-mono-meta text-[10px] uppercase px-1.5 py-0.5 border border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)] inline-flex items-center gap-1">
                <AlertTriangle size={10} /> REST
              </span>
            )}
            {garment.is_dust_collector && (
              <span className="font-mono-meta text-[10px] uppercase px-1.5 py-0.5 border border-[var(--ink)] bg-[var(--bg)] inline-flex items-center gap-1">
                <Clock size={10} /> UNWORN
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onEdit(garment)}
            className="absolute top-2 right-2 p-1.5 border border-[var(--ink)] bg-[var(--bg)] hover:bg-[var(--surface)] cursor-pointer"
            title="Edit garment"
          >
            <Pencil size={13} />
          </button>
        </div>

        {/* Metadata */}
        <div className="p-3">
          <h3 className="font-semibold text-sm leading-snug m-0 mb-1">
            {garment.name}
          </h3>
          <p className="font-mono-meta text-[11px] opacity-80 m-0 mb-2">
            {garment.silhouette} · {garment.fabric}
          </p>

          <div className="flex flex-wrap items-center gap-1.5 font-mono-meta text-[10px]">
            <span className="px-1.5 py-0.5 border border-[var(--ink)]/30 bg-[var(--surface)]">
              WEARS: {garment.wear_count}
            </span>
            <span className="px-1.5 py-0.5 border border-[var(--ink)]/30 bg-[var(--surface)]">
              CYCLE: {garment.wears_since_wash}/{garment.max_wears_before_wash}
            </span>
            {garment.weather_sensitive && (
              <span
                className="px-1.5 py-0.5 border border-[var(--ink)]/30 bg-[var(--surface)] inline-flex items-center gap-1"
                title="Protect from rain"
              >
                <CloudRain size={10} /> DELICATE
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="px-3 pb-3 pt-1 flex items-center justify-between gap-2">
        <span className="font-mono-meta text-[10px] opacity-70 truncate">
          {garment.days_since_worn !== null && garment.days_since_worn !== undefined
            ? garment.days_since_worn === 0
              ? 'Worn today'
              : `${garment.days_since_worn}d ago`
            : 'Never logged'}
        </span>

        <button
          type="button"
          onClick={() => onToggleLaundry(garment)}
          className={`px-2 py-1 text-[11px] font-mono-meta border border-[var(--ink)] inline-flex items-center gap-1 cursor-pointer ${
            isWash
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
              : 'bg-[var(--surface)] hover:bg-[var(--ink)] hover:text-[var(--bg)]'
          }`}
        >
          <Droplets size={11} />
          {isWash ? 'Mark Clean' : 'Needs Wash'}
        </button>
      </div>
    </article>
  );
}
