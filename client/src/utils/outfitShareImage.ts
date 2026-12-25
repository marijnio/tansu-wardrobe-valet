import {
  getCategoryLabel,
  isValidIsoDate,
  type AvatarState,
  type Garment,
  type ValetPublicConfig,
} from '@tansu/shared';
import { capitalize, swatchHex } from './garmentDisplay';
import { getValetAvatarUrl } from './valetPoses';

export interface ShareableOutfit {
  title: string;
  occasion: string;
  dateKey?: string;
  dateLabel?: string;
  weatherSummary?: string;
  briefing?: string;
  garments: Garment[];
  valet?: Pick<ValetPublicConfig, 'id' | 'name' | 'theme'>;
  avatarState?: AvatarState;
}

export interface OutfitShareOptions {
  includeBriefing: boolean;
  includeWeather: boolean;
  includeValetBadge: boolean;
}

export interface RenderedOutfitShareImage {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
}

const FONT_FAMILY =
  "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif";

const CANVAS_WIDTH = 1080;
const OUTER_PAD = 56;
const CARD_PAD = 44;
const CARD_RADIUS = 36;
const MAX_DISPLAY_GARMENTS = 9;

export function buildOutfitShareFilename(
  title: string,
  dateKey?: string
): string {
  const normalized = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  const slug = normalized || 'outfit';
  const datePart = dateKey && isValidIsoDate(dateKey) ? `-${dateKey}` : '';
  return `tansu-${slug}${datePart}.png`;
}

export function computeOutfitGridLayout(garmentCount: number): {
  columns: number;
  rows: number;
} {
  const safeCount = Math.max(1, garmentCount);
  const columns = safeCount === 1 ? 1 : safeCount <= 4 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(safeCount / columns));
  return { columns, rows };
}

export function formatGarmentTileSubtitle(
  garment: Pick<Garment, 'brand' | 'silhouette' | 'fabric'>
): string {
  const brand = garment.brand?.trim() ?? '';
  const fabric = garment.fabric.trim();
  if (brand) {
    const parts = [brand];
    if (fabric && fabric.toLowerCase() !== brand.toLowerCase()) {
      parts.push(fabric);
    }
    return parts.join(' · ');
  }
  const silhouette = garment.silhouette ? capitalize(garment.silhouette) : '';
  return [silhouette, fabric].filter(Boolean).join(' · ');
}

