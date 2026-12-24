import { useEffect, useMemo, useState } from 'react'
import { Image, Text, View } from 'react-native'
import type { InteractiveDocument, InteractiveReference } from '@ramu/shared/interactive'
import { interactiveSourceDiff } from '@ramu/shared/interactiveRevisions'
import { useLatestStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Segmented, Sheet, T } from './ui'

/** Project sources read as one text, file by file, so a diff shows what the agent edited rather than the bundle. */
const sourceOf = (document: InteractiveDocument) =>
  document.files?.length
    ? document.files
        .filter((file) => file.encoding !== 'base64')
        .map((file) => `// ${file.path}\n${file.content}`)
        .join('\n')
    : document.html

/** The previous and new versions side by side at phone or desktop width, with the source diff one tap away. */
export function InteractiveCompare({
  computerId,
  previous,
  current,
  document,
  onClose,
}: {
  computerId: string
  previous: InteractiveReference
  current: InteractiveReference
  document: InteractiveDocument | null
  onClose: () => void
}) {
  const latest = useLatestStore()
  const say = useSay()
  const { c } = useTheme()
  const [view, setView] = useState<'phone' | 'desktop' | 'source'>('phone')
  const [before, setBefore] = useState<InteractiveDocument | null>(null)
  const [wide, setWide] = useState<Record<number, string | null>>({})
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    void latest()
      .invoke(computerId, 'interactive.get', previous.sessionId, previous.id, previous.version)
      .then(setBefore)
      .catch(() => setFailed(true))
    for (const reference of [previous, current])
      void latest()
        .invoke(computerId, 'interactive.media', reference.sessionId, reference.id, reference.version)
        .then((media) => setWide((all) => ({ ...all, [reference.version]: media.wide })))
        .catch(() => {})
  }, [computerId, previous, current, latest])
  const diff = useMemo(
    () => (view === 'source' && before && document ? interactiveSourceDiff(sourceOf(before), sourceOf(document)) : []),
    [view, before, document],
  )
  const waiting = failed ? say('Host unavailable. Reconnect to load content.') : say('Loading content…')
  return (
    <Sheet open onClose={onClose} presentation="screen" title={say('Compare')}>
      <View style={{ padding: space.l, gap: space.m }}>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { key: 'phone', label: say('Phone') },
            { key: 'desktop', label: say('Desktop') },
            { key: 'source', label: say('Source changes') },
          ]}
        />
        {view === 'source' ? (
          <View style={{ backgroundColor: c.code, borderRadius: radius.s, padding: space.s }}>
            {diff.length ? (
              diff.slice(0, 600).map((line, index) => (
                <Text
                  key={index}
                  style={{
                    fontFamily: 'Menlo',
                    fontSize: font.caption,
                    color: line.kind === '+' ? c.ok : line.kind === '-' ? c.bad : c.text2,
                  }}
                >
                  {line.kind} {line.text}
                </Text>
              ))
            ) : (
              <T tone="text2">{before ? say('No source changes.') : waiting}</T>
            )}
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: space.m }}>
            {[
              { reference: previous, shot: before?.preview },
              { reference: current, shot: document?.preview },
            ].map(({ reference, shot }) => {
              const src = view === 'desktop' ? wide[reference.version] : shot
              return (
                <View key={reference.version} style={{ flex: 1, gap: space.xs }}>
                  <T size={font.caption} tone="text2">
                    v{reference.version}
                  </T>
                  {src ? (
                    <Image
                      accessibilityLabel={say('Preview of {title}').replace('{title}', `v${reference.version}`)}
                      source={{ uri: src }}
                      resizeMode="contain"
                      style={{ width: '100%', aspectRatio: view === 'desktop' ? 4 / 3 : 9 / 16 }}
                    />
                  ) : (
                    <T size={font.caption} tone="text2">
                      {say('No screenshot for this width.')}
                    </T>
                  )}
                </View>
              )
            })}
          </View>
        )}
      </View>
    </Sheet>
  )
}
