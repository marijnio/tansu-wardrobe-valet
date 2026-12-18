import React from 'react';
import {
  Droplets,
  Wind,
  CloudRain,
  Pencil,
  Check,
  ExternalLink,
  Sparkles,
  Images,
} from 'lucide-react';
import {
  getCategoryLabel,
  getConditionLabel,
  type CurrencyCode,
  type CustomCategory,
  type Garment,
  type GarmentCareStatus,
} from '@tansu/shared';
import {
  capitalize,
  formatPrice,
  formatPurchaseDateFull,
  formatPurchaseDateShort,
  parseSafeStoreLink,
  swatchHex,
} from '../utils/garmentDisplay';

interface GarmentCardProps {
  garment: Garment;
  onChangeCareStatus: (garment: Garment, nextStatus: GarmentCareStatus) => void;
  onEdit: (garment: Garment) => void;
  onOpenPhotos?: (garment: Garment) => void;
  onAskValet?: (garment: Garment) => void;
  updatingCareStatus?: boolean;
  customCategories?: CustomCategory[];
  hideCategoryBadge?: boolean;
  currency?: CurrencyCode;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (garment: Garment, shiftKey: boolean) => void;
}

export function GarmentCard({
  garment,
  onChangeCareStatus,
  onEdit,
  onOpenPhotos,
  onAskValet,
  updatingCareStatus = false,
  customCategories,
  hideCategoryBadge = false,
  currency = 'EUR',
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: GarmentCardProps) {
  const isInLaundry = garment.care_status === 'in_laundry';
  const needsRefresh = garment.care_status === 'needs_refresh';
  const storeLink = parseSafeStoreLink(garment.store_url);
  const categoryLabel = getCategoryLabel(garment.category, customCategories);
  const conditionLabel = getConditionLabel(garment.condition);
  const boughtShort = formatPurchaseDateShort(garment.purchase_date);
  const boughtFull = formatPurchaseDateFull(garment.purchase_date);
  const primarySwatch = garment.colors[0]
    ? swatchHex(garment.colors[0])
    : '#EAE8E1';
  const coverSrc =
    garment.photos?.[0]?.thumb_path ||
    garment.thumb_path ||
    garment.image_path ||
    '';
  const photoCount = garment.photos?.length
    ? garment.photos.length
    : coverSrc
    ? 1
    : 0;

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
      className={`group tansu-card flex flex-col justify-between overflow-hidden ${
        selectionMode ? 'cursor-pointer select-none' : ''
      } ${
        selectionMode && selected
          ? 'ring-2 ring-[var(--accent)] !border-[var(--accent)]'
          : selectionMode
          ? 'hover:border-[var(--border-strong)]'
          : ''
      }`}
    >
      <div>
        {/* Image or soft fabric & swatch tile */}
        <div className="relative aspect-[4/3] bg-[var(--surface)] overflow-hidden border-b border-[var(--border)]">
          {coverSrc ? (
            !selectionMode && onOpenPhotos ? (
              <button
                type="button"
                onClick={() => onOpenPhotos(garment)}
                aria-label={`View ${photoCount} photo${
                  photoCount === 1 ? '' : 's'
                } of ${garment.name}`}
                className="w-full h-full block p-0 border-0 bg-transparent cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
              >
                <img
                  src={coverSrc}
                  alt={garment.name}
                  className="w-full h-full object-cover block"
                  loading="lazy"
                />
              </button>
            ) : (
              <img
                src={coverSrc}
                alt={garment.name}
                className="w-full h-full object-cover block"
                loading="lazy"
              />
            )
          ) : (
            <div className="w-full h-full p-3.5 pt-12 flex flex-col justify-end gap-2 bg-[var(--bg)]">
              {!hideCategoryBadge && (
                <div>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-white border border-[var(--border)] text-muted font-medium inline-block">
                    {categoryLabel}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 bg-white/90 rounded-xl px-3 py-2 border border-[var(--border)]">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-5 h-5 rounded-md shrink-0 border border-black/10"
                    style={{ backgroundColor: primarySwatch }}
                  />
                  <span className="text-xs text-[var(--ink)] font-medium truncate">
                    {garment.fabric}
                  </span>
                </div>
                {garment.colors.length > 0 && (
                  <div className="flex items-center gap-1 shrink-0">
                    {garment.colors.slice(0, 3).map((c) => (
                      <span
                        key={c}
                        title={c}
                        className="w-3.5 h-3.5 rounded-full border border-black/15 inline-block"
                        style={{ backgroundColor: swatchHex(c) }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Status badges */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
            {isInLaundry && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] inline-flex items-center gap-1 font-medium">
                <Droplets size={11} /> In laundry
              </span>
            )}
            {needsRefresh && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 inline-flex items-center gap-1 font-medium">
                <Wind size={11} /> Needs refreshing
              </span>
            )}
          </div>

          {photoCount > 1 && (
            <span
              aria-label={`${photoCount} photos`}
              className="pointer-events-none absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-white text-[11px] font-medium tabular-nums shadow-xs"
            >
              <Images size={11} />
              {photoCount}
            </span>
          )}

          {selectionMode ? (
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
              className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer shadow-xs transition-colors ${
                selected
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                  : 'bg-white/95 border-[var(--border-strong)] text-transparent hover:border-[var(--accent)]'
              }`}
            >
              <Check size={14} strokeWidth={2.5} />
            </button>
          ) : (
            <>
              {onToggleSelect && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSelect(garment, e.shiftKey);
                  }}
                  title={`Select ${garment.name}`}
                  aria-label={`Select ${garment.name}`}
                  className="hidden sm:flex opacity-0 group-hover:opacity-100 focus-visible:opacity-100 absolute top-2.5 right-12 w-8 h-8 rounded-full bg-white/95 border border-[var(--border-strong)] items-center justify-center text-muted hover:text-[var(--accent)] hover:border-[var(--accent)] cursor-pointer shadow-xs transition-opacity"
                >
                  <Check size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(garment);
                }}
                className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 border border-[var(--border)] flex items-center justify-center text-[var(--ink)] hover:bg-white cursor-pointer shadow-xs"
                title="Edit garment"
              >
                <Pencil size={13} />
              </button>
            </>
          )}
        </div>

        {/* Details */}
        <div className="p-4">
          {garment.brand && (
            <p className="text-[11px] font-medium text-muted m-0 mb-0.5 truncate">
              {garment.brand}
            </p>
          )}
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-sm leading-snug m-0 text-[var(--ink)]">
              {garment.name}
            </h3>
          </div>
          <p className="text-xs text-muted m-0 mt-1">
            {!hideCategoryBadge ? `${categoryLabel} · ` : ''}
            {capitalize(garment.silhouette)} · {garment.fabric}
            {garment.size ? ` · ${garment.size}` : ''}
          </p>

          <div className="flex flex-wrap items-center gap-1.5 mt-3 text-xs">
            {garment.size && (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--ink)] font-medium">
                Size {garment.size}
              </span>
            )}
            {garment.purchase_price !== null && (
              <span
                className="tabular-nums px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted"
                title={`Purchase price ${formatPrice(garment.purchase_price, currency)}`}
              >
                {formatPrice(garment.purchase_price, currency)}
              </span>
            )}
            {conditionLabel && (
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted">
                {conditionLabel}
              </span>
            )}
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
                onClick={(e) => {
                  if (selectionMode) e.preventDefault();
                }}
                className="px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted hover:text-[var(--ink)] hover:border-[var(--border-strong)] inline-flex items-center gap-1 max-w-[160px] no-underline transition-colors"
              >
                <ExternalLink size={11} className="shrink-0" />
                <span className="truncate">{storeLink.label}</span>
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="px-4 pb-3.5 pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 min-h-[45px]">
        <span
          className="text-xs text-muted truncate tabular-nums"
          title={boughtFull ? `Bought ${boughtFull}` : undefined}
        >
          {boughtShort ? `Bought ${boughtShort}` : ''}
        </span>

        {!selectionMode && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 ml-auto">
            {onAskValet && (
              <button
                type="button"
                onClick={() => onAskValet(garment)}
                title={`Ask valet about ${garment.name}`}
                aria-label={`Ask valet about ${garment.name}`}
                className="tansu-btn tansu-btn-secondary px-2.5 py-1 text-xs bg-white"
              >
                <Sparkles size={12} />
                Ask
              </button>
            )}

            {garment.care_status === 'ready' && (
              <>
                <button
                  type="button"
                  disabled={updatingCareStatus}
                  onClick={() => onChangeCareStatus(garment, 'needs_refresh')}
                  title="Mark as needs refreshing (still wearable)"
                  aria-label={`Mark ${garment.name} as needs refreshing`}
                  className="tansu-btn tansu-btn-secondary px-2.5 py-1 text-xs"
                >
                  <Wind size={12} />
                  Refresh
                </button>
                <button
                  type="button"
                  disabled={updatingCareStatus}
                  onClick={() => onChangeCareStatus(garment, 'in_laundry')}
                  title="Move to laundry (unavailable)"
                  aria-label={`Move ${garment.name} to laundry`}
                  className="tansu-btn tansu-btn-secondary px-2.5 py-1 text-xs"
                >
                  <Droplets size={12} />
                  Laundry
                </button>
              </>
            )}

            {garment.care_status === 'needs_refresh' && (
              <>
                <button
                  type="button"
                  disabled={updatingCareStatus}
                  onClick={() => onChangeCareStatus(garment, 'ready')}
                  title="Mark ready to wear"
                  aria-label={`Mark ${garment.name} ready`}
                  className="tansu-btn tansu-btn-secondary px-2.5 py-1 text-xs"
                >
                  <Check size={12} />
                  Ready
                </button>
                <button
                  type="button"
                  disabled={updatingCareStatus}
                  onClick={() => onChangeCareStatus(garment, 'in_laundry')}
                  title="Move to laundry (unavailable)"
                  aria-label={`Move ${garment.name} to laundry`}
                  className="tansu-btn tansu-btn-secondary px-2.5 py-1 text-xs"
                >
                  <Droplets size={12} />
                  Laundry
                </button>
              </>
            )}

            {garment.care_status === 'in_laundry' && (
              <button
                type="button"
                disabled={updatingCareStatus}
                onClick={() => onChangeCareStatus(garment, 'ready')}
                title="Mark ready to wear"
                aria-label={`Mark ${garment.name} ready`}
                className="tansu-btn tansu-btn-primary px-3 py-1 text-xs"
              >
                <Check size={12} />
                Ready
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

