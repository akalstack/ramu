import { pastScrollEdge, returnHold, returnOffset } from '../runtime/scrollSurface'
import { boundedRevealOffset, type ScrollMetrics } from '../runtime/revealOffset'
import { LegendList, type LegendListProps, type LegendListRef } from '@legendapp/list/react-native'
import { KeyboardAwareLegendList } from '@legendapp/list/keyboard'
import { goBackOrHome } from '../runtime/navigation'
import { backHistory, keepScreenTitle, type NavigationNode } from '../runtime/screenNames'
import { useLatestStore } from '../runtime/store'
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from 'react'
import {
  Alert,
  Keyboard,
  Platform,
  StyleSheet,
  UIManager,
  Pressable,
  ScrollView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  View,
  type StyleProp,
  type ViewStyle,
  type ViewProps,
  type LayoutChangeEvent,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { withGutter } from '../runtime/readableColumn'
import { MenuView, type MenuComponentRef } from '@react-native-menu/menu'
import { Stack, useFocusEffect, useNavigation, useRoute, useRouter } from 'expo-router'
import { ScrollViewMarker } from 'react-native-screens/experimental'
import { ArrowLeft, ChevronLeft, MoreHorizontal, X } from '../icons'
import { TEXT_SCALE, control, font, radius, space, transcriptRow, useTheme } from '../theme'
import { Glass, floatingChrome } from './Glass'
import { Button, IconButton, T, tap, type Icon } from './ui'
import { useReadableColumn } from './ReadableColumn'
import { useSay, useT } from '../i18n'
import { useInDetailPane } from './paneContext'
import { ScreenCovered, useScreenCovered } from './screenCovered'

const BAR = 44
/** How far the system's text size grows the words in a navigation bar, whose height is fixed. */
export const BAR_TEXT_CAP = 1.2
/** A bar's one-line title in its font's own line, whose middle is that of the capitals; Android would pad it on top. */
const ONE_LINE = { includeFontPadding: false } as const
// ScrollViewMarker is a react-native-screens "gamma" view: its native side is only compiled when pods are
// installed with RNS_GAMMA_ENABLED=1 (app.config.js sets that by default). In a build without it, creating the
// view throws in Fabric's createNode, so ask the native registry first and fall back to the JS edge below.
function hasNativeMarker() {
  try {
    return Platform.OS === 'ios' && UIManager.hasViewManagerConfig('RNSScrollViewMarker')
  } catch {
    return false
  }
}
const scrollViewMarker = hasNativeMarker()
/** True when UIKit draws the scroll-edge effect and large title itself; otherwise screens use `TopFade` and `LargeTitle`. */
export const nativeScrollEdge = scrollViewMarker
// iOS reports its version as a string such as "26.0.1", which Number() turns into NaN, so compare the major version only.
/** iOS 26 or later: Liquid Glass bars, which large titles need transparent and which stand taller than older bars. */
export const liquidGlass = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26
const scrollEdges = { top: 'soft', bottom: 'hidden', left: 'hidden', right: 'hidden' } as const
function PrimaryScroll({ children }: { children: NonNullable<ReactNode> }) {
  if (Platform.OS === 'ios')
    return scrollViewMarker ? (
      <ScrollViewMarker style={{ flex: 1 }} scrollEdgeEffects={scrollEdges}>
        {children}
      </ScrollViewMarker>
    ) : (
      children
    )
  return children
}
const noScrollEdges = { top: 'hidden', bottom: 'hidden', left: 'hidden', right: 'hidden' } as const
/**
 * A small scroll view inside floating chrome, such as the pills at the top of the composer. On iOS 26 UIKit softens the
 * edge of any scroll view that sits by a glass surface or the keyboard, which blurs these pills as if they ran under a
 * bar; this turns that effect off for the one scroll view it wraps.
 */
export function ChromeScroll({ children }: { children: NonNullable<ReactNode> }) {
  return scrollViewMarker ? <ScrollViewMarker scrollEdgeEffects={noScrollEdges}>{children}</ScrollViewMarker> : children
}

/**
 * Page lists and scroll views keep their content in the readable column on a tablet unless they pass `fullWidth`: code and
 * diffs, and screens under a native large title, which stays at the leading edge, so their rows line up with it.
 */
type Readable = { fullWidth?: boolean }
function useReadableProps(
  props: { contentContainerStyle?: StyleProp<ViewStyle>; onLayout?: (event: LayoutChangeEvent) => void },
  enabled: boolean,
  /** Across the whole screen: only a notch at the side of a phone turned over keeps its room. */
  whole: boolean,
) {
  const column = useReadableColumn(enabled)
  const insets = useSafeAreaInsets()
  const { onLayout } = props
  return {
    contentContainerStyle:
      whole && (insets.left || insets.right)
        ? [
            props.contentContainerStyle,
            withGutter(StyleSheet.flatten(props.contentContainerStyle), insets.left, insets.right),
          ]
        : column.contentContainerStyle(props.contentContainerStyle),
    onLayout: (event: LayoutChangeEvent) => {
      column.onLayout(event)
      onLayout?.(event)
    },
  }
}
const RESTS = [
  { top: 0, left: 0, bottom: 0, right: 0 },
  { top: 0, left: 0, bottom: 0.5, right: 0 },
] as const
/**
 * As the keyboard hides, React Native takes its room away from a scroll view and then sets the position it had, even
 * one that is now past the end. UIKit leaves that alone, so a short page such as Needs you stayed scrolled under its
 * bar until touched. Any change to the inset makes UIKit bring the position back into range, and moves nothing that is
 * already in it, so each time the keyboard has hidden the bottom inset changes by half a point.
 */
function useKeyboardRest() {
  const [rest, setRest] = useState<0 | 1>(0)
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    const hidden = Keyboard.addListener('keyboardDidHide', () => setRest((current) => (current ? 0 : 1)))
    return () => hidden.remove()
  }, [])
  return RESTS[rest]
}
/** Brings a message at window position `top` (and `height`) into view on the page that holds it. */
const RevealContext = createContext<((top: number, height: number) => void) | null>(null)

