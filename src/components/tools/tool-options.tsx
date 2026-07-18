'use client';

import * as React from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/misc';
import type { ToolId } from '@/types';

/**
 * Declarative option fields, mirroring each tool's Zod schema in the registry.
 * The server re-validates with the real schema, so this layer is purely for
 * ergonomics — a wrong value here fails loudly rather than silently.
 */

type Field =
  | { kind: 'select'; name: string; label: string; help?: string; default: string; options: { value: string; label: string }[] }
  | { kind: 'text'; name: string; label: string; help?: string; default: string; placeholder?: string }
  | { kind: 'password'; name: string; label: string; help?: string; default: string }
  | { kind: 'number'; name: string; label: string; help?: string; default: number; min?: number; max?: number; step?: number }
  | { kind: 'switch'; name: string; label: string; help?: string; default: boolean }
  | { kind: 'showIf'; when: string; equals: string; field: Field };

export const TOOL_FIELDS: Partial<Record<ToolId, Field[]>> = {
  rotate: [
    {
      kind: 'select',
      name: 'angle',
      label: 'Rotation',
      default: '90',
      options: [
        { value: '90', label: '90° clockwise' },
        { value: '180', label: '180°' },
        { value: '270', label: '270° (90° counter-clockwise)' },
      ],
    },
    { kind: 'text', name: 'pages', label: 'Pages', default: 'all', placeholder: 'all, or 1-3,7', help: 'Use "all", or ranges like 1-3,7' },
  ],
  split: [
    {
      kind: 'select',
      name: 'mode',
      label: 'Split mode',
      default: 'single-pages',
      options: [
        { value: 'single-pages', label: 'One PDF per page' },
        { value: 'ranges', label: 'Custom ranges' },
        { value: 'every', label: 'Every N pages' },
      ],
    },
    {
      kind: 'showIf',
      when: 'mode',
      equals: 'ranges',
      field: { kind: 'text', name: 'ranges', label: 'Ranges', default: '1-3,4-6', placeholder: '1-3,4-6', help: 'Each range becomes its own PDF' },
    },
    {
      kind: 'showIf',
      when: 'mode',
      equals: 'every',
      field: { kind: 'number', name: 'everyN', label: 'Pages per file', default: 2, min: 1, max: 500 },
    },
  ],
  'delete-pages': [
    { kind: 'text', name: 'pages', label: 'Pages to delete', default: '', placeholder: '2 or 2-4,9', help: 'These pages are removed' },
  ],
  'extract-pages': [
    { kind: 'text', name: 'pages', label: 'Pages to extract', default: '', placeholder: '1-3,7' },
    { kind: 'switch', name: 'separateFiles', label: 'One PDF per page', default: false, help: 'Otherwise all pages go into a single PDF' },
  ],
  crop: [
    { kind: 'number', name: 'top', label: 'Top inset (%)', default: 5, min: 0, max: 45 },
    { kind: 'number', name: 'bottom', label: 'Bottom inset (%)', default: 5, min: 0, max: 45 },
    { kind: 'number', name: 'left', label: 'Left inset (%)', default: 5, min: 0, max: 45 },
    { kind: 'number', name: 'right', label: 'Right inset (%)', default: 5, min: 0, max: 45 },
    { kind: 'text', name: 'pages', label: 'Pages', default: 'all' },
  ],
  compress: [
    {
      kind: 'select',
      name: 'quality',
      label: 'Compression level',
      default: 'recommended',
      options: [
        { value: 'extreme', label: 'Extreme — smallest file' },
        { value: 'recommended', label: 'Recommended — balanced' },
        { value: 'high-quality', label: 'High quality — light touch' },
      ],
    },
  ],
  'add-page-numbers': [
    {
      kind: 'select',
      name: 'position',
      label: 'Position',
      default: 'bottom-center',
      options: [
        { value: 'bottom-center', label: 'Bottom center' },
        { value: 'bottom-right', label: 'Bottom right' },
        { value: 'bottom-left', label: 'Bottom left' },
        { value: 'top-center', label: 'Top center' },
        { value: 'top-right', label: 'Top right' },
        { value: 'top-left', label: 'Top left' },
      ],
    },
    {
      kind: 'select',
      name: 'format',
      label: 'Format',
      default: 'n',
      options: [
        { value: 'n', label: '3' },
        { value: 'n-of-total', label: '3 / 12' },
        { value: 'page-n', label: 'Page 3' },
        { value: 'page-n-of-total', label: 'Page 3 of 12' },
      ],
    },
    { kind: 'number', name: 'startAt', label: 'Start at', default: 1, min: 1 },
    { kind: 'number', name: 'fontSize', label: 'Font size', default: 11, min: 6, max: 36 },
    { kind: 'text', name: 'pages', label: 'Pages', default: 'all' },
  ],
  watermark: [
    { kind: 'text', name: 'text', label: 'Watermark text', default: 'CONFIDENTIAL', placeholder: 'CONFIDENTIAL' },
    {
      kind: 'select',
      name: 'layout',
      label: 'Layout',
      default: 'center',
      options: [
        { value: 'center', label: 'Center (diagonal)' },
        { value: 'tile', label: 'Tiled across the page' },
      ],
    },
    { kind: 'number', name: 'fontSize', label: 'Font size', default: 48, min: 8, max: 144 },
    { kind: 'number', name: 'opacity', label: 'Opacity', default: 0.25, min: 0.05, max: 1, step: 0.05 },
    { kind: 'number', name: 'rotation', label: 'Rotation (°)', default: -45, min: -90, max: 90 },
    { kind: 'text', name: 'color', label: 'Color', default: '#d4183d', placeholder: '#d4183d' },
    { kind: 'text', name: 'pages', label: 'Pages', default: 'all' },
  ],
  protect: [
    { kind: 'password', name: 'password', label: 'Password', default: '', help: 'Required to open the PDF. It cannot be recovered — store it safely.' },
    { kind: 'switch', name: 'allowPrinting', label: 'Allow printing', default: true },
    { kind: 'switch', name: 'allowCopying', label: 'Allow copying text', default: false },
    { kind: 'switch', name: 'allowModification', label: 'Allow editing', default: false },
  ],
  unlock: [
    { kind: 'password', name: 'password', label: 'Current password', default: '', help: 'Leave blank if the PDF is only owner-locked.' },
  ],
  ocr: [
    {
      kind: 'select',
      name: 'language',
      label: 'Language',
      default: 'eng',
      options: [
        { value: 'eng', label: 'English' },
        { value: 'fra', label: 'French' },
        { value: 'deu', label: 'German' },
        { value: 'spa', label: 'Spanish' },
        { value: 'ita', label: 'Italian' },
        { value: 'por', label: 'Portuguese' },
        { value: 'hin', label: 'Hindi' },
        { value: 'ara', label: 'Arabic' },
        { value: 'chi_sim', label: 'Chinese (Simplified)' },
      ],
    },
  ],
  'pdf-to-jpg': [
    {
      kind: 'select',
      name: 'format',
      label: 'Image format',
      default: 'jpg',
      options: [
        { value: 'jpg', label: 'JPG' },
        { value: 'png', label: 'PNG (lossless)' },
      ],
    },
    { kind: 'number', name: 'dpi', label: 'Resolution (DPI)', default: 150, min: 72, max: 600, step: 6 },
    { kind: 'text', name: 'pages', label: 'Pages', default: 'all' },
  ],
  'jpg-to-pdf': [
    {
      kind: 'select',
      name: 'pageSize',
      label: 'Page size',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Fit each image' },
        { value: 'a4', label: 'A4' },
        { value: 'letter', label: 'Letter' },
      ],
    },
    {
      kind: 'select',
      name: 'orientation',
      label: 'Orientation',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'portrait', label: 'Portrait' },
        { value: 'landscape', label: 'Landscape' },
      ],
    },
    { kind: 'number', name: 'marginPt', label: 'Margin (pt)', default: 0, min: 0, max: 144 },
  ],
  'scan-to-pdf': [
    {
      kind: 'select',
      name: 'enhance',
      label: 'Enhancement',
      default: 'document',
      options: [
        { value: 'document', label: 'Document — boost contrast' },
        { value: 'grayscale', label: 'Grayscale' },
        { value: 'black-and-white', label: 'Black & white' },
        { value: 'photo', label: 'None (keep photo)' },
      ],
    },
    {
      kind: 'select',
      name: 'pageSize',
      label: 'Page size',
      default: 'a4',
      options: [
        { value: 'a4', label: 'A4' },
        { value: 'letter', label: 'Letter' },
      ],
    },
  ],
  sign: [
    { kind: 'text', name: 'signatureText', label: 'Typed signature', default: '', placeholder: 'Jane Doe' },
    { kind: 'number', name: 'x', label: 'Left position (%)', default: 62, min: 0, max: 100 },
    { kind: 'number', name: 'y', label: 'Bottom position (%)', default: 12, min: 0, max: 100 },
    { kind: 'number', name: 'widthPercent', label: 'Width (%)', default: 28, min: 5, max: 90 },
  ],
  compare: [
    {
      kind: 'select',
      name: 'mode',
      label: 'Comparison',
      default: 'text',
      options: [
        { value: 'text', label: 'Text differences' },
        { value: 'visual', label: 'Visual differences' },
      ],
    },
  ],
};

