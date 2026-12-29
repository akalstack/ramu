import { useSay } from '../i18n'
import { missingThread } from '../runtime/conversationOpen'
import { useStoreFields } from '../runtime/store'
import { useThreadLookup } from '../runtime/useThreadLookup'
import { space } from '../theme'
import { GoneThread, isGone, useGoneTitle } from './GoneThread'
import { LoadingLine } from './LoadingLine'
import { Header, Screen } from './Screen'
import { Button, T } from './ui'

/**
 * A page of a thread the phone does not hold yet, such as a file or a commit opened by a link: loading while its host
 * connects and is asked for the thread, and only then what became of it.
 */
export function ThreadNotHere({ id }: { id: string }) {
  const say = useSay()
  const listedOn = useStoreFields((s) => {
    const hostId = id.slice(0, Math.max(0, id.indexOf(':')))
    return { status: s.computers.find((computer) => computer.id === hostId)?.status, read: s.threadReads?.[hostId] }
  })
  const { lookup, again } = useThreadLookup(id, false, listedOn.status, listedOn.read)
  const missing = missingThread(listedOn.status, listedOn.read, lookup)
  const titleOf = useGoneTitle()
  return (
    <Screen bg="canvas">
      <Header title={titleOf(missing)} name="" />
      {isGone(missing) ? <GoneThread missing={missing} /> : null}
      {missing === 'loading' ? <LoadingLine style={{ marginVertical: space.xl }} /> : null}
      {missing === 'offline' || missing === 'error' ? (
        <T tone="text2" style={{ textAlign: 'center', padding: space.xl }}>
          {say('Can’t reach the host. Check that it’s online, then try again.')}
        </T>
      ) : null}
      {missing === 'error' ? (
        <Button kind="secondary" title={say('Try again')} style={{ alignSelf: 'center' }} onPress={again} />
      ) : null}
    </Screen>
  )
}
