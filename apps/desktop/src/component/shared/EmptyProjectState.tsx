import { FolderGit2 } from 'lucide-react';
import { Button, Card, CardContent } from '@/component/ui';
import { useDesktopStore } from '@/stores';

export interface EmptyProjectStateProps {
  message?: string;
}

export function EmptyProjectState({
  message = 'Select a repository from Repositories or run a scan from the sidebar first.',
}: EmptyProjectStateProps) {
  const setActiveRoute = useDesktopStore((state) => state.setActiveRoute);

  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{message}</p>
        <Button variant="secondary" size="sm" onClick={() => setActiveRoute('projects')}>
          <FolderGit2 className="h-4 w-4" />
          Go to Repositories
        </Button>
      </CardContent>
    </Card>
  );
}
