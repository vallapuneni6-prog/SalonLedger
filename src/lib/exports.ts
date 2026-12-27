import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { PnLBreakdown, SavedPnLReport } from '../types.ts';
import { formatINR, sanitizeCsvCell } from './format.ts';

export function exportPnLToExcel(pnl: PnLBreakdown, branches: PnLBreakdown[] = []): void {
  const rows: Array<Array<string | number>> = [
    ['SalonLedger — Profit & Loss Statement (INR)'],
    ['Scope', sanitizeCsvCell(pnl.scopeLabel)],
    ['Period', `${pnl.startDate} to ${pnl.endDate}`],
    [],
    ['Line Item', 'Amount (INR)'],
    ['REVENUE', ''],
    ['Service Revenue', pnl.hasValidatedRevenue ? pnl.revenue.serviceRevenue : 'No validated data'],
    ['Other Revenue', pnl.hasValidatedRevenue ? pnl.revenue.otherRevenue : 'No validated data'],
    ['Total Revenue', pnl.hasValidatedRevenue ? pnl.revenue.totalRevenue : 'No validated data'],
    [],
    ['OPERATING EXPENSES', ''],
    ['Rent (Manual)', pnl.expenses.rent],
    ['Maintenance (Manual)', pnl.expenses.maintenance],
    ['Royalty (Manual)', pnl.expenses.royalty],
    ['Salaries (Total salaries for the month)', pnl.expenses.salaries],
    ['Incentives (Total Incentives + Tips for the month)', pnl.expenses.incentives],
    ['Power Bill (Manual)', pnl.expenses.powerBill],
    ['Products (10% of Total Revenue)', pnl.expenses.products],
    ['Marketing (Manual)', pnl.expenses.marketing],
    ['Salon Expenses (Total Salon Expenses for the month)', pnl.expenses.salonExpenses],
    ['Total Operating Expenses', pnl.expenses.totalOperatingExpenses],
    [],
    ['Operating Profit (Revenue - OpEx)', pnl.operatingProfit ?? 'Unavailable'],
    [],
    ['SEPARATELY TRACKED (EXCLUDED FROM P&L)', ''],
    ['Staff Tips (Included in Incentives above)', pnl.separateItems.staffTips],
    ['Staff Advances (Recoverable)', pnl.separateItems.staffAdvances],
    ['Owner Withdrawals (Non-OpEx)', pnl.separateItems.ownerWithdrawals],
    ['Package Collections (Upfront)', pnl.separateItems.packageCollections],
    ['Package Redemptions', pnl.separateItems.packageRedemptions],
    ['Outstanding Package Obligations', pnl.separateItems.outstandingPackageObligations],
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 48 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, ws, 'P&L Statement');

  if (branches.length > 0) {
    const branchRows: Array<Array<string | number>> = [
      ['Branch', 'Revenue (INR)', 'Operating Expenses (INR)', 'Operating Profit (INR)', 'Incentives + Tips', 'Staff Advances', 'Pkg Obligations'],
      ...branches.map((b) => [
        sanitizeCsvCell(b.scopeLabel),
        b.hasValidatedRevenue ? b.revenue.totalRevenue : 'No data',
        b.expenses.totalOperatingExpenses,
        b.operatingProfit ?? 'Unavailable',
        b.expenses.incentives,
        b.separateItems.staffAdvances,
        b.separateItems.outstandingPackageObligations,
      ]),
    ];
    const bws = XLSX.utils.aoa_to_sheet(branchRows);
    bws['!cols'] = [{ wch: 26 }, { wch: 16 }, { wch: 22 }, { wch: 20 }, { wch: 18 }, { wch: 14 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, bws, 'Branch Comparison');
  }

  XLSX.writeFile(wb, `SalonLedger_PnL_${pnl.startDate}_to_${pnl.endDate}.xlsx`);
}

export function exportPnLToPDF(pnl: PnLBreakdown): void {
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.setTextColor(17, 24, 39);
  doc.text('SalonLedger — Profit & Loss Statement', 14, 18);

  doc.setFontSize(10);
  doc.setTextColor(75, 85, 99);
  doc.text(`${pnl.scopeLabel}  |  ${pnl.startDate} to ${pnl.endDate}  |  Currency: INR`, 14, 25);

  const fmt = (val: number | null) =>
    val === null ? 'No validated data' : formatINR(val, true).replace('₹', 'INR ');

  autoTable(doc, {
    startY: 32,
    head: [['Section / Line Item', 'Amount']],
    body: [
      ['Service Revenue (Daily Sale Log)', pnl.hasValidatedRevenue ? fmt(pnl.revenue.serviceRevenue) : 'No validated data'],
      ['Other Revenue', pnl.hasValidatedRevenue ? fmt(pnl.revenue.otherRevenue) : 'No validated data'],
      ['Total Operating Revenue', pnl.hasValidatedRevenue ? fmt(pnl.revenue.totalRevenue) : 'No validated data'],
      ['Rent (Manual)', fmt(pnl.expenses.rent)],
      ['Maintenance (Manual)', fmt(pnl.expenses.maintenance)],
      ['Royalty (Manual)', fmt(pnl.expenses.royalty)],
      ['Salaries (Total salaries for the month)', fmt(pnl.expenses.salaries)],
      ['Incentives (Total Incentives + Tips)', fmt(pnl.expenses.incentives)],
      ['Power Bill (Manual)', fmt(pnl.expenses.powerBill)],
      ['Products (10% of Total Revenue)', fmt(pnl.expenses.products)],
      ['Marketing (Manual)', fmt(pnl.expenses.marketing)],
      ['Salon Expenses (Total for month)', fmt(pnl.expenses.salonExpenses)],
      ['Total Operating Expenses', fmt(pnl.expenses.totalOperatingExpenses)],
      ['Operating Profit', pnl.operatingProfit === null ? 'Unavailable (missing daily sales)' : fmt(pnl.operatingProfit)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [21, 128, 61], textColor: 255 },
    styles: { fontSize: 9.5, cellPadding: 3.5 },
    columnStyles: { 1: { halign: 'right' } },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 140;
  autoTable(doc, {
    startY: finalY + 10,
    head: [['Separately Tracked Items', 'Amount']],
    body: [
      ['Staff Tips (Included in Incentives above)', fmt(pnl.separateItems.staffTips)],
      ['Staff Advances (Recoverable)', fmt(pnl.separateItems.staffAdvances)],
      ['Owner Withdrawals (Non-OpEx)', fmt(pnl.separateItems.ownerWithdrawals)],
      ['Package Collections (Upfront)', fmt(pnl.separateItems.packageCollections)],
      ['Package Redemptions', fmt(pnl.separateItems.packageRedemptions)],
      ['Outstanding Package Obligations', fmt(pnl.separateItems.outstandingPackageObligations)],
    ],
    theme: 'striped',
    headStyles: { fillColor: [55, 65, 81], textColor: 255 },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: { 1: { halign: 'right' } },
  });

  doc.save(`SalonLedger_PnL_${pnl.startDate}_to_${pnl.endDate}.pdf`);
}

export function exportRowsToExcel(
  sheetName: string,
  fileName: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): void {
  const safeRows = rows.map((row) =>
    row.map((cell) => (typeof cell === 'number' ? cell : sanitizeCsvCell(cell)))
  );
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...safeRows]);
  ws['!cols'] = headers.map(() => ({ wch: 18 }));
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName);
}

export function savedReportToPnLBreakdown(report: SavedPnLReport): PnLBreakdown {
  return {
    scopeLabel: report.branchName,
    startDate: report.startDate,
    endDate: report.endDate,
    monthKeys: [report.monthKey],
    hasValidatedRevenue: report.hasValidatedRevenue,
    revenue: {
      serviceRevenue: report.totalRevenue,
      otherRevenue: 0,
      totalRevenue: report.totalRevenue,
    },
    expenses: {
      rent: report.rent,
      maintenance: report.maintenance,
      royalty: report.royalty,
      salaries: report.salaries,
      incentives: report.incentives,
      powerBill: report.powerBill,
      products: report.products,
      marketing: report.marketing,
      salonExpenses: report.salonExpenses,
      totalOperatingExpenses: report.totalOperatingExpenses,
    },
    expenseBreakdownMeta: {
      baseSalaries: report.baseSalaries,
      otIncentives: report.otIncentives,
      packageIncentives: report.packageIncentives,
      staffTips: report.staffTips,
    },
    operatingProfit: report.operatingProfit,
    operatingMarginPct: report.operatingMarginPct,
    separateItems: {
      staffTips: report.staffTips,
      staffAdvances: report.staffAdvances,
      ownerWithdrawals: report.ownerWithdrawals,
      packageCollections: report.packageCollections,
      packageRedemptions: report.packageRedemptions,
      outstandingPackageObligations: report.outstandingPackageObligations,
    },
  };
}

export function exportSavedPnLReportsToExcel(reports: SavedPnLReport[]): void {
  const headers = [
    'Month',
    'Branch',
    'Total Revenue (INR)',
    'Rent',
    'Maintenance',
    'Royalty',
    'Salaries',
    'Incentives + Tips',
    'Power Bill',
    'Products (10%)',
    'Marketing',
    'Salon Expenses',
    'Total OpEx',
    'Operating Profit',
    'Margin %',
    'Run By',
    'Saved At',
  ];
  const rows = reports.map((r) => [
    r.monthKey,
    r.branchName,
    r.hasValidatedRevenue ? r.totalRevenue : 0,
    r.rent,
    r.maintenance,
    r.royalty,
    r.salaries,
    r.incentives,
    r.powerBill,
    r.products,
    r.marketing,
    r.salonExpenses,
    r.totalOperatingExpenses,
    r.operatingProfit ?? 'Unavailable',
    r.operatingMarginPct !== null ? Number(r.operatingMarginPct.toFixed(1)) : '—',
    r.runByName,
    r.updatedAt.slice(0, 10),
  ]);
  exportRowsToExcel('P&L Reports', 'SalonLedger_Saved_PnL_Reports.xlsx', headers, rows);
}

