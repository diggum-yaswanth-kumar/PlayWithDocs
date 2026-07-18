'use client';

import * as React from 'react';
import { useDropzone } from 'react-dropzone';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUp,
  CheckCircle2,
  CircleAlert,
  Download,
  FileText,
  Loader2,
  Paperclip,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Markdown } from '@/components/ai/markdown';
import { useAssistant, type ChatMessageUI } from '@/hooks/use-assistant';
import { cn, formatBytes } from '@/lib/utils';
import type { PlanStep } from '@/types/ai';

const SUGGESTIONS = [
  'Compress this PDF to under 5 MB',
  'Convert this to Word and export every page as JPG',
  'Merge these files into one PDF',
  'Summarize this document',
];

export function Assistant() {
  const [open, setOpen] = React.useState(false);
  const { messages, busy, send, stop, reset } = useAssistant();

  return (
    <>
      {/* Floating button */}
      <AnimatePresence>
        {!open && (
          <motion.button
            key="fab"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 20 }}
            onClick={() => setOpen(true)}
            aria-label="Open assistant"
            className="group fixed bottom-6 right-6 z-50 flex h-14 items-center gap-2.5 rounded-full bg-gradient-to-br from-primary to-accent px-5 text-primary-foreground shadow-lift transition-shadow hover:shadow-glow"
          >
            <Sparkles className="size-5" />
            <span className="font-medium">Ask AI</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Chat panel */}
      <AnimatePresence>
        {open && (
          <ChatPanel
            messages={messages}
            busy={busy}
            onSend={send}
            onStop={stop}
            onReset={reset}
            onClose={() => setOpen(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

function ChatPanel({
  messages,
  busy,
  onSend,
  onStop,
  onReset,
  onClose,
}: {
  messages: ChatMessageUI[];
  busy: boolean;
  onSend: (text: string, files: File[]) => void;
  onStop: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [input, setInput] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // Auto-scroll to the newest content as it streams.
  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const { getRootProps, getInputProps, isDragActive, open: openPicker } = useDropzone({
    noClick: true,
    onDrop: (accepted) => setFiles((prev) => [...prev, ...accepted]),
  });

  const submit = () => {
    const text = input.trim();
    if (!text || busy) return;
    onSend(text, files);
    setInput('');
    setFiles([]);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 260, damping: 24 }}
      className="fixed inset-x-0 bottom-0 z-50 h-[85dvh] overflow-hidden rounded-t-3xl border border-border bg-card shadow-lift sm:inset-x-auto sm:bottom-6 sm:right-6 sm:h-[640px] sm:max-h-[85dvh] sm:w-[420px] sm:rounded-3xl"
    >
      {/* Dropzone wraps the interior on a plain element so its native drag
          handlers don't collide with Framer Motion's gesture props. */}
      <div {...getRootProps()} className="flex h-full flex-col">
      <input {...getInputProps()} />

      {/* Header */}
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-primary-foreground">
            <Sparkles className="size-4" />
          </span>
          <div>
            <p className="text-sm font-semibold leading-none">Assistant</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Ask for anything with your files</p>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          {messages.length > 0 && (
            <Button variant="ghost" size="icon" aria-label="New chat" onClick={onReset}>
              <Trash2 className="size-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="relative flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {isDragActive && (
          <div className="absolute inset-2 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/10 text-sm font-medium text-primary">
            Drop files to attach
          </div>
        )}

        {messages.length === 0 ? (
          <EmptyState onPick={(s) => setInput(s)} />
        ) : (
          messages.map((message) => <MessageBubble key={message.id} message={message} />)
        )}
      </div>

      {/* Attachments tray */}
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-border px-4 py-2">
          {files.map((file, i) => (
            <span
              key={i}
              className="flex items-center gap-1.5 rounded-lg bg-secondary py-1 pl-2 pr-1 text-xs"
            >
              <FileText className="size-3.5 text-muted-foreground" />
              <span className="max-w-[120px] truncate">{file.name}</span>
              <button
                onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                className="rounded p-0.5 hover:bg-background"
                aria-label={`Remove ${file.name}`}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Composer */}
      <div className="border-t border-border p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-input bg-background p-1.5 pl-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
          <button
            onClick={openPicker}
            className="mb-1.5 shrink-0 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Attach files"
          >
            <Paperclip className="size-5" />
          </button>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            placeholder="Ask anything, or drop a file…"
            className="max-h-32 flex-1 resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-muted-foreground"
            style={{ height: 'auto' }}
            onInput={(e) => {
              const el = e.currentTarget;
              el.style.height = 'auto';
              el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
            }}
          />
          {busy ? (
            <Button size="icon" variant="secondary" onClick={onStop} aria-label="Stop" className="mb-0 size-9 rounded-xl">
              <Square className="size-4" />
            </Button>
          ) : (
            <Button
              size="icon"
              onClick={submit}
              disabled={!input.trim()}
              aria-label="Send"
              className="mb-0 size-9 rounded-xl"
            >
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-center text-[11px] text-muted-foreground">
          The assistant runs real tools on your files.
        </p>
      </div>
      </div>
    </motion.div>
  );
}

function EmptyState({ onPick }: { onPick: (s: string) => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-2 text-center">
      <span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent text-primary-foreground">
        <Sparkles className="size-6" />
      </span>
      <p className="text-base font-semibold">How can I help?</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Attach a file and tell me what to do — I&apos;ll pick the tools and run them.
      </p>
      <div className="mt-5 w-full space-y-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => onPick(s)}
            className="w-full rounded-xl border border-border bg-card px-3 py-2.5 text-left text-sm transition-colors hover:border-primary/40 hover:bg-secondary"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageBubble({ message }: { message: ChatMessageUI }) {
  if (message.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1.5">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm text-primary-foreground">
          <p className="whitespace-pre-wrap">{message.content}</p>
        </div>
        {message.attachments && message.attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {message.attachments.map((a) => (
              <span key={a.fileId} className="flex items-center gap-1.5 rounded-lg bg-secondary px-2 py-1 text-xs">
                <FileText className="size-3.5 text-muted-foreground" />
                <span className="max-w-[140px] truncate">{a.name}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {message.steps && message.steps.length > 0 && <PlanView steps={message.steps} />}

      {message.content && (
        <div className="max-w-[92%] rounded-2xl rounded-bl-md bg-secondary px-3.5 py-2.5">
          <Markdown content={message.content} />
        </div>
      )}

      {message.streaming && !message.content && (!message.steps || message.steps.length === 0) && (
        <div className="flex items-center gap-2 rounded-2xl bg-secondary px-3.5 py-2.5 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Thinking…
        </div>
      )}

      {message.outputs && message.outputs.length > 0 && (
        <div className="w-full max-w-[92%] space-y-1.5">
          {message.outputs.map((output) => (
            <a
              key={output.id}
              href={`/api/download/${output.id}`}
              download
              className="flex items-center gap-3 rounded-xl border border-border bg-card p-2.5 transition-colors hover:border-primary/40"
            >
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Download className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{output.name}</p>
                <p className="text-xs text-muted-foreground">{formatBytes(output.size)}</p>
              </div>
            </a>
          ))}
        </div>
      )}

      {message.error && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/[0.06] px-3 py-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{message.error}</span>
        </div>
      )}
    </div>
  );
}

function PlanView({ steps }: { steps: PlanStep[] }) {
  return (
    <div className="w-full max-w-[92%] space-y-1.5 rounded-2xl border border-border bg-card/60 p-2.5">
      {steps.map((step) => (
        <div key={step.id} className="flex items-center gap-2.5 text-sm">
          <StepIcon status={step.status} />
          <span
            className={cn(
              'flex-1',
              step.status === 'succeeded' && 'text-muted-foreground',
              step.status === 'failed' && 'text-destructive',
            )}
          >
            {step.label}
          </span>
          {step.error && <span className="text-xs text-destructive">{step.error}</span>}
        </div>
      ))}
    </div>
  );
}

function StepIcon({ status }: { status: PlanStep['status'] }) {
  if (status === 'running') return <Loader2 className="size-4 shrink-0 animate-spin text-primary" />;
  if (status === 'succeeded') return <CheckCircle2 className="size-4 shrink-0 text-success" />;
  if (status === 'failed') return <CircleAlert className="size-4 shrink-0 text-destructive" />;
  return <span className="size-4 shrink-0 rounded-full border-2 border-muted-foreground/40" />;
}
