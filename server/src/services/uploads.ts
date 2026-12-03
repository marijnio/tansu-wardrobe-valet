import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { config, ensureDataDirectories } from '../config.js';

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

    if (mimeType === 'image/webp') {
      const meta = await sharp(buffer).metadata();
      const needsResize =
        (meta.width ?? 0) > 1600 || (meta.height ?? 0) > 2000;
      if (!needsResize) {
        fs.writeFileSync(path.join(config.uploadsDir, mainName), buffer);
      } else {
        await sharp(buffer)
          .rotate()
          .resize({
            width: 1600,
            height: 2000,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 90 })
          .toFile(path.join(config.uploadsDir, mainName));
      }
    } else {
      await sharp(buffer)
        .rotate()
        .resize({
          width: 1600,
          height: 2000,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 90 })
        .toFile(path.join(config.uploadsDir, mainName));
    }

    await sharp(buffer)
      .rotate()
      .resize({
        width: 800,
        height: 1000,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toFile(path.join(config.uploadsDir, thumbName));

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
