import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/utils.ts';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap shrink-0 rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const variants = {
    primary: 'bg-[#15803D] text-white hover:bg-[#166534] focus-visible:outline-[#15803D]',
    secondary:
      'bg-white text-[#111827] border border-[#D1D5DB] hover:bg-[#F8FAFC] focus-visible:outline-[#15803D]',
    ghost: 'text-[#4B5563] hover:text-[#111827] hover:bg-[#F1F5F9]',
    danger: 'bg-[#B91C1C] text-white hover:bg-[#991B1B] focus-visible:outline-[#B91C1C]',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[40px] lg:min-h-[36px]',
    md: 'px-4 py-2 text-sm min-h-[44px] lg:min-h-[42px]',
  };
  return <button type={type} className={cn(base, variants[variant], sizes[size], className)} {...props} />;
}

interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}

export function Field({ label, htmlFor, hint, error, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-[#374151]">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-[#B91C1C]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#6B7280]">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputClass =
  'w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-base lg:text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15 focus:outline-none min-h-[44px] lg:min-h-[42px]';

export function Surface({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('rounded-xl border border-[#E5E7EB] bg-white', className)}>
      {children}
    </div>
  );
}

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  maxWidthClass = 'max-w-lg',
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111827]/40 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full rounded-t-2xl sm:rounded-xl bg-white border border-[#E5E7EB] max-h-[90vh] overflow-y-auto',
          maxWidthClass
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#111827]">{title}</h2>
            {description ? (
              <p className="mt-0.5 text-xs text-[#6B7280]">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onClose} maxWidthClass="max-w-md">
      <p className="text-sm text-[#4B5563] leading-relaxed">{message}</p>
      <div className="mt-5 flex items-center justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant={destructive ? 'danger' : 'primary'} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function NoticeBanner({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'error' | 'success' | 'warn';
  children: React.ReactNode;
}) {
  const styles = {
    info: 'bg-[#F8FAFC] border-[#E5E7EB] text-[#374151]',
    success: 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]',
    warn: 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]',
    error: 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]',
  };
  return (
    <div className={cn('rounded-lg border px-4 py-3 text-sm', styles[tone])}>
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="text-sm font-medium text-[#111827]">{title}</p>
      <p className="mt-1 text-xs text-[#6B7280] max-w-md mx-auto">{description}</p>
      {actionLabel && onAction ? (
        <div className="mt-4">
          <Button size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
