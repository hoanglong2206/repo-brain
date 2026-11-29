import type { ReactNode } from 'react';
import { Card, CardContent } from '@/component/ui';
import { cn } from '@/lib/utils';

export interface MetricCardProps {
  label: string;
  value: ReactNode;
  valueClassName?: string;
  footer?: ReactNode;
}

export function MetricCard({ label, value, valueClassName, footer }: MetricCardProps) {
  return (
    <Card className="py-4 gap-2">
      <CardContent className="px-5">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className={cn('mt-1 text-2xl font-bold text-foreground', valueClassName)}>
          {value}
        </div>
        {footer ? <div className="mt-2">{footer}</div> : null}
      </CardContent>
    </Card>
  );
}
