import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  MAX_CHAT_ATTACHED_GARMENTS,
  type AppSettings,
  type AuthStatus,
  type AvatarState,
  type ChatOutfitContext,
  type Garment,
  type UpdateSettingsInput,
  type ValetPublicConfig,
} from '@tansu/shared';
import { api } from '../api/client';

function computeContrastInk(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#FFFFFF';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  const lum =
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.45 ? '#1A1A1A' : '#FFFFFF';
}

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastState {
  id: number;
  message: string;
  action?: ToastAction;
  durationMs: number;
}

export interface ChatLaunchIntent {
  id: number;
  garments: Garment[];
  initialPrompt?: string;
  outfitContext?: ChatOutfitContext;
}

export interface PortraitLightboxTarget {
  valet: ValetPublicConfig;
  state: AvatarState;
  allowPoseBrowse: boolean;
}

interface ValetContextValue {
  loading: boolean;
  authStatus: AuthStatus | null;
  valets: ValetPublicConfig[];
  visibleValets: ValetPublicConfig[];
  settings: AppSettings | null;
  primaryValet: ValetPublicConfig | null;
  calledInValetId: string | null;
  calledInOccasion: string | null;
  activeValet: ValetPublicConfig | null;
  isCalledIn: boolean;
  careBadgeCount: number;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  chatLaunchIntent: ChatLaunchIntent | null;
  openChatWithGarments: (
    garments: Garment[],
    options?: { initialPrompt?: string; outfitContext?: ChatOutfitContext }
  ) => void;
  consumeChatLaunchIntent: (intentId: number) => void;
  callInModalOpen: boolean;
  setCallInModalOpen: (open: boolean) => void;
  previewValetTheme: (valetId: string | null) => void;
  callInValet: (valetId: string | null, occasion?: string | null) => void;
  updateAppSettings: (patch: UpdateSettingsInput) => Promise<AppSettings>;
  refreshValets: () => Promise<ValetPublicConfig[]>;
  refreshSettings: () => Promise<void>;
  refreshCareBadge: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  toast: ToastState | null;
  showToast: (
    msg: string,
    options?: { action?: ToastAction; durationMs?: number }
  ) => void;
  dismissToast: () => void;
  floatingDockActive: boolean;
  setFloatingDockActive: (active: boolean) => void;
  portraitLightbox: PortraitLightboxTarget | null;
  openPortraitLightbox: (
    valet: ValetPublicConfig,
    state?: AvatarState,
    options?: { allowPoseBrowse?: boolean }
  ) => void;
  setPortraitLightboxState: (state: AvatarState) => void;
  closePortraitLightbox: () => void;
  wardrobeVersion: number;
  notifyWardrobeChanged: () => void;
}

const ValetContext = createContext<ValetContextValue | null>(null);

