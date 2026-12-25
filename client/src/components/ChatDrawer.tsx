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
  Shirt,
  Sparkles,
  Droplets,
  AlertCircle,
  Loader2,
  RefreshCw,
  Wind,
  Link2,
  ExternalLink,
  FileText,
  Share2,
} from 'lucide-react';
import {
  GARMENT_SILHOUETTES,
  MAX_CHAT_ATTACHED_GARMENTS,
  MAX_CHAT_PRODUCT_URLS,
  DEFAULT_AI_EXCLUDED_CATEGORIES,
  buildContextualChatPrompts,
  extractUrlsFromText,
  getActiveCategories,
  isActiveOccasion,
  type BackupImage,
  type ChatLinkedProduct,
  type ChatMessage,
  type ChatOutfitContext,
  type ChatProgressEvent,
  type ChatReplyMeta,
  type ChatSession,
  type Garment,
  type GarmentCategory,
  type GarmentSilhouette,
  type GeocodingResult,
  type LlmModelMode,
  type PackingResponse,
  type PurchaseCheckResponse,
} from '@tansu/shared';
import { ApiError, ChatStreamError, api } from '../api/client';
import { useValet } from '../context/ValetContext';
import { capitalize, swatchHex } from '../utils/garmentDisplay';
import { useVisualViewport } from '../hooks/useVisualViewport';
import {
  COMPACT_VIEWPORT_HEIGHT,
  VERY_SHORT_VIEWPORT_HEIGHT,
} from '../utils/visualViewport';
import type { ShareableOutfit } from '../utils/outfitShareImage';
import { AiRequestInspector } from './AiRequestInspector';
import { ChatGarmentPicker } from './ChatGarmentPicker';
import { GarmentFormModal } from './GarmentFormModal';
import { LlmModelToggle } from './LlmModelToggle';
import { MarkdownMessage } from './MarkdownMessage';
import { OutfitShareModal } from './OutfitShareModal';
import { ValetAvatarPanel } from './ValetAvatarPanel';
import { ValetPortrait } from './ValetPortrait';

type DrawerTab = 'chat' | 'packing' | 'purchase';
type ChatView = 'conversation' | 'history';
type HistoryScope = 'valet' | 'all';
type PickerMode = 'composer' | 'session_focus' | null;

interface FailedTurnState {
  sessionId: string | null;
  text: string;
  attachedGarments: Garment[];
  ignoredUrls?: string[];
  linkHostnames?: string[];
  userMessageId?: string;
  error: string;
  detail?: string;
  stage?: string;
  elapsedSec?: number;
  hadPhotos: boolean;
  isProxyTimeout?: boolean;
}

const VERDICT_LABELS: Record<PurchaseCheckResponse['verdict'], string> = {
  PASS_DUPLICATE: 'Skip — duplicate',
  CONSIDER: 'Consider carefully',
  GENUINE_GAP: 'Genuine gap',
};

function getUrlDisplayHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '') || 'link';
  } catch {
    return 'link';
  }
}

function formatProductPrice(
  price: number | null | undefined,
  currency?: string | null
): string | null {
  if (price === null || price === undefined || !Number.isFinite(price)) {
    return null;
  }
  const code = currency?.trim().toUpperCase();
  if (code && /^[A-Z]{3}$/.test(code)) {
    const isWhole = code === 'JPY' || Number.isInteger(price);
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: code,
        minimumFractionDigits: isWhole ? 0 : 2,
        maximumFractionDigits: code === 'JPY' ? 0 : 2,
      }).format(price);
    } catch {
      // Fallback below
    }
  }
  const formattedNum = Number.isInteger(price)
    ? String(price)
    : price.toFixed(2);
  return code ? `${code} ${formattedNum}` : formattedNum;
}

