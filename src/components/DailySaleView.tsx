import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Plus, Trash2 } from 'lucide-react';
import type { Branch, DailySaleRecord, User } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { exportRowsToExcel } from '../lib/exports.ts';
import { currentMonthKey, formatINR, formatShortDate, todayISO } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { Button, ConfirmDialog, EmptyState, Field, inputClass, Modal, NoticeBanner, Surface } from './ui.tsx';

export function DailySaleView({
  user,
  branches,
}: {
  user: User;
  branches: Branch[];
}) {
  const [sales, setSales] = useState<DailySaleRecord[]>([]);
  const [branchFilter, setBranchFilter] = useState(user.role === 'OWNER' ? 'ALL' : branches[0]?.id ?? '');
  const [monthFilter, setMonthFilter] = useState(currentMonthKey());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DailySaleRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DailySaleRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    saleDate: todayISO(),
    branchId: branches[0]?.id ?? '',
    totalSale: '',
    cashReceived: '',
    cardPayment: '',
    remarks: '',
  });

  useEffect(() => {
    if (!form.branchId && branches[0]?.id) {
      setForm((f) => ({ ...f, branchId: branches[0].id }));
    }
    if (!branchFilter && branches[0]?.id && user.role !== 'OWNER') {
      setBranchFilter(branches[0].id);
    }
  }, [branches, form.branchId, branchFilter, user.role]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ dailySales: DailySaleRecord[] }>(
        `/api/daily-sales?branchId=${encodeURIComponent(branchFilter || 'ALL')}`
      );
      setSales(res.dailySales);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load daily sales.');
    } finally {
      setLoading(false);
    }
  }, [branchFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const availableMonths = useMemo(() => {
    const keys = new Set<string>([currentMonthKey()]);
    for (const s of sales) {
      keys.add(s.saleDate.slice(0, 7));
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [sales]);

  const filteredSales = useMemo(() => {
    if (monthFilter === 'ALL') return sales;
    return sales.filter((s) => s.saleDate.slice(0, 7) === monthFilter);
  }, [sales, monthFilter]);

  const totals = useMemo(() => {
    let totalSale = 0;
    let totalCash = 0;
    let totalCard = 0;
    let totalUpi = 0;
    for (const s of filteredSales) {
      const card = s.cardPayment ?? 0;
      const upi = s.upiPayment ?? s.totalSale - s.cashReceived - card;
      totalSale += s.totalSale;
      totalCash += s.cashReceived;
      totalCard += card;
      totalUpi += upi;
    }
    return {
      totalSale,
      totalCash,
      totalCard,
      totalUpi,
    };
  }, [filteredSales]);

  const saleNum = form.totalSale === '' ? 0 : Number(form.totalSale);
  const cashNum = form.cashReceived === '' ? 0 : Number(form.cashReceived);
  const cardNum = form.cardPayment === '' ? 0 : Number(form.cardPayment);
  const hasPreview = form.totalSale !== '' || form.cashReceived !== '' || form.cardPayment !== '';
  const computedUpi =
    Number.isFinite(saleNum) && Number.isFinite(cashNum) && Number.isFinite(cardNum)
      ? Math.round((saleNum - cashNum - cardNum + Number.EPSILON) * 100) / 100
      : 0;

  const resetForm = () => {
    setEditing(null);
    setFormError(null);
    setForm((f) => ({
      saleDate: todayISO(),
      branchId: branches[0]?.id ?? f.branchId,
      totalSale: '',
      cashReceived: '',
      cardPayment: '',
      remarks: '',
    }));
  };

  const openAdd = () => {
    resetForm();
    setNotice(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    resetForm();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNotice(null);

    if (!form.branchId) {
      setFormError('No branch selected.');
      return;
    }
    const parsedSale = Number(form.totalSale);
    const parsedCash = Number(form.cashReceived);
    const parsedCard = form.cardPayment === '' ? 0 : Number(form.cardPayment);
    if (form.totalSale === '' || !Number.isFinite(parsedSale) || parsedSale < 0) {
      setFormError('Please enter a valid Sale for the Day amount.');
      return;
    }
    if (form.cashReceived === '' || !Number.isFinite(parsedCash) || parsedCash < 0) {
      setFormError('Please enter a valid Cash Received amount.');
      return;
    }
    if (!Number.isFinite(parsedCard) || parsedCard < 0) {
      setFormError('Please enter a valid Card Payments amount.');
      return;
    }
    const upiVal = Math.round((parsedSale - parsedCash - parsedCard + Number.EPSILON) * 100) / 100;

    setSaving(true);
    try {
      const payload = {
        branchId: form.branchId,
        saleDate: form.saleDate,
        totalSale: parsedSale,
        cashReceived: parsedCash,
        cardPayment: parsedCard,
        upiPayment: upiVal,
        remarks: form.remarks.trim(),
      };
      if (editing) {
        await apiRequest(`/api/daily-sales/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setNotice(`Updated daily sale entry for ${formatShortDate(form.saleDate)}.`);
      } else {
        await apiRequest('/api/daily-sales', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(`Saved daily sale for ${formatShortDate(form.saleDate)}.`);
      }
      setModalOpen(false);
      resetForm();
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save daily sale.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (record: DailySaleRecord) => {
    setEditing(record);
    setFormError(null);
    setNotice(null);
    setForm({
      saleDate: record.saleDate,
      branchId: record.branchId,
      totalSale: String(record.totalSale),
      cashReceived: String(record.cashReceived),
      cardPayment: String(record.cardPayment ?? 0),
      remarks: record.remarks,
    });
    setModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/daily-sales/${deleteTarget.id}`, { method: 'DELETE' });
      if (editing?.id === deleteTarget.id) {
        resetForm();
      }
      setNotice(`Deleted daily sale entry for ${formatShortDate(deleteTarget.saleDate)}.`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete entry.');
      setDeleteTarget(null);
    }
  };

  const handleExport = () => {
    const label = monthFilter === 'ALL' ? 'all_months' : monthFilter;
    exportRowsToExcel(
      'Daily Sales',
      `SalonLedger_Daily_Sales_${label}.xlsx`,
      ['Date', 'Branch', 'Sale for the Day (INR)', 'Cash Received (INR)', 'Card Payments (INR)', 'UPI Payments (INR)', 'Remarks'],
      filteredSales.map((s) => {
        const card = s.cardPayment ?? 0;
        const upi = s.upiPayment ?? s.totalSale - s.cashReceived - card;
        return [
          s.saleDate,
          branchMap.get(s.branchId)?.name ?? 'Branch',
          s.totalSale,
          s.cashReceived,
          card,
          upi,
          s.remarks,
        ];
      })
    );
  };

  const formatMonthLabel = (key: string) => {
    const [year, month] = key.split('-');
    const date = new Date(Number(year), Number(month) - 1, 1);
    return date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  };

  if (branches.length === 0) {
    return (
      <NoticeBanner tone="warn">
        No branch has been assigned to your account yet. Please contact the Salon Owner to assign a branch.
      </NoticeBanner>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#0F172A]">Daily Sale</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Track the day&apos;s total sale and cash received. All logged entries appear below.
          </p>
        </div>
        <Button onClick={openAdd} className="w-full sm:w-auto">
          <Plus className="h-4 w-4" />
          Add Daily Sale
        </Button>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
      {notice ? <NoticeBanner tone="success">{notice}</NoticeBanner> : null}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Surface className="p-4">
          <p className="text-xs text-[#64748B]">Total Sale</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#0F172A] tabular-nums">
            {formatINR(totals.totalSale)}
          </p>
          <p className="mt-0.5 text-xs text-[#64748B]">
            {filteredSales.length} {filteredSales.length === 1 ? 'entry' : 'entries'}
          </p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#64748B]">Cash Received</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#32545E] tabular-nums">
            {formatINR(totals.totalCash)}
          </p>
          <p className="mt-0.5 text-xs text-[#64748B]">Cash in drawer</p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#64748B]">Card Payments</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#0F172A] tabular-nums">
            {formatINR(totals.totalCard)}
          </p>
          <p className="mt-0.5 text-xs text-[#64748B]">POS / card machine</p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#64748B]">UPI Payments</p>
          <p className={cn('mt-1.5 font-mono text-xl font-semibold tabular-nums', totals.totalUpi < 0 ? 'text-[#B45309]' : 'text-[#0F172A]')}>
            {formatINR(totals.totalUpi)}
          </p>
          <p className="mt-0.5 text-xs text-[#64748B]">Sale − Cash − Card</p>
        </Surface>
      </div>

      {/* Log Table */}
      <Surface className="overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4 border-b border-[#E6E2D6]">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">Daily Sale Log</h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Newest dates appear first
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user.role === 'OWNER' && branches.length > 1 ? (
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs text-[#0F172A] min-h-[36px]"
              >
                <option value="ALL">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : null}
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs text-[#0F172A] min-h-[36px]"
            >
              <option value="ALL">All Months</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="secondary"
              disabled={filteredSales.length === 0}
              onClick={handleExport}
            >
              <Download className="h-3.5 w-3.5" />
              Export Excel
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="px-6 py-10 text-center text-sm text-[#64748B]">Loading daily sales…</div>
        ) : filteredSales.length === 0 ? (
          <EmptyState
            title="No daily sale entries yet"
            description="Click Add Daily Sale to record today's sale and cash received."
            actionLabel="Add Daily Sale"
            onAction={openAdd}
          />
        ) : (
          <>
            <div className="lg:hidden divide-y divide-[#E6E2D6]">
              {filteredSales.map((row) => {
                const card = row.cardPayment ?? 0;
                const upi = row.upiPayment ?? row.totalSale - row.cashReceived - card;
                return (
                  <div key={row.id} className="px-4 py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A] font-mono tabular-nums">
                          {formatINR(row.totalSale)}
                        </p>
                        <p className="text-xs text-[#64748B] mt-0.5">
                          <span className="font-mono">{formatShortDate(row.saleDate)}</span>
                          {user.role === 'OWNER' && branches.length > 1 ? ` · ${branchMap.get(row.branchId)?.name ?? 'Branch'}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(row)}
                          className="rounded-lg p-2 border border-[#E6E2D6] text-[#475569] hover:bg-[#FAF5DE] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                          aria-label={`Edit daily sale for ${row.saleDate}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {user.role === 'OWNER' ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(row)}
                            className="rounded-lg p-2 border border-[#E6E2D6] text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                            aria-label={`Delete daily sale for ${row.saleDate}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <span className="text-[#32545E] font-mono tabular-nums">
                        Cash: {formatINR(row.cashReceived)}
                      </span>
                      <span className="text-[#475569] font-mono tabular-nums">
                        Card: {formatINR(card)}
                      </span>
                      <span className={cn('font-mono tabular-nums', upi < 0 ? 'text-[#B45309]' : 'text-[#475569]')}>
                        UPI: {formatINR(upi)}
                      </span>
                    </div>
                    {row.remarks ? <p className="text-xs text-[#64748B]">{row.remarks}</p> : null}
                  </div>
                );
              })}
            </div>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-[11px] font-medium uppercase tracking-wide text-[#64748B]">
                    <th className="py-3 px-4">Date</th>
                    {user.role === 'OWNER' && branches.length > 1 ? <th className="py-3 px-4">Branch</th> : null}
                    <th className="py-3 px-4 text-right">Sale for the Day</th>
                    <th className="py-3 px-4 text-right">Cash Received</th>
                    <th className="py-3 px-4 text-right">Card Payments</th>
                    <th className="py-3 px-4 text-right">UPI Payments</th>
                    <th className="py-3 px-4">Remarks</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#FAF5DE] text-sm">
                  {filteredSales.map((row) => {
                    const card = row.cardPayment ?? 0;
                    const upi = row.upiPayment ?? row.totalSale - row.cashReceived - card;
                    return (
                      <tr key={row.id} className="hover:bg-[#F9FAFB] transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap font-medium text-[#0F172A]">
                          {formatShortDate(row.saleDate)}
                        </td>
                        {user.role === 'OWNER' && branches.length > 1 ? (
                          <td className="py-3 px-4 whitespace-nowrap text-[#475569]">
                            {branchMap.get(row.branchId)?.name ?? 'Branch'}
                          </td>
                        ) : null}
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#0F172A] whitespace-nowrap">
                          {formatINR(row.totalSale)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#32545E] whitespace-nowrap">
                          {formatINR(row.cashReceived)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#475569] whitespace-nowrap">
                          {formatINR(card)}
                        </td>
                        <td
                          className={cn(
                            'py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap',
                            upi < 0 ? 'text-[#B45309]' : 'text-[#475569]'
                          )}
                        >
                          {formatINR(upi)}
                        </td>
                        <td className="py-3 px-4 text-[#64748B] max-w-[260px] truncate">
                          {row.remarks || '—'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => startEdit(row)}
                              className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#FAF5DE] hover:text-[#0F172A] cursor-pointer"
                              title="Edit entry"
                              aria-label={`Edit daily sale for ${row.saleDate}`}
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            {user.role === 'OWNER' ? (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(row)}
                                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer"
                                title="Delete entry"
                                aria-label={`Delete daily sale for ${row.saleDate}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            ) : null}
                          </div>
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

      <Modal
        open={modalOpen}
        title={editing ? `Edit Daily Sale — ${formatShortDate(editing.saleDate)}` : 'Add Daily Sale'}
        description="Enter total sale, cash received, and card payments. UPI Payments is auto-calculated."
        onClose={closeModal}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError ? <NoticeBanner tone="error">{formError}</NoticeBanner> : null}

          <div className={cn('grid grid-cols-1 gap-4', user.role === 'OWNER' && branches.length > 1 ? 'sm:grid-cols-2' : '')}>
            <Field label="Date" htmlFor="daily-sale-date">
              <input
                id="daily-sale-date"
                type="date"
                required
                value={form.saleDate}
                onChange={(e) => setForm((f) => ({ ...f, saleDate: e.target.value }))}
                className={inputClass}
              />
            </Field>

            {user.role === 'OWNER' && branches.length > 1 ? (
              <Field label="Branch" htmlFor="daily-sale-branch">
                <select
                  id="daily-sale-branch"
                  value={form.branchId}
                  onChange={(e) => setForm((f) => ({ ...f, branchId: e.target.value }))}
                  className={inputClass}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Sale for the Day (₹)" htmlFor="daily-sale-total">
              <input
                id="daily-sale-total"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                autoFocus
                placeholder="0"
                value={form.totalSale}
                onChange={(e) => setForm((f) => ({ ...f, totalSale: e.target.value }))}
                className={cn(inputClass, 'font-mono tabular-nums')}
              />
            </Field>

            <Field label="Cash Received (₹)" htmlFor="daily-sale-cash">
              <input
                id="daily-sale-cash"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                placeholder="0"
                value={form.cashReceived}
                onChange={(e) => setForm((f) => ({ ...f, cashReceived: e.target.value }))}
                className={cn(inputClass, 'font-mono tabular-nums')}
              />
            </Field>

            <Field label="Card Payments (₹)" htmlFor="daily-sale-card">
              <input
                id="daily-sale-card"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0"
                value={form.cardPayment}
                onChange={(e) => setForm((f) => ({ ...f, cardPayment: e.target.value }))}
                className={cn(inputClass, 'font-mono tabular-nums')}
              />
            </Field>

            <Field
              label="UPI Payments (₹)"
              htmlFor="daily-sale-upi"
              hint="Auto-filled: Daily Sale − Cash − Card"
            >
              <input
                id="daily-sale-upi"
                type="text"
                readOnly
                tabIndex={-1}
                value={hasPreview ? String(computedUpi) : ''}
                placeholder="0"
                className={cn(
                  inputClass,
                  'font-mono tabular-nums bg-[#FBF9F2] cursor-default',
                  hasPreview && computedUpi < 0 ? 'text-[#B45309] border-[#F59E0B]' : 'text-[#0F172A]'
                )}
              />
            </Field>
          </div>

          <Field label="Remarks (Optional)" htmlFor="daily-sale-remarks">
            <input
              id="daily-sale-remarks"
              type="text"
              maxLength={240}
              placeholder="Optional note (e.g. closing drawer tally, UPI batch)"
              value={form.remarks}
              onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))}
              className={inputClass}
            />
          </Field>

          {hasPreview && computedUpi < 0 ? (
            <p className="text-xs text-[#B45309]">
              Cash + Card payments exceed Sale for the Day. Double-check the amounts before saving.
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={closeModal}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Update Entry' : 'Save Daily Sale'}
            </Button>
          </div>
        </form>
      </Modal>

      {user.role === 'OWNER' ? (
        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="Delete Daily Sale Entry"
          message={
            deleteTarget
              ? `Delete the daily sale entry for ${formatShortDate(deleteTarget.saleDate)} (${formatINR(deleteTarget.totalSale)}, cash ${formatINR(deleteTarget.cashReceived)})?`
              : ''
          }
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
