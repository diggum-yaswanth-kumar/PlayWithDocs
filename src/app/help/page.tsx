import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, MessageSquareText, MousePointerClick, ShieldCheck, Sparkles } from 'lucide-react';

import { Header } from '@/components/layout/header';

export const metadata: Metadata = {
  title: 'Help',
  description: 'How to use PlayWithDocs.',
};

const STEPS = [
  {
    icon: MousePointerClick,
    title: 'Pick a tool',
    body: 'Browse all 30 tools or search by name. Each tool page has a drag-and-drop area for your files.',
  },
  {
    icon: Sparkles,
    title: 'Or just ask the assistant',
    body: 'Open “Ask AI” (bottom-right), attach your files, and say what you want — “compress this to under 5 MB”, “convert to Word and export every page as JPG”. It runs the right tools for you.',
  },
  {
    icon: ShieldCheck,
    title: 'Download & relax',
    body: 'Grab your result. Everything you upload is deleted automatically after 24 hours, and you can delete files yourself anytime from “My files”.',
  },
];

export default function HelpPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="container flex-1 py-12">
        <div className="mx-auto max-w-2xl">
          <div className="mb-10 text-center">
            <h1 className="text-4xl font-semibold tracking-tight">How it works</h1>
            <p className="mt-2 text-muted-foreground">Three steps. No account, ever.</p>
          </div>

          <div className="space-y-4">
            {STEPS.map((step, i) => (
              <div key={i} className="flex gap-4 rounded-2xl border border-border bg-card p-5">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <step.icon className="size-5" />
                </span>
                <div>
                  <h2 className="font-semibold">
                    {i + 1}. {step.title}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/tools"
              className="flex flex-1 items-center justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
            >
              <span className="font-medium">Browse all tools</span>
              <ArrowRight className="size-5 text-primary" />
            </Link>
            <Link
              href="/faq"
              className="flex flex-1 items-center justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
            >
              <span className="flex items-center gap-2 font-medium">
                <MessageSquareText className="size-4 text-muted-foreground" />
                Read the FAQ
              </span>
              <ArrowRight className="size-5 text-primary" />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
