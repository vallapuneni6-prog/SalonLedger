import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Plus, Trash2 } from 'lucide-react';
import type {
  Branch,
  IncentiveSetting,
  PackageIncentiveRecord,
  StaffMember,
  User,
} from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { exportRowsToExcel } from '../lib/exports.ts';
import { formatINR, formatShortDate, todayISO } from '../lib/format.ts';
import { Button, ConfirmDialog, EmptyState, Field, inputClass, Modal, NoticeBanner, Surface } from './ui.tsx';

const DEFAULT_INCENTIVE_PCT = 5;

export function IncentivesView({
  user,
  branches,
  staff,
}: {
  user: User;
  branches: Branch[];
  staff: StaffMember[];
  settings?: IncentiveSetting[];
  onSettingsUpdated?: () => Promise<void>;
}) {
  const [rows, setRows] = useState<PackageIncentiveRecord[]>([]);
  const [branchFilter, setBranchFilter] = useState(user.role === 'OWNER' ? 'ALL' : branches[0]?.id ?? '');
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<PackageIncentiveRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PackageIncentiveRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({
    saleDate: todayISO(),
    branchId: branches[0]?.id ?? '',
    staffId: staff.find((s) => s.branchId === branches[0]?.id)?.id ?? '',
    externalRefId: '',
    packageValue: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ incentives: PackageIncentiveRecord[] }>(
        `/api/package-incentives?branchId=${encodeURIComponent(branchFilter || 'ALL')}`
      );
      setRows(res.incentives);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load incentives.');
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

  const effectivePctPreview = editing ? editing.incentivePctSnapshot : DEFAULT_INCENTIVE_PCT;

  const previewIncentive = ((Number(form.packageValue) || 0) * effectivePctPreview) / 100;
  const totalIncentives = useMemo(() => rows.reduce((s, r) => s + r.incentiveAmount, 0), [rows]);

  const openAdd = () => {
    setEditing(null);
    const bId = branches[0]?.id ?? '';
    setForm({
      saleDate: todayISO(),
      branchId: bId,
      staffId: staff.find((s) => s.branchId === bId && s.isActive)?.id ?? '',
      externalRefId: '',
      packageValue: '',
    });
    setAddOpen(true);
  };

  const openEdit = (rec: PackageIncentiveRecord) => {
    setEditing(rec);
    setForm({
      saleDate: rec.saleDate,
      branchId: rec.branchId,
      staffId: rec.staffId,
      externalRefId: rec.externalRefId ?? '',
      packageValue: String(rec.packageValue),
    });
    setAddOpen(true);
  };

  const submitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        branchId: form.branchId,
        staffId: form.staffId,
        saleDate: form.saleDate,
        customerName: editing?.customerName ?? '',
        packageName: editing?.packageName ?? '',
        externalRefId: form.externalRefId.trim() || null,
        packageValue: Number(form.packageValue),
        syncSource: form.externalRefId.trim() ? 'package_system' : 'manual',
      };
      if (editing) {
        await apiRequest(`/api/package-incentives/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/package-incentives', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setAddOpen(false);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save incentive.');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/package-incentives/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete entry.');
    }
  };

  const exportExcel = () => {
    exportRowsToExcel(
      'Package Incentives',
      `SalonLedger_Incentives_${todayISO()}.xlsx`,
      ['Sale Date', 'Branch', 'Staff', 'Invoice No', 'Package Value', 'Rate % (Snapshot)', 'Incentive (INR)'],
      rows.map((r) => [
        r.saleDate,
        branchMap.get(r.branchId)?.name ?? '',
        staffMap.get(r.staffId)?.fullName ?? '',
        r.externalRefId ?? '',
        r.packageValue,
        r.incentivePctSnapshot,
        r.incentiveAmount,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[#111827]">Package Incentives</h2>
          <p className="text-xs text-[#6B7280]">
            Package incentives are automatically calculated at 5% for all staff.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'OWNER' && branches.length > 1 ? (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-medium min-h-[40px]"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
          <Button variant="secondary" size="sm" onClick={exportExcel} disabled={rows.length === 0}>
            <Download className="h-3.5 w-3.5" />
            Export
          </Button>
          <Button size="sm" onClick={openAdd}>
            <Plus className="h-4 w-4" />
            Log Incentive
          </Button>
        </div>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <div className="flex items-center justify-between text-xs text-[#6B7280] px-1">
        <span>
          {rows.length} package sale{rows.length === 1 ? '' : 's'} · Duplicate ref &amp; manual entries blocked
        </span>
        <span className="font-mono font-semibold text-[#111827] tabular-nums">
          Total Incentives: {formatINR(totalIncentives, true)}
        </span>
      </div>

      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#6B7280]">Loading incentives…</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No package incentives recorded"
            description="Record package sales manually or supply an external package system reference ID to prevent double entry."
            actionLabel="Log First Incentive"
            onAction={openAdd}
          />
        ) : (
          <>
            <div className="lg:hidden divide-y divide-[#E5E7EB]">
              {rows.map((r) => (
                <div key={r.id} className="px-4 py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-[#111827] truncate">
                        {staffMap.get(r.staffId)?.fullName ?? 'Staff'}
                      </p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-[#15803D] whitespace-nowrap">
                        {formatINR(r.incentiveAmount, true)}
                      </p>
                    </div>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      <span className="font-mono">{formatShortDate(r.saleDate)}</span>
                      {r.externalRefId ? ` · Inv ${r.externalRefId}` : ''}
                      {user.role === 'OWNER' ? ` · ${branchMap.get(r.branchId)?.name ?? 'Branch'}` : ''}
                    </p>
                    <p className="text-[11px] font-mono text-[#4B5563] mt-1">
                      Pkg {formatINR(r.packageValue)} · {r.incentivePctSnapshot}%
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openEdit(r)}
                      className="p-2 rounded-lg border border-[#E5E7EB] text-[#4B5563] hover:bg-[#F3F4F6] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                      aria-label="Edit incentive"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    {user.role === 'OWNER' ? (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(r)}
                        className="p-2 rounded-lg border border-[#E5E7EB] text-[#6B7280] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                        aria-label="Delete incentive"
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
                  <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-medium text-[#6B7280]">
                    <th className="px-4 py-3">Date</th>
                    {user.role === 'OWNER' ? <th className="px-4 py-3">Branch</th> : null}
                    <th className="px-4 py-3">Staff</th>
                    <th className="px-4 py-3">Invoice No</th>
                    <th className="px-4 py-3 text-right">Pkg Value</th>
                    <th className="px-4 py-3 text-right">Rate</th>
                    <th className="px-4 py-3 text-right">Incentive</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3 font-mono text-xs text-[#374151] whitespace-nowrap">
                        {formatShortDate(r.saleDate)}
                      </td>
                      {user.role === 'OWNER' ? (
                        <td className="px-4 py-3 text-xs text-[#374151] whitespace-nowrap">
                          {branchMap.get(r.branchId)?.name ?? 'Branch'}
                        </td>
                      ) : null}
                      <td className="px-4 py-3 font-medium text-[#111827] whitespace-nowrap">
                        {staffMap.get(r.staffId)?.fullName ?? 'Staff'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#374151] whitespace-nowrap">
                        {r.externalRefId || '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#374151] whitespace-nowrap">
                        {formatINR(r.packageValue)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                        {r.incentivePctSnapshot}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#15803D] whitespace-nowrap">
                        {formatINR(r.incentiveAmount, true)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="p-1.5 text-[#4B5563] hover:text-[#111827] cursor-pointer"
                          aria-label="Edit incentive"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {user.role === 'OWNER' ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] cursor-pointer"
                            aria-label="Delete incentive"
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
        )}
      </Surface>

      {/* Log / Edit Package Incentive Modal */}
      <Modal
        open={addOpen}
        title={editing ? 'Edit Package Incentive' : 'Log Package Incentive'}
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={submitEntry} className="space-y-4">
          <div className={user.role === 'OWNER' && branches.length > 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-4' : 'grid grid-cols-1 gap-4'}>
            <Field label="Package Sale Date" htmlFor="inc-date">
              <input
                id="inc-date"
                type="date"
                required
                value={form.saleDate}
                onChange={(e) => setForm({ ...form, saleDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            {user.role === 'OWNER' && branches.length > 1 ? (
              <Field label="Branch" htmlFor="inc-branch">
                <select
                  id="inc-branch"
                  required
                  value={form.branchId}
                  onChange={(e) => {
                    const next = e.target.value;
                    const first = staff.find((s) => s.branchId === next && s.isActive);
                    setForm({ ...form, branchId: next, staffId: first?.id ?? '' });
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
          <Field label="Staff Member" htmlFor="inc-staff">
            <select
              id="inc-staff"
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Package Value (INR)" htmlFor="inc-val">
              <input
                id="inc-val"
                type="number"
                required
                min="1"
                step="0.01"
                value={form.packageValue}
                onChange={(e) => setForm({ ...form, packageValue: e.target.value })}
                className={`${inputClass} font-mono`}
              />
            </Field>
            <Field
              label="Invoice No"
              htmlFor="inc-ref"
              hint="Prevents duplicate entries"
            >
              <input
                id="inc-ref"
                type="text"
                value={form.externalRefId}
                onChange={(e) => setForm({ ...form, externalRefId: e.target.value })}
                placeholder="e.g. INV-2026-1045"
                className={`${inputClass} font-mono`}
              />
            </Field>
          </div>

          <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 flex items-center justify-between text-xs">
            <span className="text-[#166534]">
              Locked Snapshot Calculation ({effectivePctPreview}% of {formatINR(Number(form.packageValue) || 0)})
            </span>
            <span className="font-mono text-sm font-semibold text-[#15803D] tabular-nums">
              {formatINR(previewIncentive, true)}
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Save Incentive'}</Button>
          </div>
        </form>
      </Modal>

      {user.role === 'OWNER' ? (
        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="Delete package incentive?"
          message="This removes the entry permanently and logs the deletion in Audit History."
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
