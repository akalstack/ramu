import { useState } from 'react'
import { translate } from '@ramu/shared/i18n'
import { Platform, View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { Archive, CircleAlert, FileText } from '../../icons'
import { font, space, useTheme } from '../../theme'
import { ListSearch } from '../../components/ListSearch'
import { useStore } from '../../runtime/store'
import {
  HOST_ONLY_LABELS,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  searchSettings,
  sectionById,
  sectionLabel,
  sectionSummary,
  settingsHref,
  type SearchHit,
  type SettingsSection,
} from '../../runtime/settingsModel'
import { useT } from '../../i18n'
import { Screen, useScrolledUnderBar, PageScrollView as ScrollView } from '../../components/Screen'
import { GroupLabel, InsetGroup, RowAction, T } from '../../components/ui'
import { GroupRow } from '../../components/ListRow'
import { Marked } from '../../components/Marked'
import { MemoryRow } from '../../components/MemoryRow'
import { PhoneTag, SettingsHeader, sectionIcon, useSettingsAttention } from '../../components/SettingsChrome'

/**
 * The settings menu: what needs the person first, each with the button that fixes it, then the desktop's groups as
 * inset lists of 60pt rows with each page's current value where it has a short one. Pages that change only this phone
 * carry a Phone tag; the sections left to the host are named once at the foot. The search stays in view. It opens over
 * the tabs from the Threads header.
 */
/** A browser has no account sign-in or push of its own, so those pages stay in the apps. */
const inBrowserToo = (section: SettingsSection) =>
  Platform.OS !== 'web' || (section !== 'account' && section !== 'notifications')
const SECTIONS = SETTINGS_SECTIONS.filter((section) => inBrowserToo(section.id))

/** The menu group a page sits in, named under a search result for the page itself. */
const groupOf = (section: SettingsSection) =>
  SETTINGS_GROUPS.find((group) => group.id === sectionById(section)?.group)?.label ?? 'Settings'

export default function SettingsMenu() {
  const edge = useScrolledUnderBar()
  const { c } = useTheme()
  const t = useT()
  const router = useRouter()
  const { language } = useStore()
  const { attention, host } = useSettingsAttention()
  const settings = host.state.status === 'ready' ? host.state.settings : null
  const say = (text: string, values?: Record<string, string | number>) => translate(language, text, values)
  const [query, setQuery] = useState('')
  const q = query.trim()
  const results = q
    ? searchSettings(q, settings, (text) => say(text)).filter((hit) => 'view' in hit || inBrowserToo(hit.section))
    : []
  // Usage and limits is its own screen, shared with plan usage.
  const open = (section: SettingsSection, target?: string) => router.push(settingsHref(section, target))
  const choose = (hit: SearchHit) =>
    'view' in hit ? router.push('/archived') : open(hit.section, hit.page ? undefined : hit.title)
  const summary = (section: SettingsSection) => {
    const parts = settings && sectionSummary(section, settings)
    return parts ? parts.map((part) => say(part)).join(' · ') : undefined
  }
  return (
    <Screen bg="window">
      <SettingsHeader align="center" title={t.settings} scrollEdge scrolled={edge.scrolled} />
      {Platform.OS !== 'web' ? (
        <Stack.SearchBar
          headerIconColor={c.text}
          placeholder={say('Search settings')}
          autoCapitalize="none"
          hideWhenScrolling={false}
          textColor={c.text}
          hintTextColor={c.text2}
          tintColor={c.accent}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery('')}
          onClose={() => setQuery('')}
        />
      ) : null}
      {Platform.OS === 'web' ? (
        <ListSearch
          value={query}
          onChangeText={setQuery}
          label={say('Search settings')}
          style={{ marginTop: space.xs }}
        />
      ) : null}
      <ScrollView
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
      >
        {q ? (
          results.length ? (
            <>
              <GroupLabel>{say(results.length === 1 ? '1 result' : '{0} results', { 0: results.length })}</GroupLabel>
              <InsetGroup>
                {results.map((hit) => (
                  <GroupRow
                    key={
                      'view' in hit ? `view:${hit.view}` : `${hit.page ? 'page' : 'row'}:${hit.section}:${hit.title}`
                    }
                    icon={'view' in hit ? Archive : sectionIcon(hit.section)}
                    title={<Marked text={say(hit.title)} hits={hit.hits} />}
                    detail={
                      <>
                        {say(
                          'view' in hit
                            ? 'Projects & threads'
                            : hit.page
                              ? groupOf(hit.section)
                              : sectionLabel(hit.section),
                        )}
                        {hit.excerpt ? (
                          <>
                            {'\n'}
                            <Marked text={hit.excerpt.text} hits={hit.excerpt.hits} />
                          </>
                        ) : null}
                      </>
                    }
                    detailLines={hit.excerpt ? 2 : 1}
                    onPress={() => choose(hit)}
                  />
                ))}
              </InsetGroup>
            </>
          ) : (
            <T tone="text2" style={{ padding: space.l, textAlign: 'center' }}>
              {say('No settings match “{query}”.', { query: q })}
            </T>
          )
        ) : (
          <>
            {attention.length ? (
              <>
                <GroupLabel count={attention.length} need>
                  {say('Needs you')}
                </GroupLabel>
                <InsetGroup>
                  {attention.map((item) => {
                    const fix = () => router.push(settingsHref(item.section, item.target))
                    return (
                      <GroupRow
                        key={`${item.section}:${item.text}:${JSON.stringify(item.values)}`}
                        icon={CircleAlert}
                        tone="need"
                        title={say(sectionLabel(item.section))}
                        detail={
                          <T size={font.rowSecondary} weight="500" tone="need">
                            {say(item.text, item.values)}
                          </T>
                        }
                        onPress={fix}
                        action={<RowAction label={say(item.action)} onPress={fix} />}
                      />
                    )
                  })}
                </InsetGroup>
              </>
            ) : null}
            {SETTINGS_GROUPS.filter((group) => SECTIONS.some((section) => section.group === group.id)).map((group) => (
              <View key={group.id}>
                <GroupLabel>{say(group.label)}</GroupLabel>
                <InsetGroup>
                  {SECTIONS.filter((section) => section.group === group.id).map((section) => (
                    <GroupRow
                      key={section.id}
                      icon={sectionIcon(section.id)}
                      title={say(section.label)}
                      tag={section.scope === 'phone' ? <PhoneTag /> : null}
                      detail={summary(section.id)}
                      onPress={() => open(section.id)}
                    />
                  ))}
                </InsetGroup>
              </View>
            ))}
            <GroupLabel>{say('Diagnostics')}</GroupLabel>
            <InsetGroup>
              <GroupRow icon={CircleAlert} title={say('Report a problem')} onPress={() => router.push('/report')} />
              <GroupRow
                icon={FileText}
                title={say('Problems')}
                detail={say('Reported problems and caught crashes, kept on the host')}
                onPress={() => router.push('/problems')}
              />
              <MemoryRow />
            </InsetGroup>
            <T
              size={font.control}
              tone="text3"
              style={{ paddingHorizontal: space.xl + space.s, paddingTop: 10, lineHeight: font.control * 1.45 }}
            >
              {say('{0} are set in Ramu on the host.', {
                0: HOST_ONLY_LABELS.map((label) => say(label)).join(', '),
              })}
            </T>
          </>
        )}
      </ScrollView>
    </Screen>
  )
}
