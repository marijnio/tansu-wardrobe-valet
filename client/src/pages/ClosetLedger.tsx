import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  LayoutGrid,
  List,
  Plus,
  Search,
} from 'lucide-react';
import {
  GARMENT_CONDITIONS,
  GARMENT_CONDITION_LABELS,
  GARMENT_SORT_OPTIONS,
  getActiveCategories,
  getCareStatusLabel,
  getCategoryLabel,
  sortGarments,
  type BulkGarmentPerItemUpdate,
  type BulkUpdateGarmentsResponse,
  type CategoryOption,
  type Garment,
  type GarmentCareStatus,
  type GarmentCondition,
  type GarmentSortOption,
} from '@tansu/shared';
import { api } from '../api/client';
import { BulkActionBar } from '../components/BulkActionBar';
import { BulkDeleteConfirmModal } from '../components/BulkDeleteConfirmModal';
import { BulkEditGarmentsModal } from '../components/BulkEditGarmentsModal';
import { GarmentCard } from '../components/GarmentCard';
import { GarmentFormModal } from '../components/GarmentFormModal';
import { GarmentListRow } from '../components/GarmentListRow';
import { GarmentPhotoLightbox } from '../components/GarmentPhotoLightbox';
import {
  WardrobeBackupModal,
  formatImportSummary,
} from '../components/WardrobeBackupModal';
import { useValet } from '../context/ValetContext';

