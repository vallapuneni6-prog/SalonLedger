import { useCallback, useEffect, useState } from 'react';
import { Copy, Edit3, KeyRound, Plus, Trash2, UserPlus, Wallet } from 'lucide-react';
import type { Branch, MonthlyOpeningBalance, User } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { currentMonthKey, formatINR } from '../lib/format.ts';
import { Button, ConfirmDialog, inputClass, Modal, NoticeBanner, Surface } from './ui.tsx';
import { BranchFormModal, ManagerFormModal, OpeningBalanceModal } from './OwnerModals.tsx';

export function BranchesView({
  branches,
  users,
  onReload,
}: {
  branches: Branch[];
  users: User[];
  onReload: () => Promise<void>;
}) {
  const [branchModal, setBranchModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [managerModal, setManagerModal] = useState(false);
  const [editingManager, setEditingManager] = useState<User | null>(null);
  const [openingBalanceModal, setOpeningBalanceModal] = useState(false);
  const [openingBalanceBranchId, setOpeningBalanceBranchId] = useState<string | null>(null);
  const [openingBalances, setOpeningBalances] = useState<Map<string, MonthlyOpeningBalance>>(new Map());
  const [resetResult, setResetResult] = useState<{ email: string; token: string; expiresAt: string } | null>(null);
  const [regenResult, setRegenResult] = useState<{ fullName: string; username: string; password: string } | null>(null);
  const [deleteBranchTarget, setDeleteBranchTarget] = useState<Branch | null>(null);
  const [deleteManagerTarget, setDeleteManagerTarget] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const monthKey = currentMonthKey();
  const managers = users.filter((u) => u.role === 'MANAGER');

  const loadOpeningBalances = useCallback(async () => {
    try {
      const res = await apiRequest<{ openingBalances: MonthlyOpeningBalance[] }>(
        `/api/opening-balances?monthKey=${encodeURIComponent(monthKey)}`
      );
      setOpeningBalances(new Map(res.openingBalances.map((ob) => [ob.branchId, ob])));
    } catch {
      // Non-fatal readout
    }
  }, [monthKey]);

  useEffect(() => {
    loadOpeningBalances();
  }, [loadOpeningBalances]);

  const handleSaved = async (msg: string) => {
    setError(null);
    setNotice(msg);
    await onReload();
    await loadOpeningBalances();
  };

  const toggleBranchActive = async (branch: Branch) => {
    setError(null);
    try {
      await apiRequest(`/api/branches/${branch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !branch.isActive }),
      });
      await onReload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update branch status.');
    }
  };

  const issueResetToken = async (target: User) => {
    setError(null);
    try {
      const res = await apiRequest<{ resetToken: string; expiresAt: string; email: string }>(
        `/api/users/${target.id}/reset-token`,
        { method: 'POST' }
      );
      setResetResult({ email: res.email, token: res.resetToken, expiresAt: res.expiresAt });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not issue reset token.');
    }
  };

  const regenerateCredentials = async (target: User) => {
    setError(null);
    try {
      const res = await apiRequest<{ username: string; password: string }>(
        `/api/users/${target.id}/regenerate-credentials`,
        { method: 'POST' }
      );
      setRegenResult({ fullName: target.fullName, username: res.username, password: res.password });
      await onReload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate new credentials.');
    }
  };

  const confirmDeleteBranch = async () => {
    if (!deleteBranchTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/branches/${deleteBranchTarget.id}`, { method: 'DELETE' });
      const deletedName = deleteBranchTarget.name;
      setDeleteBranchTarget(null);
      await handleSaved(`Deleted branch "${deletedName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete branch.');
      setDeleteBranchTarget(null);
    }
  };

  const confirmDeleteManager = async () => {
    if (!deleteManagerTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/users/${deleteManagerTarget.id}`, { method: 'DELETE' });
      const deletedName = deleteManagerTarget.fullName;
      setDeleteManagerTarget(null);
      await handleSaved(`Deleted manager "${deletedName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete manager.');
      setDeleteManagerTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#111827]">Branches &amp; Managers</h2>
          <p className="text-xs text-[#6B7280]">
            Add salon branches with targets, then add managers assigned to each branch. Manager targets sync automatically from the branch target.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditingManager(null);
              setManagerModal(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            Add Manager
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingBranch(null);
              setBranchModal(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Branch
          </Button>
        </div>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
      {notice ? <NoticeBanner tone="success">{notice}</NoticeBanner> : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {branches.map((branch) => {
          const mgr =
            users.find((u) => u.id === branch.managerUserId) ??
            managers.find((u) => u.branchIds.includes(branch.id));
          return (
            <Surface key={branch.id} className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[#111827]">{branch.name}</h3>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      {branch.location || branch.city} ·{' '}
                      <span className={branch.isActive ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                        {branch.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] text-[#6B7280]">Branch Target</p>
                    <p className="font-mono text-sm font-semibold text-[#111827] tabular-nums">
                      {formatINR(branch.target ?? 0)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563]">
                  <p>
                    Manager: <span className="font-medium text-[#111827]">{mgr ? mgr.fullName : 'Unassigned'}</span>
                    {mgr?.mobile ? ` · ${mgr.mobile}` : ''}
                  </p>
                  <p>
                    Opening ({monthKey}):{' '}
                    {openingBalances.has(branch.id) ? (
                      <span className="font-mono font-semibold text-[#15803D] tabular-nums">
                        {formatINR(openingBalances.get(branch.id)!.amount)}
                      </span>
                    ) : (
                      <span className="text-[#B45309] font-medium">Not set</span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E5E7EB]">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingBranch(branch);
                    setBranchModal(true);
                  }}
                >
                  Edit Branch
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setOpeningBalanceBranchId(branch.id);
                    setOpeningBalanceModal(true);
                  }}
                >
                  <Wallet className="h-3.5 w-3.5" />
                  Opening Balance
                </Button>
                <Button size="sm" variant="ghost" onClick={() => toggleBranchActive(branch)}>
                  {branch.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-[#B91C1C] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                  onClick={() => setDeleteBranchTarget(branch)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              </div>
            </Surface>
          );
        })}
      </div>

      <Surface className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E7EB]">
          <h3 className="text-sm font-semibold text-[#111827]">Branch Managers</h3>
          <p className="text-xs text-[#6B7280]">
            View manager salary, assigned branch, and synced target.
          </p>
        </div>
        {managers.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#6B7280]">
            No branch manager accounts created yet. Click &ldquo;Add Manager&rdquo; to add one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-medium text-[#6B7280]">
                  <th className="px-5 py-3">Name</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3 text-right">Salary</th>
                  <th className="px-4 py-3 text-right">Target</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {managers.map((m) => {
                  const assignedBranches = m.branchIds
                    .map((id) => branches.find((b) => b.id === id))
                    .filter((b): b is Branch => Boolean(b));
                  const syncedTarget = assignedBranches.reduce((sum, b) => sum + (b.target ?? 0), 0);
                  return (
                    <tr key={m.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-5 py-3">
                        <div className="font-medium text-[#111827] whitespace-nowrap">{m.fullName}</div>
                        <div className="text-xs font-mono text-[#6B7280]">
                          {m.username ? `@${m.username}` : m.email}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-[#4B5563] whitespace-nowrap">
                        {m.mobile || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#374151]">
                        {assignedBranches.map((b) => b.name).join(', ') || 'Unassigned'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#111827] tabular-nums whitespace-nowrap">
                        {formatINR(m.salary ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                        {formatINR(syncedTarget)}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <span className={m.isActive ? 'text-[#15803D] font-medium' : 'text-[#6B7280]'}>
                          {m.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setEditingManager(m);
                              setManagerModal(true);
                            }}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => regenerateCredentials(m)}>
                            <KeyRound className="h-3.5 w-3.5" />
                            New Login
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => issueResetToken(m)}>
                            Reset
                          </Button>
                          <button
                            type="button"
                            onClick={() => setDeleteManagerTarget(m)}
                            className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer"
                            aria-label={`Delete manager ${m.fullName}`}
                            title="Delete manager"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      <BranchFormModal
        open={branchModal}
        editingBranch={editingBranch}
        onClose={() => setBranchModal(false)}
        onSaved={handleSaved}
      />

      <ManagerFormModal
        open={managerModal}
        branches={branches}
        editingManager={editingManager}
        onClose={() => setManagerModal(false)}
        onSaved={handleSaved}
      />

      <OpeningBalanceModal
        open={openingBalanceModal}
        branches={branches}
        defaultBranchId={openingBalanceBranchId}
        onClose={() => setOpeningBalanceModal(false)}
        onSaved={handleSaved}
      />

      {/* Regenerated Credentials Modal */}
      <Modal
        open={Boolean(regenResult)}
        title="New Manager Credentials"
        description="Save or share these credentials now. The password will not be shown again."
        onClose={() => setRegenResult(null)}
        maxWidthClass="max-w-md"
      >
        {regenResult ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-4 space-y-2 text-xs">
              <p className="font-medium text-[#166534]">{regenResult.fullName}</p>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#4B5563]">Username</span>
                <span className="font-mono font-semibold text-[#111827] select-all">
                  {regenResult.username}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#4B5563]">Password</span>
                <span className="font-mono font-semibold text-[#111827] select-all">
                  {regenResult.password}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  navigator.clipboard?.writeText(
                    `Username: ${regenResult.username}\nPassword: ${regenResult.password}`
                  )
                }
              >
                <Copy className="h-4 w-4" />
                Copy
              </Button>
              <Button size="sm" onClick={() => setRegenResult(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Reset Token Modal */}
      <Modal
        open={Boolean(resetResult)}
        title="One-Time Password Reset Token"
        description="Share this token securely with the manager. It expires in 1 hour."
        onClose={() => setResetResult(null)}
        maxWidthClass="max-w-md"
      >
        {resetResult ? (
          <div className="space-y-4">
            <p className="text-xs text-[#4B5563]">Account: {resetResult.email}</p>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={resetResult.token}
                className={`${inputClass} font-mono text-xs bg-[#F8FAFC]`}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigator.clipboard?.writeText(resetResult.token)}
              >
                <Copy className="h-4 w-4" />
                Copy
              </Button>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setResetResult(null)}>Done</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteBranchTarget)}
        title="Delete branch?"
        message={
          deleteBranchTarget
            ? `Permanently delete "${deleteBranchTarget.name}" along with its staff, attendance, expenses, tips, incentives, daily sales, and opening balance records? Assigned managers will be unassigned.`
            : ''
        }
        confirmLabel="Delete Branch"
        destructive
        onConfirm={confirmDeleteBranch}
        onClose={() => setDeleteBranchTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteManagerTarget)}
        title="Delete manager?"
        message={
          deleteManagerTarget
            ? `Permanently delete manager "${deleteManagerTarget.fullName}" and revoke their login access? Their assigned branch will become unassigned.`
            : ''
        }
        confirmLabel="Delete Manager"
        destructive
        onConfirm={confirmDeleteManager}
        onClose={() => setDeleteManagerTarget(null)}
      />
    </div>
  );
}
