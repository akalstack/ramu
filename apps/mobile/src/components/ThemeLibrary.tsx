import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Share, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { Check, Copy, Ellipsis, Pencil, Share2, Sparkles, Trash2 } from '../icons'
import { translate } from '@ramu/shared/i18n'
import {
  DEFAULT_THEME,
  THEME_FILE_EXTENSION,
  THEME_PACKAGE_EXTENSION,
  checkTheme,
  exportThemePackage,
  exportThemeFile,
  importThemeBytes,
  importThemeFile,
  themeHasAssets,
  type ImportedTheme,
  themeDigest,
  type RamuTheme,
} from '@ramu/shared/theme'
import { THEME_PRESETS } from '@ramu/shared/themePresets'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { keepCarriedPictures, themePictureData, withPhoneTones } from '../theme/pictures'
import { Button, Card, Divider, IconButton, Row, SectionLabel, Sheet, T } from './ui'
import { SheetGroup, SheetOption, useSheetInputStyle } from './SheetOptions'
import { Hint } from './SettingRows'
import { useFromHostPlugins } from './hostPlugins'
import { firstOffers } from '../runtime/pluginOffers'

const SWATCHES = ['window', 'canvas', 'raised', 'primary', 'accent', 'ok', 'warn', 'bad'] as const

function Swatches({ theme, scheme }: { theme: RamuTheme; scheme: 'light' | 'dark' }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityElementsHidden importantForAccessibility="no">
      {SWATCHES.map((role) => (
        <View
          key={role}
          style={{
            width: 14,
            height: 14,
            borderRadius: radius.xs,
            backgroundColor: theme[scheme].colors[role],
            borderWidth: 1,
            borderColor: c.lineStrong,
          }}
        />
      ))}
    </View>
  )
}

/**
 * The phone's kept themes: pick one, import a shared `.ramu-theme.json`, share one, remove one. An imported theme is shown
 * as a trial with an always-visible Keep / Revert bar, and a trial never outlives this screen. Selecting a theme here is
 * local to this phone and never changes another device.
 */
