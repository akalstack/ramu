import { Platform, View } from 'react-native'
import {
  BottomSheet,
  Button,
  Host,
  NavigationStack,
  RNHostView,
  ScrollView,
  Toolbar,
  ToolbarItem,
  VStack,
} from '@expo/ui/swift-ui'
import {
  background,
  labelStyle,
  navigationBarTitleDisplayMode,
  navigationTitle,
  presentationBackground,
  presentationCornerRadius,
  presentationDetents,
  presentationDragIndicator,
  scrollEdgeEffectStyle,
} from '@expo/ui/swift-ui/modifiers'
import { radius, space, useTheme } from '../theme'
import type { NativeSheetProps } from './NativeSheet'
import { BottomSearch } from './BottomSearch'
import { SheetFooter } from './SheetFooter'
import { useHostedWidth } from './hostedWidth'
import { useSay } from '../i18n'

const IOS = Number.parseInt(String(Platform.Version), 10)
/** The sheet's title bar, which a height detent counts; the home indicator's inset it adds itself. */
const TITLE_BAR = IOS < 26 ? 56 : 70

/** Native presentation, navigation chrome, dismissal and scroll-edge material for every iOS dialog. */
export function NativeSheet({
  open,
  onClose,
  title,
  children,
  scroll = true,
  fit = false,
  presentation,
  search,
  onBack,
  footer,
  onDismiss,
}: NativeSheetProps) {
  const { c, scheme } = useTheme()
  const say = useSay()
  const hosted = useHostedWidth()
  const content = (
    <RNHostView matchContents={scroll ? { vertical: true } : false} onLayout={hosted.onLayout}>
      <View
        onLayout={fit ? hosted.onContentLayout : undefined}
        style={{
          width: hosted.width,
          backgroundColor: c.window,
          // Content that scrolls itself reaches the sheet's bottom edge, so the line being typed can sit right above the
          // keyboard instead of under a strip of padding.
          ...(scroll ? { paddingBottom: footer ? 0 : space.l } : { flex: 1 }),
        }}
      >
        {/* Under the title, as in every other search sheet: a bottom-bar field folded into a lone magnifier button
            that floated over the list. */}
        {search ? <BottomSearch {...search} inputOnly /> : null}
        {children}
        {footer && !scroll ? <SheetFooter>{footer}</SheetFooter> : null}
      </View>
    </RNHostView>
  )
  // A scrolling body's footer sits outside the scroll view: inside it, the footer scrolled with the content and was cut
  // off at the bottom of the medium detent. Outside, the stack keeps it above the home indicator and the list scrolls.
  const pinned =
    footer && scroll ? (
      <RNHostView matchContents={{ vertical: true }}>
        <View style={{ width: hosted.width, backgroundColor: c.window }}>
          <SheetFooter>{footer}</SheetFooter>
        </View>
      </RNHostView>
    ) : null
  return (
    <Host colorScheme={scheme} seedColor={c.text} style={{ position: 'absolute', width: 0, height: 0 }}>
      <BottomSheet
        isPresented={open}
        onIsPresentedChange={(presented) => {
          if (!presented) onClose()
        }}
        onDismiss={onDismiss}
      >
        <NavigationStack
          modifiers={[
            presentationBackground(c.window),
            presentationDetents(
              presentation === 'screen' || search
                ? ['large']
                : fit && hosted.height
                  ? [{ height: TITLE_BAR + hosted.height }]
                  : ['medium', 'large'],
            ),
            presentationDragIndicator('visible'),
            // iOS 26 rounds its sheets to follow the display, further than ours; older ones barely round them at all.
            ...(IOS < 26 ? [presentationCornerRadius(radius.sheet)] : []),
          ]}
        >
          <Toolbar
            modifiers={[navigationTitle(title ?? ''), navigationBarTitleDisplayMode('inline'), background(c.window)]}
          >
            {scroll ? (
              <VStack spacing={0}>
                <ScrollView modifiers={[scrollEdgeEffectStyle('soft', 'top')]}>{content}</ScrollView>
                {pinned}
              </VStack>
            ) : (
              content
            )}
            <Toolbar.Content>
              {/* At the sheet's first level Close leads, as iOS sheets have it. A level down, the back arrow takes that
                  place and Close moves to the trailing side, so one sheet goes deep instead of stacking another. */}
              <ToolbarItem placement="cancellationAction">
                {onBack ? (
                  <Button
                    label={say('Back')}
                    systemImage="chevron.left"
                    modifiers={[labelStyle('iconOnly')]}
                    onPress={onBack}
                  />
                ) : (
                  <Button role="close" onPress={onClose} />
                )}
              </ToolbarItem>
              {onBack ? (
                <ToolbarItem placement="primaryAction">
                  <Button role="close" onPress={onClose} />
                </ToolbarItem>
              ) : null}
            </Toolbar.Content>
          </Toolbar>
        </NavigationStack>
      </BottomSheet>
    </Host>
  )
}
