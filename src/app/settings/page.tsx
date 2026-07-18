import type { Metadata } from 'next';
import { Bot, Sparkles } from 'lucide-react';

import { Header } from '@/components/layout/header';
import { ModelPicker } from '@/components/settings/model-picker';
import { isAiEnabled } from '@/config/ai';

export const metadata: Metadata = {
  title: 'Settings',
  description: 'Choose the AI model that powers the assistant.',
};

export default function SettingsPage() {
  const aiEnabled = isAiEnabled();

  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="container flex-1 py-12">
        <div className="mx-auto max-w-2xl">
          <div className="mb-8">
            <h1 className="text-4xl font-semibold tracking-tight">Settings</h1>
            <p className="mt-2 text-muted-foreground">Configure the AI assistant.</p>
          </div>

          <section className="rounded-2xl border border-border bg-card p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Bot className="size-5" />
              </span>
              <div>
                <h2 className="font-semibold">Assistant model</h2>
                <p className="text-sm text-muted-foreground">
                  Any tool-calling model on OpenRouter. Applies to everyone using this instance.
                </p>
              </div>
            </div>

            {aiEnabled ? (
              <ModelPicker />
            ) : (
              <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/[0.06] p-4">
                <Sparkles className="mt-0.5 size-5 shrink-0 text-warning" />
                <div className="text-sm">
                  <p className="font-medium">The assistant is disabled.</p>
                  <p className="mt-1 text-muted-foreground">
                    Set <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs">OPENROUTER_API_KEY</code>{' '}
                    in your environment and restart to enable it.
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
