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
    primary: 'bg-[#32545E] text-white hover:bg-[#27434B] focus-visible:outline-[#32545E]',
    secondary:
      'bg-white text-[#0F172A] border border-[#CBD5E1] hover:bg-[#FAF5DE]/60 focus-visible:outline-[#32545E]',
    ghost: 'text-[#475569] hover:text-[#0F172A] hover:bg-[#FAF5DE]',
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
      <label htmlFor={htmlFor} className="block text-xs font-medium text-[#334155]">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-[#B91C1C]">{error}</p>
      ) : hint ? (
        <p className="text-xs text-[#64748B]">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputClass =
  'w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-base lg:text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#32545E] focus:ring-2 focus:ring-[#32545E]/20 focus:outline-none min-h-[44px] lg:min-h-[42px]';

export function Surface({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('rounded-2xl border border-[#E6E2D6] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]', className)}>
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
          'w-full rounded-t-2xl sm:rounded-2xl bg-white border border-[#E6E2D6] max-h-[90vh] overflow-y-auto shadow-lg',
          maxWidthClass
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E6E2D6] bg-[#FBF9F2] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">{title}</h2>
            {description ? (
              <p className="mt-0.5 text-xs text-[#64748B]">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#FAF5DE] hover:text-[#0F172A] cursor-pointer"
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
    info: 'bg-[#FAF5DE]/70 border-[#EDE3B4] text-[#334155]',
    success: 'bg-[#EAF0F2] border-[#BFD0D5] text-[#27434B]',
    warn: 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]',
    error: 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]',
  };
  return (
    <div className={cn('rounded-xl border px-4 py-3 text-sm', styles[tone])}>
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
      <p className="text-sm font-medium text-[#0F172A]">{title}</p>
      <p className="mt-1 text-xs text-[#64748B] max-w-md mx-auto">{description}</p>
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
