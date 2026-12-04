import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  LayoutGrid,
  List,
  Plus,
  Search,
} from 'lucide-react';
import {
  GARMENT_SORT_OPTIONS,
  getActiveCategories,
  getCategoryLabel,
  sortGarments,
  type CategoryOption,
  type Garment,
  type GarmentSortOption,
} from '@tansu/shared';
import { api } from '../api/client';
import { GarmentCard } from '../components/GarmentCard';
import { GarmentFormModal } from '../components/GarmentFormModal';
import { GarmentListRow } from '../components/GarmentListRow';
import {
  WardrobeBackupModal,
  formatImportSummary,
} from '../components/WardrobeBackupModal';
import { useValet } from '../context/ValetContext';

type ViewMode = 'grid' | 'list';

const VIEW_MODE_STORAGE_KEY = 'tansu.closet.viewMode';
const GROUP_BY_CATEGORY_STORAGE_KEY = 'tansu.closet.groupByCategory';
const SORT_BY_STORAGE_KEY = 'tansu.closet.sortBy';

function readStoredViewMode(): ViewMode {
  try {
    const val = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return val === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function readStoredGroupByCategory(): boolean {
  try {
    return window.localStorage.getItem(GROUP_BY_CATEGORY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredSortBy(): GarmentSortOption {
  try {
    const val = window.localStorage.getItem(SORT_BY_STORAGE_KEY);
    if (val && (GARMENT_SORT_OPTIONS as readonly string[]).includes(val)) {
      return val as GarmentSortOption;
    }
    return 'created_desc';
  } catch {
    return 'created_desc';
  }
}

export function ClosetLedger() {
  const { activeValet, settings, refreshCareBadge, showToast } = useValet();
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('all');
  const [filterMode, setFilterMode] = useState('all');
  const [sortBy, setSortBy] = useState<GarmentSortOption>(readStoredSortBy);
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);
  const [groupByCategory, setGroupByCategory] = useState<boolean>(
    readStoredGroupByCategory
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set()
  );
  const [modalGarment, setModalGarment] = useState<Garment | null | undefined>(
    undefined
  );
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());

  const handleChangeSortBy = (nextSort: GarmentSortOption) => {
    setSortBy(nextSort);
    try {
      window.localStorage.setItem(SORT_BY_STORAGE_KEY, nextSort);
    } catch {
      // Ignore storage error
    }
  };

  const handleChangeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage error
    }
  };

  const handleToggleGroupByCategory = () => {
    setGroupByCategory((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          GROUP_BY_CATEGORY_STORAGE_KEY,
          String(next)
        );
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const hasLoadedRef = useRef(false);

  const loadGarments = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent && !hasLoadedRef.current) {
        setLoading(true);
      }
      try {
        const status =
          filterMode === 'clean' ||
          filterMode === 'needs_wash' ||
          filterMode === 'untracked'
            ? filterMode
            : undefined;
        const flag =
          filterMode === 'overworn' || filterMode === 'dust_collector'
            ? filterMode
            : undefined;

        const res = await api.listGarments({
          status,
          flag,
          q: query.trim() || undefined,
        });
        setGarments(res.garments);
        hasLoadedRef.current = true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load closet');
      } finally {
        setLoading(false);
      }
    },
    [filterMode, query, showToast]
  );

  useEffect(() => {
    void loadGarments();
  }, [loadGarments]);

  const activeCategories = useMemo<CategoryOption[]>(() => {
    const base = getActiveCategories(settings);
    const knownIds = new Set(base.map((c) => c.id));
    const extras: CategoryOption[] = [];
    for (const g of garments) {
      if (!knownIds.has(g.category)) {
        knownIds.add(g.category);
        extras.push({
          id: g.category,
          label: getCategoryLabel(g.category, settings?.custom_categories),
          isCustom: true,
        });
      }
    }
    return [...base, ...extras];
  }, [garments, settings]);

  useEffect(() => {
    if (
      category !== 'all' &&
      !activeCategories.some((c) => c.id === category)
    ) {
      setCategory('all');
    }
  }, [activeCategories, category]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of garments) {
      counts.set(g.category, (counts.get(g.category) ?? 0) + 1);
    }
    return counts;
  }, [garments]);

  const visibleGarments = useMemo(() => {
    const filtered =
      category === 'all'
        ? garments
        : garments.filter((g) => g.category === category);
    return sortGarments(filtered, sortBy);
  }, [category, garments, sortBy]);

  const groupedSections = useMemo(() => {
    if (!groupByCategory) return [];
    const buckets = new Map<string, Garment[]>();
    for (const g of visibleGarments) {
      const existing = buckets.get(g.category);
      if (existing) {
        existing.push(g);
      } else {
        buckets.set(g.category, [g]);
      }
    }

    const orderedIds = activeCategories.map((c) => c.id);
    for (const key of buckets.keys()) {
      if (!orderedIds.includes(key)) {
        orderedIds.push(key);
      }
    }

    return orderedIds
      .filter((id) => (buckets.get(id)?.length ?? 0) > 0)
      .map((id) => ({
        id,
        label: getCategoryLabel(id, settings?.custom_categories),
        items: buckets.get(id)!,
      }));
  }, [
    activeCategories,
    groupByCategory,
    settings?.custom_categories,
    visibleGarments,
  ]);

  const toggleGroupCollapsed = (groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  const allGroupsCollapsed =
    groupedSections.length > 0 &&
    groupedSections.every((sec) => collapsedGroups.has(sec.id));

  const handleToggleAllGroups = () => {
    if (allGroupsCollapsed) {
      setCollapsedGroups(new Set());
    } else {
      setCollapsedGroups(new Set(groupedSections.map((s) => s.id)));
    }
  };

  const handleToggleLaundry = async (g: Garment) => {
    if (togglingIds.has(g.id)) return;
    const nextStatus = g.laundry_status === 'clean' ? 'needs_wash' : 'clean';
    setTogglingIds((prev) => new Set(prev).add(g.id));
    try {
      await api.updateGarment(g.id, { laundry_status: nextStatus });
      await loadGarments({ silent: true });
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

  const renderGarmentsCollection = (
    items: Garment[],
    hideCategoryBadge = false
  ) => {
    if (viewMode === 'list') {
      return (
        <div className="tansu-card divide-y divide-[var(--border)] overflow-hidden">
          {items.map((g) => (
            <GarmentListRow
              key={g.id}
              garment={g}
              onToggleLaundry={handleToggleLaundry}
              onEdit={(item) => setModalGarment(item)}
              togglingLaundry={togglingIds.has(g.id)}
              customCategories={settings?.custom_categories}
              hideCategoryBadge={hideCategoryBadge}
              currency={settings?.currency ?? 'EUR'}
            />
          ))}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {items.map((g) => (
          <GarmentCard
            key={g.id}
            garment={g}
            onToggleLaundry={handleToggleLaundry}
            onEdit={(item) => setModalGarment(item)}
            togglingLaundry={togglingIds.has(g.id)}
            customCategories={settings?.custom_categories}
            hideCategoryBadge={hideCategoryBadge}
            currency={settings?.currency ?? 'EUR'}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted m-0">Your wardrobe</p>
          <h1 className="text-2xl font-semibold tracking-tight m-0 mt-0.5 tabular-nums">
            Closet ({visibleGarments.length})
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

      {/* Filters & View Controls */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, brand, size, fabric, color..."
              className="tansu-input block pl-9 pr-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value)}
              aria-label="Filter by status"
              className="tansu-input !w-auto flex-1 sm:flex-none sm:!w-40 px-3.5 py-2 text-xs font-medium"
            >
              <option value="all">All statuses</option>
              <option value="clean">Clean only</option>
              <option value="needs_wash">Needs wash</option>
              <option value="untracked">Untracked</option>
              <option value="overworn">Needs rest</option>
              <option value="dust_collector">Unworn pieces</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                handleChangeSortBy(e.target.value as GarmentSortOption)
              }
              aria-label="Sort pieces"
              className="tansu-input !w-auto flex-1 sm:flex-none sm:!w-48 px-3.5 py-2 text-xs font-medium"
            >
              <option value="created_desc">Newest added</option>
              <option value="purchase_date_desc">Purchase date: Newest</option>
              <option value="purchase_date_asc">Purchase date: Oldest</option>
              <option value="wears_desc">Wears: Most worn</option>
              <option value="wears_asc">Wears: Least worn</option>
              <option value="cpw_desc">Cost / wear: Highest</option>
              <option value="cpw_asc">Cost / wear: Lowest</option>
            </select>

            <button
              type="button"
              onClick={handleToggleGroupByCategory}
              aria-pressed={groupByCategory}
              title="Group garments by category"
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors border focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                groupByCategory
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                  : 'bg-white border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <FolderKanban size={14} />
              <span>Group</span>
            </button>

            <div
              role="group"
              aria-label="Viewing mode"
              className="inline-flex items-center p-0.5 rounded-xl bg-white border border-[var(--border-strong)]"
            >
              <button
                type="button"
                onClick={() => handleChangeViewMode('grid')}
                aria-pressed={viewMode === 'grid'}
                title="Grid view"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-xs font-medium cursor-pointer transition-colors border-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  viewMode === 'grid'
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-transparent text-muted hover:text-[var(--ink)]'
                }`}
              >
                <LayoutGrid size={14} />
                <span className="hidden sm:inline">Grid</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeViewMode('list')}
                aria-pressed={viewMode === 'list'}
                title="Compact list view"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-xs font-medium cursor-pointer transition-colors border-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  viewMode === 'list'
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-transparent text-muted hover:text-[var(--ink)]'
                }`}
              >
                <List size={14} />
                <span className="hidden sm:inline">List</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
              category === 'all'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'bg-white border border-[var(--border)] text-muted hover:text-[var(--ink)]'
            }`}
          >
            All
            <span className="ml-1 opacity-70 tabular-nums">
              {garments.length}
            </span>
          </button>

          {activeCategories.map((cat) => {
            const count = categoryCounts.get(cat.id) ?? 0;
            const isSelected = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : count === 0
                    ? 'bg-white/70 border border-[var(--border)] text-muted/70 hover:text-[var(--ink)]'
                    : 'bg-white border border-[var(--border)] text-muted hover:text-[var(--ink)]'
                }`}
              >
                {cat.label}
                {count > 0 && (
                  <span className="ml-1 opacity-70 tabular-nums">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="tansu-card p-8 text-center text-sm text-muted">
          {activeValet?.microcopy.loading ?? 'Loading wardrobe...'}
        </div>
      ) : visibleGarments.length === 0 ? (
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
      ) : groupByCategory ? (
        <div className="space-y-5">
          {groupedSections.length > 1 && (
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="tabular-nums">
                {groupedSections.length} categories shown
              </span>
              <button
                type="button"
                onClick={handleToggleAllGroups}
                className="text-xs font-medium text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
              >
                {allGroupsCollapsed ? 'Expand all' : 'Collapse all'}
              </button>
            </div>
          )}

          {groupedSections.map((section) => {
            const isCollapsed = collapsedGroups.has(section.id);
            return (
              <section key={section.id} className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => toggleGroupCollapsed(section.id)}
                  aria-expanded={!isCollapsed}
                  className="w-full flex items-center gap-2.5 py-1 bg-transparent border-0 cursor-pointer text-left group"
                >
                  <span className="text-muted group-hover:text-[var(--ink)] transition-colors flex items-center">
                    {isCollapsed ? (
                      <ChevronRight size={15} />
                    ) : (
                      <ChevronDown size={15} />
                    )}
                  </span>
                  <h2 className="text-sm font-semibold tracking-tight m-0 text-[var(--ink)]">
                    {section.label}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-xs bg-[var(--surface)] text-[var(--ink)] tabular-nums font-medium">
                    {section.items.length}
                  </span>
                  <span className="flex-1 h-px bg-[var(--border)]" />
                </button>

                {!isCollapsed && renderGarmentsCollection(section.items, true)}
              </section>
            );
          })}
        </div>
      ) : (
        renderGarmentsCollection(visibleGarments, false)
      )}

      {modalGarment !== undefined && (
        <GarmentFormModal
          garment={modalGarment}
          defaultCategory={category !== 'all' ? category : undefined}
          onClose={() => setModalGarment(undefined)}
          onSaved={() => {
            const scrollY = window.scrollY;
            setModalGarment(undefined);
            void loadGarments({ silent: true }).then(() => {
              requestAnimationFrame(() => {
                if (Math.abs(window.scrollY - scrollY) > 4) {
                  window.scrollTo({ top: scrollY });
                }
              });
            });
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
            void loadGarments({ silent: true });
            void refreshCareBadge();
            showToast(formatImportSummary(result));
          }}
        />
      )}
    </div>
  );
}
