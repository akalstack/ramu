import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { linkNamedHost, type LinkProgress } from '@ramu/shared/hostLinkFlow'
import { plainLinkError } from '@ramu/shared/hostLinks'
import { useSay } from '../i18n'
import { peerHost, useLinkTransport } from '../runtime/hostLinking'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space } from '../theme'
import { AskActions } from './RequestCard'
import { Button, T, Toggle } from './ui'

/**
 * The thread card's Link: lets agents on the thread's host start threads on the host they named, then lets the thread
 * carry on. The other direction is its own choice, off until the person turns it on.
 */
export function HostLinkButton({
  name,
  fromName,
  hostId,
  onLinked,
  children,
}: {
  name: string
  fromName?: string
  /** The host the thread runs on. */
  hostId?: string
  onLinked: () => void
  /** The other answer, beside Link. */
  children?: ReactNode
}) {
  const say = useSay()
  const { computers } = useStore()
  const transport = useLinkTransport()
  const [progress, setProgress] = useState<LinkProgress | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [linkBack, setLinkBack] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const source = computers?.find((computer) => computer.id === hostId)
  const here = fromName ?? source?.name ?? say('This host')
  const link = () => {
    if (!source) return
    const controller = new AbortController()
    abort.current = controller
    setError(null)
    void linkNamedHost({
      transport,
      from: { ...peerHost(source), name: here },
      name,
      hosts: computers.map(peerHost),
      alsoBack: linkBack,
      onBackFailed: (cause, to) => {
        const { text, values } = plainLinkError(cause, here, to)
        showError(`${say('Agents on {0} cannot start threads on {1} yet', { 0: to, 1: here })}: ${say(text, values)}`)
      },
      onProgress: (step, shown) => {
        setProgress(step)
        if (shown) setCode(shown)
      },
      signal: controller.signal,
    })
      .then(
        () => {
          if (!controller.signal.aborted) onLinked()
        },
        (cause: unknown) => {
          if (controller.signal.aborted) return
          const { text, values } = plainLinkError(cause, name, here)
          setError(say(text, values))
        },
      )
      .finally(() => setProgress(null))
  }
  const backLabel = say('Also let agents on {0} start threads on {1}', { 0: name, 1: here })
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <T size={font.control} style={{ flex: 1 }}>
          {backLabel}
        </T>
        <Toggle accessibilityLabel={backLabel} value={linkBack} disabled={!!progress} onValueChange={setLinkBack} />
      </View>
      {progress === 'approve' ? (
        <T size={font.caption} tone="text2">
          {say('Allow it on {name}, or on a device paired with it, when it shows {code}', { name, code })}
        </T>
      ) : null}
      {error ? (
        <T size={font.caption} tone="bad" accessibilityRole="alert">
          {error}
        </T>
      ) : null}
      <AskActions start>
        <Button
          title={progress ? say('Linking…') : error ? say('Try again') : say('Link')}
          disabled={!!progress || !source}
          onPress={link}
        />
        {children}
      </AskActions>
    </>
  )
}
