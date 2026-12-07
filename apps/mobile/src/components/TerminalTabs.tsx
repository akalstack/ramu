import { useEffect, useRef } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { Plus, X } from '../icons'
import type { TerminalInfo } from '@ramu/shared/api'
import { font, radius, useTheme } from '../theme'
import { T } from './ui'
import { useSay } from '../i18n'
import { StatusGlyph } from './StatusGlyph'

/** One tab per shell in this workspace, scrolling sideways like the desktop's terminal tabs and Termius. */
export function TerminalTabs({
  tabs,
  active,
  busy,
  onSelect,
  onClose,
  onNew,
}: {
  tabs: TerminalInfo[]
  active: number
  busy?: boolean
  onSelect(index: number): void
  onClose(tab: TerminalInfo): void
  onNew(): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const scroll = useRef<import('react-native').ScrollViewInstance>(null)
  const frames = useRef(new Map<string, { x: number; width: number }>())
  const viewport = useRef(0)
  // Keep the active tab in view when it changes or a new shell opens.
  useEffect(() => {
    const frame = frames.current.get(tabs[active]?.id ?? '')
    if (frame)
      scroll.current?.scrollTo({ x: Math.max(0, frame.x + frame.width / 2 - viewport.current / 2), animated: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [active, tabs.length] by design; the values it reads beyond these are current as of that run
  }, [active, tabs.length])
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: 10, paddingTop: 6, gap: 6 }}
      onLayout={(event) => {
        viewport.current = event.nativeEvent.layout.width
      }}
    >
      {tabs.map((tab, index) => {
        const selected = index === active
        return (
          <View
            key={tab.id}
            onLayout={(event) =>
              frames.current.set(tab.id, { x: event.nativeEvent.layout.x, width: event.nativeEvent.layout.width })
            }
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              height: 34,
              borderRadius: radius.full,
              backgroundColor: selected ? c.accentSoft : c.fill,
            }}
          >
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={
                tab.exited ? say('Shell {0}, ended', { 0: index + 1 }) : say('Shell {0}', { 0: index + 1 })
              }
              onPress={() => onSelect(index)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingLeft: 12,
                paddingRight: selected ? 4 : 12,
                height: 34,
              }}
            >
              <StatusGlyph status={tab.exited ? 'idle' : 'running'} size={10} label={null} />
              <T
                size={font.control}
                weight={selected ? '600' : '500'}
                tone={selected ? 'accent' : 'text2'}
                numberOfLines={1}
              >
                {tab.exited ? say('Shell {0} · ended', { 0: index + 1 }) : say('Shell {0}', { 0: index + 1 })}
              </T>
            </Pressable>
            {selected ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('Close shell {0}', { 0: index + 1 })}
                hitSlop={6}
                onPress={() => onClose(tab)}
                style={{ width: 30, height: 34, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={14} color={c.text2} />
              </Pressable>
            ) : null}
          </View>
        )
      })}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={say('New terminal')}
        disabled={busy}
        onPress={onNew}
        style={{
          width: 34,
          height: 34,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.fill,
          opacity: busy ? 0.4 : 1,
        }}
      >
        <Plus size={16} color={c.text2} />
      </Pressable>
    </ScrollView>
  )
}
