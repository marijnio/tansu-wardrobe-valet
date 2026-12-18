import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { MAX_GARMENT_IMAGE_BYTES } from '@tansu/shared';
import { config, ensureDataDirectories } from '../config.js';
import {
  SHARP_SCRAPE_INPUT_OPTIONS,
  SHARP_UPLOAD_INPUT_OPTIONS,
} from './sharpConfig.js';

const MAX_UPLOAD_BYTES = MAX_GARMENT_IMAGE_BYTES;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
]);

export interface SavedGarmentImage {
  image_path: string;
  thumb_path: string;
  width: number | null;
  height: number | null;
  size_bytes: number;
}

function extFromMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'image/gif':
      return '.gif';
    default:
      return '.jpg';
  }
}

function mimeFromExt(ext: string): string {
  switch (ext) {
    case '.webp':
      return 'image/webp';
    case '.png':
      return 'image/png';
    case '.gif':
      return 'image/gif';
    case '.avif':
      return 'image/avif';
    case '.heic':
    case '.heif':
      return 'image/heic';
    default:
      return 'image/jpeg';
  }
}

export async function saveGarmentImageFromBuffer(
  buffer: Buffer,
  mimeType: string
): Promise<SavedGarmentImage> {
  if (buffer.length === 0) {
    throw new Error('Uploaded image is empty');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image exceeds 20 MB limit');
  }
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error(`Unsupported image type: ${mimeType}`);
  }

  ensureDataDirectories();
  const id = crypto.randomUUID();
  const maxEdge = config.imageMaxEdge;
  const quality = config.imageQuality;

  try {
    const mainName = `${id}.webp`;
    const thumbName = `${id}_thumb.webp`;
    const mainPath = path.join(config.uploadsDir, mainName);
    const thumbPath = path.join(config.uploadsDir, thumbName);

    let width: number | null = null;
    let height: number | null = null;
    let sizeBytes = buffer.length;

    if (mimeType === 'image/webp') {
      const meta = await sharp(buffer, SHARP_UPLOAD_INPUT_OPTIONS).metadata();
      const hasOrientation =
        meta.orientation !== undefined && meta.orientation !== 1;
      const hasExif = Boolean(meta.exif);
      const fitsBox =
        (meta.width ?? 0) > 0 &&
        (meta.height ?? 0) > 0 &&
        (meta.width ?? 0) <= maxEdge &&
        (meta.height ?? 0) <= maxEdge;

      if (!hasOrientation && !hasExif && fitsBox) {
        fs.writeFileSync(mainPath, buffer);
        width = meta.width ?? null;
        height = meta.height ?? null;
        sizeBytes = buffer.length;
      } else {
        const mainInfo = await sharp(buffer, SHARP_UPLOAD_INPUT_OPTIONS)
          .rotate()
          .resize({
            width: maxEdge,
            height: maxEdge,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality })
          .toFile(mainPath);
        width = mainInfo.width ?? null;
        height = mainInfo.height ?? null;
        sizeBytes = mainInfo.size ?? buffer.length;
      }
    } else {
      const mainInfo = await sharp(buffer, SHARP_UPLOAD_INPUT_OPTIONS)
        .rotate()
        .resize({
          width: maxEdge,
          height: maxEdge,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality })
        .toFile(mainPath);
      width = mainInfo.width ?? null;
      height = mainInfo.height ?? null;
      sizeBytes = mainInfo.size ?? buffer.length;
    }

    await sharp(mainPath, SHARP_UPLOAD_INPUT_OPTIONS)
      .rotate()
      .resize({
        width: 640,
        height: 800,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toFile(thumbPath);

    return {
      image_path: `/api/uploads/${mainName}`,
      thumb_path: `/api/uploads/${thumbName}`,
      width,
      height,
      size_bytes: sizeBytes,
    };
  } catch {
    // Graceful pass-through fallback for formats sharp cannot decode on this host
    const ext = extFromMime(mimeType);
    const rawName = `${id}${ext}`;
    fs.writeFileSync(path.join(config.uploadsDir, rawName), buffer);
    return {
      image_path: `/api/uploads/${rawName}`,
      thumb_path: `/api/uploads/${rawName}`,
      width: null,
      height: null,
      size_bytes: buffer.length,
    };
  }
}

export async function saveGarmentImage(file: File): Promise<SavedGarmentImage> {
  const buffer = Buffer.from(await file.arrayBuffer());
  return saveGarmentImageFromBuffer(buffer, file.type);
}

export function getUploadFileSize(apiPath: string | null): number | null {
  if (!apiPath) return null;
  const resolved = resolveUploadPath(path.basename(apiPath));
  if (!resolved) return null;
  try {
    return fs.statSync(resolved).size;
  } catch {
    return null;
  }
}

export function readUploadFileBuffer(apiPath: string | null): Buffer | null {
  if (!apiPath) return null;
  const resolved = resolveUploadPath(path.basename(apiPath));
  if (!resolved) return null;
  try {
    const bytes = fs.readFileSync(resolved);
    return bytes.length > 0 ? bytes : null;
  } catch {
    return null;
  }
}

export async function renderPhotoForDownload(
  imagePath: string,
  format: 'jpg' | 'webp' = 'jpg'
): Promise<{ buffer: Buffer; mime: string; ext: string } | null> {
  const resolved = resolveUploadPath(path.basename(imagePath));
  if (!resolved) return null;

  const ext = path.extname(resolved).toLowerCase();
  if (format === 'webp') {
    if (ext === '.webp') {
      const buffer = fs.readFileSync(resolved);
      return { buffer, mime: 'image/webp', ext: 'webp' };
    }
    try {
      const buffer = await sharp(resolved, SHARP_UPLOAD_INPUT_OPTIONS)
        .rotate()
        .webp({ quality: config.imageQuality })
        .toBuffer();
      return { buffer, mime: 'image/webp', ext: 'webp' };
    } catch {
      const buffer = fs.readFileSync(resolved);
      return {
        buffer,
        mime: mimeFromExt(ext),
        ext: ext.replace(/^\./, '') || 'jpg',
      };
    }
  }

  try {
    const buffer = await sharp(resolved, SHARP_UPLOAD_INPUT_OPTIONS)
      .rotate()
      .flatten({ background: '#ffffff' })
      .toColorspace('srgb')
      .jpeg({ quality: 92, progressive: true })
      .toBuffer();
    return { buffer, mime: 'image/jpeg', ext: 'jpg' };
  } catch {
    const buffer = fs.readFileSync(resolved);
    return {
      buffer,
      mime: mimeFromExt(ext),
      ext: ext.replace(/^\./, '') || 'jpg',
    };
  }
}

export function readGarmentImageForBackup(
  imagePath: string | null,
  thumbPath: string | null
): { mime: string; data: string } | null {
  for (const apiPath of [imagePath, thumbPath]) {
    if (!apiPath) continue;
    const filename = path.basename(apiPath);
    const resolved = resolveUploadPath(filename);
    if (!resolved) continue;
    try {
      const bytes = fs.readFileSync(resolved);
      if (bytes.length === 0) continue;
      const mime = mimeFromExt(path.extname(resolved).toLowerCase());
      return {
        mime,
        data: bytes.toString('base64'),
      };
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function prepareGarmentPhotoVisionImage(
  imagePath: string | null,
  thumbPath: string | null,
  label: string
): Promise<{ mime: string; data: string; label: string } | null> {
  const saved = readGarmentImageForBackup(thumbPath, imagePath);
  if (!saved?.data) return null;

  try {
    const buf = Buffer.from(saved.data, 'base64');
    if (buf.length === 0) return null;
    const resized = await sharp(buf, SHARP_UPLOAD_INPUT_OPTIONS)
      .rotate()
      .resize({
        width: 384,
        height: 480,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 72 })
      .toBuffer();

    return {
      mime: 'image/jpeg',
      data: resized.toString('base64'),
      label,
    };
  } catch {
    return null;
  }
}

export async function prepareGarmentVisionImage(garment: {
  id: string;
  name: string;
  image_path: string | null;
  thumb_path: string | null;
  photos?: ReadonlyArray<{ image_path: string; thumb_path: string }>;
}): Promise<{ mime: string; data: string; label: string } | null> {
  const cover = garment.photos?.[0];
  return prepareGarmentPhotoVisionImage(
    cover?.image_path ?? garment.image_path,
    cover?.thumb_path ?? garment.thumb_path,
    `Garment photo: "${garment.name}" (id: ${garment.id})`
  );
}

export async function saveChatLinkImageFromBuffer(
  buffer: Buffer
): Promise<string> {
  if (buffer.length === 0) {
    throw new Error('Image is empty');
  }
  ensureDataDirectories();
  const filename = `chat_link_${crypto.randomUUID()}.webp`;
  const outPath = path.join(config.uploadsDir, filename);

  await sharp(buffer, SHARP_SCRAPE_INPUT_OPTIONS)
    .rotate()
    .resize({
      width: 512,
      height: 640,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 80 })
    .toFile(outPath);

  return `/api/uploads/${filename}`;
}

export async function prepareChatLinkVisionImage(product: {
  title?: string | null;
  hostname: string;
  url: string;
  image_path?: string | null;
}): Promise<{ mime: string; data: string; label: string } | null> {
  if (!product.image_path) return null;
  const saved = readGarmentImageForBackup(product.image_path, null);
  if (!saved?.data) return null;

  try {
    const buf = Buffer.from(saved.data, 'base64');
    if (buf.length === 0) return null;
    const resized = await sharp(buf, SHARP_UPLOAD_INPUT_OPTIONS)
      .rotate()
      .resize({
        width: 384,
        height: 480,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 72 })
      .toBuffer();

    const displayLabel = product.title?.trim() || product.hostname;
    return {
      mime: 'image/jpeg',
      data: resized.toString('base64'),
      label: `Online product photo (NOT owned): "${displayLabel}" (${product.hostname})`,
    };
  } catch {
    return null;
  }
}

export function resolveUploadPath(filename: string): string | null {
  const safeName = path.basename(filename);
  if (safeName !== filename || safeName.startsWith('.')) {
    return null;
  }
  const fullPath = path.join(config.uploadsDir, safeName);
  const resolved = path.resolve(fullPath);
  if (!resolved.startsWith(path.resolve(config.uploadsDir) + path.sep)) {
    return null;
  }
  return fs.existsSync(resolved) ? resolved : null;
}

export function removeGarmentImages(
  imagePath: string | null,
  thumbPath: string | null
): void {
  const paths = new Set([imagePath, thumbPath].filter(Boolean) as string[]);
  for (const apiPath of paths) {
    const filename = path.basename(apiPath);
    const resolved = resolveUploadPath(filename);
    if (resolved) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

export function removeAllGarmentPhotoFiles(garment: {
  image_path: string | null;
  thumb_path: string | null;
  photos?: ReadonlyArray<{ image_path: string; thumb_path: string }>;
}): void {
  const paths = new Set<string>();
  if (garment.image_path) paths.add(garment.image_path);
  if (garment.thumb_path) paths.add(garment.thumb_path);
  for (const p of garment.photos ?? []) {
    if (p.image_path) paths.add(p.image_path);
    if (p.thumb_path) paths.add(p.thumb_path);
  }
  for (const apiPath of paths) {
    const filename = path.basename(apiPath);
    const resolved = resolveUploadPath(filename);
    if (resolved) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

export function removeChatLinkImages(
  apiPaths: readonly (string | null | undefined)[]
): void {
  const paths = new Set(
    apiPaths.filter((p): p is string => typeof p === 'string' && p.length > 0)
  );
  for (const apiPath of paths) {
    const filename = path.basename(apiPath);
    if (!filename.startsWith('chat_link_')) continue;
    const resolved = resolveUploadPath(filename);
    if (resolved) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}
