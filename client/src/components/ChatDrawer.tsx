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

const VERDICT_LABELS: Record<PurchaseCheckResponse['verdict'], string> = {
  PASS_DUPLICATE: 'Skip — duplicate',
  CONSIDER: 'Consider carefully',
  GENUINE_GAP: 'Genuine gap',
};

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
            title: `${activeValet.name} consult`,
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
      title: `${activeValet.name} consult`,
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
        {tab === 'chat' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Session Strip */}
            <div className="px-4 py-2 border-b border-[var(--border)] flex items-center gap-1.5 overflow-x-auto bg-white/60">
              <button
                type="button"
                onClick={handleNewChat}
                className="text-xs px-2.5 py-1 rounded-full border border-[var(--border-strong)] bg-white inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[var(--surface)]"
              >
                <Plus size={12} /> New
              </button>
              {sessions.slice(0, 6).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectSession(s)}
                  className={`text-xs px-3 py-1 rounded-full truncate max-w-[150px] shrink-0 cursor-pointer ${
                    activeSession?.id === s.id
                      ? 'bg-[var(--ink)] text-white font-medium'
                      : 'bg-white border border-[var(--border)] text-muted'
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.length === 0 && (
                <div className="tansu-card p-4 text-sm space-y-3">
                  <p className="m-0 font-medium text-[var(--ink)]">
                    Ask {activeValet.name} anything — outfit ideas, wardrobe gaps, or whatever&apos;s on your mind:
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
                        onClick={() => setInput(prompt)}
                        className="text-left text-xs px-3 py-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] cursor-pointer hover:bg-[var(--surface)]"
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
                              {g.name} ·{' '}
                              {g.laundry_status === 'needs_wash'
                                ? 'Needs wash'
                                : 'Clean'}
                            </span>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              ))}
              {sending && (
                <p className="text-xs text-muted m-0">
                  {activeValet.microcopy.chat_loading ?? 'Thinking...'}
                </p>
              )}
            </div>

            {/* Input */}
            <form
              onSubmit={handleSend}
              className="p-3.5 border-t border-[var(--border)] bg-white flex gap-2"
            >
              <input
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
