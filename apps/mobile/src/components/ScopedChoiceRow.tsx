import { useState } from 'react'
import { View } from 'react-native'
import type { PreferenceScope } from '@ramu/shared/preferenceScopes'
import { font, space } from '../theme'
import { useSay, useT, type Strings } from '../i18n'
import type { ScopeBlock, ScopedChoiceControl } from '../runtime/useScopedChoice'
import { deviceKind, scopeSegmentText, sourceText } from './ScopeControl'
import { SettingHighlight } from './SettingHighlight'
import { RowLabel } from './SettingRowContent'
import { Row, Segmented, T } from './ui'

const blockText = (t: Strings, block: ScopeBlock) =>
  block === 'host-update'
    ? t.sharedNeedsHost
    : block === 'viewer'
      ? t.scopeViewerBlocked
      : block === 'permission'
        ? t.scopeSettingsBlocked
        : t.scopeOfflineBlocked

/**
 * One preference with an explicit **Apply to** scope: All devices is the computer's own setting, All mobile devices is
 * kept on the computer for every paired phone, and This phone stays on this device. The row opens on the scope the
 * current value comes from and says so; narrower settings survive a broader change, and one tap returns a narrower
 * scope to what it inherits.
 */
export function ScopedChoiceRow<V extends string>({
  title,
  help,
  options,
  control,
}: {
  /** English copy key; also the title a settings search leads to. */
  title: string
  help?: string
  /** Labels already translated. */
  options: { key: V; label: string }[]
  control: ScopedChoiceControl<V>
}) {
  const t = useT()
  const say = useSay()
  const kind = deviceKind()
  const [scope, setScope] = useState<PreferenceScope>(
    control.effective.source === 'default' ? 'all' : control.effective.source,
  )
  const label = (value: V) => options.find((o) => o.key === value)?.label ?? value
  const own = control.held[scope]
  const inherited = scope === 'all' ? null : control.inherited(scope)
  const shown = own ?? inherited?.value ?? control.effective.value
  const block = control.blocked[scope]
  const source = control.effective.source === 'default' ? 'all' : control.effective.source
  return (
    <SettingHighlight title={title}>
      <Row style={{ paddingVertical: space.m }}>
        <RowLabel title={say(title)} help={help} />
      </Row>
      <View style={{ paddingHorizontal: space.l, gap: space.s, paddingBottom: space.s }}>
        <T size={font.caption} tone="text2">
          {t.scopeApplyTo}
        </T>
        <Segmented<PreferenceScope>
          value={scope}
          onChange={setScope}
          options={[
            { key: 'all', label: scopeSegmentText(t, 'all', kind) },
            { key: 'mobile', label: scopeSegmentText(t, 'mobile', kind) },
            { key: 'device', label: scopeSegmentText(t, 'device', kind) },
          ]}
        />
        <Segmented<V>
          value={shown}
          onChange={(value) => {
            if (!block) control.set(scope, value)
          }}
          options={options}
        />
      </View>
      <CardNote>{`${sourceText(t, source, kind)}: ${label(control.effective.value)}. ${t.scopeKeepsOwn}`}</CardNote>
      {block ? <CardNote>{blockText(t, block)}</CardNote> : null}
      {scope !== 'all' && own !== undefined && inherited && !block ? (
        <Row accessibilityRole="button" onPress={() => control.set(scope, null)} style={{ paddingVertical: space.s }}>
          <T tone="accent">{`${t.scopeUseInherited} (${label(inherited.value)})`}</T>
        </Row>
      ) : null}
      {control.pending ? <CardNote>{t.sharedSaving}</CardNote> : null}
      {control.error ? <CardNote>{`${say('Could not save')}: ${control.error}`}</CardNote> : null}
      {/* The card's bottom padding, so its last note does not run into the edge. */}
      <View style={{ height: space.s }} />
    </SettingHighlight>
  )
}

/** A note inside the card, lined up with the row's title and controls rather than with text under a card. */
function CardNote({ children }: { children: string }) {
  return (
    <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s, lineHeight: 18 }}>
      {children}
    </T>
  )
}
