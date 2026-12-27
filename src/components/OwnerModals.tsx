import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import type { Branch, MonthlyOpeningBalance, User } from '../types.ts';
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

function suggestUsername(fullName: string, mobile: string): string {
  const slug =
    fullName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 20);
  if (!slug) return '';
  const digits = mobile.replace(/\D/g, '').slice(-4);
  return `${slug}${digits ? `.${digits}` : ''}`;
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
  const [mobile, setMobile] = useState('');
  const [salary, setSalary] = useState('');
  const [branchId, setBranchId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [generateCreds, setGenerateCreds] = useState(true);
  const [username, setUsername] = useState('');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [customPassword, setCustomPassword] = useState('');
  const [createdCreds, setCreatedCreds] = useState<{
    fullName: string;
    username: string;
    password: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeBranches = branches.filter((b) => b.isActive || b.id === branchId);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCreatedCreds(null);
    setCopied(false);
    setUsernameTouched(false);
    setCustomPassword('');
    if (editingManager) {
      setFullName(editingManager.fullName);
      setMobile(editingManager.mobile ?? '');
      setSalary(editingManager.salary !== undefined ? String(editingManager.salary) : '');
      setBranchId(editingManager.branchIds[0] ?? branches[0]?.id ?? '');
      setUsername(editingManager.username ?? '');
      setGenerateCreds(false);
      setIsActive(editingManager.isActive);
    } else {
      setFullName('');
      setMobile('');
      setSalary('');
      const firstActive = branches.find((b) => b.isActive) ?? branches[0];
      setBranchId(firstActive?.id ?? '');
      setUsername('');
      setGenerateCreds(true);
      setIsActive(true);
    }
  }, [open, editingManager, branches]);

  useEffect(() => {
    if (!editingManager && generateCreds && !usernameTouched) {
      setUsername(suggestUsername(fullName, mobile));
    }
  }, [fullName, mobile, editingManager, generateCreds, usernameTouched]);

  const selectedBranch = branches.find((b) => b.id === branchId) ?? null;
  const branchTarget = selectedBranch ? selectedBranch.target ?? 0 : 0;

  const handleCopyCreds = async () => {
    if (!createdCreds) return;
    const text = `Manager: ${createdCreds.fullName}\nUsername: ${createdCreds.username}\nPassword: ${createdCreds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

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
            username: username.trim() || undefined,
            mobile: mobile.trim(),
            salary: numericSalary,
            branchIds: [branchId],
            isActive,
          }),
        });
        await onSaved(
          `Updated manager ${fullName.trim()} — ${selectedBranch?.name ?? 'Branch'} (Target: ${formatINR(branchTarget)}).`
        );
        onClose();
      } else {
        const res = await apiRequest<{
          user: User;
          generatedCredentials?: { username: string; password: string };
        }>('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName.trim(),
            username: username.trim() || undefined,
            password: customPassword.trim() || undefined,
            generateCredentials: generateCreds,
            mobile: mobile.trim(),
            salary: numericSalary,
            role: 'MANAGER',
            branchIds: [branchId],
          }),
        });
        await onSaved(
          `Added manager ${fullName.trim()} — ${selectedBranch?.name ?? 'Branch'} (Target: ${formatINR(branchTarget)}).`
        );
        if (res.generatedCredentials) {
          setCreatedCreds({
            fullName: fullName.trim(),
            username: res.generatedCredentials.username,
            password: res.generatedCredentials.password,
          });
        } else {
          onClose();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save manager.');
    } finally {
      setSaving(false);
    }
  };

  if (createdCreds) {
    return (
      <Modal
        open={open}
        title="Manager Login Credentials"
        description="Save or share these credentials now. For security, the password will not be shown again."
        onClose={onClose}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[#166534]">
              <KeyRound className="h-4 w-4" />
              <span>Account created for {createdCreds.fullName}</span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#4B5563]">Username</span>
                <span className="font-mono font-semibold text-[#111827] select-all">
                  {createdCreds.username}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#4B5563]">Password</span>
                <span className="font-mono font-semibold text-[#111827] select-all">
                  {createdCreds.password}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <Button variant="secondary" size="sm" onClick={handleCopyCreds}>
              {copied ? <Check className="h-4 w-4 text-[#15803D]" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy Credentials'}
            </Button>
            <Button size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      title={editingManager ? `Edit Manager — ${editingManager.fullName}` : 'Add Manager'}
      description="Assign a manager to a branch. Target automatically matches the selected branch target."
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
            className={`${inputClass} font-mono bg-[#F8FAFC] text-[#374151] cursor-not-allowed`}
          />
        </Field>

        {!editingManager ? (
          <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 space-y-3">
            <label className="flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
              <input
                type="checkbox"
                checked={generateCreds}
                onChange={(e) => setGenerateCreds(e.target.checked)}
              />
              Generate username &amp; password for this manager
            </label>
            {generateCreds ? (
              <div className="space-y-3">
                <Field label="Username" htmlFor="om-mgr-username">
                  <input
                    id="om-mgr-username"
                    type="text"
                    required
                    minLength={3}
                    value={username}
                    onChange={(e) => {
                      setUsernameTouched(true);
                      setUsername(e.target.value);
                    }}
                    placeholder="e.g. rahul.sharma.2345"
                    className={`${inputClass} font-mono`}
                  />
                </Field>
                <Field
                  label="Password (optional)"
                  htmlFor="om-mgr-password"
                  hint="Leave blank to auto-generate a secure password, or enter at least 8 characters."
                >
                  <input
                    id="om-mgr-password"
                    type="text"
                    minLength={8}
                    value={customPassword}
                    onChange={(e) => setCustomPassword(e.target.value)}
                    placeholder="Auto-generated on save"
                    className={`${inputClass} font-mono`}
                  />
                </Field>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <Field label="Username" htmlFor="om-mgr-edit-username">
              <input
                id="om-mgr-edit-username"
                type="text"
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </Field>
            <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Active manager account
            </label>
          </>
        )}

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
