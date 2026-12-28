import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { Check } from '../icons'
import { useStore } from '../runtime/store'
import { Disclosure } from './Motion'
import { TOUCH_TARGET, control, font, radius, space, useTheme } from '../theme'
import { Card, Divider, Row, SectionLabel, T, tap, type Icon } from './ui'

/**
 * A group of options in a sheet, drawn like a Settings group: a small caption, then one raised card with hairlines between
 * the rows. Every sheet of choices or actions builds on this so they separate by shade, not by a flat list on the sheet.
 */
export function SheetGroup({
  title,
  right,
  footer,
  headed = !!title,
  children,
}: {
  title?: string
  /** A control beside the title, such as a place's eye toggle. */
  right?: ReactNode
  footer?: string
  /** A heading is already drawn above the card, so it takes no space of its own. */
  headed?: boolean
  children: ReactNode
}) {
  const rows = flatten(children)
  return (
    <View style={{ paddingTop: headed ? 0 : space.m }}>
      {title ? <SectionLabel right={right}>{title}</SectionLabel> : null}
      <Card style={{ marginHorizontal: space.l }}>
        {rows.map((row, index) => (
          <View key={isValidElement(row) && row.key != null ? row.key : index}>
            {index ? <Divider inset={space.l} /> : null}
            {row}
          </View>
        ))}
      </Card>
      {footer ? (
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s, lineHeight: 18 }}>
          {footer}
        </T>
      ) : null}
    </View>
  )
}

/**
 * A sheet group whose heading folds it, like a Source Control section: the heading stays and the rows hide. What the
 * person folds is remembered on this device by `foldKey`; `right` stays beside the heading either way.
 */
export function FoldingGroup({
  foldKey,
  title,
  right,
  children,
}: {
  foldKey: string
  title: string
  right?: ReactNode
  children: ReactNode
}) {
  const { c } = useTheme()
  const { drafts, setDraft } = useStore()
  const key = `pref-device:sheet-folded:${foldKey}`
  const folded = drafts?.[key] === '1'
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: !folded }}
        onPress={() => {
          tap()
          setDraft(key, folded ? '0' : '1')
        }}
        // The heading is a few points short of a touch target; the slop makes it up without adding a gap.
        hitSlop={{ bottom: space.xs }}
      >
        <SectionLabel
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              {right}
              <Disclosure open={!folded} size={13} color={c.text2} />
            </View>
          }
        >
          {title}
        </SectionLabel>
      </Pressable>
      {folded ? null : <SheetGroup headed>{children}</SheetGroup>}
    </View>
  )
}

/** Fragments and nulls from conditional rows must not leave empty slots or stray dividers. */
function flatten(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? flatten(child.props.children)
      : [child],
  )
}

/** An option's icon tile: the desktop's 28pt action square. */
const OPTION_TILE = 28

/**
 * One option or action: an icon tile or a `leading` mark of its own, the title, an optional line of help (or the reason
 * it is unavailable) and, at the end, a check when it is the current choice.
 */
export function SheetOption({
  icon: I,
  leading,
  title,
  help,
  foot,
  selected,
  danger,
  disabled,
  trailing,
  multiple,
  onPress,
}: {
  icon?: Icon
  /** Drawn where the icon tile goes, at its size: a login's badge, a person's picture. */
  leading?: ReactNode
  title: string
  help?: string
  /** A line of its own under the title, for a state that beside it would take the title's width. */
  foot?: ReactNode
  selected?: boolean
  /** Any number of the options can be on, so each is announced as a tick of its own. */
  multiple?: boolean
  danger?: boolean
  disabled?: boolean
  trailing?: ReactNode
  onPress?: () => void
}) {
  const { c } = useTheme()
  return (
    <Row
      accessibilityRole={selected === undefined ? 'button' : multiple ? 'checkbox' : 'radio'}
      accessibilityState={{
        ...(multiple ? { checked: !!selected } : { selected: !!selected }),
        disabled: !!disabled,
      }}
      disabled={disabled}
      onPress={
        onPress
          ? () => {
              // Picking another choice is felt; an action, or the choice already made, is not.
              if (selected === false) tap()
              onPress()
            }
          : undefined
      }
      style={{
        minHeight: TOUCH_TARGET + space.xs,
        paddingVertical: space.s,
        opacity: disabled ? control.disabledOpacity : 1,
      }}
    >
      {leading ? (
        <View style={{ width: OPTION_TILE, height: OPTION_TILE, alignItems: 'center', justifyContent: 'center' }}>
          {leading}
        </View>
      ) : I ? (
        <View
          style={{
            width: OPTION_TILE,
            height: OPTION_TILE,
            borderRadius: radius.s,
            backgroundColor: danger ? c.badWash : selected ? c.accentSoft : c.fill,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <I size={control.icon.default} color={danger ? c.bad : selected ? c.accent : c.text2} strokeWidth={1.8} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <T weight={selected ? '600' : '500'} tone={danger ? 'bad' : 'text'} numberOfLines={2}>
          {title}
        </T>
        {help ? (
          <T size={font.caption} tone="text2" style={{ lineHeight: 17 }} numberOfLines={3}>
            {help}
          </T>
        ) : null}
        {foot}
      </View>
      {trailing}
      {/* The chosen one is marked at the end, as the platform does; every choice keeps the room, so ends line up. */}
      {selected === undefined ? null : (
        <View style={{ width: control.icon.default, alignItems: 'center' }}>
          {selected ? <Check size={control.icon.default} color={c.accent} strokeWidth={2.2} /> : null}
        </View>
      )}
    </Row>
  )
}

/** A group holding one control (a segmented switch, a stepper) rather than option rows. */
export function SheetPanelGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <SectionLabel>{title}</SectionLabel>
      <Card
        style={{
          marginHorizontal: space.l,
          padding: space.m,
        }}
      >
        {children}
      </Card>
    </View>
  )
}
