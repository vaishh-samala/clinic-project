import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import type { AppointmentStatus } from '../api/client';
import { STATUS_LABEL } from '../lib/format';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

// ---------- Buttons ----------

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variantClass: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white shadow-sm shadow-brand-700/25 hover:bg-brand-800 hover:shadow-md hover:shadow-brand-700/25 disabled:bg-brand-700/50 disabled:shadow-none',
  secondary: 'bg-white text-brand-800 border border-brand-200 hover:border-brand-300 hover:bg-brand-50 disabled:text-slate-400',
  ghost: 'text-slate-600 hover:bg-brand-50 hover:text-brand-800',
  danger: 'bg-white text-rose-700 border border-rose-200 hover:bg-rose-50',
};
const sizeClass: Record<Size, string> = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-6 text-base',
};

export function buttonClass(variant: Variant = 'primary', size: Size = 'md', extra = '') {
  return cx(
    'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all whitespace-nowrap',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed',
    variantClass[variant],
    sizeClass[size],
    extra
  );
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({ variant = 'primary', size = 'md', loading, className = '', disabled, children, ...rest }) => (
  <button className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
    {children}
  </button>
);

export const ButtonLink: React.FC<{ to: string; variant?: Variant; size?: Size; className?: string; children: React.ReactNode }> = ({
  to,
  variant = 'primary',
  size = 'md',
  className = '',
  children,
}) => (
  <Link to={to} className={buttonClass(variant, size, className)}>
    {children}
  </Link>
);

// ---------- Layout pieces ----------

export const Card: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <div className={cx('rounded-2xl border border-slate-200/70 bg-white shadow-card', className)}>{children}</div>
);

export const CardHeader: React.FC<{ title: React.ReactNode; action?: React.ReactNode; subtitle?: React.ReactNode }> = ({ title, action, subtitle }) => (
  <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
    <div>
      <h2 className="font-semibold text-slate-900">{title}</h2>
      {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export const PageHeader: React.FC<{ title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; back?: { to: string; label: string } }> = ({
  title,
  subtitle,
  action,
  back,
}) => (
  <div className="mb-6">
    {back && (
      <Link to={back.to} className="mb-2 inline-block text-sm text-slate-500 hover:text-slate-800">
        ← {back.label}
      </Link>
    )}
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[1.75rem]">{title}</h1>
        {subtitle && <p className="mt-1 text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  </div>
);

export const EmptyState: React.FC<{ title: string; text?: string; action?: React.ReactNode }> = ({ title, text, action }) => (
  <div className="px-6 py-10 text-center">
    <p className="font-medium text-slate-700">{title}</p>
    {text && <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">{text}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Spinner: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
    <Loader2 className="h-4 w-4 animate-spin" /> {label}
  </div>
);

export const Alert: React.FC<{ tone?: 'error' | 'success' | 'info'; children: React.ReactNode; onClose?: () => void }> = ({
  tone = 'error',
  children,
  onClose,
}) => {
  const styles = {
    error: 'border-rose-200 bg-rose-50 text-rose-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    info: 'border-slate-200 bg-slate-50 text-slate-700',
  }[tone];
  const Icon = tone === 'success' ? CheckCircle2 : AlertCircle;
  return (
    <div className={cx('flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm', styles)} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="flex-1">{children}</div>
      {onClose && (
        <button onClick={onClose} aria-label="Dismiss" className="opacity-60 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};

// ---------- Form controls ----------

const controlClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:bg-slate-50';

export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode; className?: string }> = ({ label, hint, children, className = '' }) => (
  <label className={cx('block', className)}>
    <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
  </label>
);

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className = '', ...rest }, ref) => (
  <input ref={ref} className={cx(controlClass, 'h-11', className)} {...rest} />
));

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className = '', ...rest }) => (
  <textarea className={cx(controlClass, 'py-2 leading-relaxed', className)} {...rest} />
);

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className = '', children, ...rest }) => (
  <select className={cx(controlClass, 'h-11', className)} {...rest}>
    {children}
  </select>
);

// ---------- Badges ----------

const statusStyle: Record<AppointmentStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-200',
  declined: 'bg-rose-50 text-rose-700 ring-rose-200',
  booked: 'bg-brand-50 text-brand-700 ring-brand-200',
  confirmed: 'bg-brand-50 text-brand-700 ring-brand-200',
  checked_in: 'bg-sky-50 text-sky-800 ring-sky-200',
  in_consultation: 'bg-violet-50 text-violet-700 ring-violet-200',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  cancelled: 'bg-slate-100 text-slate-500 ring-slate-200',
  no_show: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export const StatusBadge: React.FC<{ status: AppointmentStatus }> = ({ status }) => (
  <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', statusStyle[status])}>
    {STATUS_LABEL[status]}
  </span>
);

export const Tag: React.FC<{ tone?: 'neutral' | 'warn' | 'good'; children: React.ReactNode }> = ({ tone = 'neutral', children }) => {
  const s = { neutral: 'bg-slate-100 text-slate-600', warn: 'bg-rose-50 text-rose-700', good: 'bg-emerald-50 text-emerald-700' }[tone];
  return <span className={cx('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium', s)}>{children}</span>;
};

// ---------- Modal ----------

export const Modal: React.FC<{ open: boolean; title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }> = ({
  open,
  title,
  onClose,
  children,
  wide,
}) => {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm sm:items-center" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx('w-full rounded-2xl bg-white shadow-2xl shadow-slate-900/20', wide ? 'max-w-2xl' : 'max-w-md')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};
