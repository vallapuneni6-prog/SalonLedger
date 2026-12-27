import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { Eye, EyeOff, Lock, LogOut, User as UserIcon } from 'lucide-react';
import {
  auth,
  formatFirebaseAuthError,
  sendAccountPasswordReset,
} from '../firebase.ts';
import { NoticeBanner } from './ui.tsx';

export type LoginPortal = 'owner' | 'manager';

function readInitialPortal(): LoginPortal {
  if (typeof window === 'undefined') return 'manager';
  const params = new URLSearchParams(window.location.search);
  const queryPortal = params.get('portal')?.toLowerCase();
  if (queryPortal === 'owner') return 'owner';
  if (queryPortal === 'manager') return 'manager';
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (hash === 'owner') return 'owner';
  return 'manager';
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
      setError(
        formatFirebaseAuthError(err, 'Unable to sign in. Please check your email and password.')
      );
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

  const iconInputClass =
    'w-full h-11 rounded-xl border border-[#CBD5E1] bg-white pl-10 pr-3.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#32545E]/25 focus:border-[#32545E] transition';

  return (
    <div className="min-h-screen bg-[#F6F4EC] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[440px] flex flex-col items-center">
        {/* Centered Brand Emblem & Heading */}
        <div className="flex flex-col items-center text-center mb-6">
          <div
            className="h-12 w-12 rounded-2xl bg-[#32545E] flex items-center justify-center shadow-sm mb-3.5"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 28 28"
              fill="none"
              className="h-7 w-7 text-[#E5C97B]"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M14 4L23 9.2V18.8L14 24L5 18.8V9.2L14 4Z"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <path
                d="M5 9.2L14 14.4L23 9.2"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <path
                d="M14 14.4V24"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#0F172A]">
            SalonLedger
          </h1>
          <p className="mt-1.5 text-sm text-[#475569]">
            Select your role and sign in with your email and password.
          </p>
        </div>

        {/* Single Centered Sign-In Card */}
        <div className="w-full rounded-2xl border border-[#E6E2D6] bg-white p-6 sm:p-8 shadow-sm space-y-5">
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#475569]">Sign in as</p>
            <div
              className="grid grid-cols-2 gap-1 rounded-xl border border-[#EDE3B4] bg-[#FAF5DE] p-1"
              role="tablist"
              aria-label="Select sign-in role"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!isOwnerPortal}
                onClick={() => switchPortal('manager')}
                className={`rounded-lg py-2.5 text-sm font-medium transition whitespace-nowrap cursor-pointer ${
                  !isOwnerPortal
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                Salon Manager
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isOwnerPortal}
                onClick={() => switchPortal('owner')}
                className={`rounded-lg py-2.5 text-sm font-medium transition whitespace-nowrap cursor-pointer ${
                  isOwnerPortal
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                Salon Owner
              </button>
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              {mode === 'reset'
                ? 'Enter your registered email address to receive a password reset link.'
                : mode === 'setup'
                  ? 'First-time setup: create a password for your Salon Owner email.'
                  : isOwnerPortal
                    ? 'Enter your Salon Owner email and password to manage all branches.'
                    : 'Enter the Email and Password shared by your Salon Owner.'}
            </p>
          </div>

          {displayError ? <NoticeBanner tone="error">{displayError}</NoticeBanner> : null}
          {notice ? <NoticeBanner tone="success">{notice}</NoticeBanner> : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-sm font-medium text-[#1E293B]">
                Email
              </label>
              <div className="relative">
                <UserIcon
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]"
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={isOwnerPortal ? 'e.g. owner@salon.com' : 'e.g. manager@salon.com'}
                  className={iconInputClass}
                />
              </div>
            </div>

            {mode !== 'reset' ? (
              <div className="space-y-1.5">
                <label htmlFor="auth-password" className="block text-sm font-medium text-[#1E293B]">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'setup' ? 'Minimum 6 characters' : 'Enter password'}
                    className={`${iconInputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            ) : null}

            {mode === 'setup' && isOwnerPortal ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-sm font-medium text-[#1E293B]"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className={iconInputClass}
                  />
                </div>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl bg-[#32545E] hover:bg-[#27434B] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer mt-1"
            >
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
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            {mode === 'login' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('reset');
                  }}
                  className="text-[#475569] hover:text-[#0F172A] underline underline-offset-2 cursor-pointer"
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
                    className="font-medium text-[#32545E] hover:text-[#27434B] cursor-pointer"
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
                className="text-[#475569] hover:text-[#0F172A] underline underline-offset-2 cursor-pointer"
              >
                Back to {isOwnerPortal ? 'Owner' : 'Manager'} Sign In
              </button>
            )}
          </div>

          {signedInEmail ? (
            <button
              type="button"
              onClick={handleSignOutCurrent}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E6E2D6] px-3 py-2 text-xs font-medium text-[#334155] hover:bg-[#FBF9F2] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out from {signedInEmail}
            </button>
          ) : null}
        </div>

        {/* Footer Sync Caption */}
        <p className="mt-5 text-center text-xs text-[#64748B]">
          Both Manager and Owner views sync live with your cloud Firestore database.
        </p>
      </div>
    </div>
  );
}