export function PageScrollView({
  ref,
  horizontal,
  fullWidth,
  ...props
}: ComponentProps<typeof ScrollView> & Readable & { ref?: Ref<import('react-native').ScrollViewInstance> }) {
  const readable = useReadableProps(props, !horizontal && !fullWidth, !horizontal && !!fullWidth)
  const keyboardInset = useKeyboardRest()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const own = useRef<ScrollViewInstance | null>(null)
  const metrics = useRef<ScrollMetrics>({ offset: 0, viewport: 0, content: 0, insetTop: 0, insetBottom: 0 })
  const setRef = useCallback(
    (instance: ScrollViewInstance | null) => {
      own.current = instance
      if (typeof ref === 'function') ref(instance)
      else if (ref) ref.current = instance
    },
    [ref],
  )
  // Clear of the header above and of a floating action bar below.
  const reveal = useCallback(
    (top: number, size: number) => {
      const to = boundedRevealOffset(
        { top, height: size },
        { top: insets.top + 96, bottom: height - insets.bottom - 120 },
        metrics.current,
      )
      if (to !== null) own.current?.scrollTo({ y: to, animated: true })
    },
    [height, insets.bottom, insets.top],
  )
  const { onScroll, onContentSizeChange } = props
  // A page scrolls when it is laid out and scrolled to a message; between scrolls the position is all that is kept.
  const tracked = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, layoutMeasurement, contentSize, contentInset } = event.nativeEvent
      metrics.current = {
        offset: contentOffset.y,
        viewport: layoutMeasurement.height,
        content: contentSize.height,
        insetTop: contentInset?.top ?? metrics.current.insetTop,
        insetBottom: contentInset?.bottom ?? metrics.current.insetBottom,
      }
      onScroll?.(event)
    },
    [onScroll],
  )
  const trackedLayout = useCallback(
    (event: LayoutChangeEvent) => {
      metrics.current.viewport = event.nativeEvent.layout.height
      readable.onLayout(event)
    },
    [readable],
  )
  const trackedContentSize = useCallback(
    (w: number, h: number) => {
      metrics.current.content = h
      onContentSizeChange?.(w, h)
    },
    [onContentSizeChange],
  )
  // A field inside a page scrolls above the keyboard on iOS (Android resizes the window). Screens that pad their own
  // bottom composer for the keyboard pass `automaticallyAdjustKeyboardInsets={false}`.
  const view = (
    <ScrollView
      automaticallyAdjustKeyboardInsets={!horizontal}
      keyboardShouldPersistTaps="handled"
      contentInset={horizontal ? undefined : keyboardInset}
      // Lets a page go back to its top above 0, where it rests under a transparent bar (see `useScrolledUnderBar`).
      scrollToOverflowEnabled={!horizontal}
      scrollEventThrottle={100}
      {...props}
      {...readable}
      onLayout={horizontal ? readable.onLayout : trackedLayout}
      onContentSizeChange={horizontal ? onContentSizeChange : trackedContentSize}
      onScroll={horizontal ? onScroll : tracked}
      ref={setRef}
      horizontal={horizontal}
    />
  )
  return horizontal ? (
    view
  ) : (
    <RevealContext.Provider value={reveal}>
      <PrimaryScroll>{view}</PrimaryScroll>
    </RevealContext.Provider>
  )
}

/**
 * A message that answers what the person just did, such as an error after a tap. When `when` names a new message and
 * the page is scrolled away from it, the page scrolls to it, so what happened is never off screen.
 */
export function Revealed({ when, onLayout, ...props }: ViewProps & { when: string | null }) {
  const reveal = useContext(RevealContext)
  const view = useRef<ComponentRef<typeof View>>(null)
  const laidOut = useRef(false)
  const measure = useCallback(
    () => view.current?.measureInWindow((_x, top, _width, size) => reveal?.(top, size)),
    [reveal],
  )
  useEffect(() => {
    if (!when || !laidOut.current) return
    const frame = requestAnimationFrame(measure)
    return () => cancelAnimationFrame(frame)
  }, [when, measure])
  return (
    <View
      {...props}
      ref={view}
      onLayout={(event) => {
        onLayout?.(event)
        if (laidOut.current) return
        laidOut.current = true
        if (when) measure()
      }}
    />
  )
}

/**
 * An error answering what the person just did: read out as it appears, and brought into view when the page has
 * scrolled away from it. Outside a page (a sheet, a card in a list) it is the plain error line.
 */
export function ActionError({ children, ...props }: ComponentProps<typeof T> & { children: string }) {
  return (
    <Revealed when={children}>
      <T tone="bad" accessibilityRole="alert" accessibilityLiveRegion="polite" {...props}>
        {children}
      </T>
    </Revealed>
  )
}

/**
 * A page's long list on LegendList, in the page's reading column: only the rows near the screen are mounted, whatever
 * the list's length. Rows keep their own state (a swipe, an open section) unless a list opts into reusing them.
 */
