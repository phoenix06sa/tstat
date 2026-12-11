'use client';

export function SectionHeader({
  emoji,
  title,
  subtitle,
  meta,
  divider = true,
}: {
  emoji: string;
  title: string;
  subtitle?: string;
  meta?: string;
  divider?: boolean;
}) {
  return (
    <div className={divider ? 'pt-6 mt-2 border-t-2 border-line' : 'pt-1'}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden
            className="w-7 h-7 rounded-lg bg-[#edf3fc] border border-accent/20 flex items-center justify-center text-sm shrink-0"
          >
            {emoji}
          </span>
          <h2 className="heading text-lg text-fg truncate">{title}</h2>
        </div>
        {meta && (
          <span className="text-xs font-medium text-muted bg-panel-2 border border-line rounded-full px-2.5 py-0.5 shrink-0 tnum">
            {meta}
          </span>
        )}
      </div>
      {subtitle && (
        <p className="text-xs text-muted mt-1.5 pl-9 leading-relaxed">{subtitle}</p>
      )}
    </div>
  );
}
