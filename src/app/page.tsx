import Link from 'next/link';
import { ArrowRight, Lock, ShieldCheck, Sparkles, Zap } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Header } from '@/components/layout/header';
import { ToolCard } from '@/components/tools/tools-grid';
import { getClientTools } from '@/lib/tools/client';
import { siteConfig } from '@/config/site';

export default async function HomePage() {
  const tools = await getClientTools();
  const featured = tools.filter((tool) => tool.featured);
  const availableCount = tools.filter((tool) => tool.available).length;

  return (
    <div className="flex min-h-dvh flex-col">
      <Header />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border">
          <div className="bg-grid absolute inset-0 -z-10" aria-hidden />
          <div
            className="absolute left-1/2 top-0 -z-10 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-primary/12 blur-[120px]"
            aria-hidden
          />

          <div className="container flex flex-col items-center py-24 text-center sm:py-32">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/80 px-4 py-1.5 text-xs font-medium text-muted-foreground shadow-soft backdrop-blur">
              <Sparkles className="size-3.5 text-primary" />
              {tools.length} tools · free forever · no account needed
            </div>

            <h1 className="max-w-3xl text-balance text-5xl font-semibold leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl">
              Every PDF tool.
              <br />
              <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
                One place.
              </span>{' '}
              Just ask.
            </h1>

            <p className="mt-6 max-w-xl text-balance text-lg leading-relaxed text-muted-foreground">
              {siteConfig.description}
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button size="lg" asChild>
                <Link href="/tools">
                  Browse all tools
                  <ArrowRight />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <Link href="/tools/merge">Merge a PDF now</Link>
              </Button>
            </div>

            <ul className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-sm text-muted-foreground">
              <li className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-success" />
                Files never leave your server
              </li>
              <li className="flex items-center gap-2">
                <Lock className="size-4 text-success" />
                Auto-deleted after 24 hours
              </li>
              <li className="flex items-center gap-2">
                <Zap className="size-4 text-success" />
                No signup, no limits
              </li>
            </ul>
          </div>
        </section>

        {/* Featured tools */}
        <section className="container py-20">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">Popular tools</h2>
              <p className="mt-2 text-muted-foreground">
                {availableCount} of {tools.length} ready to run right now.
              </p>
            </div>
            <Button variant="ghost" asChild>
              <Link href="/tools">
                See all {tools.length}
                <ArrowRight />
              </Link>
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((tool, i) => (
              <ToolCard key={tool.id} tool={tool} index={i} />
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-10">
        <div className="container flex flex-col items-center justify-between gap-4 text-sm text-muted-foreground sm:flex-row">
          <p>© {new Date().getFullYear()} PlayWithDocs · Free and open source.</p>
          <nav className="flex gap-6">
            <Link href="/tools" className="hover:text-foreground">Tools</Link>
            <Link href="/files" className="hover:text-foreground">My files</Link>
            <Link href="/help" className="hover:text-foreground">Help</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
