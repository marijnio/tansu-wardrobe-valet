import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Plus, Search } from 'lucide-react';
import {
  GARMENT_CATEGORIES,
  type Garment,
} from '@tansu/shared';
import { api } from '../api/client';
import { GarmentCard } from '../components/GarmentCard';
import { GarmentFormModal } from '../components/GarmentFormModal';
import {
  WardrobeBackupModal,
  formatImportSummary,
} from '../components/WardrobeBackupModal';
import { useValet } from '../context/ValetContext';

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function ClosetLedger() {
  const { activeValet, refreshCareBadge, showToast } = useValet();
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('all');
  const [filterMode, setFilterMode] = useState('all');
  const [query, setQuery] = useState('');
  const [modalGarment, setModalGarment] = useState<Garment | null | undefined>(
    undefined
  );
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());

  const loadGarments = useCallback(async () => {
    setLoading(true);
    try {
      const status =
        filterMode === 'clean' || filterMode === 'needs_wash'
          ? filterMode
          : undefined;
      const flag =
        filterMode === 'overworn' || filterMode === 'dust_collector'
          ? filterMode
          : undefined;

      const res = await api.listGarments({
        category: category === 'all' ? undefined : category,
        status,
        flag,
        q: query.trim() || undefined,
      });
      setGarments(res.garments);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load closet');
    } finally {
      setLoading(false);
    }
  }, [category, filterMode, query, showToast]);

  useEffect(() => {
    void loadGarments();
  }, [loadGarments]);

  const handleToggleLaundry = async (g: Garment) => {
    if (togglingIds.has(g.id)) return;
    const nextStatus = g.laundry_status === 'clean' ? 'needs_wash' : 'clean';
    setTogglingIds((prev) => new Set(prev).add(g.id));
    try {
      await api.updateGarment(g.id, { laundry_status: nextStatus });
      await loadGarments();
      await refreshCareBadge();
      showToast(
        nextStatus === 'clean'
          ? `${g.name} marked clean.`
          : `${g.name} marked dirty.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(g.id);
        return next;
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted m-0">Your wardrobe</p>
          <h1 className="text-2xl font-semibold tracking-tight m-0 mt-0.5 tabular-nums">
            Closet ({garments.length})
          </h1>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setBackupModalOpen(true)}
            className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs bg-white"
          >
            <Archive size={14} /> Backup
          </button>
          <button
            type="button"
            onClick={() => setModalGarment(null)}
            className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
          >
            <Plus size={14} /> Add piece
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, size, fabric, color..."
              className="tansu-input pl-9 pr-3.5 py-2 text-sm"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value)}
            className="tansu-input sm:w-48 px-3.5 py-2 text-xs font-medium"
          >
            <option value="all">All statuses</option>
            <option value="clean">Clean only</option>
            <option value="needs_wash">Needs wash</option>
            <option value="overworn">Needs rest</option>
            <option value="dust_collector">Unworn pieces</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['all', ...GARMENT_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                category === cat
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'bg-white border border-[var(--border)] text-muted hover:text-[var(--ink)]'
              }`}
            >
              {capitalize(cat)}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="tansu-card p-8 text-center text-sm text-muted">
          {activeValet?.microcopy.loading ?? 'Loading wardrobe...'}
        </div>
      ) : garments.length === 0 ? (
        <div className="tansu-card p-8 text-center space-y-3">
          <p className="text-sm text-muted m-0">
            {activeValet?.microcopy.empty_closet ?? 'No matching garments.'}
          </p>
          <button
            type="button"
            onClick={() => setModalGarment(null)}
            className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
          >
            <Plus size={14} /> Add first piece
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {garments.map((g) => (
            <GarmentCard
              key={g.id}
              garment={g}
              onToggleLaundry={handleToggleLaundry}
              onEdit={(item) => setModalGarment(item)}
              togglingLaundry={togglingIds.has(g.id)}
            />
          ))}
        </div>
      )}

      {modalGarment !== undefined && (
        <GarmentFormModal
          garment={modalGarment}
          onClose={() => setModalGarment(undefined)}
          onSaved={() => {
            setModalGarment(undefined);
            void loadGarments();
            void refreshCareBadge();
          }}
        />
      )}

      {backupModalOpen && (
        <WardrobeBackupModal
          initialTab="export"
          onClose={() => setBackupModalOpen(false)}
          onExported={() => {
            showToast('Wardrobe backup downloaded.');
          }}
          onImported={(result) => {
            setBackupModalOpen(false);
            void loadGarments();
            void refreshCareBadge();
            showToast(formatImportSummary(result));
          }}
        />
      )}
    </div>
  );
}
