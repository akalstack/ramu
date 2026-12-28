import type { ReactNode, Ref } from 'react'

const LINE = 'h-px min-w-6 flex-1 bg-(--line)'

/**
 * A thin line across the conversation with a few quiet words in its middle: something that happened to the thread,
 * where the agent's own work is a row with a mark. A piece of the line always stays on both sides. Assistive tech reads it as a
 * separator named `label`.
 */
export function DividerLine({
  label,
  children,
  ref,
}: {
  label: string
  children: ReactNode
  ref?: Ref<HTMLDivElement>
}) {
  return (
    <div ref={ref} className="flex min-h-6 min-w-0 items-center gap-3 text-caption text-muted-foreground">
      <span className={LINE} role="separator" aria-label={label} />
      {children}
      <span className={LINE} aria-hidden="true" />
    </div>
  )
}
