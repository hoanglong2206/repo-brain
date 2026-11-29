import * as React from 'react';
import { cn } from '@/lib/utils';

export interface TextUnderlineProps extends React.HTMLAttributes<HTMLSpanElement> {
  accentClassName?: string;
}

export function TextUnderline({
  children,
  className,
  accentClassName,
  ...props
}: TextUnderlineProps) {
  return (
    <span className={cn('relative inline-block font-semibold', className)} {...props}>
      <span className="relative z-10">{children}</span>
      <span
        aria-hidden="true"
        className={cn(
          'absolute right-0 bottom-0 left-0 h-[3px] rounded-full bg-indigo-500/60',
          accentClassName,
        )}
      />
    </span>
  );
}