export function ThemeLibrary() {
  const store = useStore()
  const { language } = store
  const router = useRouter()
  const { theme, themes, trial, scheme, tryTheme, keepTheme, selectTheme, removeTheme, renameTheme, c } = useTheme()
  const t = (key: string, values?: Record<string, string>) => translate(language, key, values)
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [acting, setActing] = useState<RamuTheme | null>(null)
  const [renaming, setRenaming] = useState<RamuTheme | null>(null)
  const [name, setName] = useState('')
  const field = useSheetInputStyle()
  const [asking, setAsking] = useState(false)
  const [wish, setWish] = useState('')
  const [starting, setStarting] = useState(false)
  // Themes the hosts' plugins add, picked like an imported one: a preview first, kept on this phone once chosen.
  const pluginLists = useFromHostPlugins((invoke, host) => invoke(host, 'plugins.themes'))
  const pluginThemes = useMemo(() => firstOffers(pluginLists ?? [], (entry) => entry.theme.id), [pluginLists])
  const revert = useRef(tryTheme)
  revert.current = tryTheme
  // Leaving this screen reverts a trial, so a bad palette can never strand the person elsewhere in the app.
  useEffect(() => () => revert.current(null), [])

  const open = async (read: () => Promise<ImportedTheme>) => {
    setBusy(true)
    setNotice('')
    try {
      const found = await read()
      if (!found.ok) return setNotice(t(found.error))
      const result = { ...found, theme: await withPhoneTones(keepCarriedPictures(found.theme, found.images)) }
      const same = themes.find((saved) => saved.id === result.theme.id)
      if (same && (await themeDigest(same)) === result.digest) {
        selectTheme(same.id)
        setImporting(false)
        return
      }
      // A changed copy of an installed id becomes its own theme; it never overwrites the original.
      tryTheme(same ? { ...result.theme, id: `${result.theme.id}-${Date.now().toString(36)}` } : result.theme)
      setImporting(false)
      setNotice(
        result.edited
          ? t('The colors in this file were changed after it was exported.')
          : result.issues.length
            ? t('Some colors are hard to read, so this theme cannot be kept.')
            : '',
      )
    } finally {
      setBusy(false)
    }
  }
  const fromClipboard = async () => {
    const text = await Clipboard.getStringAsync()
    await open(() => importThemeFile(text))
  }
  const fromFile = async () => {
    try {
      const { getDocumentAsync } = await import('expo-document-picker')
      const result = await getDocumentAsync({ copyToCacheDirectory: true, multiple: false })
      if (result.canceled) return
      const { File } = await import('expo-file-system')
      const bytes = await new File(result.assets[0]!.uri).bytes()
      await open(() => importThemeBytes(bytes))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    }
  }
  const share = async (item: RamuTheme) => {
    try {
      if (!themeHasAssets(item))
        return void (await Share.share({
          message: await exportThemeFile(item),
          title: `${item.name}${THEME_FILE_EXTENSION}`,
        }))
      // Pictures and icons travel in a package file; text would leave them behind.
      const { File, Paths } = await import('expo-file-system')
      const Sharing = await import('expo-sharing')
      const file = new File(
        Paths.cache,
        `${item.name.replace(/[^\w.-]+/g, '_').slice(0, 80) || 'theme'}${THEME_PACKAGE_EXTENSION}`,
      )
      if (file.exists) file.delete()
      file.create()
      file.write(await exportThemePackage(item, themePictureData(item)))
      await Sharing.shareAsync(file.uri, { dialogTitle: item.name })
    } catch (error) {
      Alert.alert(t('Share theme'), error instanceof Error ? error.message : String(error))
    }
  }
  const issues = trial ? checkTheme(trial) : []
  const builtIn = [DEFAULT_THEME, ...THEME_PRESETS]
  const copy = (item: RamuTheme) => ({
    ...item,
    id: `${item.id.replace(/-copy-[a-z0-9]+$/, '')}-copy-${Date.now().toString(36)}`,
    name: t('{0} copy', { '0': item.name }),
  })
  const row = (item: RamuTheme, index: number) => {
    const selected = !trial && theme.id === item.id
    const label = item.id === DEFAULT_THEME.id ? t('Ramu Default') : item.name
    return (
      <View key={item.id}>
        {index ? <Divider inset={space.l} /> : null}
        {/* The actions button sits beside the row, not inside it: a pressable row hides its children from VoiceOver. */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Row
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
            onPress={() => {
              tryTheme(null)
              selectTheme(item.id === DEFAULT_THEME.id ? null : item.id)
            }}
            style={{ paddingVertical: space.m, flex: 1 }}
          >
            <View style={{ flex: 1, gap: 6 }}>
              <T weight="500">{label}</T>
              <Swatches theme={item} scheme={scheme} />
            </View>
            {selected ? <Check size={17} color={c.primary} /> : null}
          </Row>
          {item.id !== DEFAULT_THEME.id ? (
            <View style={{ paddingRight: space.s }}>
              <IconButton
                icon={Ellipsis}
                label={t('Theme actions for {0}', { '0': label })}
                size={36}
                tone="muted"
                onPress={() => setActing(item)}
              />
            </View>
          ) : null}
        </View>
      </View>
    )
  }
  const kept = (item: RamuTheme) => themes.some((saved) => saved.id === item.id)
  /** Starts a theme thread on this phone's host, with the theme now shown as the starting point. */
  const startThread = async () => {
    const host = store.selected
    if (!host || !store.isOnline(host)) return setNotice(t('Connect to a host to create a theme with AI.'))
    setStarting(true)
    try {
      const started = await store.invoke(host, 'theme.startThread', wish.trim(), theme, [])
      await store.refresh(host, true)
      setAsking(false)
      setWish('')
      router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(host, started.taskId) } })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      setStarting(false)
    }
  }
  return (
    <>
      <SectionLabel>{t('Themes')}</SectionLabel>
      {trial ? (
        <Card style={{ marginHorizontal: space.l, marginBottom: space.m }}>
          <View style={{ padding: space.m, gap: space.s }}>
            <T accessibilityLiveRegion="polite" weight="600">
              {t('Trying {0}. It reverts on its own if you leave or do nothing.', { '0': trial.name })}
            </T>
            <Swatches theme={trial} scheme={scheme} />
            {issues.length ? (
              <T size={font.caption} tone="bad">
                {issues
                  .slice(0, 3)
                  .map((issue) => issue.message)
                  .join(' ')}
              </T>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Button
                title={t('Keep theme')}
                disabled={issues.length > 0}
                onPress={() => {
                  keepTheme(trial)
                  setNotice('')
                }}
              />
              <Button
                kind="ghost"
                title={t('Revert')}
                onPress={() => {
                  tryTheme(null)
                  setNotice('')
                }}
              />
            </View>
          </View>
        </Card>
      ) : null}
      <Card style={{ marginHorizontal: space.l }}>{builtIn.map(row)}</Card>
      {pluginThemes.length ? (
        <>
          <SectionLabel>{t('From plugins')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {pluginThemes.map((entry, index) => {
              const selected = !trial && theme.id === entry.theme.id
              return (
                <View key={entry.theme.id}>
                  {index ? <Divider inset={space.l} /> : null}
                  <Row
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${entry.theme.name}, ${t('From the {0} plugin', { '0': entry.plugin })}`}
                    disabled={busy}
                    onPress={() =>
                      void open(async () => ({
                        ok: true,
                        theme: entry.theme,
                        images: entry.images,
                        digest: await themeDigest(entry.theme),
                        edited: false,
                        issues: checkTheme(entry.theme),
                      }))
                    }
                    style={{ paddingVertical: space.m }}
                  >
                    <View style={{ flex: 1, gap: 6 }}>
                      <T weight="500">{entry.theme.name}</T>
                      <T size={font.caption} tone="muted">
                        {t('From the {0} plugin', { '0': entry.plugin })}
                      </T>
                      <Swatches theme={entry.theme} scheme={scheme} />
                    </View>
                    {selected ? <Check size={17} color={c.primary} /> : null}
                  </Row>
                </View>
              )
            })}
          </Card>
        </>
      ) : null}
      <SectionLabel>{t('Yours')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {themes.map(row)}
        {themes.length ? <Divider inset={space.l} /> : null}
        <Row accessibilityRole="button" onPress={() => setAsking(true)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Sparkles size={16} color={c.accent} />
            <T tone="accent">{t('Create with AI')}</T>
          </View>
        </Row>
        <Divider inset={space.l} />
        <Row accessibilityRole="button" onPress={() => setImporting(true)}>
          <T tone="accent">{t('Import theme')}</T>
        </Row>
      </Card>
      {notice ? <Hint>{notice}</Hint> : null}
      <Hint>
        {t(
          'Themes change colors, background and icons on this phone. A new theme shows a preview first, and nothing applies until you keep it.',
        )}
      </Hint>
      <Sheet open={importing} onClose={() => setImporting(false)} title={t('Import theme')}>
        <View style={{ padding: space.l, gap: space.s }}>
          <T tone="muted" size={font.caption}>
            {t('Open a .ramu-theme or .ramu-theme.json file, or paste a theme’s text.')}
          </T>
          <Button title={t('Choose a file')} disabled={busy} onPress={() => void fromFile()} />
          <Button
            kind="secondary"
            title={t('Paste from clipboard')}
            disabled={busy}
            onPress={() => void fromClipboard()}
          />
          {notice ? <T tone="bad">{notice}</T> : null}
        </View>
      </Sheet>
      <Sheet open={asking} onClose={() => setAsking(false)} title={t('Create a theme with AI')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <T tone="muted" size={font.caption}>
            {t(
              'A thread opens where an agent designs it with you: colors, wallpapers, fonts and icons. Each draft previews on the whole app; reply to change it and keep the one you like.',
            )}
          </T>
          <TextInput
            value={wish}
            onChangeText={setWish}
            autoFocus
            multiline
            maxLength={2000}
            accessibilityLabel={t('Describe the theme')}
            placeholder={t('e.g. cozy pastel with rounded icons, or a sharp neon terminal look')}
            placeholderTextColor={c.placeholder}
            style={[field, { minHeight: 88, textAlignVertical: 'top' }]}
          />
          {notice ? <T tone="bad">{notice}</T> : null}
          <Button
            title={starting ? t('Starting…') : t('Start thread')}
            disabled={!wish.trim() || starting}
            onPress={() => void startThread()}
          />
        </View>
      </Sheet>
      <Sheet open={!!acting} onClose={() => setActing(null)} title={acting?.name}>
        {acting ? (
          <>
            <SheetGroup>
              {kept(acting) ? (
                <SheetOption
                  icon={Pencil}
                  title={t('Rename')}
                  onPress={() => {
                    const item = acting
                    setActing(null)
                    setName(item.name)
                    setTimeout(() => setRenaming(item), 300)
                  }}
                />
              ) : null}
              <SheetOption
                icon={Copy}
                title={kept(acting) ? t('Duplicate') : t('Save a copy')}
                help={t('Opens it as a trial. Keep it to add it to your themes.')}
                onPress={() => {
                  const item = acting
                  setActing(null)
                  tryTheme(copy(item))
                }}
              />
              <SheetOption
                icon={Share2}
                title={t('Share theme')}
                onPress={() => {
                  const item = acting
                  setActing(null)
                  setTimeout(() => void share(item), 300)
                }}
              />
            </SheetGroup>
            {kept(acting) ? (
              <SheetGroup>
                <SheetOption
                  icon={Trash2}
                  danger
                  title={t('Remove')}
                  onPress={() => {
                    const item = acting
                    setActing(null)
                    setTimeout(
                      () =>
                        Alert.alert(
                          t('Remove theme'),
                          t('Remove {0}? Other themes are unchanged.', { '0': item.name }),
                          [
                            { text: t('Cancel'), style: 'cancel' },
                            { text: t('Remove'), style: 'destructive', onPress: () => removeTheme(item.id) },
                          ],
                        ),
                      300,
                    )
                  }}
                />
              </SheetGroup>
            ) : null}
          </>
        ) : null}
      </Sheet>
      <Sheet open={!!renaming} onClose={() => setRenaming(null)} title={t('Rename theme')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <TextInput
            value={name}
            onChangeText={setName}
            autoFocus
            maxLength={80}
            accessibilityLabel={t('Theme name')}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (renaming && renameTheme(renaming.id, name)) setRenaming(null)
            }}
            style={field}
          />
          <Button
            title={t('Rename')}
            disabled={!name.trim()}
            onPress={() => {
              if (renaming && renameTheme(renaming.id, name)) setRenaming(null)
            }}
          />
        </View>
      </Sheet>
    </>
  )
}
