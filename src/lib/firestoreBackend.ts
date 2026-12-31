import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  isSyntheticManagerEmail,
  isValidManagerUsername,
  managerUsernameToAuthEmail,
  normalizeManagerUsername,
} from '../firebase.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  Branch,
  CashBalanceSummary,
  DailySaleRecord,
  DashboardResponse,
  ExpenseCategory,
  ExpenseRecord,
  IncentiveSetting,
  MonthlyOpeningBalance,
  PackageIncentiveRecord,
  PaymentMode,
  PnLBreakdown,
  PnLGroup,
  PnLManualExpense,
  SavedPnLReport,
  StaffMember,
  StaffTipRecord,
  User,
  UserRole,
} from '../types.ts';
import { ApiError } from './apiError.ts';
import { handleFirestoreError, OperationType } from './firestoreErrors.ts';

export const OWNER_EMAIL = 'vallapuneni6@gmail.com';
const DEFAULT_INCENTIVE_PCT = 5;
const FLAT_OT_RATE_PER_HOUR = 50;
const COLLECTION_LIMIT = 500;

interface SessionContext {
  authUid: string;
  authEmail: string;
  role: UserRole;
  ownerUid: string;
  actorUserId: string;
  branchIds: string[];
}

interface FirestoreSnapshot {
  ownerUid: string;
  role: UserRole;
  actorUserId: string;
  users: User[];
  branches: Branch[];
  staff: StaffMember[];
  attendance: AttendanceRecord[];
  expenseCategories: ExpenseCategory[];
  expenses: ExpenseRecord[];
  staffTips: StaffTipRecord[];
  incentiveSettings: IncentiveSetting[];
  packageIncentives: PackageIncentiveRecord[];
  dailySales: DailySaleRecord[];
  monthlyOpeningBalances: MonthlyOpeningBalance[];
  pnlManualExpenses: PnLManualExpense[];
  savedPnLReports: SavedPnLReport[];
}

const DEFAULT_EXPENSE_CATEGORIES: Array<{
  id: string;
  name: string;
  pnlGroup: PnLGroup;
  isOperatingExpense: boolean;
  allowedRole: UserRole;
}> = [
  { id: '22222222-2222-4222-8222-222222222201', name: 'Rent', pnlGroup: 'Rent', isOperatingExpense: true, allowedRole: 'OWNER' },
  { id: '22222222-2222-4222-8222-222222222202', name: 'Electricity', pnlGroup: 'Electricity', isOperatingExpense: true, allowedRole: 'OWNER' },
  { id: '22222222-2222-4222-8222-222222222203', name: 'Water', pnlGroup: 'Water', isOperatingExpense: true, allowedRole: 'OWNER' },
  { id: '22222222-2222-4222-8222-222222222204', name: 'Internet', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'OWNER' },
  { id: '22222222-2222-4222-8222-222222222207', name: 'Products', pnlGroup: 'Products', isOperatingExpense: true, allowedRole: 'OWNER' },
  { id: '22222222-2222-4222-8222-222222222210', name: 'Marketing', pnlGroup: 'Marketing', isOperatingExpense: true, allowedRole: 'OWNER' },
  { id: '22222222-2222-4222-8222-222222222212', name: 'Owner Withdrawals', pnlGroup: 'Owner Withdrawals', isOperatingExpense: false, allowedRole: 'OWNER' },
  { id: '22222222-2222-4222-8222-222222222213', name: 'Milk', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222214', name: 'Water Bottles', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222215', name: 'Kitchen Utilities', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222216', name: 'Daily Products', pnlGroup: 'Products', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222217', name: 'Tea & Refreshments', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222218', name: 'Laundry & Towels', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222219', name: 'Stationery & Printing', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222209', name: 'Housekeeping', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222208', name: 'Maintenance', pnlGroup: 'Maintenance', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222205', name: 'Staff Salary', pnlGroup: 'Staff Salaries', isOperatingExpense: true, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222206', name: 'Staff Advances', pnlGroup: 'Staff Advances', isOperatingExpense: false, allowedRole: 'MANAGER' },
  { id: '22222222-2222-4222-8222-222222222211', name: 'Miscellaneous', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER' },
];

const EXCLUDED_FROM_SALON_EXPENSES = new Set([
  'Staff Advances',
  'Owner Withdrawals',
  'Rent',
  'Electricity',
  'Maintenance',
  'Marketing',
  'Products',
  'Staff Salaries',
  'Staff Incentives',
]);

const EMAIL_RE = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;

let currentSession: SessionContext | null = null;
let cachedSnapshot: FirestoreSnapshot | null = null;
let inflightSnapshotPromise: Promise<FirestoreSnapshot> | null = null;
let initDoneForUid: string | null = null;

export function resetFirestoreSession(): void {
  currentSession = null;
  cachedSnapshot = null;
  inflightSnapshotPromise = null;
  initDoneForUid = null;
}

export function invalidateSnapshotCache(): void {
  cachedSnapshot = null;
}

export function isAuthorizedOwnerEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.trim().toLowerCase() === OWNER_EMAIL);
}

function roundMoney(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

function calculateOtIncentive(_monthlySalary: number, otHours: number): number {
  if (!otHours || otHours <= 0) return 0;
  return roundMoney(otHours * FLAT_OT_RATE_PER_HOUR);
}

function newId(): string {
  return crypto.randomUUID();
}

function todayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function monthStartStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function isIsoDate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function isMonthKey(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}$/.test(val);
}

function isValidEmail(email: string): boolean {
  return email.length >= 3 && email.length <= 160 && EMAIL_RE.test(email);
}

function isWeekendISO(isoDate: string): boolean {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return false;
  const day = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getDay();
  return day === 0 || day === 6;
}

function getMonthKeysInRange(startDate: string, endDate: string): string[] {
  const startMonth = startDate.slice(0, 7);
  const endMonth = endDate.slice(0, 7);
  if (startMonth > endMonth) return [startMonth];
  const [sy, sm] = startMonth.split('-').map(Number);
  const [ey, em] = endMonth.split('-').map(Number);
  if (!sy || !sm || !ey || !em) return [startMonth];
  const keys: string[] = [];
  let y = sy;
  let m = sm;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 120) {
    keys.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return keys;
}

function clampStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function normalizeDoc<T>(data: Record<string, unknown>, id: string): T {
  const { ownerUid: _ownerUid, ...rest } = data;
  return {
    ...rest,
    id: typeof rest['id'] === 'string' ? rest['id'] : id,
    createdAt: toIsoString(rest['createdAt']),
    updatedAt: toIsoString(rest['updatedAt']),
  } as T;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

function generateUniqueBranchCode(snap: FirestoreSnapshot, name: string): string {
  const prefix = name.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 4) || 'BR';
  let candidate = `${prefix}-${Math.floor(100 + Math.random() * 900)}`;
  while (snap.branches.some((b) => b.code.toUpperCase() === candidate)) {
    candidate = `${prefix}-${Math.floor(100 + Math.random() * 900)}`;
  }
  return candidate.slice(0, 24);
}

function generateUniqueUsernameFromEmail(email: string): string {
  return email.split('@')[0]?.replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase().slice(0, 64) || 'manager';
}

function getManagerAccessKey(user: { username?: string; email: string }): string {
  const email = user.email.trim().toLowerCase();
  if (isValidEmail(email)) return email;
  if (user.username && isValidManagerUsername(user.username)) {
    return managerUsernameToAuthEmail(user.username);
  }
  return '';
}

async function ensureOwnerWorkspaceInitialized(uid: string, email: string, displayName: string): Promise<void> {
  if (initDoneForUid === uid) return;

  // 1. Ensure /admins/{uid} exists
  const adminRef = doc(db, 'admins', uid);
  try {
    const adminSnap = await getDoc(adminRef);
    if (!adminSnap.exists()) {
      await setDoc(adminRef, {
        email,
        role: 'OWNER',
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${uid}`);
  }

  // 2. Ensure Owner profile /users/{uid} exists and backfill /managerAccess for any existing managers
  try {
    const usersSnap = await getDocs(
      query(collection(db, 'users'), where('ownerUid', '==', uid), limit(COLLECTION_LIMIT))
    );
    const hasOwnerDoc = usersSnap.docs.some((d) => d.id === uid);
    if (!hasOwnerDoc) {
      await setDoc(doc(db, 'users', uid), {
        id: uid,
        ownerUid: uid,
        username: generateUniqueUsernameFromEmail(email),
        email: email.slice(0, 160),
        fullName: displayName,
        mobile: '',
        salary: 0,
        target: 0,
        role: 'OWNER',
        branchIds: [],
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Backfill /managerAccess docs for any pre-existing MANAGER accounts with valid emails
    const accessSnap = await getDocs(
      query(collection(db, 'managerAccess'), where('ownerUid', '==', uid), limit(COLLECTION_LIMIT))
    );
    const existingAccessEmails = new Set(accessSnap.docs.map((d) => d.id.toLowerCase()));
    for (const d of usersSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (data['role'] !== 'MANAGER') continue;
      const mgrEmail = typeof data['email'] === 'string' ? data['email'].trim().toLowerCase() : '';
      if (!isValidEmail(mgrEmail) || existingAccessEmails.has(mgrEmail)) continue;
      await setDoc(doc(db, 'managerAccess', mgrEmail), {
        email: mgrEmail,
        userId: d.id,
        ownerUid: uid,
        branchIds: Array.isArray(data['branchIds']) ? (data['branchIds'] as string[]).slice(0, 50) : [],
        isActive: Boolean(data['isActive']),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  // 3. Seed default 19 expense categories + 5% default incentive setting once
  try {
    const existingCats = await getDocs(
      query(collection(db, 'expenseCategories'), where('ownerUid', '==', uid), limit(5))
    );
    if (existingCats.empty) {
      const batch = writeBatch(db);
      for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
        batch.set(doc(db, 'expenseCategories', cat.id), {
          id: cat.id,
          ownerUid: uid,
          name: cat.name,
          isDefault: true,
          pnlGroup: cat.pnlGroup,
          isOperatingExpense: cat.isOperatingExpense,
          allowedRole: cat.allowedRole,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const incId = '33333333-3333-4333-8333-333333333301';
      batch.set(doc(db, 'incentiveSettings', incId), {
        id: incId,
        ownerUid: uid,
        branchId: null,
        staffId: null,
        defaultPercentage: DEFAULT_INCENTIVE_PCT,
        effectiveFrom: '2026-01-01',
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'settings', 'init'), {
        initialized: true,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'expenseCategories');
  }

  initDoneForUid = uid;
}

export async function resolveAuthenticatedSession(expectedPortal?: 'owner' | 'manager'): Promise<SessionContext> {
  const current = auth.currentUser;
  if (!current || !current.email) {
    throw new ApiError('Please sign in with your email and password to continue.', 401);
  }

  const normalizedEmail = current.email.trim().toLowerCase();
  const displayName = clampStr(current.displayName || 'Venkat', 120) || 'Venkat';
  const isOwnerLogin = isAuthorizedOwnerEmail(normalizedEmail);

  if (expectedPortal === 'owner' && !isOwnerLogin) {
    throw new ApiError(
      'This account is not the Salon Owner login. Please sign in on the Manager Login screen.',
      403
    );
  }
  if (expectedPortal === 'manager' && isOwnerLogin) {
    throw new ApiError(
      'This is the Salon Owner account. Please sign in on the Owner Login screen.',
      403
    );
  }

  if (currentSession && currentSession.authUid === current.uid && currentSession.authEmail === normalizedEmail) {
    return currentSession;
  }

  // Owner login path
  if (isOwnerLogin) {
    await ensureOwnerWorkspaceInitialized(current.uid, normalizedEmail, displayName);
    currentSession = {
      authUid: current.uid,
      authEmail: normalizedEmail,
      role: 'OWNER',
      ownerUid: current.uid,
      actorUserId: current.uid,
      branchIds: [],
    };
    invalidateSnapshotCache();
    return currentSession;
  }

  // Individual Manager login path — strictly verified against /managerAccess/{email}
  if (!isValidEmail(normalizedEmail)) {
    throw new ApiError('Invalid email address.', 403);
  }

  let accessData: Record<string, unknown> | undefined;
  try {
    const accessSnap = await getDoc(doc(db, 'managerAccess', normalizedEmail));
    if (accessSnap.exists()) {
      accessData = accessSnap.data() as Record<string, unknown>;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `managerAccess/${normalizedEmail}`);
  }

  if (!accessData) {
    const label = isSyntheticManagerEmail(normalizedEmail)
      ? normalizedEmail.split('@')[0]
      : normalizedEmail;
    throw new ApiError(
      `No active Manager account found for "${label}". Ask the Salon Owner to add your login under Branches & Managers.`,
      403
    );
  }
  if (accessData['isActive'] !== true) {
    const label = isSyntheticManagerEmail(normalizedEmail)
      ? normalizedEmail.split('@')[0]
      : normalizedEmail;
    throw new ApiError(
      `Manager access for "${label}" is currently inactive. Contact the Salon Owner.`,
      403
    );
  }

  const ownerUid = typeof accessData['ownerUid'] === 'string' ? accessData['ownerUid'] : '';
  const userId = typeof accessData['userId'] === 'string' ? accessData['userId'] : '';
  const branchIds = Array.isArray(accessData['branchIds'])
    ? (accessData['branchIds'] as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];

  if (!ownerUid || !userId || branchIds.length === 0) {
    throw new ApiError(
      'Your manager account has no active branch assigned. Contact the Salon Owner.',
      403
    );
  }

  currentSession = {
    authUid: current.uid,
    authEmail: normalizedEmail,
    role: 'MANAGER',
    ownerUid,
    actorUserId: userId,
    branchIds,
  };
  invalidateSnapshotCache();
  return currentSession;
}

async function listOwnerCollection<T>(colName: string, ownerUid: string): Promise<T[]> {
  try {
    const q = query(
      collection(db, colName),
      where('ownerUid', '==', ownerUid),
      limit(COLLECTION_LIMIT)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDoc<T>(d.data() as Record<string, unknown>, d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function listBranchScopedCollection<T>(
  colName: string,
  ownerUid: string,
  branchIds: string[]
): Promise<T[]> {
  if (branchIds.length === 0) return [];
  const results: T[] = [];
  for (const chunk of chunkArray(branchIds, 10)) {
    try {
      const q = query(
        collection(db, colName),
        where('ownerUid', '==', ownerUid),
        where('branchId', 'in', chunk),
        limit(COLLECTION_LIMIT)
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        results.push(normalizeDoc<T>(d.data() as Record<string, unknown>, d.id));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
  }
  return results;
}

async function loadSnapshot(forceRefresh = false): Promise<FirestoreSnapshot> {
  const session = await resolveAuthenticatedSession();

  if (!forceRefresh && cachedSnapshot && cachedSnapshot.actorUserId === session.actorUserId) {
    return cachedSnapshot;
  }
  if (!forceRefresh && inflightSnapshotPromise) {
    return inflightSnapshotPromise;
  }

  inflightSnapshotPromise = (async () => {
    if (session.role === 'OWNER') {
      const [
        users,
        branches,
        staff,
        attendance,
        expenseCategories,
        expenses,
        staffTips,
        incentiveSettings,
        packageIncentives,
        dailySales,
        monthlyOpeningBalances,
        pnlManualExpenses,
        savedPnLReports,
      ] = await Promise.all([
        listOwnerCollection<User>('users', session.ownerUid),
        listOwnerCollection<Branch>('branches', session.ownerUid),
        listOwnerCollection<StaffMember>('staff', session.ownerUid),
        listOwnerCollection<AttendanceRecord>('attendance', session.ownerUid),
        listOwnerCollection<ExpenseCategory>('expenseCategories', session.ownerUid),
        listOwnerCollection<ExpenseRecord>('expenses', session.ownerUid),
        listOwnerCollection<StaffTipRecord>('staffTips', session.ownerUid),
        listOwnerCollection<IncentiveSetting>('incentiveSettings', session.ownerUid),
        listOwnerCollection<PackageIncentiveRecord>('packageIncentives', session.ownerUid),
        listOwnerCollection<DailySaleRecord>('dailySales', session.ownerUid),
        listOwnerCollection<MonthlyOpeningBalance>('monthlyOpeningBalances', session.ownerUid),
        listOwnerCollection<PnLManualExpense>('pnlManualExpenses', session.ownerUid),
        listOwnerCollection<SavedPnLReport>('savedPnLReports', session.ownerUid),
      ]);

      const snapshot: FirestoreSnapshot = {
        ownerUid: session.ownerUid,
        role: 'OWNER',
        actorUserId: session.actorUserId,
        users,
        branches,
        staff,
        attendance,
        expenseCategories,
        expenses,
        staffTips,
        incentiveSettings,
        packageIncentives,
        dailySales,
        monthlyOpeningBalances,
        pnlManualExpenses,
        savedPnLReports,
      };
      cachedSnapshot = snapshot;
      return snapshot;
    }

    // Strictly scoped Manager reads (zero access to other users or P&L collections)
    let selfUser: User | null = null;
    try {
      const userSnap = await getDoc(doc(db, 'users', session.actorUserId));
      if (userSnap.exists()) {
        selfUser = normalizeDoc<User>(userSnap.data() as Record<string, unknown>, userSnap.id);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${session.actorUserId}`);
    }
    if (!selfUser || !selfUser.isActive) {
      throw new ApiError('Your manager account is inactive or unavailable.', 403);
    }

    const branches: Branch[] = [];
    for (const bid of session.branchIds) {
      try {
        const bSnap = await getDoc(doc(db, 'branches', bid));
        if (bSnap.exists()) {
          branches.push(normalizeDoc<Branch>(bSnap.data() as Record<string, unknown>, bSnap.id));
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `branches/${bid}`);
      }
    }

    const [
      staff,
      attendance,
      expenseCategories,
      expenses,
      staffTips,
      incentiveSettings,
      packageIncentives,
      dailySales,
      monthlyOpeningBalances,
    ] = await Promise.all([
      listBranchScopedCollection<StaffMember>('staff', session.ownerUid, session.branchIds),
      listBranchScopedCollection<AttendanceRecord>('attendance', session.ownerUid, session.branchIds),
      listOwnerCollection<ExpenseCategory>('expenseCategories', session.ownerUid),
      listBranchScopedCollection<ExpenseRecord>('expenses', session.ownerUid, session.branchIds),
      listBranchScopedCollection<StaffTipRecord>('staffTips', session.ownerUid, session.branchIds),
      listOwnerCollection<IncentiveSetting>('incentiveSettings', session.ownerUid),
      listBranchScopedCollection<PackageIncentiveRecord>('packageIncentives', session.ownerUid, session.branchIds),
      listBranchScopedCollection<DailySaleRecord>('dailySales', session.ownerUid, session.branchIds),
      listBranchScopedCollection<MonthlyOpeningBalance>('monthlyOpeningBalances', session.ownerUid, session.branchIds),
    ]);

    const snapshot: FirestoreSnapshot = {
      ownerUid: session.ownerUid,
      role: 'MANAGER',
      actorUserId: session.actorUserId,
      users: [selfUser],
      branches,
      staff,
      attendance,
      expenseCategories,
      expenses,
      staffTips,
      incentiveSettings,
      packageIncentives,
      dailySales,
      monthlyOpeningBalances,
      pnlManualExpenses: [],
      savedPnLReports: [],
    };
    cachedSnapshot = snapshot;
    return snapshot;
  })();

  try {
    return await inflightSnapshotPromise;
  } finally {
    inflightSnapshotPromise = null;
  }
}

