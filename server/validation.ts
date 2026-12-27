import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format');
const timeStr = z.string().regex(/^(\d{2}:\d{2})?$/, 'Use HH:MM time format').optional().default('');

export const setupOwnerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().min(2, 'Username or email is required').max(160),
  password: z.string().min(1, 'Password is required'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export const resetPasswordWithTokenSchema = z.object({
  email: z.string().trim().min(2, 'Username or email is required').max(160),
  token: z.string().trim().min(8),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export const createUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Name is required').max(120),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username may contain letters, numbers, dots, hyphens, and underscores')
    .optional()
    .or(z.literal('')),
  email: z.string().trim().email('Enter a valid email').max(160).optional().or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128).optional().or(z.literal('')),
  generateCredentials: z.boolean().optional().default(false),
  mobile: z.string().trim().max(32).optional().default(''),
  salary: z.number().finite().min(0, 'Salary cannot be negative').max(10_000_000).optional().default(0),
  role: z.enum(['OWNER', 'MANAGER']),
  branchIds: z.array(z.string().uuid()).default([]),
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Name is required').max(120).optional(),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username may contain letters, numbers, dots, hyphens, and underscores')
    .optional()
    .or(z.literal('')),
  mobile: z.string().trim().max(32).optional(),
  salary: z.number().finite().min(0, 'Salary cannot be negative').max(10_000_000).optional(),
  role: z.enum(['OWNER', 'MANAGER']).optional(),
  branchIds: z.array(z.string().uuid()).optional(),
  isActive: z.boolean().optional(),
});

export const branchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required').max(120),
  location: z.string().trim().min(2, 'Location is required').max(160).optional(),
  target: z.number().finite().min(0, 'Branch target cannot be negative').max(1_000_000_000).optional().default(0),
  code: z
    .string()
    .trim()
    .max(24)
    .regex(/^[A-Za-z0-9-]*$/, 'Code may contain letters, numbers, and hyphens')
    .optional(),
  city: z.string().trim().max(80).optional(),
  address: z.string().trim().max(240).optional().default(''),
  phone: z.string().trim().max(32).optional().default(''),
  managerUserId: z.string().uuid().nullable().optional().default(null),
  isActive: z.boolean().optional().default(true),
});

export const staffSchema = z.object({
  branchId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(120),
  roleTitle: z.string().trim().min(2).max(80),
  phone: z.string().trim().max(32).optional().default(''),
  email: z.string().trim().max(160).optional().default(''),
  joiningDate: isoDate,
  monthlySalary: z.number().finite().min(0).max(10_000_000),
  incentivePct: z.number().finite().min(0).max(100).optional().default(5),
  isActive: z.boolean().optional().default(true),
});

export const attendanceSchema = z.object({
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
  attendanceDate: isoDate,
  status: z.enum(['Present', 'WeekOFF', 'Leave']),
  otHours: z.number().finite().min(0, 'OT hours cannot be negative').max(24, 'OT hours cannot exceed 24').optional().default(0),
  checkIn: timeStr,
  checkOut: timeStr,
  remarks: z.string().trim().max(300).optional().default(''),
});

export const expenseCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  pnlGroup: z.enum([
    'Rent',
    'Electricity',
    'Water',
    'Staff Salaries',
    'Staff Incentives',
    'Products',
    'Maintenance',
    'Marketing',
    'Other Expenses',
    'Staff Advances',
    'Owner Withdrawals',
  ]),
  isOperatingExpense: z.boolean().optional().default(true),
  allowedRole: z.enum(['OWNER', 'MANAGER']).optional().default('OWNER'),
});

export const updateExpenseCategorySchema = z.object({
  allowedRole: z.enum(['OWNER', 'MANAGER']),
});

export const expenseSchema = z.object({
  branchId: z.string().uuid(),
  categoryId: z.string().uuid(),
  expenseDate: isoDate,
  description: z.string().trim().min(2).max(240),
  amount: z.number().finite().positive('Amount must be greater than zero').max(100_000_000),
  paymentMode: z.enum(['Cash', 'UPI', 'Card', 'Bank']),
  billAttachmentName: z.string().trim().max(160).nullable().optional().default(null),
});

export const staffTipSchema = z.object({
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
  tipDate: isoDate,
  amount: z.number().finite().positive('Tip amount must be greater than zero').max(1_000_000),
  paymentMode: z.enum(['Cash', 'UPI', 'Card', 'Bank']).optional().default('Cash'),
  remarks: z.string().trim().max(240).optional().default(''),
});

export const incentiveSettingSchema = z.object({
  branchId: z.string().uuid().nullable().optional().default(null),
  staffId: z.string().uuid().nullable().optional().default(null),
  defaultPercentage: z.number().finite().min(0).max(100),
  effectiveFrom: isoDate,
});

export const packageIncentiveSchema = z.object({
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
  saleDate: isoDate,
  customerName: z.string().trim().max(120).optional().default(''),
  packageName: z.string().trim().max(160).optional().default(''),
  externalRefId: z.string().trim().max(80).nullable().optional().default(null),
  packageValue: z.number().finite().positive('Package value must be greater than zero').max(10_000_000),
  incentivePctOverride: z.number().finite().min(0).max(100).optional(),
  syncSource: z.enum(['manual', 'package_system']).optional().default('manual'),
});

export const revenueEntrySchema = z.object({
  branchId: z.string().uuid(),
  revenueDate: isoDate,
  revenueType: z.enum(['service', 'other', 'package_collection', 'package_redemption']),
  description: z.string().trim().min(2).max(240),
  amount: z.number().finite().positive('Amount must be greater than zero').max(100_000_000),
  paymentMode: z.enum(['Cash', 'UPI', 'Card', 'Bank']),
  isValidated: z.boolean().optional().default(true),
  sourceRef: z.string().trim().max(80).nullable().optional().default(null),
});

export const dailySaleSchema = z.object({
  branchId: z.string().uuid(),
  saleDate: isoDate,
  totalSale: z.number().finite().min(0, 'Sale amount cannot be negative').max(100_000_000),
  cashReceived: z.number().finite().min(0, 'Cash received cannot be negative').max(100_000_000),
  cardPayment: z.number().finite().min(0, 'Card payment cannot be negative').max(100_000_000).optional().default(0),
  upiPayment: z.number().finite().max(100_000_000).optional(),
  remarks: z.string().trim().max(240).optional().default(''),
});

export const monthlyOpeningBalanceSchema = z.object({
  branchId: z.string().uuid(),
  monthKey: z.string().regex(/^\d{4}-\d{2}$/, 'Month must be YYYY-MM format'),
  amount: z.number().finite().min(0, 'Opening balance cannot be negative').max(100_000_000),
  remarks: z.string().trim().max(240).optional().default(''),
});

export const pnlManualExpenseSchema = z.object({
  branchId: z.string().uuid(),
  monthKey: z.string().regex(/^\d{4}-\d{2}$/, 'Month must be YYYY-MM format'),
  rent: z.number().finite().min(0, 'Rent cannot be negative').max(100_000_000),
  maintenance: z.number().finite().min(0, 'Maintenance cannot be negative').max(100_000_000),
  royalty: z.number().finite().min(0, 'Royalty cannot be negative').max(100_000_000),
  powerBill: z.number().finite().min(0, 'Power Bill cannot be negative').max(100_000_000),
  marketing: z.number().finite().min(0, 'Marketing cannot be negative').max(100_000_000),
});

