import { AlertCircle, Flame, Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { allergenLabel } from '@/lib/format';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' }) {
  const styles = {
    primary: 'bg-brand-500 text-white hover:bg-brand-600 disabled:bg-stone-300',
    secondary: 'border border-line bg-white text-ink hover:bg-stone-50 disabled:text-stone-400',
    ghost: 'text-ink hover:bg-stone-100 disabled:text-stone-400',
    danger: 'border border-red-200 bg-white text-red-700 hover:bg-red-50 disabled:text-stone-400',
  }[variant];
  const sizes = size === 'sm' ? 'px-2.5 py-1.5 text-sm' : 'px-4 py-2.5 text-sm';
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed ${styles} ${sizes} ${className}`}
    />
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-white ${className}`}>{children}</div>;
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'bad' | 'warn' }) {
  const tones = {
    neutral: 'bg-stone-100 text-stone-700',
    good: 'bg-green-50 text-green-700',
    bad: 'bg-red-50 text-red-700',
    warn: 'bg-amber-50 text-amber-800',
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tones}`}>{children}</span>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {label}…
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-stone-200/70 ${className}`} aria-hidden />;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-white px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorBanner({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="flex-1">{children}</div>
      {onDismiss && (
        <button onClick={onDismiss} className="text-red-700 underline" aria-label="Dismiss error">
          Dismiss
        </button>
      )}
    </div>
  );
}

/** The green / red / amber square Indian food labelling uses. */
export function VegMark({ type }: { type: 'veg' | 'egg' | 'nonveg' | string }) {
  const color = type === 'veg' ? 'border-green-600 bg-green-600' : type === 'egg' ? 'border-amber-500 bg-amber-500' : 'border-red-600 bg-red-600';
  const label = type === 'veg' ? 'Vegetarian' : type === 'egg' ? 'Contains egg' : 'Non-vegetarian';
  return (
    <span title={label} aria-label={label} className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border-2 bg-white`}>
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} />
    </span>
  );
}

export function Spice({ level }: { level: number }) {
  if (level <= 0) return <span className="text-xs text-muted">Not spicy</span>;
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-red-600" title={`Spice level ${level} of 5`}>
      {Array.from({ length: level }, (_, i) => (
        <Flame key={i} className="h-3 w-3" aria-hidden />
      ))}
      <span className="sr-only">Spice level {level} of 5</span>
    </span>
  );
}

export function AllergenChips({ allergens }: { allergens: string[] }) {
  if (allergens.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {allergens.map((a) => (
        <Badge key={a} tone="warn">
          {allergenLabel(a)}
        </Badge>
      ))}
    </span>
  );
}
