'use client';

import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { highlight } from 'sugar-high';

import { cn } from '@/lib/utils';

/** Chat markdown: GFM tables/lists, styled links, and highlighted code blocks. */
export const Markdown = React.memo(function Markdown({ content }: { content: string }) {
  return (
    <div className="prose-chat space-y-3 text-sm leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="whitespace-pre-wrap">{children}</p>,
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-2">
              {children}
            </a>
          ),
          ul: ({ children }) => <ul className="ml-4 list-disc space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="ml-4 list-decimal space-y-1">{children}</ol>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          h1: ({ children }) => <h1 className="text-base font-semibold">{children}</h1>,
          h2: ({ children }) => <h2 className="text-[15px] font-semibold">{children}</h2>,
          h3: ({ children }) => <h3 className="text-sm font-semibold">{children}</h3>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-primary/40 pl-3 text-muted-foreground">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-border bg-secondary px-2 py-1 text-left font-medium">{children}</th>
          ),
          td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
          code: ({ className, children }) => {
            const isBlock = /language-/.test(className ?? '');
            const text = String(children);
            if (!isBlock) {
              return (
                <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[0.8em]">
                  {children}
                </code>
              );
            }
            return (
              <code
                className="sugar-high block overflow-x-auto rounded-lg bg-[#0d1117] p-3 font-mono text-xs leading-relaxed text-slate-100"
                dangerouslySetInnerHTML={{ __html: highlight(text) }}
              />
            );
          },
          pre: ({ children }) => <pre className="my-2">{children}</pre>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
