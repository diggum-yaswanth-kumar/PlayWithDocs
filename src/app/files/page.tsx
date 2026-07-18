import type { Metadata } from 'next';

import { Header } from '@/components/layout/header';
import { FilesBrowser } from '@/components/files/files-browser';

export const metadata: Metadata = {
  title: 'My files',
  description: 'Your recent uploads and results.',
};

export default function FilesPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="container flex-1 py-12">
        <div className="mb-8">
          <h1 className="text-4xl font-semibold tracking-tight">My files</h1>
          <p className="mt-2 text-muted-foreground">
            Uploads and results from this browser. Everything is deleted automatically after 24 hours.
          </p>
        </div>
        <FilesBrowser />
      </main>
    </div>
  );
}
