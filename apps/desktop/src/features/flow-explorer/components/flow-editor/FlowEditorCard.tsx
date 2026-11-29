import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import type { BusinessFlowDto } from '@repo-brain/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Textarea,
} from '@/component/ui';
import type { UpdateFlowPayload } from '../../types';

export interface FlowEditorCardProps {
  flow: BusinessFlowDto;
  isSaving: boolean;
  onSave: (flowId: string, patch: UpdateFlowPayload) => void;
}

export function FlowEditorCard({ flow, isSaving, onSave }: FlowEditorCardProps) {
  const [name, setName] = useState(flow.name);
  const [summary, setSummary] = useState(flow.summary);
  const [pathNodes, setPathNodes] = useState<string[]>(flow.pathNodes);
  const [newNodeInput, setNewNodeInput] = useState('');

  const moveNode = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pathNodes.length) {
      return;
    }
    const next = [...pathNodes];
    const currentItem = next[index];
    const swapItem = next[target];
    if (currentItem === undefined || swapItem === undefined) {
      return;
    }
    next[index] = swapItem;
    next[target] = currentItem;
    setPathNodes(next);
  };

  const removeNode = (index: number) => {
    setPathNodes((prev) => prev.filter((_, idx) => idx !== index));
  };

  const appendNode = () => {
    const trimmed = newNodeInput.trim();
    if (!trimmed) {
      return;
    }
    setPathNodes((prev) => [...prev, trimmed]);
    setNewNodeInput('');
  };

  const handleSave = () => {
    onSave(flow.id, {
      name: name.trim() || flow.name,
      summary: summary.trim(),
      pathNodes,
    });
  };

  return (
    <Card className="py-4 gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-1">
        <CardTitle className="text-sm font-semibold">Edit Flow Definition</CardTitle>
        <Button size="sm" disabled={isSaving || pathNodes.length === 0} onClick={handleSave}>
          <Save className="h-3.5 w-3.5" />
          {isSaving ? 'Saving...' : 'Save Flow'}
        </Button>
      </CardHeader>

      <CardContent className="space-y-3 text-xs">
        <div className="space-y-1">
          <label className="font-medium text-muted-foreground" htmlFor={`flow-name-${flow.id}`}>
            Flow Name
          </label>
          <Input
            id={`flow-name-${flow.id}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <label className="font-medium text-muted-foreground" htmlFor={`flow-summary-${flow.id}`}>
            Architectural Summary
          </label>
          <Textarea
            id={`flow-summary-${flow.id}`}
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-muted-foreground">Ordered Path Nodes</span>
            <Badge variant="outline">{pathNodes.length} steps</Badge>
          </div>

          <div className="space-y-1.5">
            {pathNodes.map((node, idx) => (
              <div
                key={`${idx}-${node}`}
                className="flex items-center justify-between gap-2 rounded border border-border bg-background/60 px-2.5 py-1.5"
              >
                <span className="truncate font-mono text-foreground">
                  {idx + 1}. {node}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={idx === 0}
                    onClick={() => moveNode(idx, -1)}
                    aria-label="Move node up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={idx === pathNodes.length - 1}
                    onClick={() => moveNode(idx, 1)}
                    aria-label="Move node down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pathNodes.length <= 1}
                    onClick={() => removeNode(idx)}
                    aria-label="Remove node"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Input
              className="font-mono text-xs"
              placeholder="Add step (e.g. src/services/orders.ts or db::orders)"
              value={newNodeInput}
              onChange={(e) => setNewNodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  appendNode();
                }
              }}
            />
            <Button size="sm" variant="secondary" onClick={appendNode}>
              <Plus className="h-3.5 w-3.5" />
              Add Node
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
