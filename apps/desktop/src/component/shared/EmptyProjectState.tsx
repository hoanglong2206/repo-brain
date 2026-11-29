import { Radar } from 'lucide-react';
import { Button, Card, CardContent } from '@/component/ui';
import { useDesktopStore } from '@/stores';

export interface EmptyProjectStateProps {
  message?: string;
}

export function EmptyProjectState({
  message = 'Select or scan a target repository on the Scan Dashboard first.',
}: EmptyProjectStateProps) {
  const setActiveRoute = useDesktopStore((state) => state.setActiveRoute);

  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{message}</p>
        <Button variant="secondary" size="sm" onClick={() => setActiveRoute('scan')}>
          <Radar className="h-4 w-4" />
          Open Scan Dashboard
        </Button>
      </CardContent>
    </Card>
  );
}
