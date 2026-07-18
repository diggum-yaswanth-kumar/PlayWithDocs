import { cn } from '@/lib/utils';

/**
 * PlayWithDocs mark — original artwork: two stacked sheets whose top-right
 * corner folds away, with a play triangle cut out of the front sheet.
 * "Docs you can play with."
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
      className={cn('size-8', className)}
    >
      <defs>
        <linearGradient id="pwd-mark" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="hsl(var(--primary))" />
          <stop offset="1" stopColor="hsl(var(--accent))" />
        </linearGradient>
      </defs>

      {/* back sheet */}
      <rect
        x="9"
        y="2.5"
        width="18"
        height="23"
        rx="3.5"
        className="fill-primary/20"
      />

      {/* front sheet with folded corner */}
      <path
        d="M5 9.5A3.5 3.5 0 0 1 8.5 6h8.7c.4 0 .8.16 1.1.44l4.3 4.2c.29.28.45.67.45 1.07V26a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 5 26V9.5Z"
        fill="url(#pwd-mark)"
      />
      <path
        d="M17.4 6.2v3.6a2 2 0 0 0 2 2h3.5"
        stroke="hsl(var(--background))"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.55"
      />

      {/* play triangle */}
      <path
        d="M11.6 16.1c0-.86.94-1.39 1.67-.94l4.9 3.02c.7.43.7 1.45 0 1.88l-4.9 3.02c-.73.45-1.67-.08-1.67-.94v-6.04Z"
        fill="hsl(var(--background))"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <Logo />
      <span className="text-lg font-semibold tracking-tight">
        Play<span className="text-primary">With</span>Docs
      </span>
    </span>
  );
}
