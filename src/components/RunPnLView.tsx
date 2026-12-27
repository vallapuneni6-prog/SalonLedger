import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, FileSpreadsheet, FileText, Play } from 'lucide-react';
import type { Branch, PnLBreakdown, PnLManualExpense, SavedPnLReport } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { exportPnLToExcel, exportPnLToPDF } from '../lib/exports.ts';
import { formatINR, startOfMonthISO } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { Button, NoticeBanner, Surface } from './ui.tsx';

interface PnLResponse {
  selected: PnLBreakdown;
  consolidated: PnLBreakdown;
  branches: PnLBreakdown[];
  manualExpenses: PnLManualExpense[];
}

type ManualFieldKey = 'rent' | 'maintenance' | 'royalty' | 'powerBill' | 'marketing';

interface ManualDraft {
  rent: string;
  maintenance: string;
  royalty: string;
  powerBill: string;
  marketing: string;
}

const EMPTY_DRAFT: ManualDraft = {
  rent: '0',
  maintenance: '0',
  royalty: '0',
  powerBill: '0',
  marketing: '0',
};

function draftFromRecord(record?: PnLManualExpense): ManualDraft {
  if (!record) return { ...EMPTY_DRAFT };
  return {
    rent: String(record.rent ?? 0),
    maintenance: String(record.maintenance ?? 0),
    royalty: String(record.royalty ?? 0),
    powerBill: String(record.powerBill ?? 0),
    marketing: String(record.marketing ?? 0),
  };
}

