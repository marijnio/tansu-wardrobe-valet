import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { config, ensureDataDirectories } from '../config.js';
import {
  SHARP_SCRAPE_INPUT_OPTIONS,
  SHARP_UPLOAD_INPUT_OPTIONS,
} from './sharpConfig.js';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
]);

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
): Promise<{
  image_path: string;
  thumb_path: string;
}> {
  if (buffer.length === 0) {
    throw new Error('Uploaded image is empty');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image exceeds 10 MB limit');
  }
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error(`Unsupported image type: ${mimeType}`);
  }

  ensureDataDirectories();
  const id = crypto.randomUUID();

  try {
    const mainName = `${id}.webp`;
    const thumbName = `${id}_thumb.webp`;
    const mainPath = path.join(config.uploadsDir, mainName);
    const thumbPath = path.join(config.uploadsDir, thumbName);

    if (mimeType === 'image/webp') {
      const meta = await sharp(buffer, SHARP_UPLOAD_INPUT_OPTIONS).metadata();
      const needsResize =
        (meta.width ?? 0) > 1600 || (meta.height ?? 0) > 2000;
      if (!needsResize) {
        fs.writeFileSync(mainPath, buffer);
      } else {
        await sharp(buffer, SHARP_UPLOAD_INPUT_OPTIONS)
          .rotate()
          .resize({
            width: 1600,
            height: 2000,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 90 })
          .toFile(mainPath);
      }
    } else {
      await sharp(buffer, SHARP_UPLOAD_INPUT_OPTIONS)
        .rotate()
        .resize({
          width: 1600,
          height: 2000,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 90 })
        .toFile(mainPath);
    }

    await sharp(mainPath, SHARP_UPLOAD_INPUT_OPTIONS)
      .rotate()
      .resize({
        width: 800,
        height: 1000,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toFile(thumbPath);

    return {
      image_path: `/api/uploads/${mainName}`,
      thumb_path: `/api/uploads/${thumbName}`,
    };
  } catch {
    // Graceful pass-through fallback for formats sharp cannot decode on this host
    const ext = extFromMime(mimeType);
    const rawName = `${id}${ext}`;
    fs.writeFileSync(path.join(config.uploadsDir, rawName), buffer);
    return {
      image_path: `/api/uploads/${rawName}`,
      thumb_path: `/api/uploads/${rawName}`,
    };
  }
}

export async function saveGarmentImage(file: File): Promise<{
  image_path: string;
  thumb_path: string;
}> {
  const buffer = Buffer.from(await file.arrayBuffer());
  return saveGarmentImageFromBuffer(buffer, file.type);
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

export async function prepareGarmentVisionImage(garment: {
  id: string;
  name: string;
  image_path: string | null;
  thumb_path: string | null;
}): Promise<{ mime: string; data: string; label: string } | null> {
  const saved = readGarmentImageForBackup(
    garment.thumb_path,
    garment.image_path
  );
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
      label: `Garment photo: "${garment.name}" (id: ${garment.id})`,
    };
  } catch {
    return null;
  }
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