export function PageLegendList<T>({
  ref,
  recycleItems = false,
  fullWidth,
  ...props
}: LegendListProps<T> & Readable & { ref?: Ref<LegendListRef> }) {
  const { c } = useTheme()
  const readable = useReadableProps(props, !props.horizontal && !fullWidth, !props.horizontal && !!fullWidth)
  return (
    <PrimaryScroll>
      <LegendList
        {...props}
        {...readable}
        ref={ref}
        // Lets a page go back to its top above 0, where it rests under a transparent bar (see `useScrolledUnderBar`).
        scrollToOverflowEnabled={!props.horizontal}
        recycleItems={recycleItems}
        style={[{ backgroundColor: c.page }, props.style]}
      />
    </PrimaryScroll>
  )
}

/**
 * The web list cuts each item at its own box (`contain: paint`), which sliced off a row's fill where it reaches past the
 * reading column. So the outer points of the column's padding move inside the items and what stands around them.
 */
function roomForRowFills<T>({
  contentContainerStyle,
  renderItem,
  ListHeaderComponent,
  ListFooterComponent,
  ListEmptyComponent,
}: LegendListProps<T>) {
  const { paddingHorizontal, ...style } = StyleSheet.flatten(contentContainerStyle) as ViewStyle
  const side = Number(paddingHorizontal ?? style.padding ?? 0)
  const room = Math.min(transcriptRow.pad, side)
  const inset = (content: ReactNode) => content && <View style={{ paddingHorizontal: room }}>{content}</View>
  const item = renderItem as ((info: unknown) => ReactNode) | undefined
  return {
    // Both sides by name: the web list hands this to a plain element, which has no `paddingHorizontal`.
    contentContainerStyle: { ...style, paddingLeft: side - room, paddingRight: side - room },
    renderItem: item && ((info: unknown) => inset(item(info))),
    ListHeaderComponent: inset(ListHeaderComponent as ReactNode),
    ListFooterComponent: inset(ListFooterComponent as ReactNode),
    ListEmptyComponent: inset(ListEmptyComponent as ReactNode),
  }
}

/**
 * A thread's transcript on LegendList's keyboard-aware list, in the page's reading column: only the rows near the screen
 * are mounted, it opens at its end without laying out everything above it, and it keeps the end above the message box
 * and the keyboard by itself. Rows keep their own state (an open tool call, words still fading
 * in), so a row is remounted rather than reused for another item unless a list opts in.
 */
export function PageKeyboardLegendList<T>({
  ref,
  recycleItems = false,
  fullWidth,
  webEndInset,
  ...props
}: ComponentProps<typeof KeyboardAwareLegendList<T>> &
  Readable & {
    ref?: Ref<LegendListRef>
    /**
     * Web-only numeric end inset matching `contentInsetEndAdjustment`: `KeyboardChatScrollView` applies its inset via
     * iOS `contentInset` / Android `contentInsetBottom` which react-native-web ignores, so web renders `LegendList`
     * directly with its built-in trailing spacer.
     */
    webEndInset?: number
  }) {
  const { c } = useTheme()
  const readable = useReadableProps(
    props as LegendListProps<T>,
    !props.horizontal && !fullWidth,
    !props.horizontal && !!fullWidth,
  )
  if (Platform.OS === 'web') {
    const {
      applyWorkaroundForContentInsetHitTestBug: _hitTest,
      automaticallyAdjustsScrollIndicatorInsets: _autoIndicator,
      contentInsetAdjustmentBehavior: _insetBehavior,
      contentInsetEndAdjustment,
      freeze: _freeze,
      keyboardDismissMode: _dismissMode,
      keyboardLiftBehavior: _lift,
      keyboardOffset: _offset,
      keyboardShouldPersistTaps: _persistTaps,
      onEndVisible: _endVisible,
      scrollIndicatorInsets: _indicatorInsets,
      scrollsToTop: _scrollsToTop,
      ...webProps
    } = props
    const endSpace = webEndInset ?? contentInsetEndAdjustment?.value ?? 0
    // @legendapp/list's web bundle accepts numeric `contentInsetEndAdjustment` and renders the trailing spacer inside the scroll container.
    const webListProps = {
      ...webProps,
      ...readable,
      ...roomForRowFills({ ...webProps, ...readable } as LegendListProps<T>),
      contentInsetEndAdjustment: endSpace,
    } as LegendListProps<T>
    return (
      <LegendList
        {...webListProps}
        ref={ref}
        alignItemsAtEnd={!!props.alignItemsAtEnd && !!props.data?.length}
        recycleItems={recycleItems}
        style={[{ backgroundColor: c.page }, props.style]}
      />
    )
  }
  // Not in `PrimaryScroll`: the keyboard-aware list puts the keyboard library's clipping view around its scroll view,
  // and the native marker only finds a scroll view that is its direct child. It found none here, so it set no edge
  // effect, and a debug build aborted on its "Failed to find ScrollView" assertion.
  return (
    <KeyboardAwareLegendList
      // A conversation's top is its oldest message: tapping the status bar would leave your place and load the whole
      // history above it, so that tap is left to list screens, where the top is what is newest.
      scrollsToTop={false}
      {...props}
      {...readable}
      ref={ref}
      // With no rows the list sends its hints and notices to the very bottom without its end inset, behind the message
      // box. They start at the top instead; its own padding keeps rows clear of the box.
      alignItemsAtEnd={!!props.alignItemsAtEnd && !!props.data?.length}
      recycleItems={recycleItems}
      style={[{ backgroundColor: c.page }, props.style]}
    />
  )
}

