import React, { useMemo, useState } from 'react';
import { Edit3, Plus } from 'lucide-react';
import type { Branch, StaffMember, User } from '../types.ts';
import { STAFF_ROLE_TITLES } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { formatINR, formatShortDate, todayISO } from '../lib/format.ts';
import { Button, Field, inputClass, Modal, NoticeBanner, Surface } from './ui.tsx';

export function StaffView({
  user,
  branches,
  staff,
  onReload,
}: {
  user: User;
  branches: Branch[];
  staff: StaffMember[];
  onReload: () => Promise<void>;
}) {
  const [branchFilter, setBranchFilter] = useState(user.role === 'OWNER' ? 'ALL' : branches[0]?.id ?? '');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    branchId: branches[0]?.id ?? '',
    fullName: '',
    roleTitle: '',
    phone: '',
    joiningDate: todayISO(),
    monthlySalary: '',
    isActive: true,
  });

  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const visibleStaff = useMemo(
    () =>
      staff.filter((s) => branchFilter === 'ALL' || !branchFilter || s.branchId === branchFilter),
    [staff, branchFilter]
  );

  const openAdd = () => {
    setEditing(null);
    setForm({
      branchId: branches[0]?.id ?? '',
      fullName: '',
      roleTitle: '',
      phone: '',
      joiningDate: todayISO(),
      monthlySalary: '',
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (member: StaffMember) => {
    setEditing(member);
    setForm({
      branchId: member.branchId,
      fullName: member.fullName,
      roleTitle: member.roleTitle,
      phone: member.phone,
      joiningDate: member.joiningDate,
      monthlySalary: String(member.monthlySalary),
      isActive: member.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload = {
        ...form,
        email: '',
        monthlySalary: Number(form.monthlySalary),
      };
      if (editing) {
        await apiRequest(`/api/staff/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/staff', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await onReload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save staff member.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">Staff Directory</h2>
          <p className="text-xs text-[#64748B]">
            {visibleStaff.filter((s) => s.isActive).length} active · {visibleStaff.filter((s) => !s.isActive).length} inactive
            {user.role === 'MANAGER' ? ' · Assigned branch' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {user.role === 'OWNER' && branches.length > 1 ? (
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
          <Button size="sm" onClick={openAdd} disabled={branches.length === 0}>
            <Plus className="h-4 w-4" />
            Add Staff
          </Button>
        </div>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E6E2D6] bg-[#FBF9F2] text-xs font-medium text-[#64748B]">
                <th className="px-5 py-3">Staff Member</th>
                {user.role === 'OWNER' ? <th className="px-4 py-3">Branch</th> : null}
                <th className="px-4 py-3">Joined</th>
                <th className="px-4 py-3 text-right">Monthly Salary</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2D6]">
              {visibleStaff.map((s) => (
                <tr key={s.id} className="hover:bg-[#FBF9F2]">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[#0F172A]">{s.fullName}</span>
                      {s.userId ? (
                        <span className="rounded bg-[#EAF0F2] border border-[#BFD0D5] px-1.5 py-0.5 text-[10px] font-medium text-[#32545E] whitespace-nowrap">
                          Branch Manager
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs text-[#64748B]">
                      {s.roleTitle}{s.phone ? ` · ${s.phone}` : ''}
                    </div>
                  </td>
                  {user.role === 'OWNER' ? (
                    <td className="px-4 py-3 text-xs text-[#334155] whitespace-nowrap">
                      {branchMap.get(s.branchId)?.name ?? 'Branch'}
                    </td>
                  ) : null}
                  <td className="px-4 py-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                    {formatShortDate(s.joiningDate)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0F172A] whitespace-nowrap">
                    {formatINR(s.monthlySalary)}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    <span className={s.isActive ? 'text-[#32545E] font-medium' : 'text-[#64748B]'}>
                      {s.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      className="p-1.5 text-[#475569] hover:text-[#0F172A] cursor-pointer"
                      aria-label={`Edit ${s.fullName}`}
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {visibleStaff.length === 0 ? (
                <tr>
                  <td colSpan={user.role === 'OWNER' ? 6 : 5} className="px-5 py-10 text-center text-xs text-[#64748B]">
                    No staff members in this branch yet. Click &ldquo;Add Staff&rdquo; to add the first team member.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Surface>

      <Modal
        open={modalOpen}
        title={editing ? `Edit Staff — ${editing.fullName}` : 'Add Staff Member'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full Name" htmlFor="st-name">
              <input
                id="st-name"
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Role / Title" htmlFor="st-role">
              <select
                id="st-role"
                required
                value={form.roleTitle}
                onChange={(e) => setForm({ ...form, roleTitle: e.target.value })}
                className={inputClass}
              >
                <option value="">Select role</option>
                {STAFF_ROLE_TITLES.map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
                {editing && editing.roleTitle && !STAFF_ROLE_TITLES.includes(editing.roleTitle as (typeof STAFF_ROLE_TITLES)[number]) ? (
                  <option value={editing.roleTitle}>{editing.roleTitle}</option>
                ) : null}
              </select>
            </Field>
          </div>
          <div className={user.role === 'OWNER' && branches.length > 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-4' : 'grid grid-cols-1 gap-4'}>
            {user.role === 'OWNER' && branches.length > 1 ? (
              <Field label="Branch" htmlFor="st-branch">
                <select
                  id="st-branch"
                  required
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}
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
            <Field label="Joining Date" htmlFor="st-join">
              <input
                id="st-join"
                type="date"
                required
                value={form.joiningDate}
                onChange={(e) => setForm({ ...form, joiningDate: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Phone" htmlFor="st-phone">
            <input
              id="st-phone"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="e.g. +91 98450 12345"
              className={inputClass}
            />
          </Field>
          <Field label="Monthly Salary (INR)" htmlFor="st-sal">
            <input
              id="st-sal"
              type="number"
              required
              min="0"
              step="100"
              value={form.monthlySalary}
              onChange={(e) => setForm({ ...form, monthlySalary: e.target.value })}
              className={`${inputClass} font-mono`}
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            Active staff member (shows in daily attendance)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Add Staff'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
