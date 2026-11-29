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
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="tansu-modal w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-center justify-between pb-3.5 mb-4 soft-divider">
          <div>
            <p className="text-xs font-medium text-muted m-0">Wardrobe</p>
            <h2 className="text-lg font-semibold m-0">
              {isEdit ? 'Edit piece' : 'Add a piece'}
            </h2>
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

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Image upload */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)]">
            <div className="w-20 h-20 rounded-xl shrink-0 border border-[var(--border)] bg-white overflow-hidden flex items-center justify-center">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Upload size={18} className="text-muted" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-medium text-muted mb-1.5">
                Photo (optional)
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="text-xs w-full file:mr-2.5 file:py-1.5 file:px-3 file:rounded-full file:border file:border-[var(--border-strong)] file:bg-white file:text-xs file:font-medium file:cursor-pointer"
              />
              <p className="text-xs text-muted mt-1.5 mb-0">
                Saved locally on your NAS as WebP.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Cropped Duck Canvas Chore Coat"
              className="tansu-input px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as GarmentCategory)}
                className="tansu-input px-3 py-2 text-sm capitalize"
              >
                {GARMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Silhouette
              </label>
              <select
                value={silhouette}
                onChange={(e) =>
                  setSilhouette(e.target.value as GarmentSilhouette)
                }
                className="tansu-input px-3 py-2 text-sm capitalize"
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
              <label className="block text-xs font-medium text-muted mb-1">
                Fabric & weight *
              </label>
              <input
                type="text"
                required
                value={fabric}
                onChange={(e) => setFabric(e.target.value)}
                placeholder="e.g. 14oz raw denim"
                className="tansu-input px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Colors
              </label>
              <input
                type="text"
                value={colorsInput}
                onChange={(e) => setColorsInput(e.target.value)}
                placeholder="e.g. indigo, ecru"
                className="tansu-input px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Warmth
              </label>
              <select
                value={warmth}
                onChange={(e) => setWarmth(e.target.value as GarmentWarmth)}
                className="tansu-input px-2.5 py-2 text-sm capitalize"
              >
                {GARMENT_WARMTHS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Wears / wash
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={maxWears}
                onChange={(e) => setMaxWears(Number(e.target.value))}
                className="tansu-input px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Status
              </label>
              <select
                value={laundryStatus}
                onChange={(e) =>
                  setLaundryStatus(e.target.value as LaundryStatus)
                }
                className="tansu-input px-2.5 py-2 text-sm"
              >
                <option value="clean">Clean</option>
                <option value="needs_wash">Needs wash</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={weatherSensitive}
              onChange={(e) => setWeatherSensitive(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)] rounded"
            />
            <span className="text-xs text-[var(--ink)]">
              Weather-sensitive material (protect suede, leather, or raw denim from rain)
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Care or styling notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Fit notes, break-in state, or pairing reminders..."
              className="tansu-input px-3.5 py-2 text-sm"
            />
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 gap-3">
            {isEdit ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs text-red-700"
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
                className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
              >
                {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Add piece'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
