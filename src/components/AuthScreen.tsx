import { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { LogOut, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';
import { Button, NoticeBanner, Surface } from './ui.tsx';

interface AuthScreenProps {
  onSignedIn: () => Promise<void>;
  externalError?: string | null;
  signedInEmail?: string | null;
}

export function AuthScreen({ onSignedIn, externalError, signedInEmail }: AuthScreenProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      await onSignedIn();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setError('Browser blocked the sign-in popup. Please allow popups for this site and try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in with Google. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchGoogleAccount = async () => {
    setError(null);
    await signOut(auth);
  };

  const displayError = error || externalError;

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
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#15803D]">
                Multi-Branch Salon Accounting · Individual Role Logins
              </p>
              <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#111827] leading-tight">
                Clear daily operations and accurate P&amp;L across every branch.
              </h1>
              <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed max-w-md">
                Every Owner and Branch Manager signs in with their own Google account. Access is strictly scoped by role and assigned branch.
              </p>
            </div>

            <div className="flex items-start gap-2.5 pt-2 text-xs text-[#4B5563]">
              <ShieldCheck className="h-4 w-4 text-[#15803D] mt-0.5 shrink-0" />
              <span>Protected with verified Google Sign-In and branch-level Firestore security rules.</span>
            </div>
          </div>

          <Surface className="order-1 lg:order-2 lg:col-span-6 p-6 sm:p-8 flex flex-col justify-center space-y-5">
            <div>
              <h2 className="text-xl font-semibold text-[#111827]">
                Sign in with Google
              </h2>
              <p className="mt-1.5 text-xs text-[#6B7280] leading-relaxed">
                Sign in using your registered Owner or Branch Manager Google account.
              </p>
            </div>

            {displayError ? (
              <NoticeBanner tone="error">{displayError}</NoticeBanner>
            ) : null}

            <div className="space-y-3">
              <Button
                type="button"
                className="w-full min-h-[44px] justify-center gap-2.5"
                disabled={loading}
                onClick={handleGoogleSignIn}
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.18v2.73h5.27c-.23 1.24-.92 2.29-1.96 2.99v2.48h3.17c1.86-1.71 2.93-4.23 2.93-7.21 0-.69-.06-1.35-.23-1.99Z"
                  />
                  <path
                    fill="currentColor"
                    d="M12.17 22c2.65 0 4.88-.88 6.51-2.38l-3.17-2.48c-.88.59-2 1-3.34 1-2.57 0-4.74-1.73-5.52-4.06H3.38v2.56A9.99 9.99 0 0 0 12.17 22Z"
                  />
                  <path
                    fill="currentColor"
                    d="M6.65 14.08a6.03 6.03 0 0 1 0-3.83V7.69H3.38a10 10 0 0 0 0 8.95l3.27-2.56Z"
                  />
                  <path
                    fill="currentColor"
                    d="M12.17 6.19c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.04 3.24 14.81 2.33 12.17 2.33A9.99 9.99 0 0 0 3.38 7.69l3.27 2.56c.78-2.33 2.95-4.06 5.52-4.06Z"
                  />
                </svg>
                {loading ? 'Signing in…' : 'Continue with Google'}
              </Button>

              {signedInEmail ? (
                <button
                  type="button"
                  onClick={handleSwitchGoogleAccount}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs font-medium text-[#374151] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out from {signedInEmail}
                </button>
              ) : null}
            </div>

            <p className="pt-3 border-t border-[#E5E7EB] text-[11px] text-[#6B7280] leading-relaxed">
              Branch Managers: ask the Salon Owner to register your Google email under Branches &amp; Managers before signing in.
            </p>
          </Surface>
        </div>
      </main>
    </div>
  );
}
