'use client';

import * as React from 'react';
import { FileWarning, Play } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/misc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/misc';
import type { EditorProps } from '@/components/tools/editors/types';

interface FormField {
  name: string;
  kind: 'text' | 'checkbox' | 'select';
  options?: string[];
}

/** Detects a PDF's form fields and renders a matching input for each. */
export function FillFormsEditor({ file, busy, onRun }: EditorProps) {
  const [fields, setFields] = React.useState<FormField[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [values, setValues] = React.useState<Record<string, string | boolean>>({});
  const [flatten, setFlatten] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/files/${file.id}/form-fields`);
        const body = await res.json();
        if (!body.ok) throw new Error(body.error.message);
        setFields(body.data.fields);
        const seed: Record<string, string | boolean> = {};
        for (const f of body.data.fields as FormField[]) seed[f.name] = f.kind === 'checkbox' ? false : '';
        setValues(seed);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not read form fields.');
      }
    })();
  }, [file.id]);

  if (error) {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4 text-sm text-destructive">{error}</p>;
  }

  if (!fields) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}
      </div>
    );
  }

  if (fields.length === 0) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/[0.06] p-4">
        <FileWarning className="mt-0.5 size-5 shrink-0 text-warning" />
        <div className="text-sm">
          <p className="font-medium">No fillable fields</p>
          <p className="mt-1 text-muted-foreground">
            This PDF has no AcroForm fields. To add text anywhere on the page, use the Edit PDF tool instead.
          </p>
        </div>
      </div>
    );
  }

  const set = (name: string, value: string | boolean) =>
    setValues((prev) => ({ ...prev, [name]: value }));

  const run = () => {
    // Only send fields the user actually changed from empty/false.
    const filled: Record<string, string | boolean> = {};
    for (const f of fields) {
      const v = values[f.name];
      if (f.kind === 'checkbox') {
        if (v === true) filled[f.name] = true;
      } else if (typeof v === 'string' && v.trim()) {
        filled[f.name] = v;
      }
    }
    onRun({ fields: filled, flatten });
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {fields.length} field{fields.length === 1 ? '' : 's'} found. Fill what you need — blanks are left as-is.
      </p>

      <div className="space-y-4">
        {fields.map((field) => {
          const id = `f-${field.name}`;
          return (
            <div key={field.name} className="space-y-1.5">
              {field.kind === 'checkbox' ? (
                <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3">
                  <Label htmlFor={id} className="font-normal">{field.name}</Label>
                  <Switch id={id} checked={Boolean(values[field.name])} onCheckedChange={(c) => set(field.name, c)} />
                </div>
              ) : field.kind === 'select' ? (
                <>
                  <Label htmlFor={id}>{field.name}</Label>
                  <Select value={String(values[field.name] ?? '')} onValueChange={(v) => set(field.name, v)}>
                    <SelectTrigger id={id}><SelectValue placeholder="Choose…" /></SelectTrigger>
                    <SelectContent>
                      {(field.options ?? []).map((opt) => (
                        <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </>
              ) : (
                <>
                  <Label htmlFor={id}>{field.name}</Label>
                  <Input id={id} value={String(values[field.name] ?? '')} onChange={(e) => set(field.name, e.target.value)} />
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3">
        <div>
          <Label htmlFor="flatten">Flatten when done</Label>
          <p className="mt-0.5 text-xs text-muted-foreground">Bake in values so the form can no longer be edited.</p>
        </div>
        <Switch id="flatten" checked={flatten} onCheckedChange={setFlatten} />
      </div>

      <Button size="lg" className="w-full" disabled={busy} onClick={run}>
        <Play />
        Fill form
      </Button>
    </div>
  );
}
