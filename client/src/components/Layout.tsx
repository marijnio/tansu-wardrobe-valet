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
  Undo2,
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
    dismissToast,
    floatingDockActive,
  } = useValet();

  const navItems = [
    { to: '/', label: 'Today', Icon: Sparkles },
    { to: '/closet', label: 'Wardrobe', Icon: LayoutGrid },
    {
      to: '/care',
      label: 'Laundry & Care',
      mobileLabel: 'Care',
      Icon: HeartHandshake,
      badge: careBadgeCount > 0 ? careBadgeCount : undefined,
    },
    { to: '/settings', label: 'Settings', Icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col pb-20 sm:pb-0">
      {/* Sticky Quiet Utility Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-white/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <NavLink
              to="/"
              className="no-underline text-[var(--ink)] flex items-center gap-2.5"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" />
              <span className="font-semibold text-base tracking-tight">
                Tansu
              </span>
            </NavLink>

            {/* Desktop Nav Pills */}
            <nav className="hidden sm:flex items-center gap-1">
              {navItems.map(({ to, label, badge }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    `px-3.5 py-1.5 rounded-full text-xs font-medium no-underline transition-colors flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold'
                        : 'text-muted hover:text-[var(--ink)] hover:bg-[var(--bg)]'
                    }`
                  }
                >
                  <span>{label}</span>
                  {badge !== undefined && (
                    <span className="px-1.5 py-0.5 rounded-full text-[11px] leading-none bg-[var(--accent)] text-[var(--accent-ink)] tabular-nums">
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
                className="tansu-btn tansu-btn-secondary px-3.5 py-1.5 text-xs"
                title="Call in another valet for an occasion"
              >
                <Users size={13} />
                <span>{activeValet.name}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="tansu-btn tansu-btn-primary px-4 py-1.5 text-xs"
            >
              <MessageSquare size={13} />
              <span>Chat</span>
            </button>
          </div>
        </div>

        {/* Called-in Banner */}
        {isCalledIn && activeValet && primaryValet && (
          <div className="border-t border-[var(--border)] bg-[var(--accent-soft)] px-4 sm:px-6 py-2">
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 text-[var(--ink)]">
                <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />
                <span>
                  <strong>{activeValet.name}</strong> is on call
                  {calledInOccasion ? ` for ${calledInOccasion}` : ''} · Primary:{' '}
                  {primaryValet.name}
                </span>
              </span>
              <button
                type="button"
                onClick={() => callInValet(null)}
                className="inline-flex items-center gap-1 font-medium text-[var(--ink)] hover:opacity-75 cursor-pointer"
              >
                <X size={13} /> Return
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <Outlet />
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border)] bg-white/95 backdrop-blur-sm grid grid-cols-4">
        {navItems.map(({ to, label, mobileLabel, Icon, badge }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-xs no-underline relative ${
                isActive ? 'text-[var(--ink)] font-semibold' : 'text-muted'
              }`
            }
          >
            <Icon size={18} />
            <span>{mobileLabel ?? label}</span>
            {badge !== undefined && (
              <span className="absolute top-1.5 right-4 px-1.5 py-0.5 rounded-full text-[10px] leading-none bg-[var(--accent)] text-[var(--accent-ink)] tabular-nums">
                {badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 z-50 rounded-full bg-[var(--ink)] text-white text-xs font-medium shadow-lg flex items-center gap-2.5 max-w-[calc(100vw-2rem)] ${
            toast.action ? 'pl-4 pr-2.5 py-2' : 'px-5 py-2.5'
          } ${
            floatingDockActive
              ? 'bottom-40 sm:bottom-24'
              : 'bottom-20 sm:bottom-6'
          }`}
        >
          <span className="truncate">{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.action?.onClick;
                dismissToast();
                if (fn) void fn();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer border-0 shrink-0 transition-colors"
            >
              <Undo2 size={12} />
              <span>{toast.action.label}</span>
            </button>
          )}
          {toast.action && (
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Dismiss notification"
              className="w-6 h-6 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 cursor-pointer bg-transparent border-0 shrink-0 transition-colors"
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      <ChatDrawer />
      <ValetCallInModal />
    </div>
  );
}
