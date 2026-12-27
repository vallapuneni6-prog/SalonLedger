import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Plus, Trash2 } from 'lucide-react';
import type { Branch, StaffMember, StaffTipRecord, User } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { exportRowsToExcel } from '../lib/exports.ts';
import { formatINR, formatShortDate, todayISO } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { Button, ConfirmDialog, EmptyState, Field, inputClass, Modal, NoticeBanner, Surface } from './ui.tsx';

export function TipsView({
  user,
  branches,
  staff,
}: {
  user: User;
  branches: Branch[];
  staff: StaffMember[];
}) {
  const isOwner = user.role === 'OWNER';
  const [tips, setTips] = useState<StaffTipRecord[]>([]);
  const [reportTab, setReportTab] = useState<'entries' | 'staff' | 'branch' | 'monthly'>('entries');
  const [branchFilter, setBranchFilter] = useState(isOwner ? 'ALL' : branches[0]?.id ?? '');
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<StaffTipRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffTipRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({
    tipDate: todayISO(),
    branchId: branches[0]?.id ?? '',
    staffId: staff.find((s) => s.branchId === branches[0]?.id)?.id ?? '',
    amount: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ tips: StaffTipRecord[] }>(
        `/api/tips?branchId=${encodeURIComponent(branchFilter || 'ALL')}`
      );
      setTips(res.tips);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load tips.');
    } finally {
      setLoading(false);
    }
  }, [branchFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const staffMap = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  const formBranchStaff = useMemo(
    () => staff.filter((s) => s.branchId === form.branchId && s.isActive),
    [staff, form.branchId]
  );

  const staffTotals = useMemo(() => {
    const map = new Map<string, { name: string; branch: string; count: number; total: number }>();
    for (const t of tips) {
      const cur = map.get(t.staffId) ?? {
        name: staffMap.get(t.staffId)?.fullName ?? 'Staff',
        branch: branchMap.get(t.branchId)?.name ?? 'Branch',
        count: 0,
        total: 0,
      };
      cur.count += 1;
      cur.total += t.amount;
      map.set(t.staffId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [tips, staffMap, branchMap]);

  const branchTotals = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number }>();
    for (const t of tips) {
      const cur = map.get(t.branchId) ?? {
        name: branchMap.get(t.branchId)?.name ?? 'Branch',
        count: 0,
        total: 0,
      };
      cur.count += 1;
      cur.total += t.amount;
      map.set(t.branchId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [tips, branchMap]);

  const monthlyTotals = useMemo(() => {
    const map = new Map<string, { month: string; count: number; total: number }>();
    for (const t of tips) {
      const m = t.tipDate.slice(0, 7);
      const cur = map.get(m) ?? { month: m, count: 0, total: 0 };
      cur.count += 1;
      cur.total += t.amount;
      map.set(m, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
  }, [tips]);

  const totalAmount = useMemo(() => tips.reduce((s, t) => s + t.amount, 0), [tips]);

  const openAdd = () => {
    setEditing(null);
    const bId = branches[0]?.id ?? '';
    setForm({
      tipDate: todayISO(),
      branchId: bId,
      staffId: staff.find((s) => s.branchId === bId && s.isActive)?.id ?? '',
      amount: '',
    });
    setAddOpen(true);
  };

  const openEdit = (tip: StaffTipRecord) => {
    setEditing(tip);
    setForm({
      tipDate: tip.tipDate,
      branchId: tip.branchId,
      staffId: tip.staffId,
      amount: String(tip.amount),
    });
    setAddOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload = {
        tipDate: form.tipDate,
        branchId: form.branchId || branches[0]?.id || '',
        staffId: form.staffId,
        amount: Number(form.amount),
      };
      if (editing) {
        await apiRequest(`/api/tips/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/tips', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setAddOpen(false);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save tip.');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/tips/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete tip.');
    }
  };

  const exportExcel = () => {
    exportRowsToExcel(
      'Staff Tips',
      `SalonLedger_Tips_${todayISO()}.xlsx`,
      isOwner ? ['Date', 'Branch', 'Staff Name', 'Amount (INR)'] : ['Date', 'Staff Name', 'Amount (INR)'],
      tips.map((t) =>
        isOwner
          ? [t.tipDate, branchMap.get(t.branchId)?.name ?? '', staffMap.get(t.staffId)?.fullName ?? '', t.amount]
          : [t.tipDate, staffMap.get(t.staffId)?.fullName ?? '', t.amount]
      )
    );
  };

  const visibleTabs: Array<['entries' | 'staff' | 'branch' | 'monthly', string]> = isOwner
    ? [
        ['entries', 'All Entries'],
        ['staff', 'Staff-wise'],
        ['branch', 'Branch-wise'],
        ['monthly', 'Monthly'],
      ]
    : [
        ['entries', 'All Entries'],
        ['staff', 'Staff-wise'],
        ['monthly', 'Monthly'],
      ];

  return (
    <div className="space-y-5">
      <NoticeBanner tone="info">
        Staff tips are pass-through payouts and are never automatically counted as salon revenue or operating expenses. Multiple entries per staff per day are allowed.
      </NoticeBanner>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex rounded-lg bg-[#FAF5DE] p-1 w-fit overflow-x-auto max-w-full">
          {visibleTabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setReportTab(id)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer',
                reportTab === id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwner && branches.length > 1 ? (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium min-h-[40px]"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
          <Button variant="secondary" size="sm" onClick={exportExcel} disabled={tips.length === 0}>
            <Download className="h-3.5 w-3.5" />
            Export
          </Button>
          <Button size="sm" onClick={openAdd}>
            <Plus className="h-4 w-4" />
            Record Tip
          </Button>
        </div>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <div className="flex items-center justify-between text-xs text-[#64748B] px-1">
        <span>{tips.length} tip entries</span>
        <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
          Total Tips: {formatINR(totalAmount)}
        </span>
      </div>

      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#64748B]">Loading tips…</div>
        ) : tips.length === 0 ? (
          <EmptyState
            title="No staff tips recorded"
            description="Record customer tips per staff member."
            actionLabel="Record First Tip"
            onAction={openAdd}
          />
        ) : reportTab === 'entries' ? (
          <>
            <div className="lg:hidden divide-y divide-[#E6E2D6]">
              {tips.map((t) => (
                <div key={t.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] truncate">
                      {staffMap.get(t.staffId)?.fullName ?? 'Staff'}
                    </p>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      <span className="font-mono">{formatShortDate(t.tipDate)}</span>
                      {isOwner ? ` · ${branchMap.get(t.branchId)?.name ?? 'Branch'}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      {formatINR(t.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEdit(t)}
                      className="p-2 rounded-lg border border-[#E6E2D6] text-[#475569] hover:bg-[#FAF5DE] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                      aria-label="Edit tip"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    {isOwner ? (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(t)}
                        className="p-2 rounded-lg border border-[#E6E2D6] text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                        aria-label="Delete tip"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-xs font-medium text-[#64748B]">
                    <th className="px-4 py-3">Date</th>
                    {isOwner ? <th className="px-4 py-3">Branch</th> : null}
                    <th className="px-4 py-3">Staff</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2D6]">
                  {tips.map((t) => (
                    <tr key={t.id} className="hover:bg-[#FBF9F2]">
                      <td className="px-4 py-3 font-mono text-xs text-[#334155] whitespace-nowrap">
                        {formatShortDate(t.tipDate)}
                      </td>
                      {isOwner ? (
                        <td className="px-4 py-3 text-xs text-[#334155] whitespace-nowrap">
                          {branchMap.get(t.branchId)?.name ?? 'Branch'}
                        </td>
                      ) : null}
                      <td className="px-4 py-3 font-medium text-[#0F172A] whitespace-nowrap">
                        {staffMap.get(t.staffId)?.fullName ?? 'Staff'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-[#0F172A] whitespace-nowrap">
                        {formatINR(t.amount)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          className="p-1.5 text-[#475569] hover:text-[#0F172A] cursor-pointer"
                          aria-label="Edit tip"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {isOwner ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(t)}
                            className="p-1.5 text-[#64748B] hover:text-[#B91C1C] cursor-pointer"
                            aria-label="Delete tip"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : reportTab === 'staff' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-xs font-medium text-[#64748B]">
                  <th className="px-5 py-3">Staff Member</th>
                  {isOwner ? <th className="px-4 py-3">Branch</th> : null}
                  <th className="px-4 py-3 text-right">Entries</th>
                  <th className="px-5 py-3 text-right">Total Tips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2D6]">
                {staffTotals.map((r) => (
                  <tr key={r.name + r.branch}>
                    <td className="px-5 py-3 font-medium text-[#0F172A]">{r.name}</td>
                    {isOwner ? <td className="px-4 py-3 text-xs text-[#475569]">{r.branch}</td> : null}
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.count}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                      {formatINR(r.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : reportTab === 'branch' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-xs font-medium text-[#64748B]">
                  <th className="px-5 py-3">Branch</th>
                  <th className="px-4 py-3 text-right">Entries</th>
                  <th className="px-5 py-3 text-right">Total Tips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2D6]">
                {branchTotals.map((r) => (
                  <tr key={r.name}>
                    <td className="px-5 py-3 font-medium text-[#0F172A]">{r.name}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.count}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                      {formatINR(r.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-xs font-medium text-[#64748B]">
                  <th className="px-5 py-3">Month</th>
                  <th className="px-4 py-3 text-right">Entries</th>
                  <th className="px-5 py-3 text-right">Total Tips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2D6]">
                {monthlyTotals.map((r) => (
                  <tr key={r.month}>
                    <td className="px-5 py-3 font-mono font-medium text-[#0F172A]">{r.month}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.count}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                      {formatINR(r.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      <Modal
        open={addOpen}
        title={editing ? 'Edit Staff Tip' : 'Record Staff Tip'}
        onClose={() => setAddOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={submit} className="space-y-4">
          <div className={cn('grid gap-3', isOwner && branches.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
            <Field label="Date" htmlFor="tip-date">
              <input
                id="tip-date"
                type="date"
                required
                value={form.tipDate}
                onChange={(e) => setForm({ ...form, tipDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            {isOwner && branches.length > 1 ? (
              <Field label="Branch" htmlFor="tip-branch">
                <select
                  id="tip-branch"
                  required
                  value={form.branchId}
                  onChange={(e) => {
                    const nextBranch = e.target.value;
                    const firstStaff = staff.find((s) => s.branchId === nextBranch && s.isActive);
                    setForm({ ...form, branchId: nextBranch, staffId: firstStaff?.id ?? '' });
                  }}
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
          <Field label="Staff Member" htmlFor="tip-staff">
            <select
              id="tip-staff"
              required
              value={form.staffId}
              onChange={(e) => setForm({ ...form, staffId: e.target.value })}
              className={inputClass}
            >
              {formBranchStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tip Amount (INR)" htmlFor="tip-amount">
            <input
              id="tip-amount"
              type="number"
              required
              min="1"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className={`${inputClass} font-mono`}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Save Tip'}</Button>
          </div>
        </form>
      </Modal>

      {isOwner ? (
        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="Delete tip record?"
          message="This removes the tip entry permanently and logs the change in Audit History."
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
