import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useValet } from '../context/ValetContext';
import {
  VALET_POSE_META,
  VALET_POSE_ORDER,
  getValetAvatarUrl,
  getValetPoseMeta,
  stepAvatarState,
} from '../utils/valetPoses';

/** Global valet-themed lightbox for inspecting valet portraits and switching poses. */
export function ValetPortraitLightbox() {
  const { portraitLightbox, setPortraitLightboxState, closePortraitLightbox } =
    useValet();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const isOpen = portraitLightbox !== null;

  useEffect(() => {
    if (!isOpen) return;

    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    closeBtnRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previousActive?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!portraitLightbox) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePortraitLightbox();
      } else if (portraitLightbox.allowPoseBrowse && e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setPortraitLightboxState(
          stepAvatarState(portraitLightbox.state, -1)
        );
      } else if (portraitLightbox.allowPoseBrowse && e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        setPortraitLightboxState(stepAvatarState(portraitLightbox.state, 1));
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [portraitLightbox, setPortraitLightboxState, closePortraitLightbox]);

  if (!portraitLightbox) return null;

  const { valet, state, allowPoseBrowse } = portraitLightbox;
  const poseMeta = getValetPoseMeta(state);
  const activeIndex = Math.max(0, VALET_POSE_ORDER.indexOf(state));

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={closePortraitLightbox}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${valet.name} — ${poseMeta.label} portrait`}
        className="tansu-modal w-full max-w-md max-h-[92dvh] overflow-y-auto p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 mb-3.5 soft-divider">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: valet.theme.accent }}
              />
              <h2 className="text-base font-semibold m-0 text-[var(--ink)]">
                {valet.name}
              </h2>
              <span
                className="text-[11px] font-medium px-2.5 py-0.5 rounded-full"
                style={{
                  backgroundColor: valet.theme.surface,
                  color: valet.theme.ink,
                }}
              >
                {poseMeta.label}
              </span>
            </div>
            <p className="text-xs text-muted m-0 mt-0.5 truncate">
              {valet.tagline}
            </p>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={closePortraitLightbox}
            className="tansu-btn tansu-btn-secondary p-2 shrink-0"
            aria-label="Close portrait preview"
          >
            <X size={16} />
          </button>
        </div>

        {/* Portrait Stage */}
        <div
          className="relative rounded-2xl px-4 pt-4 pb-0 flex items-end justify-center overflow-hidden"
          style={{
            backgroundColor: valet.theme.surface,
            border: `1.5px solid color-mix(in srgb, ${valet.theme.accent} 30%, transparent)`,
          }}
        >
          {allowPoseBrowse && (
            <button
              type="button"
              onClick={() => setPortraitLightboxState(stepAvatarState(state, -1))}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/90 hover:bg-white text-[var(--ink)] border border-black/10 shadow-sm flex items-center justify-center cursor-pointer transition-transform active:scale-95"
              aria-label="Previous pose"
              title="Previous pose"
            >
              <ChevronLeft size={16} />
            </button>
          )}

          <img
            src={getValetAvatarUrl(valet.id, state)}
            alt={`${valet.name} — ${poseMeta.label}`}
            className="valet-portrait-img max-h-[52dvh] sm:max-h-[58vh] w-auto max-w-full aspect-[4/5] object-contain object-bottom block mx-auto select-none"
          />

          {allowPoseBrowse && (
            <button
              type="button"
              onClick={() => setPortraitLightboxState(stepAvatarState(state, 1))}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/90 hover:bg-white text-[var(--ink)] border border-black/10 shadow-sm flex items-center justify-center cursor-pointer transition-transform active:scale-95"
              aria-label="Next pose"
              title="Next pose"
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>

        {/* Pose Caption */}
        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-muted px-0.5">
          <p className="m-0 leading-snug">{poseMeta.description}</p>
          {allowPoseBrowse && (
            <span className="shrink-0 tabular-nums text-[11px]">
              {activeIndex + 1} / {VALET_POSE_ORDER.length}
            </span>
          )}
        </div>

        {/* 5-Pose Switcher Strip (Settings gallery only) */}
        {allowPoseBrowse && (
          <div className="grid grid-cols-5 gap-1.5 mt-3">
            {VALET_POSE_ORDER.map((poseState) => {
              const meta = VALET_POSE_META[poseState];
              const isSelected = poseState === state;
              return (
                <button
                  key={poseState}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setPortraitLightboxState(poseState)}
                  className={`rounded-xl p-1 pb-1.5 flex flex-col items-center gap-1 cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-[var(--surface)] shadow-xs'
                      : 'bg-[var(--bg)] hover:bg-[var(--surface)]/65 opacity-80 hover:opacity-100'
                  }`}
                  style={{
                    border: isSelected
                      ? `1.5px solid ${valet.theme.accent}`
                      : '1px solid var(--border)',
                  }}
                >
                  <div
                    className="w-full aspect-[4/5] rounded-lg px-0.5 pt-0.5 pb-0 flex items-end justify-center overflow-hidden"
                    style={{ backgroundColor: valet.theme.surface }}
                  >
                    <img
                      src={getValetAvatarUrl(valet.id, poseState)}
                      alt={`${valet.name} — ${meta.label}`}
                      className="valet-portrait-img w-full h-full object-contain object-bottom block"
                    />
                  </div>
                  <span
                    className={`text-[10px] leading-tight truncate w-full text-center ${
                      isSelected
                        ? 'font-semibold text-[var(--ink)]'
                        : 'font-medium text-muted'
                    }`}
                  >
                    {meta.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