function parseAmount(value: string): number {
  const cleaned = value.trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function monthRange(monthKey: string): { startDate: string; endDate: string } {
  const [y, m] = monthKey.split('-').map(Number);
  const days = y && m ? new Date(y, m, 0).getDate() : 30;
  return {
    startDate: `${monthKey}-01`,
    endDate: `${monthKey}-${String(days).padStart(2, '0')}`,
  };
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

export function RunPnLView({
  branches,
  initialBranchId,
  initialMonthKey,
  onReportSaved,
}: {
  branches: Branch[];
  initialBranchId?: string | null;
  initialMonthKey?: string | null;
  onReportSaved: (report: SavedPnLReport, isUpdate: boolean) => void;
}) {
  const [branchId, setBranchId] = useState(
    () =>
      (initialBranchId && branches.some((b) => b.id === initialBranchId)
        ? initialBranchId
        : branches[0]?.id) ?? ''
  );
  const [monthKey, setMonthKey] = useState(
    () => (initialMonthKey && /^\d{4}-\d{2}$/.test(initialMonthKey) ? initialMonthKey : startOfMonthISO().slice(0, 7))
  );
  const [data, setData] = useState<PnLResponse | null>(null);
  const [existingReport, setExistingReport] = useState<SavedPnLReport | null>(null);
  const [draft, setDraft] = useState<ManualDraft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialBranchId && branches.some((b) => b.id === initialBranchId)) {
      setBranchId(initialBranchId);
    } else if (!branchId && branches.length > 0) {
      setBranchId(branches[0].id);
    }
  }, [initialBranchId, branches, branchId]);

  useEffect(() => {
    if (initialMonthKey && /^\d{4}-\d{2}$/.test(initialMonthKey)) {
      setMonthKey(initialMonthKey);
    }
  }, [initialMonthKey]);

  const { startDate, endDate } = useMemo(() => monthRange(monthKey), [monthKey]);

  const loadStatement = useCallback(async () => {
    if (!branchId || !/^\d{4}-\d{2}$/.test(monthKey)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ startDate, endDate, branchId }).toString();
      const repQs = new URLSearchParams({ branchId, monthKey }).toString();
      const [pnlRes, repRes] = await Promise.all([
        apiRequest<PnLResponse>(`/api/pnl?${qs}`),
        apiRequest<{ reports: SavedPnLReport[] }>(`/api/pnl-reports?${repQs}`),
      ]);
      setData(pnlRes);
      const saved = repRes.reports[0] ?? null;
      setExistingReport(saved);
      const manualMatch = pnlRes.manualExpenses.find(
        (m) => m.branchId === branchId && m.monthKey === monthKey
      );
      setDraft(draftFromRecord(manualMatch));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load P&L statement.');
    } finally {
      setLoading(false);
    }
  }, [branchId, monthKey, startDate, endDate]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  const basePnl = data?.selected;

  // Live preview recalculation as Owner enters manual expense values
  const liveRent = parseAmount(draft.rent);
  const liveMaintenance = parseAmount(draft.maintenance);
  const liveRoyalty = parseAmount(draft.royalty);
  const livePowerBill = parseAmount(draft.powerBill);
  const liveMarketing = parseAmount(draft.marketing);

  const previewPnL: PnLBreakdown | null = useMemo(() => {
    if (!basePnl) return null;
    const totalOperatingExpenses = roundMoney(
      liveRent +
        liveMaintenance +
        liveRoyalty +
        basePnl.expenses.salaries +
        basePnl.expenses.incentives +
        livePowerBill +
        basePnl.expenses.products +
        liveMarketing +
        basePnl.expenses.salonExpenses
    );
    const totalRev = basePnl.revenue.totalRevenue;
    const operatingProfit = basePnl.hasValidatedRevenue
      ? roundMoney(totalRev - totalOperatingExpenses)
      : null;
    const operatingMarginPct =
      basePnl.hasValidatedRevenue && totalRev > 0
        ? roundMoney(((totalRev - totalOperatingExpenses) / totalRev) * 100)
        : null;
    return {
      ...basePnl,
      expenses: {
        ...basePnl.expenses,
        rent: liveRent,
        maintenance: liveMaintenance,
        royalty: liveRoyalty,
        powerBill: livePowerBill,
        marketing: liveMarketing,
        totalOperatingExpenses,
      },
      operatingProfit,
      operatingMarginPct,
    };
  }, [basePnl, liveRent, liveMaintenance, liveRoyalty, livePowerBill, liveMarketing]);

  const updateField = (key: ManualFieldKey, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleRunPayroll = async () => {
    if (!branchId || !/^\d{4}-\d{2}$/.test(monthKey)) {
      setError('Select a valid branch and month first.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const res = await apiRequest<{ report: SavedPnLReport; isUpdate: boolean }>(
        '/api/pnl-reports/run',
        {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            monthKey,
            rent: liveRent,
            maintenance: liveMaintenance,
            royalty: liveRoyalty,
            powerBill: livePowerBill,
            marketing: liveMarketing,
          }),
        }
      );
      onReportSaved(res.report, res.isUpdate);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run and save P&L report.');
    } finally {
      setRunning(false);
    }
  };

  const selectedBranch = branches.find((b) => b.id === branchId);
  const meta = previewPnL?.expenseBreakdownMeta;
  const salariesHint = meta
    ? meta.otIncentives > 0
      ? `Total salaries for the month (${formatINR(meta.baseSalaries)} base + ${formatINR(meta.otIncentives)} OT)`
      : 'Total salaries for the month'
    : 'Total salaries for the month';
  const incentivesHint = meta
    ? `Total Incentives (${formatINR(meta.packageIncentives)}) + Tips (${formatINR(meta.staffTips)}) for the month`
    : 'Total Incentives + total tips for the month';

  if (branches.length === 0) {
    return (
      <NoticeBanner tone="warn">
        No branches found. Create a branch first under Branches &amp; Managers before running P&amp;L.
      </NoticeBanner>
    );
  }

  return (
    <div className="space-y-6">
      {/* Selection & Action Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[160px]">
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">Month</label>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-mono min-h-[40px]"
            />
          </div>
          <div className="min-w-[200px]">
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">Branch</label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium min-h-[40px]"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={!previewPnL}
            onClick={() => previewPnL && exportPnLToExcel(previewPnL)}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#32545E]" />
            Export Excel
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!previewPnL}
            onClick={() => previewPnL && exportPnLToPDF(previewPnL)}
          >
            <FileText className="h-3.5 w-3.5 text-[#B91C1C]" />
            Export PDF
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={loading || running || !previewPnL}
            onClick={handleRunPayroll}
          >
            <Play className="h-3.5 w-3.5" />
            {running
              ? 'Running…'
              : existingReport
                ? 'Re-run & Update P&L'
                : 'Run Payroll & Save P&L'}
          </Button>
        </div>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      {existingReport ? (
        <NoticeBanner tone="info">
          A P&amp;L report for <strong>{existingReport.branchName}</strong> ({formatMonthLabel(existingReport.monthKey)}) is already saved under P&amp;L Reports (last run {existingReport.updatedAt.slice(0, 10)}). Clicking <strong>Re-run &amp; Update P&amp;L</strong> will update that saved entry.
        </NoticeBanner>
      ) : null}

      {previewPnL && !previewPnL.hasValidatedRevenue ? (
        <NoticeBanner tone="warn">
          No daily sale entries found for {previewPnL.scopeLabel} in {formatMonthLabel(monthKey)}. You can still enter expenses and save, or wait until daily sales are logged.
        </NoticeBanner>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Surface className="lg:col-span-8 overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-[#E6E2D6] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[#32545E] shrink-0" />
                <h2 className="text-base font-semibold text-[#0F172A] truncate">
                  Profit &amp; Loss Statement
                </h2>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5 truncate">
                {selectedBranch?.name ?? 'Select branch'} · {formatMonthLabel(monthKey)} ({startDate} to {endDate}) · INR
              </p>
            </div>
            <span className="text-[11px] font-medium text-[#32545E] bg-[#EAF0F2] border border-[#BFD0D5] px-2.5 py-1 rounded-full whitespace-nowrap">
              {existingReport ? 'Saved report' : 'Draft preview'}
            </span>
          </div>

          {loading || !previewPnL ? (
            <div className="p-8 text-center text-xs text-[#64748B]">Loading month figures…</div>
          ) : (
            <div className="divide-y divide-[#E6E2D6] text-sm">
              {/* Revenue Section */}
              <div className="px-4 sm:px-5 py-2.5 bg-[#FBF9F2] text-xs font-semibold text-[#334155]">
                Revenue (Daily Sale Log)
              </div>
              <StatementRow
                label="Total Daily Sales"
                amount={previewPnL.hasValidatedRevenue ? previewPnL.revenue.serviceRevenue : null}
                missingText="No daily sales"
              />
              <StatementRow
                label="Other Revenue"
                amount={previewPnL.hasValidatedRevenue ? previewPnL.revenue.otherRevenue : null}
                missingText="No daily sales"
              />
              <StatementRow
                label="Total Revenue"
                amount={previewPnL.hasValidatedRevenue ? previewPnL.revenue.totalRevenue : null}
                bold
                missingText="Missing sales"
              />

              {/* Operating Expenses Section */}
              <div className="px-4 sm:px-5 py-2.5 bg-[#FBF9F2] flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#334155]">Operating Expenses</span>
                <span className="text-[11px] text-[#64748B]">
                  Enter manual fields below
                </span>
              </div>

              <ManualInputRow
                label="Rent"
                description="Owner enters manually"
                value={draft.rent}
                onChange={(v) => updateField('rent', v)}
              />
              <ManualInputRow
                label="Maintenance"
                description="Owner enters manually"
                value={draft.maintenance}
                onChange={(v) => updateField('maintenance', v)}
              />
              <ManualInputRow
                label="Royalty"
                description="Owner enters manually"
                value={draft.royalty}
                onChange={(v) => updateField('royalty', v)}
              />
              <StatementRow
                label="Salaries"
                description={salariesHint}
                amount={previewPnL.expenses.salaries}
              />
              <StatementRow
                label="Incentives"
                description={incentivesHint}
                amount={previewPnL.expenses.incentives}
              />
              <ManualInputRow
                label="Power Bill"
                description="Owner enters manually"
                value={draft.powerBill}
                onChange={(v) => updateField('powerBill', v)}
              />
              <StatementRow
                label="Products"
                description="10% of the Total Revenue"
                amount={previewPnL.expenses.products}
              />
              <ManualInputRow
                label="Marketing"
                description="Owner enters manually"
                value={draft.marketing}
                onChange={(v) => updateField('marketing', v)}
              />
              <StatementRow
                label="Salon Expenses"
                description="Total Salon Expenses for the month"
                amount={previewPnL.expenses.salonExpenses}
              />

              <StatementRow
                label="Total Operating Expenses"
                amount={previewPnL.expenses.totalOperatingExpenses}
                bold
              />

              {/* Bottom Line */}
              <div className="px-4 sm:px-5 py-4 bg-[#EAF0F2] flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-[#0F172A]">Operating Profit</p>
                  <p className="text-xs text-[#475569]">
                    Total Revenue − Total Operating Expenses
                    {previewPnL.operatingMarginPct !== null
                      ? ` · Margin ${previewPnL.operatingMarginPct.toFixed(1)}%`
                      : ''}
                  </p>
                </div>
                <p
                  className={cn(
                    'font-mono text-xl font-semibold tabular-nums whitespace-nowrap',
                    previewPnL.operatingProfit === null
                      ? 'text-[#64748B]'
                      : previewPnL.operatingProfit >= 0
                        ? 'text-[#32545E]'
                        : 'text-[#B91C1C]'
                  )}
                >
                  {previewPnL.operatingProfit === null
                    ? 'Unavailable'
                    : formatINR(previewPnL.operatingProfit, true)}
                </p>
              </div>

              {/* Footer Action */}
              <div className="px-4 sm:px-5 py-3.5 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <p className="text-xs text-[#64748B]">
                  Saves this month&apos;s snapshot for <strong>{selectedBranch?.name}</strong> under P&amp;L Reports.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={loading || running || !previewPnL}
                  onClick={handleRunPayroll}
                  className="w-full sm:w-auto justify-center"
                >
                  <Play className="h-3.5 w-3.5" />
                  {running
                    ? 'Running Payroll…'
                    : existingReport
                      ? 'Re-run Payroll & Update Report'
                      : 'Run Payroll & Save to P&L Reports'}
                </Button>
              </div>
            </div>
          )}
        </Surface>

        {/* Separately Tracked Items */}
        <Surface className="lg:col-span-4 overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6E2D6]">
            <h3 className="text-sm font-semibold text-[#0F172A]">Separately Tracked Items</h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Reference totals tracked outside manual OpEx rows.
            </p>
          </div>
          {previewPnL ? (
            <div className="divide-y divide-[#E6E2D6] text-sm">
              <div className="px-5 py-3 flex items-baseline justify-between gap-3">
                <div>
                  <p className="font-medium text-[#0F172A]">Staff Tips</p>
                  <p className="text-xs text-[#64748B]">Included in Incentives under OpEx</p>
                </div>
                <span className="font-mono text-[#0F172A] tabular-nums">
                  {formatINR(previewPnL.separateItems.staffTips)}
                </span>
              </div>
              <div className="px-5 py-3 flex items-baseline justify-between gap-3">
                <div>
                  <p className="font-medium text-[#0F172A]">Staff Advances</p>
                  <p className="text-xs text-[#64748B]">Recoverable payroll advance</p>
                </div>
                <span className="font-mono text-[#0F172A] tabular-nums">
                  {formatINR(previewPnL.separateItems.staffAdvances)}
                </span>
              </div>
              <div className="px-5 py-3 flex items-baseline justify-between gap-3">
                <div>
                  <p className="font-medium text-[#0F172A]">Owner Withdrawals</p>
                  <p className="text-xs text-[#64748B]">Excluded from OpEx</p>
                </div>
                <span className="font-mono text-[#0F172A] tabular-nums">
                  {formatINR(previewPnL.separateItems.ownerWithdrawals)}
                </span>
              </div>
              <div className="px-5 py-3 bg-[#FBF9F2] space-y-2">
                <p className="text-xs font-semibold text-[#334155]">
                  Package Accounting (No Double Counting)
                </p>
                <div className="flex justify-between text-xs">
                  <span className="text-[#475569]">Package Collections</span>
                  <span className="font-mono tabular-nums text-[#0F172A]">
                    {formatINR(previewPnL.separateItems.packageCollections)}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#475569]">Service Redemptions</span>
                  <span className="font-mono tabular-nums text-[#0F172A]">
                    {formatINR(previewPnL.separateItems.packageRedemptions)}
                  </span>
                </div>
                <div className="flex justify-between text-xs pt-1.5 border-t border-[#E6E2D6] font-medium">
                  <span className="text-[#0F172A]">Outstanding Obligation</span>
                  <span className="font-mono tabular-nums text-[#B45309]">
                    {formatINR(previewPnL.separateItems.outstandingPackageObligations)}
                  </span>
                </div>
              </div>
            </div>
          ) : null}
        </Surface>
      </div>
    </div>
  );
}

