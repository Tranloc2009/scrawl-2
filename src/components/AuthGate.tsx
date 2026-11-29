import React, { useState } from 'react';
import { Lock, ShieldCheck, ArrowRight } from 'lucide-react';
import { scoutApi, setAuthToken } from '../services/api';
import type { AuthStatus, AuthUser } from '../types/scout';

interface AuthGateProps {
  status: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthGate({ status, onAuthenticated }: AuthGateProps) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (status.setupRequired) {
        const res = await scoutApi.claimAdmin({ email, displayName, password });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await scoutApi.login({ email, password });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-[#F8F7F4] dark:bg-[#111210]">
      <div className="w-full max-w-md bg-white dark:bg-[#191B18] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-xl p-8">
        <div className="mb-8">
          <p className="text-xs font-medium tracking-wide text-[#4A5D4E] dark:text-[#8BA88E] mb-2">
            Localfit Scout Engine
          </p>
          <h1 className="text-3xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC]">
            {status.setupRequired ? 'Claim Administrator Access' : 'Operator Sign In'}
          </h1>
          <p className="mt-2 text-sm text-[#63615B] dark:text-[#9C9A92] leading-relaxed">
            {status.setupRequired
              ? 'Create the initial administrator account to secure discovery campaigns, crawler jobs, and Localfit exports.'
              : 'Authenticate to access the independent fashion discovery and data validation workspace.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {status.setupRequired && (
            <div>
              <label htmlFor="scout-name" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1.5">
                Full name
              </label>
              <input
                id="scout-name"
                type="text"
                required
                minLength={2}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Editorial Operations Lead"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg text-[#141413] dark:text-[#F2F1EC] focus:outline-none focus:border-[#4A5D4E] dark:focus:border-[#8BA88E]"
              />
            </div>
          )}

          <div>
            <label htmlFor="scout-email" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1.5">
              Work email
            </label>
            <input
              id="scout-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ops@localfit.vn"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg text-[#141413] dark:text-[#F2F1EC] focus:outline-none focus:border-[#4A5D4E] dark:focus:border-[#8BA88E]"
            />
          </div>

          <div>
            <label htmlFor="scout-password" className="block text-xs font-medium text-[#141413] dark:text-[#F2F1EC] mb-1.5">
              {status.setupRequired ? 'Administrator password (min 8 chars)' : 'Password'}
            </label>
            <input
              id="scout-password"
              type="password"
              required
              minLength={status.setupRequired ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8F7F4] dark:bg-[#111210] border border-[#DCD9D0] dark:border-[#2E312C] rounded-lg text-[#141413] dark:text-[#F2F1EC] focus:outline-none focus:border-[#4A5D4E] dark:focus:border-[#8BA88E]"
            />
          </div>

          {error && (
            <div role="alert" className="text-xs text-[#B42318] dark:text-[#FCA5A5] bg-[#FEF3F2] dark:bg-[#3A1614] border border-[#FECDCA] dark:border-[#5C2320] rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#4A5D4E] hover:bg-[#3A4B3E] dark:bg-[#5E7663] dark:hover:bg-[#4E6453] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {status.setupRequired ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>{submitting ? 'Verifying...' : status.setupRequired ? 'Claim Admin & Open Workspace' : 'Sign In'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#E5E3DC] dark:border-[#2A2D28] text-xs text-[#63615B] dark:text-[#9C9A92]">
          {status.envOverrideActive
            ? 'Environment passcode override is active on this server.'
            : 'Credentials are hashed server-side with scrypt and sessions stay strictly in memory.'}
        </div>
      </div>
    </div>
  );
}