/** Numeric fields whose schema expects a number, not a string. */
const NUMERIC = new Set([
  'angle', 'everyN', 'top', 'bottom', 'left', 'right', 'startAt', 'fontSize',
  'opacity', 'rotation', 'dpi', 'marginPt', 'x', 'y', 'widthPercent',
]);

function flatten(fields: Field[], values: Record<string, unknown>): Field[] {
  return fields.flatMap((field) => {
    if (field.kind === 'showIf') {
      return values[field.when] === field.equals ? [field.field] : [];
    }
    return [field];
  });
}

export function defaultValues(toolId: ToolId): Record<string, unknown> {
  const fields = TOOL_FIELDS[toolId] ?? [];
  const values: Record<string, unknown> = {};
  const walk = (list: Field[]) => {
    for (const field of list) {
      if (field.kind === 'showIf') walk([field.field]);
      else values[field.name] = field.default;
    }
  };
  walk(fields);
  return values;
}

/** Coerces form values into the shapes the Zod schemas expect. */
export function serializeValues(
  toolId: ToolId,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const visible = flatten(TOOL_FIELDS[toolId] ?? [], values);
  const out: Record<string, unknown> = {};

  for (const field of visible) {
    if (field.kind === 'showIf') continue;
    const raw = values[field.name];

    if (NUMERIC.has(field.name)) {
      const n = Number(raw);
      if (Number.isFinite(n)) out[field.name] = n;
      continue;
    }
    // Empty optional text (signature, watermark image) must be omitted, not "".
    if (typeof raw === 'string' && raw === '' && (field.kind === 'text' || field.kind === 'password')) {
      if (field.name === 'password') out[field.name] = '';
      continue;
    }
    out[field.name] = raw;
  }
  return out;
}

