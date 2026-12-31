import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceStatus,
  ExpenseCategory,
  IncentiveSetting,
  PaymentMode,
  StaffMember,
} from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { formatINR, formatShortDate, todayISO } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { Button, Field, inputClass, Modal, NoticeBanner } from './ui.tsx';

export type QuickTaskModalId = 'daily-sale' | 'attendance' | 'expenses' | 'tips' | 'incentives';

const STATUSES: AttendanceStatus[] = ['Present', 'WeekOFF', 'Leave'];
const FLAT_OT_RATE = 50;
const MISC_CATEGORY_ID = '22222222-2222-4222-8222-222222222211';

interface ExpenseRow {
  id: string;
  description: string;
  amount: string;
  paymentMode: PaymentMode;
  billAttachmentName: string;
}

interface TipRow {
  id: string;
  staffId: string;
  amount: string;
}

interface IncentiveRow {
  id: string;
  staffId: string;
  packageValue: string;
  externalRefId: string;
}

function makeRowId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function createExpenseRow(): ExpenseRow {
  return {
    id: makeRowId(),
    description: '',
    amount: '',
    paymentMode: 'Cash',
    billAttachmentName: '',
  };
}

function createTipRow(defaultStaffId: string): TipRow {
  return {
    id: makeRowId(),
    staffId: defaultStaffId,
    amount: '',
  };
}

function createIncentiveRow(defaultStaffId: string): IncentiveRow {
  return {
    id: makeRowId(),
    staffId: defaultStaffId,
    packageValue: '',
    externalRefId: '',
  };
}

function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

interface ManagerTaskModalsProps {
  openTask: QuickTaskModalId | null;
  branchId: string;
  today: string;
  staff: StaffMember[];
  expenseCategories: ExpenseCategory[];
  incentiveSettings: IncentiveSetting[];
  onClose: () => void;
  onSaved: (message: string, closeModal?: boolean) => Promise<void> | void;
}

