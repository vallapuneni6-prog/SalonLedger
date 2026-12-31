import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Banknote,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HandCoins,
  ReceiptIndianRupee,
  Wallet,
  X,
} from 'lucide-react';
import type { Branch, ExpenseCategory, IncentiveSetting, StaffMember } from '../types.ts';
import { apiRequest } from '../lib/api.ts';
import { formatINR } from '../lib/format.ts';
import { cn } from '../lib/utils.ts';
import { ManagerTaskModals, type QuickTaskModalId } from './ManagerTaskModals.tsx';
import { Button, NoticeBanner, Surface } from './ui.tsx';

interface ManagerSummary {
  branchId: string;
  today: string;
  activeStaffCount: number;
  presentToday: number;
  weekOffToday: number;
  leaveToday: number;
  otToday: number;
  monthOtHoursTotal: number;
  monthOtIncentiveTotal: number;
  monthSalaryAfterLeave: number;
  monthTotalSalariesTillDate: number;
  monthTotalSales: number;
  monthDailySaleCount: number;
  monthCashReceivedTotal: number;
  monthCashExpensesTotal: number;
  openingBalance: number;
  openingBalanceSet: boolean;
  availableCashInCounter: number;
  monthExpensesTotal: number;
  monthTipsTotal: number;
  monthIncentivesTotal: number;
  unmarkedCount: number;
  todayDailySaleCount: number;
  todayExpensesCount: number;
  todayTipsCount: number;
  todayIncentivesCount: number;
}

type TotalTab = 'sale' | 'expenses' | 'salaries';

interface ChecklistTask {
  id: QuickTaskModalId;
  label: string;
  hint: string;
  actionLabel: string;
  allowSkipNone: boolean;
  autoDone: boolean;
  autoNote: string;
  icon: typeof Banknote;
}

function checklistStorageKey(branchId: string, date: string): string {
  return `salonledger_closing_v1_${branchId}_${date}`;
}

