import type { Metadata } from 'next';

import { Header } from '@/components/layout/header';
import { ToolsGrid } from '@/components/tools/tools-grid';
import { getClientTools } from '@/lib/tools/client';

export const metadata: Metadata = {
  title: 'All tools',
  description: 'Every PDF tool in PlayWithDocs — merge, split, compress, convert, sign and more.',
};

export default async function ToolsPage() {
  const tools = await getClientTools();

  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="container flex-1 py-12">
        <div className="mb-10">
          <h1 className="text-4xl font-semibold tracking-tight">All tools</h1>
          <p className="mt-2 text-muted-foreground">
            {tools.length} tools. Free, unlimited, no account.
          </p>
        </div>
        <ToolsGrid tools={tools} />
      </main>
    </div>
  );
}
