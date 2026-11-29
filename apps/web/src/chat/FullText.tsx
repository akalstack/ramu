import { useEffect, useState, type ReactNode } from 'react'
import { parseToolPicture } from '@ramu/shared/chat/toolPictures'
import { Button } from '@/components/desktop-button'
import { useHost } from '../workspace/HostProvider'
import { t } from '../i18n'

/**
 * Long output kept on the host until here: its row is open, so the whole of it is read. Its start shows meanwhile, and
 * stays when the host cannot be reached.
 */
export function FullText({
  text,
  more,
  children,
}: {
  text: string
  more: string
  children: (text: string) => ReactNode
}) {
  const { invoke } = useHost()
  const [attempt, setAttempt] = useState(0)
  const [read, setRead] = useState<{ more: string; attempt: number; text: string | null } | null>(null)
  useEffect(() => {
    const reference = parseToolPicture(more)
    let active = true
    void (reference ? invoke('agent.toolText', reference) : Promise.resolve(null)).then(
      (whole) => active && setRead({ more, attempt, text: whole }),
      () => active && setRead({ more, attempt, text: null }),
    )
    return () => {
      active = false
    }
  }, [more, attempt, invoke])
  const done = read?.more === more && read.attempt === attempt ? read : null
  if (typeof done?.text === 'string') return children(done.text)
  return (
    <>
      {children(`${text}…`)}
      <div className="mt-1 flex items-center gap-2 text-caption text-muted-foreground" role="status">
        {done ? t('The rest of this output could not be loaded.') : t('Loading the rest…')}
        {done && (
          <Button variant="link" size="xs" onClick={() => setAttempt((count) => count + 1)}>
            {t('Try again')}
          </Button>
        )}
      </div>
    </>
  )
}
