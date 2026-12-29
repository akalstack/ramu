import { useRouter } from 'expo-router'
import { useSay } from '../i18n'
import { space } from '../theme'
import type { missingThread } from '../runtime/conversationOpen'
import { Button, T } from './ui'

type Missing = ReturnType<typeof missingThread>
type Gone = 'deleted' | 'project-deleted' | 'unknown' | 'missing'

const WORDS: Record<Gone, { title: string; body: string }> = {
  deleted: { title: 'This thread was deleted', body: 'This thread is no longer on its host.' },
  'project-deleted': { title: 'This project was deleted', body: 'This project is no longer on its host.' },
  // Not deleted as far as anyone knows: a start that never reached the host, or a host that keeps no record of it.
  unknown: {
    title: 'Thread not found',
    body: 'Its host does not have it under this link. If it is there, it is in your list.',
  },
  missing: { title: 'Thread not found', body: 'Pair the host this thread is on to open it.' },
}
/** Whether a thread cannot be opened from here, however long one waits. */
export const isGone = (missing: Missing): missing is Gone => missing in WORDS

/** What the header says of a thread that cannot be opened; nothing while it still may. */
export const useGoneTitle = () => {
  const say = useSay()
  return (missing: Missing) => (isGone(missing) ? say(WORDS[missing].title) : '')
}

/** Why a thread cannot be opened, and the way on: the lists. */
export function GoneThread({ missing }: { missing: Gone }) {
  const say = useSay()
  const router = useRouter()
  return (
    <>
      <T tone="text2" style={{ textAlign: 'center', padding: space.xl }}>
        {say(WORDS[missing].body)}
      </T>
      <Button
        kind="secondary"
        title={say('Go to threads')}
        style={{ alignSelf: 'center' }}
        onPress={() => router.dismissTo('/work')}
      />
    </>
  )
}
