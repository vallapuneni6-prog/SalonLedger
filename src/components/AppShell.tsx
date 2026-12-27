import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Award,
  Banknote,
  Building2,
  Calculator,
  CalendarCheck,
  FileBarChart2,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptIndianRupee,
  Users,
  X,
} from 'lucide-react';
import type { AppSection, User } from '../types.ts';
import { cn } from '../lib/utils.ts';
import { apiRequest, setMemoryToken } from '../lib/api.ts';
import type { DemoAccount } from './AuthScreen.tsx';
import { Button, Field, inputClass, Modal, NoticeBanner } from './ui.tsx';

interface NavItem {
  id: AppSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  ownerOnly?: boolean;
  managerOnly?: boolean;
  group: 'primary' | 'admin';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard, group: 'primary' },
  { id: 'daily-sale', label: 'Daily Sale', shortLabel: 'Sale', icon: Banknote, ownerOnly: true, group: 'primary' },
  { id: 'attendance', label: 'Attendance', shortLabel: 'Attend.', icon: CalendarCheck, ownerOnly: true, group: 'primary' },
  { id: 'expenses', label: 'Expenses', shortLabel: 'Expenses', icon: ReceiptIndianRupee, ownerOnly: true, group: 'primary' },
  { id: 'tips', label: 'Staff Tips', shortLabel: 'Tips', icon: HandCoins, ownerOnly: true, group: 'primary' },
  { id: 'incentives', label: 'Package Incentives', shortLabel: 'Incentives', icon: Award, ownerOnly: true, group: 'primary' },
  { id: 'run-pnl', label: 'Run P & L', shortLabel: 'Run P&L', icon: Calculator, ownerOnly: true, group: 'admin' },
  { id: 'pnl', label: 'P&L Reports', shortLabel: 'P&L', icon: FileBarChart2, ownerOnly: true, group: 'admin' },
  { id: 'branches', label: 'Branches & Managers', shortLabel: 'Branches', icon: Building2, ownerOnly: true, group: 'admin' },
  { id: 'staff', label: 'Staff Directory', shortLabel: 'Staff', icon: Users, managerOnly: true, group: 'admin' },
];

interface AppShellProps {
  user: User;
  allowDemoLogin: boolean;
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  onSwitchUser: (user: User) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function AppShell({
  user,
  allowDemoLogin,
  activeSection,
  onSelectSection,
  onSwitchUser,
  onSignOut,
  children,
}: AppShellProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwStatus, setPwStatus] = useState<{ tone: 'success' | 'error'; msg: string } | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  const visibleItems = NAV_ITEMS.filter(
    (item) => (!item.ownerOnly || user.role === 'OWNER') && (!item.managerOnly || user.role === 'MANAGER')
  );
  const primaryItems = visibleItems.filter((i) => i.group === 'primary');
  const adminItems = visibleItems.filter((i) => i.group === 'admin');
  const activeItem = visibleItems.find((i) => i.id === activeSection) ?? visibleItems[0];

  const openSwitchModal = async () => {
    setSwitchError(null);
    setSwitchOpen(true);
    try {
      const res = await apiRequest<{ accounts: DemoAccount[] }>('/api/auth/demo-accounts');
      setAccounts(res.accounts);
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Unable to load accounts.');
    }
  };

