import { cn } from 'cn'

/** A short line diff of a configuration file, added lines in green and removed ones in red. */
export function ConfigDiff({ diff, label }: { diff: string; label: string }) {
  return (
    <pre
      className="m-0 max-h-60 overflow-auto rounded-(--radius-s) bg-fill px-2 py-1.5 font-mono text-caption"
      aria-label={label}
    >
      {diff.split('\n').map((line, index) => (
        <div
          key={index}
          className={cn(
            'whitespace-pre-wrap break-words',
            line.startsWith('+') ? 'bg-ok-wash text-ok' : line.startsWith('-') ? 'text-bad' : 'text-muted-foreground',
          )}
        >
          {line}
        </div>
      ))}
    </pre>
  )
}
