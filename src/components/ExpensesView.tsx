import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Plus, Search, ShieldCheck, Trash2, Wallet } from 'lucide-react';
import type { Branch, CashBalanceSummary, ExpenseCategory, ExpenseRecord, PaymentMode, PnLGroup, User, UserRole } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { exportRowsToExcel } from '../lib/exports.ts';
import { formatINR, formatShortDate, todayISO } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { Button, ConfirmDialog, EmptyState, Field, inputClass, Modal, NoticeBanner, Surface } from './ui.tsx';

export function ExpensesView({
  user,
  branches,
  categories,
  onCategoriesUpdated,
}: {
  user: User;
  branches: Branch[];
  categories: ExpenseCategory[];
  onCategoriesUpdated: () => Promise<void>;
}) {
  const isOwner = user.role === 'OWNER';
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [branchFilter, setBranchFilter] = useState(isOwner ? 'ALL' : branches[0]?.id ?? '');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [roleScopeFilter, setRoleScopeFilter] = useState<'ALL' | 'OWNER' | 'MANAGER'>('ALL');
  const [balanceDate, setBalanceDate] = useState(todayISO());
  const [cashBalance, setCashBalance] = useState<CashBalanceSummary | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [catOpen, setCatOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [savingAccessId, setSavingAccessId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);

  const [form, setForm] = useState({
    expenseDate: todayISO(),
    branchId: branches[0]?.id ?? '',
    categoryId: categories[0]?.id ?? '',
    description: '',
    amount: '',
    paymentMode: 'UPI' as PaymentMode,
    billAttachmentName: '',
  });

  const [catForm, setCatForm] = useState({
    name: '',
    pnlGroup: 'Other Expenses' as PnLGroup,
    isOperatingExpense: true,
    allowedRole: 'OWNER' as UserRole,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        branchId: branchFilter || 'ALL',
        categoryId: categoryFilter,
      }).toString();
      const res = await apiRequest<{ expenses: ExpenseRecord[] }>(`/api/expenses?${qs}`);
      setExpenses(res.expenses);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load expenses.');
    } finally {
      setLoading(false);
    }
  }, [branchFilter, categoryFilter]);

  const activeBalanceBranchId =
    branchFilter && branchFilter !== 'ALL' ? branchFilter : branches[0]?.id ?? '';

  const loadCashBalance = useCallback(async () => {
    if (!activeBalanceBranchId) return;
    setBalanceLoading(true);
    try {
      const qs = new URLSearchParams({
        branchId: activeBalanceBranchId,
        date: balanceDate,
      }).toString();
      const res = await apiRequest<CashBalanceSummary>(`/api/cash-balance?${qs}`);
      setCashBalance(res);
    } catch {
      setCashBalance(null);
    } finally {
      setBalanceLoading(false);
    }
  }, [activeBalanceBranchId, balanceDate]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadCashBalance();
  }, [loadCashBalance]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const ownerCategories = useMemo(
    () => categories.filter((c) => c.allowedRole === 'OWNER'),
    [categories]
  );
  const managerCategories = useMemo(
    () => categories.filter((c) => c.allowedRole === 'MANAGER'),
    [categories]
  );
  const selectableCategories = isOwner ? categories : managerCategories;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter((e) => {
      const cat = catMap.get(e.categoryId);
      if (isOwner && roleScopeFilter !== 'ALL' && cat?.allowedRole !== roleScopeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        e.description.toLowerCase().includes(q) ||
        (cat?.name.toLowerCase().includes(q) ?? false) ||
        e.paymentMode.toLowerCase().includes(q)
      );
    });
  }, [expenses, query, catMap, isOwner, roleScopeFilter]);

  const totalShown = useMemo(
    () => filtered.reduce((acc, e) => acc + e.amount, 0),
    [filtered]
  );

  const openAdd = () => {
    setEditing(null);
    const defaultCat = isOwner
      ? (roleScopeFilter === 'MANAGER' ? managerCategories[0] : ownerCategories[0]) ?? categories[0]
      : managerCategories[0];
    setForm({
      expenseDate: todayISO(),
      branchId: branchFilter !== 'ALL' && branchFilter ? branchFilter : branches[0]?.id ?? '',
      categoryId: defaultCat?.id ?? '',
      description: '',
      amount: '',
      paymentMode: isOwner ? 'Bank' : 'Cash',
      billAttachmentName: '',
    });
    setAddOpen(true);
  };

  const openEdit = (exp: ExpenseRecord) => {
    setEditing(exp);
    setForm({
      expenseDate: exp.expenseDate,
      branchId: exp.branchId,
      categoryId: exp.categoryId,
      description: exp.description,
      amount: String(exp.amount),
      paymentMode: exp.paymentMode,
      billAttachmentName: exp.billAttachmentName ?? '',
    });
    setAddOpen(true);
  };

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload = {
        ...form,
        amount: Number(form.amount),
        billAttachmentName: form.billAttachmentName.trim() || null,
      };
      if (editing) {
        await apiRequest(`/api/expenses/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setAddOpen(false);
      setEditing(null);
      await Promise.all([load(), loadCashBalance()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save expense.');
    }
  };

  const submitCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/expense-categories', {
        method: 'POST',
        body: JSON.stringify(catForm),
      });
      setCatOpen(false);
      setCatForm({ name: '', pnlGroup: 'Other Expenses', isOperatingExpense: true, allowedRole: 'OWNER' });
      await onCategoriesUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add category.');
    }
  };

  const toggleCategoryRole = async (cat: ExpenseCategory) => {
    setSavingAccessId(cat.id);
    setError(null);
    try {
      const nextRole: UserRole = cat.allowedRole === 'OWNER' ? 'MANAGER' : 'OWNER';
      await apiRequest(`/api/expense-categories/${cat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ allowedRole: nextRole }),
      });
      await onCategoriesUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update category access.');
    } finally {
      setSavingAccessId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/expenses/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await Promise.all([load(), loadCashBalance()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete expense.');
    }
  };

  const exportExcel = () => {
    exportRowsToExcel(
      'Expenses',
      `SalonLedger_Expenses_${todayISO()}.xlsx`,
      ['Date', 'Branch', 'Category', 'Description', 'Payment Mode', 'Operating Exp', 'Amount (INR)', 'Bill Ref'],
      filtered.map((e) => {
        const cat = catMap.get(e.categoryId);
        return [
          e.expenseDate,
          branchMap.get(e.branchId)?.name ?? '',
          cat?.name ?? '',
          e.description,
          e.paymentMode,
          cat?.isOperatingExpense ? 'Yes' : 'No (Separate)',
          e.amount,
          e.billAttachmentName ?? '',
        ];
      })
    );
  };

  const monthLabel = (() => {
    if (!cashBalance) return '';
    const [y, m] = cashBalance.monthKey.split('-');
    return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });
  })();

  const showCashBalanceCard = Boolean(activeBalanceBranchId) && (!isOwner || branchFilter !== 'ALL');

  return (
    <div className="space-y-5">
      {/* Role Clarity Banner */}
      {isOwner ? (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#111827]">Expenses</h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Owner manages Rent, Electricity (Power Bill), Water, Internet, Products, Marketing &amp; withdrawals. Managers handle assigned branch expenses.
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-[#F1F5F9] p-1 w-fit shrink-0">
            {([
              ['ALL', 'All'],
              ['OWNER', 'Owner Overhead'],
              ['MANAGER', 'Manager Branch'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setRoleScopeFilter(id);
                  setCategoryFilter('ALL');
                }}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer',
                  roleScopeFilter === id ? 'bg-white text-[#111827] shadow-xs' : 'text-[#4B5563]'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <NoticeBanner tone="info">
          You can log branch expenses assigned to Managers (<strong>{managerCategories.map((c) => c.name).join(', ') || 'None'}</strong>). Rent, Electricity, Products, Marketing &amp; other overhead are managed by the Owner.
        </NoticeBanner>
      )}

      {/* Total Cash Available — shown before Expenses entry */}
      {showCashBalanceCard ? (
        <Surface className="overflow-hidden">
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] p-2 text-[#15803D] shrink-0">
                <Wallet className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#6B7280]">
                  Total Cash Available · {branchMap.get(activeBalanceBranchId)?.name ?? 'Branch'}
                </p>
                <p
                  className={cn(
                    'mt-0.5 font-mono text-2xl sm:text-3xl font-semibold tabular-nums tracking-tight',
                    cashBalance && cashBalance.totalCashAvailable < 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                  )}
                >
                  {balanceLoading && !cashBalance
                    ? '…'
                    : cashBalance
                      ? formatINR(cashBalance.totalCashAvailable)
                      : '—'}
                </p>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  {cashBalance?.isFirstDayOfMonth
                    ? 'Opening balance set by Owner + cash received today'
                    : 'Yesterday’s balance after cash expenses + cash received today'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              <label htmlFor="cash-bal-date" className="text-xs text-[#6B7280] whitespace-nowrap">
                As of
              </label>
              <input
                id="cash-bal-date"
                type="date"
                value={balanceDate}
                onChange={(e) => setBalanceDate(e.target.value)}
                className="rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-xs font-mono text-[#111827] min-h-[36px]"
              />
            </div>
          </div>

          {cashBalance ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7EB] border-t border-[#E5E7EB] bg-[#F8FAFC]">
                <div className="px-5 py-3">
                  <p className="text-[11px] font-medium text-[#6B7280]">
                    {cashBalance.isFirstDayOfMonth
                      ? 'Month Opening Balance (1st)'
                      : "Yesterday's Balance (After Expenses)"}
                  </p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#111827] tabular-nums">
                    {formatINR(cashBalance.yesterdayBalanceAfterExpenses)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#6B7280]">
                    {cashBalance.isFirstDayOfMonth
                      ? cashBalance.openingBalanceSet
                        ? cashBalance.openingBalanceRemarks || `Set by Owner for ${monthLabel}`
                        : 'Pending Owner entry'
                      : `Opening ${formatINR(cashBalance.openingBalance)} + Cash ${formatINR(cashBalance.priorCashReceived)} − Exp ${formatINR(cashBalance.priorCashExpenses)}`}
                  </p>
                </div>

                <div className="px-5 py-3">
                  <p className="text-[11px] font-medium text-[#6B7280]">
                    Cash Received ({formatShortDate(cashBalance.date)})
                  </p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#15803D] tabular-nums">
                    + {formatINR(cashBalance.cashReceivedToday)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#6B7280]">
                    From Daily Sale cash entries
                  </p>
                </div>

                <div className="px-5 py-3">
                  <p className="text-[11px] font-medium text-[#6B7280]">
                    Closing Cash (After Today&apos;s Expenses)
                  </p>
                  <p
                    className={cn(
                      'mt-1 font-mono text-sm font-semibold tabular-nums',
                      cashBalance.closingCashBalance < 0 ? 'text-[#B91C1C]' : 'text-[#111827]'
                    )}
                  >
                    {formatINR(cashBalance.closingCashBalance)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#6B7280]">
                    Cash expenses today: −{formatINR(cashBalance.cashExpensesToday)}
                    {cashBalance.nonCashExpensesToday > 0
                      ? ` · Non-cash: ${formatINR(cashBalance.nonCashExpensesToday)}`
                      : ''}
                  </p>
                </div>
              </div>

              {!cashBalance.openingBalanceSet ? (
                <div className="px-5 py-2.5 border-t border-[#FDE68A] bg-[#FFFBEB] text-xs text-[#92400E]">
                  Opening cash balance for {monthLabel} has not been set by the Owner yet (counted as ₹0).
                </div>
              ) : null}
            </>
          ) : null}
        </Surface>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search description or mode…"
              className="rounded-lg border border-[#D1D5DB] bg-white pl-9 pr-3 py-2 text-xs min-h-[40px] w-56"
            />
          </div>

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

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-medium min-h-[40px]"
          >
            <option value="ALL">All Categories</option>
            {selectableCategories
              .filter((c) => !isOwner || roleScopeFilter === 'ALL' || c.allowedRole === roleScopeFilter)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={exportExcel} disabled={filtered.length === 0}>
            <Download className="h-3.5 w-3.5" />
            Export
          </Button>
          {isOwner ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => setAccessOpen(true)}>
                <ShieldCheck className="h-3.5 w-3.5" />
                Category Access
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setCatOpen(true)}>
                New Category
              </Button>
            </>
          ) : null}
          <Button size="sm" onClick={openAdd} disabled={!isOwner && managerCategories.length === 0}>
            <Plus className="h-4 w-4" />
            Add Expense
          </Button>
        </div>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <div className="flex items-center justify-between text-xs text-[#6B7280] px-1">
        <span>{filtered.length} entries shown</span>
        <span className="font-mono text-[#111827] font-semibold tabular-nums">
          Total: {formatINR(totalShown)}
        </span>
      </div>

      <Surface className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#6B7280]">Loading expenses…</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No expenses found"
            description="Add branch expenses such as rent, electricity, products, or maintenance."
            actionLabel="Add First Expense"
            onAction={openAdd}
          />
        ) : (
          <>
            <div className="lg:hidden divide-y divide-[#E5E7EB]">
              {filtered.map((exp) => {
                const cat = catMap.get(exp.categoryId);
                return (
                  <div key={exp.id} className="px-4 py-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-sm font-medium text-[#111827] truncate">
                          {cat?.name ?? '—'}
                        </p>
                        <p className="font-mono text-sm font-semibold tabular-nums text-[#111827] whitespace-nowrap">
                          {formatINR(exp.amount)}
                        </p>
                      </div>
                      <p className="text-xs text-[#374151] mt-0.5">{exp.description}</p>
                      <p className="text-[11px] text-[#6B7280] mt-1">
                        <span className="font-mono">{formatShortDate(exp.expenseDate)}</span>
                        {' · '}
                        {exp.paymentMode}
                        {user.role === 'OWNER' ? ` · ${branchMap.get(exp.branchId)?.name ?? 'Branch'}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() => openEdit(exp)}
                        className="p-2 rounded-lg border border-[#E5E7EB] text-[#4B5563] hover:bg-[#F3F4F6] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                        aria-label="Edit expense"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      {isOwner ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(exp)}
                          className="p-2 rounded-lg border border-[#E5E7EB] text-[#6B7280] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                          aria-label="Delete expense"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-medium text-[#6B7280]">
                    <th className="px-4 py-3">Date</th>
                    {user.role === 'OWNER' ? <th className="px-4 py-3">Branch</th> : null}
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {filtered.map((exp) => {
                    const cat = catMap.get(exp.categoryId);
                    return (
                      <tr key={exp.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-mono text-xs text-[#374151] whitespace-nowrap">
                          {formatShortDate(exp.expenseDate)}
                        </td>
                        {user.role === 'OWNER' ? (
                          <td className="px-4 py-3 text-xs text-[#374151] whitespace-nowrap">
                            {branchMap.get(exp.branchId)?.name ?? 'Branch'}
                          </td>
                        ) : null}
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <span className="font-medium text-[#111827]">{cat?.name ?? '—'}</span>
                          {isOwner && cat ? (
                            <span
                              className={cn(
                                'ml-1.5 text-[11px] font-medium',
                                cat.allowedRole === 'OWNER' ? 'text-[#1D4ED8]' : 'text-[#15803D]'
                              )}
                            >
                              · {cat.allowedRole === 'OWNER' ? 'Owner' : 'Manager'}
                            </span>
                          ) : null}
                          {cat && !cat.isOperatingExpense ? (
                            <span className="text-[#B45309]"> · Separate</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-[#374151]">
                          <div>{exp.description}</div>
                          {exp.billAttachmentName ? (
                            <div className="text-[11px] font-mono text-[#6B7280]">
                              Bill: {exp.billAttachmentName}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#4B5563] whitespace-nowrap">
                          {exp.paymentMode}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-[#111827] whitespace-nowrap">
                          {formatINR(exp.amount)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEdit(exp)}
                            className="p-1.5 text-[#4B5563] hover:text-[#111827] cursor-pointer"
                            aria-label="Edit expense"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          {isOwner ? (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(exp)}
                              className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] cursor-pointer"
                              aria-label="Delete expense"
                            >
                              <Trash2 className="h-4 w-4" />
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

      {/* Add / Edit Expense Modal */}
      <Modal
        open={addOpen}
        title={editing ? 'Edit Expense' : 'Add Expense'}
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={submitExpense} className="space-y-4">
          <div className={cn('grid grid-cols-1 gap-4', user.role === 'OWNER' && branches.length > 1 ? 'sm:grid-cols-2' : '')}>
            <Field label="Expense Date" htmlFor="exp-date">
              <input
                id="exp-date"
                type="date"
                required
                value={form.expenseDate}
                onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            {user.role === 'OWNER' && branches.length > 1 ? (
              <Field label="Branch" htmlFor="exp-branch">
                <select
                  id="exp-branch"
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
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Category" htmlFor="exp-cat">
              <select
                id="exp-cat"
                required
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                className={inputClass}
              >
                {isOwner ? (
                  <>
                    <optgroup label="Owner Expenses (Rent, Power, Products, Marketing…)">
                      {ownerCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}{!c.isOperatingExpense ? ' (Non-OpEx)' : ''}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Branch Expenses (Manager Allowed)">
                      {managerCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}{!c.isOperatingExpense ? ' (Non-OpEx)' : ''}
                        </option>
                      ))}
                    </optgroup>
                  </>
                ) : (
                  managerCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}{!c.isOperatingExpense ? ' (Non-OpEx)' : ''}
                    </option>
                  ))
                )}
              </select>
            </Field>
            <Field label="Payment Mode" htmlFor="exp-mode">
              <select
                id="exp-mode"
                value={form.paymentMode}
                onChange={(e) => setForm({ ...form, paymentMode: e.target.value as PaymentMode })}
                className={inputClass}
              >
                <option value="UPI">UPI</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Bank">Bank</option>
              </select>
            </Field>
          </div>
          <Field label="Description" htmlFor="exp-desc">
            <input
              id="exp-desc"
              type="text"
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder={isOwner ? 'e.g. Monthly electricity bill' : 'e.g. Milk & water bottles'}
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label="Amount (INR)"
              htmlFor="exp-amount"
              hint={
                form.paymentMode === 'Cash' && cashBalance
                  ? `Cash available in drawer: ${formatINR(cashBalance.closingCashBalance)}`
                  : undefined
              }
            >
              <input
                id="exp-amount"
                type="number"
                required
                min="1"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className={`${inputClass} font-mono`}
              />
            </Field>
            <Field label="Bill Attachment Ref (optional)" htmlFor="exp-bill">
              <input
                id="exp-bill"
                type="file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  setForm({ ...form, billAttachmentName: file ? file.name : form.billAttachmentName });
                }}
                className="w-full text-xs text-[#4B5563] file:mr-3 file:rounded-md file:border file:border-[#D1D5DB] file:bg-white file:px-3 file:py-2 file:text-xs file:font-medium"
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Save Expense'}</Button>
          </div>
        </form>
      </Modal>

      {/* New Category Modal (Owner only) */}
      <Modal open={catOpen} title="Add Expense Category" onClose={() => setCatOpen(false)} maxWidthClass="max-w-md">
        <form onSubmit={submitCategory} className="space-y-4">
          <Field label="Category Name" htmlFor="cat-name">
            <input
              id="cat-name"
              type="text"
              required
              value={catForm.name}
              onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
              placeholder="e.g. Laundry Services"
              className={inputClass}
            />
          </Field>
          <Field label="P&L Group" htmlFor="cat-group">
            <select
              id="cat-group"
              value={catForm.pnlGroup}
              onChange={(e) => setCatForm({ ...catForm, pnlGroup: e.target.value as PnLGroup })}
              className={inputClass}
            >
              <option value="Rent">Rent</option>
              <option value="Electricity">Electricity</option>
              <option value="Water">Water</option>
              <option value="Staff Salaries">Staff Salaries</option>
              <option value="Products">Products</option>
              <option value="Maintenance">Maintenance</option>
              <option value="Marketing">Marketing</option>
              <option value="Other Expenses">Other Expenses</option>
              <option value="Staff Advances">Staff Advances (Separate)</option>
              <option value="Owner Withdrawals">Owner Withdrawals (Non-OpEx)</option>
            </select>
          </Field>
          <Field label="Managed By" htmlFor="cat-role">
            <select
              id="cat-role"
              value={catForm.allowedRole}
              onChange={(e) => setCatForm({ ...catForm, allowedRole: e.target.value as UserRole })}
              className={inputClass}
            >
              <option value="OWNER">Owner Only (overhead / bills)</option>
              <option value="MANAGER">Manager (branch expenses)</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
            <input
              type="checkbox"
              checked={catForm.isOperatingExpense}
              onChange={(e) => setCatForm({ ...catForm, isOperatingExpense: e.target.checked })}
            />
            Include in Operating Profit calculation
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCatOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add Category</Button>
          </div>
        </form>
      </Modal>

      {/* Category Access Assignment Modal (Owner only) */}
      <Modal
        open={accessOpen}
        title="Expense Category Access"
        description="Assign which categories are restricted to the Owner and which ones Managers can log."
        onClose={() => setAccessOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-lg overflow-hidden">
          {categories.map((cat) => (
            <div key={cat.id} className="px-4 py-3 flex items-center justify-between gap-3 bg-white">
              <div>
                <p className="text-sm font-medium text-[#111827]">{cat.name}</p>
                <p className="text-[11px] text-[#6B7280]">
                  {cat.pnlGroup}{!cat.isOperatingExpense ? ' · Non-OpEx' : ''}
                </p>
              </div>
              <Button
                size="sm"
                variant={cat.allowedRole === 'OWNER' ? 'secondary' : 'primary'}
                disabled={savingAccessId === cat.id}
                onClick={() => toggleCategoryRole(cat)}
              >
                {savingAccessId === cat.id
                  ? 'Saving…'
                  : cat.allowedRole === 'OWNER'
                    ? 'Owner Only'
                    : 'Manager Allowed'}
              </Button>
            </div>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="secondary" size="sm" onClick={() => setAccessOpen(false)}>
            Done
          </Button>
        </div>
      </Modal>

      {isOwner ? (
        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="Delete expense record?"
          message="This action removes the expense permanently and records an entry in Audit History."
          confirmLabel="Delete"
          destructive
          onConfirm={confirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
