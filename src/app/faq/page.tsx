import type { Metadata } from 'next';

import { Header } from '@/components/layout/header';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

export const metadata: Metadata = {
  title: 'FAQ',
  description: 'Frequently asked questions about PlayWithDocs.',
};

const FAQS = [
  {
    q: 'Is it really free?',
    a: 'Yes. Every tool is free and unlimited, with no account and no sign-up. PlayWithDocs is open source and runs on free, open technologies — there is no paid plan to upsell.',
  },
  {
    q: 'Do my files get uploaded to a cloud?',
    a: 'No third-party cloud. Files are processed on the server running this app and stored on its local disk, scoped to your anonymous session. They are automatically deleted after 24 hours, and you can delete any file yourself at any time.',
  },
  {
    q: 'Do I need to create an account?',
    a: 'Never. There are no accounts, logins, or passwords. Your work is tied to an anonymous session cookie in your browser.',
  },
  {
    q: 'What can the AI assistant do?',
    a: 'Tell it what you want in plain language — "compress this to under 5 MB", "convert to Word and export every page as JPG", "split into individual pages" — and it picks the right tools, runs them in order, and hands you the results. It can chain multiple operations in one request.',
  },
  {
    q: 'Which AI model does it use?',
    a: 'Any tool-calling model available on OpenRouter. The instance owner chooses it in Settings — DeepSeek, Qwen, Llama, Mistral, Gemma, Claude, and OpenAI-compatible models all work. Free models are available too.',
  },
  {
    q: 'What is the maximum file size?',
    a: 'By default 100 MB per file and 300 MB per job, but the operator can change these limits. Very large or image-heavy PDFs take longer to process.',
  },
  {
    q: 'Why is a tool greyed out?',
    a: 'A few tools (compress, OCR, Office conversions, password protection) rely on external software — LibreOffice, Ghostscript, Tesseract, qpdf. If a tool is greyed out, that software is not installed on this server. The Docker image includes everything, so all 30 tools work there.',
  },
  {
    q: 'Is my data used to train AI?',
    a: 'No. Document text is only sent to the AI provider when you explicitly ask the assistant to read, summarize, or translate a file — and only for that request. The PDF tools themselves run entirely locally and never call any AI.',
  },
];

export default function FaqPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="container flex-1 py-12">
        <div className="mx-auto max-w-2xl">
          <div className="mb-8 text-center">
            <h1 className="text-4xl font-semibold tracking-tight">Questions & answers</h1>
            <p className="mt-2 text-muted-foreground">Everything you might be wondering.</p>
          </div>
          <Accordion type="single" collapsible className="space-y-3">
            {FAQS.map((faq, i) => (
              <AccordionItem key={i} value={`item-${i}`}>
                <AccordionTrigger>{faq.q}</AccordionTrigger>
                <AccordionContent>{faq.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </main>
    </div>
  );
}
