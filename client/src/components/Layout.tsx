import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Sparkles,
  LayoutGrid,
  HeartHandshake,
  Settings,
  MessageSquare,
  Users,
  X,
} from 'lucide-react';
import { useValet } from '../context/ValetContext';
import { ChatDrawer } from './ChatDrawer';
import { ValetCallInModal } from './ValetCallInModal';

export function Layout() {
  const {
    activeValet,
    primaryValet,
    isCalledIn,
    calledInOccasion,
    callInValet,
    careBadgeCount,
    setChatOpen,
    setCallInModalOpen,
    toast,
  } = useValet();

  const navItems = [
    { to: '/', label: 'Daily Pull', Icon: Sparkles },
    { to: '/closet', label: 'Closet', Icon: LayoutGrid },
    {
      to: '/care',
      label: 'Care',
      Icon: HeartHandshake,
      badge: careBadgeCount > 0 ? careBadgeCount : undefined,
    },
    { to: '/settings', label: 'Settings', Icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col pb-20 sm:pb-0">
      {/* Masthead */}
      <header className="sticky top-0 z-30 border-b border-[var(--ink)] bg-[var(--bg)]">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <NavLink
              to="/"
              className="no-underline text-[var(--ink)] flex items-baseline gap-2"
            >
              <span className="font-bold text-lg tracking-tight uppercase">
                TANSU
              </span>
              <span className="font-mono-meta text-[10px] uppercase tracking-widest opacity-65 hidden md:inline">
                箪笥 // WARDROBE VALET
              </span>
            </NavLink>

            {/* Desktop Nav */}
            <nav className="hidden sm:flex items-center gap-1 ml-2">
              {navItems.map(({ to, label, badge }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    `px-3 py-1.5 text-xs font-mono-meta uppercase no-underline border transition-colors ${
                      isActive
                        ? 'border-[var(--ink)] bg-[var(--surface)] font-semibold text-[var(--ink)]'
                        : 'border-transparent text-[var(--ink)]/75 hover:text-[var(--ink)] hover:border-[var(--ink)]/30'
                    }`
                  }
                >
                  {label}
                  {badge !== undefined && (
                    <span className="ml-1.5 px-1.5 py-0.5 text-[10px] bg-[var(--accent)] text-[var(--accent-ink)] border border-[var(--ink)]">
                      {badge}
                    </span>
                  )}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {activeValet && (
              <button
                type="button"
                onClick={() => setCallInModalOpen(true)}
                className="manga-btn manga-btn-surface px-2.5 py-1.5 text-xs"
                title="Call in another valet for an occasion"
              >
                <Users size={14} />
                <span className="font-mono-meta uppercase">
                  {activeValet.name}
                </span>
                <span className="hidden md:inline font-mono-meta text-[10px] opacity-70">
                  · Call In
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="manga-btn manga-btn-accent px-3 py-1.5 text-xs"
            >
              <MessageSquare size={14} />
              <span className="font-mono-meta uppercase">Valet</span>
            </button>
          </div>
        </div>

        {/* Called-in Banner */}
        {isCalledIn && activeValet && primaryValet && (
          <div className="border-t border-[var(--ink)] bg-[var(--accent)] text-[var(--accent-ink)] px-4 py-1.5">
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-2 text-xs font-mono-meta">
              <span>
                ON CALL: {activeValet.name.toUpperCase()}
                {calledInOccasion ? ` (${calledInOccasion})` : ''} — Primary:{' '}
                {primaryValet.name}
              </span>
              <button
                type="button"
                onClick={() => callInValet(null)}
                className="inline-flex items-center gap-1 underline cursor-pointer font-semibold"
              >
                <X size={12} /> Dismiss
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-5 sm:py-7">
        <Outlet />
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--ink)] bg-[var(--bg)] grid grid-cols-4">
        {navItems.map(({ to, label, Icon, badge }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-[10px] font-mono-meta uppercase no-underline relative ${
                isActive
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold'
                  : 'text-[var(--ink)]/70'
              }`
            }
          >
            <Icon size={17} />
            <span>{label}</span>
            {badge !== undefined && (
              <span className="absolute top-1.5 right-4 px-1 text-[9px] bg-[var(--accent)] text-[var(--accent-ink)] border border-[var(--ink)]">
                {badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-50 manga-panel bg-[var(--ink)] text-[var(--bg)] px-4 py-2 text-xs font-mono-meta">
          {toast}
        </div>
      )}

      <ChatDrawer />
      <ValetCallInModal />
    </div>
  );
}