type HeaderButtonProps = {
  icon: Icon
  label: string
  onPress?: () => void
  /** The iOS bar draws this one, never `icon`; without it every action there looked like a ••• menu. */
  systemIcon: NonNullable<ComponentProps<typeof Stack.Toolbar.Button>['icon']>
  /** Stable native item identity, retained when an action changes between destinations. */
  actionId?: string
  /** Shown but not usable yet: an action that stays in the bar instead of popping in once it applies. */
  disabled?: boolean
}

/** A navigation-bar action. On iOS it is a glass circle (iOS 26 bar buttons); on Android a plain icon button. */
export function HeaderButton({ icon: I, label, onPress, disabled }: HeaderButtonProps) {
  const { c } = useTheme()
  if (!floatingChrome) return <IconButton icon={I} label={label} onPress={onPress} disabled={disabled} />
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={{ width: BAR, height: BAR, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
    >
      <I size={21} color={c.text} strokeWidth={1.9} />
    </Pressable>
  )
}

export type HeaderMenuAction = {
  label: string
  /** A second line under the label. */
  detail?: string
  onPress(): void
  destructive?: boolean
  disabled?: boolean
  icon?: ComponentProps<typeof Stack.Toolbar.MenuAction>['icon']
  /** Consecutive actions sharing a section render as one inline group, divided from the next like an iOS menu section. */
  section?: string
  /** Consecutive actions sharing a submenu open from one row of their section, so a long list stays short. */
  submenu?: { title: string; icon?: ComponentProps<typeof Stack.Toolbar.Menu>['icon'] }
  /** Consecutive actions of a submenu sharing a part are set apart from the next inside it. */
  part?: string
}
/** A native menu anchored to the toolbar button; other platforms retain their existing action surface. */
export function HeaderMenu({ label, onPress }: { label: string; actions: HeaderMenuAction[]; onPress(): void }) {
  return <HeaderButton icon={MoreHorizontal} systemIcon="ellipsis" label={label} onPress={onPress} />
}

/** Groups bar buttons into one glass capsule, like the trailing items of an iOS 26 navigation bar. */
function ButtonGroup({ children }: { children: ReactNode }) {
  if (!floatingChrome) return <View style={{ flexDirection: 'row', alignItems: 'center' }}>{children}</View>
  return (
    <Glass
      radius={radius.full}
      interactive
      style={{ flexDirection: 'row', alignItems: 'center', height: BAR, minWidth: BAR, justifyContent: 'center' }}
    >
      {children}
    </Glass>
  )
}

/**
 * Android's bar has no back history of its own, so its Back keeps the iOS shortcut: a tap goes back, and holding it lists
 * the earlier screens to jump straight to one.
 */
function AndroidBack() {
  const say = useSay()
  const router = useRouter()
  const navigation = useNavigation()
  const menu = useRef<MenuComponentRef>(null)
  const t = useT()
  const latest = useLatestStore()
  const read = () =>
    backHistory((navigation.getState() as NavigationNode | undefined) ?? { routes: [] }, { say, t, store: latest() })
  // Read again as the button is touched, so the menu says what each screen is called and which tab shows by then.
  const [history, setHistory] = useState(read)
  return (
    <View>
      {/* The menu only anchors the list to the button; the button above it takes every touch. */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <MenuView
          ref={menu}
          style={StyleSheet.absoluteFill}
          actions={history.map((entry) => ({ id: String(entry.count), title: entry.label }))}
          onPressAction={({ nativeEvent }) => router.dismiss(Number(nativeEvent.event))}
        >
          <View style={StyleSheet.absoluteFill} />
        </MenuView>
      </View>
      <IconButton
        icon={ArrowLeft}
        label={say('Back')}
        hint={history.length > 1 ? say('Hold to choose an earlier screen') : undefined}
        tone="text"
        onPressIn={() => setHistory(read())}
        onPress={() => goBackOrHome(router)}
        onLongPress={
          history.length > 1
            ? () => {
                tap()
                menu.current?.show()
              }
            : undefined
        }
      />
    </View>
  )
}

/** How many buttons a header's right side holds, looking through fragments and plain wrappers. */
function countItems(children: ReactNode): number {
  return Children.toArray(children).reduce<number>((total, child) => {
    if (!isValidElement(child)) return total
    const props = child.props as { children?: ReactNode }
    return total + (child.type === Fragment || child.type === View ? countItems(props.children) : 1)
  }, 0)
}

/**
 * A bar's title with the mark of what it is of before it. The title is one line there, so the mark's middle is that of
 * its capitals, and the two read as one row over the line below.
 */
function TitleLine({ mark, children }: { mark?: ReactNode; children: ReactNode }) {
  if (!mark) return children
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, width: '100%', marginBottom: 2 }}>
      {mark}
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  )
}

/**
 * Compact native bars reserve an opaque surface so scrolling content stays below their controls.
 * Native large-title screens retain UIKit's scroll-edge transition.
 * Android/web use the shared header spacing below.
 */
