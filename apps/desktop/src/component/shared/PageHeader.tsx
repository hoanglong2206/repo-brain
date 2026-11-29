import type { ReactNode } from 'react';
import { TextUnderline } from '@/component/ui';

export interface PageHeaderProps {
  title: string;
  highlight?: string;
  description: string;
  actions?: ReactNode;
}

export function PageHeader({ title, highlight, description, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold text-foreground">
          {title}
          {highlight ? (
            <>
              {' '}
              <TextUnderline>{highlight}</TextUnderline>
            </>
          ) : null}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
