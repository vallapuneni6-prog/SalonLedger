/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type {
  AppSection,
  Branch,
  ExpenseCategory,
  IncentiveSetting,
  StaffMember,
  User,
} from './types.ts';
import { apiRequest, setMemoryToken } from './lib/api.ts';
import { AppShell } from './components/AppShell.tsx';
import { AttendanceView } from './components/AttendanceView.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { BranchesView } from './components/BranchesView.tsx';
import { DailySaleView } from './components/DailySaleView.tsx';
import { ExpensesView } from './components/ExpensesView.tsx';
import { IncentivesView } from './components/IncentivesView.tsx';
import { ManagerDashboard } from './components/ManagerDashboard.tsx';
import { OwnerDashboard } from './components/OwnerDashboard.tsx';
import { PnLView } from './components/PnLView.tsx';
import { RunPnLView } from './components/RunPnLView.tsx';
import { StaffView } from './components/StaffView.tsx';
import { TipsView } from './components/TipsView.tsx';

interface WorkspacePayload {
  user: User;
  branches: Branch[];
  staff: StaffMember[];
  expenseCategories: ExpenseCategory[];
  incentiveSettings: IncentiveSetting[];
  users: User[];
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [allowDemoLogin, setAllowDemoLogin] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [section, setSection] = useState<AppSection>('dashboard');
  const [runPnLTarget, setRunPnLTarget] = useState<{ branchId?: string; monthKey?: string } | null>(null);
  const [pnlSavedBanner, setPnlSavedBanner] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    const payload = await apiRequest<WorkspacePayload>('/api/workspace');
    setWorkspace(payload);
    setUser(payload.user);
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const status = await apiRequest<{
          needsInitialSetup: boolean;
          allowDemoLogin?: boolean;
        }>('/api/auth/status');
        if (!active) return;
        setNeedsInitialSetup(status.needsInitialSetup);
        setAllowDemoLogin(Boolean(status.allowDemoLogin));

        if (!status.needsInitialSetup) {
          try {
            const payload = await apiRequest<WorkspacePayload>('/api/workspace');
            if (!active) return;
            setWorkspace(payload);
            setUser(payload.user);
          } catch {
            // Not signed in yet — show sign in screen
          }
        }
      } finally {
        if (active) setBooting(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, []);

  const handleAuthenticated = async (authedUser: User) => {
    setUser(authedUser);
    setNeedsInitialSetup(false);
    setSection('dashboard');
    await loadWorkspace();
  };

  const handleSignOut = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network issues on logout
    }
    setMemoryToken(null);
    setUser(null);
    setWorkspace(null);
    setSection('dashboard');
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <p className="text-sm text-[#4B5563]">Loading SalonLedger…</p>
      </div>
    );
  }

  if (!user || !workspace) {
    return (
      <AuthScreen
        needsInitialSetup={needsInitialSetup}
        allowDemoLogin={allowDemoLogin}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const isOwner = user.role === 'OWNER';

  const renderSection = () => {
    const ownerDash = (
      <OwnerDashboard
        branches={workspace.branches}
        users={workspace.users}
        onNavigate={setSection}
      />
    );
    const managerDash = (
      <ManagerDashboard
        branches={workspace.branches}
        staff={workspace.staff}
        expenseCategories={workspace.expenseCategories}
        incentiveSettings={workspace.incentiveSettings}
      />
    );
    switch (section) {
      case 'dashboard':
        return isOwner ? ownerDash : managerDash;
      case 'daily-sale':
        return isOwner ? (
          <DailySaleView user={user} branches={workspace.branches} />
        ) : (
          managerDash
        );
      case 'attendance':
        return isOwner ? (
          <AttendanceView
            user={user}
            branches={workspace.branches}
            staff={workspace.staff}
          />
        ) : (
          managerDash
        );
      case 'expenses':
        return isOwner ? (
          <ExpensesView
            user={user}
            branches={workspace.branches}
            categories={workspace.expenseCategories}
            onCategoriesUpdated={loadWorkspace}
          />
        ) : (
          managerDash
        );
      case 'tips':
        return isOwner ? (
          <TipsView
            user={user}
            branches={workspace.branches}
            staff={workspace.staff}
          />
        ) : (
          managerDash
        );
      case 'incentives':
        return isOwner ? (
          <IncentivesView
            user={user}
            branches={workspace.branches}
            staff={workspace.staff}
            settings={workspace.incentiveSettings}
            onSettingsUpdated={loadWorkspace}
          />
        ) : (
          managerDash
        );
      case 'run-pnl':
        return isOwner ? (
          <RunPnLView
            branches={workspace.branches}
            initialBranchId={runPnLTarget?.branchId ?? null}
            initialMonthKey={runPnLTarget?.monthKey ?? null}
            onReportSaved={(report, isUpdate) => {
              setPnlSavedBanner(
                `${isUpdate ? 'Updated' : 'Saved'} P&L report for ${report.branchName} (${report.monthKey}).`
              );
              setRunPnLTarget(null);
              setSection('pnl');
            }}
          />
        ) : (
          managerDash
        );
      case 'pnl':
        return isOwner ? (
          <PnLView
            branches={workspace.branches}
            highlightBanner={pnlSavedBanner}
            onClearBanner={() => setPnlSavedBanner(null)}
            onRunNew={(branchId, monthKey) => {
              setRunPnLTarget(branchId || monthKey ? { branchId, monthKey } : null);
              setSection('run-pnl');
            }}
          />
        ) : (
          managerDash
        );
      case 'branches':
        return isOwner ? (
          <BranchesView
            branches={workspace.branches}
            users={workspace.users}
            onReload={loadWorkspace}
          />
        ) : (
          managerDash
        );
      case 'staff':
        return isOwner ? (
          ownerDash
        ) : (
          <StaffView
            user={user}
            branches={workspace.branches}
            staff={workspace.staff}
            onReload={loadWorkspace}
          />
        );
      default:
        return null;
    }
  };

  return (
    <AppShell
      user={user}
      allowDemoLogin={allowDemoLogin}
      activeSection={section}
      onSelectSection={setSection}
      onSwitchUser={handleAuthenticated}
      onSignOut={handleSignOut}
    >
      {renderSection()}
    </AppShell>
  );
}
