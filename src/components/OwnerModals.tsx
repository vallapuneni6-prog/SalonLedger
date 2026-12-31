import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { Branch, MonthlyOpeningBalance, User } from '../types.ts';
import {
  createManagerAuthAccount,
  isSyntheticManagerEmail,
  isValidManagerUsername,
  managerUsernameToAuthEmail,
  normalizeManagerUsername,
} from '../firebase.ts';
import { apiRequest } from '../lib/api.ts';
import { currentMonthKey, formatINR } from '../lib/format.ts';
import { Button, Field, inputClass, Modal, NoticeBanner } from './ui.tsx';

export function BranchFormModal({
  open,
  editingBranch,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingBranch: Branch | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingBranch) {
      setName(editingBranch.name);
      setLocation(editingBranch.location || editingBranch.city || '');
      setTarget(String(editingBranch.target ?? 0));
    } else {
      setName('');
      setLocation('');
      setTarget('');
    }
  }, [open, editingBranch]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const numericTarget = Number(target || 0);
      if (Number.isNaN(numericTarget) || numericTarget < 0) {
        setError('Please enter a valid branch target amount.');
        setSaving(false);
        return;
      }
      const payload = {
        name: name.trim(),
        location: location.trim(),
        target: numericTarget,
      };
      if (editingBranch) {
        await apiRequest(`/api/branches/${editingBranch.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        await onSaved(`Updated branch ${payload.name} (Target: ${formatINR(payload.target)}).`);
      } else {
        await apiRequest('/api/branches', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await onSaved(`Added branch ${payload.name} at ${payload.location} (Target: ${formatINR(payload.target)}).`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save branch.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={editingBranch ? 'Edit Branch' : 'Add Branch'}
      description="Set the salon branch name, location, and target."
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
        <Field label="Branch Name" htmlFor="om-br-name">
          <input
            id="om-br-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Jayanagar Studio"
            className={inputClass}
          />
        </Field>
        <Field label="Location" htmlFor="om-br-location">
          <input
            id="om-br-location"
            type="text"
            required
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g. 4th Block, Jayanagar, Bengaluru"
            className={inputClass}
          />
        </Field>
        <Field label="Branch Target (INR)" htmlFor="om-br-target">
          <input
            id="om-br-target"
            type="number"
            min="0"
            step="1"
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="e.g. 500000"
            className={`${inputClass} font-mono`}
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : editingBranch ? 'Save Changes' : 'Add Branch'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ManagerFormModal({
  open,
  branches,
  editingManager,
  onClose,
  onSaved,
}: {
  open: boolean;
  branches: Branch[];
  editingManager: User | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mobile, setMobile] = useState('');
  const [salary, setSalary] = useState('');
  const [branchId, setBranchId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeBranches = branches.filter((b) => b.isActive || b.id === branchId);
  const editingUsesSyntheticEmail = Boolean(
    editingManager && isSyntheticManagerEmail(editingManager.email)
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    setShowPassword(false);
    if (editingManager) {
      setFullName(editingManager.fullName);
      setUsername(editingManager.username ?? '');
      setEmail(isSyntheticManagerEmail(editingManager.email) ? '' : editingManager.email);
      setMobile(editingManager.mobile ?? '');
      setSalary(editingManager.salary !== undefined ? String(editingManager.salary) : '');
      setBranchId(editingManager.branchIds[0] ?? branches[0]?.id ?? '');
      setIsActive(editingManager.isActive);
    } else {
      setFullName('');
      setUsername('');
      setEmail('');
      setMobile('');
      setSalary('');
      const firstActive = branches.find((b) => b.isActive) ?? branches[0];
      setBranchId(firstActive?.id ?? '');
      setIsActive(true);
    }
  }, [open, editingManager, branches]);

  const selectedBranch = branches.find((b) => b.id === branchId) ?? null;
  const branchTarget = selectedBranch ? selectedBranch.target ?? 0 : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (!branchId) {
        setError('Please add a branch first and select one for this manager.');
        setSaving(false);
        return;
      }
      const optionalEmail = email.trim().toLowerCase();
      if (optionalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(optionalEmail)) {
        setError('Please enter a valid optional email address, or leave it blank.');
        setSaving(false);
        return;
      }
      const numericSalary = Number(salary || 0);
      if (Number.isNaN(numericSalary) || numericSalary < 0) {
        setError('Please enter a valid salary amount.');
        setSaving(false);
        return;
      }
      if (editingManager) {
        await apiRequest(`/api/users/${editingManager.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: fullName.trim(),
            email: optionalEmail || undefined,
            mobile: mobile.trim(),
            salary: numericSalary,
            branchIds: [branchId],
            isActive,
          }),
        });
        await onSaved(
          `Updated manager ${fullName.trim()} (${editingManager.username || optionalEmail || editingManager.email}) — ${selectedBranch?.name ?? 'Branch'}.`
        );
        onClose();
      } else {
        const cleanUsername = normalizeManagerUsername(username);
        if (!isValidManagerUsername(cleanUsername)) {
          setError('Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.');
          setSaving(false);
          return;
        }
        if (password.length < 6) {
          setError('Please set a login password of at least 6 characters for this manager.');
          setSaving(false);
          return;
        }
        const authEmail = managerUsernameToAuthEmail(cleanUsername);
        const authStatus = await createManagerAuthAccount(authEmail, password);
        await apiRequest<{ user: User }>('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName.trim(),
            username: cleanUsername,
            contactEmail: optionalEmail,
            mobile: mobile.trim(),
            salary: numericSalary,
            role: 'MANAGER',
            branchIds: [branchId],
          }),
        });
        await onSaved(
          authStatus === 'already-exists'
            ? `Added manager ${fullName.trim()} (Username: ${cleanUsername}). Login already existed with that username.`
            : `Added manager ${fullName.trim()} — Username: ${cleanUsername}. Share the username, password, and Manager Login link (#manager).`
        );
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save manager.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={editingManager ? `Edit Manager — ${editingManager.fullName}` : 'Add Manager'}
      description="Create an individual username & password login for the branch manager. Email is optional."
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
        {branches.length === 0 ? (
          <NoticeBanner tone="warn">
            No branches available yet. Please add a branch first before adding a manager.
          </NoticeBanner>
        ) : null}
        <Field label="Name" htmlFor="om-mgr-name">
          <input
            id="om-mgr-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Rahul Sharma"
            className={inputClass}
          />
        </Field>
        {!editingManager ? (
          <>
            <Field
              label="Username"
              htmlFor="om-mgr-username"
              hint="3–32 chars (letters, numbers, . _ -). Used on the Manager Login screen."
            >
              <input
                id="om-mgr-username"
                type="text"
                required
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. madinaguda"
                className={`${inputClass} font-mono`}
              />
            </Field>
            <Field
              label="Login Password"
              htmlFor="om-mgr-password"
              hint="Minimum 6 characters. Share this securely with the manager."
            >
              <div className="relative">
                <input
                  id="om-mgr-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Set initial password"
                  className={`${inputClass} pr-10 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
          </>
        ) : (
          <Field
            label="Login Username"
            htmlFor="om-mgr-username-ro"
            hint="Login ID is fixed for this account. To change it, delete and re-add the manager."
          >
            <input
              id="om-mgr-username-ro"
              type="text"
              readOnly
              value={editingUsesSyntheticEmail ? (editingManager.username || editingManager.email) : editingManager.email}
              className={`${inputClass} font-mono bg-[#FBF9F2] text-[#334155] cursor-not-allowed`}
            />
          </Field>
        )}
        <Field
          label="Email (optional)"
          htmlFor="om-mgr-email"
          hint={
            editingManager && !editingUsesSyntheticEmail
              ? 'Used as login email for this legacy account.'
              : 'Optional contact email — not required for manager sign-in.'
          }
        >
          <input
            id="om-mgr-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Optional (e.g. rahul@salon.com)"
            className={`${inputClass} font-mono`}
            disabled={Boolean(editingManager && !editingUsesSyntheticEmail)}
          />
        </Field>
        {editingManager && !editingUsesSyntheticEmail ? (
          <p className="rounded-lg bg-[#FBF9F2] border border-[#E6E2D6] px-3 py-2 text-[11px] text-[#475569]">
            To change this manager&rsquo;s password, click <strong>Reset Password</strong> next to their name in the Branch Managers table.
          </p>
        ) : null}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Mobile" htmlFor="om-mgr-mobile">
            <input
              id="om-mgr-mobile"
              type="tel"
              required
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="e.g. +91 98450 12345"
              className={`${inputClass} font-mono`}
            />
          </Field>
          <Field label="Salary (INR)" htmlFor="om-mgr-salary">
            <input
              id="om-mgr-salary"
              type="number"
              min="0"
              step="1"
              required
              value={salary}
              onChange={(e) => setSalary(e.target.value)}
              placeholder="e.g. 50000"
              className={`${inputClass} font-mono`}
            />
          </Field>
        </div>
        <Field label="Branch" htmlFor="om-mgr-branch">
          <select
            id="om-mgr-branch"
            required
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className={inputClass}
            disabled={activeBranches.length === 0}
          >
            {activeBranches.length === 0 ? (
              <option value="">No branches added yet</option>
            ) : (
              activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} — {b.location || b.city}
                </option>
              ))
            )}
          </select>
        </Field>
        <Field
          label="Target (from Branch Target)"
          htmlFor="om-mgr-target"
          hint={
            selectedBranch
              ? `Synced automatically from ${selectedBranch.name}.`
              : 'Select a branch to load its target.'
          }
        >
          <input
            id="om-mgr-target"
            type="text"
            readOnly
            value={selectedBranch ? formatINR(branchTarget) : '—'}
            className={`${inputClass} font-mono bg-[#FBF9F2] text-[#334155] cursor-not-allowed`}
          />
        </Field>

        {editingManager ? (
          <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            Active manager login access
          </label>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !branchId}>
            {saving ? 'Saving...' : editingManager ? 'Save Changes' : 'Add Manager'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function OpeningBalanceModal({
  open,
  branches,
  defaultBranchId,
  onClose,
  onSaved,
}: {
  open: boolean;
  branches: Branch[];
  defaultBranchId?: string | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [branchId, setBranchId] = useState('');
  const [monthKey, setMonthKey] = useState(currentMonthKey());
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [existingAmount, setExistingAmount] = useState<number | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const initialBranch = defaultBranchId || branches.find((b) => b.isActive)?.id || branches[0]?.id || '';
    setBranchId(initialBranch);
    setMonthKey(currentMonthKey());
  }, [open, defaultBranchId, branches]);

  useEffect(() => {
    if (!open || !branchId || !/^\d{4}-\d{2}$/.test(monthKey)) return;
    let active = true;
    setLoadingExisting(true);
    apiRequest<{ openingBalances: MonthlyOpeningBalance[] }>(
      `/api/opening-balances?branchId=${encodeURIComponent(branchId)}&monthKey=${encodeURIComponent(monthKey)}`
    )
      .then((res) => {
        if (!active) return;
        const found = res.openingBalances[0];
        if (found) {
          setExistingAmount(found.amount);
          setAmount(String(found.amount));
          setRemarks(found.remarks);
        } else {
          setExistingAmount(null);
          setAmount('');
          setRemarks('');
        }
      })
      .catch(() => {
        if (!active) return;
        setExistingAmount(null);
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });
    return () => {
      active = false;
    };
  }, [open, branchId, monthKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const numericAmount = Number(amount);
    if (!branchId) {
      setError('Please select a branch.');
      return;
    }
    if (amount === '' || !Number.isFinite(numericAmount) || numericAmount < 0) {
      setError('Please enter a valid opening cash balance.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/opening-balances', {
        method: 'PUT',
        body: JSON.stringify({
          branchId,
          monthKey,
          amount: numericAmount,
          remarks: remarks.trim(),
        }),
      });
      const branchName = branches.find((b) => b.id === branchId)?.name ?? 'Branch';
      await onSaved(`Set opening cash balance for ${branchName} (${monthKey}): ${formatINR(numericAmount)}.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save opening balance.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Monthly Opening Cash Balance"
      description="Set the 1st-of-month opening cash balance. This becomes yesterday's balance after expenses on the 1st and rolls forward daily till month end."
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
        {branches.length === 0 ? (
          <NoticeBanner tone="warn">Add a branch first before setting an opening balance.</NoticeBanner>
        ) : null}
        <Field label="Branch" htmlFor="om-ob-branch">
          <select
            id="om-ob-branch"
            required
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className={inputClass}
            disabled={branches.length === 0}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Month" htmlFor="om-ob-month">
          <input
            id="om-ob-month"
            type="month"
            required
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            className={`${inputClass} font-mono`}
          />
        </Field>
        <Field
          label="Opening Cash Balance (INR)"
          htmlFor="om-ob-amount"
          hint={
            loadingExisting
              ? 'Checking current value…'
              : existingAmount !== null
                ? `Currently saved for ${monthKey}: ${formatINR(existingAmount)}`
                : `Not set yet for ${monthKey}.`
          }
        >
          <input
            id="om-ob-amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            required
            placeholder="e.g. 25000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`${inputClass} font-mono tabular-nums`}
          />
        </Field>
        <Field label="Remarks (optional)" htmlFor="om-ob-remarks">
          <input
            id="om-ob-remarks"
            type="text"
            maxLength={240}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="e.g. Cash handed over on 1st morning"
            className={inputClass}
          />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !branchId}>
            {saving ? 'Saving…' : existingAmount !== null ? 'Update Balance' : 'Save Balance'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
