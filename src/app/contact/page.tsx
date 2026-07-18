import type { Metadata } from 'next';
import { Github, Mail, MessageCircle } from 'lucide-react';

import { Header } from '@/components/layout/header';
import { siteConfig } from '@/config/site';

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Get in touch or report an issue.',
};

export default function ContactPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="container flex-1 py-12">
        <div className="mx-auto max-w-xl">
          <div className="mb-8 text-center">
            <h1 className="text-4xl font-semibold tracking-tight">Get in touch</h1>
            <p className="mt-2 text-muted-foreground">
              PlayWithDocs is open source. The fastest way to reach us is on GitHub.
            </p>
          </div>

          <div className="space-y-3">
            <a
              href={siteConfig.links.github}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Github className="size-5" />
              </span>
              <div>
                <p className="font-medium">Open an issue</p>
                <p className="text-sm text-muted-foreground">Report a bug or request a feature on GitHub.</p>
              </div>
            </a>

            <a
              href={`${siteConfig.links.github}/discussions`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-accent/10 text-accent">
                <MessageCircle className="size-5" />
              </span>
              <div>
                <p className="font-medium">Ask a question</p>
                <p className="text-sm text-muted-foreground">Start a discussion — ideas and questions welcome.</p>
              </div>
            </a>

            <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5">
              <span className="flex size-11 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                <Mail className="size-5" />
              </span>
              <div>
                <p className="font-medium">Self-hosting?</p>
                <p className="text-sm text-muted-foreground">
                  Everything you need is in the README — Docker, environment variables, and one-click Render deploy.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