export function Header({
  title,
  name,
  subtitle,
  left,
  right,
  back = true,
  modal,
  large,
  collapsed = true,
  align = 'left',
  scrollEdge = false,
  scrolled,
  search = false,
  onTitlePress,
  solid = false,
  kind,
}: {
  title?: ReactNode
  /**
   * What the back menus call this screen when its title is drawn, or says less than they should. Empty while the title
   * is a notice (loading, deleted), so the kind of screen stands in. Never shown on the screen itself.
   */
  name?: string
  subtitle?: ReactNode
  left?: ReactNode
  right?: ReactNode
  back?: boolean
  modal?: boolean
  large?: boolean
  collapsed?: boolean
  /** Titles and subtitles share the leading edge unless a screen opts into centering, which Android never does. */
  align?: 'left' | 'center'
  /** Enables native underlap on large-title screens; compact bars always reserve their height. */
  scrollEdge?: boolean
  /** Raised header surface once content moves beneath a dialog or native navigation bar. */
  scrolled?: boolean
  /** The screen puts a native search button in this bar (`BottomSearch placement="header"`), so the title leaves it room. */
  search?: boolean
  /** What tapping the title opens, such as a thread's details; otherwise a long title is shown whole. */
  onTitlePress?: () => void
  /** What this is of (a project, a thread): its mark before the title, and its word for a screen reader. */
  kind?: { mark: ReactNode; label: string }
  /** A compact iOS bar with a leading title that ends at a plain edge: no scroll-edge effect over the content. */
  solid?: boolean
}) {
  const say = useSay()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { c, textSize } = useTheme()
  const headerSurface = (scrolled ?? (large ? collapsed : false)) ? c.raised2 : c.page
  // Beside the thread list the native bar would span both panes, so the page draws its own and the list holds Back.
  const inPane = useInDetailPane()
  const { width, fontScale } = useWindowDimensions()
  // Names this screen in the back menus of the screens opened after it. Route keys are unique, so writing on every render
  // is idempotent, and a closed screen's entry is never looked up again.
  const routeKey = useRoute().key
  const label = typeof title === 'string' ? title : (name ?? '')
  keepScreenTitle(routeKey, name ?? label)
  const spoken = kind ? `${kind.label}, ${label}` : label
  // The mark belongs to a title with a line under it: two rows, however long the title is.
  const mark = subtitle ? kind?.mark : undefined
  const close = () => goBackOrHome(router)
  const nativeItems = (children: ReactNode): ReactNode[] =>
    Children.toArray(children).flatMap<ReactNode>((child, index) => {
      if (!isValidElement(child)) return []
      if (child.type === Fragment) return nativeItems((child.props as { children?: ReactNode }).children)
      if (child.type === HeaderMenu) {
        const props = child.props as { label: string; actions: HeaderMenuAction[] }
        const item = (action: HeaderMenuAction) => (
          <Stack.Toolbar.MenuAction
            key={action.label}
            icon={action.icon}
            subtitle={action.detail}
            destructive={action.destructive}
            disabled={action.disabled}
            onPress={action.onPress}
          >
            {action.label}
          </Stack.Toolbar.MenuAction>
        )
        const parts = (actions: HeaderMenuAction[]) => {
          const found: HeaderMenuAction[][] = []
          for (const action of actions) {
            const last = found.at(-1)
            if (last && last[0]!.part === action.part) last.push(action)
            else found.push([action])
          }
          return found
        }
        // A submenu's actions in one row that opens them; the rest as they are.
        const items = (actions: HeaderMenuAction[]) => {
          const runs: HeaderMenuAction[][] = []
          for (const action of actions) {
            const last = runs.at(-1)
            if (last && (last[0]!.submenu?.title ?? '') === (action.submenu?.title ?? '')) last.push(action)
            else runs.push([action])
          }
          return runs.flatMap((run) =>
            run[0]!.submenu ? (
              <Stack.Toolbar.Menu key={run[0]!.submenu.title} title={run[0]!.submenu.title} icon={run[0]!.submenu.icon}>
                {parts(run).map((part, index, all) =>
                  all.length > 1 ? (
                    <Stack.Toolbar.Menu key={`${part[0]!.part}:${index}`} inline>
                      {part.map(item)}
                    </Stack.Toolbar.Menu>
                  ) : (
                    part.map(item)
                  ),
                )}
              </Stack.Toolbar.Menu>
            ) : (
              run.map(item)
            ),
          )
        }
        const runs: { section?: string; actions: HeaderMenuAction[] }[] = []
        for (const action of props.actions) {
          const last = runs.at(-1)
          if (last && action.section !== undefined && last.section === action.section) last.actions.push(action)
          else runs.push({ section: action.section, actions: [action] })
        }
        return [
          <Stack.Toolbar.Menu key={props.label} icon="ellipsis" accessibilityLabel={props.label} tintColor={c.text}>
            {runs.map((run, index) =>
              run.section === undefined ? (
                items(run.actions)
              ) : (
                <Stack.Toolbar.Menu key={`${run.section}:${index}`} inline>
                  {items(run.actions)}
                </Stack.Toolbar.Menu>
              ),
            )}
          </Stack.Toolbar.Menu>,
        ]
      }
      if (child.type !== HeaderButton)
        return [
          <Stack.Toolbar.View key={index} hidesSharedBackground>
            {child}
          </Stack.Toolbar.View>,
        ]
      const props = child.props as HeaderButtonProps
      return [
        <Stack.Toolbar.Button
          key={props.actionId ?? props.label}
          {...{ identifier: props.actionId ?? props.systemIcon }}
          separateBackground={false}
          hidesSharedBackground={false}
          icon={props.systemIcon}
          accessibilityLabel={props.label}
          disabled={props.disabled}
          tintColor={c.text}
          onPress={() => props.onPress?.()}
        >
          {props.label}
        </Stack.Toolbar.Button>,
      ]
    })
  // Keep the native bar and native back button. The title is a leading toolbar item, not UIKit's centered titleView.
  if (!inPane && Platform.OS === 'ios' && align !== 'center' && (!large || subtitle)) {
    // Reserve the window margins, the back button and each trailing button with the spacing UIKit keeps around it; a
    // wider title makes the bar fold the trailing buttons into one.
    const available = Math.max(
      48,
      Math.min(520, width - 64 - (back || modal ? BAR + 12 : 0) - (countItems(right) + (search ? 1 : 0)) * 52),
    )
    const textScale = TEXT_SCALE[textSize] ?? 1
    // Two title lines and the line under them only fit the bar at the usual text size.
    const titleLines = mark || (subtitle && (fontScale ?? 1) * textScale > 1.05) ? 1 : 2
    return (
      <>
        <Stack.Screen
          options={{
            headerShown: true,
            headerTransparent: false,
            // The tab stacks start their first screen with a large title (`tabRootHeaderOptions`); a compact bar turns it off.
            headerLargeTitle: false,
            // UIKit's own Back stays, so holding it lists the earlier screens; the title it shows there is this one.
            title: label,
            headerBackVisible: back && !modal,
            headerBackButtonDisplayMode: 'minimal',
            headerStyle: { backgroundColor: headerSurface },
            scrollEdgeEffects: solid ? noScrollEdges : scrollEdges,
            headerTintColor: c.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Header
          transparent={false}
          style={{ backgroundColor: headerSurface, color: c.text, shadowColor: 'transparent' }}
          largeStyle={{ backgroundColor: headerSurface, shadowColor: 'transparent' }}
        />
        {/* The title is drawn as the leading item below; an empty title view keeps UIKit from centering it again. */}
        <Stack.Title asChild>
          <View />
        </Stack.Title>
        <Stack.Toolbar key="header-left" placement="left">
          {modal ? (
            <Stack.Toolbar.Button icon="xmark" tintColor={c.text} accessibilityLabel={say('Close')} onPress={close}>
              {say('Close')}
            </Stack.Toolbar.Button>
          ) : null}
          <Stack.Toolbar.View hidesSharedBackground>
            <Pressable
              accessibilityRole={onTitlePress || typeof title === 'string' ? 'button' : undefined}
              accessibilityLabel={typeof title === 'string' ? spoken : undefined}
              onPress={onTitlePress ? onTitlePress : typeof title === 'string' ? () => Alert.alert(title) : undefined}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, width: available }}
            >
              {left}
              {/* Clipped to its own width, so nothing in either line can run under the trailing buttons. */}
              <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start', overflow: 'hidden' }}>
                {typeof title === 'string' ? (
                  <TitleLine mark={mark}>
                    <T
                      size={font.control}
                      weight="600"
                      numberOfLines={titleLines}
                      maxFontSizeMultiplier={BAR_TEXT_CAP}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        ...(mark ? ONE_LINE : { lineHeight: Math.round(15 * textScale) }),
                      }}
                    >
                      {title}
                    </T>
                  </TitleLine>
                ) : (
                  title
                )}
                {typeof subtitle === 'string' ? (
                  <T
                    size={font.micro}
                    tone="text2"
                    numberOfLines={1}
                    maxFontSizeMultiplier={BAR_TEXT_CAP}
                    style={{ width: '100%', textAlign: 'left' }}
                  >
                    {subtitle}
                  </T>
                ) : (
                  subtitle
                )}
              </View>
            </Pressable>
          </Stack.Toolbar.View>
        </Stack.Toolbar>
        {/* Keep the native options owner mounted as actions load, disappear or change permissions. */}
        <Stack.Toolbar key="header-right" placement="right">
          {nativeItems(right)}
        </Stack.Toolbar>
      </>
    )
  }
  if (!inPane && Platform.OS === 'android') {
    return (
      <Stack.Screen
        options={{
          headerShown: true,
          headerTransparent: false,
          headerStyle: { backgroundColor: headerSurface },
          headerTintColor: c.text,
          headerShadowVisible: false,
          headerTitle: subtitle
            ? () => (
                <Pressable
                  accessibilityRole={onTitlePress ? 'button' : undefined}
                  disabled={!onTitlePress}
                  onPress={onTitlePress}
                  accessibilityLabel={kind ? spoken : undefined}
                  // The line under the title shares out this width, so it is what the back button and the actions leave.
                  style={{
                    alignItems: 'flex-start',
                    width: Math.max(48, Math.min(260, width - 32 - (back || modal ? 56 : 0) - countItems(right) * 48)),
                  }}
                >
                  <TitleLine mark={mark}>
                    <T
                      size={font.control}
                      weight="600"
                      numberOfLines={mark ? 1 : 2}
                      maxFontSizeMultiplier={BAR_TEXT_CAP}
                      style={mark ? ONE_LINE : { lineHeight: 16 }}
                    >
                      {title}
                    </T>
                  </TitleLine>
                  {typeof subtitle === 'string' ? (
                    <T size={font.caption} tone="text2" numberOfLines={1}>
                      {subtitle}
                    </T>
                  ) : (
                    subtitle
                  )}
                </Pressable>
              )
            : typeof title === 'string'
              ? title
              : '',
          headerTitleStyle: { fontSize: font.heading, fontWeight: '600' },
          // Material top bars lead with the title. Centered, it collides with trailing items such as the host chip.
          headerTitleAlign: 'left',
          headerBackVisible: false,
          headerLeft: modal
            ? () => <HeaderButton icon={X} systemIcon="xmark" label={say('Close')} onPress={close} />
            : (back && router.canGoBack()) || left
              ? () => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginRight: space.s }}>
                    {back && router.canGoBack() ? <AndroidBack /> : null}
                    {left}
                  </View>
                )
              : undefined,
          headerRight: right
            ? () => <View style={{ flexDirection: 'row', alignItems: 'center' }}>{right}</View>
            : undefined,
        }}
      />
    )
  }
  if (!inPane && Platform.OS === 'ios') {
    // iOS 26 large titles require a transparent native bar; their scroll view supplies the native edge treatment.
    const barOver = !!large || scrollEdge
    // Centered between the round Back and the trailing buttons, so each extra button narrows the title.
    const centeredWidth = Math.max(96, Math.min(280, width - 2 * (BAR + 24) - Math.max(0, countItems(right) - 1) * 52))
    const background =
      barOver && liquidGlass ? (!nativeScrollEdge && scrolled ? headerSurface : 'transparent') : headerSurface
    return (
      <>
        <Stack.Screen
          options={{
            headerShown: true,
            headerTintColor: c.text,
            headerStyle: { backgroundColor: background },
            headerTransparent: barOver,
            // A drawn title leaves UIKit without words for its list of earlier screens; a plain one is set below.
            title: label,
            headerShadowVisible: false,
            scrollEdgeEffects: scrollEdges,
            headerBackVisible: back && !modal,
            headerBackButtonDisplayMode: 'minimal',
            headerTitleAlign: align,
          }}
        />
        <Stack.Header
          transparent={barOver}
          style={{ backgroundColor: background, color: c.text, shadowColor: 'transparent' }}
          largeStyle={{ backgroundColor: 'transparent', shadowColor: 'transparent' }}
        />
        {!back && typeof title !== 'string' ? (
          <Stack.Title>{''}</Stack.Title>
        ) : !subtitle && typeof title === 'string' ? (
          <Stack.Title
            large={large && nativeScrollEdge}
            style={{ color: c.text, fontSize: font.heading, fontWeight: '600' }}
            largeStyle={{ color: c.text }}
          >
            {large && !nativeScrollEdge && !collapsed ? '' : title}
          </Stack.Title>
        ) : (
          <Stack.Title asChild>
            <Pressable
              accessibilityRole={onTitlePress ? 'button' : undefined}
              disabled={!onTitlePress}
              onPress={onTitlePress}
              style={{ alignItems: 'center', maxWidth: centeredWidth }}
            >
              <T size={font.heading} weight="600" numberOfLines={1}>
                {title}
              </T>
              {typeof subtitle === 'string' ? (
                <T size={font.caption} tone="text2" numberOfLines={1}>
                  {subtitle}
                </T>
              ) : (
                subtitle
              )}
            </Pressable>
          </Stack.Title>
        )}

        {modal || left || (!back && typeof title !== 'string') ? (
          <Stack.Toolbar key="header-left" placement="left">
            {modal ? (
              <Stack.Toolbar.Button icon="xmark" tintColor={c.text} accessibilityLabel={say('Close')} onPress={close}>
                Close
              </Stack.Toolbar.Button>
            ) : left ? (
              nativeItems(left)
            ) : (
              <Stack.Toolbar.View hidesSharedBackground>
                <View>{title}</View>
              </Stack.Toolbar.View>
            )}
          </Stack.Toolbar>
        ) : null}
        {/* Keep the native options owner mounted as actions load, disappear or change permissions. */}
        <Stack.Toolbar key="header-right" placement="right">
          {nativeItems(right)}
        </Stack.Toolbar>
        {/* UIKit finds the primary scroll view through the first descendant chain.
          Put spacing in the content, so a sibling spacer cannot break that link. */}
      </>
    )
  }
  const leading =
    left ??
    (back && !inPane ? (
      <HeaderButton
        icon={modal ? X : ChevronLeft}
        systemIcon={modal ? 'xmark' : 'chevron.left'}
        label={modal ? say('Close') : say('Back')}
        onPress={() => goBackOrHome(router)}
      />
    ) : null)
  return (
    <View style={{ paddingTop: insets.top + space.s, paddingBottom: space.s, backgroundColor: headerSurface }}>
      {inPane ? <Stack.Screen options={{ headerShown: false, title: name ?? label }} /> : null}
      <View
        style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.l, gap: space.s }}
      >
        {leading ? floatingChrome && !left ? <ButtonGroup>{leading}</ButtonGroup> : leading : null}
        <Pressable
          accessibilityRole={onTitlePress ? 'button' : undefined}
          disabled={!onTitlePress}
          onPress={onTitlePress}
          accessibilityLabel={kind ? spoken : undefined}
          style={{ flex: 1, minWidth: 0, paddingHorizontal: leading ? 2 : space.xs, justifyContent: 'center' }}
        >
          {typeof title === 'string' ? (
            <TitleLine mark={mark}>
              <T
                size={subtitle ? font.control : font.heading}
                weight="600"
                numberOfLines={subtitle && !mark ? 2 : 1}
                maxFontSizeMultiplier={kind ? BAR_TEXT_CAP : undefined}
                style={mark ? ONE_LINE : subtitle ? { lineHeight: 16 } : undefined}
              >
                {title}
              </T>
            </TitleLine>
          ) : (
            title
          )}
          {typeof subtitle === 'string' ? (
            <T size={font.caption} tone="text2" numberOfLines={1}>
              {subtitle}
            </T>
          ) : (
            subtitle
          )}
        </Pressable>
        {right && Children.count(right) ? <ButtonGroup>{right}</ButtonGroup> : null}
      </View>
    </View>
  )
}

