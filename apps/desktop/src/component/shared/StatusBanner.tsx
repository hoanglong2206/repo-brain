import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface StatusBannerProps {
  tone: 'info' | 'success' | 'warning' | 'danger';
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<StatusBannerProps['tone'], string> = {
  info: 'border-indigo-800 bg-indigo-950/40 text-indigo-300',
  success: 'border-emerald-800 bg-emerald-950/40 text-emerald-300',
  warning: 'border-amber-800 bg-amber-950/40 text-amber-300',
  danger: 'border-rose-800 bg-rose-950/40 text-rose-300',
};

export function StatusBanner({ tone, children, className }: StatusBannerProps) {
  return (
    <div className={cn('rounded-lg border px-3 py-2 text-xs', TONE_CLASSES[tone], className)}>
      {children}
    </div>
  );
}