async function writeAuditLog(
  ownerUid: string,
  entry: {
    entityType: string;
    entityId: string;
    action: 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'AUTH_CHANGE';
    branchId?: string | null;
    actorUserId: string;
    actorName: string;
    summary: string;
  }
): Promise<void> {
  const id = newId();
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      id,
      ownerUid,
      entityType: clampStr(entry.entityType, 64) || 'system',
      entityId: clampStr(entry.entityId, 128) || id,
      action: entry.action,
      branchId: entry.branchId || null,
      actorUserId: entry.actorUserId,
      actorName: clampStr(entry.actorName, 120) || 'User',
      summary: clampStr(entry.summary, 400) || entry.action,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `auditLogs/${id}`);
  }
}

function getActiveActor(snap: FirestoreSnapshot): User {
  const found = snap.users.find((u) => u.id === snap.actorUserId && u.isActive);
  if (!found) {
    throw new ApiError('Signed-in user profile not found or inactive.', 403);
  }
  return found;
}

function allowedBranchIds(user: User, snap: FirestoreSnapshot): string[] {
  if (user.role === 'OWNER') return snap.branches.map((b) => b.id);
  return user.branchIds.filter((bid) => snap.branches.some((b) => b.id === bid));
}

function canAccessBranch(user: User, branchId: string): boolean {
  if (!user.isActive) return false;
  if (user.role === 'OWNER') return true;
  return user.branchIds.includes(branchId);
}

function calcManagerTarget(snap: FirestoreSnapshot, branchIds: string[]): number {
  return roundMoney(
    branchIds.reduce((sum, bid) => {
      const br = snap.branches.find((b) => b.id === bid);
      return sum + (br?.target ?? 0);
    }, 0)
  );
}

