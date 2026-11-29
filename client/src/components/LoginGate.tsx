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
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg)]">
      <div className="tansu-modal max-w-md w-full p-6 sm:p-7 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" />
            <div>
              <h1 className="text-xl font-semibold tracking-tight m-0">
                Tansu
              </h1>
              <p className="text-xs text-muted m-0">
                Private wardrobe ledger
              </p>
            </div>
          </div>
          <div className="w-10 h-10 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-muted">
            <Lock size={16} />
          </div>
        </div>

        {previewValet && (
          <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)]">
            <div className="valet-portrait-well w-14 h-16 shrink-0 px-0.5 pt-0.5 pb-0 flex items-end justify-center">
              <img
                src={`/api/valets/${previewValet.id}/avatar/default`}
                alt={previewValet.name}
                className="valet-portrait-img w-full h-full object-contain object-bottom"
              />
            </div>
            <p className="text-sm text-muted leading-snug m-0">
              Enter your household password to open your closet.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">
              Password
            </label>
            <input
              type="password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="tansu-input px-3.5 py-2.5 text-sm"
            />
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="tansu-btn tansu-btn-primary w-full py-2.5 text-sm"
          >
            {submitting ? 'Verifying...' : 'Unlock Tansu'}
          </button>
        </form>
      </div>
    </div>
  );
}
