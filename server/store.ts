import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AttendanceRecord,
  AuditLog,
  Branch,
  DailySaleRecord,
  ExpenseCategory,
  ExpenseRecord,
  IncentiveSetting,
  MonthlyOpeningBalance,
  PackageIncentiveRecord,
  PnLManualExpense,
  RevenueEntry,
  SavedPnLReport,
  StaffMember,
  StaffTipRecord,
  User,
} from '../src/types.ts';

export interface StoredUser extends User {
  passwordHash: string;
  resetTokenHash: string | null;
  resetTokenExpiresAt: string | null;
}

export interface DatabaseSchema {
  users: StoredUser[];
  branches: Branch[];
  staff: StaffMember[];
  attendance: AttendanceRecord[];
  expenseCategories: ExpenseCategory[];
  expenses: ExpenseRecord[];
  staffTips: StaffTipRecord[];
  incentiveSettings: IncentiveSetting[];
  packageIncentives: PackageIncentiveRecord[];
  revenueEntries: RevenueEntry[];
  dailySales: DailySaleRecord[];
  monthlyOpeningBalances: MonthlyOpeningBalance[];
  pnlManualExpenses: PnLManualExpense[];
  savedPnLReports: SavedPnLReport[];
  auditLogs: AuditLog[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'salonledger.json');

export const DEFAULT_INCENTIVE_PCT = 5;

export function sanitizeUser(u: StoredUser): User {
  const { passwordHash: _ph, resetTokenHash: _rt, resetTokenExpiresAt: _rte, ...rest } = u;
  return rest;
}

export function uuid(): string {
  return crypto.randomUUID();
}

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export const FLAT_OT_RATE_PER_HOUR = 50;

export function calculateOtIncentive(_monthlySalary: number, otHours: number): number {
  if (!otHours || otHours <= 0) return 0;
  return roundMoney(otHours * FLAT_OT_RATE_PER_HOUR);
}

/**
 * Ensures every MANAGER user has a single corresponding StaffMember record in
 * their primary assigned branch so they appear in the Staff Directory, daily
 * attendance, and monthly salary / P&L payroll calculations.
 */
export function syncManagerStaffRecord(db: DatabaseSchema, user: StoredUser): boolean {
  if (user.role !== 'MANAGER') return false;
  const primaryBranchId = user.branchIds.find((bid) => db.branches.some((b) => b.id === bid));
  if (!primaryBranchId) return false;

  const existing = db.staff.find((s) => s.userId === user.id);
  const now = new Date().toISOString();
  const normalizedSalary = roundMoney(user.salary ?? 0);
  const normalizedPhone = user.mobile ?? '';

  if (existing) {
    let updated = false;
    if (existing.branchId !== primaryBranchId) {
      existing.branchId = primaryBranchId;
      updated = true;
    }
    if (existing.fullName !== user.fullName) {
      existing.fullName = user.fullName;
      updated = true;
    }
    if (existing.roleTitle !== 'Manager') {
      existing.roleTitle = 'Manager';
      updated = true;
    }
    if (existing.phone !== normalizedPhone) {
      existing.phone = normalizedPhone;
      updated = true;
    }
    if (existing.email !== user.email) {
      existing.email = user.email;
      updated = true;
    }
    if (existing.monthlySalary !== normalizedSalary) {
      existing.monthlySalary = normalizedSalary;
      updated = true;
    }
    if (existing.isActive !== user.isActive) {
      existing.isActive = user.isActive;
      updated = true;
    }
    if (updated) {
      existing.updatedAt = now;
    }
    return updated;
  }

  db.staff.push({
    id: uuid(),
    branchId: primaryBranchId,
    userId: user.id,
    fullName: user.fullName,
    roleTitle: 'Manager',
    phone: normalizedPhone,
    email: user.email,
    joiningDate: (user.createdAt || now).slice(0, 10),
    monthlySalary: normalizedSalary,
    incentivePct: DEFAULT_INCENTIVE_PCT,
    isActive: user.isActive,
    createdAt: now,
    updatedAt: now,
  });
  return true;
}

function createInitialSeed(): DatabaseSchema {
  const now = new Date().toISOString();

  const catIds = {
    rent: '22222222-2222-4222-8222-222222222201',
    electricity: '22222222-2222-4222-8222-222222222202',
    water: '22222222-2222-4222-8222-222222222203',
    internet: '22222222-2222-4222-8222-222222222204',
    salary: '22222222-2222-4222-8222-222222222205',
    advances: '22222222-2222-4222-8222-222222222206',
    products: '22222222-2222-4222-8222-222222222207',
    maintenance: '22222222-2222-4222-8222-222222222208',
    housekeeping: '22222222-2222-4222-8222-222222222209',
    marketing: '22222222-2222-4222-8222-222222222210',
    misc: '22222222-2222-4222-8222-222222222211',
    ownerDraw: '22222222-2222-4222-8222-222222222212',
    milk: '22222222-2222-4222-8222-222222222213',
    waterBottles: '22222222-2222-4222-8222-222222222214',
    kitchenUtilities: '22222222-2222-4222-8222-222222222215',
    dailyProducts: '22222222-2222-4222-8222-222222222216',
    refreshments: '22222222-2222-4222-8222-222222222217',
    laundry: '22222222-2222-4222-8222-222222222218',
    stationery: '22222222-2222-4222-8222-222222222219',
  };

  const expenseCategories: ExpenseCategory[] = [
    { id: catIds.rent, name: 'Rent', isDefault: true, pnlGroup: 'Rent', isOperatingExpense: true, allowedRole: 'OWNER', createdAt: now, updatedAt: now },
    { id: catIds.electricity, name: 'Electricity', isDefault: true, pnlGroup: 'Electricity', isOperatingExpense: true, allowedRole: 'OWNER', createdAt: now, updatedAt: now },
    { id: catIds.water, name: 'Water', isDefault: true, pnlGroup: 'Water', isOperatingExpense: true, allowedRole: 'OWNER', createdAt: now, updatedAt: now },
    { id: catIds.internet, name: 'Internet', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'OWNER', createdAt: now, updatedAt: now },
    { id: catIds.products, name: 'Products', isDefault: true, pnlGroup: 'Products', isOperatingExpense: true, allowedRole: 'OWNER', createdAt: now, updatedAt: now },
    { id: catIds.marketing, name: 'Marketing', isDefault: true, pnlGroup: 'Marketing', isOperatingExpense: true, allowedRole: 'OWNER', createdAt: now, updatedAt: now },
    { id: catIds.ownerDraw, name: 'Owner Withdrawals', isDefault: true, pnlGroup: 'Owner Withdrawals', isOperatingExpense: false, allowedRole: 'OWNER', createdAt: now, updatedAt: now },
    { id: catIds.milk, name: 'Milk', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.waterBottles, name: 'Water Bottles', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.kitchenUtilities, name: 'Kitchen Utilities', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.dailyProducts, name: 'Daily Products', isDefault: true, pnlGroup: 'Products', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.refreshments, name: 'Tea & Refreshments', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.laundry, name: 'Laundry & Towels', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.stationery, name: 'Stationery & Printing', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.housekeeping, name: 'Housekeeping', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.maintenance, name: 'Maintenance', isDefault: true, pnlGroup: 'Maintenance', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.salary, name: 'Staff Salary', isDefault: true, pnlGroup: 'Staff Salaries', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.advances, name: 'Staff Advances', isDefault: true, pnlGroup: 'Staff Advances', isOperatingExpense: false, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
    { id: catIds.misc, name: 'Miscellaneous', isDefault: true, pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'MANAGER', createdAt: now, updatedAt: now },
  ];

  const incentiveSettings: IncentiveSetting[] = [
    { id: uuid(), branchId: null, staffId: null, defaultPercentage: DEFAULT_INCENTIVE_PCT, effectiveFrom: '2026-01-01', updatedBy: null, createdAt: now, updatedAt: now },
  ];

  return {
    users: [],
    branches: [],
    staff: [],
    attendance: [],
    expenseCategories,
    expenses: [],
    staffTips: [],
    incentiveSettings,
    packageIncentives: [],
    revenueEntries: [],
    dailySales: [],
    monthlyOpeningBalances: [],
    pnlManualExpenses: [],
    savedPnLReports: [],
    auditLogs: [],
  };
}

let cachedDb: DatabaseSchema | null = null;

function migrateExistingData(db: DatabaseSchema): boolean {
  let changed = false;
  for (const br of db.branches) {
    if (!br.location) {
      br.location = br.city || br.address || '';
      changed = true;
    }
    if (typeof br.target !== 'number' || Number.isNaN(br.target)) {
      br.target = 0;
      changed = true;
    }
  }
  const branchMap = new Map(db.branches.map((b) => [b.id, b]));
  for (const u of db.users) {
    if (!u.username) {
      u.username = u.email.split('@')[0]?.toLowerCase() || 'user';
      changed = true;
    }
    if (u.mobile === undefined) {
      u.mobile = '';
      changed = true;
    }
    if (typeof u.salary !== 'number' || Number.isNaN(u.salary)) {
      u.salary = 0;
      changed = true;
    }
    if (u.role === 'MANAGER') {
      const targetSum = u.branchIds.reduce((sum, bid) => sum + (branchMap.get(bid)?.target ?? 0), 0);
      if (u.target !== targetSum) {
        u.target = targetSum;
        changed = true;
      }
    } else if (typeof u.target !== 'number') {
      u.target = 0;
      changed = true;
    }
  }
  const staffMap = new Map(db.staff.map((s) => [s.id, s]));
  for (const rec of db.attendance) {
    const rawStatus = rec.status as string;
    if (rawStatus === 'Absent') {
      rec.status = 'Leave';
      rec.otHours = 0;
      rec.otIncentive = 0;
      changed = true;
    } else if (rawStatus === 'Half Day') {
      rec.status = 'Present';
      rec.otHours = rec.otHours && rec.otHours > 0 ? rec.otHours : 2;
      rec.otIncentive = calculateOtIncentive(staffMap.get(rec.staffId)?.monthlySalary ?? 0, rec.otHours);
      changed = true;
    } else if (rawStatus === 'OT') {
      rec.status = 'Present';
      changed = true;
    }
    if (rec.status === 'Present' && typeof rec.otHours === 'number' && rec.otHours > 0) {
      const expected = calculateOtIncentive(staffMap.get(rec.staffId)?.monthlySalary ?? 0, rec.otHours);
      if (rec.otIncentive !== expected) {
        rec.otIncentive = expected;
        changed = true;
      }
    } else if ((rec.otHours ?? 0) !== 0 || (rec.otIncentive ?? 0) !== 0 || typeof rec.otHours !== 'number' || typeof rec.otIncentive !== 'number') {
      rec.otHours = 0;
      rec.otIncentive = 0;
      changed = true;
    }
  }
  if (!Array.isArray(db.dailySales)) {
    db.dailySales = [];
    changed = true;
  } else {
    for (const s of db.dailySales) {
      if (typeof s.cardPayment !== 'number' || Number.isNaN(s.cardPayment)) {
        s.cardPayment = 0;
        changed = true;
      }
      const expectedUpi = roundMoney(s.totalSale - s.cashReceived - s.cardPayment);
      if (typeof s.upiPayment !== 'number' || Number.isNaN(s.upiPayment) || s.upiPayment !== expectedUpi) {
        s.upiPayment = expectedUpi;
        changed = true;
      }
    }
  }
  if (!Array.isArray(db.monthlyOpeningBalances)) {
    db.monthlyOpeningBalances = [];
    changed = true;
  }
  if (!Array.isArray(db.pnlManualExpenses)) {
    db.pnlManualExpenses = [];
    changed = true;
  }
  if (!Array.isArray(db.savedPnLReports)) {
    db.savedPnLReports = [];
    changed = true;
  }
  const managerCategoryNames = new Set([
    'staff salary',
    'staff advances',
    'maintenance',
    'housekeeping',
    'miscellaneous',
    'milk',
    'water bottles',
    'kitchen utilities',
    'daily products',
    'tea & refreshments',
    'laundry & towels',
    'stationery & printing',
  ]);
  for (const cat of db.expenseCategories) {
    if (cat.allowedRole !== 'OWNER' && cat.allowedRole !== 'MANAGER') {
      cat.allowedRole = managerCategoryNames.has(cat.name.toLowerCase()) ? 'MANAGER' : 'OWNER';
      changed = true;
    }
  }
  const now = new Date().toISOString();
  const dailyManagerCategories: Array<{ id: string; name: string; pnlGroup: ExpenseCategory['pnlGroup'] }> = [
    { id: '22222222-2222-4222-8222-222222222213', name: 'Milk', pnlGroup: 'Other Expenses' },
    { id: '22222222-2222-4222-8222-222222222214', name: 'Water Bottles', pnlGroup: 'Other Expenses' },
    { id: '22222222-2222-4222-8222-222222222215', name: 'Kitchen Utilities', pnlGroup: 'Other Expenses' },
    { id: '22222222-2222-4222-8222-222222222216', name: 'Daily Products', pnlGroup: 'Products' },
    { id: '22222222-2222-4222-8222-222222222217', name: 'Tea & Refreshments', pnlGroup: 'Other Expenses' },
    { id: '22222222-2222-4222-8222-222222222218', name: 'Laundry & Towels', pnlGroup: 'Other Expenses' },
    { id: '22222222-2222-4222-8222-222222222219', name: 'Stationery & Printing', pnlGroup: 'Other Expenses' },
  ];
  for (const item of dailyManagerCategories) {
    if (!db.expenseCategories.some((c) => c.name.toLowerCase() === item.name.toLowerCase())) {
      db.expenseCategories.push({
        id: item.id,
        name: item.name,
        isDefault: true,
        pnlGroup: item.pnlGroup,
        isOperatingExpense: true,
        allowedRole: 'MANAGER',
        createdAt: now,
        updatedAt: now,
      });
      changed = true;
    }
  }
  for (const member of db.staff) {
    if (member.incentivePct !== DEFAULT_INCENTIVE_PCT) {
      member.incentivePct = DEFAULT_INCENTIVE_PCT;
      changed = true;
    }
  }
  for (const setting of db.incentiveSettings) {
    if (setting.defaultPercentage !== DEFAULT_INCENTIVE_PCT) {
      setting.defaultPercentage = DEFAULT_INCENTIVE_PCT;
      changed = true;
    }
  }
  for (const u of db.users) {
    if (u.role === 'MANAGER' && syncManagerStaffRecord(db, u)) {
      changed = true;
    }
  }
  return changed;
}

function ensureLoaded(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      const migrated = migrateExistingData(parsed);
      if (migrated) {
        persist(parsed);
      }
      cachedDb = parsed;
      return cachedDb;
    } catch (error) {
      console.error('Failed to read salonledger store, initializing fresh seed:', error);
    }
  }
  const seed = createInitialSeed();
  persist(seed);
  cachedDb = seed;
  return cachedDb;
}

function persist(db: DatabaseSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tempFile = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempFile, DATA_FILE);
}

export function getDb(): DatabaseSchema {
  return ensureLoaded();
}

export function saveDb(db: DatabaseSchema): void {
  cachedDb = db;
  persist(db);
}

export function logAudit(
  db: DatabaseSchema,
  entry: Omit<AuditLog, 'id' | 'createdAt'>
): void {
  db.auditLogs.unshift({
    id: uuid(),
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
}

export function canAccessBranch(user: StoredUser, branchId: string): boolean {
  if (!user.isActive) return false;
  if (user.role === 'OWNER') return true;
  return user.branchIds.includes(branchId);
}

export function allowedBranchIds(user: StoredUser, db: DatabaseSchema): string[] {
  if (user.role === 'OWNER') {
    return db.branches.map((b) => b.id);
  }
  return user.branchIds.filter((id) => db.branches.some((b) => b.id === id));
}