async function syncManagerStaffInFirestore(
  snap: FirestoreSnapshot,
  manager: {
    id: string;
    fullName: string;
    email: string;
    mobile?: string;
    salary?: number;
    role: UserRole;
    branchIds: string[];
    isActive: boolean;
    createdAt?: string;
  }
): Promise<void> {
  if (manager.role !== 'MANAGER') return;
  const primaryBranchId = manager.branchIds.find((bid) => snap.branches.some((b) => b.id === bid));
  if (!primaryBranchId) return;

  const existing = snap.staff.find((s) => s.userId === manager.id);
  const normalizedSalary = roundMoney(manager.salary ?? 0);
  const normalizedPhone = clampStr(manager.mobile ?? '', 32);
  const normalizedName = clampStr(manager.fullName, 120);
  const rawEmail = clampStr(manager.email, 160).toLowerCase();
  const normalizedEmail = isSyntheticManagerEmail(rawEmail) ? '' : rawEmail;

  if (existing) {
    const needsUpdate =
      existing.branchId !== primaryBranchId ||
      existing.fullName !== normalizedName ||
      existing.roleTitle !== 'Manager' ||
      existing.phone !== normalizedPhone ||
      existing.email !== normalizedEmail ||
      existing.monthlySalary !== normalizedSalary ||
      existing.isActive !== manager.isActive;
    if (needsUpdate) {
      try {
        await updateDoc(doc(db, 'staff', existing.id), {
          branchId: primaryBranchId,
          fullName: normalizedName,
          roleTitle: 'Manager',
          phone: normalizedPhone,
          email: normalizedEmail,
          monthlySalary: normalizedSalary,
          incentivePct: DEFAULT_INCENTIVE_PCT,
          isActive: manager.isActive,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `staff/${existing.id}`);
      }
    }
    return;
  }

  const staffId = newId();
  const joiningDate = isIsoDate((manager.createdAt ?? '').slice(0, 10))
    ? (manager.createdAt ?? '').slice(0, 10)
    : todayStr();
  try {
    await setDoc(doc(db, 'staff', staffId), {
      id: staffId,
      ownerUid: snap.ownerUid,
      branchId: primaryBranchId,
      userId: manager.id,
      fullName: normalizedName,
      roleTitle: 'Manager',
      phone: normalizedPhone,
      email: normalizedEmail,
      joiningDate,
      monthlySalary: normalizedSalary,
      incentivePct: DEFAULT_INCENTIVE_PCT,
      isActive: manager.isActive,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `staff/${staffId}`);
  }
}

function computePnL(
  snap: FirestoreSnapshot,
  startDate: string,
  endDate: string,
  branchId: string | null,
  scopeLabel: string
): PnLBreakdown {
  const categoryMap = new Map(snap.expenseCategories.map((c) => [c.id, c]));
  const monthKeys = getMonthKeysInRange(startDate, endDate);
  const monthKeySet = new Set(monthKeys);

  const filteredDailySales = snap.dailySales.filter(
    (s) => s.saleDate >= startDate && s.saleDate <= endDate && (!branchId || s.branchId === branchId)
  );
  const serviceRevenue = roundMoney(filteredDailySales.reduce((acc, s) => acc + s.totalSale, 0));
  const hasValidatedRevenue = filteredDailySales.length > 0;
  const totalRevenue = serviceRevenue;

  const manualEntries = snap.pnlManualExpenses.filter(
    (m) => monthKeySet.has(m.monthKey) && (!branchId || m.branchId === branchId)
  );
  const rent = roundMoney(manualEntries.reduce((sum, m) => sum + m.rent, 0));
  const maintenance = roundMoney(manualEntries.reduce((sum, m) => sum + m.maintenance, 0));
  const royalty = roundMoney(manualEntries.reduce((sum, m) => sum + m.royalty, 0));
  const powerBill = roundMoney(manualEntries.reduce((sum, m) => sum + m.powerBill, 0));
  const marketing = roundMoney(manualEntries.reduce((sum, m) => sum + m.marketing, 0));

  const scopedActiveStaff = snap.staff.filter((s) => s.isActive && (!branchId || s.branchId === branchId));
  let baseSalaries = 0;
  let otIncentives = 0;

  for (const mk of monthKeys) {
    const [y, m] = mk.split('-').map(Number);
    const daysInMonth = y && m ? new Date(y, m, 0).getDate() : 30;
    const mStart = `${mk}-01`;
    const mEnd = `${mk}-${String(daysInMonth).padStart(2, '0')}`;
    const effStart = startDate > mStart ? startDate : mStart;
    const effEnd = endDate < mEnd ? endDate : mEnd;

    const monthAtt = snap.attendance.filter(
      (a) => a.attendanceDate >= effStart && a.attendanceDate <= effEnd && (!branchId || a.branchId === branchId)
    );
    for (const member of scopedActiveStaff) {
      const mRecs = monthAtt.filter((a) => a.staffId === member.id);
      if (mRecs.length === 0) continue;
      const presentDays = mRecs.filter((a) => a.status === 'Present').length;
      const weekOffDays = mRecs.filter((a) => a.status === 'WeekOFF').length;
      const leaveRecs = mRecs.filter((a) => a.status === 'Leave');
      const weekdayLeaves = leaveRecs.filter((a) => !isWeekendISO(a.attendanceDate)).length;
      const weekendLeaves = leaveRecs.filter((a) => isWeekendISO(a.attendanceDate)).length;
      const deductionDays = weekdayLeaves + weekendLeaves * 2;
      const netPayableDays = Math.max(0, presentDays + weekOffDays - deductionDays);
      const otHours = roundMoney(
        mRecs.filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0).reduce((s, a) => s + (a.otHours ?? 0), 0)
      );
      baseSalaries += roundMoney(netPayableDays * (member.monthlySalary / daysInMonth));
      otIncentives += calculateOtIncentive(member.monthlySalary, otHours);
    }
  }
  baseSalaries = roundMoney(baseSalaries);
  otIncentives = roundMoney(otIncentives);
  const salaries = roundMoney(baseSalaries + otIncentives);

  const packageIncentives = roundMoney(
    snap.packageIncentives
      .filter((p) => p.saleDate >= startDate && p.saleDate <= endDate && (!branchId || p.branchId === branchId))
      .reduce((acc, p) => acc + p.incentiveAmount, 0)
  );
  const staffTips = roundMoney(
    snap.staffTips
      .filter((t) => t.tipDate >= startDate && t.tipDate <= endDate && (!branchId || t.branchId === branchId))
      .reduce((acc, t) => acc + t.amount, 0)
  );
  const incentives = roundMoney(packageIncentives + staffTips);
  const products = roundMoney(totalRevenue * 0.1);

  let salonExpenses = 0;
  let staffAdvances = 0;
  let ownerWithdrawals = 0;
  for (const exp of snap.expenses) {
    if (exp.expenseDate < startDate || exp.expenseDate > endDate) continue;
    if (branchId && exp.branchId !== branchId) continue;
    const cat = categoryMap.get(exp.categoryId);
    const group = cat?.pnlGroup ?? 'Other Expenses';
    const isOpex = cat ? cat.isOperatingExpense : true;
    if (group === 'Staff Advances') {
      staffAdvances += exp.amount;
      continue;
    }
    if (group === 'Owner Withdrawals') {
      ownerWithdrawals += exp.amount;
      continue;
    }
    if (!isOpex || EXCLUDED_FROM_SALON_EXPENSES.has(group)) continue;
    salonExpenses += exp.amount;
  }
  salonExpenses = roundMoney(salonExpenses);

  const totalOperatingExpenses = roundMoney(
    rent + maintenance + royalty + salaries + incentives + powerBill + products + marketing + salonExpenses
  );
  const operatingProfit = hasValidatedRevenue ? roundMoney(totalRevenue - totalOperatingExpenses) : null;
  const operatingMarginPct =
    hasValidatedRevenue && totalRevenue > 0
      ? roundMoney(((totalRevenue - totalOperatingExpenses) / totalRevenue) * 100)
      : null;

  return {
    scopeLabel,
    startDate,
    endDate,
    monthKeys,
    hasValidatedRevenue,
    revenue: {
      serviceRevenue,
      otherRevenue: 0,
      totalRevenue,
    },
    expenses: {
      rent,
      maintenance,
      royalty,
      salaries,
      incentives,
      powerBill,
      products,
      marketing,
      salonExpenses,
      totalOperatingExpenses,
    },
    expenseBreakdownMeta: {
      baseSalaries,
      otIncentives,
      packageIncentives,
      staffTips,
    },
    operatingProfit,
    operatingMarginPct,
    separateItems: {
      staffTips,
      staffAdvances: roundMoney(staffAdvances),
      ownerWithdrawals: roundMoney(ownerWithdrawals),
      packageCollections: 0,
      packageRedemptions: 0,
      outstandingPackageObligations: 0,
    },
  };
}

function computeDashboard(
  snap: FirestoreSnapshot,
  startDate: string,
  endDate: string,
  branchId: string,
  today: string
): DashboardResponse {
  const activeBranchFilter = branchId && branchId !== 'ALL' ? branchId : null;
  const branchObj = activeBranchFilter ? snap.branches.find((b) => b.id === activeBranchFilter) : null;
  const scopeLabel = branchObj ? branchObj.name : 'Consolidated (All Branches)';
  const pnl = computePnL(snap, startDate, endDate, activeBranchFilter, scopeLabel);

  const scopedStaff = snap.staff.filter((s) => s.isActive && (!activeBranchFilter || s.branchId === activeBranchFilter));
  const todayAttendance = snap.attendance.filter(
    (a) => a.attendanceDate === today && (!activeBranchFilter || a.branchId === activeBranchFilter)
  );

  const branchPerformance = snap.branches.map((branch) => {
    const bpnl = computePnL(snap, startDate, endDate, branch.id, branch.name);
    const bStaff = snap.staff.filter((s) => s.isActive && s.branchId === branch.id);
    const bAttToday = snap.attendance.filter(
      (a) => a.branchId === branch.id && a.attendanceDate === today && a.status === 'Present'
    );
    const manager = branch.managerUserId
      ? snap.users.find((u) => u.id === branch.managerUserId)
      : snap.users.find((u) => u.role === 'MANAGER' && u.branchIds.includes(branch.id));
    return {
      branchId: branch.id,
      branchName: branch.name,
      branchCode: branch.code,
      location: branch.location || branch.city,
      branchTarget: roundMoney(branch.target ?? 0),
      managerName: manager ? manager.fullName : null,
      isActive: branch.isActive,
      hasValidatedRevenue: bpnl.hasValidatedRevenue,
      totalRevenue: bpnl.hasValidatedRevenue ? bpnl.revenue.totalRevenue : null,
      totalExpenses: bpnl.expenses.totalOperatingExpenses,
      incentives: bpnl.expenses.incentives,
      staffTips: bpnl.separateItems.staffTips,
      operatingProfit: bpnl.operatingProfit,
      presentToday: bAttToday.length,
      staffCount: bStaff.length,
    };
  });

  const dayMap = new Map<string, { revenue: number; expenses: number }>();
  const addDay = (date: string, field: 'revenue' | 'expenses', amount: number) => {
    const cur = dayMap.get(date) ?? { revenue: 0, expenses: 0 };
    cur[field] = roundMoney(cur[field] + amount);
    dayMap.set(date, cur);
  };
  for (const s of snap.dailySales) {
    if (s.saleDate >= startDate && s.saleDate <= endDate && (!activeBranchFilter || s.branchId === activeBranchFilter)) {
      addDay(s.saleDate, 'revenue', s.totalSale);
    }
  }
  const catMap = new Map(snap.expenseCategories.map((c) => [c.id, c]));
  for (const e of snap.expenses) {
    if (e.expenseDate >= startDate && e.expenseDate <= endDate && (!activeBranchFilter || e.branchId === activeBranchFilter)) {
      const cat = catMap.get(e.categoryId);
      if (cat && !cat.isOperatingExpense) continue;
      if (cat && EXCLUDED_FROM_SALON_EXPENSES.has(cat.pnlGroup)) continue;
      addDay(e.expenseDate, 'expenses', e.amount);
    }
  }
  for (const p of snap.packageIncentives) {
    if (p.saleDate >= startDate && p.saleDate <= endDate && (!activeBranchFilter || p.branchId === activeBranchFilter)) {
      addDay(p.saleDate, 'expenses', p.incentiveAmount);
    }
  }
  for (const t of snap.staffTips) {
    if (t.tipDate >= startDate && t.tipDate <= endDate && (!activeBranchFilter || t.branchId === activeBranchFilter)) {
      addDay(t.tipDate, 'expenses', t.amount);
    }
  }

  const monthlyTrend = Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => {
      const parts = date.split('-');
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      return {
        date,
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        revenue: v.revenue,
        expenses: v.expenses,
        profit: roundMoney(v.revenue - v.expenses),
      };
    });

  const expenseByCategory = [
    { name: 'Salaries', amount: pnl.expenses.salaries },
    { name: 'Products (10% Rev)', amount: pnl.expenses.products },
    { name: 'Rent', amount: pnl.expenses.rent },
    { name: 'Incentives & Tips', amount: pnl.expenses.incentives },
    { name: 'Salon Expenses', amount: pnl.expenses.salonExpenses },
    { name: 'Power Bill', amount: pnl.expenses.powerBill },
    { name: 'Maintenance', amount: pnl.expenses.maintenance },
    { name: 'Marketing', amount: pnl.expenses.marketing },
    { name: 'Royalty', amount: pnl.expenses.royalty },
  ]
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  return {
    range: { startDate, endDate, branchId: activeBranchFilter ?? 'ALL' },
    hasValidatedRevenue: pnl.hasValidatedRevenue,
    summary: {
      totalRevenue: pnl.hasValidatedRevenue ? pnl.revenue.totalRevenue : null,
      totalOperatingExpenses: pnl.expenses.totalOperatingExpenses,
      salaries: pnl.expenses.salaries,
      incentives: pnl.expenses.incentives,
      totalStaffTips: pnl.separateItems.staffTips,
      staffPresentToday: todayAttendance.filter((a) => a.status === 'Present').length,
      staffWeekOffToday: todayAttendance.filter((a) => a.status === 'WeekOFF').length,
      staffLeaveToday: todayAttendance.filter((a) => a.status === 'Leave').length,
      staffOtToday: todayAttendance.filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0).length,
      activeStaffCount: scopedStaff.length,
      operatingProfit: pnl.operatingProfit,
    },
    pnl,
    branchPerformance,
    monthlyTrend,
    expenseByCategory,
  };
}

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

