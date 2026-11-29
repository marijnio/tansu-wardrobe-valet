import React, { useEffect, useState } from 'react';
import {
  X,
  Send,
  Luggage,
  ShoppingBag,
  MessageSquare,
  Plus,
  CheckSquare,
  Square,
} from 'lucide-react';
import {
  GARMENT_CATEGORIES,
  GARMENT_SILHOUETTES,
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

export function ChatDrawer() {
  const { chatOpen, setChatOpen, activeValet, setCallInModalOpen, showToast } =
    useValet();
  const [tab, setTab] = useState<DrawerTab>('chat');

  // Chat state
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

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
  const [itemCategory, setItemCategory] = useState<GarmentCategory>('outerwear');
  const [itemSilhouette, setItemSilhouette] =
    useState<GarmentSilhouette>('boxy');
  const [itemFabric, setItemFabric] = useState('');
  const [itemColor, setItemColor] = useState('');
  const [itemNotes, setItemNotes] = useState('');
  const [purchaseResult, setPurchaseResult] =
    useState<PurchaseCheckResponse | null>(null);
  const [purchaseBusy, setPurchaseBusy] = useState(false);

  useEffect(() => {
    if (!chatOpen) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.listChatSessions();
        if (cancelled) return;
        setSessions(res.sessions);
        if (res.sessions[0]) {
          setActiveSession(res.sessions[0]);
          const msgRes = await api.getChatMessages(res.sessions[0].id);
          if (!cancelled) setMessages(msgRes.messages);
        } else if (activeValet) {
          const created = await api.createChatSession({
            valet_id: activeValet.id,
            mode: 'chat',
            title: `${activeValet.name} Consult`,
          });
          if (!cancelled) {
            setSessions([created.session]);
            setActiveSession(created.session);
            setMessages([]);
          }
        }
      } catch {
        // Ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chatOpen, activeValet]);

  if (!chatOpen || !activeValet) return null;

  const handleNewChat = async () => {
    const created = await api.createChatSession({
      valet_id: activeValet.id,
      mode: 'chat',
      title: `${activeValet.name} Consult`,
    });
    setSessions((prev) => [created.session, ...prev]);
    setActiveSession(created.session);
    setMessages([]);
  };

  const handleSelectSession = async (s: ChatSession) => {
    setActiveSession(s);
    const res = await api.getChatMessages(s.id);
    setMessages(res.messages);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setInput('');
    try {
      let sess = activeSession;
      if (!sess) {
        const created = await api.createChatSession({
          valet_id: activeValet.id,
          mode: 'chat',
          title: text.slice(0, 40),
        });
        sess = created.session;
        setActiveSession(sess);
        setSessions((prev) => [sess!, ...prev]);
      }
      const res = await api.sendChatMessage(sess.id, text, activeValet.id);
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : activeValet.microcopy.error);
    } finally {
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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45">
      <div className="w-full max-w-xl bg-[var(--bg)] border-l border-[var(--ink)] h-full flex flex-col">
        {/* Drawer Header */}
        <div className="p-4 border-b border-[var(--ink)] bg-[var(--surface)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={`/api/valets/${activeValet.id}/avatar/${
                tab === 'purchase' && purchaseResult
                  ? purchaseResult.avatar_state
                  : tab === 'packing' && packingResult
                  ? packingResult.avatar_state
                  : lastAssistantState
              }`}
              alt={activeValet.name}
              className="w-10 h-11 border border-[var(--ink)] bg-[var(--bg)] shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold uppercase text-sm">
                  {activeValet.name}
                </span>
                <button
                  type="button"
                  onClick={() => setCallInModalOpen(true)}
                  className="font-mono-meta text-[10px] underline cursor-pointer opacity-75 hover:opacity-100"
                >
                  Switch / Call In
                </button>
              </div>
              <p className="font-mono-meta text-[11px] opacity-75 truncate m-0">
                {activeValet.tagline}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setChatOpen(false)}
            className="manga-btn manga-btn-surface p-1.5"
            aria-label="Close drawer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 border-b border-[var(--ink)] bg-[var(--bg)]">
          {(
            [
              { id: 'chat', label: 'Valet Chat', Icon: MessageSquare },
              { id: 'packing', label: 'Packing Mode', Icon: Luggage },
              { id: 'purchase', label: 'Buy Check?', Icon: ShoppingBag },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`py-2.5 px-2 text-xs font-mono-meta uppercase flex items-center justify-center gap-1.5 border-r last:border-r-0 border-[var(--ink)] cursor-pointer ${
                tab === id
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                  : 'bg-[var(--bg)] hover:bg-[var(--surface)]'
              }`}
            >
              <Icon size={13} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {tab === 'chat' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Session Strip */}
            <div className="px-3 py-2 border-b border-[var(--ink)]/20 flex items-center gap-2 overflow-x-auto bg-[var(--surface)]/50">
              <button
                type="button"
                onClick={handleNewChat}
                className="font-mono-meta text-[11px] px-2 py-1 border border-[var(--ink)] bg-[var(--bg)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Plus size={12} /> New
              </button>
              {sessions.slice(0, 6).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectSession(s)}
                  className={`font-mono-meta text-[11px] px-2 py-1 border border-[var(--ink)] truncate max-w-[140px] shrink-0 cursor-pointer ${
                    activeSession?.id === s.id
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'bg-[var(--bg)]'
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.length === 0 && (
                <div className="p-4 border border-[var(--ink)] bg-[var(--surface)] text-sm">
                  <p className="m-0 mb-2 font-medium">
                    Ask {activeValet.name} anything grounded in your real closet:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'What needs washing right now?',
                      'Style my unworn pieces for tonight',
                      'Which shoes work if it rains later?',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => setInput(prompt)}
                        className="text-left text-xs font-mono-meta px-2.5 py-1.5 border border-[var(--ink)] bg-[var(--bg)] cursor-pointer hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] p-3 border border-[var(--ink)] text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[var(--ink)] text-[var(--bg)]'
                        : 'bg-[var(--surface)] text-[var(--ink)]'
                    }`}
                  >
                    <p className="m-0 whitespace-pre-wrap">{m.content}</p>
                    {m.referenced_garments &&
                      m.referenced_garments.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-[var(--ink)]/20 flex flex-wrap gap-1.5">
                          {m.referenced_garments.map((g) => (
                            <span
                              key={g.id}
                              className="font-mono-meta text-[10px] px-1.5 py-0.5 border border-[var(--ink)] bg-[var(--bg)] text-[var(--ink)]"
                            >
                              {g.name} ({g.laundry_status === 'needs_wash' ? 'wash' : 'clean'})
                            </span>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              ))}
              {sending && (
                <p className="font-mono-meta text-xs opacity-75 m-0">
                  {activeValet.microcopy.loading}
                </p>
              )}
            </div>

            {/* Input */}
            <form
              onSubmit={handleSend}
              className="p-3 border-t border-[var(--ink)] bg-[var(--surface)] flex gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Ask ${activeValet.name}...`}
                className="flex-1 px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="manga-btn manga-btn-accent px-4 py-2 text-sm"
              >
                <Send size={15} />
              </button>
            </form>
          </div>
        )}

        {tab === 'packing' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <p className="text-xs font-mono-meta opacity-80 m-0">
              {activeValet.microcopy.packing_intro}
            </p>

            <form
              onSubmit={handlePackingSubmit}
              className="manga-card p-3.5 space-y-3 bg-[var(--surface)]"
            >
              <div className="relative">
                <label className="block font-mono-meta text-xs uppercase mb-1">
                  Destination City
                </label>
                <input
                  type="text"
                  required
                  value={destination}
                  onChange={(e) => void handleSearchDestination(e.target.value)}
                  placeholder="e.g. Kyoto, Japan"
                  className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                />
                {destMatches.length > 0 && (
                  <div className="absolute z-10 left-0 right-0 mt-1 border border-[var(--ink)] bg-[var(--bg)] shadow-md">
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
                        className="w-full text-left px-3 py-2 text-xs hover:bg-[var(--surface)] border-b last:border-b-0 border-[var(--ink)]/20 cursor-pointer"
                      >
                        {loc.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono-meta text-xs uppercase mb-1">
                    Trip Days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={21}
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                  />
                </div>
                <div>
                  <label className="block font-mono-meta text-xs uppercase mb-1">
                    Occasion / Pace
                  </label>
                  <input
                    type="text"
                    value={tripOccasion}
                    onChange={(e) => setTripOccasion(e.target.value)}
                    className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={packingBusy}
                className="manga-btn manga-btn-accent w-full py-2 text-xs uppercase tracking-wider"
              >
                {packingBusy ? activeValet.microcopy.loading : 'Build Capsule List'}
              </button>
            </form>

            {packingResult && (
              <div className="space-y-4">
                <ValetAvatarPanel
                  valet={activeValet}
                  state={packingResult.avatar_state}
                  briefing={packingResult.briefing}
                  tag={`${packingResult.days}D CAPSULE`}
                  compact
                >
                  <p className="font-mono-meta text-[11px] opacity-75 mt-2 mb-0">
                    {packingResult.weather_summary}
                  </p>
                </ValetAvatarPanel>

                <div>
                  <h4 className="font-mono-meta text-xs uppercase mb-2">
                    Checklist ({checkedIds.size}/
                    {packingResult.packing_items.length} packed)
                  </h4>
                  <div className="space-y-1.5">
                    {packingResult.packing_items.map(({ garment, reason }) => {
                      const packed = checkedIds.has(garment.id);
                      return (
                        <button
                          key={garment.id}
                          type="button"
                          onClick={() => togglePacked(garment.id)}
                          className={`w-full text-left p-2.5 border border-[var(--ink)] flex items-start gap-2.5 cursor-pointer ${
                            packed
                              ? 'bg-[var(--surface)] opacity-65'
                              : 'bg-[var(--bg)]'
                          }`}
                        >
                          {packed ? (
                            <CheckSquare size={16} className="mt-0.5 shrink-0" />
                          ) : (
                            <Square size={16} className="mt-0.5 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-sm font-semibold ${
                                  packed ? 'line-through' : ''
                                }`}
                              >
                                {garment.name}
                              </span>
                              <span className="font-mono-meta text-[10px] uppercase">
                                {garment.category}
                              </span>
                            </div>
                            <p className="font-mono-meta text-[11px] opacity-75 m-0 mt-0.5">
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
                    <h4 className="font-mono-meta text-xs uppercase mb-2">
                      Day Combinations
                    </h4>
                    <div className="space-y-2">
                      {packingResult.day_plans.map((dp) => (
                        <div
                          key={dp.day}
                          className="p-2.5 border border-[var(--ink)] bg-[var(--surface)] text-xs"
                        >
                          <span className="font-mono-meta font-semibold uppercase">
                            {dp.label}:
                          </span>{' '}
                          {dp.notes}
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
            <p className="text-xs font-mono-meta opacity-80 m-0">
              {activeValet.microcopy.purchase_intro}
            </p>

            <form
              onSubmit={handlePurchaseSubmit}
              className="manga-card p-3.5 space-y-3 bg-[var(--surface)]"
            >
              <div>
                <label className="block font-mono-meta text-xs uppercase mb-1">
                  Piece You’re Considering *
                </label>
                <input
                  type="text"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="e.g. Olive Canvas Work Jacket"
                  className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono-meta text-xs uppercase mb-1">
                    Category
                  </label>
                  <select
                    value={itemCategory}
                    onChange={(e) =>
                      setItemCategory(e.target.value as GarmentCategory)
                    }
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
                    value={itemSilhouette}
                    onChange={(e) =>
                      setItemSilhouette(e.target.value as GarmentSilhouette)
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
                    Fabric
                  </label>
                  <input
                    type="text"
                    value={itemFabric}
                    onChange={(e) => setItemFabric(e.target.value)}
                    placeholder="e.g. 12oz duck canvas"
                    className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                  />
                </div>
                <div>
                  <label className="block font-mono-meta text-xs uppercase mb-1">
                    Color
                  </label>
                  <input
                    type="text"
                    value={itemColor}
                    onChange={(e) => setItemColor(e.target.value)}
                    placeholder="e.g. olive"
                    className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block font-mono-meta text-xs uppercase mb-1">
                  Why you want it (optional)
                </label>
                <input
                  type="text"
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                  placeholder="e.g. Need a rain-safe outer layer"
                  className="w-full px-3 py-2 border border-[var(--ink)] bg-[var(--bg)] text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={purchaseBusy}
                className="manga-btn manga-btn-accent w-full py-2 text-xs uppercase tracking-wider"
              >
                {purchaseBusy
                  ? activeValet.microcopy.loading
                  : 'Check Against My Closet'}
              </button>
            </form>

            {purchaseResult && (
              <div className="space-y-3">
                <ValetAvatarPanel
                  valet={activeValet}
                  state={purchaseResult.avatar_state}
                  briefing={purchaseResult.reasoning}
                  tag={purchaseResult.verdict.replace('_', ' ')}
                  compact
                >
                  <p className="font-bold text-sm mt-2 mb-0">
                    {purchaseResult.headline}
                  </p>
                </ValetAvatarPanel>

                {purchaseResult.similar_garments.length > 0 && (
                  <div>
                    <h4 className="font-mono-meta text-xs uppercase mb-2">
                      Already Hanging in Your Closet
                    </h4>
                    <div className="space-y-1.5">
                      {purchaseResult.similar_garments.map((g) => (
                        <div
                          key={g.id}
                          className="p-2.5 border border-[var(--ink)] bg-[var(--surface)] flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-sm font-semibold m-0">{g.name}</p>
                            <p className="font-mono-meta text-[11px] opacity-75 m-0">
                              {g.silhouette} · {g.fabric} ·{' '}
                              {g.colors.join(', ') || 'neutral'}
                            </p>
                          </div>
                          <span className="font-mono-meta text-[10px] px-1.5 py-0.5 border border-[var(--ink)] bg-[var(--bg)]">
                            WEARS: {g.wear_count}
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
