import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Award,
  Banknote,
  CalendarCheck,
  HandCoins,
  ReceiptIndianRupee,
} from 'lucide-react';
import type {
  AppSection,
  AttendanceRecord,
  Branch,
  DailySaleRecord,
  DashboardResponse,
  ExpenseRecord,
  PackageIncentiveRecord,
  StaffTipRecord,
  User,
} from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { formatINR, startOfMonthISO, todayISO } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { NoticeBanner, Surface } from './ui.tsx';

interface LogTotals {
  dailySaleCount: number;
  dailySaleTotal: number;
  attendanceCount: number;
  attendancePresent: number;
  expenseCount: number;
  expenseTotal: number;
  tipsCount: number;
  tipsTotal: number;
  incentivesCount: number;
  incentivesTotal: number;
}

type Preset = 'today' | 'month';

export function OwnerDashboard({
  branches,
  users,
  onNavigate,
}: {
  branches: Branch[];
  users: User[];
  onNavigate: (section: AppSection) => void;
}) {
  const [preset, setPreset] = useState<Preset>('month');
  const [startDate, setStartDate] = useState(startOfMonthISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [branchId, setBranchId] = useState('ALL');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [logTotals, setLogTotals] = useState<LogTotals | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (next: Preset) => {
    setPreset(next);
    const today = todayISO();
    if (next === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else {
      setStartDate(startOfMonthISO());
      setEndDate(today);
    }
  };

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ startDate, endDate, branchId }).toString();
      const [res, salesRes, attRes, expRes, tipsRes, incRes] = await Promise.all([
        apiRequest<DashboardResponse>(`/api/dashboard?${qs}`),
        apiRequest<{ dailySales: DailySaleRecord[] }>(`/api/daily-sales?${qs}`),
        apiRequest<{ attendance: AttendanceRecord[] }>(`/api/attendance?${qs}`),
        apiRequest<{ expenses: ExpenseRecord[] }>(`/api/expenses?${qs}`),
        apiRequest<{ tips: StaffTipRecord[] }>(`/api/tips?${qs}`),
        apiRequest<{ incentives: PackageIncentiveRecord[] }>(`/api/package-incentives?${qs}`),
      ]);
      setData(res);
      setLogTotals({
        dailySaleCount: salesRes.dailySales.length,
        dailySaleTotal: salesRes.dailySales.reduce((sum, r) => sum + r.totalSale, 0),
        attendanceCount: attRes.attendance.length,
        attendancePresent: attRes.attendance.filter((r) => r.status === 'Present').length,
        expenseCount: expRes.expenses.length,
        expenseTotal: expRes.expenses.reduce((sum, r) => sum + r.amount, 0),
        tipsCount: tipsRes.tips.length,
        tipsTotal: tipsRes.tips.reduce((sum, r) => sum + r.amount, 0),
        incentivesCount: incRes.incentives.length,
        incentivesTotal: incRes.incentives.reduce((sum, r) => sum + r.incentiveAmount, 0),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, branchId]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const s = data?.summary;
  const activeManagersCount = users.filter((u) => u.role === 'MANAGER' && u.isActive).length;
  const totalBranchTarget =
    branchId === 'ALL'
      ? branches.filter((b) => b.isActive).reduce((sum, b) => sum + (b.target ?? 0), 0)
      : branches.find((b) => b.id === branchId)?.target ?? 0;
  const targetAchievementPct =
    totalBranchTarget > 0 && s?.totalRevenue !== null && s?.totalRevenue !== undefined
      ? Math.round((s.totalRevenue / totalBranchTarget) * 100)
      : null;

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1 w-fit">
          {([
            ['today', 'Today'],
            ['month', 'This Month'],
          ] as Array<[Preset, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyPreset(id)}
              className={cn(
                'rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                preset === id
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] min-h-[36px] w-fit"
          aria-label="Filter by branch"
        >
          <option value="ALL">All Branches</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      {data && !data.hasValidatedRevenue ? (
        <NoticeBanner tone="warn">
          No daily sale entries exist for {startDate} to {endDate}. Operating profit is shown as unavailable until daily sales are logged.
        </NoticeBanner>
      ) : null}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Surface className="p-4 sm:p-5">
          <p className="text-xs text-[#6B7280]">Operating Revenue</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {loading
              ? '…'
              : logTotals
                ? formatINR(logTotals.dailySaleTotal)
                : s?.totalRevenue !== null && s?.totalRevenue !== undefined
                  ? formatINR(s.totalRevenue)
                  : 'No data'}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Total from Daily Sale Log
          </p>
        </Surface>

        <Surface className="p-4 sm:p-5">
          <p className="text-xs text-[#6B7280]">Operating Expenses</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {loading ? '…' : formatINR(s?.totalOperatingExpenses)}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Excludes advances &amp; draws
          </p>
        </Surface>

        <Surface className="p-4 sm:p-5">
          <p className="text-xs text-[#6B7280]">Operating Profit</p>
          <p
            className={cn(
              'mt-2 font-mono text-2xl font-semibold tabular-nums',
              s?.operatingProfit !== null && s?.operatingProfit !== undefined
                ? s.operatingProfit >= 0
                  ? 'text-[#15803D]'
                  : 'text-[#B91C1C]'
                : 'text-[#6B7280]'
            )}
          >
            {loading
              ? '…'
              : s?.operatingProfit !== null && s?.operatingProfit !== undefined
                ? formatINR(s.operatingProfit)
                : '—'}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            {data?.pnl.operatingMarginPct !== null && data?.pnl.operatingMarginPct !== undefined
              ? `${data.pnl.operatingMarginPct.toFixed(1)}% margin`
              : 'Revenue − Operating OpEx'}
          </p>
        </Surface>

        <Surface className="p-4 sm:p-5">
          <p className="text-xs text-[#6B7280]">Branch Target</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {formatINR(totalBranchTarget)}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            {targetAchievementPct !== null
              ? `${targetAchievementPct}% achieved in period`
              : branchId === 'ALL'
                ? `${branches.filter((b) => b.isActive).length} active branches`
                : 'Selected branch target'}
          </p>
        </Surface>
      </div>

      {/* Secondary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Surface className="p-4 flex items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-[#6B7280]">Salaries</p>
            <p className="mt-1 text-[11px] text-[#6B7280]">Monthly payroll (attendance + OT)</p>
          </div>
          <p className="font-mono text-lg font-semibold text-[#111827] tabular-nums">
            {loading ? '…' : formatINR(s?.salaries)}
          </p>
        </Surface>

        <Surface className="p-4 flex items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-[#6B7280]">Active Managers</p>
            <p className="mt-1 text-[11px] text-[#6B7280]">Across {branches.filter((b) => b.isActive).length} active branches</p>
          </div>
          <p className="font-mono text-lg font-semibold text-[#111827] tabular-nums">
            {activeManagersCount}
          </p>
        </Surface>
      </div>

      {/* Submitted Manager Logs Overview */}
      <Surface className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">Manager Submitted Logs</h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              {startDate} to {endDate} · Open any log to review, edit, or export
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px bg-[#E5E7EB]">
          {(
            [
              {
                section: 'daily-sale' as AppSection,
                label: 'Daily Sale',
                icon: Banknote,
                value: loading || !logTotals ? '…' : formatINR(logTotals.dailySaleTotal),
                sub:
                  loading || !logTotals
                    ? 'Loading'
                    : `${logTotals.dailySaleCount} ${logTotals.dailySaleCount === 1 ? 'entry' : 'entries'}`,
              },
              {
                section: 'attendance' as AppSection,
                label: 'Attendance',
                icon: CalendarCheck,
                value: loading || !logTotals ? '…' : `${logTotals.attendanceCount} logs`,
                sub:
                  loading || !logTotals
                    ? 'Loading'
                    : `${logTotals.attendancePresent} marked present`,
              },
              {
                section: 'expenses' as AppSection,
                label: 'Expenses',
                icon: ReceiptIndianRupee,
                value: loading || !logTotals ? '…' : formatINR(logTotals.expenseTotal),
                sub:
                  loading || !logTotals
                    ? 'Loading'
                    : `${logTotals.expenseCount} ${logTotals.expenseCount === 1 ? 'entry' : 'entries'}`,
              },
              {
                section: 'tips' as AppSection,
                label: 'Staff Tips',
                icon: HandCoins,
                value: loading || !logTotals ? '…' : formatINR(logTotals.tipsTotal),
                sub:
                  loading || !logTotals
                    ? 'Loading'
                    : `${logTotals.tipsCount} ${logTotals.tipsCount === 1 ? 'entry' : 'entries'}`,
              },
              {
                section: 'incentives' as AppSection,
                label: 'Pkg Incentives',
                icon: Award,
                value: loading || !logTotals ? '…' : formatINR(logTotals.incentivesTotal),
                sub:
                  loading || !logTotals
                    ? 'Loading'
                    : `${logTotals.incentivesCount} ${logTotals.incentivesCount === 1 ? 'entry' : 'entries'}`,
              },
            ]
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.section}
                type="button"
                onClick={() => onNavigate(item.section)}
                className="bg-white p-4 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer flex flex-col gap-1.5 min-w-0"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#4B5563]">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Icon className="h-3.5 w-3.5 text-[#15803D] shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-[#9CA3AF] shrink-0" />
                </div>
                <p className="font-mono text-lg font-semibold text-[#111827] tabular-nums truncate">
                  {item.value}
                </p>
                <p className="text-[11px] text-[#6B7280] truncate">{item.sub}</p>
              </button>
            );
          })}
        </div>
      </Surface>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Surface className="lg:col-span-7 p-5">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">Revenue vs Operating Expenses</h2>
              <p className="text-xs text-[#6B7280]">{startDate} to {endDate} · Daily INR totals</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('pnl')}
              className="text-xs font-medium text-[#15803D] hover:underline whitespace-nowrap cursor-pointer"
            >
              Open P&amp;L
            </button>
          </div>
          <div className="h-64 w-full">
            {data && data.monthlyTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthlyTrend} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6B7280' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#6B7280' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                    width={42}
                  />
                  <Tooltip
                    formatter={(val) => formatINR(Number(val))}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '8px',
                      border: '1px solid #E5E7EB',
                      boxShadow: 'none',
                    }}
                  />
                  <Bar dataKey="revenue" name="Revenue" fill="#15803D" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Expenses" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[#6B7280]">
                No daily financial entries recorded for this period.
              </div>
            )}
          </div>
        </Surface>

        <Surface className="lg:col-span-5 p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#111827]">Expense Breakdown</h2>
            <p className="text-xs text-[#6B7280]">Operating categories only</p>
          </div>
          <div className="space-y-3">
            {data && data.expenseByCategory.length > 0 ? (
              data.expenseByCategory.slice(0, 7).map((cat) => {
                const total = data.summary.totalOperatingExpenses || 1;
                const pct = Math.min(100, Math.round((cat.amount / total) * 100));
                return (
                  <div key={cat.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#374151] font-medium">{cat.name}</span>
                      <span className="font-mono text-[#111827] tabular-nums">
                        {formatINR(cat.amount)} · {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#15803D]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-[#6B7280] py-8 text-center">No operating expenses recorded.</p>
            )}
          </div>
        </Surface>
      </div>

      {/* Branch-wise Performance Table */}
      <Surface className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">Branch-wise Financial Performance</h2>
            <p className="text-xs text-[#6B7280]">{startDate} to {endDate}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('branches')}
            className="text-xs font-medium text-[#15803D] hover:underline whitespace-nowrap cursor-pointer"
          >
            Manage Branches &amp; Managers
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E5E7EB] text-xs font-medium text-[#6B7280] bg-[#F8FAFC]">
                <th className="px-5 py-3">Branch</th>
                <th className="px-4 py-3">Manager</th>
                <th className="px-4 py-3 text-right">Target</th>
                <th className="px-4 py-3 text-right">Revenue</th>
                <th className="px-4 py-3 text-right">OpEx</th>
                <th className="px-5 py-3 text-right">Operating Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {data?.branchPerformance.map((row) => (
                <tr key={row.branchId} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3">
                    <div className="font-medium text-[#111827]">{row.branchName}</div>
                    <div className="text-xs text-[#6B7280]">
                      {row.location} · {row.isActive ? 'Active' : 'Inactive'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#374151] whitespace-nowrap">
                    {row.managerName ?? 'Unassigned'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#374151]">
                    {formatINR(row.branchTarget)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#111827]">
                    {row.hasValidatedRevenue ? formatINR(row.totalRevenue) : 'No data'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#111827]">
                    {formatINR(row.totalExpenses)}
                  </td>
                  <td
                    className={cn(
                      'px-5 py-3 text-right font-mono font-semibold tabular-nums',
                      row.operatingProfit === null
                        ? 'text-[#6B7280]'
                        : row.operatingProfit >= 0
                          ? 'text-[#15803D]'
                          : 'text-[#B91C1C]'
                    )}
                  >
                    {row.operatingProfit === null ? '—' : formatINR(row.operatingProfit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
}
