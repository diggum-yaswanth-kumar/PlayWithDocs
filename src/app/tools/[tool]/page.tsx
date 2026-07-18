import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TriangleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Header } from '@/components/layout/header';
import { ToolRunner } from '@/components/tools/tool-runner';
import { getTool, getToolAvailability, listTools } from '@/lib/tools';

export function generateStaticParams() {
  return listTools().map((tool) => ({ tool: tool.def.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tool: string }>;
}): Promise<Metadata> {
  const { tool: id } = await params;
  const tool = getTool(id);
  if (!tool) return { title: 'Tool not found' };
  return { title: tool.def.name, description: tool.def.description };
}

export default async function ToolPage({
  params,
}: {
  params: Promise<{ tool: string }>;
}) {
  const { tool: id } = await params;
  const tool = getTool(id);
  if (!tool) notFound();

  const availability = await getToolAvailability();
  const available = availability[tool.def.id];

  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="container flex-1 py-12">
        {available ? (
          <ToolRunner tool={tool.def} />
        ) : (
          <div className="mx-auto max-w-lg rounded-2xl border border-warning/30 bg-warning/[0.06] p-8 text-center">
            <TriangleAlert className="mx-auto mb-4 size-10 text-warning" />
            <h1 className="text-xl font-semibold">{tool.def.name} needs setup</h1>
            <p className="mt-2 text-muted-foreground">
              This tool runs on{' '}
              <span className="font-medium text-foreground">
                {tool.def.engines.join(' + ')}
              </span>
              , which is not installed on this server. Every tool is available in the
              Docker image — or install the binary and restart.
            </p>
            <Button variant="outline" className="mt-6" asChild>
              <Link href="/tools">Back to tools</Link>
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
