import { CopyButton } from './CopyButton';

export interface CodePreviewPanelProps {
  title?: string;
  content: string;
  emptyText?: string;
  maxHeightClassName?: string;
}

export function CodePreviewPanel({
  title,
  content,
  emptyText = '(Empty)',
  maxHeightClassName = 'max-h-96',
}: CodePreviewPanelProps) {
  return (
    <div className="rounded-lg border border-border bg-background/80 overflow-hidden">
      {title ? (
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="font-mono text-xs text-muted-foreground">{title}</span>
          <CopyButton text={content} />
        </div>
      ) : null}
      <pre
        className={`${maxHeightClassName} overflow-auto p-3 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap`}
      >
        {content || emptyText}
      </pre>
    </div>
  );
}