  const handleSwitchTo = async (accountId: string) => {
    setSwitchingId(accountId);
    setSwitchError(null);
    try {
      const res = await apiRequest<{ user: User; token: string }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ userId: accountId }),
      });
      setMemoryToken(res.token);
      setSwitchOpen(false);
      setMoreOpen(false);
      onSwitchUser(res.user);
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Unable to switch account.');
    } finally {
      setSwitchingId(null);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwSaving(true);
    setPwStatus(null);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setPwStatus({ tone: 'success', msg: 'Your password has been updated.' });
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setPwStatus({ tone: 'error', msg: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#E5E7EB] bg-white">
        <div className="h-16 px-6 flex items-center border-b border-[#E5E7EB]">
          <button
            type="button"
            onClick={() => onSelectSection('dashboard')}
            className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap cursor-pointer"
          >
            SalonLedger
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div className="space-y-0.5">
            <p className="px-3 pb-1.5 text-[11px] font-medium text-[#6B7280]">Operations</p>
            {primaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === activeSection;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className={cn(
                    'w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer',
                    isActive
                      ? 'bg-[#F0FDF4] text-[#166534]'
                      : 'text-[#4B5563] hover:bg-[#F8FAFC] hover:text-[#111827]'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          {adminItems.length > 0 ? (
            <div className="space-y-0.5">
              <p className="px-3 pb-1.5 text-[11px] font-medium text-[#6B7280]">
                {user.role === 'OWNER' ? 'Finance & Admin' : 'Team'}
              </p>
              {adminItems.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activeSection;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectSection(item.id)}
                    className={cn(
                      'w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer',
                      isActive
                        ? 'bg-[#F0FDF4] text-[#166534]'
                        : 'text-[#4B5563] hover:bg-[#F8FAFC] hover:text-[#111827]'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </nav>

        <div className="border-t border-[#E5E7EB] p-4 space-y-2.5">
          <div className="text-xs">
            <p className="font-medium text-[#111827] truncate">{user.fullName}</p>
            <p className="text-[#6B7280] truncate">
              {user.role === 'OWNER' ? 'Owner' : 'Branch Manager'} · {user.email}
            </p>
          </div>
          {allowDemoLogin ? (
            <button
              type="button"
              onClick={openSwitchModal}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] px-2.5 py-2 text-xs font-medium text-[#166534] hover:bg-[#DCFCE7] cursor-pointer"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Switch Role / Account
            </button>
          ) : null}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPwStatus(null);
                setPwOpen(true);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (compact single row) */}
        <header className="sticky top-0 z-30 h-13 lg:h-16 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-md px-4 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden font-display text-base font-bold text-[#111827] whitespace-nowrap shrink-0">
              SalonLedger
            </span>
            <span className="lg:hidden text-[#D1D5DB]" aria-hidden="true">/</span>
            <h1 className="text-sm lg:text-base font-semibold text-[#111827] truncate">
              {activeItem.label}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-[#6B7280] whitespace-nowrap">
              {user.role === 'OWNER' ? 'Owner · All Branches' : 'Manager · Assigned Branch'} · INR
            </span>
            {allowDemoLogin ? (
              <button
                type="button"
                onClick={openSwitchModal}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F8FAFC] whitespace-nowrap cursor-pointer"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Switch Role
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="lg:hidden inline-flex items-center justify-center h-9 w-9 rounded-lg text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main
          className={cn(
            'flex-1 px-4 py-4 lg:px-8 lg:py-6 max-w-[1440px] w-full mx-auto min-w-0',
            user.role === 'MANAGER' && activeSection === 'dashboard'
              ? 'pb-28 lg:pb-6'
              : 'pb-24 lg:pb-10'
          )}
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (hidden on Manager Dashboard where Totals Footer Tabs live) */}
      {!(user.role === 'MANAGER' && activeSection === 'dashboard') ? (
        <nav
          aria-label="Mobile navigation"
          className={cn(
            'lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#E5E7EB] bg-white/95 backdrop-blur-md grid px-1 pb-safe',
            visibleItems.length <= 2 ? 'grid-cols-3' : 'grid-cols-5'
          )}
        >
          {visibleItems.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeSection;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={cn(
                  'flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer h-16 min-h-[44px]',
                  isActive ? 'text-[#15803D]' : 'text-[#6B7280]'
                )}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate max-w-full px-1">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-[#6B7280] cursor-pointer h-16 min-h-[44px]"
          >
            <Menu className="h-4 w-4" />
            <span>More</span>
          </button>
        </nav>
      ) : null}

      {/* Mobile Drawer Sheet */}
      {moreOpen ? (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#111827]/40 flex justify-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] bg-white h-full border-l border-[#E5E7EB] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 border-b border-[#E5E7EB] flex items-center justify-between">
              <span className="font-display text-base font-bold text-[#111827]">Menu</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activeSection;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectSection(item.id);
                      setMoreOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium min-h-[44px]',
                      isActive
                        ? 'bg-[#F0FDF4] text-[#166534]'
                        : 'text-[#374151] hover:bg-[#F8FAFC]'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="border-t border-[#E5E7EB] p-4 space-y-2.5">
              <div className="text-xs">
                <p className="font-medium text-[#111827]">{user.fullName}</p>
                <p className="text-[#6B7280]">{user.role} · {user.email}</p>
              </div>
              {allowDemoLogin ? (
                <Button size="sm" variant="primary" className="w-full" onClick={openSwitchModal}>
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  Switch Role / Account
                </Button>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setMoreOpen(false);
                    setPwStatus(null);
                    setPwOpen(true);
                  }}
                >
                  Password
                </Button>
                <Button size="sm" variant="secondary" onClick={onSignOut}>
                  Sign out
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Switch Role Modal */}
      <Modal
        open={switchOpen}
        title="Switch Local Role / Account"
        description="Jump between Owner and any Manager account to test branch-scoped workflows."
        onClose={() => setSwitchOpen(false)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3">
          {switchError ? <NoticeBanner tone="error">{switchError}</NoticeBanner> : null}
          <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-lg overflow-hidden">
            {accounts.map((acc) => {
              const isCurrent = acc.id === user.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  disabled={switchingId !== null || isCurrent}
                  onClick={() => handleSwitchTo(acc.id)}
                  className={cn(
                    'w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors',
                    isCurrent
                      ? 'bg-[#F0FDF4]'
                      : 'bg-white hover:bg-[#F8FAFC] cursor-pointer'
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#111827] truncate">{acc.fullName}</p>
                    <p className="text-xs text-[#6B7280] truncate">
                      {acc.role === 'OWNER' ? 'Owner' : 'Manager'} ·{' '}
                      {acc.branchNames.join(', ') || 'No branch assigned'}
                    </p>
                  </div>
                  {isCurrent ? (
                    <span className="text-xs font-medium text-[#15803D] whitespace-nowrap">Current</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] whitespace-nowrap">
                      {switchingId === acc.id ? 'Switching…' : 'Open'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        open={pwOpen}
        title="Change Password"
        description="Update the password for your signed-in account."
        onClose={() => setPwOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handlePasswordChange} className="space-y-4">
          {pwStatus ? <NoticeBanner tone={pwStatus.tone}>{pwStatus.msg}</NoticeBanner> : null}
          <Field label="Current Password" htmlFor="cp-current">
            <input
              id="cp-current"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="New Password" htmlFor="cp-new" hint="Minimum 8 characters.">
            <input
              id="cp-new"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPwOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pwSaving}>
              {pwSaving ? 'Updating...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
