/** How much of a name's end stays when it is cut in the middle. */
const TAIL = 12

/**
 * A name cut in the middle with one ellipsis, only while it does not fit, so its prefix and distinctive end both stay
 * readable. Branches and worktrees of one topic differ at the end, where an ordinary ellipsis would hide it.
 */
export function MiddleCut({ text, title }: { text: string; title?: string }) {
  const cut = text.length > TAIL * 2 ? text.length - TAIL : text.length
  return (
    <span className="flex min-w-0 overflow-hidden whitespace-pre" title={title} aria-label={text}>
      <span className="min-w-0 truncate" aria-hidden="true">
        {text.slice(0, cut)}
      </span>
      {cut < text.length && (
        <span className="flex-none" aria-hidden="true">
          {text.slice(cut)}
        </span>
      )}
    </span>
  )
}
