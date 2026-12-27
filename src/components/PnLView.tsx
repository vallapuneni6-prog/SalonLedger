import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  FileSpreadsheet,
  FileText,
  PencilLine,
  Play,
  Trash2,
} from 'lucide-react';
import type { Branch, SavedPnLReport } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import {
  exportPnLToExcel,
  exportPnLToPDF,
  exportSavedPnLReportsToExcel,
  savedReportToPnLBreakdown,
} from '../lib/exports.ts';
import { formatINR } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { Button, Modal, NoticeBanner, Surface } from './ui.tsx';

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
}

export function PnLView({
  branches,
  highlightBanner,
  onClearBanner,
  onRunNew,
}: {
  branches: Branch[];
  highlightBanner?: string | null;
  onClearBanner?: () => void;
  onRunNew: (branchId?: string, monthKey?: string) => void;
}) {
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [monthFilter, setMonthFilter] = useState('');
  const [reports, setReports] = useState<SavedPnLReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewReport, setViewReport] = useState<SavedPnLReport | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedPnLReport | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (branchFilter && branchFilter !== 'ALL') params.set('branchId', branchFilter);
      if (monthFilter) params.set('monthKey', monthFilter);
      const qs = params.toString();
      const res = await apiRequest<{ reports: SavedPnLReport[] }>(
        qs ? `/api/pnl-reports?${qs}` : '/api/pnl-reports'
      );
      setReports(res.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved P&L reports.');
    } finally {
      setLoading(false);
    }
  }, [branchFilter, monthFilter]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const totals = useMemo(() => {
    const totalRevenue = reports.reduce(
      (sum, r) => sum + (r.hasValidatedRevenue ? r.totalRevenue : 0),
      0
    );
    const totalOpEx = reports.reduce((sum, r) => sum + r.totalOperatingExpenses, 0);
    const anyRevenue = reports.some((r) => r.hasValidatedRevenue);
    const netProfit = anyRevenue ? totalRevenue - totalOpEx : null;
    return { totalRevenue, totalOpEx, netProfit };
  }, [reports]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/pnl-reports/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete saved report.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Filters & Actions */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#6B7280] mb-1">Branch</label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-medium min-h-[40px]"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#6B7280] mb-1">Month</label>
            <div className="flex items-center gap-1.5">
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-mono min-h-[40px]"
              />
              {monthFilter ? (
                <button
                  type="button"
                  onClick={() => setMonthFilter('')}
                  className="text-xs font-medium text-[#6B7280] hover:text-[#111827] px-2 min-h-[40px] cursor-pointer"
                >
                  Clear
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={reports.length === 0}
            onClick={() => exportSavedPnLReportsToExcel(reports)}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
            Export Excel
          </Button>
          <Button variant="primary" size="sm" onClick={() => onRunNew()}>
            <Play className="h-3.5 w-3.5" />
            Run P &amp; L
          </Button>
        </div>
      </div>

      {highlightBanner ? (
        <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-xs font-medium text-[#15803D] flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <Check className="h-3.5 w-3.5 shrink-0" />
            {highlightBanner}
          </span>
          {onClearBanner ? (
            <button
              type="button"
              onClick={onClearBanner}
              className="text-[11px] font-medium underline cursor-pointer whitespace-nowrap"
            >
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Surface className="p-4">
          <p className="text-xs text-[#6B7280]">Saved Reports</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#111827] tabular-nums">
            {reports.length}
          </p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#6B7280]">Total Revenue</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#111827] tabular-nums">
            {formatINR(totals.totalRevenue)}
          </p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#6B7280]">Total OpEx</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#111827] tabular-nums">
            {formatINR(totals.totalOpEx)}
          </p>
        </Surface>
        <Surface className="p-4">
          <p className="text-xs text-[#6B7280]">Operating Profit</p>
          <p
            className={cn(
              'mt-1.5 font-mono text-xl font-semibold tabular-nums',
              totals.netProfit === null
                ? 'text-[#6B7280]'
                : totals.netProfit >= 0
                  ? 'text-[#15803D]'
                  : 'text-[#B91C1C]'
            )}
          >
            {totals.netProfit === null ? '—' : formatINR(totals.netProfit)}
          </p>
        </Surface>
      </div>

      {/* Saved Reports Table / Cards */}
      <Surface className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111827]">Saved P&amp;L Reports</h2>
            <p className="text-xs text-[#6B7280]">
              Branch-wise and month-wise snapshots saved from Run P &amp; L
            </p>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[#6B7280]">Loading saved reports…</div>
        ) : reports.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-[#111827]">No saved P&amp;L reports yet</p>
            <p className="text-xs text-[#6B7280] max-w-md mx-auto">
              Go to <strong>Run P &amp; L</strong>, choose a month and branch, enter manual expenses, and click <strong>Run Payroll &amp; Save P&amp;L</strong> to record it here.
            </p>
            <Button variant="primary" size="sm" onClick={() => onRunNew()}>
              <Play className="h-3.5 w-3.5" />
              Open Run P &amp; L
            </Button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[#6B7280] font-medium">
                    <th className="px-4 py-3">Month</th>
                    <th className="px-3 py-3">Branch</th>
                    <th className="px-3 py-3 text-right">Revenue</th>
                    <th className="px-3 py-3 text-right">Rent</th>
                    <th className="px-3 py-3 text-right">Maint.</th>
                    <th className="px-3 py-3 text-right">Royalty</th>
                    <th className="px-3 py-3 text-right">Salaries</th>
                    <th className="px-3 py-3 text-right">Incentives</th>
                    <th className="px-3 py-3 text-right">Power</th>
                    <th className="px-3 py-3 text-right">Products</th>
                    <th className="px-3 py-3 text-right">Mktg.</th>
                    <th className="px-3 py-3 text-right">Salon Exp.</th>
                    <th className="px-3 py-3 text-right">Total OpEx</th>
                    <th className="px-3 py-3 text-right">Profit</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {reports.map((r) => (
                    <tr
                      key={r.id}
                      className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                      onClick={() => setViewReport(r)}
                    >
                      <td className="px-4 py-3 font-medium text-[#111827]">
                        {formatMonthLabel(r.monthKey)}
                      </td>
                      <td className="px-3 py-3 font-medium text-[#374151]">{r.branchName}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#111827]">
                        {r.hasValidatedRevenue ? formatINR(r.totalRevenue) : 'No data'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.rent)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.maintenance)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.royalty)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.salaries)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.incentives)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.powerBill)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.products)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.marketing)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                        {formatINR(r.salonExpenses)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-[#111827]">
                        {formatINR(r.totalOperatingExpenses)}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-3 text-right font-mono font-semibold tabular-nums',
                          r.operatingProfit === null
                            ? 'text-[#6B7280]'
                            : r.operatingProfit >= 0
                              ? 'text-[#15803D]'
                              : 'text-[#B91C1C]'
                        )}
                      >
                        {r.operatingProfit === null ? '—' : formatINR(r.operatingProfit)}
                      </td>
                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewReport(r)}
                            className="p-1.5 rounded-md text-[#4B5563] hover:bg-[#E5E7EB] hover:text-[#111827] cursor-pointer"
                            title="View statement"
                            aria-label="View statement"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRunNew(r.branchId, r.monthKey)}
                            className="p-1.5 rounded-md text-[#4B5563] hover:bg-[#DCFCE7] hover:text-[#15803D] cursor-pointer"
                            title="Edit / Re-run"
                            aria-label="Edit / Re-run"
                          >
                            <PencilLine className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="p-1.5 rounded-md text-[#4B5563] hover:bg-[#FEE2E2] hover:text-[#B91C1C] cursor-pointer"
                            title="Delete saved report"
                            aria-label="Delete saved report"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#E5E7EB]">
              {reports.map((r) => (
                <div key={r.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111827] truncate">
                        {r.branchName}
                      </p>
                      <p className="text-xs text-[#6B7280]">{formatMonthLabel(r.monthKey)}</p>
                    </div>
                    <p
                      className={cn(
                        'font-mono text-sm font-semibold tabular-nums shrink-0',
                        r.operatingProfit === null
                          ? 'text-[#6B7280]'
                          : r.operatingProfit >= 0
                            ? 'text-[#15803D]'
                            : 'text-[#B91C1C]'
                      )}
                    >
                      {r.operatingProfit === null ? '—' : formatINR(r.operatingProfit)}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Revenue</span>
                      <span className="font-mono text-[#111827]">
                        {r.hasValidatedRevenue ? formatINR(r.totalRevenue) : 'No data'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Total OpEx</span>
                      <span className="font-mono text-[#111827]">
                        {formatINR(r.totalOperatingExpenses)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Salaries</span>
                      <span className="font-mono text-[#374151]">{formatINR(r.salaries)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Incentives</span>
                      <span className="font-mono text-[#374151]">{formatINR(r.incentives)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="flex-1 justify-center"
                      onClick={() => setViewReport(r)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="flex-1 justify-center"
                      onClick={() => onRunNew(r.branchId, r.monthKey)}
                    >
                      <PencilLine className="h-3.5 w-3.5" />
                      Re-run
                    </Button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(r)}
                      className="inline-flex items-center justify-center rounded-lg border border-[#E5E7EB] px-2.5 min-h-[36px] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                      aria-label="Delete report"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Surface>

      {/* Full Statement Detail Modal */}
      <Modal
        open={Boolean(viewReport)}
        title={
          viewReport
            ? `${viewReport.branchName} · ${formatMonthLabel(viewReport.monthKey)}`
            : 'P&L Report'
        }
        description={
          viewReport
            ? `Saved P&L snapshot (${viewReport.startDate} to ${viewReport.endDate}) · Run by ${viewReport.runByName}`
            : undefined
        }
        onClose={() => setViewReport(null)}
        maxWidthClass="max-w-2xl"
      >
        {viewReport ? (
          <div className="space-y-4">
            <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-lg overflow-hidden text-sm">
              <DetailRow
                label="Total Revenue (Daily Sale Log)"
                amount={viewReport.hasValidatedRevenue ? viewReport.totalRevenue : null}
                bold
              />
              <DetailRow label="Rent" sub="Manual entry" amount={viewReport.rent} />
              <DetailRow label="Maintenance" sub="Manual entry" amount={viewReport.maintenance} />
              <DetailRow label="Royalty" sub="Manual entry" amount={viewReport.royalty} />
              <DetailRow
                label="Salaries"
                sub={
                  viewReport.otIncentives > 0
                    ? `${formatINR(viewReport.baseSalaries)} base + ${formatINR(viewReport.otIncentives)} OT`
                    : 'Total salaries for the month'
                }
                amount={viewReport.salaries}
              />
              <DetailRow
                label="Incentives"
                sub={`Incentives (${formatINR(viewReport.packageIncentives)}) + Tips (${formatINR(viewReport.staffTips)})`}
                amount={viewReport.incentives}
              />
              <DetailRow label="Power Bill" sub="Manual entry" amount={viewReport.powerBill} />
              <DetailRow label="Products" sub="10% of Total Revenue" amount={viewReport.products} />
              <DetailRow label="Marketing" sub="Manual entry" amount={viewReport.marketing} />
              <DetailRow
                label="Salon Expenses"
                sub="Total Salon Expenses for the month"
                amount={viewReport.salonExpenses}
              />
              <DetailRow
                label="Total Operating Expenses"
                amount={viewReport.totalOperatingExpenses}
                bold
              />
              <div className="px-4 py-3 bg-[#F0FDF4] flex items-center justify-between gap-4">
                <div>
                  <p className="font-semibold text-[#111827]">Operating Profit</p>
                  <p className="text-xs text-[#4B5563]">
                    {viewReport.operatingMarginPct !== null
                      ? `Margin ${viewReport.operatingMarginPct.toFixed(1)}%`
                      : 'Revenue − Total Operating Expenses'}
                  </p>
                </div>
                <span
                  className={cn(
                    'font-mono text-lg font-semibold tabular-nums',
                    viewReport.operatingProfit === null
                      ? 'text-[#6B7280]'
                      : viewReport.operatingProfit >= 0
                        ? 'text-[#15803D]'
                        : 'text-[#B91C1C]'
                  )}
                >
                  {viewReport.operatingProfit === null
                    ? 'Unavailable'
                    : formatINR(viewReport.operatingProfit, true)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => exportPnLToExcel(savedReportToPnLBreakdown(viewReport))}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
                  Excel
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => exportPnLToPDF(savedReportToPnLBreakdown(viewReport))}
                >
                  <FileText className="h-3.5 w-3.5 text-[#B91C1C]" />
                  PDF
                </Button>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const target = viewReport;
                  setViewReport(null);
                  onRunNew(target.branchId, target.monthKey);
                }}
              >
                <PencilLine className="h-3.5 w-3.5" />
                Edit / Re-run
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Saved P&L Report"
        onClose={() => setDeleteTarget(null)}
        maxWidthClass="max-w-md"
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <p className="text-sm text-[#374151]">
              Remove the saved P&amp;L report for <strong>{deleteTarget.branchName}</strong> (
              {formatMonthLabel(deleteTarget.monthKey)})? You can always re-run it from{' '}
              <strong>Run P &amp; L</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                {deleting ? 'Deleting…' : 'Delete Report'}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function DetailRow({
  label,
  sub,
  amount,
  bold = false,
}: {
  label: string;
  sub?: string;
  amount: number | null;
  bold?: boolean;
}) {
  return (
    <div
      className={cn(
        'px-4 py-2.5 flex items-center justify-between gap-4',
        bold && 'bg-[#F8FAFC] font-semibold'
      )}
    >
      <div className="min-w-0">
        <p className={cn('text-[#374151]', bold && 'text-[#111827]')}>{label}</p>
        {sub ? <p className="text-[11px] font-normal text-[#6B7280]">{sub}</p> : null}
      </div>
      <span className="font-mono tabular-nums text-[#111827] shrink-0">
        {amount === null ? 'No data' : formatINR(amount, true)}
      </span>
    </div>
  );
}
