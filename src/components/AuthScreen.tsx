import React, { useEffect, useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import type { User, UserRole } from '../types.ts';
import { apiRequest, setMemoryToken } from '../lib/api.ts';
import { Button, Field, inputClass, NoticeBanner, Surface } from './ui.tsx';

export interface DemoAccount {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  branchNames: string[];
}

interface AuthScreenProps {
  needsInitialSetup: boolean;
  allowDemoLogin: boolean;
  onAuthenticated: (user: User) => void;
}

type AuthMode = 'setup' | 'login' | 'reset';

export function AuthScreen({ needsInitialSetup, allowDemoLogin, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(needsInitialSetup ? 'setup' : 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoadingId, setDemoLoadingId] = useState<string | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!allowDemoLogin) return;
    let active = true;
    apiRequest<{ accounts: DemoAccount[] }>('/api/auth/demo-accounts')
      .then((res) => {
        if (active) setDemoAccounts(res.accounts);
      })
      .catch(() => {
        // Ignore if disabled
      });
    return () => {
      active = false;
    };
  }, [allowDemoLogin]);

  const enterDemoAccount = async (accountId: string) => {
    setError(null);
    setDemoLoadingId(accountId);
    try {
      const res = await apiRequest<{ user: User; token: string }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ userId: accountId }),
      });
      setMemoryToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enter account.');
    } finally {
      setDemoLoadingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'setup') {
        const res = await apiRequest<{ user: User; token: string }>('/api/auth/setup', {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password }),
        });
        setMemoryToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'login') {
        const res = await apiRequest<{ user: User; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setMemoryToken(res.token);
        onAuthenticated(res.user);
      } else {
        await apiRequest<{ ok: boolean }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email, token: resetToken, newPassword: password }),
        });
        setNotice('Password updated. You can now sign in with your new password.');
        setMode('login');
        setPassword('');
        setResetToken('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-[#E5E7EB] bg-white px-6 py-4 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
          SalonLedger
        </span>
        <span className="text-xs text-[#6B7280] whitespace-nowrap">
          Operations &amp; Finance Console
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-6 lg:py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          <div className="order-2 lg:order-1 lg:col-span-6 flex flex-col justify-center space-y-5 px-1 sm:px-2">
            <div className="hidden lg:block space-y-5">
              <p className="text-xs font-medium text-[#15803D]">
                Local Workflow Mode · Multi-Branch Salon Accounting
              </p>
              <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#111827] leading-tight">
                Clear daily operations and accurate P&amp;L across every branch.
              </h1>
              <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed max-w-md">
                Manage Owner and Branch Manager workflows cleanly. Owners create branches and managers, review daily logs, and run monthly P&amp;L reports; managers submit end-of-day tasks for their branch.
              </p>
            </div>

            {allowDemoLogin && demoAccounts.length > 0 ? (
              <Surface className="p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#111827]">Quick Local Access</p>
                  <span className="text-[11px] text-[#6B7280]">Workspace accounts</span>
                </div>
                <div className="divide-y divide-[#E5E7EB]">
                  {demoAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={demoLoadingId !== null}
                      onClick={() => enterDemoAccount(acc.id)}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] rounded-md px-2 transition-colors cursor-pointer disabled:opacity-60 min-h-[44px]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#111827] truncate">{acc.fullName}</p>
                        <p className="text-xs text-[#6B7280] truncate">
                          {acc.role === 'OWNER' ? 'Owner' : 'Manager'} ·{' '}
                          {acc.branchNames.join(', ') || 'No branch assigned'}
                        </p>
                        <p className="text-[11px] font-mono text-[#6B7280] truncate">
                          {acc.email}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] whitespace-nowrap shrink-0">
                        {demoLoadingId === acc.id ? 'Opening…' : 'Enter'}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  ))}
                </div>
              </Surface>
            ) : null}

            <div className="hidden lg:flex pt-1 items-start gap-2.5 text-xs text-[#4B5563]">
              <ShieldCheck className="h-4 w-4 text-[#15803D] mt-0.5 shrink-0" />
              <span>All records persist locally in this workspace.</span>
            </div>
          </div>

          <Surface className="order-1 lg:order-2 lg:col-span-6 p-5 sm:p-8 flex flex-col justify-center">
            <div className="mb-5">
              <h2 className="text-xl font-semibold text-[#111827]">
                {mode === 'setup'
                  ? 'Create Owner Account'
                  : mode === 'reset'
                    ? 'Reset Password'
                    : 'Sign In'}
              </h2>
              <p className="mt-1 text-xs text-[#6B7280]">
                {mode === 'setup'
                  ? 'Complete first-run setup to claim the Owner account and unlock all modules.'
                  : mode === 'reset'
                    ? 'Enter your username or email and the one-time reset token issued by your Salon Owner.'
                    : 'Use your generated username & password, or pick a local role on the left.'}
              </p>
            </div>

            {error ? (
              <div className="mb-4">
                <NoticeBanner tone="error">{error}</NoticeBanner>
              </div>
            ) : null}
            {notice ? (
              <div className="mb-4">
                <NoticeBanner tone="success">{notice}</NoticeBanner>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'setup' ? (
                <Field label="Full Name" htmlFor="auth-name">
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Priya Sundaram"
                    className={inputClass}
                  />
                </Field>
              ) : null}

              <Field label={mode === 'setup' ? 'Email Address' : 'Username or Email'} htmlFor="auth-email">
                <input
                  id="auth-email"
                  type={mode === 'setup' ? 'email' : 'text'}
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={mode === 'setup' ? 'name@yoursalon.in' : 'e.g. rahul.2345 or name@yoursalon.in'}
                  className={inputClass}
                />
              </Field>

              {mode === 'reset' ? (
                <Field label="Reset Token" htmlFor="auth-token">
                  <input
                    id="auth-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste token from Owner"
                    className={`${inputClass} font-mono`}
                  />
                </Field>
              ) : null}

              <Field
                label={mode === 'reset' ? 'New Password' : 'Password'}
                htmlFor="auth-password"
                hint={mode === 'setup' || mode === 'reset' ? 'Minimum 8 characters.' : undefined}
              >
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'login' ? 1 : 8}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={inputClass}
                />
              </Field>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading
                  ? 'Please wait...'
                  : mode === 'setup'
                    ? 'Complete Setup & Open Dashboard'
                    : mode === 'reset'
                      ? 'Set New Password'
                      : 'Sign In'}
              </Button>
            </form>

            {!needsInitialSetup ? (
              <div className="mt-5 pt-4 border-t border-[#E5E7EB] flex items-center justify-between text-xs">
                {mode === 'login' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                    }}
                    className="text-[#15803D] hover:underline font-medium cursor-pointer"
                  >
                    Have a reset token?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="text-[#15803D] hover:underline font-medium cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                )}
                <span className="text-[#6B7280]">Role-based session</span>
              </div>
            ) : null}
          </Surface>
        </div>
      </main>
    </div>
  );
}
