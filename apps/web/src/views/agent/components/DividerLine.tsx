import type { ReactNode } from 'react'

const LINE = 'h-px min-w-6 flex-1 bg-(--line)'

/**
 * A thin line across the conversation with a few quiet words in its middle: something that happened to the thread,
 * where the agent's own work is a row with a mark. The words are cut before the lines go. Assistive tech reads it as a
 * separator named `label`.
 */
export function DividerLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-6 min-w-0 items-center gap-3 text-caption text-muted-foreground">
      <span className={LINE} role="separator" aria-label={label} />
      {children}
      <span className={LINE} aria-hidden="true" />
    </div>
  )
}
