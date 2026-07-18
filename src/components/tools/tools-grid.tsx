'use client';

import * as React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Search, TriangleAlert } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/misc';
import { CATEGORY_STYLES, ToolIcon } from '@/components/tools/tool-icon';
import { cn } from '@/lib/utils';
import type { ToolCategory, ToolDefinition } from '@/types';

export interface ClientTool extends ToolDefinition {
  available: boolean;
}

const CATEGORY_ORDER: ToolCategory[] = [
  'organize',
  'edit',
  'optimize',
  'security',
  'convert-to-pdf',
  'convert-from-pdf',
];

export function ToolsGrid({ tools }: { tools: ClientTool[] }) {
  const [query, setQuery] = React.useState('');
  const [category, setCategory] = React.useState<ToolCategory | 'all'>('all');

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return tools.filter((tool) => {
      if (category !== 'all' && tool.category !== category) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.id.includes(q)
      );
    });
  }, [tools, query, category]);

  const grouped = React.useMemo(() => {
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      tools: filtered.filter((t) => t.category === cat),
    })).filter((group) => group.tools.length > 0);
  }, [filtered]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 30 tools — merge, compress, convert…"
            className="pl-10"
            aria-label="Search tools"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <FilterChip active={category === 'all'} onClick={() => setCategory('all')}>
            All
          </FilterChip>
          {CATEGORY_ORDER.map((cat) => (
            <FilterChip
              key={cat}
              active={category === cat}
              onClick={() => setCategory(cat)}
            >
              {CATEGORY_STYLES[cat].label}
            </FilterChip>
          ))}
        </div>
      </div>

      {grouped.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">
          No tools match “{query}”.
        </p>
      ) : (
        grouped.map((group) => (
          <section key={group.category} className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              {CATEGORY_STYLES[group.category].label}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.tools.map((tool, i) => (
                <ToolCard key={tool.id} tool={tool} index={i} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors',
        active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

export function ToolCard({ tool, index = 0 }: { tool: ClientTool; index?: number }) {
  const card = (
    <div
      className={cn(
        'group relative flex h-full items-start gap-4 rounded-2xl border border-border bg-card p-5 transition-all duration-300',
        tool.available
          ? 'hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lift'
          : 'opacity-60',
      )}
    >
      <ToolIcon name={tool.icon} category={tool.category} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold leading-tight">{tool.name}</h3>
          {!tool.available && (
            <Badge variant="warning" className="shrink-0">
              <TriangleAlert className="size-3" />
              Setup
            </Badge>
          )}
        </div>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {tool.description}
        </p>
        {!tool.available && (
          <p className="mt-2 text-xs text-muted-foreground">
            Needs {tool.engines.join(' + ')} on the server.
          </p>
        )}
      </div>
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.03, 0.3), ease: [0.22, 1, 0.36, 1] }}
    >
      {tool.available ? (
        <Link href={`/tools/${tool.id}`} className="block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {card}
        </Link>
      ) : (
        <div title={`Requires ${tool.engines.join(' + ')}`}>{card}</div>
      )}
    </motion.div>
  );
}
