import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../api/client';
import { useValet } from '../context/ValetContext';

export function LoginGate() {
  const { refreshAuth, valets } = useValet();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const previewValet = valets[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.login(password);
      await refreshAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 screentone-bg">
      <div className="manga-panel max-w-md w-full p-6 bg-[var(--bg)]">
        <div className="flex items-center justify-between pb-4 mb-4 hairline-b">
          <div>
            <p className="font-mono-meta text-xs uppercase tracking-widest opacity-70 m-0">
              SELF-HOSTED WARDROBE LEDGER
            </p>
            <h1 className="text-2xl font-bold tracking-tight mt-1 mb-0">
              TANSU // LOCKED
            </h1>
          </div>
          <div className="w-10 h-10 border border-[var(--ink)] bg-[var(--surface)] flex items-center justify-center">
            <Lock size={18} />
          </div>
        </div>

        {previewValet && (
          <div className="flex items-center gap-3 mb-5 p-3 border border-[var(--ink)] bg-[var(--surface)]">
            <img
              src={`/api/valets/${previewValet.id}/avatar/judging`}
              alt={previewValet.name}
              className="w-14 h-15 border border-[var(--ink)] bg-[var(--bg)]"
            />
            <p className="text-sm m-0">
              Enter your household password to open the closet ledger.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block font-mono-meta text-xs uppercase mb-1">
              Password
            </label>
            <input
              type="password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2.5 border border-[var(--ink)] bg-[var(--bg)] text-sm focus:outline-none"
            />
          </div>

          {error && (
            <div className="p-2.5 border border-[var(--ink)] bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-mono-meta">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="manga-btn manga-btn-accent w-full py-2.5 text-sm uppercase tracking-wide"
          >
            {submitting ? 'Verifying...' : 'Unlock Tansu'}
          </button>
        </form>
      </div>
    </div>
  );
}
