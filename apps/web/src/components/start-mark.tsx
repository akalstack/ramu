import type { StartMark as Mark } from '@ramu/shared/startMark'
import { FolderClosed, Hash } from '@/icons'
import { AnimatedMark } from '../Brand'

/** A start screen's big mark (see `startMark`): Ramu's logo, a project's initial or folder, or a topic's icon. */
export function StartMark({ mark, size = 56 }: { mark: Mark; size?: number }) {
  if (mark.kind === 'ramu') return <AnimatedMark className="start-mark" size={size} />
  return (
    <span
      aria-hidden
      className="start-mark mb-2 flex flex-none items-center justify-center rounded-(--radius-l) bg-hover font-semibold text-muted-foreground"
      style={{ width: size - 2, height: size - 2, fontSize: Math.round(size * 0.44) }}
    >
      {mark.kind === 'initial' ? (
        mark.letter
      ) : mark.kind === 'folder' ? (
        <FolderClosed size={Math.round(size * 0.44)} />
      ) : mark.icon ? (
        mark.icon
      ) : (
        <Hash size={Math.round(size * 0.44)} />
      )}
    </span>
  )
}