export function ToolOptionsForm({
  toolId,
  values,
  onChange,
}: {
  toolId: ToolId;
  values: Record<string, unknown>;
  onChange: (name: string, value: unknown) => void;
}) {
  const fields = flatten(TOOL_FIELDS[toolId] ?? [], values);
  if (fields.length === 0) return null;

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {fields.map((field) => {
        if (field.kind === 'showIf') return null;
        const id = `opt-${field.name}`;

        return (
          <div
            key={field.name}
            className={cnField(field.kind)}
          >
            {field.kind === 'switch' ? (
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3">
                <div className="min-w-0">
                  <Label htmlFor={id}>{field.label}</Label>
                  {field.help && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{field.help}</p>
                  )}
                </div>
                <Switch
                  id={id}
                  checked={Boolean(values[field.name])}
                  onCheckedChange={(checked) => onChange(field.name, checked)}
                />
              </div>
            ) : (
              <>
                <Label htmlFor={id}>{field.label}</Label>
                {field.kind === 'select' ? (
                  <Select
                    value={String(values[field.name] ?? field.default)}
                    onValueChange={(value) => onChange(field.name, value)}
                  >
                    <SelectTrigger id={id}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {field.options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={id}
                    type={
                      field.kind === 'number'
                        ? 'number'
                        : field.kind === 'password'
                          ? 'password'
                          : 'text'
                    }
                    value={String(values[field.name] ?? '')}
                    placeholder={'placeholder' in field ? field.placeholder : undefined}
                    min={field.kind === 'number' ? field.min : undefined}
                    max={field.kind === 'number' ? field.max : undefined}
                    step={field.kind === 'number' ? (field.step ?? 1) : undefined}
                    onChange={(e) => onChange(field.name, e.target.value)}
                  />
                )}
                {field.help && (
                  <p className="text-xs text-muted-foreground">{field.help}</p>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function cnField(kind: Field['kind']): string {
  return kind === 'switch'
    ? 'sm:col-span-2'
    : 'flex flex-col gap-2';
}
