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

export async function saveGarmentImage(file: File): Promise<{
  image_path: string;
  thumb_path: string;
}> {
  if (file.size === 0) {
    throw new Error('Uploaded image is empty');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image exceeds 10 MB limit');
  }
  if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error(`Unsupported image type: ${file.type}`);
  }

  ensureDataDirectories();
  const buffer = Buffer.from(await file.arrayBuffer());
  const id = crypto.randomUUID();

  try {
    const mainName = `${id}.webp`;
    const thumbName = `${id}_thumb.webp`;

    await sharp(buffer)
      .rotate()
      .resize({ width: 1200, height: 1500, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 })
      .toFile(path.join(config.uploadsDir, mainName));

    await sharp(buffer)
      .rotate()
      .resize({ width: 480, height: 600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(path.join(config.uploadsDir, thumbName));

    return {
      image_path: `/api/uploads/${mainName}`,
      thumb_path: `/api/uploads/${thumbName}`,
    };
  } catch {
    // Graceful pass-through fallback for formats sharp cannot decode on this host
    const ext = extFromMime(file.type);
    const rawName = `${id}${ext}`;
    fs.writeFileSync(path.join(config.uploadsDir, rawName), buffer);
    return {
      image_path: `/api/uploads/${rawName}`,
      thumb_path: `/api/uploads/${rawName}`,
    };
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
