'use client';

import * as React from 'react';

import type { ApiResult, JobStatus } from '@/types';

export interface UploadedFile {
  id: string;
  originalName: string;
  size: number;
  mimeType: string;
  kind: string;
  pageCount: number | null;
}

export interface JobOutput {
  id: string;
  originalName: string;
  size: number;
  mimeType: string;
}

export interface JobState {
  id: string;
  status: JobStatus;
  progress: number;
  stage: string | null;
  error: string | null;
  outputs: JobOutput[];
}

async function api<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const body = (await response.json()) as ApiResult<T>;
  if (!body.ok) throw new Error(body.error.message);
  return body.data;
}

/**
 * Drives one tool run: upload → enqueue → poll → result.
 * Upload uses XHR (not fetch) because fetch still cannot report upload
 * progress, and a progress bar was a requirement.
 */
export function useToolRun(toolId: string) {
  const [files, setFiles] = React.useState<UploadedFile[]>([]);
  const [uploading, setUploading] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState(0);
  const [job, setJob] = React.useState<JobState | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const pollRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = React.useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  React.useEffect(() => stopPolling, [stopPolling]);

  const upload = React.useCallback(async (selected: File[]) => {
    if (selected.length === 0) return;
    setError(null);
    setUploading(true);
    setUploadProgress(0);

    try {
      const uploaded = await new Promise<UploadedFile[]>((resolve, reject) => {
        const form = new FormData();
        for (const file of selected) form.append('files', file);

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/files');

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setUploadProgress(Math.round((event.loaded / event.total) * 100));
          }
        };

        xhr.onload = () => {
          try {
            const body = JSON.parse(xhr.responseText) as ApiResult<{ files: UploadedFile[] }>;
            if (body.ok) resolve(body.data.files);
            else reject(new Error(body.error.message));
          } catch {
            reject(new Error('Upload failed — the server returned an unexpected response.'));
          }
        };
        xhr.onerror = () => reject(new Error('Upload failed — check your connection.'));
        xhr.send(form);
      });

      setFiles((prev) => [...prev, ...uploaded]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  }, []);

  const removeFile = React.useCallback((id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    void fetch(`/api/files/${id}`, { method: 'DELETE' }).catch(() => {});
  }, []);

  /** Uploads an auxiliary asset (e.g. a drawn signature) and returns its id.
   * These are referenced by id inside tool options, not shown in the file list. */
  const uploadAux = React.useCallback(async (blob: Blob, name: string): Promise<string> => {
    const form = new FormData();
    form.append('files', new File([blob], name, { type: blob.type || 'application/octet-stream' }));
    const res = await fetch('/api/files', { method: 'POST', body: form });
    const body = await res.json();
    if (!body.ok) throw new Error(body.error.message);
    return body.data.files[0].id as string;
  }, []);

  const reorder = React.useCallback((from: number, to: number) => {
    setFiles((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const run = React.useCallback(
    async (options: Record<string, unknown>) => {
      setError(null);
      try {
        const { job: created } = await api<{ job: JobState }>('/api/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: toolId, inputFileIds: files.map((f) => f.id), options }),
        });

        setJob({ ...created, outputs: [] });

        stopPolling();
        pollRef.current = setInterval(async () => {
          try {
            const { job: current } = await api<{ job: JobState }>(`/api/jobs/${created.id}`);
            setJob(current);
            if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(current.status)) {
              stopPolling();
            }
          } catch (e) {
            stopPolling();
            setError(e instanceof Error ? e.message : 'Lost contact with the job.');
          }
        }, 700);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not start the job.');
      }
    },
    [toolId, files, stopPolling],
  );

  const cancel = React.useCallback(async () => {
    if (!job) return;
    try {
      await api(`/api/jobs/${job.id}/cancel`, { method: 'POST' });
    } catch {
      // The job may have finished in the meantime; the poller will show it.
    }
  }, [job]);

  const reset = React.useCallback(() => {
    stopPolling();
    setJob(null);
    setFiles([]);
    setError(null);
  }, [stopPolling]);

  return {
    files,
    uploading,
    uploadProgress,
    job,
    error,
    upload,
    removeFile,
    reorder,
    run,
    cancel,
    reset,
    setError,
    uploadAux,
  };
}