function StatementRow({
  label,
  description,
  amount,
  bold = false,
  missingText = '—',
}: {
  label: string;
  description?: string;
  amount: number | null;
  bold?: boolean;
  missingText?: string;
}) {
  return (
    <div
      className={cn(
        'px-4 sm:px-5 py-2.5 flex items-center justify-between gap-4',
        bold && 'bg-[#FBF9F2]/60 font-semibold'
      )}
    >
      <div className="min-w-0">
        <p className={cn('text-[#334155]', bold && 'text-[#0F172A]')}>{label}</p>
        {description ? (
          <p className="text-[11px] font-normal text-[#64748B] mt-0.5">{description}</p>
        ) : null}
      </div>
      <span
        className={cn(
          'font-mono tabular-nums shrink-0',
          bold ? 'text-[#0F172A]' : 'text-[#334155]',
          amount === null && 'text-[#64748B] font-sans text-xs'
        )}
      >
        {amount === null ? missingText : formatINR(amount, true)}
      </span>
    </div>
  );
}

function ManualInputRow({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[#334155]">{label}</p>
        <p className="text-[11px] text-[#64748B] mt-0.5">{description}</p>
      </div>
      <div className="relative w-32 sm:w-36 shrink-0">
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-[#64748B]">
          ₹
        </span>
        <input
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${label} amount`}
          className="w-full rounded-lg border border-[#CBD5E1] bg-white pl-6 pr-2.5 py-1.5 text-right text-sm font-mono tabular-nums text-[#0F172A] min-h-[38px] focus:border-[#32545E] focus:outline-none focus:ring-1 focus:ring-[#32545E]"
        />
      </div>
    </div>
  );
}
