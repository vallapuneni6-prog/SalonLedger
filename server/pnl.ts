import type { DashboardResponse, PnLBreakdown } from '../src/types.ts';
import { calculateOtIncentive, type DatabaseSchema, roundMoney } from './store.ts';

function inRange(date: string, start: string, end: string): boolean {
  return date >= start && date <= end;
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

function isWeekendISO(isoDate: string): boolean {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return false;
  const day = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getDay();
  return day === 0 || day === 6;
}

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

export function computePnL(
  db: DatabaseSchema,
  startDate: string,
  endDate: string,
  branchId: string | null,
  scopeLabel: string
): PnLBreakdown {
  const categoryMap = new Map(db.expenseCategories.map((c) => [c.id, c]));
  const monthKeys = getMonthKeysInRange(startDate, endDate);
  const monthKeySet = new Set(monthKeys);

  const filteredDailySales = db.dailySales.filter(
    (s) =>
      inRange(s.saleDate, startDate, endDate) &&
      (!branchId || s.branchId === branchId)
  );

  const serviceRevenue = roundMoney(
    filteredDailySales.reduce((acc, s) => acc + s.totalSale, 0)
  );
  const otherRevenue = 0;
  const hasValidatedRevenue = filteredDailySales.length > 0;
  const totalRevenue = serviceRevenue;

  // Separate package collections & redemptions to avoid double-counting
  const filteredRevenue = db.revenueEntries.filter(
    (r) =>
      r.isValidated &&
      inRange(r.revenueDate, startDate, endDate) &&
      (!branchId || r.branchId === branchId)
  );
  const packageCollections = roundMoney(
    filteredRevenue
      .filter((r) => r.revenueType === 'package_collection')
      .reduce((acc, r) => acc + r.amount, 0)
  );
  const packageRedemptions = roundMoney(
    filteredRevenue
      .filter((r) => r.revenueType === 'package_redemption')
      .reduce((acc, r) => acc + r.amount, 0)
  );
  const outstandingPackageObligations = roundMoney(
    Math.max(0, packageCollections - packageRedemptions)
  );

  // Manual monthly operating expenses (Owner enters per branch/month)
  const manualEntries = (db.pnlManualExpenses ?? []).filter(
    (m) =>
      monthKeySet.has(m.monthKey) &&
      (!branchId || m.branchId === branchId)
  );
  const rent = roundMoney(manualEntries.reduce((sum, m) => sum + m.rent, 0));
  const maintenance = roundMoney(manualEntries.reduce((sum, m) => sum + m.maintenance, 0));
  const royalty = roundMoney(manualEntries.reduce((sum, m) => sum + m.royalty, 0));
  const powerBill = roundMoney(manualEntries.reduce((sum, m) => sum + m.powerBill, 0));
  const marketing = roundMoney(manualEntries.reduce((sum, m) => sum + m.marketing, 0));

  // Salaries from attendance payroll formula (matching Manager Monthly Report)
  const scopedActiveStaff = db.staff.filter(
    (s) => s.isActive && (!branchId || s.branchId === branchId)
  );
  let baseSalaries = 0;
  let otIncentives = 0;

  for (const mk of monthKeys) {
    const [y, m] = mk.split('-').map(Number);
    const daysInMonth = y && m ? new Date(y, m, 0).getDate() : 30;
    const mStart = `${mk}-01`;
    const mEnd = `${mk}-${String(daysInMonth).padStart(2, '0')}`;
    const effStart = startDate > mStart ? startDate : mStart;
    const effEnd = endDate < mEnd ? endDate : mEnd;

    const monthAtt = db.attendance.filter(
      (a) =>
        inRange(a.attendanceDate, effStart, effEnd) &&
        (!branchId || a.branchId === branchId)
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
        mRecs
          .filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0)
          .reduce((sum, a) => sum + (a.otHours ?? 0), 0)
      );
      baseSalaries += roundMoney(netPayableDays * (member.monthlySalary / daysInMonth));
      otIncentives += calculateOtIncentive(member.monthlySalary, otHours);
    }
  }
  baseSalaries = roundMoney(baseSalaries);
  otIncentives = roundMoney(otIncentives);
  const salaries = roundMoney(baseSalaries + otIncentives);

  // Incentives = Total Package Incentives + Total Tips for the period/month
  const filteredIncentives = db.packageIncentives.filter(
    (p) =>
      inRange(p.saleDate, startDate, endDate) &&
      (!branchId || p.branchId === branchId)
  );
  const packageIncentives = roundMoney(
    filteredIncentives.reduce((acc, p) => acc + p.incentiveAmount, 0)
  );

  const filteredTips = db.staffTips.filter(
    (t) =>
      inRange(t.tipDate, startDate, endDate) &&
      (!branchId || t.branchId === branchId)
  );
  const staffTips = roundMoney(filteredTips.reduce((acc, t) => acc + t.amount, 0));
  const incentives = roundMoney(packageIncentives + staffTips);

  // Products = 10% of Total Revenue
  const products = roundMoney(totalRevenue * 0.1);

  // Salon Expenses = branch operating expenses excluding manual/auto lines and non-OpEx items
  const filteredExpenses = db.expenses.filter(
    (e) =>
      inRange(e.expenseDate, startDate, endDate) &&
      (!branchId || e.branchId === branchId)
  );
  let salonExpenses = 0;
  let staffAdvances = 0;
  let ownerWithdrawals = 0;

  for (const exp of filteredExpenses) {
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
    if (!isOpex) {
      continue;
    }
    if (EXCLUDED_FROM_SALON_EXPENSES.has(group)) {
      continue;
    }
    salonExpenses += exp.amount;
  }
  salonExpenses = roundMoney(salonExpenses);

  const totalOperatingExpenses = roundMoney(
    rent +
      maintenance +
      royalty +
      salaries +
      incentives +
      powerBill +
      products +
      marketing +
      salonExpenses
  );

  const operatingProfit = hasValidatedRevenue
    ? roundMoney(totalRevenue - totalOperatingExpenses)
    : null;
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
      otherRevenue,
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
      packageCollections,
      packageRedemptions,
      outstandingPackageObligations,
    },
  };
}