/**
 * The large-title header the tab lists (Threads, Needs you, Pull requests, Artifacts) draw with `Header large scrollEdge`,
 * given to their stack before the screen mounts. UIKit sets a scroll view's inset from the bar it first lays out under;
 * starting from an opaque compact bar and switching after mount can leave a tab's content parked under the bar.
 */
export function tabRootHeaderOptions(window: string) {
  if (Platform.OS !== 'ios') return {}
  return {
    headerTransparent: true,
    headerLargeTitle: nativeScrollEdge,
    headerStyle: { backgroundColor: liquidGlass ? 'transparent' : window },
    headerShadowVisible: false,
    scrollEdgeEffects: scrollEdges,
  }
}

export function Screen({
  children,
  bg,
  covered = false,
}: {
  children: ReactNode
  bg?: 'window' | 'canvas'
  scrollable?: boolean
  /** Another screen is over this one, so its working animations rest. */
  covered?: boolean
}) {
  const { c } = useTheme()
  // A tab's screen is covered with its tabs, whatever it says itself.
  const under = useScreenCovered()
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: bg === 'canvas' ? c.surface : c.page,
      }}
    >
      <ScreenCovered value={covered || under}>{children}</ScreenCovered>
    </View>
  )
}

/**
 * Tracks whether a scroll view has moved under the transparent navigation bar. `past` is how far, in points,
 * beyond the resting position (below the bar) before it counts, e.g. the height of a large title.
 *
 * Pass `ref` to the scroll view too: a page left at its top comes back there with its title in full. iOS otherwise
 * returns from a pushed screen with the large title half tucked under the bar.
 */