export function ManagerTaskModals({
  openTask,
  branchId,
  today,
  staff,
  expenseCategories,
  onClose,
  onSaved,
}: ManagerTaskModalsProps) {
  const defaultDate = today || todayISO();
  const branchStaff = useMemo(
    () => staff.filter((s) => s.branchId === branchId && s.isActive),
    [staff, branchId]
  );
  const managerCategories = useMemo(
    () => expenseCategories.filter((c) => c.allowedRole === 'MANAGER'),
    [expenseCategories]
  );
  const defaultManagerCategoryId = useMemo(() => {
    const misc = managerCategories.find(
      (c) =>
        c.id === MISC_CATEGORY_ID ||
        c.name.trim().toLowerCase() === 'miscellaneous'
    );
    return misc?.id ?? managerCategories[0]?.id ?? '';
  }, [managerCategories]);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Daily Sale form state
  const [saleForm, setSaleForm] = useState({
    saleDate: defaultDate,
    totalSale: '',
    cashReceived: '',
    cardPayment: '',
    remarks: '',
  });

  // Multi-Expense form state
  const [expenseDate, setExpenseDate] = useState(defaultDate);
  const [expenseRows, setExpenseRows] = useState<ExpenseRow[]>(() => [createExpenseRow()]);

  // Multi-Tip form state
  const [tipDate, setTipDate] = useState(defaultDate);
  const [tipRows, setTipRows] = useState<TipRow[]>(() => [createTipRow(branchStaff[0]?.id ?? '')]);

  // Multi-Package Incentive form state
  const [incDate, setIncDate] = useState(defaultDate);
  const [incRows, setIncRows] = useState<IncentiveRow[]>(() => [createIncentiveRow(branchStaff[0]?.id ?? '')]);

  // Attendance state
  const [attDate, setAttDate] = useState(defaultDate);
  const [attRecords, setAttRecords] = useState<AttendanceRecord[]>([]);
  const [attLoading, setAttLoading] = useState(false);
  const [attSavingId, setAttSavingId] = useState<string | null>(null);
  const [otDrafts, setOtDrafts] = useState<Record<string, string>>({});

  // Reset form state whenever a modal opens
  useEffect(() => {
    setFormError(null);
    if (openTask === 'daily-sale') {
      setSaleForm({ saleDate: defaultDate, totalSale: '', cashReceived: '', cardPayment: '', remarks: '' });
    } else if (openTask === 'expenses') {
      setExpenseDate(defaultDate);
      setExpenseRows([createExpenseRow()]);
    } else if (openTask === 'tips') {
      setTipDate(defaultDate);
      setTipRows([createTipRow(branchStaff[0]?.id ?? '')]);
    } else if (openTask === 'incentives') {
      setIncDate(defaultDate);
      setIncRows([createIncentiveRow(branchStaff[0]?.id ?? '')]);
    } else if (openTask === 'attendance') {
      setAttDate(defaultDate);
    }
  }, [openTask, defaultDate, branchStaff]);

  const loadAttendance = useCallback(async () => {
    if (!branchId || !attDate) return;
    setAttLoading(true);
    setFormError(null);
    try {
      const qs = new URLSearchParams({
        branchId,
        startDate: attDate,
        endDate: attDate,
      }).toString();
      const res = await apiRequest<{ attendance: AttendanceRecord[] }>(`/api/attendance?${qs}`);
      setAttRecords(res.attendance);
      const nextDrafts: Record<string, string> = {};
      for (const rec of res.attendance) {
        if (rec.status === 'Present' && (rec.otHours ?? 0) > 0) {
          nextDrafts[rec.staffId] = String(rec.otHours);
        }
      }
      setOtDrafts(nextDrafts);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to load attendance.');
    } finally {
      setAttLoading(false);
    }
  }, [branchId, attDate]);

  useEffect(() => {
    if (openTask === 'attendance') {
      loadAttendance();
    }
  }, [openTask, loadAttendance]);

  // Handlers
  const submitSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsedSale = Number(saleForm.totalSale);
    const parsedCash = Number(saleForm.cashReceived);
    const parsedCard = saleForm.cardPayment === '' ? 0 : Number(saleForm.cardPayment);
    if (saleForm.totalSale === '' || !Number.isFinite(parsedSale) || parsedSale < 0) {
      setFormError('Please enter a valid Sale for the Day amount.');
      return;
    }
    if (saleForm.cashReceived === '' || !Number.isFinite(parsedCash) || parsedCash < 0) {
      setFormError('Please enter a valid Cash Received amount.');
      return;
    }
    if (!Number.isFinite(parsedCard) || parsedCard < 0) {
      setFormError('Please enter a valid Card Payments amount.');
      return;
    }
    const computedUpi = roundMoney(parsedSale - parsedCash - parsedCard);
    setSaving(true);
    try {
      await apiRequest('/api/daily-sales', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          saleDate: saleForm.saleDate,
          totalSale: parsedSale,
          cashReceived: parsedCash,
          cardPayment: parsedCard,
          upiPayment: computedUpi,
          remarks: saleForm.remarks.trim(),
        }),
      });
      await onSaved(`Daily sale recorded for ${formatShortDate(saleForm.saleDate)} and sent to Owner Dashboard.`, true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save daily sale.');
    } finally {
      setSaving(false);
    }
  };

  const markAttendance = async (member: StaffMember, status: AttendanceStatus) => {
    setFormError(null);
    setAttSavingId(member.id);
    const existing = attRecords.find((r) => r.staffId === member.id) ?? null;
    const nextOtHours =
      status === 'Present' && existing?.status === 'Present' ? existing.otHours ?? 0 : 0;

    try {
      if (existing) {
        await apiRequest(`/api/attendance/${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status, otHours: nextOtHours }),
        });
      } else {
        await apiRequest('/api/attendance', {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            staffId: member.id,
            attendanceDate: attDate,
            status,
            otHours: 0,
            checkIn: '',
            checkOut: '',
            remarks: '',
          }),
        });
      }
      if (status !== 'Present') {
        setOtDrafts((d) => ({ ...d, [member.id]: '' }));
      }
      await loadAttendance();
      await onSaved(`Marked ${member.fullName} as ${status}.`, false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save attendance.');
    } finally {
      setAttSavingId(null);
    }
  };

  const saveOtHours = async (member: StaffMember, existing: AttendanceRecord) => {
    setFormError(null);
    const raw = (otDrafts[member.id] ?? '').trim();
    const parsedHours = raw === '' ? 0 : Number(raw);
    if (Number.isNaN(parsedHours) || parsedHours < 0 || parsedHours > 24) {
      setFormError('Please enter valid OT hours between 0 and 24.');
      return;
    }
    setAttSavingId(member.id);
    try {
      await apiRequest(`/api/attendance/${existing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Present', otHours: parsedHours }),
      });
      await loadAttendance();
      await onSaved(
        `Saved ${parsedHours} OT hrs for ${member.fullName} (+${formatINR(roundMoney(parsedHours * FLAT_OT_RATE))}).`,
        false
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save OT hours.');
    } finally {
      setAttSavingId(null);
    }
  };

  const submitExpenses = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!defaultManagerCategoryId) {
      setFormError('No daily expense category is assigned to Managers yet. Ask the Owner to enable one in Expenses.');
      return;
    }
    if (expenseRows.length === 0) {
      setFormError('Please add at least one expense.');
      return;
    }

    const prepared: Array<{ row: ExpenseRow; description: string; amount: number }> = [];
    for (let i = 0; i < expenseRows.length; i += 1) {
      const row = expenseRows[i];
      const description = row.description.trim();
      const amount = Number(row.amount);
      if (!description) {
        setFormError(`Expense #${i + 1}: Please enter a description.`);
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        setFormError(`Expense #${i + 1}: Please enter a valid amount greater than 0.`);
        return;
      }
      prepared.push({ row, description, amount: roundMoney(amount) });
    }

    setSaving(true);
    const savedIds = new Set<string>();
    let savedTotal = 0;
    try {
      for (const item of prepared) {
        await apiRequest('/api/expenses', {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            expenseDate,
            categoryId: defaultManagerCategoryId,
            paymentMode: item.row.paymentMode,
            description: item.description,
            amount: item.amount,
            billAttachmentName: item.row.billAttachmentName.trim() || null,
          }),
        });
        savedIds.add(item.row.id);
        savedTotal = roundMoney(savedTotal + item.amount);
      }
      const count = prepared.length;
      await onSaved(
        `${count} ${count === 1 ? 'expense' : 'expenses'} (${formatINR(savedTotal)}) recorded for ${formatShortDate(expenseDate)} and sent to Owner Dashboard.`,
        true
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save expenses.';
      if (savedIds.size > 0) {
        setExpenseRows((prev) => prev.filter((r) => !savedIds.has(r.id)));
        setFormError(`Saved ${savedIds.size} expense${savedIds.size === 1 ? '' : 's'}, then stopped: ${msg}`);
        await onSaved(
          `Saved ${savedIds.size} ${savedIds.size === 1 ? 'expense' : 'expenses'} (${formatINR(savedTotal)}). Please retry the remaining entries.`,
          false
        );
      } else {
        setFormError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const submitTips = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (tipRows.length === 0) {
      setFormError('Please add at least one tip.');
      return;
    }

    const prepared: Array<{ row: TipRow; staffId: string; amount: number }> = [];
    for (let i = 0; i < tipRows.length; i += 1) {
      const row = tipRows[i];
      const staffId = row.staffId || branchStaff[0]?.id || '';
      const amount = Number(row.amount);
      if (!staffId) {
        setFormError(`Tip #${i + 1}: Please select a staff member.`);
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        setFormError(`Tip #${i + 1}: Please enter a valid tip amount greater than 0.`);
        return;
      }
      prepared.push({ row, staffId, amount: roundMoney(amount) });
    }

    setSaving(true);
    const savedIds = new Set<string>();
    let savedTotal = 0;
    try {
      for (const item of prepared) {
        await apiRequest('/api/tips', {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            staffId: item.staffId,
            tipDate,
            amount: item.amount,
          }),
        });
        savedIds.add(item.row.id);
        savedTotal = roundMoney(savedTotal + item.amount);
      }
      const count = prepared.length;
      await onSaved(
        `${count} ${count === 1 ? 'tip' : 'tips'} (${formatINR(savedTotal)}) recorded for ${formatShortDate(tipDate)} and sent to Owner Dashboard.`,
        true
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save tips.';
      if (savedIds.size > 0) {
        setTipRows((prev) => prev.filter((r) => !savedIds.has(r.id)));
        setFormError(`Saved ${savedIds.size} tip${savedIds.size === 1 ? '' : 's'}, then stopped: ${msg}`);
        await onSaved(
          `Saved ${savedIds.size} ${savedIds.size === 1 ? 'tip' : 'tips'} (${formatINR(savedTotal)}). Please retry the remaining entries.`,
          false
        );
      } else {
        setFormError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const submitIncentives = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (incRows.length === 0) {
      setFormError('Please add at least one package incentive.');
      return;
    }

    const seenRefs = new Set<string>();
    const prepared: Array<{
      row: IncentiveRow;
      staffId: string;
      packageValue: number;
      externalRefId: string | null;
    }> = [];
    for (let i = 0; i < incRows.length; i += 1) {
      const row = incRows[i];
      const staffId = row.staffId || branchStaff[0]?.id || '';
      const packageValue = Number(row.packageValue);
      const externalRefId = row.externalRefId.trim() || null;
      if (!staffId) {
        setFormError(`Incentive #${i + 1}: Please select a staff member.`);
        return;
      }
      if (!Number.isFinite(packageValue) || packageValue <= 0) {
        setFormError(`Incentive #${i + 1}: Please enter a valid package value greater than 0.`);
        return;
      }
      if (externalRefId) {
        const norm = externalRefId.toLowerCase();
        if (seenRefs.has(norm)) {
          setFormError(`Incentive #${i + 1}: Duplicate invoice number "${externalRefId}" in this batch.`);
          return;
        }
        seenRefs.add(norm);
      }
      prepared.push({ row, staffId, packageValue: roundMoney(packageValue), externalRefId });
    }

    setSaving(true);
    const savedIds = new Set<string>();
    let savedIncTotal = 0;
    try {
      for (const item of prepared) {
        await apiRequest('/api/package-incentives', {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            staffId: item.staffId,
            saleDate: incDate,
            customerName: '',
            packageName: '',
            externalRefId: item.externalRefId,
            packageValue: item.packageValue,
            syncSource: item.externalRefId ? 'package_system' : 'manual',
          }),
        });
        savedIds.add(item.row.id);
        savedIncTotal = roundMoney(savedIncTotal + (item.packageValue * effectiveIncPct) / 100);
      }
      const count = prepared.length;
      await onSaved(
        `${count} package ${count === 1 ? 'incentive' : 'incentives'} (${formatINR(savedIncTotal, true)}) logged for ${formatShortDate(incDate)} and sent to Owner Dashboard.`,
        true
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save incentives.';
      if (savedIds.size > 0) {
        setIncRows((prev) => prev.filter((r) => !savedIds.has(r.id)));
        setFormError(`Saved ${savedIds.size} incentive${savedIds.size === 1 ? '' : 's'}, then stopped: ${msg}`);
        await onSaved(
          `Saved ${savedIds.size} ${savedIds.size === 1 ? 'incentive' : 'incentives'} (${formatINR(savedIncTotal, true)}). Please retry the remaining entries.`,
          false
        );
      } else {
        setFormError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  // Previews
  const saleNum = saleForm.totalSale === '' ? 0 : Number(saleForm.totalSale);
  const cashNum = saleForm.cashReceived === '' ? 0 : Number(saleForm.cashReceived);
  const cardNum = saleForm.cardPayment === '' ? 0 : Number(saleForm.cardPayment);
  const hasSalePreview =
    saleForm.totalSale !== '' || saleForm.cashReceived !== '' || saleForm.cardPayment !== '';
  const computedUpi =
    Number.isFinite(saleNum) && Number.isFinite(cashNum) && Number.isFinite(cardNum)
      ? roundMoney(saleNum - cashNum - cardNum)
      : 0;

  const effectiveIncPct = 5;
  const totalExpensesPreview = useMemo(
    () =>
      roundMoney(
        expenseRows.reduce((sum, r) => {
          const n = Number(r.amount);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0)
      ),
    [expenseRows]
  );
  const totalTipsPreview = useMemo(
    () =>
      roundMoney(
        tipRows.reduce((sum, r) => {
          const n = Number(r.amount);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0)
      ),
    [tipRows]
  );
  const totalPackageValuePreview = useMemo(
    () =>
      roundMoney(
        incRows.reduce((sum, r) => {
          const n = Number(r.packageValue);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0)
      ),
    [incRows]
  );
  const totalIncentivePreview = roundMoney((totalPackageValuePreview * effectiveIncPct) / 100);

  const markedCount = branchStaff.filter((m) => attRecords.some((r) => r.staffId === m.id)).length;

  return (
    <>
      {/* 1. Daily Sale Modal */}
      <Modal
        open={openTask === 'daily-sale'}
        title="Daily Sale"
        description="Enter today's total sale, cash, and card payments. UPI Payments is auto-calculated and saved to the Owner Dashboard."
        onClose={onClose}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={submitSale} className="space-y-4">
          {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
          <Field label="Date" htmlFor="qm-sale-date">
            <input
              id="qm-sale-date"
              type="date"
              required
              value={saleForm.saleDate}
              onChange={(e) => setSaleForm((f) => ({ ...f, saleDate: e.target.value }))}
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Sale for the Day (₹)" htmlFor="qm-sale-total">
              <input
                id="qm-sale-total"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                autoFocus
                placeholder="0"
                value={saleForm.totalSale}
                onChange={(e) => setSaleForm((f) => ({ ...f, totalSale: e.target.value }))}
                className={cn(inputClass, 'font-mono tabular-nums')}
              />
            </Field>
            <Field label="Cash Received (₹)" htmlFor="qm-sale-cash">
              <input
                id="qm-sale-cash"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                placeholder="0"
                value={saleForm.cashReceived}
                onChange={(e) => setSaleForm((f) => ({ ...f, cashReceived: e.target.value }))}
                className={cn(inputClass, 'font-mono tabular-nums')}
              />
            </Field>
            <Field label="Card Payments (₹)" htmlFor="qm-sale-card">
              <input
                id="qm-sale-card"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0"
                value={saleForm.cardPayment}
                onChange={(e) => setSaleForm((f) => ({ ...f, cardPayment: e.target.value }))}
                className={cn(inputClass, 'font-mono tabular-nums')}
              />
            </Field>
            <Field
              label="UPI Payments (₹)"
              htmlFor="qm-sale-upi"
              hint="Auto-filled: Daily Sale − Cash − Card"
            >
              <input
                id="qm-sale-upi"
                type="text"
                readOnly
                tabIndex={-1}
                value={hasSalePreview ? String(computedUpi) : ''}
                placeholder="0"
                className={cn(
                  inputClass,
                  'font-mono tabular-nums bg-[#FBF9F2] cursor-default',
                  hasSalePreview && computedUpi < 0 ? 'text-[#B45309] border-[#F59E0B]' : 'text-[#0F172A]'
                )}
              />
            </Field>
          </div>
          <Field label="Remarks (Optional)" htmlFor="qm-sale-remarks">
            <input
              id="qm-sale-remarks"
              type="text"
              maxLength={240}
              placeholder="Optional note (e.g. closing drawer tally, UPI batch)"
              value={saleForm.remarks}
              onChange={(e) => setSaleForm((f) => ({ ...f, remarks: e.target.value }))}
              className={inputClass}
            />
          </Field>
          {hasSalePreview && computedUpi < 0 ? (
            <p className="text-xs text-[#B45309]">
              Cash + Card payments exceed Sale for the Day. Double-check the amounts before saving.
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Submit Daily Sale'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* 2. Mark Attendance Modal */}
      <Modal
        open={openTask === 'attendance'}
        title="Mark Attendance"
        description={`Tap Present, WeekOFF, or Leave for each staff member. OT (₹${FLAT_OT_RATE}/hr) is available only when Present.`}
        onClose={onClose}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-mono min-h-[40px]"
            />
            <span className="text-xs font-medium text-[#32545E] font-mono tabular-nums">
              {markedCount}/{branchStaff.length} marked
            </span>
          </div>

          {attLoading ? (
            <p className="py-6 text-center text-xs text-[#64748B]">Loading staff list…</p>
          ) : branchStaff.length === 0 ? (
            <NoticeBanner tone="warn">
              No active staff in this branch. Add staff in Staff Directory first.
            </NoticeBanner>
          ) : (
            <div className="divide-y divide-[#E6E2D6] border border-[#E6E2D6] rounded-lg overflow-hidden max-h-[55vh] overflow-y-auto">
              {branchStaff.map((member) => {
                const existing = attRecords.find((r) => r.staffId === member.id) ?? null;
                const isBusy = attSavingId === member.id;
                const otVal = otDrafts[member.id] ?? '';
                const otNum = Number(otVal) || 0;
                return (
                  <div key={member.id} className="p-3.5 bg-white space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0F172A] truncate">{member.fullName}</p>
                        <p className="text-xs text-[#64748B]">{member.roleTitle}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {STATUSES.map((status) => {
                          const active = existing?.status === status;
                          return (
                            <button
                              key={status}
                              type="button"
                              disabled={isBusy}
                              onClick={() => markAttendance(member, status)}
                              className={cn(
                                'rounded-md border px-2.5 py-1.5 text-xs font-medium min-h-[38px] cursor-pointer transition-colors whitespace-nowrap',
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
                      </div>
                    </div>
                    {existing?.status === 'Present' ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1 pl-0 sm:pl-1">
                        <label
                          htmlFor={`qm-ot-${member.id}`}
                          className="text-xs text-[#92400E] font-medium whitespace-nowrap"
                        >
                          OT hrs (optional):
                        </label>
                        <input
                          id={`qm-ot-${member.id}`}
                          type="number"
                          inputMode="decimal"
                          min="0"
                          max="24"
                          step="0.5"
                          placeholder="0"
                          value={otVal}
                          onChange={(e) =>
                            setOtDrafts((d) => ({ ...d, [member.id]: e.target.value }))
                          }
                          className="w-20 rounded-md border border-[#F59E0B] bg-[#FFFBEB] px-2.5 py-1 text-xs font-mono text-[#0F172A] min-h-[36px]"
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => saveOtHours(member, existing)}
                        >
                          Save OT
                        </Button>
                        {otNum > 0 ? (
                          <span className="text-[11px] font-mono text-[#32545E]">
                            +{formatINR(roundMoney(otNum * FLAT_OT_RATE))}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </Modal>

      {/* 3. Add Expenses Modal */}
      <Modal
        open={openTask === 'expenses'}
        title="Add Expenses"
        description="Enter a description for each daily branch expense. You can add multiple expenses in one submission."
        onClose={onClose}
        maxWidthClass="max-w-2xl"
      >
        {managerCategories.length === 0 ? (
          <div className="space-y-4">
            <NoticeBanner tone="warn">
              No daily expense categories are assigned to Managers yet. Ask the Owner to enable categories in Expenses.
            </NoticeBanner>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submitExpenses} className="space-y-4">
            {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
            <Field label="Expense Date" htmlFor="qm-exp-date">
              <input
                id="qm-exp-date"
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className={inputClass}
              />
            </Field>

            <div className="space-y-3 max-h-[48vh] overflow-y-auto pr-1">
              {expenseRows.map((row, idx) => (
                <div
                  key={row.id}
                  className="rounded-lg border border-[#E6E2D6] bg-[#FBF9F2] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#32545E]">
                      Expense #{idx + 1}
                    </span>
                    {expenseRows.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpenseRows((prev) => prev.filter((item) => item.id !== row.id))
                        }
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEE2E2]/60 cursor-pointer transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : null}
                  </div>
                  <Field label="Description" htmlFor={`qm-exp-desc-${row.id}`}>
                    <input
                      id={`qm-exp-desc-${row.id}`}
                      type="text"
                      required
                      maxLength={240}
                      autoFocus={idx === 0}
                      placeholder="e.g. Milk & water bottles"
                      value={row.description}
                      onChange={(e) =>
                        setExpenseRows((prev) =>
                          prev.map((item) =>
                            item.id === row.id ? { ...item, description: e.target.value } : item
                          )
                        )
                      }
                      className={inputClass}
                    />
                  </Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Amount (INR)" htmlFor={`qm-exp-amount-${row.id}`}>
                      <input
                        id={`qm-exp-amount-${row.id}`}
                        type="number"
                        inputMode="decimal"
                        required
                        min="0.01"
                        step="0.01"
                        placeholder="0"
                        value={row.amount}
                        onChange={(e) =>
                          setExpenseRows((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, amount: e.target.value } : item
                            )
                          )
                        }
                        className={cn(inputClass, 'font-mono tabular-nums')}
                      />
                    </Field>
                    <Field label="Payment Mode" htmlFor={`qm-exp-mode-${row.id}`}>
                      <select
                        id={`qm-exp-mode-${row.id}`}
                        value={row.paymentMode}
                        onChange={(e) =>
                          setExpenseRows((prev) =>
                            prev.map((item) =>
                              item.id === row.id
                                ? { ...item, paymentMode: e.target.value as PaymentMode }
                                : item
                            )
                          )
                        }
                        className={inputClass}
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Card">Card</option>
                        <option value="Bank">Bank</option>
                      </select>
                    </Field>
                  </div>
                  <Field label="Bill Ref (optional)" htmlFor={`qm-exp-bill-${row.id}`}>
                    <input
                      id={`qm-exp-bill-${row.id}`}
                      type="file"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        setExpenseRows((prev) =>
                          prev.map((item) =>
                            item.id === row.id
                              ? {
                                  ...item,
                                  billAttachmentName: file ? file.name : item.billAttachmentName,
                                }
                              : item
                          )
                        );
                      }}
                      className="w-full text-xs text-[#475569] file:mr-3 file:rounded-md file:border file:border-[#CBD5E1] file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium"
                    />
                  </Field>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setExpenseRows((prev) => [...prev, createExpenseRow()])}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#32545E]/40 bg-white px-3 py-2.5 text-xs font-medium text-[#32545E] hover:bg-[#EAF0F2] cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Another Expense
            </button>

            <div className="rounded-lg border border-[#BFD0D5] bg-[#EAF0F2] px-4 py-3 flex items-center justify-between text-xs">
              <span className="text-[#27434B]">
                Total ({expenseRows.length} {expenseRows.length === 1 ? 'expense' : 'expenses'})
              </span>
              <span className="font-mono text-sm font-semibold text-[#32545E] tabular-nums">
                {formatINR(totalExpensesPreview, true)}
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? 'Saving…'
                  : expenseRows.length === 1
                    ? 'Save Expense'
                    : `Save ${expenseRows.length} Expenses`}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* 4. Record Tips Modal */}
      <Modal
        open={openTask === 'tips'}
        title="Record Staff Tips"
        description="Add one or more staff tips for the day. Tips are tracked separately from salon revenue and appear on the Owner Dashboard."
        onClose={onClose}
        maxWidthClass="max-w-xl"
      >
        {branchStaff.length === 0 ? (
          <div className="space-y-4">
            <NoticeBanner tone="warn">
              No active staff in this branch. Add staff in Staff Directory first.
            </NoticeBanner>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submitTips} className="space-y-4">
            {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
            <Field label="Date" htmlFor="qm-tip-date">
              <input
                id="qm-tip-date"
                type="date"
                required
                value={tipDate}
                onChange={(e) => setTipDate(e.target.value)}
                className={inputClass}
              />
            </Field>

            <div className="space-y-3 max-h-[48vh] overflow-y-auto pr-1">
              {tipRows.map((row, idx) => (
                <div
                  key={row.id}
                  className="rounded-lg border border-[#E6E2D6] bg-[#FBF9F2] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#32545E]">
                      Tip #{idx + 1}
                    </span>
                    {tipRows.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setTipRows((prev) => prev.filter((item) => item.id !== row.id))
                        }
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEE2E2]/60 cursor-pointer transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Staff Member" htmlFor={`qm-tip-staff-${row.id}`}>
                      <select
                        id={`qm-tip-staff-${row.id}`}
                        required
                        value={row.staffId}
                        onChange={(e) =>
                          setTipRows((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, staffId: e.target.value } : item
                            )
                          )
                        }
                        className={inputClass}
                      >
                        {branchStaff.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.fullName}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Tip Amount (INR)" htmlFor={`qm-tip-amount-${row.id}`}>
                      <input
                        id={`qm-tip-amount-${row.id}`}
                        type="number"
                        inputMode="decimal"
                        required
                        min="0.01"
                        step="0.01"
                        autoFocus={idx === 0}
                        placeholder="0"
                        value={row.amount}
                        onChange={(e) =>
                          setTipRows((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, amount: e.target.value } : item
                            )
                          )
                        }
                        className={cn(inputClass, 'font-mono tabular-nums')}
                      />
                    </Field>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setTipRows((prev) => [...prev, createTipRow(branchStaff[0]?.id ?? '')])
              }
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#32545E]/40 bg-white px-3 py-2.5 text-xs font-medium text-[#32545E] hover:bg-[#EAF0F2] cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Another Tip
            </button>

            <div className="rounded-lg border border-[#BFD0D5] bg-[#EAF0F2] px-4 py-3 flex items-center justify-between text-xs">
              <span className="text-[#27434B]">
                Total ({tipRows.length} {tipRows.length === 1 ? 'tip' : 'tips'})
              </span>
              <span className="font-mono text-sm font-semibold text-[#32545E] tabular-nums">
                {formatINR(totalTipsPreview, true)}
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? 'Saving…'
                  : tipRows.length === 1
                    ? 'Save Tip'
                    : `Save ${tipRows.length} Tips`}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* 5. Log Package Incentives Modal */}
      <Modal
        open={openTask === 'incentives'}
        title="Log Package Incentives"
        description="Add one or more package sales. Incentives are calculated at 5% for all staff and recorded on the Owner Dashboard."
        onClose={onClose}
        maxWidthClass="max-w-2xl"
      >
        {branchStaff.length === 0 ? (
          <div className="space-y-4">
            <NoticeBanner tone="warn">
              No active staff in this branch. Add staff in Staff Directory first.
            </NoticeBanner>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submitIncentives} className="space-y-4">
            {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
            <Field label="Package Sale Date" htmlFor="qm-inc-date">
              <input
                id="qm-inc-date"
                type="date"
                required
                value={incDate}
                onChange={(e) => setIncDate(e.target.value)}
                className={inputClass}
              />
            </Field>

            <div className="space-y-3 max-h-[48vh] overflow-y-auto pr-1">
              {incRows.map((row, idx) => {
                const val = Number(row.packageValue);
                const rowIncentive =
                  Number.isFinite(val) && val > 0 ? roundMoney((val * effectiveIncPct) / 100) : 0;
                return (
                  <div
                    key={row.id}
                    className="rounded-lg border border-[#E6E2D6] bg-[#FBF9F2] p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#32545E]">
                          Incentive #{idx + 1}
                        </span>
                        {rowIncentive > 0 ? (
                          <span className="text-[11px] font-mono text-[#27434B]">
                            ({effectiveIncPct}% = {formatINR(rowIncentive, true)})
                          </span>
                        ) : null}
                      </div>
                      {incRows.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setIncRows((prev) => prev.filter((item) => item.id !== row.id))
                          }
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEE2E2]/60 cursor-pointer transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      ) : null}
                    </div>
                    <Field label="Staff Member" htmlFor={`qm-inc-staff-${row.id}`}>
                      <select
                        id={`qm-inc-staff-${row.id}`}
                        required
                        value={row.staffId}
                        onChange={(e) =>
                          setIncRows((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, staffId: e.target.value } : item
                            )
                          )
                        }
                        className={inputClass}
                      >
                        {branchStaff.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.fullName}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field label="Package Value (INR)" htmlFor={`qm-inc-val-${row.id}`}>
                        <input
                          id={`qm-inc-val-${row.id}`}
                          type="number"
                          inputMode="decimal"
                          required
                          min="0.01"
                          step="0.01"
                          autoFocus={idx === 0}
                          placeholder="0"
                          value={row.packageValue}
                          onChange={(e) =>
                            setIncRows((prev) =>
                              prev.map((item) =>
                                item.id === row.id ? { ...item, packageValue: e.target.value } : item
                              )
                            )
                          }
                          className={cn(inputClass, 'font-mono tabular-nums')}
                        />
                      </Field>
                      <Field
                        label="Invoice No (optional)"
                        htmlFor={`qm-inc-ref-${row.id}`}
                        hint="Prevents duplicate entries"
                      >
                        <input
                          id={`qm-inc-ref-${row.id}`}
                          type="text"
                          placeholder="e.g. INV-2026-1045"
                          value={row.externalRefId}
                          onChange={(e) =>
                            setIncRows((prev) =>
                              prev.map((item) =>
                                item.id === row.id ? { ...item, externalRefId: e.target.value } : item
                              )
                            )
                          }
                          className={cn(inputClass, 'font-mono')}
                        />
                      </Field>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                setIncRows((prev) => [...prev, createIncentiveRow(branchStaff[0]?.id ?? '')])
              }
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#32545E]/40 bg-white px-3 py-2.5 text-xs font-medium text-[#32545E] hover:bg-[#EAF0F2] cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Another Incentive
            </button>

            <div className="rounded-lg border border-[#BFD0D5] bg-[#EAF0F2] px-4 py-3 flex items-center justify-between text-xs">
              <span className="text-[#27434B]">
                Total Incentive ({effectiveIncPct}% of {formatINR(totalPackageValuePreview)})
              </span>
              <span className="font-mono text-sm font-semibold text-[#32545E] tabular-nums">
                {formatINR(totalIncentivePreview, true)}
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? 'Saving…'
                  : incRows.length === 1
                    ? 'Save Incentive'
                    : `Save ${incRows.length} Incentives`}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
