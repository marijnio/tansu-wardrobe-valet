import sharp from 'sharp';

// Keep libvips memory bounded on resource-constrained hosts (e.g. Synology NAS containers)
sharp.cache(false);
sharp.concurrency(1);

export const SHARP_SCRAPE_INPUT_OPTIONS = {
  limitInputPixels: 40_000_000,
  sequentialRead: true,
  pages: 1,
} as const;

export const SHARP_UPLOAD_INPUT_OPTIONS = {
  limitInputPixels: 50_000_000,
  sequentialRead: true,
  pages: 1,
} as const;
