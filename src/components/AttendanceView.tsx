import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit3 } from 'lucide-react';
import type { AttendanceRecord, AttendanceStatus, Branch, StaffMember, User } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { exportRowsToExcel } from '../lib/exports.ts';
import { currentMonthKey, formatINR, formatShortDate, todayISO } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { Button, Field, inputClass, Modal, NoticeBanner, Surface } from './ui.tsx';

const STATUSES: AttendanceStatus[] = ['Present', 'WeekOFF', 'Leave'];
const FLAT_OT_RATE = 50;

const STATUS_TEXT: Record<AttendanceStatus, string> = {
  Present: 'text-[#32545E] font-medium',
  WeekOFF: 'text-[#475569] font-medium',
  Leave: 'text-[#B91C1C] font-medium',
};

function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function previewOtIncentive(otHours: number): number {
  if (!otHours || otHours <= 0) return 0;
  return roundMoney(otHours * FLAT_OT_RATE);
}

function isWeekendISO(isoDate: string): boolean {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return false;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const day = d.getDay();
  return day === 0 || day === 6; // Sunday = 0, Saturday = 6
}

function getDaysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

export function AttendanceView({
  user,
  branches,
  staff,
}: {
  user: User;
  branches: Branch[];
  staff: StaffMember[];
}) {
  const [tab, setTab] = useState<'daily' | 'log' | 'monthly'>('daily');
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey());
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<{
    staff: StaffMember;
    existing: AttendanceRecord | null;
  } | null>(null);

  const [editForm, setEditForm] = useState({
    status: 'Present' as AttendanceStatus,
    otHours: '',
  });

  useEffect(() => {
    if (!branchId && branches[0]?.id) setBranchId(branches[0].id);
  }, [branches, branchId]);

  const load = useCallback(async () => {
    if (!branchId) return;
    setError(null);
    const startDate = tab === 'daily' ? selectedDate : `${selectedMonth}-01`;
    const endDate = tab === 'daily' ? selectedDate : `${selectedMonth}-${String(getDaysInMonth(selectedMonth)).padStart(2, '0')}`;
    try {
      const qs = new URLSearchParams({ branchId, startDate, endDate }).toString();
      const res = await apiRequest<{ attendance: AttendanceRecord[] }>(`/api/attendance?${qs}`);
      setRecords(res.attendance);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance.');
    }
  }, [branchId, tab, selectedDate, selectedMonth]);

  useEffect(() => {
    load();
  }, [load]);

  const branchStaff = useMemo(
    () => staff.filter((s) => s.branchId === branchId && s.isActive),
    [staff, branchId]
  );

  const openEdit = (
    member: StaffMember,
    existing: AttendanceRecord | null,
    overrideStatus?: AttendanceStatus
  ) => {
    setError(null);
    setEditTarget({ staff: member, existing });
    const status = overrideStatus ?? existing?.status ?? 'Present';
    setEditForm({
      status,
      otHours:
        status === 'Present' && existing?.otHours && existing.otHours > 0
          ? String(existing.otHours)
          : '',
    });
  };

  const quickMark = async (member: StaffMember, status: AttendanceStatus) => {
    setError(null);
    setNotice(null);
    const existing = records.find(
      (r) => r.staffId === member.id && r.attendanceDate === selectedDate
    ) ?? null;

    const nextOtHours =
      status === 'Present' && existing?.status === 'Present' ? existing.otHours ?? 0 : 0;

    try {
      if (existing) {
        await apiRequest(`/api/attendance/${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status, otHours: nextOtHours }),
        });
        setNotice(`Updated ${member.fullName} to ${status}.`);
      } else {
        await apiRequest('/api/attendance', {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            staffId: member.id,
            attendanceDate: selectedDate,
            status,
            otHours: 0,
            checkIn: '',
            checkOut: '',
            remarks: '',
          }),
        });
        setNotice(`Marked ${member.fullName} as ${status}.`);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save attendance.');
    }
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setError(null);
    setNotice(null);

    const rawHours = editForm.otHours.trim();
    const parsedHours = editForm.status === 'Present' && rawHours !== '' ? Number(rawHours) : 0;
    if (
      editForm.status === 'Present' &&
      (Number.isNaN(parsedHours) || parsedHours < 0 || parsedHours > 24)
    ) {
      setError('Please enter valid OT hours between 0 and 24.');
      return;
    }

    try {
      if (editTarget.existing) {
        await apiRequest(`/api/attendance/${editTarget.existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: editForm.status,
            otHours: parsedHours,
          }),
        });
      } else {
        await apiRequest('/api/attendance', {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            staffId: editTarget.staff.id,
            attendanceDate: selectedDate,
            status: editForm.status,
            otHours: parsedHours,
            checkIn: '',
            checkOut: '',
            remarks: '',
          }),
        });
      }
      const incMsg =
        editForm.status === 'Present' && parsedHours > 0
          ? ` (${parsedHours} hrs OT · Full-day salary + ${formatINR(previewOtIncentive(parsedHours))} OT incentive)`
          : '';
      setEditTarget(null);
      setNotice(`Saved ${editForm.status} for ${editTarget.staff.fullName}${incMsg}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save attendance.');
    }
  };

  const daysInMonth = useMemo(() => getDaysInMonth(selectedMonth), [selectedMonth]);

  const monthlySummary = useMemo(() => {
    return branchStaff.map((member) => {
      const mRecs = records.filter((r) => r.staffId === member.id);
      const present = mRecs.filter((r) => r.status === 'Present').length;
      const weekOff = mRecs.filter((r) => r.status === 'WeekOFF').length;
      const leaveRecs = mRecs.filter((r) => r.status === 'Leave');
      const weekdayLeaves = leaveRecs.filter((r) => !isWeekendISO(r.attendanceDate)).length;
      const weekendLeaves = leaveRecs.filter((r) => isWeekendISO(r.attendanceDate)).length;
      // Rule: Weekday leave = 1 day deduction; Saturday/Sunday leave = 2 days deduction
      const deductionDays = weekdayLeaves + weekendLeaves * 2;
      const netPayableDays = Math.max(0, present + weekOff - deductionDays);
      const perDaySalary = roundMoney(member.monthlySalary / daysInMonth);

      const otRecs = mRecs.filter((r) => r.status === 'Present' && (r.otHours ?? 0) > 0);
      const otHours = roundMoney(otRecs.reduce((sum, r) => sum + (r.otHours ?? 0), 0));
      // Rule: Flat ₹50/hr OT incentive irrespective of salary
      const otIncentive = roundMoney(otHours * FLAT_OT_RATE);

      const netPayable = roundMoney(netPayableDays * (member.monthlySalary / daysInMonth) + otIncentive);

      return {
        member,
        perDaySalary,
        present,
        weekOff,
        weekdayLeaves,
        weekendLeaves,
        totalLeaves: leaveRecs.length,
        deductionDays,
        netPayableDays,
        otDays: otRecs.length,
        otHours,
        otIncentive,
        netPayable,
        totalLogged: mRecs.length,
      };
    });
  }, [branchStaff, records, daysInMonth]);

  const exportMonthly = () => {
    const bName = branches.find((b) => b.id === branchId)?.name ?? 'Branch';
    exportRowsToExcel(
      'Monthly Attendance',
      `Attendance_${bName.replace(/\s+/g, '_')}_${selectedMonth}.xlsx`,
      [
        'Staff Name',
        'Role',
        'Monthly Salary (INR)',
        'Days in Month',
        'Per Day Salary (INR)',
        'Present',
        'WeekOFF',
        'Leave (Weekday)',
        'Leave (Sat/Sun)',
        'Leave Deduction Days',
        'Net Payable Days',
        'OT Hours',
        'OT Incentive (₹50/hr)',
        'Net Payable (INR)',
      ],
      monthlySummary.map((r) => [
        r.member.fullName,
        r.member.roleTitle,
        r.member.monthlySalary,
        daysInMonth,
        r.perDaySalary,
        r.present,
        r.weekOff,
        r.weekdayLeaves,
        r.weekendLeaves,
        r.deductionDays,
        r.netPayableDays,
        r.otHours,
        r.otIncentive,
        r.netPayable,
      ])
    );
  };

  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const logRecords = useMemo(
    () =>
      [...records].sort((a, b) => {
        if (b.attendanceDate !== a.attendanceDate) {
          return b.attendanceDate.localeCompare(a.attendanceDate);
        }
        const aName = staffMap.get(a.staffId)?.fullName ?? '';
        const bName = staffMap.get(b.staffId)?.fullName ?? '';
        return aName.localeCompare(bName);
      }),
    [records, staffMap]
  );

  const activeEditDate = editTarget?.existing?.attendanceDate ?? selectedDate;
  const activeHoursNum = editForm.status === 'Present' ? Number(editForm.otHours || 0) : 0;
  const computedPreview = previewOtIncentive(activeHoursNum);
  const editPerDaySalary = useMemo(() => {
    if (!editTarget) return 0;
    const monthKey = activeEditDate.slice(0, 7);
    return roundMoney(editTarget.staff.monthlySalary / getDaysInMonth(monthKey));
  }, [editTarget, activeEditDate]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg bg-[#FAF5DE] p-1 w-fit max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('daily')}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap min-h-[36px]',
              tab === 'daily' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
            )}
          >
            Daily Attendance
          </button>
          <button
            type="button"
            onClick={() => setTab('log')}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap min-h-[36px]',
              tab === 'log' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
            )}
          >
            Attendance Log
          </button>
          <button
            type="button"
            onClick={() => setTab('monthly')}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap min-h-[36px]',
              tab === 'monthly' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
            )}
          >
            Monthly Report
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'OWNER' && branches.length > 1 ? (
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium min-h-[40px]"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}

          {tab === 'daily' ? (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-mono min-h-[40px]"
            />
          ) : (
            <>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-mono min-h-[40px]"
              />
              <Button variant="secondary" size="sm" onClick={exportMonthly}>
                <Download className="h-3.5 w-3.5" />
                Export Excel
              </Button>
            </>
          )}
        </div>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
      {notice ? <NoticeBanner tone="success">{notice}</NoticeBanner> : null}

      {tab === 'daily' ? (
        <Surface className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6E2D6] flex items-center justify-between">
            <p className="text-xs text-[#64748B]">
              {formatShortDate(selectedDate)}
              {isWeekendISO(selectedDate) ? ' (Weekend · Leave = 2 days deduction)' : ' (Weekday · Leave = 1 day deduction)'}
              {' · '}OT (Present only): ₹{FLAT_OT_RATE}/hr + full day salary ({user.role === 'OWNER' ? 'Owner view' : 'Branch view'})
            </p>
          </div>

          <div className="divide-y divide-[#E6E2D6]">
            {branchStaff.map((member) => {
              const existing = records.find(
                (r) => r.staffId === member.id && r.attendanceDate === selectedDate
              ) ?? null;
              return (
                <div
                  key={member.id}
                  className="px-5 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A]">{member.fullName}</p>
                    <p className="text-xs text-[#64748B]">
                      {member.roleTitle}
                      {existing ? (
                        <>
                          {' · '}
                          <span className={STATUS_TEXT[existing.status]}>{existing.status}</span>
                          {existing.status === 'Present' && (existing.otHours ?? 0) > 0 ? (
                            <span className="font-mono text-[#92400E]">
                              {' '}· {existing.otHours} hrs OT · +{formatINR(previewOtIncentive(existing.otHours ?? 0))} incentive
                            </span>
                          ) : null}
                        </>
                      ) : (
                        ' · Not marked'
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {STATUSES.map((status) => {
                      const active = existing?.status === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          onClick={() => quickMark(member, status)}
                          className={cn(
                            'rounded-md border px-2.5 py-1.5 text-xs font-medium min-h-[36px] cursor-pointer transition-colors whitespace-nowrap',
                            active
                              ? status === 'Present'
                                ? 'bg-[#32545E] border-[#32545E] text-white'
                                : status === 'Leave'
                                  ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                                  : 'bg-[#334155] border-[#334155] text-white'
                              : 'bg-white border-[#CBD5E1] text-[#334155] hover:bg-[#FBF9F2]'
                          )}
                        >
                          {status}
                        </button>
                      );
                    })}
                    {existing?.status === 'Present' ? (
                      <button
                        type="button"
                        onClick={() => openEdit(member, existing, 'Present')}
                        className={cn(
                          'rounded-md border px-2.5 py-1.5 text-xs font-medium min-h-[36px] cursor-pointer transition-colors whitespace-nowrap',
                          (existing.otHours ?? 0) > 0
                            ? 'bg-[#B45309] border-[#B45309] text-white'
                            : 'bg-[#FFFBEB] border-[#F59E0B] text-[#B45309] hover:bg-[#FEF3C7]'
                        )}
                      >
                        {(existing.otHours ?? 0) > 0 ? `OT: ${existing.otHours} hrs` : '+ OT'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => openEdit(member, existing)}
                      className="rounded-md border border-[#CBD5E1] p-2 text-[#475569] hover:bg-[#FBF9F2] cursor-pointer min-h-[36px]"
                      aria-label={`Edit attendance details for ${member.fullName}`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {branchStaff.length === 0 ? (
              <p className="px-5 py-10 text-center text-xs text-[#64748B]">
                No active staff assigned to this branch.
              </p>
            ) : null}
          </div>
        </Surface>
      ) : tab === 'log' ? (
        <Surface className="overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-[#E6E2D6] flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-[#0F172A]">
              Logged Entries · {selectedMonth}
            </p>
            <span className="text-xs text-[#64748B] font-mono tabular-nums">
              {logRecords.length} {logRecords.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>
          {logRecords.length === 0 ? (
            <p className="px-5 py-10 text-center text-xs text-[#64748B]">
              No attendance entries logged for {selectedMonth}.
            </p>
          ) : (
            <>
              <div className="lg:hidden divide-y divide-[#E6E2D6]">
                {logRecords.map((rec) => {
                  const member = staffMap.get(rec.staffId);
                  return (
                    <div key={rec.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0F172A] truncate">
                          {member?.fullName ?? 'Staff'}
                        </p>
                        <p className="text-xs text-[#64748B] mt-0.5">
                          <span className="font-mono">{formatShortDate(rec.attendanceDate)}</span>
                          {' · '}
                          <span className={STATUS_TEXT[rec.status]}>{rec.status}</span>
                          {rec.status === 'Present' && (rec.otHours ?? 0) > 0 ? (
                            <span className="font-mono text-[#92400E]">
                              {' '}· {rec.otHours}h OT (+{formatINR(previewOtIncentive(rec.otHours ?? 0))})
                            </span>
                          ) : null}
                        </p>
                      </div>
                      {member ? (
                        <button
                          type="button"
                          onClick={() => openEdit(member, rec)}
                          className="p-2 rounded-md border border-[#CBD5E1] text-[#475569] hover:bg-[#FBF9F2] cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
                          aria-label={`Edit attendance for ${member.fullName} on ${rec.attendanceDate}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-xs font-medium text-[#64748B]">
                      <th className="px-5 py-3">Date</th>
                      <th className="px-4 py-3">Staff Member</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">OT Hours</th>
                      <th className="px-4 py-3 text-right">OT Incentive</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2D6]">
                    {logRecords.map((rec) => {
                      const member = staffMap.get(rec.staffId);
                      const otHrs = rec.status === 'Present' ? rec.otHours ?? 0 : 0;
                      return (
                        <tr key={rec.id} className="hover:bg-[#FBF9F2]">
                          <td className="px-5 py-3 font-mono text-xs text-[#334155] whitespace-nowrap">
                            {formatShortDate(rec.attendanceDate)}
                          </td>
                          <td className="px-4 py-3 font-medium text-[#0F172A] whitespace-nowrap">
                            {member?.fullName ?? 'Staff'}
                          </td>
                          <td className="px-4 py-3 text-xs whitespace-nowrap">
                            <span className={STATUS_TEXT[rec.status]}>{rec.status}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[#B45309] whitespace-nowrap">
                            {otHrs > 0 ? otHrs : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[#32545E] whitespace-nowrap">
                            {otHrs > 0 ? `+${formatINR(previewOtIncentive(otHrs))}` : '₹0'}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            {member ? (
                              <button
                                type="button"
                                onClick={() => openEdit(member, rec)}
                                className="p-1.5 text-[#475569] hover:text-[#0F172A] cursor-pointer"
                                aria-label={`Edit attendance for ${member.fullName} on ${rec.attendanceDate}`}
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Surface>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-[#64748B]">
            Salary rules ({daysInMonth} days in {selectedMonth}): <strong>Net Payable Days</strong> = Present + WeekOFF − Leave (Mon–Fri = 1d, Sat–Sun = 2d) · <strong>Net Payable</strong> = Net Payable Days × (Salary ÷ {daysInMonth}) + OT Incentive (₹{FLAT_OT_RATE}/hr).
          </p>
          <Surface className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-xs font-medium text-[#64748B]">
                    <th className="px-5 py-3">Staff Member</th>
                    <th className="px-3 py-3 text-right">Present</th>
                    <th className="px-3 py-3 text-right">WeekOFF</th>
                    <th className="px-3 py-3 text-right">Leave</th>
                    <th className="px-3 py-3 text-right">OT Hrs</th>
                    <th className="px-3 py-3 text-right">OT Incentive</th>
                    <th className="px-3 py-3 text-right">Net Payable Days</th>
                    <th className="px-5 py-3 text-right">Net Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2D6]">
                  {monthlySummary.map((row) => (
                    <tr key={row.member.id} className="hover:bg-[#FBF9F2]">
                      <td className="px-5 py-3">
                        <p className="font-medium text-[#0F172A] whitespace-nowrap">{row.member.fullName}</p>
                        <p className="text-xs text-[#64748B] whitespace-nowrap">
                          {row.member.roleTitle} · {formatINR(row.member.monthlySalary)}/mo ({formatINR(row.perDaySalary)}/day)
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#32545E]">
                        {row.present}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#475569]">
                        {row.weekOff}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#B91C1C] whitespace-nowrap">
                        {row.totalLeaves}
                        {row.weekendLeaves > 0 ? (
                          <span className="block text-[11px] text-[#991B1B]">
                            {row.weekendLeaves} wknd ({row.deductionDays}d ded.)
                          </span>
                        ) : row.weekdayLeaves > 0 ? (
                          <span className="block text-[11px] text-[#64748B]">
                            {row.deductionDays}d ded.
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#B45309]">
                        {row.otHours}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#32545E] whitespace-nowrap">
                        {row.otIncentive > 0 ? `+${formatINR(row.otIncentive)}` : '₹0'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums font-medium text-[#0F172A] whitespace-nowrap">
                        {row.netPayableDays}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-[#0F172A] whitespace-nowrap">
                        {formatINR(row.netPayable)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        </div>
      )}

      <Modal
        open={Boolean(editTarget)}
        title={editTarget ? `Attendance — ${editTarget.staff.fullName}` : ''}
        description={activeEditDate}
        onClose={() => setEditTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={submitEdit} className="space-y-4">
          <Field label="Status" htmlFor="att-status">
            <select
              id="att-status"
              value={editForm.status}
              onChange={(e) => {
                const nextStatus = e.target.value as AttendanceStatus;
                setEditForm((prev) => ({
                  status: nextStatus,
                  otHours: nextStatus === 'Present' ? prev.otHours : '',
                }));
              }}
              className={inputClass}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>

          {editForm.status === 'Present' ? (
            <>
              <Field
                label="OT Hours (optional)"
                htmlFor="att-ot-hours"
                hint={`Available only when Present. Flat rate: ₹${FLAT_OT_RATE}/hr. Leave blank or 0 for regular day.`}
              >
                <input
                  id="att-ot-hours"
                  type="number"
                  min="0"
                  max="24"
                  step="0.5"
                  autoFocus
                  value={editForm.otHours}
                  onChange={(e) => setEditForm({ ...editForm, otHours: e.target.value })}
                  placeholder="0"
                  className={`${inputClass} font-mono`}
                />
              </Field>
              <div className="rounded-lg border border-[#BFD0D5] bg-[#EAF0F2] px-4 py-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2 text-[#27434B]">
                  <span>Full-day salary (Present)</span>
                  <span className="font-mono font-medium tabular-nums">{formatINR(editPerDaySalary)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#92400E]">
                  <span>OT incentive ({activeHoursNum > 0 ? activeHoursNum : 0} hrs × ₹{FLAT_OT_RATE}/hr)</span>
                  <span className="font-mono font-medium tabular-nums">+{formatINR(computedPreview)}</span>
                </div>
                <div className="pt-1.5 border-t border-[#BFD0D5] flex items-center justify-between gap-2 font-semibold text-[#32545E]">
                  <span>Total earnings for day</span>
                  <span className="font-mono text-sm tabular-nums">
                    {formatINR(roundMoney(editPerDaySalary + computedPreview))}
                  </span>
                </div>
              </div>
            </>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Save Attendance</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
