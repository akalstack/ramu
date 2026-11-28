import { Server } from 'lucide-react'
import { t } from '../../i18n'

/**
 * Which host a project row's threads run on, where the sidebar lists several hosts' projects together. One host is
 * named; several are a count that names them on hover, so the project's own name keeps the room.
 */
export function HostMark({ names }: { names: string[] }) {
  if (!names.length) return null
  const all = names.join(', ')
  if (names.length === 1)
    return (
      <span className="host-mark max-w-[45%] flex-none truncate text-caption text-muted-foreground" title={all}>
        {all}
      </span>
    )
  return (
    <span
      className="host-mark inline-flex flex-none items-center gap-1 text-caption tabular-nums text-muted-foreground"
      title={all}
      aria-label={t('On {0} hosts: {1}', { 0: names.length, 1: all })}
    >
      <Server size={12} aria-hidden="true" />
      {names.length}
    </span>
  )
}
