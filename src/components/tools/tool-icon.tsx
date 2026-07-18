import {
  Archive,
  Combine,
  Crop,
  EyeOff,
  FileArchive,
  FileMinus,
  FileOutput,
  FileText,
  FileType2,
  GitCompare,
  Globe,
  Image as ImageIcon,
  Images,
  LayoutGrid,
  ListOrdered,
  Lock,
  LockOpen,
  MonitorPlay,
  PenLine,
  Presentation,
  RotateCw,
  ScanLine,
  ScanText,
  Scissors,
  Sheet,
  Signature,
  Stamp,
  Table,
  TextCursorInput,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import type { ToolCategory } from '@/types';

/** Registry `icon` strings resolved to components — kept client-side only. */
const ICONS: Record<string, LucideIcon> = {
  Archive,
  Combine,
  Crop,
  EyeOff,
  FileArchive,
  FileMinus,
  FileOutput,
  FileText,
  FileType2,
  GitCompare,
  Globe,
  Image: ImageIcon,
  Images,
  LayoutGrid,
  ListOrdered,
  Lock,
  LockOpen,
  MonitorPlay,
  PenLine,
  Presentation,
  RotateCw,
  ScanLine,
  ScanText,
  Scissors,
  Sheet,
  Signature,
  Stamp,
  Table,
  TextCursorInput,
  Wrench,
};

/** Each category gets its own hue so the grid is scannable at a glance. */
export const CATEGORY_STYLES: Record<
  ToolCategory,
  { label: string; chip: string; icon: string }
> = {
  organize: {
    label: 'Organize',
    chip: 'bg-primary/10 text-primary',
    icon: 'bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground',
  },
  optimize: {
    label: 'Optimize',
    chip: 'bg-accent/10 text-accent',
    icon: 'bg-accent/10 text-accent group-hover:bg-accent group-hover:text-accent-foreground',
  },
  edit: {
    label: 'Edit',
    chip: 'bg-warning/15 text-warning-foreground dark:text-warning',
    icon: 'bg-warning/15 text-warning-foreground dark:text-warning group-hover:bg-warning group-hover:text-warning-foreground',
  },
  security: {
    label: 'Security',
    chip: 'bg-destructive/10 text-destructive',
    icon: 'bg-destructive/10 text-destructive group-hover:bg-destructive group-hover:text-destructive-foreground',
  },
  'convert-to-pdf': {
    label: 'To PDF',
    chip: 'bg-success/12 text-success',
    icon: 'bg-success/12 text-success group-hover:bg-success group-hover:text-success-foreground',
  },
  'convert-from-pdf': {
    label: 'From PDF',
    chip: 'bg-secondary text-secondary-foreground',
    icon: 'bg-secondary text-secondary-foreground group-hover:bg-foreground group-hover:text-background',
  },
};

export function ToolIcon({
  name,
  category,
  className,
}: {
  name: string;
  category: ToolCategory;
  className?: string;
}) {
  const Icon = ICONS[name] ?? FileText;
  return (
    <span
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-xl transition-colors duration-300',
        CATEGORY_STYLES[category].icon,
        className,
      )}
    >
      <Icon className="size-5" />
    </span>
  );
}
