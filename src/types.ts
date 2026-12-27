export type UserRole = 'OWNER' | 'MANAGER';
export type AttendanceStatus = 'Present' | 'WeekOFF' | 'Leave';
export type PaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank';

export const STAFF_ROLE_TITLES = [
  'Manager',
  'Female All rounder',
  'Male All rounder',
  'Beautician',
  'Unisex Hair Stylist',
  'Maid',
] as const;
export type RevenueType =
  | 'service'
  | 'other'
  | 'package_collection'
  | 'package_redemption';

export type PnLGroup =
  | 'Rent'
  | 'Electricity'
  | 'Water'
  | 'Staff Salaries'
  | 'Staff Incentives'
  | 'Products'
  | 'Maintenance'
  | 'Marketing'
  | 'Other Expenses'
  | 'Staff Advances'
  | 'Owner Withdrawals';

export interface User {
  id: string;
  username?: string;
  email: string;
  fullName: string;
  mobile?: string;
  salary?: number;
  target?: number;
  role: UserRole;
  branchIds: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  location: string;
  city: string;
  address: string;
  phone: string;
  target: number;
  managerUserId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StaffMember {
  id: string;
  branchId: string;
  userId?: string | null;
  fullName: string;
  roleTitle: string;
  phone: string;
  email: string;
  joiningDate: string;
  monthlySalary: number;
  incentivePct: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  branchId: string;
  staffId: string;
  attendanceDate: string; // YYYY-MM-DD
  status: AttendanceStatus;
  otHours?: number;
  otIncentive?: number;
  checkIn: string;
  checkOut: string;
  remarks: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  isDefault: boolean;
  pnlGroup: PnLGroup;
  isOperatingExpense: boolean;
  allowedRole: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseRecord {
  id: string;
  branchId: string;
  categoryId: string;
  expenseDate: string;
  description: string;
  amount: number;
  paymentMode: PaymentMode;
  billAttachmentName: string | null;
  billAttachmentUrl: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StaffTipRecord {
  id: string;
  branchId: string;
  staffId: string;
  tipDate: string;
  amount: number;
  paymentMode: PaymentMode;
  remarks: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IncentiveSetting {
  id: string;
  branchId: string | null;
  staffId: string | null;
  defaultPercentage: number;
  effectiveFrom: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PackageIncentiveRecord {
  id: string;
  branchId: string;
  staffId: string;
  saleDate: string;
  customerName: string;
  packageName: string;
  externalRefId: string | null;
  packageValue: number;
  incentivePctSnapshot: number;
  incentiveAmount: number;
  syncSource: 'manual' | 'package_system';
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RevenueEntry {
  id: string;
  branchId: string;
  revenueDate: string;
  revenueType: RevenueType;
  description: string;
  amount: number;
  paymentMode: PaymentMode;
  isValidated: boolean;
  sourceRef: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DailySaleRecord {
  id: string;
  branchId: string;
  saleDate: string; // YYYY-MM-DD
  totalSale: number;
  cashReceived: number;
  cardPayment: number;
  upiPayment: number;
  remarks: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MonthlyOpeningBalance {
  id: string;
  branchId: string;
  monthKey: string; // YYYY-MM
  amount: number;
  remarks: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PnLManualExpense {
  id: string;
  branchId: string;
  monthKey: string; // YYYY-MM
  rent: number;
  maintenance: number;
  royalty: number;
  powerBill: number;
  marketing: number;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedPnLReport {
  id: string;
  branchId: string;
  branchName: string;
  monthKey: string; // YYYY-MM
  startDate: string; // YYYY-MM-01
  endDate: string; // YYYY-MM-DD
  hasValidatedRevenue: boolean;
  totalRevenue: number;
  rent: number;
  maintenance: number;
  royalty: number;
  salaries: number;
  baseSalaries: number;
  otIncentives: number;
  incentives: number;
  packageIncentives: number;
  staffTips: number;
  powerBill: number;
  products: number;
  marketing: number;
  salonExpenses: number;
  totalOperatingExpenses: number;
  operatingProfit: number | null;
  operatingMarginPct: number | null;
  staffAdvances: number;
  ownerWithdrawals: number;
  packageCollections: number;
  packageRedemptions: number;
  outstandingPackageObligations: number;
  runByUserId: string;
  runByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CashBalanceSummary {
  branchId: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  isFirstDayOfMonth: boolean;
  openingBalance: number;
  openingBalanceSet: boolean;
  openingBalanceRemarks: string;
  priorCashReceived: number;
  priorCashExpenses: number;
  yesterdayBalanceAfterExpenses: number;
  cashReceivedToday: number;
  totalCashAvailable: number;
  cashExpensesToday: number;
  nonCashExpensesToday: number;
  closingCashBalance: number;
}

export interface AuditLog {
  id: string;
  entityType: string;
  entityId: string;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'AUTH_CHANGE';
  branchId: string | null;
  actorUserId: string;
  actorName: string;
  summary: string;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  createdAt: string;
}

export interface PnLBreakdown {
  scopeLabel: string;
  startDate: string;
  endDate: string;
  monthKeys: string[];
  hasValidatedRevenue: boolean;
  revenue: {
    serviceRevenue: number;
    otherRevenue: number;
    totalRevenue: number;
  };
  expenses: {
    rent: number;
    maintenance: number;
    royalty: number;
    salaries: number;
    incentives: number;
    powerBill: number;
    products: number;
    marketing: number;
    salonExpenses: number;
    totalOperatingExpenses: number;
  };
  expenseBreakdownMeta?: {
    baseSalaries: number;
    otIncentives: number;
    packageIncentives: number;
    staffTips: number;
  };
  operatingProfit: number | null;
  operatingMarginPct: number | null;
  separateItems: {
    staffTips: number;
    staffAdvances: number;
    ownerWithdrawals: number;
    packageCollections: number;
    packageRedemptions: number;
    outstandingPackageObligations: number;
  };
}

export interface DashboardResponse {
  range: { startDate: string; endDate: string; branchId: string };
  hasValidatedRevenue: boolean;
  summary: {
    totalRevenue: number | null;
    totalOperatingExpenses: number;
    salaries: number;
    incentives: number;
    totalStaffTips: number;
    staffPresentToday: number;
    staffWeekOffToday: number;
    staffLeaveToday: number;
    staffOtToday: number;
    activeStaffCount: number;
    operatingProfit: number | null;
  };
  pnl: PnLBreakdown;
  branchPerformance: Array<{
    branchId: string;
    branchName: string;
    branchCode: string;
    location: string;
    branchTarget: number;
    managerName: string | null;
    isActive: boolean;
    hasValidatedRevenue: boolean;
    totalRevenue: number | null;
    totalExpenses: number;
    incentives: number;
    staffTips: number;
    operatingProfit: number | null;
    presentToday: number;
    staffCount: number;
  }>;
  monthlyTrend: Array<{
    label: string;
    date: string;
    revenue: number;
    expenses: number;
    profit: number;
  }>;
  expenseByCategory: Array<{
    name: string;
    amount: number;
  }>;
}

export type AppSection =
  | 'dashboard'
  | 'daily-sale'
  | 'attendance'
  | 'expenses'
  | 'tips'
  | 'incentives'
  | 'run-pnl'
  | 'pnl'
  | 'branches'
  | 'staff';