type ViewMode = 'grid' | 'list';
type ConditionFilter = 'all' | 'unspecified' | GarmentCondition;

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
  const {
    activeValet,
    settings,
    refreshCareBadge,
    showToast,
    setFloatingDockActive,
    chatOpen,
    openChatWithGarments,
    wardrobeVersion,
  } = useValet();
  const [garments, setGarments] = useState<Garment[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('all');
  const [filterMode, setFilterMode] = useState('all');
  const [conditionFilter, setConditionFilter] = useState<ConditionFilter>('all');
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
  const [lightboxGarment, setLightboxGarment] = useState<Garment | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastSelectedIdRef = useRef<string | null>(null);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);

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
          filterMode === 'ready' ||
          filterMode === 'needs_refresh' ||
          filterMode === 'in_laundry'
            ? filterMode
            : undefined;
        const condition =
          conditionFilter !== 'all' ? conditionFilter : undefined;

        const res = await api.listGarments({
          status,
          condition,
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
    [conditionFilter, filterMode, query, showToast]
  );

  const lastWardrobeVersionRef = useRef(wardrobeVersion);
  useEffect(() => {
    void loadGarments();
  }, [loadGarments]);

  useEffect(() => {
    if (wardrobeVersion === lastWardrobeVersionRef.current) return;
    lastWardrobeVersionRef.current = wardrobeVersion;
    if (wardrobeVersion > 0) {
      void loadGarments({ silent: true });
    }
  }, [wardrobeVersion, loadGarments]);

  useEffect(() => {
    setFloatingDockActive(selectionMode);
    return () => setFloatingDockActive(false);
  }, [selectionMode, setFloatingDockActive]);

  useEffect(() => {
    const existingIds = new Set(garments.map((g) => g.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (existingIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    if (
      lastSelectedIdRef.current &&
      !existingIds.has(lastSelectedIdRef.current)
    ) {
      lastSelectedIdRef.current = null;
    }
  }, [garments]);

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

  const orderedVisibleGarments = useMemo(
    () =>
      groupByCategory
        ? groupedSections.flatMap((section) => section.items)
        : visibleGarments,
    [groupByCategory, groupedSections, visibleGarments]
  );

  const selectedGarments = useMemo(
    () => garments.filter((g) => selectedIds.has(g.id)),
    [garments, selectedIds]
  );

  const visibleSelectedCount = useMemo(() => {
    let count = 0;
    for (const g of visibleGarments) {
      if (selectedIds.has(g.id)) count += 1;
    }
    return count;
  }, [selectedIds, visibleGarments]);

  const hiddenSelectedCount = Math.max(
    0,
    selectedIds.size - visibleSelectedCount
  );
  const allVisibleSelected =
    visibleGarments.length > 0 &&
    visibleSelectedCount === visibleGarments.length;

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
  }, []);

  const handleToggleSelectMode = () => {
    if (selectionMode) {
      exitSelectionMode();
    } else {
      setSelectionMode(true);
    }
  };

  const handleToggleSelect = useCallback(
    (garment: Garment, shiftKey: boolean) => {
      setSelectionMode(true);
      const anchorId = lastSelectedIdRef.current;

      if (shiftKey && anchorId && anchorId !== garment.id) {
        const anchorIdx = orderedVisibleGarments.findIndex(
          (item) => item.id === anchorId
        );
        const targetIdx = orderedVisibleGarments.findIndex(
          (item) => item.id === garment.id
        );
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (let i = start; i <= end; i++) {
              const item = orderedVisibleGarments[i];
              if (item) next.add(item.id);
            }
            return next;
          });
          lastSelectedIdRef.current = garment.id;
          return;
        }
      }

      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(garment.id)) {
          next.delete(garment.id);
        } else {
          next.add(garment.id);
        }
        return next;
      });
      lastSelectedIdRef.current = garment.id;
    },
    [orderedVisibleGarments]
  );

  const handleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const g of visibleGarments) {
        next.add(g.id);
      }
      return next;
    });
  }, [visibleGarments]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
  }, []);

  const handleKeepVisibleOnly = useCallback(() => {
    const visibleSet = new Set(visibleGarments.map((g) => g.id));
    setSelectedIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (visibleSet.has(id)) next.add(id);
      }
      return next;
    });
  }, [visibleGarments]);

  const handleToggleGroupSelection = useCallback((items: Garment[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected =
        items.length > 0 && items.every((item) => next.has(item.id));
      for (const item of items) {
        if (allSelected) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!selectionMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        chatOpen ||
        modalGarment !== undefined ||
        lightboxGarment !== null ||
        backupModalOpen ||
        bulkEditOpen ||
        bulkDeleteOpen
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        exitSelectionMode();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAllVisible();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    backupModalOpen,
    bulkDeleteOpen,
    bulkEditOpen,
    chatOpen,
    exitSelectionMode,
    handleSelectAllVisible,
    lightboxGarment,
    modalGarment,
    selectionMode,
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

  const reloadPreservingScroll = useCallback(async () => {
    const scrollY = window.scrollY;
    await loadGarments({ silent: true });
    requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - scrollY) > 4) {
        window.scrollTo({ top: scrollY });
      }
    });
    await refreshCareBadge();
  }, [loadGarments, refreshCareBadge]);

  const handleUndoBulkUpdate = useCallback(
    async (undoUpdates: BulkGarmentPerItemUpdate[]) => {
      if (undoUpdates.length === 0) return;
      setBulkBusy(true);
      try {
        const res = await api.bulkUpdateGarments({ updates: undoUpdates });
        await reloadPreservingScroll();
        showToast(
          `Reverted ${res.updated_count} ${
            res.updated_count === 1 ? 'piece' : 'pieces'
          }.`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Undo failed');
      } finally {
        setBulkBusy(false);
      }
    },
    [reloadPreservingScroll, showToast]
  );

  const handleQuickCareStatus = async (status: GarmentCareStatus) => {
    if (bulkBusy || selectedGarments.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await api.bulkUpdateGarments({
        ids: selectedGarments.map((g) => g.id),
        patch: { care_status: status },
      });
      await reloadPreservingScroll();
      await refreshCareBadge();
      const label = `Care status → ${getCareStatusLabel(status)}`;
      showToast(
        `Updated ${res.updated_count} ${
          res.updated_count === 1 ? 'piece' : 'pieces'
        } (${label}).`,
        res.undo_updates.length > 0
          ? {
              action: {
                label: 'Undo',
                onClick: () => handleUndoBulkUpdate(res.undo_updates),
              },
            }
          : undefined
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk update failed');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkEditApplied = (
    res: BulkUpdateGarmentsResponse,
    summary: string
  ) => {
    setBulkEditOpen(false);
    void reloadPreservingScroll();
    const detail = summary ? ` (${summary})` : '';
    showToast(
      `Updated ${res.updated_count} ${
        res.updated_count === 1 ? 'piece' : 'pieces'
      }${detail}.`,
      res.undo_updates.length > 0
        ? {
            action: {
              label: 'Undo',
              onClick: () => handleUndoBulkUpdate(res.undo_updates),
            },
          }
        : undefined
    );
  };

  const handleConfirmBulkDelete = async () => {
    if (bulkBusy || selectedGarments.length === 0) return;
    setBulkBusy(true);
    setBulkDeleteError(null);
    try {
      const res = await api.bulkDeleteGarments(
        selectedGarments.map((g) => g.id)
      );
      setBulkDeleteOpen(false);
      setSelectedIds(new Set());
      lastSelectedIdRef.current = null;
      setSelectionMode(false);
      await reloadPreservingScroll();
      showToast(
        `Deleted ${res.deleted_count} ${
          res.deleted_count === 1 ? 'piece' : 'pieces'
        }.`
      );
    } catch (err) {
      setBulkDeleteError(
        err instanceof Error ? err.message : 'Bulk delete failed'
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleChangeCareStatus = async (
    g: Garment,
    nextStatus: GarmentCareStatus
  ) => {
    if (togglingIds.has(g.id) || g.care_status === nextStatus) return;
    setTogglingIds((prev) => new Set(prev).add(g.id));
    try {
      await api.updateGarment(g.id, { care_status: nextStatus });
      await reloadPreservingScroll();
      await refreshCareBadge();
      const message =
        nextStatus === 'in_laundry'
          ? `${g.name} moved to laundry.`
          : nextStatus === 'needs_refresh'
          ? `${g.name} marked as needs refreshing.`
          : `${g.name} is ready to wear.`;
      showToast(message);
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
              onChangeCareStatus={handleChangeCareStatus}
              onEdit={(item) => setModalGarment(item)}
              onOpenPhotos={(item) => setLightboxGarment(item)}
              onAskValet={(item) => openChatWithGarments([item])}
              updatingCareStatus={togglingIds.has(g.id)}
              customCategories={settings?.custom_categories}
              hideCategoryBadge={hideCategoryBadge}
              currency={settings?.currency ?? 'EUR'}
              selectionMode={selectionMode}
              selected={selectedIds.has(g.id)}
              onToggleSelect={handleToggleSelect}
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
            onChangeCareStatus={handleChangeCareStatus}
            onEdit={(item) => setModalGarment(item)}
            onOpenPhotos={(item) => setLightboxGarment(item)}
            onAskValet={(item) => openChatWithGarments([item])}
            updatingCareStatus={togglingIds.has(g.id)}
            customCategories={settings?.custom_categories}
            hideCategoryBadge={hideCategoryBadge}
            currency={settings?.currency ?? 'EUR'}
            selectionMode={selectionMode}
            selected={selectedIds.has(g.id)}
            onToggleSelect={handleToggleSelect}
          />
        ))}
      </div>
    );
  };

  return (
    <div className={selectionMode ? 'space-y-6 pb-28' : 'space-y-6'}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted m-0">Your wardrobe</p>
          <h1 className="text-2xl font-semibold tracking-tight m-0 mt-0.5 tabular-nums">
            Closet ({visibleGarments.length})
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleToggleSelectMode}
            aria-pressed={selectionMode}
            disabled={garments.length === 0 && !selectionMode}
            className={`tansu-btn px-3.5 py-2 text-xs ${
              selectionMode
                ? 'tansu-btn-primary'
                : 'tansu-btn-secondary bg-white'
            }`}
          >
            <CheckSquare size={14} /> {selectionMode ? 'Done' : 'Select'}
          </button>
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
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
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
              <option value="ready">Ready to wear</option>
              <option value="needs_refresh">Needs refreshing</option>
              <option value="in_laundry">In laundry</option>
            </select>

            <select
              value={conditionFilter}
              onChange={(e) =>
                setConditionFilter(e.target.value as ConditionFilter)
              }
              aria-label="Filter by condition"
              className="tansu-input !w-auto flex-1 sm:flex-none sm:!w-40 px-3.5 py-2 text-xs font-medium"
            >
              <option value="all">All conditions</option>
              <option value="unspecified">Not specified</option>
              {GARMENT_CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {GARMENT_CONDITION_LABELS[c]}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                handleChangeSortBy(e.target.value as GarmentSortOption)
              }
              aria-label="Sort pieces"
              className="tansu-input !w-auto flex-1 sm:flex-none sm:!w-44 px-3.5 py-2 text-xs font-medium"
            >
              <option value="created_desc">Newest added</option>
              <option value="purchase_date_desc">Purchase date: Newest</option>
              <option value="purchase_date_asc">Purchase date: Oldest</option>
              <option value="price_desc">Price: High to low</option>
              <option value="price_asc">Price: Low to high</option>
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
            const allInGroupSelected =
              section.items.length > 0 &&
              section.items.every((item) => selectedIds.has(item.id));
            return (
              <section key={section.id} className="space-y-2.5">
                <div className="flex items-center gap-2.5 py-1">
                  <button
                    type="button"
                    onClick={() => toggleGroupCollapsed(section.id)}
                    aria-expanded={!isCollapsed}
                    className="flex-1 flex items-center gap-2.5 bg-transparent border-0 p-0 cursor-pointer text-left group min-w-0"
                  >
                    <span className="text-muted group-hover:text-[var(--ink)] transition-colors flex items-center">
                      {isCollapsed ? (
                        <ChevronRight size={15} />
                      ) : (
                        <ChevronDown size={15} />
                      )}
                    </span>
                    <h2 className="text-sm font-semibold tracking-tight m-0 text-[var(--ink)] truncate">
                      {section.label}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-xs bg-[var(--surface)] text-[var(--ink)] tabular-nums font-medium shrink-0">
                      {section.items.length}
                    </span>
                    <span className="flex-1 h-px bg-[var(--border)]" />
                  </button>

                  {selectionMode && (
                    <button
                      type="button"
                      onClick={() => handleToggleGroupSelection(section.items)}
                      className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer bg-transparent border-0 p-0 shrink-0 tabular-nums"
                    >
                      {allInGroupSelected
                        ? `Deselect (${section.items.length})`
                        : `Select all (${section.items.length})`}
                    </button>
                  )}
                </div>

                {!isCollapsed && renderGarmentsCollection(section.items, true)}
              </section>
            );
          })}
        </div>
      ) : (
        renderGarmentsCollection(visibleGarments, false)
      )}

      {selectionMode && (
        <BulkActionBar
          selectedCount={selectedIds.size}
          visibleCount={visibleGarments.length}
          allVisibleSelected={allVisibleSelected}
          hiddenSelectedCount={hiddenSelectedCount}
          busy={bulkBusy}
          valetName={activeValet?.name}
          onSelectAllVisible={handleSelectAllVisible}
          onClearSelection={handleClearSelection}
          onKeepVisibleOnly={handleKeepVisibleOnly}
          onQuickCareStatus={(status) => void handleQuickCareStatus(status)}
          onAskValet={() => openChatWithGarments(selectedGarments)}
          onOpenBulkEdit={() => setBulkEditOpen(true)}
          onOpenBulkDelete={() => {
            setBulkDeleteError(null);
            setBulkDeleteOpen(true);
          }}
          onExitSelectionMode={exitSelectionMode}
        />
      )}

      {bulkEditOpen && selectedGarments.length > 0 && (
        <BulkEditGarmentsModal
          garments={selectedGarments}
          customCategories={settings?.custom_categories}
          activeCategories={activeCategories}
          onClose={() => setBulkEditOpen(false)}
          onApplied={handleBulkEditApplied}
        />
      )}

      {bulkDeleteOpen && selectedGarments.length > 0 && (
        <BulkDeleteConfirmModal
          garments={selectedGarments}
          deleting={bulkBusy}
          error={bulkDeleteError}
          onClose={() => {
            if (!bulkBusy) setBulkDeleteOpen(false);
          }}
          onConfirm={() => void handleConfirmBulkDelete()}
        />
      )}

      {modalGarment !== undefined && (
        <GarmentFormModal
          garment={modalGarment}
          defaultCategory={category !== 'all' ? category : undefined}
          onClose={() => setModalGarment(undefined)}
          onSaved={() => {
            setModalGarment(undefined);
            void reloadPreservingScroll();
          }}
        />
      )}

      {lightboxGarment && (
        <GarmentPhotoLightbox
          garment={lightboxGarment}
          customCategories={settings?.custom_categories}
          onClose={() => setLightboxGarment(null)}
          onEdit={(item) => {
            setLightboxGarment(null);
            setModalGarment(item);
          }}
          onNotify={(msg) => showToast(msg)}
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
