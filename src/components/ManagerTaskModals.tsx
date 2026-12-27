import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

  // Expense form state
  const [expForm, setExpForm] = useState({
    expenseDate: defaultDate,
    categoryId: managerCategories[0]?.id ?? '',
    paymentMode: 'Cash' as PaymentMode,
    description: '',
    amount: '',
    billAttachmentName: '',
  });

  // Tip form state
  const [tipForm, setTipForm] = useState({
    tipDate: defaultDate,
    staffId: branchStaff[0]?.id ?? '',
    amount: '',
  });

  // Package Incentive form state
  const [incForm, setIncForm] = useState({
    saleDate: defaultDate,
    staffId: branchStaff[0]?.id ?? '',
    packageValue: '',
    externalRefId: '',
  });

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
      setExpForm({
        expenseDate: defaultDate,
        categoryId: managerCategories[0]?.id ?? '',
        paymentMode: 'Cash',
        description: '',
        amount: '',
        billAttachmentName: '',
      });
    } else if (openTask === 'tips') {
      setTipForm({
        tipDate: defaultDate,
        staffId: branchStaff[0]?.id ?? '',
        amount: '',
      });
    } else if (openTask === 'incentives') {
      setIncForm({
        saleDate: defaultDate,
        staffId: branchStaff[0]?.id ?? '',
        packageValue: '',
        externalRefId: '',
      });
    } else if (openTask === 'attendance') {
      setAttDate(defaultDate);
    }
  }, [openTask, defaultDate, managerCategories, branchStaff]);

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

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!expForm.categoryId) {
      setFormError('Please select an expense category.');
      return;
    }
    const amt = Number(expForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Please enter a valid expense amount.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          expenseDate: expForm.expenseDate,
          categoryId: expForm.categoryId,
          paymentMode: expForm.paymentMode,
          description: expForm.description.trim(),
          amount: amt,
          billAttachmentName: expForm.billAttachmentName.trim() || null,
        }),
      });
      await onSaved(`Expense recorded for ${formatShortDate(expForm.expenseDate)} and sent to Owner Dashboard.`, true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save expense.');
    } finally {
      setSaving(false);
    }
  };

  const submitTip = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!tipForm.staffId) {
      setFormError('Please select a staff member.');
      return;
    }
    const amt = Number(tipForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Please enter a valid tip amount.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/tips', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          staffId: tipForm.staffId,
          tipDate: tipForm.tipDate,
          amount: amt,
        }),
      });
      await onSaved(`Tip recorded for ${formatShortDate(tipForm.tipDate)} and sent to Owner Dashboard.`, true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save tip.');
    } finally {
      setSaving(false);
    }
  };

  const submitIncentive = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!incForm.staffId) {
      setFormError('Please select a staff member.');
      return;
    }
    const val = Number(incForm.packageValue);
    if (!Number.isFinite(val) || val <= 0) {
      setFormError('Please enter a valid package value.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/package-incentives', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          staffId: incForm.staffId,
          saleDate: incForm.saleDate,
          customerName: '',
          packageName: '',
          externalRefId: incForm.externalRefId.trim() || null,
          packageValue: val,
          syncSource: incForm.externalRefId.trim() ? 'package_system' : 'manual',
        }),
      });
      await onSaved(
        `Package incentive logged for ${formatShortDate(incForm.saleDate)} and sent to Owner Dashboard.`,
        true
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save incentive.');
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
  const previewIncentiveAmount = ((Number(incForm.packageValue) || 0) * effectiveIncPct) / 100;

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
                  'font-mono tabular-nums bg-[#F8FAFC] cursor-default',
                  hasSalePreview && computedUpi < 0 ? 'text-[#B45309] border-[#F59E0B]' : 'text-[#111827]'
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
              className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-mono min-h-[40px]"
            />
            <span className="text-xs font-medium text-[#15803D] font-mono tabular-nums">
              {markedCount}/{branchStaff.length} marked
            </span>
          </div>

          {attLoading ? (
            <p className="py-6 text-center text-xs text-[#6B7280]">Loading staff list…</p>
          ) : branchStaff.length === 0 ? (
            <NoticeBanner tone="warn">
              No active staff in this branch. Add staff in Staff Directory first.
            </NoticeBanner>
          ) : (
            <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-lg overflow-hidden max-h-[55vh] overflow-y-auto">
              {branchStaff.map((member) => {
                const existing = attRecords.find((r) => r.staffId === member.id) ?? null;
                const isBusy = attSavingId === member.id;
                const otVal = otDrafts[member.id] ?? '';
                const otNum = Number(otVal) || 0;
                return (
                  <div key={member.id} className="p-3.5 bg-white space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#111827] truncate">{member.fullName}</p>
                        <p className="text-xs text-[#6B7280]">{member.roleTitle}</p>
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
                                    ? 'bg-[#15803D] border-[#15803D] text-white'
                                    : status === 'Leave'
                                      ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                                      : 'bg-[#374151] border-[#374151] text-white'
                                  : 'bg-white border-[#D1D5DB] text-[#374151] hover:bg-[#F8FAFC]'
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
                          className="w-20 rounded-md border border-[#F59E0B] bg-[#FFFBEB] px-2.5 py-1 text-xs font-mono text-[#111827] min-h-[36px]"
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
                          <span className="text-[11px] font-mono text-[#15803D]">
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

      {/* 3. Add Expense Modal */}
      <Modal
        open={openTask === 'expenses'}
        title="Add Expense"
        description="Log daily branch expenses. Recorded entries appear immediately on the Owner Dashboard."
        onClose={onClose}
        maxWidthClass="max-w-lg"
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
          <form onSubmit={submitExpense} className="space-y-4">
            {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
            <Field label="Expense Date" htmlFor="qm-exp-date">
              <input
                id="qm-exp-date"
                type="date"
                required
                value={expForm.expenseDate}
                onChange={(e) => setExpForm((f) => ({ ...f, expenseDate: e.target.value }))}
                className={inputClass}
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Category" htmlFor="qm-exp-cat">
                <select
                  id="qm-exp-cat"
                  required
                  value={expForm.categoryId}
                  onChange={(e) => setExpForm((f) => ({ ...f, categoryId: e.target.value }))}
                  className={inputClass}
                >
                  {managerCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Payment Mode" htmlFor="qm-exp-mode">
                <select
                  id="qm-exp-mode"
                  value={expForm.paymentMode}
                  onChange={(e) =>
                    setExpForm((f) => ({ ...f, paymentMode: e.target.value as PaymentMode }))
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
            <Field label="Description" htmlFor="qm-exp-desc">
              <input
                id="qm-exp-desc"
                type="text"
                required
                placeholder="e.g. Milk & water bottles"
                value={expForm.description}
                onChange={(e) => setExpForm((f) => ({ ...f, description: e.target.value }))}
                className={inputClass}
              />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Amount (INR)" htmlFor="qm-exp-amount">
                <input
                  id="qm-exp-amount"
                  type="number"
                  inputMode="decimal"
                  required
                  min="1"
                  step="0.01"
                  autoFocus
                  value={expForm.amount}
                  onChange={(e) => setExpForm((f) => ({ ...f, amount: e.target.value }))}
                  className={cn(inputClass, 'font-mono tabular-nums')}
                />
              </Field>
              <Field label="Bill Ref (optional)" htmlFor="qm-exp-bill">
                <input
                  id="qm-exp-bill"
                  type="file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setExpForm((f) => ({
                      ...f,
                      billAttachmentName: file ? file.name : f.billAttachmentName,
                    }));
                  }}
                  className="w-full text-xs text-[#4B5563] file:mr-3 file:rounded-md file:border file:border-[#D1D5DB] file:bg-white file:px-3 file:py-2 file:text-xs file:font-medium"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Submit Expense'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* 4. Record Tip Modal */}
      <Modal
        open={openTask === 'tips'}
        title="Record Staff Tip"
        description="Tips are tracked separately from salon revenue and appear on the Owner Dashboard."
        onClose={onClose}
        maxWidthClass="max-w-md"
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
          <form onSubmit={submitTip} className="space-y-4">
            {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
            <Field label="Date" htmlFor="qm-tip-date">
              <input
                id="qm-tip-date"
                type="date"
                required
                value={tipForm.tipDate}
                onChange={(e) => setTipForm((f) => ({ ...f, tipDate: e.target.value }))}
                className={inputClass}
              />
            </Field>
            <Field label="Staff Member" htmlFor="qm-tip-staff">
              <select
                id="qm-tip-staff"
                required
                value={tipForm.staffId}
                onChange={(e) => setTipForm((f) => ({ ...f, staffId: e.target.value }))}
                className={inputClass}
              >
                {branchStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tip Amount (INR)" htmlFor="qm-tip-amount">
              <input
                id="qm-tip-amount"
                type="number"
                inputMode="decimal"
                required
                min="1"
                step="0.01"
                autoFocus
                value={tipForm.amount}
                onChange={(e) => setTipForm((f) => ({ ...f, amount: e.target.value }))}
                className={cn(inputClass, 'font-mono tabular-nums')}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Submit Tip'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* 5. Log Package Incentive Modal */}
      <Modal
        open={openTask === 'incentives'}
        title="Log Package Incentive"
        description="Calculated at 5% for all staff and recorded on the Owner Dashboard."
        onClose={onClose}
        maxWidthClass="max-w-lg"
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
          <form onSubmit={submitIncentive} className="space-y-4">
            {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}
            <Field label="Package Sale Date" htmlFor="qm-inc-date">
              <input
                id="qm-inc-date"
                type="date"
                required
                value={incForm.saleDate}
                onChange={(e) => setIncForm((f) => ({ ...f, saleDate: e.target.value }))}
                className={inputClass}
              />
            </Field>
            <Field label="Staff Member" htmlFor="qm-inc-staff">
              <select
                id="qm-inc-staff"
                required
                value={incForm.staffId}
                onChange={(e) => setIncForm((f) => ({ ...f, staffId: e.target.value }))}
                className={inputClass}
              >
                {branchStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Package Value (INR)" htmlFor="qm-inc-val">
                <input
                  id="qm-inc-val"
                  type="number"
                  inputMode="decimal"
                  required
                  min="1"
                  step="0.01"
                  autoFocus
                  value={incForm.packageValue}
                  onChange={(e) => setIncForm((f) => ({ ...f, packageValue: e.target.value }))}
                  className={cn(inputClass, 'font-mono tabular-nums')}
                />
              </Field>
              <Field label="Invoice No (optional)" htmlFor="qm-inc-ref" hint="Prevents duplicate entries">
                <input
                  id="qm-inc-ref"
                  type="text"
                  placeholder="e.g. INV-2026-1045"
                  value={incForm.externalRefId}
                  onChange={(e) => setIncForm((f) => ({ ...f, externalRefId: e.target.value }))}
                  className={cn(inputClass, 'font-mono')}
                />
              </Field>
            </div>
            <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 flex items-center justify-between text-xs">
              <span className="text-[#166534]">
                Incentive ({effectiveIncPct}% of {formatINR(Number(incForm.packageValue) || 0)})
              </span>
              <span className="font-mono text-sm font-semibold text-[#15803D] tabular-nums">
                {formatINR(previewIncentiveAmount, true)}
              </span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Submit Incentive'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
