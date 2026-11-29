import React, { useState } from 'react';
import { X, Upload, Trash2 } from 'lucide-react';
import {
  GARMENT_CATEGORIES,
  GARMENT_SILHOUETTES,
  GARMENT_WARMTHS,
  type CreateGarmentInput,
  type Garment,
  type GarmentCategory,
  type GarmentSilhouette,
  type GarmentWarmth,
  type LaundryStatus,
} from '@tansu/shared';
import { api } from '../api/client';

interface GarmentFormModalProps {
  garment?: Garment | null;
  onClose: () => void;
  onSaved: () => void;
}

export function GarmentFormModal({
  garment,
  onClose,
  onSaved,
}: GarmentFormModalProps) {
  const isEdit = Boolean(garment);
  const [name, setName] = useState(garment?.name ?? '');
  const [category, setCategory] = useState<GarmentCategory>(
    garment?.category ?? 'top'
  );
  const [silhouette, setSilhouette] = useState<GarmentSilhouette>(
    garment?.silhouette ?? 'boxy'
  );
  const [fabric, setFabric] = useState(garment?.fabric ?? '');
  const [warmth, setWarmth] = useState<GarmentWarmth>(
    garment?.warmth ?? 'mid'
  );
  const [colorsInput, setColorsInput] = useState(
    garment?.colors.join(', ') ?? ''
  );
  const [maxWears, setMaxWears] = useState(
    garment?.max_wears_before_wash ?? 3
  );
  const [laundryStatus, setLaundryStatus] = useState<LaundryStatus>(
    garment?.laundry_status ?? 'clean'
  );
  const [weatherSensitive, setWeatherSensitive] = useState(
    garment?.weather_sensitive ?? false
  );
  const [notes, setNotes] = useState(garment?.notes ?? '');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(
    garment?.thumb_path || garment?.image_path || null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setImageFile(file);
    if (file) {
      setPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    const colors = colorsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: CreateGarmentInput = {
      name: name.trim(),
      category,
      silhouette,
      fabric: fabric.trim(),
      warmth,
      weather_sensitive: weatherSensitive,
      colors,
      max_wears_before_wash: Number(maxWears) || 3,
      laundry_status: laundryStatus,
      notes: notes.trim() ? notes.trim() : null,
    };

    try {
      if (garment) {
        await api.updateGarment(garment.id, payload);
        if (imageFile) {
          await api.uploadGarmentImage(garment.id, imageFile);
        }
      } else {
        await api.createGarment(payload, imageFile);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save garment');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!garment) return;
    setSaving(true);
    try {
      await api.deleteGarment(garment.id);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="manga-panel bg-[var(--bg)] w-full max-w-lg max-h-[92vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between pb-3 mb-4 hairline-b">
          <div>
            <p className="font-mono-meta text-xs uppercase opacity-70 m-0">
              CLOSET LEDGER
            </p>
            <h2 className="text-lg font-bold m-0">
              {isEdit ? 'Edit Garment' : 'Log New Piece'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="manga-btn manga-btn-surface p-1.5"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {/* Image upload */}
          <div className="flex items-center gap-3 p-3 border border-[var(--ink)] bg-[var(--surface)]">
            <div className="w-20 h-20 shrink-0 border border-[var(--ink)] bg-[var(--bg)] overflow-hidden flex items-center justify-center">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Upload size={20} className="opacity-50" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Garment Photo (optional)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="text-xs w-full file:mr-2 file:py-1 file:px-2 file:border file:border-[var(--ink)] file:bg-[var(--bg)] file:font-mono-meta file:text-xs file:cursor-pointer"
              />
              <p className="font-mono-meta text-[10px] opacity-70 mt-1 mb-0">
                Optimized locally to WebP on your NAS volume.
              </p>
            </div>
          </div>

          <div>
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Cropped Duck Canvas Chore Coat"
              className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as GarmentCategory)}
                className="w-full px-2.5 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              >
                {GARMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Silhouette
              </label>
              <select
                value={silhouette}
                onChange={(e) =>
                  setSilhouette(e.target.value as GarmentSilhouette)
                }
                className="w-full px-2.5 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              >
                {GARMENT_SILHOUETTES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Fabric / Weight *
              </label>
              <input
                type="text"
                required
                value={fabric}
                onChange={(e) => setFabric(e.target.value)}
                placeholder="e.g. 14oz raw denim"
                className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              />
            </div>
            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Colors (comma-separated)
              </label>
              <input
                type="text"
                value={colorsInput}
                onChange={(e) => setColorsInput(e.target.value)}
                placeholder="e.g. indigo, ecru"
                className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Warmth
              </label>
              <select
                value={warmth}
                onChange={(e) => setWarmth(e.target.value as GarmentWarmth)}
                className="w-full px-2 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              >
                {GARMENT_WARMTHS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Wears / Wash
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={maxWears}
                onChange={(e) => setMaxWears(Number(e.target.value))}
                className="w-full px-2.5 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              />
            </div>
            <div>
              <label className="block font-mono-meta text-xs uppercase mb-1">
                Status
              </label>
              <select
                value={laundryStatus}
                onChange={(e) =>
                  setLaundryStatus(e.target.value as LaundryStatus)
                }
                className="w-full px-2 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              >
                <option value="clean">clean</option>
                <option value="needs_wash">needs_wash</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={weatherSensitive}
              onChange={(e) => setWeatherSensitive(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)]"
            />
            <span>
              Weather-sensitive material (protect suede, leather, raw denim from rain)
            </span>
          </label>

          <div>
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Care / Styling Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Fit notes, break-in state, or pairing reminders..."
              className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
            />
          </div>

          {error && (
            <div className="p-2.5 border border-[var(--ink)] bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-mono-meta">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 gap-3">
            {isEdit ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="manga-btn manga-btn-surface px-3 py-2 text-xs text-red-700"
              >
                <Trash2 size={14} /> Delete
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="manga-btn manga-btn-surface px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="manga-btn manga-btn-accent px-5 py-2 text-sm"
              >
                {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Add Piece'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
