import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Send,
  Luggage,
  ShoppingBag,
  MessageSquare,
  Plus,
  CheckSquare,
  Square,
  History,
  ChevronDown,
  ChevronLeft,
  Pencil,
  Trash2,
  Check,
  Search,
} from 'lucide-react';
import {
  GARMENT_SILHOUETTES,
  getActiveCategories,
  type ChatMessage,
  type ChatSession,
  type GarmentCategory,
  type GarmentSilhouette,
  type GeocodingResult,
  type PackingResponse,
  type PurchaseCheckResponse,
} from '@tansu/shared';
import { api } from '../api/client';
import { useValet } from '../context/ValetContext';
import { ValetAvatarPanel } from './ValetAvatarPanel';

type DrawerTab = 'chat' | 'packing' | 'purchase';
type ChatView = 'conversation' | 'history';
type HistoryScope = 'valet' | 'all';

const VERDICT_LABELS: Record<PurchaseCheckResponse['verdict'], string> = {
  PASS_DUPLICATE: 'Skip — duplicate',
  CONSIDER: 'Consider carefully',
  GENUINE_GAP: 'Genuine gap',
};

function deriveLocalTitle(text: string, maxLength = 48): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  const capitalized =
    cleaned.charAt(0) >= 'a' && cleaned.charAt(0) <= 'z'
      ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
      : cleaned;
  if (capitalized.length <= maxLength) return capitalized;
  const sliced = capitalized.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace >= 20 ? sliced.slice(0, lastSpace) : sliced;
  return `${base.trimEnd()}…`;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const dayDiff = Math.round(
    (startOfToday.getTime() - startOfTarget.getTime()) / 86400000
  );
  if (dayDiff === 1) return 'Yesterday';

  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function ChatDrawer() {
  const {
    chatOpen,
    setChatOpen,
    activeValet,
    settings,
    valets,
    callInValet,
    setCallInModalOpen,
    showToast,
  } = useValet();
  const activeCategories = useMemo(
    () => getActiveCategories(settings),
    [settings]
  );
  const [tab, setTab] = useState<DrawerTab>('chat');

  // Chat state
  const [view, setView] = useState<ChatView>('conversation');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);

  // Conversation management state
  const [searchQuery, setSearchQuery] = useState('');
  const [historyScope, setHistoryScope] = useState<HistoryScope>('valet');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Packing state
  const [destination, setDestination] = useState('');
  const [destMatches, setDestMatches] = useState<GeocodingResult[]>([]);
  const [selectedCoords, setSelectedCoords] = useState<{
    lat: number;
    lon: number;
  } | null>(null);
  const [days, setDays] = useState(4);
  const [tripOccasion, setTripOccasion] = useState('City walking & dinners');
  const [packingResult, setPackingResult] = useState<PackingResponse | null>(
    null
  );
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [packingBusy, setPackingBusy] = useState(false);

  // Purchase check state
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState<GarmentCategory>('jackets');
  const [itemSilhouette, setItemSilhouette] =
    useState<GarmentSilhouette>('boxy');
  const [itemFabric, setItemFabric] = useState('');
  const [itemColor, setItemColor] = useState('');
  const [itemNotes, setItemNotes] = useState('');
  const [purchaseResult, setPurchaseResult] =
    useState<PurchaseCheckResponse | null>(null);
  const [purchaseBusy, setPurchaseBusy] = useState(false);

  useEffect(() => {
    if (!chatOpen || !activeValet) return;
    let cancelled = false;
    setView('conversation');
    setEditingSessionId(null);
    setConfirmDeleteId(null);
    setSearchQuery('');
    setHistoryScope('valet');
    setSessionsLoading(true);

    (async () => {
      try {
        const res = await api.listChatSessions();
        if (cancelled) return;
        setSessions(res.sessions);

        const forValet = res.sessions.filter(
          (s) => s.valet_id === activeValet.id
        );
        if (forValet[0]) {
          setActiveSession(forValet[0]);
          setMessagesLoading(true);
          try {
            const msgRes = await api.getChatMessages(forValet[0].id);
            if (!cancelled) {
              setMessages(msgRes.messages);
              setActiveSession(msgRes.session);
            }
          } finally {
            if (!cancelled) setMessagesLoading(false);
          }
        } else {
          setActiveSession(null);
          setMessages([]);
        }
      } catch {
        // Ignore transient load failures
      } finally {
        if (!cancelled) setSessionsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [chatOpen, activeValet?.id]);

  useEffect(() => {
    if (!chatOpen || tab !== 'chat' || view !== 'conversation') return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatOpen, tab, view, messages.length, pendingUserText, sending]);

  const valetById = useMemo(
    () => new Map(valets.map((v) => [v.id, v])),
    [valets]
  );

  const valetSessions = useMemo(() => {
    if (!activeValet) return [];
    return sessions.filter((s) => s.valet_id === activeValet.id);
  }, [sessions, activeValet]);

  const hasOtherValetSessions = useMemo(() => {
    if (!activeValet) return false;
    return sessions.some((s) => s.valet_id !== activeValet.id);
  }, [sessions, activeValet]);

  const filteredHistorySessions = useMemo(() => {
    const base = historyScope === 'all' ? sessions : valetSessions;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.last_message_preview ?? '').toLowerCase().includes(q)
    );
  }, [historyScope, sessions, valetSessions, searchQuery]);

  if (!chatOpen || !activeValet) return null;

  const isBlankDraft = !activeSession && messages.length === 0;
  const sessionValet = activeSession
    ? valetById.get(activeSession.valet_id)
    : undefined;
  const isDifferentSessionValet = Boolean(
    activeSession && activeSession.valet_id !== activeValet.id
  );

  const handleStartNewChat = () => {
    setActiveSession(null);
    setMessages([]);
    setPendingUserText(null);
    setView('conversation');
    setEditingSessionId(null);
    setConfirmDeleteId(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSelectSession = async (s: ChatSession) => {
    setActiveSession(s);
    setView('conversation');
    setEditingSessionId(null);
    setConfirmDeleteId(null);
    setMessagesLoading(true);
    try {
      const res = await api.getChatMessages(s.id);
      setMessages(res.messages);
      setActiveSession(res.session);
      setSessions((prev) =>
        prev.map((item) => (item.id === res.session.id ? res.session : item))
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setMessagesLoading(false);
    }
  };

  const handleBeginRename = (s: ChatSession, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setConfirmDeleteId(null);
    setEditingSessionId(s.id);
    setEditingTitle(s.title);
  };

  const handleCancelRename = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingSessionId(null);
    setEditingTitle('');
  };

  const handleSaveRename = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!editingSessionId || savingTitle) return;
    const trimmed = editingTitle.trim();
    if (!trimmed) return;

    setSavingTitle(true);
    try {
      const res = await api.updateChatSession(editingSessionId, {
        title: trimmed,
      });
      setSessions((prev) =>
        prev.map((s) => (s.id === res.session.id ? res.session : s))
      );
      if (activeSession?.id === res.session.id) {
        setActiveSession(res.session);
      }
      setEditingSessionId(null);
      setEditingTitle('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setSavingTitle(false);
    }
  };

  const handleConfirmDelete = async (
    sessionId: string,
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    if (deletingId) return;
    setDeletingId(sessionId);
    try {
      await api.deleteChatSession(sessionId);
      const remaining = sessions.filter((s) => s.id !== sessionId);
      setSessions(remaining);
      setConfirmDeleteId(null);
      if (editingSessionId === sessionId) {
        setEditingSessionId(null);
      }

      if (activeSession?.id === sessionId) {
        const nextForValet = remaining.find(
          (s) => s.valet_id === activeValet.id
        );
        if (nextForValet) {
          setActiveSession(nextForValet);
          setMessagesLoading(true);
          try {
            const msgRes = await api.getChatMessages(nextForValet.id);
            setMessages(msgRes.messages);
            setActiveSession(msgRes.session);
          } finally {
            setMessagesLoading(false);
          }
        } else {
          setActiveSession(null);
          setMessages([]);
        }
      }
      showToast('Conversation deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setDeletingId(null);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setPendingUserText(text);
    setInput('');
    setView('conversation');
    setEditingSessionId(null);
    setConfirmDeleteId(null);

    let sess = activeSession;
    let createdFresh = false;
    try {
      if (!sess) {
        const created = await api.createChatSession({
          valet_id: activeValet.id,
          mode: 'chat',
          title: deriveLocalTitle(text),
        });
        sess = created.session;
        createdFresh = true;
        setActiveSession(sess);
        setSessions((prev) => [sess!, ...prev.filter((p) => p.id !== sess!.id)]);
      }

      const res = await api.sendChatMessage(sess.id, text, activeValet.id);
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);

      const updatedSession = res.session ?? {
        ...sess,
        updated_at: res.assistant_message.created_at,
        message_count: (sess.message_count ?? 0) + 2,
        last_message_preview: res.assistant_message.content.slice(0, 120),
      };
      setActiveSession(updatedSession);
      setSessions((prev) => [
        updatedSession,
        ...prev.filter((p) => p.id !== updatedSession.id),
      ]);
    } catch (err) {
      if (sess && !createdFresh) {
        // Sync persisted user message if the LLM call failed after saving it
        try {
          const synced = await api.getChatMessages(sess.id);
          setMessages(synced.messages);
          setActiveSession(synced.session);
          setSessions((prev) =>
            prev.map((p) => (p.id === synced.session.id ? synced.session : p))
          );
        } catch {
          // Ignore sync error
        }
      } else if (!sess) {
        setInput(text);
      }
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setPendingUserText(null);
      setSending(false);
    }
  };

  const handleSearchDestination = async (q: string) => {
    setDestination(q);
    setSelectedCoords(null);
    if (q.trim().length < 2) {
      setDestMatches([]);
      return;
    }
    try {
      const res = await api.searchLocations(q);
      setDestMatches(res.results.slice(0, 4));
    } catch {
      setDestMatches([]);
    }
  };

  const handlePackingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destination.trim() || packingBusy) return;
    setPackingBusy(true);
    try {
      const res = await api.generatePacking({
        valet_id: activeValet.id,
        destination: destination.trim(),
        latitude: selectedCoords?.lat,
        longitude: selectedCoords?.lon,
        days,
        occasion: tripOccasion.trim() || 'General travel',
      });
      setPackingResult(res);
      setCheckedIds(new Set());
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setPackingBusy(false);
    }
  };

  const handlePurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim() || purchaseBusy) return;
    setPurchaseBusy(true);
    try {
      const res = await api.checkPurchase({
        valet_id: activeValet.id,
        name: itemName.trim(),
        category: itemCategory,
        silhouette: itemSilhouette,
        fabric: itemFabric.trim() || undefined,
        color: itemColor.trim() || undefined,
        notes: itemNotes.trim() || undefined,
      });
      setPurchaseResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setPurchaseBusy(false);
    }
  };

  const togglePacked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const lastAssistantState =
    [...messages].reverse().find((m) => m.role === 'assistant')?.avatar_state ??
    'default';

  const portraitState =
    tab === 'purchase' && purchaseResult
      ? purchaseResult.avatar_state
      : tab === 'packing' && packingResult
      ? packingResult.avatar_state
      : lastAssistantState;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-xs">
      <div className="w-full max-w-xl bg-[var(--bg)] border-l border-[var(--border)] h-full flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="px-4 py-3.5 border-b border-[var(--border)] bg-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="valet-portrait-well w-11 h-12 shrink-0 px-0.5 pt-0.5 pb-0 flex items-end justify-center">
              <img
                src={`/api/valets/${activeValet.id}/avatar/${portraitState}`}
                alt={activeValet.name}
                className="valet-portrait-img w-full h-full object-contain object-bottom"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-[var(--ink)]">
                  {activeValet.name}
                </span>
                <button
                  type="button"
                  onClick={() => setCallInModalOpen(true)}
                  className="text-xs px-2 py-0.5 rounded-full bg-[var(--surface)] text-muted hover:text-[var(--ink)] cursor-pointer"
                >
                  Switch
                </button>
              </div>
              <p className="text-xs text-muted truncate m-0 mt-0.5">
                {activeValet.tagline}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setChatOpen(false)}
            className="tansu-btn tansu-btn-secondary p-2"
            aria-label="Close drawer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 py-2.5 border-b border-[var(--border)] bg-white">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--bg)] border border-[var(--border)]">
            {(
              [
                { id: 'chat', label: 'Chat', Icon: MessageSquare },
                { id: 'packing', label: 'Packing', Icon: Luggage },
                { id: 'purchase', label: 'Buy check?', Icon: ShoppingBag },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`py-1.5 px-2 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  tab === id
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-muted hover:text-[var(--ink)]'
                }`}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Tab Content */}
        {tab === 'chat' && view === 'conversation' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Active Conversation Bar */}
            <div className="px-4 py-2 border-b border-[var(--border)] bg-white/80 flex items-center justify-between gap-2 min-h-[44px]">
              {activeSession && editingSessionId === activeSession.id ? (
                <form
                  onSubmit={(e) => void handleSaveRename(e)}
                  className="flex-1 flex items-center gap-1.5 min-w-0"
                >
                  <input
                    type="text"
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        handleCancelRename();
                      }
                    }}
                    maxLength={120}
                    autoFocus
                    aria-label="Conversation title"
                    className="tansu-input flex-1 px-2.5 py-1 text-xs min-w-0"
                  />
                  <button
                    type="submit"
                    disabled={savingTitle || !editingTitle.trim()}
                    className="tansu-btn tansu-btn-primary p-1.5"
                    aria-label="Save title"
                    title="Save"
                  >
                    <Check size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRename}
                    className="tansu-btn tansu-btn-secondary p-1.5"
                    aria-label="Cancel rename"
                    title="Cancel"
                  >
                    <X size={13} />
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setView('history');
                      setEditingSessionId(null);
                      setConfirmDeleteId(null);
                    }}
                    className="min-w-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border)] bg-white hover:bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer transition-colors"
                    title="Browse and manage conversations"
                  >
                    <History size={13} className="shrink-0 text-muted" />
                    <span className="truncate font-medium max-w-[200px] sm:max-w-[240px]">
                      {activeSession?.title ?? 'New chat'}
                    </span>
                    {valetSessions.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--surface)] text-[10px] leading-none text-muted tabular-nums shrink-0">
                        {valetSessions.length}
                      </span>
                    )}
                    <ChevronDown size={13} className="shrink-0 text-muted" />
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {activeSession && confirmDeleteId === activeSession.id ? (
                      <div className="flex items-center gap-1 bg-white border border-[var(--border-strong)] rounded-full pl-2.5 pr-1 py-0.5">
                        <span className="text-[11px] text-muted">Delete?</span>
                        <button
                          type="button"
                          disabled={deletingId === activeSession.id}
                          onClick={(e) =>
                            void handleConfirmDelete(activeSession.id, e)
                          }
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer disabled:opacity-50"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[11px] px-2 py-0.5 rounded-full text-muted hover:text-[var(--ink)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        {activeSession && (
                          <>
                            <button
                              type="button"
                              onClick={(e) =>
                                handleBeginRename(activeSession, e)
                              }
                              className="p-1.5 rounded-full text-muted hover:text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer transition-colors"
                              aria-label="Rename conversation"
                              title="Rename conversation"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteId(activeSession.id)
                              }
                              className="p-1.5 rounded-full text-muted hover:text-[var(--accent)] hover:bg-[var(--surface)] cursor-pointer transition-colors"
                              aria-label="Delete conversation"
                              title="Delete conversation"
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={handleStartNewChat}
                          disabled={isBlankDraft}
                          title={
                            isBlankDraft
                              ? 'Already in a new draft'
                              : 'Start a new conversation'
                          }
                          className="text-xs px-2.5 py-1 rounded-full border border-[var(--border-strong)] bg-white inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[var(--surface)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                        >
                          <Plus size={12} /> New
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            {isDifferentSessionValet && sessionValet && (
              <div className="px-4 py-1.5 border-b border-[var(--border)] bg-[var(--surface)]/70 flex items-center justify-between gap-2 text-[11px] text-muted">
                <span>
                  Started with <strong className="text-[var(--ink)]">{sessionValet.name}</strong> · replying as{' '}
                  <strong className="text-[var(--ink)]">{activeValet.name}</strong>
                </span>
                {!sessionValet.hidden && (
                  <button
                    type="button"
                    onClick={() => callInValet(sessionValet.id)}
                    className="font-medium text-[var(--ink)] hover:underline cursor-pointer shrink-0"
                  >
                    Switch to {sessionValet.name}
                  </button>
                )}
              </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messagesLoading && messages.length === 0 ? (
                <p className="text-xs text-muted m-0">Loading conversation...</p>
              ) : (
                messages.length === 0 &&
                !pendingUserText && (
                  <div className="tansu-card p-4 text-sm space-y-3">
                    <p className="m-0 font-medium text-[var(--ink)]">
                      Ask {activeValet.name} anything — outfit ideas, wardrobe
                      gaps, or whatever&apos;s on your mind:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'What needs washing right now?',
                        'Style my unworn pieces for tonight',
                        'Which shoes work if it rains later?',
                        'What gaps should I fill in my wardrobe?',
                      ].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => {
                            setInput(prompt);
                            setTimeout(() => inputRef.current?.focus(), 0);
                          }}
                          className="text-left text-xs px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] cursor-pointer hover:bg-[var(--surface)]"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              )}

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] px-4 py-3 rounded-2xl text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[var(--ink)] text-white'
                        : 'bg-white border border-[var(--border)] text-[var(--ink)] shadow-xs'
                    }`}
                  >
                    <p className="m-0 whitespace-pre-wrap">{m.content}</p>
                    {m.referenced_garments &&
                      m.referenced_garments.length > 0 && (
                        <div className="mt-2.5 pt-2.5 border-t border-[var(--border)] flex flex-wrap gap-1.5">
                          {m.referenced_garments.map((g) => (
                            <span
                              key={g.id}
                              className="text-xs px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-[var(--ink)]"
                            >
                              {g.name}
                              {g.laundry_status
                                ? ` · ${
                                    g.laundry_status === 'needs_wash'
                                      ? 'Needs wash'
                                      : 'Clean'
                                  }`
                                : ''}
                            </span>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              ))}

              {pendingUserText && (
                <div className="flex flex-col items-end">
                  <div className="max-w-[88%] px-4 py-3 rounded-2xl text-sm leading-relaxed bg-[var(--ink)] text-white opacity-85">
                    <p className="m-0 whitespace-pre-wrap">{pendingUserText}</p>
                  </div>
                </div>
              )}

              {sending && (
                <p className="text-xs text-muted m-0">
                  {activeValet.microcopy.chat_loading ?? 'Thinking...'}
                </p>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <form
              onSubmit={handleSend}
              className="p-3.5 border-t border-[var(--border)] bg-white flex gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Ask ${activeValet.name}...`}
                className="tansu-input flex-1 px-3.5 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="tansu-btn tansu-btn-primary px-4 py-2 text-sm"
                aria-label="Send"
              >
                <Send size={15} />
              </button>
            </form>
          </div>
        )}

        {tab === 'chat' && view === 'history' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Manager Header */}
            <div className="px-4 py-2 border-b border-[var(--border)] bg-white/80 flex items-center justify-between gap-2 min-h-[44px]">
              <button
                type="button"
                onClick={() => {
                  setView('conversation');
                  setEditingSessionId(null);
                  setConfirmDeleteId(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink)] hover:opacity-75 cursor-pointer"
              >
                <ChevronLeft size={15} />
                <span>Back to chat</span>
              </button>

              <span className="text-xs font-semibold text-muted">
                Conversations
              </span>

              <button
                type="button"
                onClick={handleStartNewChat}
                className="text-xs px-2.5 py-1 rounded-full border border-[var(--border-strong)] bg-white inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[var(--surface)]"
              >
                <Plus size={12} /> New
              </button>
            </div>

            {/* Search & Valet Scope Filters */}
            {(sessions.length >= 3 || hasOtherValetSessions) && (
              <div className="px-4 py-2.5 border-b border-[var(--border)] bg-white space-y-2">
                {sessions.length >= 3 && (
                  <div className="relative">
                    <Search
                      size={13}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search conversations..."
                      className="tansu-input pl-8 pr-8 py-1.5 text-xs"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-[var(--ink)] cursor-pointer"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                )}

                {hasOtherValetSessions && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHistoryScope('valet')}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        historyScope === 'valet'
                          ? 'bg-[var(--ink)] text-white'
                          : 'bg-[var(--surface)] text-muted hover:text-[var(--ink)]'
                      }`}
                    >
                      {activeValet.name} ({valetSessions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryScope('all')}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        historyScope === 'all'
                          ? 'bg-[var(--ink)] text-white'
                          : 'bg-[var(--surface)] text-muted hover:text-[var(--ink)]'
                      }`}
                    >
                      All valets ({sessions.length})
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Conversation List */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
              {sessionsLoading && sessions.length === 0 ? (
                <p className="text-xs text-muted p-2 m-0">
                  Loading conversations...
                </p>
              ) : filteredHistorySessions.length === 0 ? (
                <div className="tansu-card p-5 text-center space-y-2.5">
                  <p className="text-sm font-medium text-[var(--ink)] m-0">
                    {searchQuery.trim()
                      ? 'No conversations match your search.'
                      : `No saved chats with ${activeValet.name} yet.`}
                  </p>
                  <p className="text-xs text-muted m-0">
                    {searchQuery.trim()
                      ? 'Try a different keyword or clear the filter.'
                      : 'Start a conversation and it will appear here with a topic title.'}
                  </p>
                  <div className="pt-1 flex justify-center gap-2">
                    {searchQuery.trim() ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="tansu-btn tansu-btn-secondary px-3.5 py-1.5 text-xs"
                      >
                        Clear search
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartNewChat}
                        className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs"
                      >
                        <Plus size={13} /> New chat
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                filteredHistorySessions.map((s) => {
                  const isActive = activeSession?.id === s.id;
                  const isEditing = editingSessionId === s.id;
                  const isConfirmingDelete = confirmDeleteId === s.id;
                  const rowValet = valetById.get(s.valet_id);
                  const msgCount = s.message_count ?? 0;

                  return (
                    <div
                      key={s.id}
                      onClick={() => {
                        if (!isEditing) void handleSelectSession(s);
                      }}
                      className={`p-3 rounded-xl border transition-colors ${
                        isEditing ? '' : 'cursor-pointer'
                      } ${
                        isActive
                          ? 'bg-white border-[var(--accent)] shadow-xs'
                          : 'bg-white/90 border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <form
                              onSubmit={(e) => void handleSaveRename(e)}
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-1.5"
                            >
                              <input
                                type="text"
                                value={editingTitle}
                                onChange={(e) =>
                                  setEditingTitle(e.target.value)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    handleCancelRename();
                                  }
                                }}
                                maxLength={120}
                                autoFocus
                                aria-label="Conversation title"
                                className="tansu-input flex-1 px-2.5 py-1 text-xs"
                              />
                              <button
                                type="submit"
                                disabled={savingTitle || !editingTitle.trim()}
                                className="tansu-btn tansu-btn-primary p-1.5"
                                aria-label="Save title"
                              >
                                <Check size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={handleCancelRename}
                                className="tansu-btn tansu-btn-secondary p-1.5"
                                aria-label="Cancel rename"
                              >
                                <X size={13} />
                              </button>
                            </form>
                          ) : (
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isActive && (
                                <span
                                  className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0"
                                  title="Current conversation"
                                />
                              )}
                              <span className="text-sm font-medium text-[var(--ink)] truncate">
                                {s.title}
                              </span>
                            </div>
                          )}

                          {!isEditing && (
                            <p
                              className={`text-xs m-0 mt-1 truncate ${
                                s.last_message_preview
                                  ? 'text-muted'
                                  : 'text-muted italic'
                              }`}
                            >
                              {s.last_message_preview ?? 'No messages yet'}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-muted">
                            <span>{formatRelativeTime(s.updated_at)}</span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {msgCount}{' '}
                              {msgCount === 1 ? 'message' : 'messages'}
                            </span>
                            {(historyScope === 'all' ||
                              s.valet_id !== activeValet.id) &&
                              rowValet && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 text-[var(--ink)]">
                                    <span
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{
                                        backgroundColor: rowValet.theme.accent,
                                      }}
                                    />
                                    {rowValet.name}
                                  </span>
                                </>
                              )}
                          </div>
                        </div>

                        {!isEditing && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 shrink-0"
                          >
                            {isConfirmingDelete ? (
                              <div className="flex items-center gap-1 bg-[var(--bg)] border border-[var(--border-strong)] rounded-full px-1.5 py-0.5">
                                <button
                                  type="button"
                                  disabled={deletingId === s.id}
                                  onClick={(e) =>
                                    void handleConfirmDelete(s.id, e)
                                  }
                                  className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer disabled:opacity-50"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteId(null);
                                  }}
                                  className="text-[11px] px-2 py-0.5 rounded-full text-muted hover:text-[var(--ink)] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => handleBeginRename(s, e)}
                                  className="p-1.5 rounded-full text-muted hover:text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer transition-colors"
                                  aria-label={`Rename ${s.title}`}
                                  title="Rename"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingSessionId(null);
                                    setConfirmDeleteId(s.id);
                                  }}
                                  className="p-1.5 rounded-full text-muted hover:text-[var(--accent)] hover:bg-[var(--surface)] cursor-pointer transition-colors"
                                  aria-label={`Delete ${s.title}`}
                                  title="Delete"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'packing' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <p className="text-xs text-muted m-0">
              {activeValet.microcopy.packing_intro}
            </p>

            <form
              onSubmit={handlePackingSubmit}
              className="tansu-card p-4 space-y-3"
            >
              <div className="relative">
                <label className="block text-xs font-medium text-muted mb-1">
                  Destination city
                </label>
                <input
                  type="text"
                  required
                  value={destination}
                  onChange={(e) => void handleSearchDestination(e.target.value)}
                  placeholder="e.g. Kyoto, Japan"
                  className="tansu-input px-3.5 py-2 text-sm"
                />
                {destMatches.length > 0 && (
                  <div className="absolute z-10 left-0 right-0 mt-1 rounded-xl border border-[var(--border)] bg-white shadow-lg overflow-hidden">
                    {destMatches.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => {
                          setDestination(loc.label);
                          setSelectedCoords({
                            lat: loc.latitude,
                            lon: loc.longitude,
                          });
                          setDestMatches([]);
                        }}
                        className="w-full text-left px-3.5 py-2 text-xs hover:bg-[var(--surface)] border-b last:border-b-0 border-[var(--border)] cursor-pointer"
                      >
                        {loc.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Trip days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={21}
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                    className="tansu-input px-3.5 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Occasion / pace
                  </label>
                  <input
                    type="text"
                    value={tripOccasion}
                    onChange={(e) => setTripOccasion(e.target.value)}
                    className="tansu-input px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={packingBusy}
                className="tansu-btn tansu-btn-primary w-full py-2.5 text-xs"
              >
                {packingBusy ? activeValet.microcopy.loading : 'Build capsule list'}
              </button>
            </form>

            {packingResult && (
              <div className="space-y-4">
                <ValetAvatarPanel
                  valet={activeValet}
                  state={packingResult.avatar_state}
                  briefing={packingResult.briefing}
                  tag={`${packingResult.days}d capsule`}
                  compact
                >
                  <p className="text-xs text-muted mt-2 mb-0">
                    {packingResult.weather_summary}
                  </p>
                </ValetAvatarPanel>

                <div>
                  <h4 className="text-xs font-semibold text-muted mb-2 tabular-nums">
                    Checklist ({checkedIds.size}/
                    {packingResult.packing_items.length} packed)
                  </h4>
                  <div className="space-y-2">
                    {packingResult.packing_items.map(({ garment, reason }) => {
                      const packed = checkedIds.has(garment.id);
                      return (
                        <button
                          key={garment.id}
                          type="button"
                          onClick={() => togglePacked(garment.id)}
                          className={`w-full text-left p-3 rounded-xl border border-[var(--border)] flex items-start gap-3 cursor-pointer transition-opacity ${
                            packed ? 'bg-[var(--surface)] opacity-65' : 'bg-white'
                          }`}
                        >
                          {packed ? (
                            <CheckSquare size={16} className="mt-0.5 shrink-0" />
                          ) : (
                            <Square size={16} className="mt-0.5 shrink-0 text-muted" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-sm font-medium ${
                                  packed ? 'line-through' : ''
                                }`}
                              >
                                {garment.name}
                              </span>
                              <span className="text-xs text-muted capitalize">
                                {garment.category}
                              </span>
                            </div>
                            <p className="text-xs text-muted m-0 mt-0.5">
                              {reason}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {packingResult.day_plans.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted mb-2">
                      Day combinations
                    </h4>
                    <div className="space-y-2">
                      {packingResult.day_plans.map((dp) => (
                        <div
                          key={dp.day}
                          className="p-3 rounded-xl border border-[var(--border)] bg-white text-xs"
                        >
                          <span className="font-semibold">{dp.label}:</span>{' '}
                          <span className="text-muted">{dp.notes}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'purchase' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <p className="text-xs text-muted m-0">
              {activeValet.microcopy.purchase_intro}
            </p>

            <form
              onSubmit={handlePurchaseSubmit}
              className="tansu-card p-4 space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Piece you’re considering *
                </label>
                <input
                  type="text"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="e.g. Olive Canvas Work Jacket"
                  className="tansu-input px-3.5 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Category
                  </label>
                  <select
                    value={itemCategory}
                    onChange={(e) =>
                      setItemCategory(e.target.value as GarmentCategory)
                    }
                    className="tansu-input px-3 py-2 text-sm"
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Silhouette
                  </label>
                  <select
                    value={itemSilhouette}
                    onChange={(e) =>
                      setItemSilhouette(e.target.value as GarmentSilhouette)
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
                    Fabric
                  </label>
                  <input
                    type="text"
                    value={itemFabric}
                    onChange={(e) => setItemFabric(e.target.value)}
                    placeholder="e.g. 12oz duck canvas"
                    className="tansu-input px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Color
                  </label>
                  <input
                    type="text"
                    value={itemColor}
                    onChange={(e) => setItemColor(e.target.value)}
                    placeholder="e.g. olive"
                    className="tansu-input px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Why you want it (optional)
                </label>
                <input
                  type="text"
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                  placeholder="e.g. Need a rain-safe outer layer"
                  className="tansu-input px-3.5 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={purchaseBusy}
                className="tansu-btn tansu-btn-primary w-full py-2.5 text-xs"
              >
                {purchaseBusy
                  ? activeValet.microcopy.loading
                  : 'Check against my closet'}
              </button>
            </form>

            {purchaseResult && (
              <div className="space-y-3">
                <ValetAvatarPanel
                  valet={activeValet}
                  state={purchaseResult.avatar_state}
                  briefing={purchaseResult.reasoning}
                  tag={VERDICT_LABELS[purchaseResult.verdict]}
                  compact
                >
                  <p className="font-semibold text-sm mt-2 mb-0">
                    {purchaseResult.headline}
                  </p>
                </ValetAvatarPanel>

                {purchaseResult.similar_garments.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted mb-2">
                      Already in your closet
                    </h4>
                    <div className="space-y-2">
                      {purchaseResult.similar_garments.map((g) => (
                        <div
                          key={g.id}
                          className="p-3 rounded-xl border border-[var(--border)] bg-white flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-sm font-medium m-0">{g.name}</p>
                            <p className="text-xs text-muted m-0 capitalize">
                              {g.silhouette} · {g.fabric} ·{' '}
                              {g.colors.join(', ') || 'neutral'}
                            </p>
                          </div>
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-[var(--surface)] tabular-nums">
                            {g.wear_count} wears
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
