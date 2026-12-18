import fs from 'node:fs';
import zlib from 'node:zlib';

export interface ZipInputEntry {
  name: string;
  data: Buffer;
  compress?: boolean;
  mtime?: Date;
}

export interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export interface ZipArchiveReader {
  listEntries(): ZipEntryMeta[];
  getEntry(name: string): ZipEntryMeta | undefined;
  readEntry(entry: ZipEntryMeta, maxBytes: number): Buffer;
  close(): void;
}

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const MAX_ZIP32_OFFSET = 0xffff_ff00;

export function sanitizeDownloadSlug(
  parts: ReadonlyArray<string | null | undefined>,
  fallback = 'garment'
): string {
  const joined = parts
    .map((p) => (p ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const normalized = joined
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return normalized || fallback;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function validateZipEntryName(name: string): void {
  if (!name || name.includes('\0') || name.includes('\\')) {
    throw new Error(`Invalid ZIP entry path: "${name}"`);
  }
  if (name.startsWith('/')) {
    throw new Error(`Invalid absolute ZIP entry path: "${name}"`);
  }
  const segments = name.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    throw new Error(`Unsafe ZIP entry path traversal: "${name}"`);
  }
}

interface WrittenCentralRecord {
  nameBuf: Buffer;
  method: number;
  dosTime: number;
  dosDate: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  offset: number;
}

/**
 * Streams a valid ZIP archive using Node 22 built-ins (`node:zlib`) with bounded memory
 * (at most one entry buffer is held in flight at a time).
 */
export function createZipStream(
  entries: AsyncIterable<ZipInputEntry> | Iterable<ZipInputEntry>
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const records: WrittenCentralRecord[] = [];
        let offset = 0;

        for await (const entry of entries) {
          validateZipEntryName(entry.name);
          const nameBuf = Buffer.from(entry.name, 'utf8');
          const { dosTime, dosDate } = toDosTimeDate(entry.mtime ?? new Date());
          const crc32 = zlib.crc32(entry.data) >>> 0;
          const uncompressedSize = entry.data.length;

          let method = 0;
          let payload = entry.data;
          if (entry.compress) {
            const deflated = zlib.deflateRawSync(entry.data);
            if (deflated.length < entry.data.length) {
              method = 8;
              payload = deflated;
            }
          }
          const compressedSize = payload.length;

          const entryTotalLen = 30 + nameBuf.length + compressedSize;
          if (offset + entryTotalLen > MAX_ZIP32_OFFSET) {
            throw new Error('ZIP archive exceeds 4 GB ZIP32 limit');
          }

          const lfh = Buffer.allocUnsafe(30 + nameBuf.length);
          lfh.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
          lfh.writeUInt16LE(20, 4); // version needed: 2.0
          lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
          lfh.writeUInt16LE(method, 8);
          lfh.writeUInt16LE(dosTime, 10);
          lfh.writeUInt16LE(dosDate, 12);
          lfh.writeUInt32LE(crc32, 14);
          lfh.writeUInt32LE(compressedSize, 18);
          lfh.writeUInt32LE(uncompressedSize, 22);
          lfh.writeUInt16LE(nameBuf.length, 26);
          lfh.writeUInt16LE(0, 28); // extra field length
          nameBuf.copy(lfh, 30);

          controller.enqueue(lfh);
          if (payload.length > 0) {
            controller.enqueue(payload);
          }

          records.push({
            nameBuf,
            method,
            dosTime,
            dosDate,
            crc32,
            compressedSize,
            uncompressedSize,
            offset,
          });
          offset += entryTotalLen;
        }

        const cdStartOffset = offset;
        let cdSize = 0;
        for (const rec of records) {
          const cdh = Buffer.allocUnsafe(46 + rec.nameBuf.length);
          cdh.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
          cdh.writeUInt16LE(20, 4); // version made by
          cdh.writeUInt16LE(20, 6); // version needed
          cdh.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
          cdh.writeUInt16LE(rec.method, 10);
          cdh.writeUInt16LE(rec.dosTime, 12);
          cdh.writeUInt16LE(rec.dosDate, 14);
          cdh.writeUInt32LE(rec.crc32, 16);
          cdh.writeUInt32LE(rec.compressedSize, 20);
          cdh.writeUInt32LE(rec.uncompressedSize, 24);
          cdh.writeUInt16LE(rec.nameBuf.length, 28);
          cdh.writeUInt16LE(0, 30); // extra length
          cdh.writeUInt16LE(0, 32); // comment length
          cdh.writeUInt16LE(0, 34); // disk number start
          cdh.writeUInt16LE(0, 36); // internal attributes
          cdh.writeUInt32LE(0, 38); // external attributes
          cdh.writeUInt32LE(rec.offset, 42);
          rec.nameBuf.copy(cdh, 46);

          controller.enqueue(cdh);
          cdSize += cdh.length;
        }

        if (records.length >= 0xffff) {
          throw new Error('ZIP archive exceeds 65,534 entry limit');
        }

        const eocd = Buffer.allocUnsafe(22);
        eocd.writeUInt32LE(EOCD_SIG, 0);
        eocd.writeUInt16LE(0, 4); // disk number
        eocd.writeUInt16LE(0, 6); // cd start disk
        eocd.writeUInt16LE(records.length, 8);
        eocd.writeUInt16LE(records.length, 10);
        eocd.writeUInt32LE(cdSize, 12);
        eocd.writeUInt32LE(cdStartOffset, 16);
        eocd.writeUInt16LE(0, 20); // comment length

        controller.enqueue(eocd);
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}

function readExactSync(
  fd: number,
  length: number,
  position: number
): Buffer {
  const buf = Buffer.allocUnsafe(length);
  let bytesRead = 0;
  while (bytesRead < length) {
    const n = fs.readSync(fd, buf, bytesRead, length - bytesRead, position + bytesRead);
    if (n === 0) {
      throw new Error('Unexpected end of ZIP archive');
    }
    bytesRead += n;
  }
  return buf;
}

/**
 * Opens a ZIP archive on disk for random-access entry reads without buffering the entire archive in RAM.
 */
export function openZipFile(
  filePath: string,
  opts?: { maxEntries?: number }
): ZipArchiveReader {
  const maxEntries = opts?.maxEntries ?? 10_000;
  const fd = fs.openSync(filePath, 'r');

  try {
    const stat = fs.fstatSync(fd);
    const fileSize = stat.size;
    if (fileSize < 22) {
      throw new Error('File is not a valid ZIP archive');
    }

    const tailSize = Math.min(fileSize, 65_557);
    const tailStart = fileSize - tailSize;
    const tailBuf = readExactSync(fd, tailSize, tailStart);

    let eocdPos = -1;
    for (let i = tailBuf.length - 22; i >= 0; i--) {
      if (tailBuf.readUInt32LE(i) === EOCD_SIG) {
        const commentLen = tailBuf.readUInt16LE(i + 20);
        if (i + 22 + commentLen === tailBuf.length) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos === -1) {
      throw new Error('ZIP End of Central Directory record not found');
    }

    const entryCount = tailBuf.readUInt16LE(eocdPos + 10);
    const cdSize = tailBuf.readUInt32LE(eocdPos + 12);
    const cdOffset = tailBuf.readUInt32LE(eocdPos + 16);

    if (
      cdOffset === 0xffff_ffff ||
      cdSize === 0xffff_ffff ||
      entryCount === 0xffff
    ) {
      throw new Error('ZIP64 archives are not supported');
    }
    if (entryCount > maxEntries) {
      throw new Error(`ZIP archive contains too many entries (${entryCount})`);
    }
    if (cdOffset + cdSize > tailStart + eocdPos) {
      throw new Error('Corrupt ZIP Central Directory bounds');
    }

    const cdBuf = readExactSync(fd, cdSize, cdOffset);
    const entries: ZipEntryMeta[] = [];
    const byName = new Map<string, ZipEntryMeta>();
    let cursor = 0;

    for (let idx = 0; idx < entryCount; idx++) {
      if (cursor + 46 > cdBuf.length) {
        throw new Error('Truncated ZIP Central Directory entry');
      }
      if (cdBuf.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
        throw new Error('Invalid ZIP Central Directory header signature');
      }

      const compressionMethod = cdBuf.readUInt16LE(cursor + 10);
      const crc32 = cdBuf.readUInt32LE(cursor + 16);
      const compressedSize = cdBuf.readUInt32LE(cursor + 20);
      const uncompressedSize = cdBuf.readUInt32LE(cursor + 24);
      const nameLen = cdBuf.readUInt16LE(cursor + 28);
      const extraLen = cdBuf.readUInt16LE(cursor + 30);
      const commentLen = cdBuf.readUInt16LE(cursor + 32);
      const localHeaderOffset = cdBuf.readUInt32LE(cursor + 42);

      const recordEnd = cursor + 46 + nameLen + extraLen + commentLen;
      if (recordEnd > cdBuf.length) {
        throw new Error('Truncated ZIP Central Directory metadata');
      }

      const name = cdBuf
        .subarray(cursor + 46, cursor + 46 + nameLen)
        .toString('utf8');
      validateZipEntryName(name);

      const meta: ZipEntryMeta = {
        name,
        compressionMethod,
        crc32,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
      };
      entries.push(meta);
      byName.set(name, meta);
      cursor = recordEnd;
    }

    let closed = false;

    return {
      listEntries: () => [...entries],
      getEntry: (name: string) => byName.get(name),
      readEntry: (entry: ZipEntryMeta, maxBytes: number): Buffer => {
        if (closed) {
          throw new Error('ZIP archive is already closed');
        }
        if (entry.compressedSize > maxBytes || entry.uncompressedSize > maxBytes) {
          throw new Error(`ZIP entry "${entry.name}" exceeds size limit`);
        }
        if (entry.localHeaderOffset + 30 > fileSize) {
          throw new Error(`Invalid local header offset for "${entry.name}"`);
        }

        const lfh = readExactSync(fd, 30, entry.localHeaderOffset);
        if (lfh.readUInt32LE(0) !== LOCAL_FILE_HEADER_SIG) {
          throw new Error(`Invalid local file header for "${entry.name}"`);
        }
        const nameLen = lfh.readUInt16LE(26);
        const extraLen = lfh.readUInt16LE(28);
        const dataOffset = entry.localHeaderOffset + 30 + nameLen + extraLen;

        if (dataOffset + entry.compressedSize > fileSize) {
          throw new Error(`Truncated payload for "${entry.name}"`);
        }

        const rawPayload =
          entry.compressedSize === 0
            ? Buffer.alloc(0)
            : readExactSync(fd, entry.compressedSize, dataOffset);

        let out: Buffer;
        if (entry.compressionMethod === 0) {
          out = rawPayload;
        } else if (entry.compressionMethod === 8) {
          out = zlib.inflateRawSync(rawPayload, { maxOutputLength: maxBytes });
        } else {
          throw new Error(
            `Unsupported ZIP compression method (${entry.compressionMethod}) for "${entry.name}"`
          );
        }

        if (out.length !== entry.uncompressedSize) {
          throw new Error(`Size mismatch while reading "${entry.name}"`);
        }
        const actualCrc = zlib.crc32(out) >>> 0;
        if (actualCrc !== entry.crc32) {
          throw new Error(`CRC-32 mismatch for "${entry.name}"`);
        }
        return out;
      },
      close: () => {
        if (!closed) {
          closed = true;
          fs.closeSync(fd);
        }
      },
    };
  } catch (err) {
    fs.closeSync(fd);
    throw err;
  }
}
