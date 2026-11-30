import { Handle, Position, type NodeProps } from '@xyflow/react';

interface ParsedGraphLabel {
  tags: string[];
  title: string;
  subtitle: string | null;
  rawPath: string;
}

function parseGraphLabel(rawLabel: string): ParsedGraphLabel {
  let clean = rawLabel.trim();
  const tags: string[] = [];

  const bracketMatch = /^\[([^\]]+)\]\s*(.+)$/.exec(clean);
  if (bracketMatch?.[1] && bracketMatch[2]) {
    for (const part of bracketMatch[1].split('|')) {
      const tag = part.trim();
      if (tag) tags.push(tag);
    }
    clean = bracketMatch[2].trim();
  }

  if (clean.startsWith('db::')) {
    if (!tags.includes('DB')) tags.unshift('DB');
    const tableName = clean.slice(4);
    return {
      tags,
      title: tableName,
      subtitle: 'Database Entity',
      rawPath: clean,
    };
  }

  if (clean.startsWith('route::')) {
    if (!tags.includes('ROUTE')) tags.unshift('ROUTE');
    const routeName = clean.slice(7);
    return {
      tags,
      title: routeName,
      subtitle: 'HTTP Endpoint',
      rawPath: clean,
    };
  }

  const normalized = clean.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  if (slashIdx >= 0) {
    const fileName = normalized.slice(slashIdx + 1) || normalized;
    const dirPath = normalized.slice(0, slashIdx);
    return {
      tags,
      title: fileName,
      subtitle: dirPath,
      rawPath: clean,
    };
  }

  return {
    tags,
    title: clean,
    subtitle: null,
    rawPath: clean,
  };
}

function getTagBadgeStyle(tag: string): string {
  switch (tag) {
    case 'SEED':
      return 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200';
    case 'HOTSPOT':
      return 'border-amber-500/60 bg-amber-500/20 text-amber-200';
    case 'CO-CHANGE':
      return 'border-sky-500/60 bg-sky-500/20 text-sky-200';
    case 'DB':
      return 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200';
    case 'ROUTE':
      return 'border-violet-500/60 bg-violet-500/20 text-violet-200';
    default:
      return 'border-slate-600 bg-slate-800/80 text-slate-300';
  }
}

export function GraphNodeCard({ data, selected }: NodeProps) {
  const rawLabel = typeof data?.['label'] === 'string' ? data['label'] : '';
  const parsed = parseGraphLabel(rawLabel);

  return (
    <div
      title={parsed.rawPath}
      className={`w-[252px] overflow-hidden rounded-lg px-3 py-2 text-left transition-shadow ${
        selected ? 'ring-2 ring-indigo-400 shadow-lg shadow-indigo-950/50' : 'shadow-sm'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-slate-500 !bg-indigo-400"
      />

      <div className="min-w-0 space-y-1">
        {parsed.tags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {parsed.tags.map((tag) => (
              <span
                key={tag}
                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-semibold tracking-wide uppercase ${getTagBadgeStyle(tag)}`}
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}

        <div className="truncate text-xs font-semibold leading-snug text-current">
          {parsed.title}
        </div>

        {parsed.subtitle ? (
          <div className="line-clamp-2 break-all font-mono text-[10px] leading-tight opacity-75">
            {parsed.subtitle}
          </div>
        ) : null}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-slate-500 !bg-indigo-400"
      />
    </div>
  );
}
