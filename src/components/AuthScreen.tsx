import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { Building2, Eye, EyeOff, KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import {
  auth,
  formatFirebaseAuthError,
  sendAccountPasswordReset,
} from '../firebase.ts';
import { Button, Field, inputClass, NoticeBanner, Surface } from './ui.tsx';

export type LoginPortal = 'owner' | 'manager';

function readInitialPortal(): LoginPortal {
  if (typeof window === 'undefined') return 'owner';
  const params = new URLSearchParams(window.location.search);
  const queryPortal = params.get('portal')?.toLowerCase();
  if (queryPortal === 'manager') return 'manager';
  if (queryPortal === 'owner') return 'owner';
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (hash === 'manager') return 'manager';
  return 'owner';
}

interface AuthScreenProps {
  onBeforeSignIn: (portal: LoginPortal) => void;
  externalError?: string | null;
  signedInEmail?: string | null;
}

export function AuthScreen({
  onBeforeSignIn,
  externalError,
  signedInEmail,
}: AuthScreenProps) {
  const [portal, setPortal] = useState<LoginPortal>(readInitialPortal);
  const [mode, setMode] = useState<'login' | 'setup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const syncFromHash = () => {
      const next = readInitialPortal();
      setPortal(next);
      setMode('login');
      setError(null);
      setNotice(null);
    };
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const switchPortal = (nextPortal: LoginPortal) => {
    setPortal(nextPortal);
    setMode('login');
    setError(null);
    setNotice(null);
    setPassword('');
    setConfirmPassword('');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${nextPortal}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await sendAccountPasswordReset(normalizedEmail);
        setNotice(
          `Password reset link sent to ${normalizedEmail}. Check your inbox (and spam folder) to set a new password.`
        );
        setMode('login');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password) {
      setError('Please enter your password.');
      return;
    }

    if (mode === 'setup' && portal === 'owner') {
      if (password.length < 6) {
        setError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setLoading(true);
      onBeforeSignIn('owner');
      try {
        await createUserWithEmailAndPassword(auth, normalizedEmail, password);
      } catch (err) {
        setError(formatFirebaseAuthError(err, 'Unable to create Owner login.'));
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    onBeforeSignIn(portal);
    try {
      await signInWithEmailAndPassword(auth, normalizedEmail, password);
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Unable to sign in. Please check your email and password.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSignOutCurrent = async () => {
    setError(null);
    setNotice(null);
    await signOut(auth);
  };

  const displayError = error || externalError;
  const isOwnerPortal = portal === 'owner';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-[#E5E7EB] bg-white px-6 py-4 flex items-center justify-between gap-4">
        <span className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
          SalonLedger
        </span>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => switchPortal('owner')}
            className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
              isOwnerPortal
                ? 'bg-[#111827] text-white'
                : 'text-[#4B5563] hover:bg-[#F3F4F6]'
            }`}
          >
            Owner Login
          </button>
          <button
            type="button"
            onClick={() => switchPortal('manager')}
            className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
              !isOwnerPortal
                ? 'bg-[#15803D] text-white'
                : 'text-[#4B5563] hover:bg-[#F3F4F6]'
            }`}
          >
            Manager Login
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-6 lg:py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          <div className="order-2 lg:order-1 lg:col-span-6 flex flex-col justify-center space-y-5 px-1 sm:px-2">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#15803D]">
                Multi-Branch Salon Accounting · Separate Role Portals
              </p>
              <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#111827] leading-tight">
                {isOwnerPortal
                  ? 'Owner console for branches, payroll, and P&L reports.'
                  : 'Branch manager console for daily operations.'}
              </h1>
              <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed max-w-md">
                {isOwnerPortal
                  ? 'Manage every salon branch, create manager logins, review daily sales, and run monthly Profit & Loss statements.'
                  : 'Log daily sales, attendance, salon expenses, staff tips, and package incentives strictly for your assigned branch.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => switchPortal('owner')}
                className={`text-left rounded-xl border p-4 transition cursor-pointer ${
                  isOwnerPortal
                    ? 'border-[#111827] bg-white shadow-sm'
                    : 'border-[#E5E7EB] bg-white/60 hover:bg-white'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                  <ShieldCheck className="h-4 w-4 text-[#111827]" />
                  Owner Portal
                </div>
                <p className="mt-1 text-[11px] text-[#6B7280] leading-relaxed">
                  All branches, managers, payroll &amp; P&amp;L.
                </p>
              </button>
              <button
                type="button"
                onClick={() => switchPortal('manager')}
                className={`text-left rounded-xl border p-4 transition cursor-pointer ${
                  !isOwnerPortal
                    ? 'border-[#15803D] bg-white shadow-sm'
                    : 'border-[#E5E7EB] bg-white/60 hover:bg-white'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                  <Building2 className="h-4 w-4 text-[#15803D]" />
                  Manager Portal
                </div>
                <p className="mt-1 text-[11px] text-[#6B7280] leading-relaxed">
                  Assigned branch daily sales, staff &amp; expenses.
                </p>
              </button>
            </div>
          </div>

          <Surface className="order-1 lg:order-2 lg:col-span-6 p-6 sm:p-8 flex flex-col justify-center space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  {isOwnerPortal ? (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5 text-[#111827]" />
                      Owner Portal
                    </>
                  ) : (
                    <>
                      <Building2 className="h-3.5 w-3.5 text-[#15803D]" />
                      Branch Manager Portal
                    </>
                  )}
                </div>
                <h2 className="mt-1 text-xl font-semibold text-[#111827]">
                  {mode === 'reset'
                    ? 'Reset Password'
                    : mode === 'setup'
                      ? 'Set Up Owner Password'
                      : isOwnerPortal
                        ? 'Owner Sign In'
                        : 'Manager Sign In'}
                </h2>
                <p className="mt-1 text-xs text-[#6B7280] leading-relaxed">
                  {mode === 'reset'
                    ? 'Enter your registered email address and we will send a password reset link.'
                    : mode === 'setup'
                      ? 'First-time setup: create a password for your registered Owner email.'
                      : isOwnerPortal
                        ? 'Sign in with your Owner email and password.'
                        : 'Sign in with the email and password provided by your Salon Owner.'}
                </p>
              </div>
            </div>

            {displayError ? <NoticeBanner tone="error">{displayError}</NoticeBanner> : null}
            {notice ? <NoticeBanner tone="success">{notice}</NoticeBanner> : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <Field
                label={isOwnerPortal ? 'Owner Email' : 'Manager Email'}
                htmlFor="auth-email"
              >
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={isOwnerPortal ? 'owner@example.com' : 'manager@example.com'}
                  className={inputClass}
                />
              </Field>

              {mode !== 'reset' ? (
                <Field
                  label="Password"
                  htmlFor="auth-password"
                >
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'setup' ? 'Minimum 6 characters' : 'Enter your password'}
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#111827] cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </Field>
              ) : null}

              {mode === 'setup' && isOwnerPortal ? (
                <Field label="Confirm Password" htmlFor="auth-confirm-password">
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className={inputClass}
                  />
                </Field>
              ) : null}

              <Button
                type="submit"
                className={`w-full min-h-[44px] justify-center gap-2 ${
                  !isOwnerPortal ? 'bg-[#15803D] hover:bg-[#166534]' : ''
                }`}
                disabled={loading}
              >
                {mode === 'reset' ? (
                  <KeyRound className="h-4 w-4" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                {loading
                  ? mode === 'reset'
                    ? 'Sending link…'
                    : mode === 'setup'
                      ? 'Creating Owner login…'
                      : 'Signing in…'
                  : mode === 'reset'
                    ? 'Send Reset Link'
                    : mode === 'setup'
                      ? 'Create Owner Account'
                      : isOwnerPortal
                        ? 'Sign In as Owner'
                        : 'Sign In as Manager'}
              </Button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              {mode === 'login' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setMode('reset');
                    }}
                    className="text-[#4B5563] hover:text-[#111827] underline underline-offset-2 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                  {isOwnerPortal ? (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setMode('setup');
                      }}
                      className="text-[#15803D] hover:text-[#166534] font-medium cursor-pointer"
                    >
                      First-time Owner setup
                    </button>
                  ) : null}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('login');
                  }}
                  className="text-[#4B5563] hover:text-[#111827] underline underline-offset-2 cursor-pointer"
                >
                  Back to {isOwnerPortal ? 'Owner' : 'Manager'} Sign In
                </button>
              )}
            </div>

            {signedInEmail ? (
              <button
                type="button"
                onClick={handleSignOutCurrent}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs font-medium text-[#374151] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out from {signedInEmail}
              </button>
            ) : null}

            <p className="pt-3 border-t border-[#E5E7EB] text-[11px] text-[#6B7280] leading-relaxed">
              {isOwnerPortal ? (
                <>
                  Branch Manager?{' '}
                  <button
                    type="button"
                    onClick={() => switchPortal('manager')}
                    className="font-medium text-[#15803D] hover:underline cursor-pointer"
                  >
                    Open the Manager Login screen
                  </button>
                  .
                </>
              ) : (
                <>
                  Need your password? Ask the Salon Owner to add your login or send a reset link from Branches &amp; Managers.{' '}
                  <button
                    type="button"
                    onClick={() => switchPortal('owner')}
                    className="font-medium text-[#111827] hover:underline cursor-pointer"
                  >
                    Owner Login
                  </button>
                  .
                </>
              )}
            </p>
          </Surface>
        </div>
      </main>
    </div>
  );
}