export function ValetProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [valets, setValets] = useState<ValetPublicConfig[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [calledInValetId, setCalledInValetId] = useState<string | null>(null);
  const [calledInOccasion, setCalledInOccasion] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [careBadgeCount, setCareBadgeCount] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLaunchIntent, setChatLaunchIntent] =
    useState<ChatLaunchIntent | null>(null);
  const [callInModalOpen, setCallInModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [floatingDockActive, setFloatingDockActive] = useState(false);
  const [portraitLightbox, setPortraitLightbox] =
    useState<PortraitLightboxTarget | null>(null);
  const [wardrobeVersion, setWardrobeVersion] = useState(0);
  const toastSeqRef = useRef(0);
  const chatIntentSeqRef = useRef(0);

  const notifyWardrobeChanged = useCallback(() => {
    setWardrobeVersion((v) => v + 1);
  }, []);

  const showToast = useCallback(
    (
      msg: string,
      options?: { action?: ToastAction; durationMs?: number }
    ) => {
      toastSeqRef.current += 1;
      const durationMs =
        options?.durationMs ?? (options?.action ? 6500 : 3400);
      setToast({
        id: toastSeqRef.current,
        message: msg,
        action: options?.action,
        durationMs,
      });
    },
    []
  );

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.durationMs);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshCareBadge = useCallback(async () => {
    try {
      const summary = await api.getCareSummary();
      setCareBadgeCount(summary.in_laundry.length);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    const s = await api.getSettings();
    setSettings(s);
  }, []);

  const refreshValets = useCallback(async () => {
    const res = await api.getValets();
    setValets(res.valets);
    if (calledInValetId) {
      const target = res.valets.find((v) => v.id === calledInValetId);
      if (!target || target.hidden) {
        setCalledInValetId(null);
        setCalledInOccasion(null);
      }
    }
    return res.valets;
  }, [calledInValetId]);

  const loadAuthenticatedData = useCallback(async () => {
    const [vRes, sRes] = await Promise.all([
      api.getValets(),
      api.getSettings(),
    ]);
    setValets(vRes.valets);
    setSettings(sRes);
    await refreshCareBadge();
  }, [refreshCareBadge]);

  const refreshAuth = useCallback(async () => {
    setLoading(true);
    try {
      const [auth, vRes] = await Promise.all([
        api.getAuthStatus(),
        api.getValets(),
      ]);
      setAuthStatus(auth);
      setValets(vRes.valets);
      if (auth.authenticated) {
        const sRes = await api.getSettings();
        setSettings(sRes);
        await refreshCareBadge();
      }
    } finally {
      setLoading(false);
    }
  }, [refreshCareBadge]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const visibleValets = useMemo(() => {
    const active = valets.filter((v) => !v.hidden);
    return active.length > 0 ? active : valets;
  }, [valets]);

  const primaryValet = useMemo(() => {
    if (visibleValets.length === 0) return null;
    return (
      visibleValets.find((v) => v.id === settings?.primary_valet_id) ??
      visibleValets[0]!
    );
  }, [visibleValets, settings?.primary_valet_id]);

  const activeValet = useMemo(() => {
    if (visibleValets.length === 0) return null;
    const targetId = calledInValetId ?? settings?.primary_valet_id;
    return visibleValets.find((v) => v.id === targetId) ?? visibleValets[0]!;
  }, [visibleValets, calledInValetId, settings?.primary_valet_id]);

  const themedValet = useMemo(() => {
    if (previewId) {
      return valets.find((v) => v.id === previewId) ?? activeValet;
    }
    return activeValet;
  }, [previewId, valets, activeValet]);

  useEffect(() => {
    if (!themedValet) return;
    const root = document.documentElement;
    root.style.setProperty('--bg', themedValet.theme.bg);
    root.style.setProperty('--surface', themedValet.theme.surface);
    root.style.setProperty('--ink', themedValet.theme.ink);
    root.style.setProperty('--accent', themedValet.theme.accent);
    root.style.setProperty(
      '--accent-ink',
      themedValet.theme.accentInk || computeContrastInk(themedValet.theme.accent)
    );
  }, [themedValet]);

  const callInValet = useCallback(
    (valetId: string | null, occasion?: string | null) => {
      if (!valetId || valetId === primaryValet?.id) {
        setCalledInValetId(null);
        setCalledInOccasion(null);
      } else {
        setCalledInValetId(valetId);
        setCalledInOccasion(occasion ?? null);
      }
    },
    [primaryValet?.id]
  );

  const updateAppSettings = useCallback(
    async (patch: UpdateSettingsInput) => {
      const updated = await api.updateSettings(patch);
      setSettings(updated);
      if (
        patch.primary_valet_id &&
        calledInValetId === patch.primary_valet_id
      ) {
        setCalledInValetId(null);
        setCalledInOccasion(null);
      }
      return updated;
    },
    [calledInValetId]
  );

  const openChatWithGarments = useCallback(
    (
      garments: Garment[],
      options?: { initialPrompt?: string; outfitContext?: ChatOutfitContext }
    ) => {
      const seen = new Set<string>();
      const deduped: Garment[] = [];
      for (const g of garments) {
        if (!g?.id || seen.has(g.id)) continue;
        seen.add(g.id);
        deduped.push(g);
      }

      if (deduped.length === 0) {
        setChatOpen(true);
        return;
      }

      const capped = deduped.slice(0, MAX_CHAT_ATTACHED_GARMENTS);
      if (deduped.length > MAX_CHAT_ATTACHED_GARMENTS) {
        showToast(
          `Attached the first ${MAX_CHAT_ATTACHED_GARMENTS} pieces (max per conversation).`
        );
      }

      chatIntentSeqRef.current += 1;
      setChatLaunchIntent({
        id: chatIntentSeqRef.current,
        garments: capped,
        initialPrompt: options?.initialPrompt,
        ...(options?.outfitContext
          ? { outfitContext: options.outfitContext }
          : {}),
      });
      setChatOpen(true);
    },
    [showToast]
  );

  const consumeChatLaunchIntent = useCallback((intentId: number) => {
    setChatLaunchIntent((prev) => (prev && prev.id === intentId ? null : prev));
  }, []);

  const openPortraitLightbox = useCallback(
    (
      valet: ValetPublicConfig,
      state: AvatarState = 'default',
      options?: { allowPoseBrowse?: boolean }
    ) => {
      setPortraitLightbox({
        valet,
        state,
        allowPoseBrowse: Boolean(options?.allowPoseBrowse),
      });
    },
    []
  );

  const setPortraitLightboxState = useCallback((state: AvatarState) => {
    setPortraitLightbox((prev) => (prev ? { ...prev, state } : null));
  }, []);

  const closePortraitLightbox = useCallback(() => {
    setPortraitLightbox(null);
  }, []);

  const value: ValetContextValue = {
    loading,
    authStatus,
    valets,
    visibleValets,
    settings,
    primaryValet,
    calledInValetId,
    calledInOccasion,
    activeValet,
    isCalledIn: Boolean(calledInValetId && calledInValetId !== primaryValet?.id),
    careBadgeCount,
    chatOpen,
    setChatOpen,
    chatLaunchIntent,
    openChatWithGarments,
    consumeChatLaunchIntent,
    callInModalOpen,
    setCallInModalOpen,
    previewValetTheme: setPreviewId,
    callInValet,
    updateAppSettings,
    refreshValets,
    refreshSettings,
    refreshCareBadge,
    refreshAuth: async () => {
      await loadAuthenticatedData();
      const auth = await api.getAuthStatus();
      setAuthStatus(auth);
    },
    toast,
    showToast,
    dismissToast,
    floatingDockActive,
    setFloatingDockActive,
    portraitLightbox,
    openPortraitLightbox,
    setPortraitLightboxState,
    closePortraitLightbox,
    wardrobeVersion,
    notifyWardrobeChanged,
  };

  return (
    <ValetContext.Provider value={value}>{children}</ValetContext.Provider>
  );
}

export function useValet() {
  const ctx = useContext(ValetContext);
  if (!ctx) throw new Error('useValet must be used inside ValetProvider');
  return ctx;
}
