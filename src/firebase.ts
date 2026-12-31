import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// CRITICAL: Always pass the dedicated firestoreDatabaseId explicitly
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export const MANAGER_AUTH_DOMAIN = 'manager.salonledger.app';
const MANAGER_USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeManagerUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function isValidManagerUsername(raw: string): boolean {
  return MANAGER_USERNAME_RE.test(normalizeManagerUsername(raw));
}

export function isSyntheticManagerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${MANAGER_AUTH_DOMAIN}`);
}

export function managerUsernameToAuthEmail(username: string): string {
  return `${normalizeManagerUsername(username)}@${MANAGER_AUTH_DOMAIN}`;
}

export function authEmailToManagerUsername(email: string): string {
  const lower = email.trim().toLowerCase();
  if (isSyntheticManagerEmail(lower)) {
    return lower.slice(0, -(MANAGER_AUTH_DOMAIN.length + 1));
  }
  return lower;
}

export function resolveManagerLoginIdentifier(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (trimmed.includes('@')) return trimmed;
  return managerUsernameToAuthEmail(trimmed);
}

export function formatLoginLabel(user: { role: string; username?: string; email: string }): string {
  if (user.role === 'MANAGER') {
    if (isSyntheticManagerEmail(user.email)) {
      return user.username || authEmailToManagerUsername(user.email);
    }
    return user.username ? `${user.username} · ${user.email}` : user.email;
  }
  return user.email;
}

function getSecondaryAuth() {
  const name = 'salonledger-manager-provisioning';
  const secondaryApp = getApps().find((a) => a.name === name) ?? initializeApp(firebaseConfig, name);
  return getAuth(secondaryApp);
}

export function formatFirebaseAuthError(err: unknown, fallback: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Email/Password sign-in is not enabled yet in Firebase Console. Go to Authentication → Sign-in method → Email/Password, enable it, and save.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid username/email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid username or email address.';
    case 'auth/email-already-in-use':
      return 'An account with this username or email already exists.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This login account has been disabled. Contact the Salon Owner.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    default:
      return err instanceof Error && err.message ? err.message : fallback;
  }
}

/**
 * Provisions a Firebase Auth login for a branch manager using an isolated
 * secondary Firebase App instance so the Owner stays signed in.
 */
export async function createManagerAuthAccount(
  authEmailOrUsername: string,
  password: string
): Promise<'created' | 'already-exists'> {
  const secondaryAuth = getSecondaryAuth();
  const authEmail = resolveManagerLoginIdentifier(authEmailOrUsername);
  try {
    await createUserWithEmailAndPassword(secondaryAuth, authEmail, password);
    await signOut(secondaryAuth);
    return 'created';
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'auth/email-already-in-use') {
      return 'already-exists';
    }
    throw new Error(formatFirebaseAuthError(err, 'Could not create manager login account.'));
  }
}

export async function sendAccountPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err, 'Could not send password reset email.'));
  }
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested || typeof window === 'undefined') return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
