import React, { useState } from 'react';
import {
  Award,
  Banknote,
  Building2,
  Calculator,
  CalendarCheck,
  FileBarChart2,
  HandCoins,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptIndianRupee,
  Users,
  X,
} from 'lucide-react';
import type { AppSection, User } from '../types.ts';
import { formatLoginLabel } from '../firebase.ts';
import { cn } from '../lib/utils.ts';
import { Button } from './ui.tsx';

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
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function AppShell({
  user,
  activeSection,
  onSelectSection,
  onSignOut,
  children,
}: AppShellProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter(
    (item) => (!item.ownerOnly || user.role === 'OWNER') && (!item.managerOnly || user.role === 'MANAGER')
  );
  const primaryItems = visibleItems.filter((i) => i.group === 'primary');
  const adminItems = visibleItems.filter((i) => i.group === 'admin');
  const activeItem = visibleItems.find((i) => i.id === activeSection) ?? visibleItems[0];

  return (
    <div className="min-h-screen bg-[#F6F4EC] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#E6E2D6] bg-white">
        <div className="h-16 px-5 flex items-center border-b border-[#E6E2D6]">
          <button
            type="button"
            onClick={() => onSelectSection('dashboard')}
            className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap cursor-pointer"
          >
            <span
              className="h-8 w-8 rounded-xl bg-[#32545E] flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <svg viewBox="0 0 28 28" fill="none" className="h-5 w-5 text-[#E5C97B]">
                <path
                  d="M14 4L23 9.2V18.8L14 24L5 18.8V9.2L14 4Z"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
                <path
                  d="M5 9.2L14 14.4L23 9.2"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                />
                <path
                  d="M14 14.4V24"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            SalonLedger
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div className="space-y-1">
            <p className="px-3 pb-1.5 text-[11px] font-medium text-[#64748B]">Operations</p>
            {primaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === activeSection;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className={cn(
                    'w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer',
                    isActive
                      ? 'bg-[#FAF5DE] text-[#32545E] border border-[#EDE3B4]'
                      : 'border border-transparent text-[#475569] hover:bg-[#FBF9F2] hover:text-[#0F172A]'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          {adminItems.length > 0 ? (
            <div className="space-y-1">
              <p className="px-3 pb-1.5 text-[11px] font-medium text-[#64748B]">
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
                      'w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer',
                      isActive
                        ? 'bg-[#FAF5DE] text-[#32545E] border border-[#EDE3B4]'
                        : 'border border-transparent text-[#475569] hover:bg-[#FBF9F2] hover:text-[#0F172A]'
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

        <div className="border-t border-[#E6E2D6] bg-[#FBF9F2] p-4 space-y-2.5">
          <div className="text-xs">
            <p className="font-medium text-[#0F172A] truncate">{user.fullName}</p>
            <p className="text-[#64748B] truncate">
              {user.role === 'OWNER' ? 'Owner' : 'Branch Manager'} · {formatLoginLabel(user)}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#B91C1C] transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (compact single row) */}
        <header className="sticky top-0 z-30 h-13 lg:h-16 border-b border-[#E6E2D6] bg-white/95 backdrop-blur-md px-4 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden font-display text-base font-bold text-[#0F172A] whitespace-nowrap shrink-0">
              SalonLedger
            </span>
            <span className="lg:hidden text-[#CBD5E1]" aria-hidden="true">/</span>
            <h1 className="text-sm lg:text-base font-semibold text-[#0F172A] truncate">
              {activeItem.label}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-[#64748B] whitespace-nowrap">
              {user.role === 'OWNER' ? 'Owner · All Branches' : 'Manager · Assigned Branch'} · INR
            </span>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="lg:hidden inline-flex items-center justify-center h-9 w-9 rounded-lg text-[#334155] hover:bg-[#FAF5DE] cursor-pointer"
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
            'lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#E6E2D6] bg-white/95 backdrop-blur-md grid px-1 pb-safe',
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
                  isActive ? 'text-[#32545E]' : 'text-[#64748B]'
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
            className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-[#64748B] cursor-pointer h-16 min-h-[44px]"
          >
            <Menu className="h-4 w-4" />
            <span>More</span>
          </button>
        </nav>
      ) : null}

      {/* Mobile Drawer Sheet */}
      {moreOpen ? (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#0F172A]/40 flex justify-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] bg-white h-full border-l border-[#E6E2D6] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 border-b border-[#E6E2D6] bg-[#FBF9F2] flex items-center justify-between">
              <span className="font-display text-base font-bold text-[#0F172A]">Menu</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#FAF5DE]"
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
                      'w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium min-h-[44px]',
                      isActive
                        ? 'bg-[#FAF5DE] text-[#32545E] border border-[#EDE3B4]'
                        : 'border border-transparent text-[#334155] hover:bg-[#FBF9F2]'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="border-t border-[#E6E2D6] bg-[#FBF9F2] p-4 space-y-2.5">
              <div className="text-xs">
                <p className="font-medium text-[#0F172A]">{user.fullName}</p>
                <p className="text-[#64748B]">{user.role === 'OWNER' ? 'Owner' : 'Branch Manager'} · {formatLoginLabel(user)}</p>
              </div>
              <Button size="sm" variant="secondary" className="w-full" onClick={onSignOut}>
                Sign out
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
