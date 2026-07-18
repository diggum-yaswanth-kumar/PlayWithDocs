'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Check, Loader2, Search, Sparkles, Zap } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Badge, Skeleton } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { OpenRouterModel } from '@/types/ai';

interface ModelsResponse {
  models: OpenRouterModel[];
  active: string;
  default: string;
}

export function ModelPicker() {
  const [data, setData] = React.useState<ModelsResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState('');
  const [onlyFree, setOnlyFree] = React.useState(true);
  const [saving, setSaving] = React.useState<string | null>(null);
  const [active, setActive] = React.useState('');

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/ai/models');
        const body = await res.json();
        if (!body.ok) throw new Error(body.error.message);
        setData(body.data);
        setActive(body.data.active);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load models.');
      }
    })();
  }, []);

  const select = async (id: string) => {
    setSaving(id);
    try {
      const res = await fetch('/api/ai/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: id }),
      });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error.message);
      setActive(id);
      toast.success('Model updated');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not switch model.');
    } finally {
      setSaving(null);
    }
  };

  if (error) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-destructive/[0.06] p-6 text-sm text-destructive">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-2.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  }

  const toolModels = data.models.filter((m) => m.supportsTools);
  const filtered = toolModels.filter((m) => {
    if (onlyFree && !m.id.includes(':free')) return false;
    const q = query.trim().toLowerCase();
    return !q || m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search models (DeepSeek, Qwen, Llama, Claude…)"
            className="pl-10"
          />
        </div>
        <Button
          variant={onlyFree ? 'default' : 'outline'}
          onClick={() => setOnlyFree((v) => !v)}
          className="shrink-0"
        >
          <Zap className="size-4" />
          Free only
        </Button>
      </div>

      <p className="text-sm text-muted-foreground">
        {filtered.length} tool-capable model{filtered.length === 1 ? '' : 's'}. Only models that
        support function calling are shown — the assistant needs it.
      </p>

      <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
        {filtered.map((model) => {
          const isActive = model.id === active;
          const free = model.id.includes(':free');
          return (
            <button
              key={model.id}
              onClick={() => !isActive && select(model.id)}
              disabled={saving !== null}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl border p-3.5 text-left transition-all',
                isActive
                  ? 'border-primary bg-primary/[0.06] ring-1 ring-primary'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-secondary/50',
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{model.name}</span>
                  {free ? (
                    <Badge variant="success">Free</Badge>
                  ) : (
                    <Badge variant="outline">Paid</Badge>
                  )}
                  {model.id === data.default && <Badge variant="secondary">Default</Badge>}
                </div>
                <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{model.id}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {(model.contextLength / 1000).toFixed(0)}K context
                  {!free &&
                    ` · $${(Number(model.pricing.prompt) * 1_000_000).toFixed(2)}/M in`}
                </p>
              </div>
              {saving === model.id ? (
                <Loader2 className="size-5 shrink-0 animate-spin text-primary" />
              ) : isActive ? (
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check className="size-4" />
                </span>
              ) : (
                <Sparkles className="size-5 shrink-0 text-muted-foreground" />
              )}
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">No models match.</p>
        )}
      </div>
    </div>
  );
}