export function computeDashboard(
  db: DatabaseSchema,
  startDate: string,
  endDate: string,
  branchId: string,
  todayStr: string
): DashboardResponse {
  const activeBranchFilter = branchId && branchId !== 'ALL' ? branchId : null;
  const branchObj = activeBranchFilter
    ? db.branches.find((b) => b.id === activeBranchFilter)
    : null;
  const scopeLabel = branchObj ? branchObj.name : 'Consolidated (All Branches)';

  const pnl = computePnL(db, startDate, endDate, activeBranchFilter, scopeLabel);

  const scopedStaff = db.staff.filter(
    (s) => s.isActive && (!activeBranchFilter || s.branchId === activeBranchFilter)
  );
  const todayAttendance = db.attendance.filter(
    (a) =>
      a.attendanceDate === todayStr &&
      (!activeBranchFilter || a.branchId === activeBranchFilter)
  );

  const staffPresentToday = todayAttendance.filter((a) => a.status === 'Present').length;
  const staffWeekOffToday = todayAttendance.filter((a) => a.status === 'WeekOFF').length;
  const staffLeaveToday = todayAttendance.filter((a) => a.status === 'Leave').length;
  const staffOtToday = todayAttendance.filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0).length;

  const branchPerformance = db.branches.map((branch) => {
    const bpnl = computePnL(db, startDate, endDate, branch.id, branch.name);
    const bStaff = db.staff.filter((s) => s.isActive && s.branchId === branch.id);
    const bAttToday = db.attendance.filter(
      (a) => a.branchId === branch.id && a.attendanceDate === todayStr && a.status === 'Present'
    );
    const manager = branch.managerUserId
      ? db.users.find((u) => u.id === branch.managerUserId)
      : db.users.find((u) => u.role === 'MANAGER' && u.branchIds.includes(branch.id));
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

  // Daily trend inside date range (grouped by day)
  const dayMap = new Map<string, { revenue: number; expenses: number }>();
  const addDay = (date: string, field: 'revenue' | 'expenses', amount: number) => {
    const cur = dayMap.get(date) ?? { revenue: 0, expenses: 0 };
    cur[field] = roundMoney(cur[field] + amount);
    dayMap.set(date, cur);
  };

  for (const s of db.dailySales) {
    if (
      inRange(s.saleDate, startDate, endDate) &&
      (!activeBranchFilter || s.branchId === activeBranchFilter)
    ) {
      addDay(s.saleDate, 'revenue', s.totalSale);
    }
  }

  const catMap = new Map(db.expenseCategories.map((c) => [c.id, c]));
  for (const e of db.expenses) {
    if (
      inRange(e.expenseDate, startDate, endDate) &&
      (!activeBranchFilter || e.branchId === activeBranchFilter)
    ) {
      const cat = catMap.get(e.categoryId);
      if (cat && !cat.isOperatingExpense) continue;
      if (cat && EXCLUDED_FROM_SALON_EXPENSES.has(cat.pnlGroup)) continue;
      addDay(e.expenseDate, 'expenses', e.amount);
    }
  }
  for (const p of db.packageIncentives) {
    if (
      inRange(p.saleDate, startDate, endDate) &&
      (!activeBranchFilter || p.branchId === activeBranchFilter)
    ) {
      addDay(p.saleDate, 'expenses', p.incentiveAmount);
    }
  }
  for (const t of db.staffTips) {
    if (
      inRange(t.tipDate, startDate, endDate) &&
      (!activeBranchFilter || t.branchId === activeBranchFilter)
    ) {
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

  // Expense breakdown matching the 9 Operating Expenses lines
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
      staffPresentToday,
      staffWeekOffToday,
      staffLeaveToday,
      staffOtToday,
      activeStaffCount: scopedStaff.length,
      operatingProfit: pnl.operatingProfit,
    },
    pnl,
    branchPerformance,
    monthlyTrend,
    expenseByCategory,
  };
}