export function canNativeShareImageFile(file: File): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function canCopyImageToClipboard(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  );
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return `rgba(26, 26, 26, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isLightColor(hex: string): boolean {
  const clean = hex.trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) return false;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.65;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const trimmed = text.trim();
  if (!trimmed || ctx.measureText(trimmed).width <= maxWidth) {
    return trimmed;
  }
  const ellipsis = '…';
  let lo = 0;
  let hi = trimmed.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${trimmed.slice(0, mid).trimEnd()}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0
    ? `${trimmed.slice(0, lo).trimEnd()}${ellipsis}`
    : ellipsis;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned || maxLines <= 0) return [];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (!current) {
      if (lines.length === maxLines - 1) {
        lines.push(truncateLine(ctx, word, maxWidth));
        return lines;
      }
      lines.push(truncateLine(ctx, word, maxWidth));
      current = '';
      continue;
    }

    if (lines.length === maxLines - 1) {
      const rest = [current, ...words.slice(i)].join(' ');
      lines.push(truncateLine(ctx, rest, maxWidth));
      return lines;
    }

    lines.push(current);
    current = word;
  }

  if (current) {
    lines.push(
      lines.length === maxLines - 1
        ? truncateLine(ctx, current, maxWidth)
        : current
    );
  }

  return lines;
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawImageContainBottom(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh);
  ctx.drawImage(img, dx, dy, dw, dh);
}

async function loadSameOriginImage(url: string): Promise<HTMLImageElement | null> {
  let objectUrl: string | null = null;
  try {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) return null;
    const blob = await res.blob();
    objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image decode failed'));
      img.src = objectUrl!;
    });
    return img;
  } catch {
    return null;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function renderOutfitShareImage(
  outfit: ShareableOutfit,
  options: OutfitShareOptions
): Promise<RenderedOutfitShareImage> {
  try {
    await document.fonts?.ready;
  } catch {
    // Proceed with fallback system font if font loading fails
  }

  const theme = {
    bg: outfit.valet?.theme.bg ?? '#F4F3EF',
    surface: outfit.valet?.theme.surface ?? '#EAE8E1',
    ink: outfit.valet?.theme.ink ?? '#1A1A1A',
    accent: outfit.valet?.theme.accent ?? '#C83E2B',
    accentInk: outfit.valet?.theme.accentInk ?? '#FFFFFF',
    card: '#FFFFFF',
  };
  const mutedInk = hexToRgba(theme.ink, 0.62);
  const borderColor = hexToRgba(theme.ink, 0.09);
  const accentSoft = hexToRgba(theme.accent, 0.12);

  const displayGarments = outfit.garments.slice(0, MAX_DISPLAY_GARMENTS);
  const overflowCount = Math.max(
    0,
    outfit.garments.length - displayGarments.length
  );

  // Load garment cover photos and optional valet portrait in parallel
  const garmentImgPromises = displayGarments.map((g) => {
    const src =
      g.photos?.[0]?.image_path || g.image_path || g.thumb_path || '';
    return src ? loadSameOriginImage(src) : Promise.resolve(null);
  });
  const valetAvatarUrl =
    options.includeValetBadge && outfit.valet
      ? getValetAvatarUrl(outfit.valet.id, outfit.avatarState ?? 'default')
      : null;

  const [garmentImages, valetImage] = await Promise.all([
    Promise.all(garmentImgPromises),
    valetAvatarUrl ? loadSameOriginImage(valetAvatarUrl) : Promise.resolve(null),
  ]);

  // Measure layout heights on a scratch context
  const scratch = document.createElement('canvas').getContext('2d');
  if (!scratch) {
    throw new Error('Could not initialize canvas rendering context');
  }

  const cardX = OUTER_PAD;
  const cardW = CANVAS_WIDTH - OUTER_PAD * 2;
  const contentX = cardX + CARD_PAD;
  const contentW = cardW - CARD_PAD * 2;

  const occasionText = outfit.occasion.trim() || 'Everyday';
  const weatherMeta = options.includeWeather
    ? [outfit.dateLabel?.trim(), outfit.weatherSummary?.trim()]
        .filter(Boolean)
        .join(' · ')
    : '';
  const pieceCountLabel = `${outfit.garments.length} ${
    outfit.garments.length === 1 ? 'piece' : 'pieces'
  }${overflowCount > 0 ? ` (showing ${displayGarments.length})` : ''}`;

  // Title wrapping
  scratch.font = `700 44px ${FONT_FAMILY}`;
  const titleLines = wrapText(scratch, outfit.title || 'Outfit', contentW, 2);
  const titleLineHeight = 54;

  // Weather line wrapping (optional)
  scratch.font = `500 20px ${FONT_FAMILY}`;
  const weatherLines = weatherMeta
    ? wrapText(scratch, weatherMeta, contentW, 2)
    : [];
  const weatherLineHeight = 28;

  // Grid geometry
  const { columns, rows } = computeOutfitGridLayout(displayGarments.length);
  const gap = columns === 3 ? 22 : 28;
  const tileW = Math.floor((contentW - gap * (columns - 1)) / columns);
  const tileH = tileW; // 1:1 square tiles
  const nameFontSize = columns === 3 ? 19 : 23;
  const nameLineHeight = columns === 3 ? 25 : 30;
  const subFontSize = columns === 3 ? 15 : 17;
  const subLineHeight = columns === 3 ? 20 : 23;
  const textTopGap = 14;
  const rowBottomGap = 28;

  // Measure name lines per row so tiles align cleanly horizontally
  const garmentNameLines = displayGarments.map((g) => {
    scratch.font = `600 ${nameFontSize}px ${FONT_FAMILY}`;
    return wrapText(scratch, g.name, tileW, 2);
  });
  const garmentSubtitles = displayGarments.map((g) => {
    scratch.font = `400 ${subFontSize}px ${FONT_FAMILY}`;
    return truncateLine(scratch, formatGarmentTileSubtitle(g), tileW);
  });

  const rowHeights: number[] = [];
  for (let r = 0; r < rows; r++) {
    let maxLines = 1;
    for (let c = 0; c < columns; c++) {
      const idx = r * columns + c;
      if (idx < garmentNameLines.length) {
        maxLines = Math.max(maxLines, garmentNameLines[idx]!.length);
      }
    }
    rowHeights.push(
      tileH + textTopGap + maxLines * nameLineHeight + 4 + subLineHeight
    );
  }
  const gridTotalHeight =
    rowHeights.reduce((sum, h) => sum + h, 0) + Math.max(0, rows - 1) * rowBottomGap;

  // Briefing section
  const briefingText =
    options.includeBriefing && outfit.briefing?.trim()
      ? outfit.briefing.trim()
      : '';
  const briefingPadX = 28;
  const briefingPadY = 22;
  const briefingBarW = 6;
  scratch.font = `400 22px ${FONT_FAMILY}`;
  const briefingLines = briefingText
    ? wrapText(scratch, briefingText, contentW - briefingPadX * 2 - briefingBarW - 12, 5)
    : [];
  const briefingLineHeight = 32;
  const briefingHeight =
    briefingLines.length > 0
      ? briefingPadY * 2 + briefingLines.length * briefingLineHeight
      : 0;

  // Footer section
  const showFooter = options.includeValetBadge;
  const footerHeight = showFooter ? 82 : 0;

  // Compute total height
  let yCursor = OUTER_PAD + CARD_PAD;
  const pillHeight = 38;
  yCursor += pillHeight + 20; // occasion pill + gap
  yCursor += titleLines.length * titleLineHeight; // title
  yCursor += 10 + 24; // piece count
  if (weatherLines.length > 0) {
    yCursor += 10 + weatherLines.length * weatherLineHeight;
  }
  yCursor += 30; // gap before grid
  const gridStartY = yCursor;
  yCursor += gridTotalHeight;
  if (briefingHeight > 0) {
    yCursor += 32 + briefingHeight;
  }
  if (showFooter) {
    yCursor += 32 + footerHeight;
  }
  yCursor += CARD_PAD;
  const cardH = yCursor - OUTER_PAD;
  const canvasHeight = OUTER_PAD * 2 + cardH;

  // Render on final canvas
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas rendering context');
  }

  // Outer background
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, CANVAS_WIDTH, canvasHeight);

  // Subtle ambient card shadow + white card
  ctx.save();
  ctx.shadowColor = 'rgba(17, 24, 39, 0.08)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  roundedRectPath(ctx, cardX, OUTER_PAD, cardW, cardH, CARD_RADIUS);
  ctx.fillStyle = theme.card;
  ctx.fill();
  ctx.restore();

  // Crisp card border
  roundedRectPath(ctx, cardX, OUTER_PAD, cardW, cardH, CARD_RADIUS);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  // 1. Header
  let drawY = OUTER_PAD + CARD_PAD;

  // Occasion pill
  ctx.font = `600 18px ${FONT_FAMILY}`;
  const pillText = occasionText.toUpperCase();
  const pillTextW = ctx.measureText(pillText).width;
  const pillW = Math.min(contentW, pillTextW + 36);
  roundedRectPath(ctx, contentX, drawY, pillW, pillHeight, pillHeight / 2);
  ctx.fillStyle = accentSoft;
  ctx.fill();
  ctx.fillStyle = isLightColor(theme.accent) ? theme.ink : theme.accent;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(pillText, contentX + 18, drawY + pillHeight / 2 + 1);
  drawY += pillHeight + 20;

  // Outfit title
  ctx.font = `700 44px ${FONT_FAMILY}`;
  ctx.fillStyle = theme.ink;
  ctx.textBaseline = 'top';
  for (const line of titleLines) {
    ctx.fillText(line, contentX, drawY);
    drawY += titleLineHeight;
  }

  // Piece count
  drawY += 10;
  ctx.font = `500 20px ${FONT_FAMILY}`;
  ctx.fillStyle = mutedInk;
  ctx.fillText(pieceCountLabel, contentX, drawY);
  drawY += 24;

  // Optional weather / date line
  if (weatherLines.length > 0) {
    drawY += 10;
    ctx.font = `500 20px ${FONT_FAMILY}`;
    ctx.fillStyle = mutedInk;
    for (const line of weatherLines) {
      ctx.fillText(line, contentX, drawY);
      drawY += weatherLineHeight;
    }
  }

  // 2. Garment photo grid
  let rowY = gridStartY;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const idx = r * columns + c;
      if (idx >= displayGarments.length) continue;

      const g = displayGarments[idx]!;
      const img = garmentImages[idx] ?? null;
      const tileX = contentX + c * (tileW + gap);

      // Rounded tile container
      roundedRectPath(ctx, tileX, rowY, tileW, tileH, 22);
      if (img) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = theme.surface;
        ctx.fillRect(tileX, rowY, tileW, tileH);
        drawImageCover(ctx, img, tileX, rowY, tileW, tileH);
        ctx.restore();
      } else {
        const swatch = g.colors[0]?.trim()
          ? swatchHex(g.colors[0])
          : theme.surface;
        ctx.fillStyle = swatch;
        ctx.fill();

        // Subtle label pill inside swatch tile
        const catLabel = getCategoryLabel(g.category);
        ctx.font = `600 ${columns === 3 ? 15 : 17}px ${FONT_FAMILY}`;
        const labelText = truncateLine(ctx, catLabel, tileW - 40);
        const labelW = ctx.measureText(labelText).width + 26;
        const labelH = columns === 3 ? 32 : 36;
        const lx = tileX + (tileW - labelW) / 2;
        const ly = rowY + (tileH - labelH) / 2;
        roundedRectPath(ctx, lx, ly, labelW, labelH, labelH / 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.fill();
        ctx.fillStyle = theme.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, tileX + tileW / 2, ly + labelH / 2 + 1);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
      }

      // Tile border
      roundedRectPath(ctx, tileX, rowY, tileW, tileH, 22);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = borderColor;
      ctx.stroke();

      // Garment name
      let textY = rowY + tileH + textTopGap;
      ctx.font = `600 ${nameFontSize}px ${FONT_FAMILY}`;
      ctx.fillStyle = theme.ink;
      ctx.textBaseline = 'top';
      const lines = garmentNameLines[idx] ?? [];
      for (const line of lines) {
        ctx.fillText(line, tileX, textY);
        textY += nameLineHeight;
      }

      // Garment subtitle
      const sub = garmentSubtitles[idx] ?? '';
      if (sub) {
        textY += 4;
        ctx.font = `400 ${subFontSize}px ${FONT_FAMILY}`;
        ctx.fillStyle = mutedInk;
        ctx.fillText(sub, tileX, textY);
      }
    }
    rowY += rowHeights[r]! + rowBottomGap;
  }

  let postGridY = gridStartY + gridTotalHeight;

  // 3. Optional valet briefing callout
  if (briefingHeight > 0) {
    const boxY = postGridY + 32;
    roundedRectPath(ctx, contentX, boxY, contentW, briefingHeight, 20);
    ctx.fillStyle = theme.bg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    // Accent bar on left
    ctx.save();
    roundedRectPath(ctx, contentX, boxY, contentW, briefingHeight, 20);
    ctx.clip();
    ctx.fillStyle = theme.accent;
    ctx.fillRect(contentX, boxY, briefingBarW, briefingHeight);
    ctx.restore();

    ctx.font = `400 22px ${FONT_FAMILY}`;
    ctx.fillStyle = hexToRgba(theme.ink, 0.85);
    ctx.textBaseline = 'top';
    let by = boxY + briefingPadY;
    for (const line of briefingLines) {
      ctx.fillText(line, contentX + briefingBarW + briefingPadX, by);
      by += briefingLineHeight;
    }
    postGridY = boxY + briefingHeight;
  }

  // 4. Optional footer (valet badge + TANSU wordmark)
  if (showFooter) {
    const footerTop = postGridY + 32;
    ctx.beginPath();
    ctx.moveTo(contentX, footerTop);
    ctx.lineTo(contentX + contentW, footerTop);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    const centerY = footerTop + 26 + 28;
    if (outfit.valet) {
      const wellSize = 56;
      const wellX = contentX;
      const wellY = centerY - wellSize / 2;
      roundedRectPath(ctx, wellX, wellY, wellSize, wellSize, 14);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = borderColor;
      ctx.stroke();

      if (valetImage) {
        ctx.save();
        roundedRectPath(ctx, wellX, wellY, wellSize, wellSize, 14);
        ctx.clip();
        ctx.globalCompositeOperation = 'multiply';
        drawImageContainBottom(
          ctx,
          valetImage,
          wellX + 3,
          wellY + 3,
          wellSize - 6,
          wellSize - 3
        );
        ctx.restore();
      }

      ctx.font = `500 20px ${FONT_FAMILY}`;
      ctx.fillStyle = mutedInk;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const prefix = 'Styled by ';
      ctx.fillText(prefix, wellX + wellSize + 16, centerY);
      const prefixW = ctx.measureText(prefix).width;
      ctx.font = `600 20px ${FONT_FAMILY}`;
      ctx.fillStyle = theme.ink;
      ctx.fillText(outfit.valet.name, wellX + wellSize + 16 + prefixW, centerY);
    }

    // Tracked TANSU wordmark on the right
    ctx.font = `700 20px ${FONT_FAMILY}`;
    ctx.fillStyle = hexToRgba(theme.ink, 0.42);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    const wordmark = 'T  A  N  S  U';
    ctx.fillText(wordmark, contentX + contentW, centerY);
    ctx.textAlign = 'left';
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to export PNG image'));
      },
      'image/png',
      1
    );
  });

  return {
    blob,
    filename: buildOutfitShareFilename(outfit.title, outfit.dateKey),
    width: canvas.width,
    height: canvas.height,
  };
}