function renderUserMessageContent(content: string): React.ReactNode {
  const urls = extractUrlsFromText(content, 20);
  if (urls.length === 0) {
    return content;
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (let idx = 0; idx < urls.length; idx++) {
    const url = urls[idx]!;
    const foundAt = content.indexOf(url, cursor);
    if (foundAt === -1) continue;
    if (foundAt > cursor) {
      nodes.push(content.slice(cursor, foundAt));
    }
    nodes.push(
      <a
        key={`url-${idx}-${foundAt}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 break-all text-white hover:opacity-85"
      >
        {url}
      </a>
    );
    cursor = foundAt + url.length;
  }
  if (cursor < content.length) {
    nodes.push(content.slice(cursor));
  }
  return nodes;
}

function deriveLocalTitle(
  text: string,
  maxLength = 48,
  focusedGarmentNames?: string[],
  outfitTitle?: string
): string {
  const urlMatch = /https?:\/\/([^\s/<>?#]+)/i.exec(text);
  const strippedRaw = urlMatch
    ? text
        .replace(/https?:\/\/[^\s<>]+/gi, ' ')
        .replace(/\s+([,.;:!?])/g, '$1')
        .replace(/[:\-–—]+\s*$/, '')
    : text;
  const cleaned = strippedRaw.replace(/\s+/g, ' ').trim();
  const names = (focusedGarmentNames ?? [])
    .map((n) => n.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const cleanedOutfitTitle = outfitTitle
    ? outfitTitle.replace(/\s+/g, ' ').trim()
    : '';

  if (cleanedOutfitTitle) {
    const lower = cleaned.toLowerCase();
    const mentionsOutfit = lower.includes(cleanedOutfitTitle.toLowerCase());
    if (
      !mentionsOutfit &&
      (!cleaned ||
        cleaned.length <= 72 ||
        /\b(this|these|outfit|look|warm|swap|pick|rain|wind|layer)\b/i.test(
          cleaned
        ))
    ) {
      if (cleanedOutfitTitle.length <= maxLength) return cleanedOutfitTitle;
      const sliced = cleanedOutfitTitle.slice(0, maxLength);
      const lastSpace = sliced.lastIndexOf(' ');
      const base = lastSpace >= 20 ? sliced.slice(0, lastSpace) : sliced;
      return `${base.trimEnd()}…`;
    }
  }

  if (names.length > 0) {
    const lower = cleaned.toLowerCase();
    const mentionsFirst = lower.includes(names[0]!.toLowerCase());
    if (
      !mentionsFirst &&
      (!cleaned ||
        cleaned.length <= 64 ||
        /\b(this|these|it|them)\b/i.test(cleaned))
    ) {
      const focusedTitle =
        names.length === 1
          ? `Styling ${names[0]!}`
          : names.length === 2
          ? `${names[0]!} + ${names[1]!}`
          : `${names[0]!}, ${names[1]!} + ${names.length - 2} more`;
      if (focusedTitle.length <= maxLength) return focusedTitle;
      const sliced = focusedTitle.slice(0, maxLength);
      const lastSpace = sliced.lastIndexOf(' ');
      const base = lastSpace >= 20 ? sliced.slice(0, lastSpace) : sliced;
      return `${base.trimEnd()}…`;
    }
  }

  if (!cleaned) {
    if (urlMatch?.[1]) {
      const host = urlMatch[1].replace(/^www\./i, '');
      const fallback = `Product from ${host}`;
      if (fallback.length <= maxLength) return fallback;
      return `${fallback.slice(0, maxLength - 1).trimEnd()}…`;
    }
    return 'New chat';
  }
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

function sameGarmentIdList(a: readonly Garment[], b: readonly Garment[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.id !== b[i]?.id) return false;
  }
  return true;
}

export function ChatDrawer() {
  const {
    chatOpen,
    setChatOpen,
    chatLaunchIntent,
    consumeChatLaunchIntent,
    activeValet,
    settings,
    valets,
    callInValet,
    callInModalOpen,
    setCallInModalOpen,
    portraitLightbox,
    showToast,
    refreshCareBadge,
    notifyWardrobeChanged,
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
  const [pendingLinkHosts, setPendingLinkHosts] = useState<string[]>([]);
  const [ignoredComposerUrls, setIgnoredComposerUrls] = useState<string[]>([]);
  const [progressStatus, setProgressStatus] =
    useState<ChatProgressEvent | null>(null);
  const [progressLog, setProgressLog] = useState<ChatProgressEvent[]>([]);
  const [sendStartedAt, setSendStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [failedTurn, setFailedTurn] = useState<FailedTurnState | null>(null);
  const [checkingReply, setCheckingReply] = useState(false);
  const [replyMetaById, setReplyMetaById] = useState<
    Record<string, ChatReplyMeta>
  >({});

  // Garment attachment, product-link modal & outfit state
  const [pendingAttachedGarments, setPendingAttachedGarments] = useState<
    Garment[]
  >([]);
  const [pendingOutfitContext, setPendingOutfitContext] =
    useState<ChatOutfitContext | null>(null);
  const [pendingAttachedForBubble, setPendingAttachedForBubble] = useState<
    Garment[]
  >([]);
  const [pickerMode, setPickerMode] = useState<PickerMode>(null);
  const [sessionFocusDraft, setSessionFocusDraft] = useState<Garment[]>([]);
  const [cachedWardrobeGarments, setCachedWardrobeGarments] = useState<
    Garment[] | null
  >(null);
  const [updatingFocus, setUpdatingFocus] = useState(false);
  const [importModalUrl, setImportModalUrl] = useState<string | null>(null);
  const [shareOutfit, setShareOutfit] = useState<ShareableOutfit | null>(null);

  const detectedComposerUrls = useMemo(
    () => extractUrlsFromText(input, 10),
    [input]
  );
  const activeComposerUrls = useMemo(
    () =>
      detectedComposerUrls
        .filter((u) => !ignoredComposerUrls.includes(u))
        .slice(0, MAX_CHAT_PRODUCT_URLS),
    [detectedComposerUrls, ignoredComposerUrls]
  );
  const skippedComposerUrls = useMemo(
    () => detectedComposerUrls.filter((u) => ignoredComposerUrls.includes(u)),
    [detectedComposerUrls, ignoredComposerUrls]
  );

  useEffect(() => {
    setIgnoredComposerUrls((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.filter((u) => detectedComposerUrls.includes(u));
      return next.length === prev.length ? prev : next;
    });
  }, [detectedComposerUrls]);

  // Conversation management state
  const [searchQuery, setSearchQuery] = useState('');
  const [historyScope, setHistoryScope] = useState<HistoryScope>('valet');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const viewportBox = useVisualViewport(chatOpen);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const wasNearBottomRef = useRef(true);
  const prevViewportHeightRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Refs for coordinating launch intents and valet switching cleanly
  const handledIntentIdRef = useRef<number>(0);
  const suppressAutoSelectRef = useRef(false);
  const activeSessionRef = useRef<ChatSession | null>(null);
  const messagesLenRef = useRef(0);
  const pendingAttachedRef = useRef<Garment[]>([]);
  activeSessionRef.current = activeSession;
  messagesLenRef.current = messages.length;
  pendingAttachedRef.current = pendingAttachedGarments;

  useEffect(() => {
    if (!sending || sendStartedAt === null) {
      setElapsedSec(0);
      return;
    }
    const updateElapsed = () => {
      setElapsedSec(
        Math.max(0, Math.floor((Date.now() - sendStartedAt) / 1000))
      );
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [sending, sendStartedAt]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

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
  const [purchaseUrl, setPurchaseUrl] = useState('');
  const [purchaseRawText, setPurchaseRawText] = useState('');
  const [purchaseRawTextOpen, setPurchaseRawTextOpen] = useState(false);
  const [purchaseImporting, setPurchaseImporting] = useState(false);
  const [purchaseImportError, setPurchaseImportError] = useState<string | null>(
    null
  );
  const [purchaseImportNotice, setPurchaseImportNotice] = useState<
    string | null
  >(null);
  const [purchaseBrand, setPurchaseBrand] = useState('');
  const [purchasePrice, setPurchasePrice] = useState<number | null>(null);
  const [purchaseCurrency, setPurchaseCurrency] = useState('');
  const [purchaseDescription, setPurchaseDescription] = useState('');
  const [purchaseStoreUrl, setPurchaseStoreUrl] = useState<string | null>(null);
  const [purchaseImage, setPurchaseImage] = useState<BackupImage | null>(null);
  const [purchaseImagePreview, setPurchaseImagePreview] = useState<
    string | null
  >(null);
  const [purchaseResult, setPurchaseResult] =
    useState<PurchaseCheckResponse | null>(null);
  const [purchaseBusy, setPurchaseBusy] = useState(false);

  // Per-surface LLM model mode state (synced with default & session)
  const defaultLlmMode = settings?.llm_default_mode ?? 'default';
  const defaultLlmModeRef = useRef<LlmModelMode>(defaultLlmMode);
  defaultLlmModeRef.current = defaultLlmMode;
  const [chatLlmMode, setChatLlmMode] = useState<LlmModelMode>(defaultLlmMode);
  const [packingLlmMode, setPackingLlmMode] =
    useState<LlmModelMode>(defaultLlmMode);
  const [purchaseLlmMode, setPurchaseLlmMode] =
    useState<LlmModelMode>(defaultLlmMode);

  useEffect(() => {
    setPackingLlmMode(defaultLlmMode);
    setPurchaseLlmMode(defaultLlmMode);
    if (!activeSessionRef.current?.llm_mode) {
      setChatLlmMode(defaultLlmMode);
    }
  }, [defaultLlmMode]);

  // Handle explicit garment-launch intents (from Wardrobe cards/rows/modal/bulk bar)
  useEffect(() => {
    if (!chatOpen || !chatLaunchIntent) return;
    if (chatLaunchIntent.id === handledIntentIdRef.current) return;

    handledIntentIdRef.current = chatLaunchIntent.id;
    suppressAutoSelectRef.current = true;
    setTab('chat');
    setView('conversation');
    setActiveSession(null);
    setChatLlmMode(defaultLlmModeRef.current);
    setMessages([]);
    setPendingUserText(null);
    setPendingLinkHosts([]);
    setIgnoredComposerUrls([]);
    setPendingAttachedForBubble([]);
    setFailedTurn(null);
    setPendingAttachedGarments(chatLaunchIntent.garments);
    setPendingOutfitContext(chatLaunchIntent.outfitContext ?? null);
    setInput(chatLaunchIntent.initialPrompt ?? '');
    setPickerMode(null);
    setEditingSessionId(null);
    setConfirmDeleteId(null);
    consumeChatLaunchIntent(chatLaunchIntent.id);
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  }, [chatOpen, chatLaunchIntent, consumeChatLaunchIntent]);

  // Load sessions & auto-select latest thread when opening normally or switching valets
  useEffect(() => {
    if (!chatOpen) {
      setPickerMode(null);
      setCachedWardrobeGarments(null);
      setPendingAttachedGarments([]);
      setPendingOutfitContext(null);
      setPendingAttachedForBubble([]);
      setPendingLinkHosts([]);
      setIgnoredComposerUrls([]);
      suppressAutoSelectRef.current = false;
      return;
    }
    if (!activeValet) return;

    let cancelled = false;
    const launchedWithIntent = suppressAutoSelectRef.current;
    suppressAutoSelectRef.current = false;

    const preserveUnsentDraft = Boolean(
      !activeSessionRef.current &&
        messagesLenRef.current === 0 &&
        pendingAttachedRef.current.length > 0
    );

    if (!launchedWithIntent && !preserveUnsentDraft) {
      setPendingAttachedGarments([]);
      setPendingOutfitContext(null);
      setPendingAttachedForBubble([]);
      setPendingLinkHosts([]);
      setIgnoredComposerUrls([]);
      setFailedTurn(null);
    }

    setView('conversation');
    setPickerMode(null);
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

        if (launchedWithIntent || preserveUnsentDraft) {
          return;
        }

        const forValet = res.sessions.filter(
          (s) => s.valet_id === activeValet.id
        );
        if (forValet[0]) {
          setActiveSession(forValet[0]);
          setChatLlmMode(forValet[0].llm_mode ?? defaultLlmModeRef.current);
          setMessagesLoading(true);
          try {
            const msgRes = await api.getChatMessages(forValet[0].id);
            if (!cancelled) {
              setMessages(msgRes.messages);
              setActiveSession(msgRes.session);
              setChatLlmMode(
                msgRes.session.llm_mode ?? defaultLlmModeRef.current
              );
            }
          } finally {
            if (!cancelled) setMessagesLoading(false);
          }
        } else {
          setActiveSession(null);
          setChatLlmMode(defaultLlmModeRef.current);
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

  // Escape key closes piece picker first, then delete confirm, then drawer
  useEffect(() => {
    if (
      !chatOpen ||
      callInModalOpen ||
      portraitLightbox ||
      importModalUrl ||
      shareOutfit
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pickerMode !== null) {
        e.preventDefault();
        setPickerMode(null);
        return;
      }
      if (editingSessionId !== null) return;
      if (confirmDeleteId !== null) {
        e.preventDefault();
        setConfirmDeleteId(null);
        return;
      }
      e.preventDefault();
      setChatOpen(false);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    if (chatOpen) {
      wasNearBottomRef.current = true;
    }
  }, [chatOpen, activeSession?.id]);

  useEffect(() => {
    if (!chatOpen || tab !== 'chat' || view !== 'conversation') return;
    const hasContent =
      messages.length > 0 ||
      Boolean(pendingUserText) ||
      sending ||
      Boolean(failedTurn);
    if (!hasContent) return;
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [
    chatOpen,
    tab,
    view,
    messages.length,
    pendingUserText,
    sending,
    progressStatus,
    progressLog.length,
    failedTurn,
  ]);

  useEffect(() => {
    const currentHeight = viewportBox?.height ?? null;
    const prevHeight = prevViewportHeightRef.current;
    prevViewportHeightRef.current = currentHeight;

    if (
      currentHeight === null ||
      prevHeight === null ||
      currentHeight >= prevHeight
    ) {
      return;
    }
    if (!chatOpen || tab !== 'chat' || view !== 'conversation') return;
    const hasContent =
      messages.length > 0 ||
      Boolean(pendingUserText) ||
      sending ||
      Boolean(failedTurn);
    if (!hasContent || !wasNearBottomRef.current) return;
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [
    viewportBox?.height,
    chatOpen,
    tab,
    view,
    messages.length,
    pendingUserText,
    sending,
    failedTurn,
  ]);

  useEffect(() => {
    if (!chatOpen) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    const prevBodyPaddingRight = body.style.paddingRight;

    const scrollbarWidth = window.innerWidth - html.clientWidth;
    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
      body.style.paddingRight = prevBodyPaddingRight;
    };
  }, [chatOpen]);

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

  const starterPrompts = useMemo(() => {
    if (pendingOutfitContext) {
      return buildContextualChatPrompts(
        pendingAttachedGarments,
        pendingOutfitContext
      );
    }
    if (
      pendingAttachedGarments.length === 0 &&
      activeValet?.microcopy.chat_starters &&
      activeValet.microcopy.chat_starters.length > 0
    ) {
      return activeValet.microcopy.chat_starters;
    }
    return buildContextualChatPrompts(pendingAttachedGarments);
  }, [pendingAttachedGarments, pendingOutfitContext, activeValet]);

  if (!chatOpen || !activeValet) return null;

  const isCompactHeight =
    viewportBox !== null && viewportBox.height < COMPACT_VIEWPORT_HEIGHT;
  const isVeryShortHeight =
    viewportBox !== null && viewportBox.height < VERY_SHORT_VIEWPORT_HEIGHT;

  const isBlankDraft =
    !activeSession &&
    messages.length === 0 &&
    pendingAttachedGarments.length === 0;
  const sessionValet = activeSession
    ? valetById.get(activeSession.valet_id)
    : undefined;
  const isDifferentSessionValet = Boolean(
    activeSession && activeSession.valet_id !== activeValet.id
  );

  const handleUpdateSessionFocus = async (nextGarments: Garment[]) => {
    if (!activeSession || updatingFocus) return;
    const currentFocus = activeSession.focus_garments ?? [];
    if (sameGarmentIdList(currentFocus, nextGarments)) return;

    setUpdatingFocus(true);
    try {
      const res = await api.updateChatSession(activeSession.id, {
        focus_garment_ids: nextGarments.map((g) => g.id),
      });
      setActiveSession(res.session);
      setSessions((prev) =>
        prev.map((s) => (s.id === res.session.id ? res.session : s))
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setUpdatingFocus(false);
    }
  };

  async function commitSessionFocusDraft() {
    setPickerMode(null);
    await handleUpdateSessionFocus(sessionFocusDraft);
  }

  const handleChangeChatLlmMode = (nextMode: LlmModelMode) => {
    setChatLlmMode(nextMode);
    if (!activeSession) return;
    const sessionId = activeSession.id;
    setActiveSession((prev) =>
      prev && prev.id === sessionId ? { ...prev, llm_mode: nextMode } : prev
    );
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, llm_mode: nextMode } : s))
    );
    void api
      .updateChatSession(sessionId, { llm_mode: nextMode })
      .then(({ session }) => {
        setActiveSession((prev) => (prev?.id === session.id ? session : prev));
        setSessions((prev) =>
          prev.map((s) => (s.id === session.id ? session : s))
        );
      })
      .catch(() => {
        // Keep local toggle selection; next chat turn will send chatLlmMode
      });
  };

  const handleStartNewChat = () => {
    wasNearBottomRef.current = true;
    setActiveSession(null);
    setChatLlmMode(settings?.llm_default_mode ?? 'default');
    setMessages([]);
    setPendingUserText(null);
    setPendingLinkHosts([]);
    setIgnoredComposerUrls([]);
    setPendingAttachedGarments([]);
    setPendingOutfitContext(null);
    setPendingAttachedForBubble([]);
    setFailedTurn(null);
    setPickerMode(null);
    setView('conversation');
    setEditingSessionId(null);
    setConfirmDeleteId(null);
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  };

  const handleSelectSession = async (s: ChatSession) => {
    setActiveSession(s);
    setChatLlmMode(s.llm_mode ?? settings?.llm_default_mode ?? 'default');
    setPendingAttachedGarments([]);
    setPendingAttachedForBubble([]);
    setPendingLinkHosts([]);
    setIgnoredComposerUrls([]);
    setFailedTurn(null);
    setPickerMode(null);
    setView('conversation');
    setEditingSessionId(null);
    setConfirmDeleteId(null);
    setMessagesLoading(true);
    try {
      const res = await api.getChatMessages(s.id);
      setMessages(res.messages);
      setActiveSession(res.session);
      setChatLlmMode(
        res.session.llm_mode ?? settings?.llm_default_mode ?? 'default'
      );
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

  const handleCancelSend = () => {
    abortControllerRef.current?.abort();
  };

  const handleCheckForLateReply = async (sessionId: string) => {
    if (checkingReply) return;
    setCheckingReply(true);
    try {
      const synced = await api.getChatMessages(sessionId);
      setMessages(synced.messages);
      setActiveSession(synced.session);
      setSessions((prev) => [
        synced.session,
        ...prev.filter((p) => p.id !== synced.session.id),
      ]);

      const msgs = synced.messages;
      const targetUserId = failedTurn?.userMessageId;
      let hasReply = msgs[msgs.length - 1]?.role === 'assistant';
      if (!hasReply && targetUserId) {
        const idx = msgs.findIndex((m) => m.id === targetUserId);
        if (idx !== -1) {
          hasReply = msgs.slice(idx + 1).some((m) => m.role === 'assistant');
        }
      }

      if (hasReply) {
        setFailedTurn(null);
        showToast('Reply recovered from server');
      } else {
        showToast('No reply saved yet — you can retry below.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setCheckingReply(false);
    }
  };

  const executeSend = async (opts: {
    text: string;
    attachedGarments: Garment[];
    ignoredUrls?: string[];
    includePhotos?: boolean;
    reuseUserMessageId?: string;
    targetSessionId?: string | null;
  }) => {
    const text = opts.text.trim();
    if (!text || sending) return;

    const attachedForTurn = opts.attachedGarments;
    const attachedIds = attachedForTurn.map((g) => g.id);
    const effectiveIgnoredUrls = opts.ignoredUrls ?? [];
    const urlsForTurn = extractUrlsFromText(text, 10)
      .filter((u) => !effectiveIgnoredUrls.includes(u))
      .slice(0, MAX_CHAT_PRODUCT_URLS);
    const hostsForTurn = urlsForTurn.map(getUrlDisplayHostname);
    const isReusingUserMessage = Boolean(opts.reuseUserMessageId);
    const existingSess = opts.targetSessionId
      ? sessions.find((s) => s.id === opts.targetSessionId) ??
        (activeSession?.id === opts.targetSessionId ? activeSession : null)
      : activeSession;

    setSending(true);
    setFailedTurn(null);
    const startedAt = Date.now();
    setSendStartedAt(startedAt);
    setProgressLog([]);
    setProgressStatus({
      stage: 'saving',
      message: existingSess
        ? 'Connecting to valet...'
        : 'Creating conversation...',
      elapsed_ms: 0,
    });

    const outfitContextForTurn = existingSess
      ? existingSess.outfit_context ?? null
      : pendingOutfitContext;

    if (!isReusingUserMessage) {
      setPendingUserText(text);
      setPendingLinkHosts(hostsForTurn);
      setPendingAttachedForBubble(attachedForTurn);
      setPendingAttachedGarments([]);
      setPendingOutfitContext(null);
      setIgnoredComposerUrls([]);
      setInput('');
    }

    setPickerMode(null);
    setView('conversation');
    setEditingSessionId(null);
    setConfirmDeleteId(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let sess = existingSess;
    try {
      if (!sess) {
        const created = await api.createChatSession({
          valet_id: activeValet.id,
          mode: 'chat',
          title: deriveLocalTitle(
            text,
            48,
            attachedForTurn.map((g) => g.name),
            outfitContextForTurn?.title
          ),
          ...(attachedIds.length > 0 ? { focus_garment_ids: attachedIds } : {}),
          ...(outfitContextForTurn
            ? { outfit_context: outfitContextForTurn }
            : {}),
          llm_mode: chatLlmMode,
        });
        sess = created.session;
        setActiveSession(sess);
        setSessions((prev) => [sess!, ...prev.filter((p) => p.id !== sess!.id)]);
      }

      const res = await api.sendChatMessageStream(
        sess.id,
        {
          content: text,
          valetId: activeValet.id,
          attachedGarmentIds: attachedIds,
          ignoredUrls: effectiveIgnoredUrls,
          includePhotos: opts.includePhotos,
          reuseUserMessageId: opts.reuseUserMessageId,
          llmMode: chatLlmMode,
        },
        {
          signal: controller.signal,
          onStatus: (ev) => {
            setProgressStatus(ev);
            setProgressLog((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.stage === ev.stage && last.message === ev.message) {
                return prev;
              }
              return [...prev, ev];
            });
          },
        }
      );

      setMessages((prev) => {
        if (isReusingUserMessage) {
          const withoutDupes = prev.filter(
            (m) =>
              m.id !== res.user_message.id && m.id !== res.assistant_message.id
          );
          return [...withoutDupes, res.user_message, res.assistant_message];
        }
        return [...prev, res.user_message, res.assistant_message];
      });

      setReplyMetaById((prev) => ({
        ...prev,
        [res.assistant_message.id]: res.meta,
      }));

      const updatedSession = res.session ?? {
        ...sess,
        updated_at: res.assistant_message.created_at,
        message_count: (sess.message_count ?? 0) + (isReusingUserMessage ? 1 : 2),
        last_message_preview: res.assistant_message.content.slice(0, 120),
      };
      setActiveSession(updatedSession);
      setSessions((prev) => [
        updatedSession,
        ...prev.filter((p) => p.id !== updatedSession.id),
      ]);
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      let syncedMessages: ChatMessage[] | null = null;
      let syncedSession: ChatSession | null = sess;

      if (sess) {
        try {
          const synced = await api.getChatMessages(sess.id);
          syncedMessages = synced.messages;
          syncedSession = synced.session;
          setMessages(synced.messages);
          setActiveSession(synced.session);
          setSessions((prev) =>
            prev.map((p) => (p.id === synced.session.id ? synced.session : p))
          );
        } catch {
          // Ignore sync error
        }
      }

      if (syncedMessages) {
        let userIdx = -1;
        const knownUserId =
          opts.reuseUserMessageId ??
          (err instanceof ChatStreamError ? err.userMessage?.id : undefined);
        if (knownUserId) {
          userIdx = syncedMessages.findIndex((m) => m.id === knownUserId);
        } else {
          for (let i = syncedMessages.length - 1; i >= 0; i -= 1) {
            const candidate = syncedMessages[i];
            if (
              candidate &&
              candidate.role === 'user' &&
              candidate.content.trim() === text
            ) {
              userIdx = i;
              break;
            }
          }
        }

        if (
          userIdx !== -1 &&
          syncedMessages.slice(userIdx + 1).some((m) => m.role === 'assistant')
        ) {
          setFailedTurn(null);
          showToast('Reply finished on the server and was loaded');
          return;
        }
      }

      const lastSynced = syncedMessages?.[syncedMessages.length - 1];
      const persistedUserMsgId =
        (err instanceof ChatStreamError ? err.userMessage?.id : undefined) ??
        opts.reuseUserMessageId ??
        (lastSynced &&
        lastSynced.role === 'user' &&
        lastSynced.content.trim() === text
          ? lastSynced.id
          : undefined);

      const streamErr = err instanceof ChatStreamError ? err : null;
      const computedElapsedSec = streamErr?.elapsedMs
        ? Math.max(1, Math.round(streamErr.elapsedMs / 1000))
        : Math.max(1, Math.round((Date.now() - startedAt) / 1000));

      const hadPhotos =
        streamErr?.usedImages !== undefined
          ? streamErr.usedImages
          : opts.includePhotos !== false &&
            (hostsForTurn.length > 0 ||
              attachedForTurn.some((g) => Boolean(g.thumb_path || g.image_path)) ||
              (syncedSession?.focus_garments ?? []).some((g) =>
                Boolean(g.thumb_path || g.image_path)
              ));

      if (isAbort) {
        showToast('Request cancelled');
        if (!persistedUserMsgId && !isReusingUserMessage) {
          setInput(text);
          setPendingAttachedGarments(attachedForTurn);
          setIgnoredComposerUrls(effectiveIgnoredUrls);
        }
        if (persistedUserMsgId) {
          setFailedTurn({
            sessionId: syncedSession?.id ?? null,
            text,
            attachedGarments: attachedForTurn,
            ignoredUrls: effectiveIgnoredUrls,
            linkHostnames: hostsForTurn,
            userMessageId: persistedUserMsgId,
            error: 'Request cancelled before the valet replied.',
            detail: streamErr?.stage ? `stage=${streamErr.stage}` : undefined,
            stage: streamErr?.stage,
            elapsedSec: computedElapsedSec,
            hadPhotos,
            isProxyTimeout: false,
          });
        }
        return;
      }

      if (!sess && !isReusingUserMessage) {
        setInput(text);
        setPendingAttachedGarments(attachedForTurn);
        setIgnoredComposerUrls(effectiveIgnoredUrls);
      }

      const errMsg =
        err instanceof Error ? err.message : activeValet.microcopy.error;
      const detailParts: string[] = [];
      if (streamErr?.provider && streamErr?.model) {
        detailParts.push(`${streamErr.provider}/${streamErr.model}`);
      } else if (streamErr?.model) {
        detailParts.push(streamErr.model);
      }
      if (streamErr?.stage) {
        detailParts.push(`stage=${streamErr.stage}`);
      }

      setFailedTurn({
        sessionId: syncedSession?.id ?? null,
        text,
        attachedGarments: attachedForTurn,
        ignoredUrls: effectiveIgnoredUrls,
        linkHostnames: hostsForTurn,
        userMessageId: persistedUserMsgId,
        error: errMsg,
        detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
        stage: streamErr?.stage,
        elapsedSec: computedElapsedSec,
        hadPhotos,
        isProxyTimeout: Boolean(streamErr?.isProxyTimeout),
      });
      showToast(errMsg);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setPendingUserText(null);
      setPendingLinkHosts([]);
      setPendingAttachedForBubble([]);
      setProgressStatus(null);
      setProgressLog([]);
      setSendStartedAt(null);
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSend({
      text: input,
      attachedGarments: pendingAttachedGarments,
      ignoredUrls: ignoredComposerUrls,
    });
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
        llm_mode: packingLlmMode,
      });
      setPackingResult(res);
      setCheckedIds(new Set());
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
      setPackingBusy(false);
    }
  };

  const handleClearImportedPurchase = () => {
    setPurchaseUrl('');
    setPurchaseRawText('');
    setPurchaseRawTextOpen(false);
    setPurchaseImportError(null);
    setPurchaseImportNotice(null);
    setPurchaseBrand('');
    setPurchasePrice(null);
    setPurchaseCurrency('');
    setPurchaseDescription('');
    setPurchaseStoreUrl(null);
    setPurchaseImage(null);
    setPurchaseImagePreview(null);
  };

  const handleImportPurchaseUrl = async () => {
    const trimmedUrl = purchaseUrl.trim();
    const trimmedRaw = purchaseRawText.trim();
    if ((!trimmedUrl && !trimmedRaw) || purchaseImporting || purchaseBusy) {
      return;
    }

    setPurchaseImporting(true);
    setPurchaseImportError(null);
    setPurchaseImportNotice(null);
    try {
      const res = await api.importGarmentFromUrl({
        url: trimmedUrl || undefined,
        raw_text: trimmedRaw || undefined,
        llm_mode: purchaseLlmMode,
      });
      const d = res.draft;
      setItemName(d.name);
      if (activeCategories.some((c) => c.id === d.category)) {
        setItemCategory(d.category);
      }
      setItemSilhouette(d.silhouette);
      setItemFabric(d.fabric);
      setItemColor(d.colors.join(', '));
      setPurchaseBrand(d.brand ?? '');
      setPurchasePrice(d.purchase_price ?? null);
      setPurchaseCurrency('');
      setPurchaseDescription(d.description);
      setPurchaseStoreUrl(d.store_url ?? (trimmedUrl || null));
      if (res.image) {
        setPurchaseImage({ mime: res.image.mime, data: res.image.data });
        setPurchaseImagePreview(`data:${res.image.mime};base64,${res.image.data}`);
      } else {
        setPurchaseImage(null);
        setPurchaseImagePreview(null);
      }
      if (res.warnings.length > 0) {
        setPurchaseImportNotice(res.warnings[0] ?? null);
      } else {
        setPurchaseImportNotice(
          res.source === 'llm'
            ? `Autofilled from product page${res.model ? ` (${res.model})` : ''}.`
            : 'Autofilled from page metadata.'
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.canPasteText) {
        setPurchaseRawTextOpen(true);
      }
      setPurchaseImportError(
        err instanceof Error ? err.message : 'Failed to fetch product URL.'
      );
    } finally {
      setPurchaseImporting(false);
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
        brand: purchaseBrand.trim() || undefined,
        price: purchasePrice,
        currency: purchaseCurrency.trim() || undefined,
        store_url: purchaseStoreUrl ?? undefined,
        description: purchaseDescription.trim() || undefined,
        image: purchaseImage,
        llm_mode: purchaseLlmMode,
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
    <>
      <div
        aria-hidden="true"
        className="fixed inset-0 z-50 bg-[var(--bg)] sm:bg-black/35 sm:backdrop-blur-xs"
      />
      <div
        className="fixed left-0 right-0 z-50 flex justify-end overscroll-none"
        style={
          viewportBox
            ? {
                top: `${viewportBox.top}px`,
                height: `${viewportBox.height}px`,
              }
            : { top: 0, bottom: 0 }
        }
      >
        <div className="relative w-full max-w-xl bg-[var(--bg)] sm:border-l border-[var(--border)] h-full min-h-0 flex flex-col overflow-hidden shadow-2xl">
          {/* Drawer Header */}
          <div
            className={`border-b border-[var(--border)] bg-white flex items-center justify-between gap-3 shrink-0 ${
              isCompactHeight ? 'px-4 py-2' : 'px-4 py-3.5'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <ValetPortrait
                valet={activeValet}
                state={portraitState}
                showZoomHint={!isCompactHeight}
                className={
                  isCompactHeight
                    ? 'w-9 h-11 px-0.5 pt-0.5 pb-0'
                    : 'w-12 h-15 px-0.5 pt-0.5 pb-0'
                }
              />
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
                {!isCompactHeight && (
                  <p className="text-xs text-muted truncate m-0 mt-0.5">
                    {activeValet.tagline}
                  </p>
                )}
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
          {!(isVeryShortHeight && tab === 'chat' && view === 'conversation') && (
            <div
              className={`border-b border-[var(--border)] bg-white shrink-0 ${
                isCompactHeight ? 'px-4 py-1.5' : 'px-4 py-2.5'
              }`}
            >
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
          )}

          {/* Tab Content */}
          {tab === 'chat' && view === 'conversation' && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Active Conversation Bar */}
              <div
                className={`border-b border-[var(--border)] bg-white/80 flex items-center justify-between gap-2 shrink-0 ${
                  isCompactHeight ? 'px-4 py-1.5 min-h-[38px]' : 'px-4 py-2 min-h-[44px]'
                }`}
              >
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
                      className="tansu-input flex-1 px-2.5 py-1 text-base sm:text-xs min-w-0"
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
              <div className="px-4 py-1.5 border-b border-[var(--border)] bg-[var(--surface)]/70 flex items-center justify-between gap-2 text-[11px] text-muted shrink-0">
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

            {/* Session Focus Strip */}
            {activeSession &&
              ((activeSession.focus_garments &&
                activeSession.focus_garments.length > 0) ||
                activeSession.outfit_context) && (
                <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--bg)]/70 flex items-center gap-1.5 overflow-x-auto shrink-0">
                  {activeSession.outfit_context && (
                    <span
                      title={[
                        activeSession.outfit_context.occasion,
                        activeSession.outfit_context.date_key,
                        activeSession.outfit_context.weather_summary,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[11px] font-medium text-[var(--ink)] shrink-0 max-w-[190px]"
                    >
                      <Sparkles size={10} className="shrink-0" />
                      <span className="truncate">
                        Look: {activeSession.outfit_context.title}
                      </span>
                    </span>
                  )}
                  <span className="text-[11px] font-medium text-muted shrink-0 mr-0.5">
                    Focused:
                  </span>
                  {(activeSession.focus_garments ?? []).map((g) => {
                    const swatch = g.colors[0]?.trim()
                      ? swatchHex(g.colors[0])
                      : '#EAE8E1';
                    return (
                      <span
                        key={g.id}
                        className="inline-flex items-center gap-1.5 pl-1 pr-1.5 py-0.5 rounded-full bg-white border border-[var(--border)] text-[11px] text-[var(--ink)] shrink-0 max-w-[170px]"
                      >
                        {g.thumb_path || g.image_path ? (
                          <img
                            src={g.thumb_path || g.image_path || ''}
                            alt={g.name}
                            className="w-4 h-4 rounded-full object-cover shrink-0 border border-black/10"
                          />
                        ) : (
                          <span
                            className="w-4 h-4 rounded-full shrink-0 border border-black/10"
                            style={{ backgroundColor: swatch }}
                          />
                        )}
                        <span className="truncate font-medium">{g.name}</span>
                        <button
                          type="button"
                          disabled={updatingFocus}
                          onClick={() =>
                            void handleUpdateSessionFocus(
                              (activeSession.focus_garments ?? []).filter(
                                (item) => item.id !== g.id
                              )
                            )
                          }
                          aria-label={`Remove ${g.name} from focus`}
                          title={`Remove ${g.name}`}
                          className="p-0.5 rounded-full text-muted hover:text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer bg-transparent border-0 disabled:opacity-50"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    );
                  })}
                  <button
                    type="button"
                    disabled={updatingFocus}
                    onClick={() => {
                      setSessionFocusDraft(activeSession.focus_garments ?? []);
                      setPickerMode('session_focus');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-dashed border-[var(--border-strong)] bg-white/80 hover:bg-white text-[11px] font-medium text-muted hover:text-[var(--ink)] cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Plus size={11} /> Add
                  </button>
                </div>
              )}

            {/* Messages */}
            <div
              ref={messagesScrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                wasNearBottomRef.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              }}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-3"
            >
              {messagesLoading && messages.length === 0 ? (
                <p className="text-xs text-muted m-0">Loading conversation...</p>
              ) : (
                messages.length === 0 &&
                !pendingUserText && (
                  <div className="tansu-card p-4 text-sm space-y-3">
                    <div className="space-y-1">
                      <p className="m-0 font-medium text-[var(--ink)]">
                        {pendingOutfitContext
                          ? `Ask ${activeValet.name} about “${pendingOutfitContext.title}”:`
                          : pendingAttachedGarments.length === 1
                          ? `Ask ${activeValet.name} about ${pendingAttachedGarments[0]!.name}:`
                          : pendingAttachedGarments.length > 1
                          ? `Ask ${activeValet.name} about these ${pendingAttachedGarments.length} pieces:`
                          : activeValet.microcopy.chat_greeting ||
                            `Ask ${activeValet.name} anything — outfit ideas, wardrobe gaps, or paste a product link to check:`}
                      </p>
                      {pendingOutfitContext && (
                        <p className="m-0 text-xs text-muted">
                          {[
                            pendingOutfitContext.occasion,
                            pendingOutfitContext.date_key,
                            `${pendingAttachedGarments.length} pieces`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {starterPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => {
                            setInput(prompt);
                            setTimeout(
                              () => inputRef.current?.focus({ preventScroll: true }),
                              0
                            );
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

              {messages.map((m) => {
                const outfit = m.suggested_outfit;
                const outfitGarments = outfit?.garments ?? [];
                const outfitIds = new Set(outfitGarments.map((g) => g.id));
                const extraReferenced = (m.referenced_garments ?? []).filter(
                  (g) => !outfitIds.has(g.id)
                );

                return (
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
                      {m.role === 'user' &&
                        m.attached_garments &&
                        m.attached_garments.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mb-2">
                            {m.attached_garments.map((g) => {
                              const swatch = g.colors[0]?.trim()
                                ? swatchHex(g.colors[0])
                                : '#EAE8E1';
                              return (
                                <span
                                  key={g.id}
                                  className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] text-white max-w-[200px]"
                                >
                                  {g.thumb_path || g.image_path ? (
                                    <img
                                      src={g.thumb_path || g.image_path || ''}
                                      alt={g.name}
                                      className="w-4 h-4 rounded-full object-cover shrink-0"
                                    />
                                  ) : (
                                    <span
                                      className="w-4 h-4 rounded-full shrink-0 border border-white/30"
                                      style={{ backgroundColor: swatch }}
                                    />
                                  )}
                                  <span className="truncate">{g.name}</span>
                                </span>
                              );
                            })}
                          </div>
                        )}

                      {m.role === 'assistant' ? (
                        <MarkdownMessage content={m.content} />
                      ) : (
                        <p className="m-0 whitespace-pre-wrap break-words">
                          {renderUserMessageContent(m.content)}
                        </p>
                      )}

                      {m.role === 'user' &&
                        m.linked_products &&
                        m.linked_products.length > 0 && (
                          <div className="mt-2.5 space-y-2">
                            {m.linked_products.map((p: ChatLinkedProduct) => {
                              const targetUrl = p.final_url || p.url;
                              if (p.status === 'ok') {
                                const priceText = formatProductPrice(
                                  p.price,
                                  p.currency
                                );
                                const subtitleParts = [
                                  p.brand,
                                  priceText,
                                  p.hostname,
                                ].filter(Boolean);
                                return (
                                  <div
                                    key={p.url}
                                    className="rounded-xl bg-white/10 border border-white/15 p-2.5 flex items-center gap-2.5 text-left"
                                  >
                                    {p.image_path ? (
                                      <img
                                        src={p.image_path}
                                        alt={p.title || p.hostname}
                                        className="w-11 h-12 rounded-lg object-cover bg-white/10 border border-white/15 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-11 h-12 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0 text-white/75">
                                        <Link2 size={16} />
                                      </div>
                                    )}
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <p className="text-xs font-medium text-white m-0 truncate">
                                        {p.title || p.hostname}
                                      </p>
                                      {subtitleParts.length > 0 && (
                                        <p className="text-[11px] text-white/75 m-0 truncate">
                                          {subtitleParts.join(' · ')}
                                        </p>
                                      )}
                                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                        <a
                                          href={targetUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-[11px] text-white/85 hover:text-white underline underline-offset-2"
                                        >
                                          <ExternalLink size={10} />
                                          <span>Open</span>
                                        </a>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setImportModalUrl(targetUrl)
                                          }
                                          className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 cursor-pointer"
                                        >
                                          <Plus size={10} />
                                          <span>Add to wardrobe</span>
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div
                                  key={p.url}
                                  className="rounded-xl bg-amber-500/15 border border-amber-300/30 p-2.5 text-left space-y-1.5"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium text-amber-100 m-0 truncate">
                                      Could not read {p.hostname}
                                    </p>
                                    {p.error_message && (
                                      <p className="text-[11px] text-amber-100/85 m-0 leading-snug">
                                        {p.error_message}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInput((prev) =>
                                          prev.trim()
                                            ? prev
                                            : `Details for ${p.hostname}: `
                                        );
                                        setTimeout(
                                          () =>
                                            inputRef.current?.focus({
                                              preventScroll: true,
                                            }),
                                          0
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 cursor-pointer"
                                    >
                                      <FileText size={10} />
                                      <span>Paste details</span>
                                    </button>
                                    <a
                                      href={p.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] text-amber-100/85 hover:text-white underline underline-offset-2"
                                    >
                                      <ExternalLink size={10} />
                                      <span>Open</span>
                                    </a>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                      {m.role === 'assistant' &&
                        outfit &&
                        outfitGarments.length >= 2 && (
                          <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                                  <Sparkles size={11} />
                                  <span className="truncate">
                                    {outfit.occasion} · {outfitGarments.length}{' '}
                                    pieces
                                  </span>
                                </div>
                                <h4 className="text-xs font-semibold text-[var(--ink)] m-0 mt-0.5 truncate">
                                  {outfit.title}
                                </h4>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setShareOutfit({
                                    title: outfit.title,
                                    occasion: outfit.occasion,
                                    ...(outfit.briefing
                                      ? { briefing: outfit.briefing }
                                      : {}),
                                    garments: outfitGarments,
                                    valet: activeValet,
                                    avatarState: m.avatar_state ?? 'default',
                                  })
                                }
                                title={`Share ${outfit.title} as an image`}
                                aria-label={`Share ${outfit.title} as an image`}
                                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--border)] bg-white hover:bg-[var(--surface)] text-[11px] font-medium text-muted hover:text-[var(--ink)] cursor-pointer transition-colors"
                              >
                                <Share2 size={11} />
                                <span>Share</span>
                              </button>
                            </div>

                            <div className="space-y-1.5">
                              {outfitGarments.map((g) => {
                                const swatch = g.colors[0]?.trim()
                                  ? swatchHex(g.colors[0])
                                  : '#EAE8E1';
                                return (
                                  <div
                                    key={g.id}
                                    className="rounded-lg bg-white border border-[var(--border)] px-2.5 py-1.5 flex items-center gap-2.5"
                                  >
                                    {g.thumb_path || g.image_path ? (
                                      <img
                                        src={g.thumb_path || g.image_path || ''}
                                        alt={g.name}
                                        className="w-8 h-8 rounded-md object-cover border border-[var(--border)] shrink-0"
                                      />
                                    ) : (
                                      <span
                                        className="w-8 h-8 rounded-md border border-black/10 shrink-0"
                                        style={{ backgroundColor: swatch }}
                                      />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-medium text-[var(--ink)] truncate m-0">
                                        {g.name}
                                      </p>
                                      <p className="text-[11px] text-muted truncate m-0">
                                        {capitalize(g.silhouette)} · {g.fabric}
                                      </p>
                                    </div>
                                    {g.care_status === 'in_laundry' && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--surface)] text-muted shrink-0">
                                        <Droplets size={9} /> In laundry
                                      </span>
                                    )}
                                    {g.care_status === 'needs_refresh' && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                                        <Wind size={9} /> Refresh
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                      {extraReferenced.length > 0 && (
                        <div className="mt-2.5 pt-2.5 border-t border-[var(--border)] flex flex-wrap gap-1.5">
                          {extraReferenced.map((g) => {
                            const swatch = g.colors[0]?.trim()
                              ? swatchHex(g.colors[0])
                              : '#EAE8E1';
                            return (
                              <span
                                key={g.id}
                                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-[var(--ink)]"
                              >
                                <span
                                  className="w-2 h-2 rounded-full border border-black/15 shrink-0"
                                  style={{ backgroundColor: swatch }}
                                />
                                <span>
                                  {g.name}
                                  {g.care_status === 'in_laundry'
                                    ? ' · In laundry'
                                    : g.care_status === 'needs_refresh'
                                    ? ' · Needs refreshing'
                                    : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    {m.role === 'assistant' &&
                      (() => {
                        const meta = replyMetaById[m.id];
                        const trace = m.ai_trace ?? meta?.ai_trace;
                        if (trace) {
                          return (
                            <AiRequestInspector
                              trace={trace}
                              className="mt-1.5 px-1 max-w-[92%]"
                            />
                          );
                        }
                        if (meta) {
                          const modeLabel = meta.fell_back_to_text
                            ? 'text-only fallback'
                            : meta.image_count > 0
                            ? `${meta.image_count} ${
                                meta.image_count === 1 ? 'photo' : 'photos'
                              }`
                            : 'text only';
                          return (
                            <p className="text-[11px] text-muted mt-1 mb-0 px-1">
                              {`Answered in ${(meta.elapsed_ms / 1000).toFixed(
                                1
                              )}s · ${modeLabel} · ${meta.model}`}
                            </p>
                          );
                        }
                        if (m.model) {
                          return (
                            <p className="text-[11px] text-muted mt-1 mb-0 px-1">
                              {m.model}
                            </p>
                          );
                        }
                        return null;
                      })()}
                  </div>
                );
              })}

              {pendingUserText && (
                <div className="flex flex-col items-end">
                  <div className="max-w-[88%] px-4 py-3 rounded-2xl text-sm leading-relaxed bg-[var(--ink)] text-white opacity-85">
                    {pendingAttachedForBubble.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {pendingAttachedForBubble.map((g) => {
                          const swatch = g.colors[0]?.trim()
                            ? swatchHex(g.colors[0])
                            : '#EAE8E1';
                          return (
                            <span
                              key={g.id}
                              className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] text-white max-w-[200px]"
                            >
                              {g.thumb_path || g.image_path ? (
                                <img
                                  src={g.thumb_path || g.image_path || ''}
                                  alt={g.name}
                                  className="w-4 h-4 rounded-full object-cover shrink-0"
                                />
                              ) : (
                                <span
                                  className="w-4 h-4 rounded-full shrink-0 border border-white/30"
                                  style={{ backgroundColor: swatch }}
                                />
                              )}
                              <span className="truncate">{g.name}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {pendingLinkHosts.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {pendingLinkHosts.map((host, idx) => (
                          <span
                            key={`${host}-${idx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] text-white/90"
                          >
                            <Link2 size={10} />
                            <span>Reading {host}...</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="m-0 whitespace-pre-wrap break-words">
                      {renderUserMessageContent(pendingUserText)}
                    </p>
                  </div>
                </div>
              )}

              {sending && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[92%] w-full sm:w-auto sm:min-w-[280px] rounded-2xl border border-[var(--border)] bg-white px-3.5 py-2.5 shadow-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <Loader2
                          size={14}
                          className="animate-spin text-muted shrink-0"
                        />
                        <span className="text-xs font-medium text-[var(--ink)] truncate">
                          {progressStatus?.message ??
                            activeValet.microcopy.chat_loading ??
                            'Thinking...'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono tabular-nums text-muted px-1.5 py-0.5 rounded bg-[var(--surface)]">
                          {elapsedSec}s
                        </span>
                        <button
                          type="button"
                          onClick={handleCancelSend}
                          className="text-[11px] font-medium text-muted hover:text-[var(--ink)] underline cursor-pointer bg-transparent border-0 p-0"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>

                    {progressStatus?.detail && (
                      <p className="text-[11px] text-muted m-0 pl-5">
                        {progressStatus.detail}
                      </p>
                    )}

                    {progressLog.length > 1 && (
                      <div className="pl-5 pt-1 border-t border-[var(--border)] space-y-0.5">
                        {progressLog.slice(0, -1).map((ev, idx) => (
                          <p
                            key={`${ev.stage}-${ev.elapsed_ms}-${idx}`}
                            className="text-[11px] text-muted m-0 flex items-center justify-between gap-2"
                          >
                            <span className="truncate">✓ {ev.message}</span>
                            <span className="font-mono tabular-nums shrink-0 text-[10px]">
                              {(ev.elapsed_ms / 1000).toFixed(1)}s
                            </span>
                          </p>
                        ))}
                      </div>
                    )}

                    {elapsedSec >= 15 && (
                      <p className="text-[11px] text-muted m-0 pl-5">
                        Taking a little longer than usual — keeping the
                        connection open while the AI responds.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {!sending && failedTurn && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[92%] w-full rounded-2xl border border-red-200 bg-red-50/70 px-3.5 py-3 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle
                        size={15}
                        className="text-red-600 shrink-0 mt-0.5"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-medium text-red-900 m-0 break-words">
                          {failedTurn.error}
                        </p>
                        {(failedTurn.detail || failedTurn.elapsedSec) && (
                          <p className="text-[11px] text-red-700/80 m-0">
                            {[
                              failedTurn.detail,
                              failedTurn.elapsedSec
                                ? `${failedTurn.elapsedSec}s`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pl-5">
                      <button
                        type="button"
                        onClick={() =>
                          void executeSend({
                            text: failedTurn.text,
                            attachedGarments: failedTurn.attachedGarments,
                            ignoredUrls: failedTurn.ignoredUrls,
                            reuseUserMessageId: failedTurn.userMessageId,
                            targetSessionId: failedTurn.sessionId,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--ink)] text-white text-xs font-medium hover:opacity-90 cursor-pointer border-0"
                      >
                        <RefreshCw size={11} />
                        Retry
                      </button>

                      {failedTurn.hadPhotos && (
                        <button
                          type="button"
                          onClick={() =>
                            void executeSend({
                              text: failedTurn.text,
                              attachedGarments: failedTurn.attachedGarments,
                              ignoredUrls: failedTurn.ignoredUrls,
                              includePhotos: false,
                              reuseUserMessageId: failedTurn.userMessageId,
                              targetSessionId: failedTurn.sessionId,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer"
                        >
                          Retry without photos
                        </button>
                      )}

                      {failedTurn.isProxyTimeout && failedTurn.sessionId && (
                        <button
                          type="button"
                          disabled={checkingReply}
                          onClick={() => {
                            const targetSessId = failedTurn.sessionId;
                            if (targetSessId) {
                              void handleCheckForLateReply(targetSessId);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface)] disabled:opacity-50 cursor-pointer"
                        >
                          {checkingReply ? 'Checking...' : 'Check for reply'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setFailedTurn(null)}
                        className="px-2 py-1 text-xs text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* Composer & Attachment Tray */}
            <div className="border-t border-[var(--border)] bg-white shrink-0">
              {settings?.gemini_neon_available && !isVeryShortHeight && (
                <div className="px-3.5 pt-2 pb-0.5 flex items-center justify-between gap-2">
                  <LlmModelToggle
                    value={chatLlmMode}
                    onChange={handleChangeChatLlmMode}
                    disabled={sending}
                    size="xs"
                    showThinkingHint
                  />
                </div>
              )}

              {detectedComposerUrls.length > 0 && (
                <div className="px-3.5 pt-2 pb-0.5 flex flex-wrap items-center gap-1.5">
                  {activeComposerUrls.map((url) => {
                    const host = getUrlDisplayHostname(url);
                    return (
                      <span
                        key={url}
                        className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-full bg-[var(--accent-soft)]/60 border border-[var(--accent)]/30 text-xs text-[var(--ink)] max-w-[210px]"
                      >
                        <Link2
                          size={11}
                          className="text-[var(--accent)] shrink-0"
                        />
                        <span className="truncate font-medium">
                          Read {host}
                        </span>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() =>
                            setIgnoredComposerUrls((prev) =>
                              prev.includes(url) ? prev : [...prev, url]
                            )
                          }
                          aria-label={`Skip reading ${host}`}
                          title={`Skip reading ${host}`}
                          className="p-0.5 rounded-full text-muted hover:text-[var(--ink)] hover:bg-white/70 cursor-pointer bg-transparent border-0 disabled:opacity-50"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    );
                  })}
                  {skippedComposerUrls.map((url) => {
                    const host = getUrlDisplayHostname(url);
                    return (
                      <button
                        key={`skipped-${url}`}
                        type="button"
                        disabled={sending}
                        onClick={() =>
                          setIgnoredComposerUrls((prev) =>
                            prev.filter((item) => item !== url)
                          )
                        }
                        title={`Click to read ${host}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] text-muted hover:text-[var(--ink)] cursor-pointer disabled:opacity-50"
                      >
                        <Link2 size={10} />
                        <span>Skipped: {host} · Read</span>
                      </button>
                    );
                  })}
                  {detectedComposerUrls.filter(
                    (u) => !ignoredComposerUrls.includes(u)
                  ).length > MAX_CHAT_PRODUCT_URLS && (
                    <span className="text-[11px] text-muted ml-auto">
                      First {MAX_CHAT_PRODUCT_URLS} links will be read
                    </span>
                  )}
                </div>
              )}

              {pendingAttachedGarments.length > 0 && (
                <div className="px-3.5 pt-2.5 pb-1 flex flex-wrap items-center gap-1.5">
                  {pendingAttachedGarments.map((g) => {
                    const swatch = g.colors[0]?.trim()
                      ? swatchHex(g.colors[0])
                      : '#EAE8E1';
                    return (
                      <span
                        key={g.id}
                        className="inline-flex items-center gap-1.5 pl-1 pr-1.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--ink)] max-w-[190px]"
                      >
                        {g.thumb_path || g.image_path ? (
                          <img
                            src={g.thumb_path || g.image_path || ''}
                            alt={g.name}
                            className="w-4 h-4 rounded-full object-cover shrink-0 border border-black/10"
                          />
                        ) : (
                          <span
                            className="w-4 h-4 rounded-full shrink-0 border border-black/10"
                            style={{ backgroundColor: swatch }}
                          />
                        )}
                        <span className="truncate font-medium">{g.name}</span>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() =>
                            setPendingAttachedGarments((prev) =>
                              prev.filter((item) => item.id !== g.id)
                            )
                          }
                          aria-label={`Remove ${g.name}`}
                          title={`Remove ${g.name}`}
                          className="p-0.5 rounded-full text-muted hover:text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer bg-transparent border-0 disabled:opacity-50"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    );
                  })}
                  <span className="text-[11px] text-muted tabular-nums ml-auto">
                    {pendingAttachedGarments.length}/{MAX_CHAT_ATTACHED_GARMENTS}
                  </span>
                </div>
              )}

              {(() => {
                const combinedFocusMap = new Map<string, Garment>();
                for (const g of [
                  ...pendingAttachedGarments,
                  ...(activeSession?.focus_garments ?? []),
                ]) {
                  if (!combinedFocusMap.has(g.id)) combinedFocusMap.set(g.id, g);
                }
                const combinedFocus = Array.from(combinedFocusMap.values());
                let focusPhotoCount = 0;
                if (combinedFocus.length === 1) {
                  const single = combinedFocus[0]!;
                  focusPhotoCount =
                    single.photos.length > 0
                      ? Math.min(3, single.photos.length)
                      : single.thumb_path || single.image_path
                      ? 1
                      : 0;
                } else {
                  focusPhotoCount = combinedFocus.filter((g) =>
                    Boolean(g.photos.length > 0 || g.thumb_path || g.image_path)
                  ).length;
                }
                const urlCount = activeComposerUrls.length;
                const excludedCats =
                  settings?.ai_excluded_categories ?? [
                    ...DEFAULT_AI_EXCLUDED_CATEGORIES,
                  ];
                const parts: string[] = [
                  excludedCats.length > 0
                    ? `Closet (text, excl. ${excludedCats.join(', ')})`
                    : 'Closet (text)',
                  'weather',
                  ...(focusPhotoCount > 0
                    ? [
                        `${focusPhotoCount} focused ${
                          focusPhotoCount === 1 ? 'photo' : 'photos'
                        }`,
                      ]
                    : ['no closet photos']),
                  ...(urlCount > 0
                    ? [`${urlCount} product ${urlCount === 1 ? 'link' : 'links'}`]
                    : []),
                ];
                return (
                  <div className="px-3.5 pt-1.5 text-[10px] text-muted truncate">
                    Next send: {parts.join(' · ')}
                  </div>
                );
              })()}

              <form
                onSubmit={handleSend}
                className={isCompactHeight ? 'p-2.5 flex gap-2' : 'p-3.5 flex gap-2'}
              >
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setPickerMode('composer')}
                  title="Attach wardrobe pieces"
                  aria-label="Attach wardrobe pieces"
                  className={`tansu-btn px-2.5 py-2 text-xs shrink-0 ${
                    pendingAttachedGarments.length > 0
                      ? 'bg-[var(--accent-soft)] text-[var(--ink)] border border-[var(--accent)]/40'
                      : 'tansu-btn-secondary bg-[var(--bg)]'
                  }`}
                >
                  <Shirt size={15} />
                  {pendingAttachedGarments.length > 0 && (
                    <span className="tabular-nums font-semibold">
                      {pendingAttachedGarments.length}
                    </span>
                  )}
                </button>
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    pendingOutfitContext || activeSession?.outfit_context
                      ? `Ask ${activeValet.name} about this outfit...`
                      : pendingAttachedGarments.length === 1
                      ? `Ask ${activeValet.name} about ${pendingAttachedGarments[0]!.name}...`
                      : pendingAttachedGarments.length > 1
                      ? `Ask ${activeValet.name} about these ${pendingAttachedGarments.length} pieces...`
                      : `Ask ${activeValet.name}...`
                  }
                  className="tansu-input flex-1 min-w-0 px-3.5 py-2 text-base sm:text-sm"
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
          </div>
        )}

        {tab === 'chat' && view === 'history' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Manager Header */}
            <div className="px-4 py-2 border-b border-[var(--border)] bg-white/80 flex items-center justify-between gap-2 min-h-[44px] shrink-0">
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
              <div className="px-4 py-2.5 border-b border-[var(--border)] bg-white space-y-2 shrink-0">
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
                      className="tansu-input pl-8 pr-8 py-1.5 text-base sm:text-xs"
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
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 space-y-2">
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
                                className="tansu-input flex-1 px-2.5 py-1 text-base sm:text-xs"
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
                            {(s.focus_garment_ids?.length ?? 0) > 0 && (
                              <>
                                <span>·</span>
                                <span className="tabular-nums text-[var(--ink)]">
                                  {s.focus_garment_ids!.length}{' '}
                                  {s.focus_garment_ids!.length === 1
                                    ? 'piece'
                                    : 'pieces'}
                                </span>
                              </>
                            )}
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
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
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
                  className="tansu-input px-3.5 py-2 text-base sm:text-sm"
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
                    className="tansu-input px-3.5 py-2 text-base sm:text-sm tabular-nums"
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
                    className="tansu-input px-3.5 py-2 text-base sm:text-sm"
                  />
                </div>
              </div>

              <LlmModelToggle
                value={packingLlmMode}
                onChange={setPackingLlmMode}
                disabled={packingBusy}
                size="sm"
                label="AI model"
                showThinkingHint
              />

              <button
                type="submit"
                disabled={packingBusy}
                className="tansu-btn tansu-btn-primary w-full py-2.5 text-xs"
              >
                {packingBusy ? activeValet.microcopy.loading : 'Build capsule list'}
              </button>
              <p className="text-[11px] text-muted text-center m-0">
                {(() => {
                  const excluded =
                    settings?.ai_excluded_categories ?? [
                      ...DEFAULT_AI_EXCLUDED_CATEGORIES,
                    ];
                  const effective = isActiveOccasion(tripOccasion)
                    ? excluded.filter((c) => c !== 'activewear')
                    : excluded;
                  const note =
                    effective.length > 0
                      ? ` (excl. ${effective.join(', ')})`
                      : '';
                  return `Will send: wearable closet items (text)${note} · destination forecast · no photos`;
                })()}
              </p>
            </form>

            {packingResult && (
              <div className="space-y-4">
                <div className="space-y-2">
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
                    {!packingResult.ai_trace && packingResult.model && (
                      <p className="text-[11px] text-muted mt-1 mb-0">
                        Model: {packingResult.model}
                      </p>
                    )}
                  </ValetAvatarPanel>
                  {packingResult.ai_trace && (
                    <AiRequestInspector
                      trace={packingResult.ai_trace}
                      className="px-1"
                    />
                  )}
                </div>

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
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4">
            <p className="text-xs text-muted m-0">
              {activeValet.microcopy.purchase_intro}
            </p>

            {/* Autofill from product URL */}
            <div className="tansu-card p-3.5 space-y-2.5 bg-white">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  <Link2 size={13} className="text-[var(--accent)]" />
                  Autofill from product URL
                </span>
                {(purchaseStoreUrl ||
                  purchaseImagePreview ||
                  purchaseBrand ||
                  purchasePrice !== null) && (
                  <button
                    type="button"
                    onClick={handleClearImportedPurchase}
                    className="text-[11px] font-medium text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
                  >
                    Clear
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleImportPurchaseUrl();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  inputMode="url"
                  value={purchaseUrl}
                  onChange={(e) => setPurchaseUrl(e.target.value)}
                  placeholder="https://store.example.com/products/..."
                  className="tansu-input flex-1 min-w-0 px-3 py-1.5 text-base sm:text-xs"
                />
                <button
                  type="submit"
                  disabled={
                    purchaseImporting ||
                    purchaseBusy ||
                    (!purchaseUrl.trim() && !purchaseRawText.trim())
                  }
                  className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs shrink-0"
                >
                  {purchaseImporting ? (
                    <>
                      <Loader2 size={12} className="animate-spin" />
                      <span>Fetching...</span>
                    </>
                  ) : (
                    <span>Fetch</span>
                  )}
                </button>
              </form>

              <button
                type="button"
                onClick={() => setPurchaseRawTextOpen((prev) => !prev)}
                className="text-[11px] text-muted hover:text-[var(--ink)] underline cursor-pointer bg-transparent border-0 p-0 text-left w-fit"
              >
                {purchaseRawTextOpen
                  ? 'Hide pasted product details'
                  : 'Site blocked? Paste product details'}
              </button>

              {purchaseRawTextOpen && (
                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={purchaseRawText}
                    onChange={(e) => setPurchaseRawText(e.target.value)}
                    placeholder="Copy-paste product title, fabric composition, and fit notes from the store page..."
                    className="tansu-input px-3 py-1.5 text-base sm:text-xs"
                  />
                  <button
                    type="button"
                    disabled={
                      purchaseImporting ||
                      purchaseBusy ||
                      (!purchaseUrl.trim() && !purchaseRawText.trim())
                    }
                    onClick={() => void handleImportPurchaseUrl()}
                    className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Extract details
                  </button>
                </div>
              )}

              {purchaseImportError && (
                <div className="px-2.5 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
                  <AlertCircle size={13} className="shrink-0 mt-0.5" />
                  <span>{purchaseImportError}</span>
                </div>
              )}

              {purchaseImportNotice && (
                <p className="text-[11px] text-muted m-0">
                  {purchaseImportNotice}
                </p>
              )}

              {(purchaseImagePreview ||
                purchaseBrand ||
                purchasePrice !== null ||
                purchaseStoreUrl) && (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-2 flex items-center gap-2.5">
                  {purchaseImagePreview ? (
                    <img
                      src={purchaseImagePreview}
                      alt={itemName || 'Product preview'}
                      className="w-10 h-12 rounded-lg object-cover border border-[var(--border)] shrink-0 bg-white"
                    />
                  ) : (
                    <div className="w-10 h-12 rounded-lg border border-[var(--border)] bg-white flex items-center justify-center shrink-0 text-muted">
                      <Link2 size={14} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[var(--ink)] truncate m-0">
                      {itemName || 'Fetched product'}
                    </p>
                    <p className="text-[11px] text-muted truncate m-0">
                      {[
                        purchaseBrand,
                        formatProductPrice(
                          purchasePrice,
                          purchaseCurrency || settings?.currency
                        ),
                        purchaseStoreUrl
                          ? getUrlDisplayHostname(purchaseStoreUrl)
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
              )}
            </div>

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
                  className="tansu-input px-3.5 py-2 text-base sm:text-sm"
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
                    className="tansu-input px-3 py-2 text-base sm:text-sm"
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
                    className="tansu-input px-3 py-2 text-base sm:text-sm capitalize"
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
                    className="tansu-input px-3.5 py-2 text-base sm:text-sm"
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
                    className="tansu-input px-3.5 py-2 text-base sm:text-sm"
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
                  className="tansu-input px-3.5 py-2 text-base sm:text-sm"
                />
              </div>

              <LlmModelToggle
                value={purchaseLlmMode}
                onChange={setPurchaseLlmMode}
                disabled={purchaseBusy}
                size="sm"
                label="AI model"
                showThinkingHint
              />

              <button
                type="submit"
                disabled={purchaseBusy}
                className="tansu-btn tansu-btn-primary w-full py-2.5 text-xs"
              >
                {purchaseBusy
                  ? activeValet.microcopy.loading
                  : 'Check against my closet'}
              </button>
              <p className="text-[11px] text-muted text-center m-0">
                {(() => {
                  const excluded =
                    settings?.ai_excluded_categories ?? [
                      ...DEFAULT_AI_EXCLUDED_CATEGORIES,
                    ];
                  const effective = excluded.filter((c) => c !== itemCategory);
                  const note =
                    effective.length > 0
                      ? `, excl. ${effective.join(', ')}`
                      : '';
                  return `Will send: item details${purchaseImage ? ' + 1 product photo' : ''} · closet (text${note}, no closet photos)`;
                })()}
              </p>
            </form>

            {purchaseResult && (
              <div className="space-y-3">
                <div className="space-y-2">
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
                    {!purchaseResult.ai_trace && purchaseResult.model && (
                      <p className="text-[11px] text-muted mt-1 mb-0">
                        Model: {purchaseResult.model}
                      </p>
                    )}
                    {purchaseStoreUrl && (
                      <div className="mt-2.5">
                        <button
                          type="button"
                          onClick={() => setImportModalUrl(purchaseStoreUrl)}
                          className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs"
                        >
                          <Plus size={12} />
                          <span>Add to wardrobe</span>
                        </button>
                      </div>
                    )}
                  </ValetAvatarPanel>
                  {purchaseResult.ai_trace && (
                    <AiRequestInspector
                      trace={purchaseResult.ai_trace}
                      className="px-1"
                    />
                  )}
                </div>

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
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {pickerMode !== null && (
          <ChatGarmentPicker
            selectedGarments={
              pickerMode === 'session_focus'
                ? sessionFocusDraft
                : pendingAttachedGarments
            }
            onChange={
              pickerMode === 'session_focus'
                ? setSessionFocusDraft
                : setPendingAttachedGarments
            }
            onClose={
              pickerMode === 'session_focus'
                ? () => void commitSessionFocusDraft()
                : () => setPickerMode(null)
            }
            onDismiss={
              pickerMode === 'session_focus'
                ? () => setPickerMode(null)
                : undefined
            }
            cachedGarments={cachedWardrobeGarments}
            onGarmentsLoaded={setCachedWardrobeGarments}
            customCategories={settings?.custom_categories}
            onLimitReached={() =>
              showToast(
                `You can attach up to ${MAX_CHAT_ATTACHED_GARMENTS} pieces per conversation.`
              )
            }
          />
        )}
        </div>
      </div>

      {importModalUrl && (
        <GarmentFormModal
          initialImportUrl={importModalUrl}
          autoImport
          onClose={() => setImportModalUrl(null)}
          onSaved={() => {
            setImportModalUrl(null);
            setCachedWardrobeGarments(null);
            void refreshCareBadge();
            notifyWardrobeChanged();
            showToast('Added to wardrobe.');
          }}
        />
      )}

      {shareOutfit && (
        <OutfitShareModal
          outfit={shareOutfit}
          onClose={() => setShareOutfit(null)}
        />
      )}
    </>
  );
}
