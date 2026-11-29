import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  GARMENT_CATEGORIES,
  type Garment,
} from '@tansu/shared';
import { api } from '../api/client';
import { GarmentCard } from '../components/GarmentCard';
import { GarmentFormModal } from '../components/GarmentFormModal';
import { useValet } from '../context/ValetContext';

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
    const nextStatus = g.laundry_status === 'clean' ? 'needs_wash' : 'clean';
    try {
      await api.updateGarment(g.id, { laundry_status: nextStatus });
      await loadGarments();
      await refreshCareBadge();
      showToast(
        nextStatus === 'clean'
          ? `${g.name} marked clean.`
          : `${g.name} moved to laundry basket.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 hairline-b">
        <div>
          <p className="font-mono-meta text-xs uppercase tracking-wider opacity-70 m-0">
            THE CLOSET LEDGER
          </p>
          <h1 className="text-2xl font-bold tracking-tight m-0 mt-0.5">
            Inventory ({garments.length})
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setModalGarment(null)}
          className="manga-btn manga-btn-accent px-4 py-2 text-xs uppercase tracking-wider self-start sm:self-auto"
        >
          <Plus size={15} /> Log Piece
        </button>
      </div>

      {/* Filters */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 opacity-60"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, fabric, color..."
              className="w-full pl-9 pr-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value)}
            className="px-3 py-2 border border-[var(--ink)] bg-[var(--surface)] font-mono-meta text-xs uppercase"
          >
            <option value="all">All Statuses</option>
            <option value="clean">Clean Only</option>
            <option value="needs_wash">Needs Wash</option>
            <option value="overworn">Overworn / Resting</option>
            <option value="dust_collector">Dust Collectors</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['all', ...GARMENT_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-mono-meta uppercase border border-[var(--ink)] cursor-pointer ${
                category === cat
                  ? 'bg-[var(--ink)] text-[var(--bg)] font-semibold'
                  : 'bg-[var(--surface)] hover:bg-[var(--bg)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="manga-card p-8 text-center font-mono-meta text-sm">
          {activeValet?.microcopy.loading ?? 'Loading ledger...'}
        </div>
      ) : garments.length === 0 ? (
        <div className="manga-panel bg-[var(--surface)] p-8 text-center space-y-3">
          <p className="text-sm m-0">
            {activeValet?.microcopy.empty_closet ?? 'No matching garments.'}
          </p>
          <button
            type="button"
            onClick={() => setModalGarment(null)}
            className="manga-btn manga-btn-accent px-4 py-2 text-xs uppercase"
          >
            <Plus size={14} /> Add First Piece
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
    </div>
  );
}
