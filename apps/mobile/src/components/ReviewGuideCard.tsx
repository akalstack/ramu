import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import type { ReviewGuide, ReviewGuideStop } from '@ramu/shared/reviewGuide'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useLoadState } from '../runtime/useLoadState'
import { Button, Card, T, tap } from './ui'
import { ListSkeleton } from './Skeleton'

/**
 * The Guide tab on the phone, as on the desktop: an ordered tour an agent writes when asked, kept on the host for the
 * head it was written at. Each stop opens Files changed at its file.
 */
export function ReviewGuideCard({
  computerId,
  taskId,
  repoId,
  url,
  head,
  canWrite,
  onOpen,
}: {
  computerId: string
  taskId: string
  repoId: string
  url: string
  /** The head the diff shows, to say when the guide was written for an earlier one. */
  head: string | undefined
  canWrite: boolean
  onOpen: (stop: Pick<ReviewGuideStop, 'path' | 'line'>) => void
}) {
  const say = useSay()
  const store = useStore()
  const [guide, setGuide] = useState<ReviewGuide | null | undefined>(undefined)
  const [readError, setReadError] = useState(false)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void store.invoke(computerId, 'forge.reviewGuide', taskId, repoId, url).then(
      (value) => live && setGuide(value),
      () => live && setReadError(true),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
  }, [computerId, taskId, repoId, url])
  const load = useLoadState({
    hasData: guide !== undefined,
    loading: guide === undefined && !readError,
    error: readError,
  })
  const write = async () => {
    setWriting(true)
    setError(null)
    try {
      setGuide(await store.invoke(computerId, 'forge.writeReviewGuide', taskId, repoId, url))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setWriting(false)
    }
  }
  if (load.state === 'first-load') return load.skeleton ? <ListSkeleton rows={3} /> : null
  if (load.state === 'error')
    return (
      <T size={font.control} tone="bad">
        {say('The guide could not be read.')}
      </T>
    )
  const outdated = !!guide && !!head && guide.head !== head
  const action = (
    <Button
      title={writing ? say('Writing…') : guide ? say('Write again for the latest commit') : say('Write the guide')}
      kind={guide ? 'secondary' : 'primary'}
      busy={writing}
      disabled={!canWrite}
      onPress={() => void write()}
    />
  )
  const failure = error ? (
    <T size={font.control} tone="bad">
      {error}
    </T>
  ) : null
  if (!guide)
    return (
      <Card style={{ padding: space.l, gap: space.m }}>
        <T size={font.cardTitle} weight="600">
          {say('Review guide')}
        </T>
        <T size={font.caption} tone="text2">
          {say(
            'An agent reads the diff and writes a tour: what the pull request does, the files to read closely first and why, and the mechanical changes last.',
          )}
        </T>
        {action}
        {failure}
      </Card>
    )
  const close = guide.stops.filter((stop) => !stop.mechanical)
  const mechanical = guide.stops.filter((stop) => stop.mechanical)
  return (
    <View style={{ gap: space.m }}>
      <T size={font.caption} tone="text2">
        {say('Written by {0} · {1}', { 0: guide.model, 1: new Date(guide.at).toLocaleString() })}
      </T>
      {outdated ? (
        <Card style={{ padding: space.m, gap: space.s }}>
          <T size={font.caption} tone="need">
            {say('Written for an earlier commit.')}
          </T>
          {action}
        </Card>
      ) : null}
      {failure}
      <T size={font.body}>{guide.summary}</T>
      {close.length ? <Stops title={say('Read closely first')} stops={close} start={1} onOpen={onOpen} /> : null}
      {mechanical.length ? (
        <Stops title={say('Mechanical changes')} stops={mechanical} start={close.length + 1} onOpen={onOpen} />
      ) : null}
    </View>
  )
}

function Stops({
  title,
  stops,
  start,
  onOpen,
}: {
  title: string
  stops: ReviewGuideStop[]
  start: number
  onOpen: (stop: Pick<ReviewGuideStop, 'path' | 'line'>) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View style={{ gap: space.xs }}>
      <T size={font.caption} tone="text2" weight="600">
        {title}
      </T>
      <Card>
        {stops.map((stop, index) => (
          <Pressable
            key={`${stop.path}:${stop.line ?? ''}`}
            accessibilityRole="link"
            accessibilityHint={say('Open in Files changed')}
            onPress={() => {
              tap()
              onOpen(stop)
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              gap: space.s,
              padding: space.m,
              borderRadius: radius.s,
              backgroundColor: pressed ? c.pressed : 'transparent',
            })}
          >
            <T size={font.caption} tone="text2" style={{ width: 20, textAlign: 'right' }}>
              {`${start + index}.`}
            </T>
            <View style={{ flex: 1, gap: 2 }}>
              <T size={font.control} mono tone="accent" numberOfLines={2}>
                {stop.line ? `${stop.path}:${stop.line}` : stop.path}
              </T>
              {stop.why ? (
                <T size={font.caption} tone="text2">
                  {stop.why}
                </T>
              ) : null}
            </View>
          </Pressable>
        ))}
      </Card>
    </View>
  )
}