export function useScrolledUnderBar<V extends TopScrollable = ScrollViewInstance>(past = 8) {
  const insets = useSafeAreaInsets()
  const [scrolled, setScrolled] = useState(false)
  const ref = useRef<V>(null)
  const offset = useRef<number | null>(null)
  // Where the page rests at its top: the offset its first report gives, as it opens there under the bar.
  const home = useRef<number | null>(null)
  const leftAt = useRef<number | null>(null)
  // When the page was last shown again, or null while another screen covers it.
  const returnedAt = useRef<number | null>(null)
  // Offsets are measured rather than worked out: with the inset UIKit adds for the bar the event's own inset is 0, and
  // going to 0 tucked the large title under the bar on every return to a tab.
  const go = useCallback((y: number | null) => {
    if (y === null || offset.current === y) return
    const view: TopScrollable | null = ref.current
    // A LegendList keeps its offsets at 0 or more, so its scroll view is moved directly.
    const scroller = view && 'getNativeScrollRef' in view ? view.getNativeScrollRef() : view
    scroller?.scrollTo({ y, animated: false })
  }, [])
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = event.nativeEvent.contentOffset.y
      if (home.current === null && offset.current <= 0) home.current = offset.current
      // The move iOS makes on the way back is undone as it is reported, so the page never shows anywhere else.
      if (returnedAt.current !== null) go(returnHold(leftAt.current, offset.current, Date.now() - returnedAt.current))
      setScrolled(pastScrollEdge(offset.current, event.nativeEvent.contentInset?.top ?? insets.top + BAR, past))
    },
    [past, insets.top, go],
  )
  /** Back to the top with the title in full. */
  const toTop = useCallback(() => go(home.current), [go])
  useFocusEffect(
    useCallback(() => {
      // Where it was when it was left decides, put back before the pop shows it.
      returnedAt.current = Date.now()
      go(leftAt.current)
      return () => {
        returnedAt.current = null
        leftAt.current = returnOffset(offset.current)
      }
    }, [go]),
  )
  return { scrolled, onScroll, ref, toTop }
}