export async function handleFirestoreApiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const url = new URL(path, 'https://salonledger.local');
  const pathname = url.pathname;
  const qp = url.searchParams;
  const body = parseBody(options.body);

  // ---- Auth Routes ----
  if (pathname === '/api/auth/logout' && method === 'POST') {
    resetFirestoreSession();
    return { ok: true } as T;
  }

  // Load workspace snapshot for authenticated Owner or Manager
  const snap = await loadSnapshot();
  const user = getActiveActor(snap);

  // ---- Workspace ----
  if (pathname === '/api/workspace' && method === 'GET') {
    const branchSet = new Set(allowedBranchIds(user, snap));
    return {
      user,
      branches: snap.branches.filter((b) => branchSet.has(b.id)),
      staff: snap.staff.filter((s) => branchSet.has(s.branchId)),
      expenseCategories: snap.expenseCategories,
      incentiveSettings: snap.incentiveSettings.filter(
        (s) => user.role === 'OWNER' || s.branchId === null || branchSet.has(s.branchId)
      ),
      users: user.role === 'OWNER' ? snap.users : [],
    } as T;
  }

  // ---- Users / Managers (Owner Only) ----
  if (pathname === '/api/users' && method === 'GET') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    return { users: snap.users } as T;
  }

  if (pathname === '/api/users' && method === 'POST') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const fullName = clampStr(body['fullName'], 120);
    if (fullName.length < 2) throw new ApiError('Full name is required.', 400);
    const rawUsername = typeof body['username'] === 'string' ? normalizeManagerUsername(body['username']) : '';
    const rawEmail = clampStr(body['email'], 160).toLowerCase();
    const rawContactEmail = clampStr(body['contactEmail'], 160).toLowerCase();

    let username = '';
    let email = '';
    let staffContactEmail = '';

    if (rawUsername) {
      if (!isValidManagerUsername(rawUsername)) {
        throw new ApiError('Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.', 400);
      }
      if (snap.users.some((u) => (u.username ?? '').toLowerCase() === rawUsername)) {
        throw new ApiError('A manager with this username already exists.', 409);
      }
      username = rawUsername;
      email = managerUsernameToAuthEmail(rawUsername);
      if (rawContactEmail) {
        if (!isValidEmail(rawContactEmail)) {
          throw new ApiError('Please enter a valid optional email address, or leave it blank.', 400);
        }
        staffContactEmail = rawContactEmail;
      }
    } else {
      if (!isValidEmail(rawEmail)) {
        throw new ApiError('Please enter a valid username (or email address) for this manager.', 400);
      }
      email = rawEmail;
      username = generateUniqueUsernameFromEmail(email);
      staffContactEmail = isSyntheticManagerEmail(email) ? '' : email;
    }

    if (email === OWNER_EMAIL) {
      throw new ApiError('This email belongs to the Owner account.', 409);
    }
    if (snap.users.some((u) => u.email.toLowerCase() === email)) {
      throw new ApiError('A manager with this login already exists.', 409);
    }
    const mobile = clampStr(body['mobile'], 32);
    const salary = roundMoney(Math.max(0, Number(body['salary'] ?? 0)));
    const rawBranchIds = Array.isArray(body['branchIds'])
      ? (body['branchIds'] as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    const validBranches = rawBranchIds.filter((bid) => snap.branches.some((b) => b.id === bid)).slice(0, 50);
    if (validBranches.length === 0) {
      throw new ApiError('Please select a branch for the manager.', 400);
    }

    const userId = newId();
    const target = calcManagerTarget(snap, validBranches);
    const nowIso = new Date().toISOString();

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', userId), {
        id: userId,
        ownerUid: snap.ownerUid,
        username,
        email,
        fullName,
        mobile,
        salary,
        target,
        role: 'MANAGER',
        branchIds: validBranches,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'managerAccess', email), {
        email,
        userId,
        ownerUid: snap.ownerUid,
        branchIds: validBranches,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${userId}`);
    }

    for (const bid of validBranches) {
      try {
        await updateDoc(doc(db, 'branches', bid), {
          managerUserId: userId,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `branches/${bid}`);
      }
    }
    await syncManagerStaffInFirestore(snap, {
      id: userId,
      fullName,
      email: staffContactEmail,
      mobile,
      salary,
      role: 'MANAGER',
      branchIds: validBranches,
      isActive: true,
      createdAt: nowIso,
    });

    await writeAuditLog(snap.ownerUid, {
      entityType: 'users',
      entityId: userId,
      action: 'CREATE',
      branchId: validBranches[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Created manager ${fullName} (${username})`,
    });
    invalidateSnapshotCache();

    return {
      user: {
        id: userId,
        username,
        email,
        fullName,
        mobile,
        salary,
        target,
        role: 'MANAGER',
        branchIds: validBranches,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const userIdMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userIdMatch && method === 'PATCH') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const targetId = userIdMatch[1];
    const target = snap.users.find((u) => u.id === targetId);
    if (!target) throw new ApiError('User not found.', 404);
    if (target.role !== 'MANAGER') {
      throw new ApiError('Owner role cannot be changed here.', 400);
    }

    const oldEmail = target.email.trim().toLowerCase();
    const isSynthetic = isSyntheticManagerEmail(oldEmail);
    const requestedOptionalEmail = body['email'] !== undefined ? clampStr(body['email'], 160).toLowerCase() : '';
    if (requestedOptionalEmail && !isValidEmail(requestedOptionalEmail)) {
      throw new ApiError('Please enter a valid optional email address, or leave it blank.', 400);
    }

    // Keep Firebase Auth alias fixed for username-based managers so their login never breaks
    const nextEmail = isSynthetic ? oldEmail : (requestedOptionalEmail || oldEmail);
    if (!isValidEmail(nextEmail)) {
      throw new ApiError('Please enter a valid login email address.', 400);
    }
    if (nextEmail === OWNER_EMAIL) {
      throw new ApiError('This email belongs to the Owner account.', 409);
    }
    if (nextEmail !== oldEmail && snap.users.some((u) => u.id !== target.id && u.email.toLowerCase() === nextEmail)) {
      throw new ApiError('Another manager already uses this login email.', 409);
    }

    const nextFullName = body['fullName'] !== undefined ? clampStr(body['fullName'], 120) : target.fullName;
    const nextMobile = body['mobile'] !== undefined ? clampStr(body['mobile'], 32) : (target.mobile ?? '');
    const nextSalary = body['salary'] !== undefined ? roundMoney(Math.max(0, Number(body['salary']))) : (target.salary ?? 0);
    const nextBranchIds =
      body['branchIds'] !== undefined && Array.isArray(body['branchIds'])
        ? (body['branchIds'] as unknown[])
            .filter((x): x is string => typeof x === 'string')
            .filter((bid) => snap.branches.some((b) => b.id === bid))
            .slice(0, 50)
        : target.branchIds;
    const nextTarget = calcManagerTarget(snap, nextBranchIds);
    const nextActive = body['isActive'] !== undefined ? Boolean(body['isActive']) : target.isActive;
    const nextUsername = isSynthetic
      ? (target.username || generateUniqueUsernameFromEmail(oldEmail))
      : generateUniqueUsernameFromEmail(nextEmail);
    const staffEmailForSync = isSynthetic ? requestedOptionalEmail : nextEmail;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.id), {
        username: nextUsername,
        email: nextEmail,
        fullName: nextFullName,
        mobile: nextMobile,
        salary: nextSalary,
        target: nextTarget,
        branchIds: nextBranchIds,
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
      const oldAccessKey = getManagerAccessKey(target);
      if (nextEmail !== oldAccessKey) {
        if (oldAccessKey) {
          batch.delete(doc(db, 'managerAccess', oldAccessKey));
        }
        batch.set(doc(db, 'managerAccess', nextEmail), {
          email: nextEmail,
          userId: target.id,
          ownerUid: snap.ownerUid,
          branchIds: nextBranchIds,
          isActive: nextActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, 'managerAccess', oldAccessKey), {
          branchIds: nextBranchIds,
          isActive: nextActive,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.id}`);
    }

    const assignedSet = new Set(nextBranchIds);
    for (const br of snap.branches) {
      if (assignedSet.has(br.id) && br.managerUserId !== target.id) {
        try {
          await updateDoc(doc(db, 'branches', br.id), {
            managerUserId: target.id,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `branches/${br.id}`);
        }
      } else if (!assignedSet.has(br.id) && br.managerUserId === target.id) {
        try {
          await updateDoc(doc(db, 'branches', br.id), {
            managerUserId: null,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `branches/${br.id}`);
        }
      }
    }
    await syncManagerStaffInFirestore(snap, {
      id: target.id,
      fullName: nextFullName,
      email: staffEmailForSync,
      mobile: nextMobile,
      salary: nextSalary,
      role: 'MANAGER',
      branchIds: nextBranchIds,
      isActive: nextActive,
      createdAt: target.createdAt,
    });

    await writeAuditLog(snap.ownerUid, {
      entityType: 'users',
      entityId: target.id,
      action: 'UPDATE',
      branchId: nextBranchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated manager ${nextFullName} (${nextUsername})`,
    });
    invalidateSnapshotCache();
    return {
      user: {
        ...target,
        username: nextUsername,
        email: nextEmail,
        fullName: nextFullName,
        mobile: nextMobile,
        salary: nextSalary,
        target: nextTarget,
        branchIds: nextBranchIds,
        isActive: nextActive,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  if (userIdMatch && method === 'DELETE') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const targetId = userIdMatch[1];
    const target = snap.users.find((u) => u.id === targetId);
    if (!target) throw new ApiError('Manager not found.', 404);
    if (target.id === snap.ownerUid || target.role !== 'MANAGER') {
      throw new ApiError('Only Manager accounts can be deleted here.', 400);
    }

    for (const br of snap.branches) {
      if (br.managerUserId === target.id) {
        try {
          await updateDoc(doc(db, 'branches', br.id), {
            managerUserId: null,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `branches/${br.id}`);
        }
      }
    }

    const linkedStaff = snap.staff.find((s) => s.userId === target.id);
    if (linkedStaff) {
      const hasHistory =
        snap.attendance.some((a) => a.staffId === linkedStaff.id) ||
        snap.staffTips.some((t) => t.staffId === linkedStaff.id) ||
        snap.packageIncentives.some((p) => p.staffId === linkedStaff.id);
      try {
        if (hasHistory) {
          await updateDoc(doc(db, 'staff', linkedStaff.id), {
            isActive: false,
            userId: null,
            updatedAt: serverTimestamp(),
          });
        } else {
          await deleteDoc(doc(db, 'staff', linkedStaff.id));
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `staff/${linkedStaff.id}`);
      }
    }

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', target.id));
      const accessKey = getManagerAccessKey(target);
      if (accessKey) {
        batch.delete(doc(db, 'managerAccess', accessKey));
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${target.id}`);
    }

    await writeAuditLog(snap.ownerUid, {
      entityType: 'users',
      entityId: target.id,
      action: 'DELETE',
      branchId: target.branchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted manager ${target.fullName} and revoked login access`,
    });
    invalidateSnapshotCache();
    return { ok: true } as T;
  }

  // ---- Branches ----
  if (pathname === '/api/branches' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    return { branches: snap.branches.filter((b) => allowed.has(b.id)) } as T;
  }

  if (pathname === '/api/branches' && method === 'POST') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const name = clampStr(body['name'], 120);
    if (name.length < 2) throw new ApiError('Branch name is required.', 400);
    const resolvedLocation = clampStr(body['location'] || body['city'], 160);
    if (resolvedLocation.length < 2) throw new ApiError('Location is required.', 400);
    const rawCode = clampStr(body['code'], 24).toUpperCase();
    const code = rawCode || generateUniqueBranchCode(snap, name);
    if (snap.branches.some((b) => b.code.toUpperCase() === code)) {
      throw new ApiError('A branch with this code already exists.', 409);
    }
    const branchId = newId();
    const managerUserId = typeof body['managerUserId'] === 'string' && body['managerUserId'] ? body['managerUserId'] : null;
    const targetVal = roundMoney(Math.max(0, Number(body['target'] ?? 0)));
    const nowIso = new Date().toISOString();

    const docPayload = {
      id: branchId,
      ownerUid: snap.ownerUid,
      name,
      code,
      location: resolvedLocation,
      city: clampStr(body['city'] || resolvedLocation, 80),
      address: clampStr(body['address'], 240),
      phone: clampStr(body['phone'], 32),
      target: targetVal,
      managerUserId,
      isActive: body['isActive'] !== undefined ? Boolean(body['isActive']) : true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'branches', branchId), docPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `branches/${branchId}`);
    }

    const ownerDoc = snap.users.find((u) => u.id === snap.ownerUid);
    if (ownerDoc && !ownerDoc.branchIds.includes(branchId) && ownerDoc.branchIds.length < 50) {
      try {
        await updateDoc(doc(db, 'users', ownerDoc.id), {
          branchIds: [...ownerDoc.branchIds, branchId],
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${ownerDoc.id}`);
      }
    }

    await writeAuditLog(snap.ownerUid, {
      entityType: 'branches',
      entityId: branchId,
      action: 'CREATE',
      branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Created branch ${name} — ${resolvedLocation}`,
    });
    invalidateSnapshotCache();
    return {
      branch: {
        id: branchId,
        name,
        code,
        location: resolvedLocation,
        city: docPayload.city,
        address: docPayload.address,
        phone: docPayload.phone,
        target: targetVal,
        managerUserId,
        isActive: docPayload.isActive,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const branchIdMatch = pathname.match(/^\/api\/branches\/([^/]+)$/);
  if (branchIdMatch && method === 'PATCH') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const branch = snap.branches.find((b) => b.id === branchIdMatch[1]);
    if (!branch) throw new ApiError('Branch not found.', 404);
    const nextCode =
      typeof body['code'] === 'string' && body['code'].trim()
        ? clampStr(body['code'], 24).toUpperCase()
        : branch.code;
    if (snap.branches.some((b) => b.id !== branch.id && b.code.toUpperCase() === nextCode)) {
      throw new ApiError('Branch code already in use.', 409);
    }
    const nextName = body['name'] !== undefined ? clampStr(body['name'], 120) : branch.name;
    const nextLocation = body['location'] !== undefined ? clampStr(body['location'], 160) : branch.location;
    const nextCity =
      body['city'] !== undefined
        ? clampStr(body['city'], 80)
        : body['location'] !== undefined
          ? nextLocation.slice(0, 80)
          : branch.city;
    const nextAddress = body['address'] !== undefined ? clampStr(body['address'], 240) : branch.address;
    const nextPhone = body['phone'] !== undefined ? clampStr(body['phone'], 32) : branch.phone;
    const nextTarget = body['target'] !== undefined ? roundMoney(Math.max(0, Number(body['target']))) : branch.target;
    const nextActive = body['isActive'] !== undefined ? Boolean(body['isActive']) : branch.isActive;
    const nextMgr =
      body['managerUserId'] !== undefined
        ? typeof body['managerUserId'] === 'string' && body['managerUserId']
          ? body['managerUserId']
          : null
        : branch.managerUserId;

    try {
      await updateDoc(doc(db, 'branches', branch.id), {
        name: nextName,
        code: nextCode,
        location: nextLocation,
        city: nextCity,
        address: nextAddress,
        phone: nextPhone,
        target: nextTarget,
        managerUserId: nextMgr,
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `branches/${branch.id}`);
    }

    for (const u of snap.users) {
      if (u.role === 'MANAGER' && (u.branchIds.includes(branch.id) || nextMgr === u.id)) {
        const nextBranchIds = u.branchIds.includes(branch.id) ? u.branchIds : [...u.branchIds, branch.id];
        const recomputedTarget = roundMoney(
          nextBranchIds.reduce((s, bid) => s + (bid === branch.id ? nextTarget : (snap.branches.find((b) => b.id === bid)?.target ?? 0)), 0)
        );
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', u.id), {
            branchIds: nextBranchIds,
            target: recomputedTarget,
            updatedAt: serverTimestamp(),
          });
          const accessKey = getManagerAccessKey(u);
          if (accessKey) {
            batch.update(doc(db, 'managerAccess', accessKey), {
              branchIds: nextBranchIds,
              isActive: u.isActive,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${u.id}`);
        }
      }
    }

    await writeAuditLog(snap.ownerUid, {
      entityType: 'branches',
      entityId: branch.id,
      action: 'UPDATE',
      branchId: branch.id,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated branch ${nextName}`,
    });
    invalidateSnapshotCache();
    return {
      branch: {
        ...branch,
        name: nextName,
        code: nextCode,
        location: nextLocation,
        city: nextCity,
        address: nextAddress,
        phone: nextPhone,
        target: nextTarget,
        managerUserId: nextMgr,
        isActive: nextActive,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  if (branchIdMatch && method === 'DELETE') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const branch = snap.branches.find((b) => b.id === branchIdMatch[1]);
    if (!branch) throw new ApiError('Branch not found.', 404);

    for (const u of snap.users) {
      if (u.branchIds.includes(branch.id)) {
        const remaining = u.branchIds.filter((bid) => bid !== branch.id);
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', u.id), {
            branchIds: remaining,
            target: u.role === 'MANAGER' ? calcManagerTarget(snap, remaining) : 0,
            updatedAt: serverTimestamp(),
          });
          const accessKey = u.role === 'MANAGER' ? getManagerAccessKey(u) : '';
          if (accessKey) {
            batch.update(doc(db, 'managerAccess', accessKey), {
              branchIds: remaining,
              isActive: remaining.length > 0 ? u.isActive : false,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${u.id}`);
        }
      }
    }

    const deleteTargets: Array<[string, string]> = [];
    for (const s of snap.staff) if (s.branchId === branch.id) deleteTargets.push(['staff', s.id]);
    for (const a of snap.attendance) if (a.branchId === branch.id) deleteTargets.push(['attendance', a.id]);
    for (const e of snap.expenses) if (e.branchId === branch.id) deleteTargets.push(['expenses', e.id]);
    for (const t of snap.staffTips) if (t.branchId === branch.id) deleteTargets.push(['staffTips', t.id]);
    for (const p of snap.packageIncentives) if (p.branchId === branch.id) deleteTargets.push(['packageIncentives', p.id]);
    for (const d of snap.dailySales) if (d.branchId === branch.id) deleteTargets.push(['dailySales', d.id]);
    for (const ob of snap.monthlyOpeningBalances) if (ob.branchId === branch.id) deleteTargets.push(['monthlyOpeningBalances', ob.id]);
    for (const m of snap.pnlManualExpenses) if (m.branchId === branch.id) deleteTargets.push(['pnlManualExpenses', m.id]);
    for (const r of snap.savedPnLReports) if (r.branchId === branch.id) deleteTargets.push(['savedPnLReports', r.id]);
    for (const is of snap.incentiveSettings) if (is.branchId === branch.id) deleteTargets.push(['incentiveSettings', is.id]);

    for (const [col, docId] of deleteTargets) {
      try {
        await deleteDoc(doc(db, col, docId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `${col}/${docId}`);
      }
    }
    try {
      await deleteDoc(doc(db, 'branches', branch.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `branches/${branch.id}`);
    }

    await writeAuditLog(snap.ownerUid, {
      entityType: 'branches',
      entityId: branch.id,
      action: 'DELETE',
      branchId: branch.id,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted branch ${branch.name}`,
    });
    invalidateSnapshotCache();
    return { ok: true } as T;
  }

  // ---- Staff ----
  if (pathname === '/api/staff' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const branchId = qp.get('branchId') || '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      throw new ApiError('You do not have access to this branch.', 403);
    }
    return {
      staff: snap.staff.filter(
        (s) => allowed.has(s.branchId) && (!branchId || branchId === 'ALL' || s.branchId === branchId)
      ),
    } as T;
  }

  if (pathname === '/api/staff' && method === 'POST') {
    const branchId = clampStr(body['branchId'], 128);
    if (!canAccessBranch(user, branchId)) throw new ApiError('You can only add staff to your assigned branch.', 403);
    if (!snap.branches.some((b) => b.id === branchId)) throw new ApiError('Assigned branch not found.', 404);
    const fullName = clampStr(body['fullName'], 120);
    if (fullName.length < 2) throw new ApiError('Full name is required.', 400);
    const roleTitle = clampStr(body['roleTitle'], 80) || 'Beautician';
    const joiningDate = isIsoDate(body['joiningDate']) ? body['joiningDate'] : todayStr();
    const monthlySalary = roundMoney(Math.max(0, Number(body['monthlySalary'] ?? 0)));
    const staffId = newId();
    const nowIso = new Date().toISOString();
    const payload = {
      id: staffId,
      ownerUid: snap.ownerUid,
      branchId,
      fullName,
      roleTitle,
      phone: clampStr(body['phone'], 32),
      email: clampStr(body['email'], 160),
      joiningDate,
      monthlySalary,
      incentivePct: DEFAULT_INCENTIVE_PCT,
      isActive: body['isActive'] !== undefined ? Boolean(body['isActive']) : true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'staff', staffId), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staff/${staffId}`);
    }
    await writeAuditLog(snap.ownerUid, {
      entityType: 'staff',
      entityId: staffId,
      action: 'CREATE',
      branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Added staff member ${fullName} (${roleTitle})`,
    });
    invalidateSnapshotCache();
    return {
      staffMember: {
        id: staffId,
        branchId,
        fullName,
        roleTitle,
        phone: payload.phone,
        email: payload.email,
        joiningDate,
        monthlySalary,
        incentivePct: DEFAULT_INCENTIVE_PCT,
        isActive: payload.isActive,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const staffIdMatch = pathname.match(/^\/api\/staff\/([^/]+)$/);
  if (staffIdMatch && method === 'PATCH') {
    const member = snap.staff.find((s) => s.id === staffIdMatch[1]);
    if (!member) throw new ApiError('Staff member not found.', 404);
    if (!canAccessBranch(user, member.branchId)) throw new ApiError('You can only edit staff in your assigned branch.', 403);
    const nextBranchId = body['branchId'] !== undefined ? clampStr(body['branchId'], 128) : member.branchId;
    if (!canAccessBranch(user, nextBranchId)) throw new ApiError('Cannot move staff to an unassigned branch.', 403);
    const nextFullName = body['fullName'] !== undefined ? clampStr(body['fullName'], 120) : member.fullName;
    const nextRoleTitle = body['roleTitle'] !== undefined ? clampStr(body['roleTitle'], 80) : member.roleTitle;
    const nextPhone = body['phone'] !== undefined ? clampStr(body['phone'], 32) : member.phone;
    const nextEmail = body['email'] !== undefined ? clampStr(body['email'], 160) : member.email;
    const nextJoiningDate = isIsoDate(body['joiningDate']) ? body['joiningDate'] : member.joiningDate;
    const nextSalary = body['monthlySalary'] !== undefined ? roundMoney(Math.max(0, Number(body['monthlySalary']))) : member.monthlySalary;
    const nextActive = body['isActive'] !== undefined ? Boolean(body['isActive']) : member.isActive;

    try {
      await updateDoc(doc(db, 'staff', member.id), {
        branchId: nextBranchId,
        fullName: nextFullName,
        roleTitle: nextRoleTitle,
        phone: nextPhone,
        email: nextEmail,
        joiningDate: nextJoiningDate,
        monthlySalary: nextSalary,
        incentivePct: DEFAULT_INCENTIVE_PCT,
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `staff/${member.id}`);
    }

    if (user.role === 'OWNER' && member.userId) {
      const linkedUser = snap.users.find((u) => u.id === member.userId);
      if (linkedUser && linkedUser.role === 'MANAGER') {
        try {
          await updateDoc(doc(db, 'users', linkedUser.id), {
            fullName: nextFullName,
            mobile: nextPhone,
            salary: nextSalary,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${linkedUser.id}`);
        }
      }
    }

    await writeAuditLog(snap.ownerUid, {
      entityType: 'staff',
      entityId: member.id,
      action: 'UPDATE',
      branchId: nextBranchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated staff member ${nextFullName}`,
    });
    invalidateSnapshotCache();
    return {
      staffMember: {
        ...member,
        branchId: nextBranchId,
        fullName: nextFullName,
        roleTitle: nextRoleTitle,
        phone: nextPhone,
        email: nextEmail,
        joiningDate: nextJoiningDate,
        monthlySalary: nextSalary,
        incentivePct: DEFAULT_INCENTIVE_PCT,
        isActive: nextActive,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  // ---- Attendance ----
  if (pathname === '/api/attendance' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const branchId = qp.get('branchId') || '';
    const startDate = qp.get('startDate') || '';
    const endDate = qp.get('endDate') || '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      throw new ApiError('Unauthorized branch access.', 403);
    }
    const rows = snap.attendance
      .filter((a) => {
        if (!allowed.has(a.branchId)) return false;
        if (branchId && branchId !== 'ALL' && a.branchId !== branchId) return false;
        if (startDate && a.attendanceDate < startDate) return false;
        if (endDate && a.attendanceDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));
    return { attendance: rows } as T;
  }

  if (pathname === '/api/attendance' && method === 'POST') {
    const branchId = clampStr(body['branchId'], 128);
    const staffId = clampStr(body['staffId'], 128);
    const attendanceDate = body['attendanceDate'];
    if (!canAccessBranch(user, branchId)) throw new ApiError('You cannot record attendance for this branch.', 403);
    if (!isIsoDate(attendanceDate)) throw new ApiError('Valid attendance date is required.', 400);
    const staffMember = snap.staff.find((s) => s.id === staffId && s.branchId === branchId);
    if (!staffMember) throw new ApiError('Staff member not found in this branch.', 404);
    const existing = snap.attendance.find((a) => a.staffId === staffId && a.attendanceDate === attendanceDate);
    if (existing) {
      throw new ApiError(
        `Attendance already recorded for ${staffMember.fullName} on ${attendanceDate}. Use Edit to update.`,
        409
      );
    }
    const rawStatus = body['status'];
    const status: AttendanceStatus =
      rawStatus === 'WeekOFF' || rawStatus === 'Leave' ? rawStatus : 'Present';
    const requestedOt = roundMoney(Math.max(0, Number(body['otHours'] ?? 0)));
    if (status !== 'Present' && requestedOt > 0) {
      throw new ApiError('OT hours can only be added when the staff member is marked Present.', 400);
    }
    const otHours = status === 'Present' ? requestedOt : 0;
    const otIncentive = otHours > 0 ? calculateOtIncentive(staffMember.monthlySalary, otHours) : 0;
    const recordId = newId();
    const nowIso = new Date().toISOString();
    const checkIn = clampStr(body['checkIn'], 16);
    const checkOut = clampStr(body['checkOut'], 16);
    const remarks = clampStr(body['remarks'], 300);

    try {
      await setDoc(doc(db, 'attendance', recordId), {
        id: recordId,
        ownerUid: snap.ownerUid,
        branchId,
        staffId,
        attendanceDate,
        status,
        otHours,
        otIncentive,
        checkIn,
        checkOut,
        remarks,
        updatedBy: user.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attendance/${recordId}`);
    }
    await writeAuditLog(snap.ownerUid, {
      entityType: 'attendance',
      entityId: recordId,
      action: 'CREATE',
      branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Marked ${staffMember.fullName} as ${status} on ${attendanceDate}`,
    });
    invalidateSnapshotCache();
    return {
      record: {
        id: recordId,
        branchId,
        staffId,
        attendanceDate,
        status,
        otHours,
        otIncentive,
        checkIn,
        checkOut,
        remarks,
        updatedBy: user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const attendanceIdMatch = pathname.match(/^\/api\/attendance\/([^/]+)$/);
  if (attendanceIdMatch && method === 'PATCH') {
    const record = snap.attendance.find((a) => a.id === attendanceIdMatch[1]);
    if (!record) throw new ApiError('Attendance record not found.', 404);
    if (!canAccessBranch(user, record.branchId)) throw new ApiError('Unauthorized branch access.', 403);
    const nextStatus: AttendanceStatus =
      body['status'] === 'Present' || body['status'] === 'WeekOFF' || body['status'] === 'Leave'
        ? body['status']
        : record.status;
    if (nextStatus !== 'Present' && Number(body['otHours'] ?? 0) > 0) {
      throw new ApiError('OT hours can only be added when marked Present.', 400);
    }
    const nextOtHours =
      nextStatus === 'Present'
        ? roundMoney(Math.max(0, Number(body['otHours'] !== undefined ? body['otHours'] : (record.otHours ?? 0))))
        : 0;
    const staffMember = snap.staff.find((s) => s.id === record.staffId);
    const nextOtIncentive = nextOtHours > 0 ? calculateOtIncentive(staffMember?.monthlySalary ?? 0, nextOtHours) : 0;
    const nextCheckIn = body['checkIn'] !== undefined ? clampStr(body['checkIn'], 16) : record.checkIn;
    const nextCheckOut = body['checkOut'] !== undefined ? clampStr(body['checkOut'], 16) : record.checkOut;
    const nextRemarks = body['remarks'] !== undefined ? clampStr(body['remarks'], 300) : record.remarks;

    try {
      await updateDoc(doc(db, 'attendance', record.id), {
        status: nextStatus,
        otHours: nextOtHours,
        otIncentive: nextOtIncentive,
        checkIn: nextCheckIn,
        checkOut: nextCheckOut,
        remarks: nextRemarks,
        updatedBy: user.id,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `attendance/${record.id}`);
    }
    await writeAuditLog(snap.ownerUid, {
      entityType: 'attendance',
      entityId: record.id,
      action: 'UPDATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated attendance for ${staffMember?.fullName ?? 'staff'} on ${record.attendanceDate}`,
    });
    invalidateSnapshotCache();
    return {
      record: {
        ...record,
        status: nextStatus,
        otHours: nextOtHours,
        otIncentive: nextOtIncentive,
        checkIn: nextCheckIn,
        checkOut: nextCheckOut,
        remarks: nextRemarks,
        updatedBy: user.id,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  // ---- Expense Categories ----
  if (pathname === '/api/expense-categories' && method === 'POST') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can add expense categories.', 403);
    const name = clampStr(body['name'], 80);
    if (name.length < 2) throw new ApiError('Category name is required.', 400);
    if (snap.expenseCategories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      throw new ApiError('An expense category with this name already exists.', 409);
    }
    const catId = newId();
    const pnlGroup = (body['pnlGroup'] as PnLGroup) || 'Other Expenses';
    const isOperatingExpense = body['isOperatingExpense'] !== undefined ? Boolean(body['isOperatingExpense']) : true;
    const allowedRole: UserRole = body['allowedRole'] === 'OWNER' ? 'OWNER' : 'MANAGER';
    const nowIso = new Date().toISOString();
    try {
      await setDoc(doc(db, 'expenseCategories', catId), {
        id: catId,
        ownerUid: snap.ownerUid,
        name,
        isDefault: false,
        pnlGroup,
        isOperatingExpense,
        allowedRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `expenseCategories/${catId}`);
    }
    invalidateSnapshotCache();
    return {
      category: {
        id: catId,
        name,
        isDefault: false,
        pnlGroup,
        isOperatingExpense,
        allowedRole,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const catIdMatch = pathname.match(/^\/api\/expense-categories\/([^/]+)$/);
  if (catIdMatch && method === 'PATCH') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can update expense category access.', 403);
    const category = snap.expenseCategories.find((c) => c.id === catIdMatch[1]);
    if (!category) throw new ApiError('Expense category not found.', 404);
    const allowedRole: UserRole = body['allowedRole'] === 'OWNER' ? 'OWNER' : 'MANAGER';
    try {
      await updateDoc(doc(db, 'expenseCategories', category.id), {
        allowedRole,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `expenseCategories/${category.id}`);
    }
    invalidateSnapshotCache();
    return { category: { ...category, allowedRole, updatedAt: new Date().toISOString() } } as T;
  }

  // ---- Expenses ----
  if (pathname === '/api/expenses' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const managerCategoryIds = new Set(snap.expenseCategories.filter((c) => c.allowedRole === 'MANAGER').map((c) => c.id));
    const branchId = qp.get('branchId') || '';
    const categoryId = qp.get('categoryId') || '';
    const startDate = qp.get('startDate') || '';
    const endDate = qp.get('endDate') || '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      throw new ApiError('Unauthorized branch access.', 403);
    }
    const rows = snap.expenses
      .filter((e) => {
        if (!allowed.has(e.branchId)) return false;
        if (user.role === 'MANAGER' && !managerCategoryIds.has(e.categoryId)) return false;
        if (branchId && branchId !== 'ALL' && e.branchId !== branchId) return false;
        if (categoryId && categoryId !== 'ALL' && e.categoryId !== categoryId) return false;
        if (startDate && e.expenseDate < startDate) return false;
        if (endDate && e.expenseDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
    return { expenses: rows } as T;
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const branchId = clampStr(body['branchId'], 128);
    const categoryId = clampStr(body['categoryId'], 128);
    const expenseDate = body['expenseDate'];
    const description = clampStr(body['description'], 240);
    const amount = roundMoney(Number(body['amount'] ?? 0));
    const paymentMode: PaymentMode = (['Cash', 'UPI', 'Card', 'Bank'].includes(String(body['paymentMode']))
      ? String(body['paymentMode'])
      : 'Cash') as PaymentMode;

    if (!canAccessBranch(user, branchId)) throw new ApiError('You cannot record expenses for this branch.', 403);
    const cat = snap.expenseCategories.find((c) => c.id === categoryId);
    if (!cat) throw new ApiError('Expense category not found.', 404);
    if (user.role === 'MANAGER' && cat.allowedRole !== 'MANAGER') {
      throw new ApiError(`Only the Owner can add ${cat.name} expenses.`, 403);
    }
    if (!isIsoDate(expenseDate)) throw new ApiError('Valid expense date is required.', 400);
    if (!description) throw new ApiError('Description is required.', 400);
    if (!(amount > 0)) throw new ApiError('Amount must be greater than 0.', 400);

    const expenseId = newId();
    const billAttachmentName =
      typeof body['billAttachmentName'] === 'string' && body['billAttachmentName']
        ? clampStr(body['billAttachmentName'], 160)
        : null;
    const nowIso = new Date().toISOString();
    try {
      await setDoc(doc(db, 'expenses', expenseId), {
        id: expenseId,
        ownerUid: snap.ownerUid,
        branchId,
        categoryId,
        expenseDate,
        description,
        amount,
        paymentMode,
        billAttachmentName,
        billAttachmentUrl: null,
        createdBy: user.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `expenses/${expenseId}`);
    }
    await writeAuditLog(snap.ownerUid, {
      entityType: 'expenses',
      entityId: expenseId,
      action: 'CREATE',
      branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Logged ${cat.name} expense: ₹${amount.toLocaleString('en-IN')}`,
    });
    invalidateSnapshotCache();
    return {
      expense: {
        id: expenseId,
        branchId,
        categoryId,
        expenseDate,
        description,
        amount,
        paymentMode,
        billAttachmentName,
        billAttachmentUrl: null,
        createdBy: user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const expenseIdMatch = pathname.match(/^\/api\/expenses\/([^/]+)$/);
  if (expenseIdMatch && method === 'PATCH') {
    const expense = snap.expenses.find((e) => e.id === expenseIdMatch[1]);
    if (!expense) throw new ApiError('Expense record not found.', 404);
    if (!canAccessBranch(user, expense.branchId)) throw new ApiError('Unauthorized branch access.', 403);
    const nextBranchId = body['branchId'] !== undefined ? clampStr(body['branchId'], 128) : expense.branchId;
    const nextCategoryId = body['categoryId'] !== undefined ? clampStr(body['categoryId'], 128) : expense.categoryId;
    const cat = snap.expenseCategories.find((c) => c.id === nextCategoryId);
    if (!cat) throw new ApiError('Expense category not found.', 404);
    if (user.role === 'MANAGER' && cat.allowedRole !== 'MANAGER') {
      throw new ApiError(`Only the Owner can assign expenses to ${cat.name}.`, 403);
    }
    const nextDate = isIsoDate(body['expenseDate']) ? body['expenseDate'] : expense.expenseDate;
    const nextDesc = body['description'] !== undefined ? clampStr(body['description'], 240) : expense.description;
    const nextAmount = body['amount'] !== undefined ? roundMoney(Number(body['amount'])) : expense.amount;
    if (!(nextAmount > 0)) throw new ApiError('Amount must be greater than 0.', 400);
    const nextMode: PaymentMode = (['Cash', 'UPI', 'Card', 'Bank'].includes(String(body['paymentMode']))
      ? String(body['paymentMode'])
      : expense.paymentMode) as PaymentMode;
    const nextBill =
      body['billAttachmentName'] !== undefined
        ? body['billAttachmentName']
          ? clampStr(body['billAttachmentName'], 160)
          : null
        : expense.billAttachmentName;

    try {
      await updateDoc(doc(db, 'expenses', expense.id), {
        branchId: nextBranchId,
        categoryId: nextCategoryId,
        expenseDate: nextDate,
        description: nextDesc,
        amount: nextAmount,
        paymentMode: nextMode,
        billAttachmentName: nextBill,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `expenses/${expense.id}`);
    }
    invalidateSnapshotCache();
    return {
      expense: {
        ...expense,
        branchId: nextBranchId,
        categoryId: nextCategoryId,
        expenseDate: nextDate,
        description: nextDesc,
        amount: nextAmount,
        paymentMode: nextMode,
        billAttachmentName: nextBill,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  if (expenseIdMatch && method === 'DELETE') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can delete expenses.', 403);
    const expense = snap.expenses.find((e) => e.id === expenseIdMatch[1]);
    if (!expense) throw new ApiError('Expense record not found.', 404);
    try {
      await deleteDoc(doc(db, 'expenses', expense.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `expenses/${expense.id}`);
    }
    await writeAuditLog(snap.ownerUid, {
      entityType: 'expenses',
      entityId: expense.id,
      action: 'DELETE',
      branchId: expense.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted expense: ₹${expense.amount.toLocaleString('en-IN')}`,
    });
    invalidateSnapshotCache();
    return { ok: true } as T;
  }

  // ---- Staff Tips ----
  if (pathname === '/api/tips' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const branchId = qp.get('branchId') || '';
    const startDate = qp.get('startDate') || '';
    const endDate = qp.get('endDate') || '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      throw new ApiError('Unauthorized branch access.', 403);
    }
    const rows = snap.staffTips
      .filter((t) => {
        if (!allowed.has(t.branchId)) return false;
        if (branchId && branchId !== 'ALL' && t.branchId !== branchId) return false;
        if (startDate && t.tipDate < startDate) return false;
        if (endDate && t.tipDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.tipDate.localeCompare(a.tipDate));
    return { tips: rows } as T;
  }

  if (pathname === '/api/tips' && method === 'POST') {
    const branchId = clampStr(body['branchId'], 128);
    const staffId = clampStr(body['staffId'], 128);
    const tipDate = body['tipDate'];
    const amount = roundMoney(Number(body['amount'] ?? 0));
    const paymentMode: PaymentMode = (['Cash', 'UPI', 'Card', 'Bank'].includes(String(body['paymentMode']))
      ? String(body['paymentMode'])
      : 'Cash') as PaymentMode;
    const remarks = clampStr(body['remarks'], 240);
    if (!canAccessBranch(user, branchId)) throw new ApiError('Unauthorized branch access.', 403);
    if (!snap.staff.some((s) => s.id === staffId && s.branchId === branchId)) {
      throw new ApiError('Staff member not found in this branch.', 404);
    }
    if (!isIsoDate(tipDate)) throw new ApiError('Valid tip date is required.', 400);
    if (!(amount > 0)) throw new ApiError('Amount must be greater than 0.', 400);

    const tipId = newId();
    const nowIso = new Date().toISOString();
    try {
      await setDoc(doc(db, 'staffTips', tipId), {
        id: tipId,
        ownerUid: snap.ownerUid,
        branchId,
        staffId,
        tipDate,
        amount,
        paymentMode,
        remarks,
        createdBy: user.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staffTips/${tipId}`);
    }
    invalidateSnapshotCache();
    return {
      tip: {
        id: tipId,
        branchId,
        staffId,
        tipDate,
        amount,
        paymentMode,
        remarks,
        createdBy: user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const tipIdMatch = pathname.match(/^\/api\/tips\/([^/]+)$/);
  if (tipIdMatch && method === 'PATCH') {
    const tip = snap.staffTips.find((t) => t.id === tipIdMatch[1]);
    if (!tip) throw new ApiError('Tip record not found.', 404);
    if (!canAccessBranch(user, tip.branchId)) throw new ApiError('Unauthorized branch access.', 403);
    const nextBranchId = body['branchId'] !== undefined ? clampStr(body['branchId'], 128) : tip.branchId;
    const nextStaffId = body['staffId'] !== undefined ? clampStr(body['staffId'], 128) : tip.staffId;
    const nextDate = isIsoDate(body['tipDate']) ? body['tipDate'] : tip.tipDate;
    const nextAmount = body['amount'] !== undefined ? roundMoney(Number(body['amount'])) : tip.amount;
    if (!(nextAmount > 0)) throw new ApiError('Amount must be greater than 0.', 400);
    const nextMode: PaymentMode = (['Cash', 'UPI', 'Card', 'Bank'].includes(String(body['paymentMode']))
      ? String(body['paymentMode'])
      : tip.paymentMode) as PaymentMode;
    const nextRemarks = body['remarks'] !== undefined ? clampStr(body['remarks'], 240) : tip.remarks;
    try {
      await updateDoc(doc(db, 'staffTips', tip.id), {
        branchId: nextBranchId,
        staffId: nextStaffId,
        tipDate: nextDate,
        amount: nextAmount,
        paymentMode: nextMode,
        remarks: nextRemarks,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `staffTips/${tip.id}`);
    }
    invalidateSnapshotCache();
    return {
      tip: {
        ...tip,
        branchId: nextBranchId,
        staffId: nextStaffId,
        tipDate: nextDate,
        amount: nextAmount,
        paymentMode: nextMode,
        remarks: nextRemarks,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  if (tipIdMatch && method === 'DELETE') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can delete tips.', 403);
    const tip = snap.staffTips.find((t) => t.id === tipIdMatch[1]);
    if (!tip) throw new ApiError('Tip record not found.', 404);
    try {
      await deleteDoc(doc(db, 'staffTips', tip.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `staffTips/${tip.id}`);
    }
    invalidateSnapshotCache();
    return { ok: true } as T;
  }

  // ---- Package Incentives ----
  if (pathname === '/api/package-incentives' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const branchId = qp.get('branchId') || '';
    const startDate = qp.get('startDate') || '';
    const endDate = qp.get('endDate') || '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      throw new ApiError('Unauthorized branch access.', 403);
    }
    const rows = snap.packageIncentives
      .filter((p) => {
        if (!allowed.has(p.branchId)) return false;
        if (branchId && branchId !== 'ALL' && p.branchId !== branchId) return false;
        if (startDate && p.saleDate < startDate) return false;
        if (endDate && p.saleDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.saleDate.localeCompare(a.saleDate));
    return { incentives: rows } as T;
  }

  if (pathname === '/api/package-incentives' && method === 'POST') {
    const branchId = clampStr(body['branchId'], 128);
    const staffId = clampStr(body['staffId'], 128);
    const saleDate = body['saleDate'];
    const customerName = clampStr(body['customerName'], 120);
    const packageName = clampStr(body['packageName'], 160);
    const externalRefId = typeof body['externalRefId'] === 'string' && body['externalRefId'].trim()
      ? clampStr(body['externalRefId'], 80)
      : null;
    const packageValue = roundMoney(Number(body['packageValue'] ?? 0));
    const syncSource: 'manual' | 'package_system' = body['syncSource'] === 'package_system' ? 'package_system' : 'manual';

    if (!canAccessBranch(user, branchId)) throw new ApiError('Unauthorized branch access.', 403);
    const member = snap.staff.find((s) => s.id === staffId && s.branchId === branchId);
    if (!member) throw new ApiError('Staff member not found in this branch.', 404);
    if (!isIsoDate(saleDate)) throw new ApiError('Valid sale date is required.', 400);
    if (!(packageValue > 0)) throw new ApiError('Package value must be greater than 0.', 400);

    if (externalRefId && snap.packageIncentives.some((p) => p.externalRefId === externalRefId)) {
      throw new ApiError(`Package reference "${externalRefId}" has already been recorded.`, 409);
    }
    const normCust = customerName.toLowerCase();
    if (
      normCust &&
      snap.packageIncentives.some(
        (p) =>
          p.staffId === staffId &&
          p.saleDate === saleDate &&
          p.customerName.trim().toLowerCase() === normCust &&
          roundMoney(p.packageValue) === packageValue
      )
    ) {
      throw new ApiError('Duplicate incentive entry detected for this staff, date, customer, and package value.', 409);
    }

    const incentivePctSnapshot = DEFAULT_INCENTIVE_PCT;
    const incentiveAmount = roundMoney((packageValue * incentivePctSnapshot) / 100);
    const recordId = newId();
    const nowIso = new Date().toISOString();
    try {
      await setDoc(doc(db, 'packageIncentives', recordId), {
        id: recordId,
        ownerUid: snap.ownerUid,
        branchId,
        staffId,
        saleDate,
        customerName,
        packageName,
        externalRefId,
        packageValue,
        incentivePctSnapshot,
        incentiveAmount,
        syncSource,
        createdBy: user.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `packageIncentives/${recordId}`);
    }
    invalidateSnapshotCache();
    return {
      incentive: {
        id: recordId,
        branchId,
        staffId,
        saleDate,
        customerName,
        packageName,
        externalRefId,
        packageValue,
        incentivePctSnapshot,
        incentiveAmount,
        syncSource,
        createdBy: user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const incIdMatch = pathname.match(/^\/api\/package-incentives\/([^/]+)$/);
  if (incIdMatch && method === 'PATCH') {
    const record = snap.packageIncentives.find((p) => p.id === incIdMatch[1]);
    if (!record) throw new ApiError('Incentive record not found.', 404);
    if (!canAccessBranch(user, record.branchId)) throw new ApiError('Unauthorized branch access.', 403);
    const nextBranchId = body['branchId'] !== undefined ? clampStr(body['branchId'], 128) : record.branchId;
    const nextStaffId = body['staffId'] !== undefined ? clampStr(body['staffId'], 128) : record.staffId;
    const nextSaleDate = isIsoDate(body['saleDate']) ? body['saleDate'] : record.saleDate;
    const nextCustomer = body['customerName'] !== undefined ? clampStr(body['customerName'], 120) : record.customerName;
    const nextPackage = body['packageName'] !== undefined ? clampStr(body['packageName'], 160) : record.packageName;
    const nextRef =
      body['externalRefId'] !== undefined
        ? body['externalRefId']
          ? clampStr(body['externalRefId'], 80)
          : null
        : record.externalRefId;
    const nextValue = body['packageValue'] !== undefined ? roundMoney(Number(body['packageValue'])) : record.packageValue;
    if (!(nextValue > 0)) throw new ApiError('Package value must be greater than 0.', 400);
    const nextPct =
      user.role === 'OWNER' && body['incentivePctOverride'] !== undefined
        ? Math.min(100, Math.max(0, roundMoney(Number(body['incentivePctOverride']))))
        : record.incentivePctSnapshot;
    const nextAmt = roundMoney((nextValue * nextPct) / 100);
    const nextSync: 'manual' | 'package_system' = nextRef ? 'package_system' : 'manual';

    try {
      await updateDoc(doc(db, 'packageIncentives', record.id), {
        branchId: nextBranchId,
        staffId: nextStaffId,
        saleDate: nextSaleDate,
        customerName: nextCustomer,
        packageName: nextPackage,
        externalRefId: nextRef,
        packageValue: nextValue,
        incentivePctSnapshot: nextPct,
        incentiveAmount: nextAmt,
        syncSource: nextSync,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `packageIncentives/${record.id}`);
    }
    invalidateSnapshotCache();
    return {
      incentive: {
        ...record,
        branchId: nextBranchId,
        staffId: nextStaffId,
        saleDate: nextSaleDate,
        customerName: nextCustomer,
        packageName: nextPackage,
        externalRefId: nextRef,
        packageValue: nextValue,
        incentivePctSnapshot: nextPct,
        incentiveAmount: nextAmt,
        syncSource: nextSync,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  if (incIdMatch && method === 'DELETE') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can delete package incentives.', 403);
    const record = snap.packageIncentives.find((p) => p.id === incIdMatch[1]);
    if (!record) throw new ApiError('Incentive record not found.', 404);
    try {
      await deleteDoc(doc(db, 'packageIncentives', record.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `packageIncentives/${record.id}`);
    }
    invalidateSnapshotCache();
    return { ok: true } as T;
  }

  // ---- Daily Sales ----
  if (pathname === '/api/daily-sales' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const branchId = qp.get('branchId') || '';
    const startDate = qp.get('startDate') || '';
    const endDate = qp.get('endDate') || '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      throw new ApiError('Unauthorized branch access.', 403);
    }
    const rows = snap.dailySales
      .filter((s) => {
        if (!allowed.has(s.branchId)) return false;
        if (branchId && branchId !== 'ALL' && s.branchId !== branchId) return false;
        if (startDate && s.saleDate < startDate) return false;
        if (endDate && s.saleDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.saleDate.localeCompare(a.saleDate) || b.createdAt.localeCompare(a.createdAt));
    return { dailySales: rows } as T;
  }

  if (pathname === '/api/daily-sales' && method === 'POST') {
    const branchId = clampStr(body['branchId'], 128);
    const saleDate = body['saleDate'];
    if (!canAccessBranch(user, branchId)) throw new ApiError('Unauthorized branch access.', 403);
    if (!snap.branches.some((b) => b.id === branchId)) throw new ApiError('Branch not found.', 404);
    if (!isIsoDate(saleDate)) throw new ApiError('Valid sale date is required.', 400);
    const totalSale = roundMoney(Math.max(0, Number(body['totalSale'] ?? 0)));
    const cashReceived = roundMoney(Math.max(0, Number(body['cashReceived'] ?? 0)));
    const cardPayment = roundMoney(Math.max(0, Number(body['cardPayment'] ?? 0)));
    const upiPayment = roundMoney(totalSale - cashReceived - cardPayment);
    const remarks = clampStr(body['remarks'], 240);
    const saleId = newId();
    const nowIso = new Date().toISOString();
    try {
      await setDoc(doc(db, 'dailySales', saleId), {
        id: saleId,
        ownerUid: snap.ownerUid,
        branchId,
        saleDate,
        totalSale,
        cashReceived,
        cardPayment,
        upiPayment,
        remarks,
        createdBy: user.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `dailySales/${saleId}`);
    }
    invalidateSnapshotCache();
    return {
      record: {
        id: saleId,
        branchId,
        saleDate,
        totalSale,
        cashReceived,
        cardPayment,
        upiPayment,
        remarks,
        createdBy: user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  const saleIdMatch = pathname.match(/^\/api\/daily-sales\/([^/]+)$/);
  if (saleIdMatch && method === 'PATCH') {
    const record = snap.dailySales.find((s) => s.id === saleIdMatch[1]);
    if (!record) throw new ApiError('Daily sale entry not found.', 404);
    if (!canAccessBranch(user, record.branchId)) throw new ApiError('Unauthorized branch access.', 403);
    const nextBranchId = body['branchId'] !== undefined ? clampStr(body['branchId'], 128) : record.branchId;
    const nextDate = isIsoDate(body['saleDate']) ? body['saleDate'] : record.saleDate;
    const nextTotal = body['totalSale'] !== undefined ? roundMoney(Math.max(0, Number(body['totalSale']))) : record.totalSale;
    const nextCash = body['cashReceived'] !== undefined ? roundMoney(Math.max(0, Number(body['cashReceived']))) : record.cashReceived;
    const nextCard = body['cardPayment'] !== undefined ? roundMoney(Math.max(0, Number(body['cardPayment']))) : (record.cardPayment ?? 0);
    const nextUpi = roundMoney(nextTotal - nextCash - nextCard);
    const nextRemarks = body['remarks'] !== undefined ? clampStr(body['remarks'], 240) : record.remarks;
    try {
      await updateDoc(doc(db, 'dailySales', record.id), {
        branchId: nextBranchId,
        saleDate: nextDate,
        totalSale: nextTotal,
        cashReceived: nextCash,
        cardPayment: nextCard,
        upiPayment: nextUpi,
        remarks: nextRemarks,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `dailySales/${record.id}`);
    }
    invalidateSnapshotCache();
    return {
      record: {
        ...record,
        branchId: nextBranchId,
        saleDate: nextDate,
        totalSale: nextTotal,
        cashReceived: nextCash,
        cardPayment: nextCard,
        upiPayment: nextUpi,
        remarks: nextRemarks,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }

  if (saleIdMatch && method === 'DELETE') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can delete daily sale entries.', 403);
    const record = snap.dailySales.find((s) => s.id === saleIdMatch[1]);
    if (!record) throw new ApiError('Daily sale entry not found.', 404);
    try {
      await deleteDoc(doc(db, 'dailySales', record.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `dailySales/${record.id}`);
    }
    invalidateSnapshotCache();
    return { ok: true } as T;
  }

  // ---- Monthly Opening Balances ----
  if (pathname === '/api/opening-balances' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const branchId = qp.get('branchId') || '';
    const monthKey = qp.get('monthKey') || '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      throw new ApiError('Unauthorized branch access.', 403);
    }
    const rows = snap.monthlyOpeningBalances
      .filter((ob) => {
        if (!allowed.has(ob.branchId)) return false;
        if (branchId && branchId !== 'ALL' && ob.branchId !== branchId) return false;
        if (monthKey && ob.monthKey !== monthKey) return false;
        return true;
      })
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    return { openingBalances: rows } as T;
  }

  if (pathname === '/api/opening-balances' && method === 'PUT') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can update opening cash balances.', 403);
    const branchId = clampStr(body['branchId'], 128);
    const monthKey = body['monthKey'];
    const amount = roundMoney(Math.max(0, Number(body['amount'] ?? 0)));
    const remarks = clampStr(body['remarks'], 240);
    if (!snap.branches.some((b) => b.id === branchId)) throw new ApiError('Branch not found.', 404);
    if (!isMonthKey(monthKey)) throw new ApiError('Valid month (YYYY-MM) is required.', 400);

    const existing = snap.monthlyOpeningBalances.find((ob) => ob.branchId === branchId && ob.monthKey === monthKey);
    const nowIso = new Date().toISOString();
    if (existing) {
      try {
        await updateDoc(doc(db, 'monthlyOpeningBalances', existing.id), {
          amount,
          remarks,
          updatedBy: user.id,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `monthlyOpeningBalances/${existing.id}`);
      }
      invalidateSnapshotCache();
      return { openingBalance: { ...existing, amount, remarks, updatedBy: user.id, updatedAt: nowIso } } as T;
    }

    const id = newId();
    try {
      await setDoc(doc(db, 'monthlyOpeningBalances', id), {
        id,
        ownerUid: snap.ownerUid,
        branchId,
        monthKey,
        amount,
        remarks,
        updatedBy: user.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `monthlyOpeningBalances/${id}`);
    }
    invalidateSnapshotCache();
    return {
      openingBalance: {
        id,
        branchId,
        monthKey,
        amount,
        remarks,
        updatedBy: user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    } as T;
  }

  // ---- Cash Balance Summary ----
  if (pathname === '/api/cash-balance' && method === 'GET') {
    const allowed = allowedBranchIds(user, snap);
    const requested = qp.get('branchId') || '';
    const branchId = requested && requested !== 'ALL' ? requested : (allowed[0] ?? '');
    if (!branchId) throw new ApiError('No branch assigned.', 404);
    if (!canAccessBranch(user, branchId)) throw new ApiError('Unauthorized branch access.', 403);
    const date = isIsoDate(qp.get('date')) ? (qp.get('date') as string) : todayStr();
    const monthKey = date.slice(0, 7);
    const monthStart = `${monthKey}-01`;
    const isFirstDayOfMonth = date === monthStart;
    const ob = snap.monthlyOpeningBalances.find((i) => i.branchId === branchId && i.monthKey === monthKey);
    const openingBalance = ob ? roundMoney(ob.amount) : 0;

    let priorCashReceived = 0;
    let cashReceivedToday = 0;
    for (const sale of snap.dailySales) {
      if (sale.branchId !== branchId) continue;
      if (sale.saleDate >= monthStart && sale.saleDate < date) priorCashReceived += sale.cashReceived;
      else if (sale.saleDate === date) cashReceivedToday += sale.cashReceived;
    }
    let priorCashExpenses = 0;
    let cashExpensesToday = 0;
    let nonCashExpensesToday = 0;
    for (const exp of snap.expenses) {
      if (exp.branchId !== branchId) continue;
      if (exp.expenseDate >= monthStart && exp.expenseDate < date) {
        if (exp.paymentMode === 'Cash') priorCashExpenses += exp.amount;
      } else if (exp.expenseDate === date) {
        if (exp.paymentMode === 'Cash') cashExpensesToday += exp.amount;
        else nonCashExpensesToday += exp.amount;
      }
    }
    priorCashReceived = roundMoney(priorCashReceived);
    cashReceivedToday = roundMoney(cashReceivedToday);
    priorCashExpenses = roundMoney(priorCashExpenses);
    cashExpensesToday = roundMoney(cashExpensesToday);
    nonCashExpensesToday = roundMoney(nonCashExpensesToday);
    const yesterdayBalanceAfterExpenses = roundMoney(openingBalance + priorCashReceived - priorCashExpenses);
    const totalCashAvailable = roundMoney(yesterdayBalanceAfterExpenses + cashReceivedToday);
    const closingCashBalance = roundMoney(totalCashAvailable - cashExpensesToday);

    const summary: CashBalanceSummary = {
      branchId,
      date,
      monthKey,
      isFirstDayOfMonth,
      openingBalance,
      openingBalanceSet: Boolean(ob),
      openingBalanceRemarks: ob?.remarks ?? '',
      priorCashReceived,
      priorCashExpenses,
      yesterdayBalanceAfterExpenses,
      cashReceivedToday,
      totalCashAvailable,
      cashExpensesToday,
      nonCashExpensesToday,
      closingCashBalance,
    };
    return summary as T;
  }

  // ---- Dashboard (Owner Only) ----
  if (pathname === '/api/dashboard' && method === 'GET') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const startDate = isIsoDate(qp.get('startDate')) ? (qp.get('startDate') as string) : monthStartStr();
    const endDate = isIsoDate(qp.get('endDate')) ? (qp.get('endDate') as string) : todayStr();
    const branchId = qp.get('branchId') || 'ALL';
    return computeDashboard(snap, startDate, endDate, branchId, todayStr()) as T;
  }

  // ---- Manager Summary ----
  if (pathname === '/api/manager-summary' && method === 'GET') {
    const allowed = new Set(allowedBranchIds(user, snap));
    const today = todayStr();
    const monthStart = monthStartStr();
    const reqBranch = qp.get('branchId') || '';
    const branchId = reqBranch && allowed.has(reqBranch) ? reqBranch : (Array.from(allowed)[0] ?? '');
    const activeStaff = snap.staff.filter((s) => s.isActive && s.branchId === branchId);
    const todayAtt = snap.attendance.filter((a) => a.branchId === branchId && a.attendanceDate === today);
    const monthAtt = snap.attendance.filter((a) => a.branchId === branchId && a.attendanceDate >= monthStart && a.attendanceDate <= today);
    const monthExp = snap.expenses.filter((e) => e.branchId === branchId && e.expenseDate >= monthStart && e.expenseDate <= today);
    const monthSales = snap.dailySales.filter((s) => s.branchId === branchId && s.saleDate >= monthStart && s.saleDate <= today);
    const monthTips = snap.staffTips.filter((t) => t.branchId === branchId && t.tipDate >= monthStart && t.tipDate <= today);
    const monthInc = snap.packageIncentives.filter((p) => p.branchId === branchId && p.saleDate >= monthStart && p.saleDate <= today);

    const monthKey = today.slice(0, 7);
    const [curYear, curMonth] = monthKey.split('-').map(Number);
    const daysInMonth = curYear && curMonth ? new Date(curYear, curMonth, 0).getDate() : 30;
    let monthSalaryAfterLeave = 0;
    let monthOtIncentiveTotal = 0;
    for (const member of activeStaff) {
      const mRecs = monthAtt.filter((a) => a.staffId === member.id);
      const presentDays = mRecs.filter((a) => a.status === 'Present').length;
      const weekOffDays = mRecs.filter((a) => a.status === 'WeekOFF').length;
      const leaveRecs = mRecs.filter((a) => a.status === 'Leave');
      const weekdayLeaves = leaveRecs.filter((a) => !isWeekendISO(a.attendanceDate)).length;
      const weekendLeaves = leaveRecs.filter((a) => isWeekendISO(a.attendanceDate)).length;
      const netPayableDays = Math.max(0, presentDays + weekOffDays - (weekdayLeaves + weekendLeaves * 2));
      const otHours = roundMoney(
        mRecs.filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0).reduce((s, a) => s + (a.otHours ?? 0), 0)
      );
      monthSalaryAfterLeave += roundMoney(netPayableDays * (member.monthlySalary / daysInMonth));
      monthOtIncentiveTotal += calculateOtIncentive(member.monthlySalary, otHours);
    }
    monthSalaryAfterLeave = roundMoney(monthSalaryAfterLeave);
    monthOtIncentiveTotal = roundMoney(monthOtIncentiveTotal);

    const managerCatIds = new Set(snap.expenseCategories.filter((c) => c.allowedRole === 'MANAGER').map((c) => c.id));
    const visibleExp = user.role === 'MANAGER' ? monthExp.filter((e) => managerCatIds.has(e.categoryId)) : monthExp;
    const monthExpensesTotal = roundMoney(visibleExp.reduce((s, e) => s + e.amount, 0));
    const monthTipsTotal = roundMoney(monthTips.reduce((s, t) => s + t.amount, 0));
    const monthIncentivesTotal = roundMoney(monthInc.reduce((s, p) => s + p.incentiveAmount, 0));
    const openingRec = snap.monthlyOpeningBalances.find((o) => o.branchId === branchId && o.monthKey === monthKey);
    const openingBalance = openingRec ? roundMoney(openingRec.amount) : 0;
    const monthTotalSales = roundMoney(monthSales.reduce((s, x) => s + x.totalSale, 0));
    const monthCashReceivedTotal = roundMoney(monthSales.reduce((s, x) => s + x.cashReceived, 0));
    const monthCashExpensesTotal = roundMoney(monthExp.filter((e) => e.paymentMode === 'Cash').reduce((s, e) => s + e.amount, 0));

    return {
      branchId,
      today,
      activeStaffCount: activeStaff.length,
      presentToday: todayAtt.filter((a) => a.status === 'Present').length,
      weekOffToday: todayAtt.filter((a) => a.status === 'WeekOFF').length,
      leaveToday: todayAtt.filter((a) => a.status === 'Leave').length,
      otToday: todayAtt.filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0).length,
      monthOtHoursTotal: roundMoney(
        monthAtt.filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0).reduce((s, a) => s + (a.otHours ?? 0), 0)
      ),
      monthOtIncentiveTotal,
      monthSalaryAfterLeave,
      monthTotalSalariesTillDate: roundMoney(monthSalaryAfterLeave + monthOtIncentiveTotal + monthIncentivesTotal + monthTipsTotal),
      monthTotalSales,
      monthDailySaleCount: monthSales.length,
      monthCashReceivedTotal,
      monthCashExpensesTotal,
      openingBalance,
      openingBalanceSet: Boolean(openingRec),
      availableCashInCounter: roundMoney(openingBalance + monthCashReceivedTotal - monthCashExpensesTotal),
      monthExpensesTotal,
      monthTipsTotal,
      monthIncentivesTotal,
      unmarkedCount: Math.max(0, activeStaff.length - todayAtt.length),
      todayDailySaleCount: monthSales.filter((s) => s.saleDate === today).length,
      todayExpensesCount: visibleExp.filter((e) => e.expenseDate === today).length,
      todayTipsCount: monthTips.filter((t) => t.tipDate === today).length,
      todayIncentivesCount: monthInc.filter((p) => p.saleDate === today).length,
    } as T;
  }

  // ---- P&L (Owner Only) ----
  if (pathname === '/api/pnl' && method === 'GET') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const startDate = isIsoDate(qp.get('startDate')) ? (qp.get('startDate') as string) : monthStartStr();
    const endDate = isIsoDate(qp.get('endDate')) ? (qp.get('endDate') as string) : todayStr();
    const branchId = qp.get('branchId') || 'ALL';
    const consolidated = computePnL(snap, startDate, endDate, null, 'Consolidated (All Branches)');
    const branches = snap.branches.map((b) => computePnL(snap, startDate, endDate, b.id, b.name));
    const selected =
      branchId && branchId !== 'ALL'
        ? (branches.find((b) => b.scopeLabel === snap.branches.find((br) => br.id === branchId)?.name) ?? consolidated)
        : consolidated;
    const monthKeySet = new Set(selected.monthKeys);
    const manualExpenses = snap.pnlManualExpenses.filter(
      (m) => monthKeySet.has(m.monthKey) && (!branchId || branchId === 'ALL' || m.branchId === branchId)
    );
    return { selected, consolidated, branches, manualExpenses } as T;
  }

  if (pathname === '/api/pnl-manual-expenses' && method === 'GET') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const branchId = qp.get('branchId') || '';
    const monthKey = qp.get('monthKey') || '';
    const rows = snap.pnlManualExpenses.filter(
      (m) => (!branchId || branchId === 'ALL' || m.branchId === branchId) && (!monthKey || m.monthKey === monthKey)
    );
    return { manualExpenses: rows } as T;
  }

  if (pathname === '/api/pnl-manual-expenses' && method === 'PUT') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const branchId = clampStr(body['branchId'], 128);
    const monthKey = body['monthKey'];
    if (!snap.branches.some((b) => b.id === branchId)) throw new ApiError('Branch not found.', 404);
    if (!isMonthKey(monthKey)) throw new ApiError('Valid month (YYYY-MM) is required.', 400);
    const values = {
      rent: roundMoney(Math.max(0, Number(body['rent'] ?? 0))),
      maintenance: roundMoney(Math.max(0, Number(body['maintenance'] ?? 0))),
      royalty: roundMoney(Math.max(0, Number(body['royalty'] ?? 0))),
      powerBill: roundMoney(Math.max(0, Number(body['powerBill'] ?? 0))),
      marketing: roundMoney(Math.max(0, Number(body['marketing'] ?? 0))),
    };
    const existing = snap.pnlManualExpenses.find((m) => m.branchId === branchId && m.monthKey === monthKey);
    const nowIso = new Date().toISOString();
    if (existing) {
      try {
        await updateDoc(doc(db, 'pnlManualExpenses', existing.id), {
          ...values,
          updatedBy: user.id,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `pnlManualExpenses/${existing.id}`);
      }
      invalidateSnapshotCache();
      return { manualExpense: { ...existing, ...values, updatedBy: user.id, updatedAt: nowIso } } as T;
    }
    const id = newId();
    try {
      await setDoc(doc(db, 'pnlManualExpenses', id), {
        id,
        ownerUid: snap.ownerUid,
        branchId,
        monthKey,
        ...values,
        updatedBy: user.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `pnlManualExpenses/${id}`);
    }
    invalidateSnapshotCache();
    return { manualExpense: { id, branchId, monthKey, ...values, updatedBy: user.id, createdAt: nowIso, updatedAt: nowIso } } as T;
  }

  // ---- Saved P&L Reports (Owner Only) ----
  if (pathname === '/api/pnl-reports' && method === 'GET') {
    if (user.role !== 'OWNER') throw new ApiError('Owner access required.', 403);
    const branchId = qp.get('branchId') || '';
    const monthKey = qp.get('monthKey') || '';
    const reports = snap.savedPnLReports
      .filter((r) => (!branchId || branchId === 'ALL' || r.branchId === branchId) && (!monthKey || r.monthKey === monthKey))
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey) || a.branchName.localeCompare(b.branchName));
    return { reports } as T;
  }

  if (pathname === '/api/pnl-reports/run' && method === 'POST') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can run and save P&L reports.', 403);
    const branchId = clampStr(body['branchId'], 128);
    const monthKey = body['monthKey'];
    const branch = snap.branches.find((b) => b.id === branchId);
    if (!branch) throw new ApiError('Branch not found.', 404);
    if (!isMonthKey(monthKey)) throw new ApiError('Valid month (YYYY-MM) is required.', 400);

    const [year, month] = monthKey.split('-').map(Number);
    const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 30;
    const startDate = `${monthKey}-01`;
    const endDate = `${monthKey}-${String(daysInMonth).padStart(2, '0')}`;
    const manualValues = {
      rent: roundMoney(Math.max(0, Number(body['rent'] ?? 0))),
      maintenance: roundMoney(Math.max(0, Number(body['maintenance'] ?? 0))),
      royalty: roundMoney(Math.max(0, Number(body['royalty'] ?? 0))),
      powerBill: roundMoney(Math.max(0, Number(body['powerBill'] ?? 0))),
      marketing: roundMoney(Math.max(0, Number(body['marketing'] ?? 0))),
    };

    const existingManual = snap.pnlManualExpenses.find((m) => m.branchId === branch.id && m.monthKey === monthKey);
    const nowIso = new Date().toISOString();
    let updatedManualList: PnLManualExpense[];
    if (existingManual) {
      try {
        await updateDoc(doc(db, 'pnlManualExpenses', existingManual.id), {
          ...manualValues,
          updatedBy: user.id,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `pnlManualExpenses/${existingManual.id}`);
      }
      updatedManualList = snap.pnlManualExpenses.map((m) =>
        m.id === existingManual.id ? { ...m, ...manualValues, updatedBy: user.id, updatedAt: nowIso } : m
      );
    } else {
      const mId = newId();
      try {
        await setDoc(doc(db, 'pnlManualExpenses', mId), {
          id: mId,
          ownerUid: snap.ownerUid,
          branchId: branch.id,
          monthKey,
          ...manualValues,
          updatedBy: user.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `pnlManualExpenses/${mId}`);
      }
      updatedManualList = [
        ...snap.pnlManualExpenses,
        { id: mId, branchId: branch.id, monthKey, ...manualValues, updatedBy: user.id, createdAt: nowIso, updatedAt: nowIso },
      ];
    }

    const updatedSnap: FirestoreSnapshot = { ...snap, pnlManualExpenses: updatedManualList };
    const computed = computePnL(updatedSnap, startDate, endDate, branch.id, branch.name);
    const meta = computed.expenseBreakdownMeta;

    const existingReport = snap.savedPnLReports.find((r) => r.branchId === branch.id && r.monthKey === monthKey);
    const reportFields = {
      branchName: clampStr(branch.name, 120),
      startDate,
      endDate,
      hasValidatedRevenue: computed.hasValidatedRevenue,
      totalRevenue: computed.revenue.totalRevenue,
      rent: computed.expenses.rent,
      maintenance: computed.expenses.maintenance,
      royalty: computed.expenses.royalty,
      salaries: computed.expenses.salaries,
      baseSalaries: meta?.baseSalaries ?? computed.expenses.salaries,
      otIncentives: meta?.otIncentives ?? 0,
      incentives: computed.expenses.incentives,
      packageIncentives: meta?.packageIncentives ?? 0,
      staffTips: meta?.staffTips ?? computed.separateItems.staffTips,
      powerBill: computed.expenses.powerBill,
      products: computed.expenses.products,
      marketing: computed.expenses.marketing,
      salonExpenses: computed.expenses.salonExpenses,
      totalOperatingExpenses: computed.expenses.totalOperatingExpenses,
      operatingProfit: computed.operatingProfit,
      operatingMarginPct: computed.operatingMarginPct,
      staffAdvances: computed.separateItems.staffAdvances,
      ownerWithdrawals: computed.separateItems.ownerWithdrawals,
      packageCollections: computed.separateItems.packageCollections,
      packageRedemptions: computed.separateItems.packageRedemptions,
      outstandingPackageObligations: computed.separateItems.outstandingPackageObligations,
      runByUserId: user.id,
      runByName: clampStr(user.fullName, 120),
    };

    if (existingReport) {
      try {
        await updateDoc(doc(db, 'savedPnLReports', existingReport.id), {
          ...reportFields,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `savedPnLReports/${existingReport.id}`);
      }
      await writeAuditLog(snap.ownerUid, {
        entityType: 'pnl_reports',
        entityId: existingReport.id,
        action: 'UPDATE',
        branchId: branch.id,
        actorUserId: user.id,
        actorName: user.fullName,
        summary: `Re-ran & updated P&L report for ${branch.name} (${monthKey})`,
      });
      invalidateSnapshotCache();
      return { report: { ...existingReport, ...reportFields, updatedAt: nowIso }, isUpdate: true } as T;
    }

    const rId = newId();
    try {
      await setDoc(doc(db, 'savedPnLReports', rId), {
        id: rId,
        ownerUid: snap.ownerUid,
        branchId: branch.id,
        monthKey,
        ...reportFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `savedPnLReports/${rId}`);
    }
    await writeAuditLog(snap.ownerUid, {
      entityType: 'pnl_reports',
      entityId: rId,
      action: 'CREATE',
      branchId: branch.id,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Ran & saved P&L report for ${branch.name} (${monthKey})`,
    });
    invalidateSnapshotCache();
    return {
      report: {
        id: rId,
        branchId: branch.id,
        monthKey,
        ...reportFields,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      isUpdate: false,
    } as T;
  }

  const pnlReportIdMatch = pathname.match(/^\/api\/pnl-reports\/([^/]+)$/);
  if (pnlReportIdMatch && method === 'DELETE') {
    if (user.role !== 'OWNER') throw new ApiError('Only the Owner can delete saved P&L reports.', 403);
    const report = snap.savedPnLReports.find((r) => r.id === pnlReportIdMatch[1]);
    if (!report) throw new ApiError('Saved P&L report not found.', 404);
    try {
      await deleteDoc(doc(db, 'savedPnLReports', report.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `savedPnLReports/${report.id}`);
    }
    await writeAuditLog(snap.ownerUid, {
      entityType: 'pnl_reports',
      entityId: report.id,
      action: 'DELETE',
      branchId: report.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted saved P&L report for ${report.branchName} (${report.monthKey})`,
    });
    invalidateSnapshotCache();
    return { ok: true } as T;
  }

  throw new ApiError(`Endpoint not available: ${method} ${pathname}`, 404);
}
