import React from 'react';
import {
  Droplets,
  AlertTriangle,
  Clock,
  CloudRain,
  Pencil,
  Check,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import {
  computeCostPerWear,
  getCategoryLabel,
  getConditionLabel,
  type CurrencyCode,
  type CustomCategory,
  type Garment,
} from '@tansu/shared';
import {
  capitalize,
  formatPrice,
  formatPurchaseDateFull,
  formatPurchaseDateShort,
  parseSafeStoreLink,
  swatchHex,
} from '../utils/garmentDisplay';

interface GarmentListRowProps {
  garment: Garment;
  onToggleLaundry: (garment: Garment) => void;
  onEdit: (garment: Garment) => void;
  onAskValet?: (garment: Garment) => void;
  togglingLaundry?: boolean;
  customCategories?: CustomCategory[];
  hideCategoryBadge?: boolean;
  currency?: CurrencyCode;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (garment: Garment, shiftKey: boolean) => void;
}

export function GarmentListRow({
  garment,
  onToggleLaundry,
  onEdit,
  onAskValet,
  togglingLaundry = false,
  customCategories,
  hideCategoryBadge = false,
  currency = 'EUR',
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: GarmentListRowProps) {
  const isWash = garment.laundry_status === 'needs_wash';
  const storeLink = parseSafeStoreLink(garment.store_url);
  const categoryLabel = getCategoryLabel(garment.category, customCategories);
  const conditionLabel = getConditionLabel(garment.condition);
  const boughtShort = formatPurchaseDateShort(garment.purchase_date);
  const boughtFull = formatPurchaseDateFull(garment.purchase_date);
  const cpw = computeCostPerWear(garment.purchase_price, garment.wear_count);
  const primarySwatch = garment.colors[0]
    ? swatchHex(garment.colors[0])
    : '#EAE8E1';
  const secondarySwatch = garment.colors[1]
    ? swatchHex(garment.colors[1])
    : null;

  const lastWornLabel =
    garment.days_since_worn !== null && garment.days_since_worn !== undefined
      ? garment.days_since_worn === 0
        ? 'Worn today'
        : `Worn ${garment.days_since_worn}d ago`
      : null;

  const thumbnailInner =
    garment.thumb_path || garment.image_path ? (
      <img
        src={garment.thumb_path || garment.image_path || ''}
        alt={garment.name}
        className="w-full h-full object-cover block"
        loading="lazy"
      />
    ) : (
      <div
        className="w-full h-full flex items-end justify-end p-1.5"
        style={{ backgroundColor: primarySwatch }}
      >
        {secondarySwatch && (
          <span
            className="w-3 h-3 rounded-full border border-white/80 shadow-xs"
            style={{ backgroundColor: secondarySwatch }}
          />
        )}
      </div>
    );

  return (
    <article
      onMouseDown={
        selectionMode
          ? (e) => {
              if (e.shiftKey) e.preventDefault();
            }
          : undefined
      }
      onClick={
        selectionMode && onToggleSelect
          ? (e) => onToggleSelect(garment, e.shiftKey)
          : undefined
      }
      className={`group px-3.5 py-2.5 sm:px-4 flex items-center justify-between gap-3 transition-colors ${
        selectionMode ? 'cursor-pointer select-none' : ''
      } ${
        selectionMode && selected
          ? 'bg-[var(--accent-soft)]/45'
          : 'hover:bg-[var(--bg)]/60'
      }`}
    >
      {/* Left: Selection checkbox (when active), thumbnail + core garment info */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {selectionMode && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect?.(garment, e.shiftKey);
            }}
            aria-pressed={selected}
            aria-label={
              selected ? `Deselect ${garment.name}` : `Select ${garment.name}`
            }
            className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
              selected
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                : 'bg-white border-[var(--border-strong)] text-transparent hover:border-[var(--accent)]'
            }`}
          >
            <Check size={13} strokeWidth={2.5} />
          </button>
        )}

        <div className="relative w-12 h-12 shrink-0">
          {selectionMode ? (
            <div className="w-full h-full rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              {thumbnailInner}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onEdit(garment)}
                className="w-full h-full rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden p-0 cursor-pointer block focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                title={`View or edit ${garment.name}`}
              >
                {thumbnailInner}
              </button>
              {onToggleSelect && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSelect(garment, e.shiftKey);
                  }}
                  title={`Select ${garment.name}`}
                  aria-label={`Select ${garment.name}`}
                  className="hidden sm:flex opacity-0 group-hover:opacity-100 focus-visible:opacity-100 absolute -top-1 -left-1 w-5 h-5 rounded-full bg-white/95 border border-[var(--border-strong)] items-center justify-center text-muted hover:text-[var(--accent)] hover:border-[var(--accent)] cursor-pointer shadow-xs transition-opacity"
                >
                  <Check size={11} />
                </button>
              )}
            </>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="font-semibold text-sm text-[var(--ink)] truncate m-0 max-w-full">
              {garment.name}
            </h3>

            {!hideCategoryBadge && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted font-medium shrink-0">
                {categoryLabel}
              </span>
            )}

            {isWash && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] inline-flex items-center gap-1 font-medium shrink-0">
                <Droplets size={10} /> Needs wash
              </span>
            )}
            {garment.laundry_status === 'clean' && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--ink)] inline-flex items-center gap-1 font-medium shrink-0">
                <Check size={10} /> Clean
              </span>
            )}
            {garment.is_overworn && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--ink)] text-white inline-flex items-center gap-1 font-medium shrink-0">
                <AlertTriangle size={10} /> Rest
              </span>
            )}
            {garment.is_dust_collector && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)] inline-flex items-center gap-1 font-medium shrink-0">
                <Clock size={10} /> Unworn
              </span>
            )}
            {garment.weather_sensitive && (
              <span
                className="text-[11px] px-1.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted inline-flex items-center gap-1 shrink-0"
                title="Delicate — protect from rain"
              >
                <CloudRain size={10} />
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted mt-0.5">
            <span className="truncate">
              {garment.brand ? `${garment.brand} · ` : ''}
              {capitalize(garment.silhouette)} · {garment.fabric}
            </span>
            {garment.size && (
              <span className="font-medium text-[var(--ink)]/80 shrink-0">
                · Size {garment.size}
              </span>
            )}
            {conditionLabel && (
              <span className="shrink-0">· {conditionLabel}</span>
            )}
            {boughtShort && (
              <span
                className="shrink-0 tabular-nums"
                title={boughtFull ? `Bought ${boughtFull}` : undefined}
              >
                · Bought {boughtShort}
              </span>
            )}
            {garment.purchase_price !== null && (
              <span
                className="shrink-0 tabular-nums"
                title={
                  cpw !== null
                    ? `Paid ${formatPrice(garment.purchase_price, currency)} · ${garment.wear_count} wears`
                    : `Purchase price ${formatPrice(garment.purchase_price, currency)} · Not worn yet`
                }
              >
                ·{' '}
                {cpw !== null
                  ? `${formatPrice(cpw, currency)}/wear`
                  : formatPrice(garment.purchase_price, currency)}
              </span>
            )}
            {garment.colors.length > 0 && (
              <span className="inline-flex items-center gap-1 shrink-0">
                <span aria-hidden="true">·</span>
                {garment.colors.slice(0, 3).map((c) => (
                  <span
                    key={c}
                    title={c}
                    className="w-2.5 h-2.5 rounded-full border border-black/15 inline-block"
                    style={{ backgroundColor: swatchHex(c) }}
                  />
                ))}
              </span>
            )}
            {storeLink && (
              <a
                href={storeLink.href}
                target="_blank"
                rel="noopener noreferrer"
                title={storeLink.href}
                onClick={(e) => {
                  if (selectionMode) e.preventDefault();
                }}
                className="inline-flex items-center gap-1 text-muted hover:text-[var(--ink)] no-underline shrink-0 max-w-[130px]"
              >
                <span aria-hidden="true">·</span>
                <ExternalLink size={10} className="shrink-0" />
                <span className="truncate">{storeLink.label}</span>
              </a>
            )}
            {(garment.wear_count > 0 || garment.wears_since_wash !== null) && (
              <span className="md:hidden tabular-nums shrink-0">
                {garment.wear_count > 0 ? ` · ${garment.wear_count}w` : ''}
                {garment.wears_since_wash !== null
                  ? ` · ${garment.wears_since_wash}/${garment.max_wears_before_wash}`
                  : ''}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Wear stats + quick actions */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden md:flex items-center gap-2.5 text-xs text-muted tabular-nums mr-1">
          {garment.wear_count > 0 && (
            <span>
              {garment.wear_count} {garment.wear_count === 1 ? 'wear' : 'wears'}
            </span>
          )}
          {garment.wears_since_wash !== null && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)]">
              {garment.wears_since_wash}/{garment.max_wears_before_wash}
            </span>
          )}
          {lastWornLabel && (
            <span className="text-right">{lastWornLabel}</span>
          )}
        </div>

        {!selectionMode && (
          <>
            {onAskValet && (
              <button
                type="button"
                onClick={() => onAskValet(garment)}
                title={`Ask valet about ${garment.name}`}
                aria-label={`Ask valet about ${garment.name}`}
                className="tansu-btn tansu-btn-secondary px-2.5 sm:px-3 py-1.5 text-xs bg-white"
              >
                <Sparkles size={12} />
                <span className="hidden sm:inline">Ask</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onEdit(garment)}
              className="w-8 h-8 rounded-full bg-white border border-[var(--border)] flex items-center justify-center text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer transition-colors"
              title={`Edit ${garment.name}`}
              aria-label={`Edit ${garment.name}`}
            >
              <Pencil size={13} />
            </button>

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
              className={`tansu-btn px-2.5 sm:px-3 py-1.5 text-xs ${
                isWash ? 'tansu-btn-primary' : 'tansu-btn-secondary'
              }`}
            >
              {isWash ? <Check size={12} /> : <Droplets size={12} />}
              <span className="hidden sm:inline">
                {isWash ? 'Mark clean' : 'Mark dirty'}
              </span>
            </button>
          </>
        )}
      </div>
    </article>
  );
}