type Scroller = { scrollTo: (options: { y: number; animated: boolean }) => void }
/** A page's scroll view or list, as `useScrolledUnderBar` returns it to its top. */
type TopScrollable = Scroller | { getNativeScrollRef: () => Scroller }

/** Large title for builds without the native one: sits left-aligned at the top of the content, then the bar title takes over. */
export function LargeTitle({ children }: { children: string }) {
  if (nativeScrollEdge || Platform.OS !== 'ios') return null
  return (
    <T
      size={font.largeTitle}
      weight="700"
      numberOfLines={1}
      style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: space.xs }}
    >
      {children}
    </T>
  )
}

/**
 * A floating action on glass (iOS 26 toolbar style); primary ones are tinted. It keeps a large Button's height, words
 * and icon, and is a capsule because it floats. Android falls back to the filled Button.
 */
export function GlassButton({
  title,
  icon: I,
  onPress,
  primary,
  disabled,
  style,
}: {
  title: string
  icon?: Icon
  onPress?: () => void
  primary?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const { c } = useTheme()
  if (Platform.OS === 'android' || !floatingChrome)
    return (
      <Button
        title={title}
        icon={I}
        kind={primary ? 'primary' : 'secondary'}
        size="lg"
        disabled={disabled}
        onPress={onPress}
        style={style}
      />
    )
  const ink = primary ? c.primaryInk : c.text
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={[{ opacity: disabled ? control.disabledOpacity : 1 }, style]}
    >
      <Glass
        radius={radius.full}
        interactive
        tint={primary ? c.primary : undefined}
        style={{
          minHeight: control.height.lg,
          paddingVertical: space.xs,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: control.gap.lg,
          paddingHorizontal: control.padding.lg,
        }}
      >
        {I ? <I size={control.icon.lg} color={ink} strokeWidth={2} /> : null}
        <T weight="500" size={control.label.lg} style={{ color: ink, flexShrink: 1, textAlign: 'center' }}>
          {title}
        </T>
      </Glass>
    </Pressable>
  )
}

/**
 * iOS page sheets start below the status bar, so KeyboardAvoidingView needs that offset or the
 * keyboard covers the sheet's bottom. The home-indicator padding under the content is hidden by
 * the keyboard, so it is taken back out to keep the composer snug above the keys.
 */
export function useSheetKeyboardOffset(): number {
  const insets = useSafeAreaInsets()
  return Platform.OS === 'ios' ? insets.top + BAR + space.m - Math.max(0, insets.bottom - space.s) : 0
}