export function ManagerDashboard({
  branches,
  staff,
  expenseCategories,
  incentiveSettings,
}: {
  branches: Branch[];
  staff: StaffMember[];
  expenseCategories: ExpenseCategory[];
  incentiveSettings: IncentiveSetting[];
}) {
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [summary, setSummary] = useState<ManagerSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openTask, setOpenTask] = useState<QuickTaskModalId | null>(null);
  const [activeTotalTab, setActiveTotalTab] = useState<TotalTab | null>(null);
  const [manualDoneIds, setManualDoneIds] = useState<QuickTaskModalId[]>([]);
  const [showCompleted, setShowCompleted] = useState(false);

  useEffect(() => {
    if (!branchId && branches[0]?.id) {
      setBranchId(branches[0].id);
    }
  }, [branches, branchId]);

  const loadSummary = useCallback(async () => {
    if (!branchId) return;
    setError(null);
    try {
      const res = await apiRequest<ManagerSummary>(
        `/api/manager-summary?branchId=${encodeURIComponent(branchId)}`
      );
      setSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load branch summary.');
    }
  }, [branchId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (!summary?.branchId || !summary.today) return;
    try {
      const raw = window.localStorage.getItem(checklistStorageKey(summary.branchId, summary.today));
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(parsed)) {
        setManualDoneIds(parsed.filter((v): v is QuickTaskModalId => typeof v === 'string'));
      } else {
        setManualDoneIds([]);
      }
    } catch {
      setManualDoneIds([]);
    }
  }, [summary?.branchId, summary?.today]);

  const persistManualDone = (next: QuickTaskModalId[]) => {
    setManualDoneIds(next);
    if (!summary?.branchId || !summary.today) return;
    try {
      window.localStorage.setItem(
        checklistStorageKey(summary.branchId, summary.today),
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const markManualDone = (id: QuickTaskModalId) => {
    if (manualDoneIds.includes(id)) return;
    persistManualDone([...manualDoneIds, id]);
  };

  const undoManualDone = (id: QuickTaskModalId) => {
    persistManualDone(manualDoneIds.filter((x) => x !== id));
  };

  const tasks = useMemo<ChecklistTask[]>(() => {
    const saleCount = summary?.todayDailySaleCount ?? 0;
    const unmarked = summary?.unmarkedCount ?? 0;
    const activeCount = summary?.activeStaffCount ?? 0;
    const expCount = summary?.todayExpensesCount ?? 0;
    const tipCount = summary?.todayTipsCount ?? 0;
    const incCount = summary?.todayIncentivesCount ?? 0;

    return [
      {
        id: 'daily-sale',
        label: 'Daily Sale',
        hint: 'Enter today’s total sale and cash received before closing.',
        actionLabel: 'Enter Daily Sale',
        allowSkipNone: false,
        autoDone: Boolean(summary && saleCount > 0),
        autoNote: saleCount > 0 ? `${saleCount} ${saleCount === 1 ? 'entry' : 'entries'} logged today` : '',
        icon: Banknote,
      },
      {
        id: 'attendance',
        label: 'Mark Attendance',
        hint:
          activeCount === 0
            ? 'No active staff in this branch.'
            : `${unmarked} of ${activeCount} staff still unmarked for today.`,
        actionLabel: 'Mark Attendance',
        allowSkipNone: false,
        autoDone: Boolean(summary && (activeCount === 0 || unmarked === 0)),
        autoNote:
          activeCount === 0
            ? 'No active staff'
            : `${summary?.presentToday ?? 0}/${activeCount} marked today`,
        icon: CalendarCheck,
      },
      {
        id: 'expenses',
        label: 'Add Expenses',
        hint: 'Log one or more daily branch expenses with descriptions.',
        actionLabel: 'Add Expenses',
        allowSkipNone: true,
        autoDone: Boolean(summary && expCount > 0),
        autoNote: expCount > 0 ? `${expCount} ${expCount === 1 ? 'expense' : 'expenses'} logged today` : '',
        icon: ReceiptIndianRupee,
      },
      {
        id: 'tips',
        label: 'Record Tips',
        hint: 'Record one or more customer tips collected by staff today.',
        actionLabel: 'Record Tips',
        allowSkipNone: true,
        autoDone: Boolean(summary && tipCount > 0),
        autoNote: tipCount > 0 ? `${tipCount} ${tipCount === 1 ? 'tip' : 'tips'} logged today` : '',
        icon: HandCoins,
      },
      {
        id: 'incentives',
        label: 'Pkg Incentives',
        hint: 'Log one or more package sales for staff incentives today.',
        actionLabel: 'Log Incentives',
        allowSkipNone: true,
        autoDone: Boolean(summary && incCount > 0),
        autoNote: incCount > 0 ? `${incCount} ${incCount === 1 ? 'sale' : 'sales'} logged today` : '',
        icon: Award,
      },
    ];
  }, [summary]);

  const enrichedTasks = useMemo(
    () =>
      tasks.map((t) => {
        const isManual = manualDoneIds.includes(t.id);
        return {
          ...t,
          isDone: t.autoDone || isManual,
          isManualOnly: !t.autoDone && isManual,
        };
      }),
    [tasks, manualDoneIds]
  );

  const pendingTasks = enrichedTasks.filter((t) => !t.isDone);
  const completedTasks = enrichedTasks.filter((t) => t.isDone);
  const currentTask = pendingTasks[0] ?? null;
  const upcomingTasks = pendingTasks.slice(1);
  const completedCount = completedTasks.length;
  const progressPct = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  const currentBranch = branches.find((b) => b.id === branchId);

  const handleTaskSaved = async (message: string, closeModal = true) => {
    setNotice(message);
    if (closeModal) {
      setOpenTask(null);
    }
    await loadSummary();
  };

  if (branches.length === 0) {
    return (
      <NoticeBanner tone="warn">
        No branch has been assigned to your account yet. Please contact the Salon Owner to assign a branch.
      </NoticeBanner>
    );
  }

  const toggleTab = (tab: TotalTab) => {
    setActiveTotalTab((prev) => (prev === tab ? null : tab));
  };

  return (
    <div className="space-y-4 lg:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#32545E]">Quick Action Tasks</p>
          <h2 className="mt-0.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] truncate">
            {currentBranch?.name ?? 'Assigned Branch'}
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            {currentBranch?.code} · {currentBranch?.city} · Today {summary?.today ?? ''}
          </p>
        </div>

        {branches.length > 1 ? (
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-base lg:text-sm text-[#0F172A] min-h-[44px] lg:min-h-[42px]"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
      {notice ? <NoticeBanner tone="success">{notice}</NoticeBanner> : null}

      {/* Sequential Quick Action Tasks Checklist */}
      <Surface className="overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-[#E6E2D6]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#0F172A]">Closing Checklist</h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                {completedCount === tasks.length
                  ? 'All closing tasks completed. Everything is recorded on the Owner Dashboard.'
                  : 'Submit each task before closing. Submitted logs appear on the Owner Dashboard.'}
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-[#32545E] tabular-nums whitespace-nowrap shrink-0">
              {summary ? `${completedCount}/${tasks.length} done` : '—'}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#E6E2D6] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#32545E] transition-all duration-200"
              style={{ width: `${summary ? progressPct : 0}%` }}
            />
          </div>
        </div>

        {!summary ? (
          <div className="px-4 py-6 text-center text-xs text-[#64748B]">Loading today’s checklist…</div>
        ) : currentTask ? (
          <div className="divide-y divide-[#E6E2D6]">
            {/* Current Active Step (expanded) */}
            <div className="p-4 sm:p-5 bg-[#EAF0F2]/60">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#32545E] text-white text-xs font-semibold font-mono">
                  {completedCount + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-[#32545E]">Next task</p>
                  <h4 className="mt-0.5 text-base font-semibold text-[#0F172A]">
                    {currentTask.label}
                  </h4>
                  <p className="mt-0.5 text-xs text-[#475569]">{currentTask.hint}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setNotice(null);
                        setOpenTask(currentTask.id);
                      }}
                    >
                      <currentTask.icon className="h-4 w-4 shrink-0" />
                      <span>{currentTask.actionLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </Button>
                    {currentTask.allowSkipNone ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => markManualDone(currentTask.id)}
                      >
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>None today</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {/* Remaining Pending Tasks */}
            {upcomingTasks.length > 0 ? (
              <div className="divide-y divide-[#E6E2D6]">
                {upcomingTasks.map((task, idx) => {
                  const Icon = task.icon;
                  return (
                    <div
                      key={task.id}
                      className="px-4 py-3 sm:px-5 flex items-center justify-between gap-3 bg-white"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setNotice(null);
                          setOpenTask(task.id);
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer min-h-[40px]"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] text-[11px] font-mono text-[#64748B]">
                          {completedCount + idx + 2}
                        </span>
                        <Icon className="h-4 w-4 text-[#64748B] shrink-0" />
                        <span className="text-sm font-medium text-[#334155] truncate">
                          {task.label}
                        </span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {task.allowSkipNone ? (
                          <button
                            type="button"
                            onClick={() => markManualDone(task.id)}
                            className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[#64748B] hover:bg-[#FAF5DE] hover:text-[#0F172A] cursor-pointer min-h-[36px]"
                          >
                            Skip
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            setNotice(null);
                            setOpenTask(task.id);
                          }}
                          className="p-2 rounded-md text-[#64748B] hover:bg-[#FAF5DE] cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                          aria-label={`Open ${task.label}`}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="p-4 sm:p-5 bg-[#EAF0F2]/60 flex items-center gap-3">
            <CheckCircle2 className="h-6 w-6 text-[#32545E] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#27434B]">Ready to close salon</p>
              <p className="text-xs text-[#32545E]">
                Every closing task for {summary.today} is complete and recorded on the Owner Dashboard.
              </p>
            </div>
          </div>
        )}

        {/* Collapsed Completed Tasks Toggle */}
        {summary && completedTasks.length > 0 ? (
          <div className="border-t border-[#E6E2D6]">
            <button
              type="button"
              onClick={() => setShowCompleted((v) => !v)}
              className="w-full px-4 py-3 sm:px-5 flex items-center justify-between gap-2 text-xs font-medium text-[#64748B] hover:bg-[#FBF9F2] cursor-pointer min-h-[44px]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[#32545E]" />
                <span>Completed ({completedTasks.length})</span>
              </span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 transition-transform duration-150',
                  showCompleted && 'rotate-180'
                )}
              />
            </button>
            {showCompleted ? (
              <div className="divide-y divide-[#E6E2D6] border-t border-[#E6E2D6] bg-[#FBF9F2]">
                {completedTasks.map((task) => (
                  <div
                    key={task.id}
                    className="px-4 py-2.5 sm:px-5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CheckCircle2 className="h-4 w-4 text-[#32545E] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm text-[#475569] line-through truncate">{task.label}</p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {task.autoNote || 'Marked none today'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {task.isManualOnly ? (
                        <button
                          type="button"
                          onClick={() => undoManualDone(task.id)}
                          className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[#64748B] hover:bg-white hover:text-[#0F172A] cursor-pointer min-h-[36px]"
                        >
                          Undo
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setNotice(null);
                          setOpenTask(task.id);
                        }}
                        className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[#32545E] hover:bg-white cursor-pointer min-h-[36px]"
                      >
                        {task.id === 'attendance' ? 'Update' : 'Add'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Surface>

      {/* Expandable Breakdown Drawer for Active Footer Tab */}
      {activeTotalTab && summary ? (
        <div
          className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-20 px-3 pb-2 lg:static lg:px-0 lg:pb-0"
          role="region"
          aria-label="Selected total breakdown"
        >
          <Surface className="p-4 shadow-lg lg:shadow-none border-[#BFD0D5] bg-white">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#32545E]">
                  {activeTotalTab === 'sale'
                    ? 'Sale (till date)'
                    : activeTotalTab === 'expenses'
                      ? 'Expenses (till date)'
                      : 'Salaries (till date)'}
                </p>
                <p className="mt-0.5 font-mono text-xl font-semibold text-[#0F172A] tabular-nums">
                  {activeTotalTab === 'sale'
                    ? formatINR(summary.monthTotalSales)
                    : activeTotalTab === 'expenses'
                      ? formatINR(summary.monthExpensesTotal)
                      : formatINR(summary.monthTotalSalariesTillDate)}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {activeTotalTab === 'sale'
                    ? `${summary.monthDailySaleCount} daily sale ${summary.monthDailySaleCount === 1 ? 'entry' : 'entries'} · Cash received ${formatINR(summary.monthCashReceivedTotal)}`
                    : activeTotalTab === 'expenses'
                      ? `Cash expenses: ${formatINR(summary.monthCashExpensesTotal)} · Counter balance: ${formatINR(summary.availableCashInCounter)}`
                      : `Net salary ${formatINR(summary.monthSalaryAfterLeave)} + Incentives ${formatINR(summary.monthIncentivesTotal + summary.monthOtIncentiveTotal)} + Tips ${formatINR(summary.monthTipsTotal)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTotalTab(null)}
                className="p-2 -mr-1 -mt-1 rounded-lg text-[#64748B] hover:bg-[#FAF5DE] cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close breakdown"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-[11px] text-[#64748B]">Full logs are recorded in Owner Dashboard.</p>
              {activeTotalTab === 'sale' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setActiveTotalTab(null);
                    setOpenTask('daily-sale');
                  }}
                >
                  <span>Add Daily Sale</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : activeTotalTab === 'expenses' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setActiveTotalTab(null);
                    setOpenTask('expenses');
                  }}
                >
                  <span>Add Expense</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>
          </Surface>
        </div>
      ) : null}

      {/* App-style Footer Tabs: Sale (till date), Expenses (till date), Salaries (till date) */}
      <div
        role="tablist"
        aria-label="Monthly totals till date"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-[#E6E2D6] bg-white/95 backdrop-blur-md pb-safe lg:sticky lg:bottom-0 lg:mt-2 lg:rounded-xl lg:border lg:overflow-hidden"
      >
        <div className="grid grid-cols-3 divide-x divide-[#E6E2D6]">
          {(
            [
              {
                id: 'sale' as const,
                label: 'Sale (till date)',
                value: summary ? formatINR(summary.monthTotalSales) : '—',
                icon: Banknote,
              },
              {
                id: 'expenses' as const,
                label: 'Expenses (till date)',
                value: summary ? formatINR(summary.monthExpensesTotal) : '—',
                icon: ReceiptIndianRupee,
              },
              {
                id: 'salaries' as const,
                label: 'Salaries (till date)',
                value: summary ? formatINR(summary.monthTotalSalariesTillDate) : '—',
                icon: Wallet,
              },
            ]
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTotalTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => toggleTab(tab.id)}
                className={cn(
                  'relative flex flex-col items-center justify-center px-1.5 py-2 min-h-[60px] lg:min-h-[68px] transition-colors cursor-pointer min-w-0',
                  isActive
                    ? 'bg-[#EAF0F2] text-[#32545E]'
                    : 'bg-white text-[#475569] hover:bg-[#FBF9F2]'
                )}
              >
                {isActive ? (
                  <span
                    className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#32545E]"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium whitespace-nowrap truncate max-w-full">
                  <Icon className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
                  <span className="truncate">{tab.label}</span>
                </span>
                <span
                  className={cn(
                    'mt-0.5 font-mono text-xs sm:text-sm lg:text-base font-semibold tabular-nums truncate max-w-full',
                    isActive ? 'text-[#32545E]' : 'text-[#0F172A]'
                  )}
                >
                  {tab.value}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Quick Action Task Submission Modals */}
      <ManagerTaskModals
        openTask={openTask}
        branchId={branchId}
        today={summary?.today ?? ''}
        staff={staff}
        expenseCategories={expenseCategories}
        incentiveSettings={incentiveSettings}
        onClose={() => setOpenTask(null)}
        onSaved={handleTaskSaved}
      />
    </div>
  );
}
