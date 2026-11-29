import React, { useRef, useState } from 'react';
import {
  X,
  Download,
  Upload,
  FileJson,
  AlertTriangle,
} from 'lucide-react';
import {
  WARDROBE_BACKUP_FORMAT,
  type WardrobeImportMode,
  type WardrobeImportRequest,
  type WardrobeImportResult,
} from '@tansu/shared';
import { api } from '../api/client';

interface WardrobeBackupModalProps {
  initialTab?: 'export' | 'import';
  onClose: () => void;
  onImported: (result: WardrobeImportResult) => void;
  onExported?: (filename: string) => void;
}

interface ParsedBackupPreview {
  payload: WardrobeImportRequest['backup'];
  filename: string;
  sizeBytes: number;
  formatLabel: string;
  exportedAt: string | null;
  garmentCount: number;
  photoCount: number;
  outfitLogCount: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatImportSummary(result: WardrobeImportResult): string {
  const parts: string[] = [];
  if (result.imported_garments > 0) {
    const photoText =
      result.restored_photos > 0 ? ` (${result.restored_photos} photos)` : '';
    parts.push(
      `Imported ${result.imported_garments} piece${result.imported_garments === 1 ? '' : 's'}${photoText}`
    );
  }
  if (result.imported_outfit_logs > 0) {
    parts.push(
      `${result.imported_outfit_logs} wear log${result.imported_outfit_logs === 1 ? '' : 's'}`
    );
  }
  let summary = parts.length > 0 ? `${parts.join(' and ')}.` : 'No new items imported.';
  if (result.skipped_garments > 0) {
    summary += ` Skipped ${result.skipped_garments} existing piece${result.skipped_garments === 1 ? '' : 's'}.`;
  }
  if (result.failed_photos > 0) {
    summary += ` ${result.failed_photos} photo${result.failed_photos === 1 ? '' : 's'} could not be restored.`;
  }
  return summary;
}

function inspectBackupJson(
  raw: unknown,
  filename: string,
  sizeBytes: number
): ParsedBackupPreview {
  if (Array.isArray(raw)) {
    return {
      payload: raw as WardrobeImportRequest['backup'],
      filename,
      sizeBytes,
      formatLabel: 'Legacy JSON export',
      exportedAt: null,
      garmentCount: raw.length,
      photoCount: 0,
      outfitLogCount: 0,
    };
  }

  if (
    raw &&
    typeof raw === 'object' &&
    'format' in raw &&
    (raw as { format?: unknown }).format === WARDROBE_BACKUP_FORMAT &&
    'garments' in raw &&
    Array.isArray((raw as { garments?: unknown }).garments)
  ) {
    const obj = raw as {
      exported_at?: unknown;
      garments: Array<{ image?: { data?: unknown } | null }>;
      outfit_logs?: unknown;
    };
    const photoCount = obj.garments.filter(
      (g) => g && typeof g === 'object' && g.image && typeof g.image.data === 'string'
    ).length;
    const outfitLogCount = Array.isArray(obj.outfit_logs)
      ? obj.outfit_logs.length
      : 0;

    return {
      payload: raw as WardrobeImportRequest['backup'],
      filename,
      sizeBytes,
      formatLabel: 'Tansu Backup v1',
      exportedAt:
        typeof obj.exported_at === 'string' ? obj.exported_at : null,
      garmentCount: obj.garments.length,
      photoCount,
      outfitLogCount,
    };
  }

  throw new Error(
    'Unrecognized file format. Choose a Tansu wardrobe backup (.json) file.'
  );
}

export function WardrobeBackupModal({
  initialTab = 'export',
  onClose,
  onImported,
  onExported,
}: WardrobeBackupModalProps) {
  const [tab, setTab] = useState<'export' | 'import'>(initialTab);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [mode, setMode] = useState<WardrobeImportMode>('merge');
  const [preview, setPreview] = useState<ParsedBackupPreview | null>(null);
  const [importing, setImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExport = async () => {
    setError(null);
    setExporting(true);
    try {
      const { blob, filename } = await api.exportWardrobe({ includePhotos });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      onExported?.(filename);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to export wardrobe backup'
      );
    } finally {
      setExporting(false);
    }
  };

  const loadBackupFile = async (file: File) => {
    setError(null);
    setPreview(null);
    if (!file.name.toLowerCase().endsWith('.json') && file.type && !file.type.includes('json')) {
      setError('Please select a .json wardrobe backup file.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const inspected = inspectBackupJson(parsed, file.name, file.size);
      setPreview(inspected);
    } catch (err) {
      setError(
        err instanceof SyntaxError
          ? 'This file does not contain valid JSON.'
          : err instanceof Error
            ? err.message
            : 'Could not read backup file.'
      );
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void loadBackupFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void loadBackupFile(file);
    }
  };

  const handleImport = async () => {
    if (!preview) return;
    setError(null);
    setImporting(true);
    try {
      const result = await api.importWardrobe({
        mode,
        backup: preview.payload,
      });
      onImported(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to import wardrobe backup'
      );
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="tansu-modal w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-center justify-between pb-3.5 mb-4 soft-divider">
          <div>
            <p className="text-xs font-medium text-muted m-0">Wardrobe</p>
            <h2 className="text-lg font-semibold m-0">Backup & restore</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tansu-btn tansu-btn-secondary p-2"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[var(--bg)] border border-[var(--border)] mb-4">
          <button
            type="button"
            onClick={() => {
              setTab('export');
              setError(null);
            }}
            className={`py-1.5 px-3 rounded-full text-xs font-semibold cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 ${
              tab === 'export'
                ? 'bg-white text-[var(--ink)] shadow-xs'
                : 'text-muted hover:text-[var(--ink)]'
            }`}
          >
            <Download size={13} /> Export
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('import');
              setError(null);
            }}
            className={`py-1.5 px-3 rounded-full text-xs font-semibold cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 ${
              tab === 'import'
                ? 'bg-white text-[var(--ink)] shadow-xs'
                : 'text-muted hover:text-[var(--ink)]'
            }`}
          >
            <Upload size={13} /> Import
          </button>
        </div>

        {tab === 'export' ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)] space-y-2">
              <p className="text-xs font-medium text-[var(--ink)] m-0">
                Full wardrobe archive (.json)
              </p>
              <p className="text-xs text-muted leading-relaxed m-0">
                Includes every piece in your closet (including archived items),
                wear counts, laundry state, outfit wear history, and optionally
                your WebP garment photos so you can restore on another server or
                after a reset.
              </p>
            </div>

            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={includePhotos}
                onChange={(e) => setIncludePhotos(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] rounded"
              />
              <span className="text-[var(--ink)]">
                Include garment photos (recommended for full backups)
              </span>
            </label>

            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExport()}
                className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
              >
                <Download size={14} />
                {exporting ? 'Preparing backup...' : 'Download backup (.json)'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="sr-only"
            />

            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`p-4 rounded-2xl border border-dashed text-center cursor-pointer transition-colors space-y-1.5 ${
                isDragging
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg)] hover:border-[var(--accent)]'
              }`}
            >
              <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-white border border-[var(--border)]">
                <FileJson size={16} className="text-muted" />
              </div>
              <p className="text-xs font-medium text-[var(--ink)] m-0">
                {preview
                  ? preview.filename
                  : 'Drop a Tansu backup (.json) here, or click to browse'}
              </p>
              <p className="text-[11px] text-muted m-0">
                Supports Tansu Backup v1 (with photos & wear history) and legacy
                JSON exports.
              </p>
            </div>

            {preview && (
              <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--ink)]">
                    {preview.formatLabel}
                  </span>
                  <span className="text-[11px] text-muted tabular-nums">
                    {formatBytes(preview.sizeBytes)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div className="p-2 rounded-xl bg-white border border-[var(--border)]">
                    <p className="text-sm font-semibold m-0 tabular-nums">
                      {preview.garmentCount}
                    </p>
                    <p className="text-[11px] text-muted m-0">Pieces</p>
                  </div>
                  <div className="p-2 rounded-xl bg-white border border-[var(--border)]">
                    <p className="text-sm font-semibold m-0 tabular-nums">
                      {preview.photoCount}
                    </p>
                    <p className="text-[11px] text-muted m-0">Photos</p>
                  </div>
                  <div className="p-2 rounded-xl bg-white border border-[var(--border)]">
                    <p className="text-sm font-semibold m-0 tabular-nums">
                      {preview.outfitLogCount}
                    </p>
                    <p className="text-[11px] text-muted m-0">Wear logs</p>
                  </div>
                </div>
                {preview.exportedAt && (
                  <p className="text-[11px] text-muted m-0">
                    Exported {new Date(preview.exportedAt).toLocaleString()}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-medium text-muted m-0">Restore mode</p>
              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                  mode === 'merge'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border)] bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="import-mode"
                  value="merge"
                  checked={mode === 'merge'}
                  onChange={() => setMode('merge')}
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <div className="text-xs">
                  <p className="font-semibold text-[var(--ink)] m-0">
                    Merge with current wardrobe (recommended)
                  </p>
                  <p className="text-muted m-0 mt-0.5">
                    Adds new pieces and wear logs while keeping any existing
                    pieces with matching IDs untouched.
                  </p>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                  mode === 'replace'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border)] bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="import-mode"
                  value="replace"
                  checked={mode === 'replace'}
                  onChange={() => setMode('replace')}
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <div className="text-xs">
                  <p className="font-semibold text-[var(--ink)] m-0">
                    Replace entire wardrobe
                  </p>
                  <p className="text-muted m-0 mt-0.5">
                    Clears current pieces, photos, and wear logs, then restores
                    everything from this backup.
                  </p>
                </div>
              </label>
            </div>

            {mode === 'replace' && (
              <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <span>
                  Replace mode permanently deletes your current wardrobe pieces,
                  uploaded photos, and outfit logs before restoring the backup.
                </span>
              </div>
            )}

            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!preview || importing}
                onClick={() => void handleImport()}
                className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
              >
                <Upload size={14} />
                {importing
                  ? 'Importing...'
                  : mode === 'replace'
                    ? 'Replace & restore'
                    : 'Import backup'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
