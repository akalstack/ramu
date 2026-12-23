import { useState } from 'react'
import { View } from 'react-native'
import { SCREEN_NEXT_STEP_LABEL, type ScreenNextStep, type ScreenViewerProblem } from '@ramu/shared/screenViewerProblem'
import { font, space } from '../theme'
import { Button, T } from './ui'
import { useRowResize } from './useRowResize'

/**
 * Why a computer or test device screen cannot be shown or used: a short message, its one next step and, when the host
 * said more, its words behind Details. Drawn inside a `ViewerBanner` or on the empty screen.
 */
export function ScreenProblem({
  problem,
  onNext,
  t,
  busy,
  center,
}: {
  problem: ScreenViewerProblem
  onNext(step: ScreenNextStep): void
  t(text: string): string
  busy?: boolean
  center?: boolean
}) {
  const [open, setOpen] = useState(false)
  useRowResize(open)
  return (
    <View style={{ gap: space.s, alignItems: center ? 'center' : 'stretch' }}>
      <T size={font.control} style={center ? { textAlign: 'center' } : undefined}>
        {t(problem.text)}
      </T>
      {problem.next || problem.detail ? (
        <View style={{ flexDirection: 'row', gap: space.s, justifyContent: center ? 'center' : 'flex-end' }}>
          {problem.detail ? (
            <Button
              kind="ghost"
              title={open ? t('Hide details') : t('Details')}
              onPress={() => setOpen((value) => !value)}
            />
          ) : null}
          {problem.next ? (
            <Button
              kind="secondary"
              title={t(SCREEN_NEXT_STEP_LABEL[problem.next])}
              disabled={busy}
              onPress={() => onNext(problem.next!)}
            />
          ) : null}
        </View>
      ) : null}
      {open && problem.detail ? (
        <T tone="text2" size={font.caption} selectable>
          {problem.detail.slice(0, 2000)}
        </T>
      ) : null}
    </View>
  )
}
