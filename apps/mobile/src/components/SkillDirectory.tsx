import { Spinner } from './Spinner'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { DirectorySkill, ManagedSkill, SkillInstallPreview } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { directoryRows, directorySearch, messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { font, space } from '../theme'
import { BottomSearch } from './BottomSearch'
import { RowLabel } from './SettingRows'
import { Button, Card, Divider, Row, RowAction, SectionLabel, Sheet, T } from './ui'

/**
 * The skills.sh directory on the phone: its most installed skills, or a search as you type, each installed after a
 * review of what it tells agents and the files it brings. An install is for every agent in every project.
 */
export function SkillDirectory({
  hostId,
  have,
  writable,
  onInstalled,
}: {
  hostId: string
  /** Skills this host already has, left out of the list. */
  have: readonly ManagedSkill[]
  writable: boolean
  onInstalled: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [query, setQuery] = useState('')
  const [popular, setPopular] = useState<DirectorySkill[] | null>(null)
  const [results, setResults] = useState<{ query: string; skills: DirectorySkill[] } | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [preview, setPreview] = useState<SkillInstallPreview | null>(null)
  const [installError, setInstallError] = useState('')
  const latest = useRef(store)
  latest.current = store
  const search = useRef<ReturnType<typeof directorySearch> | null>(null)
  useEffect(() => {
    void latest.current
      .invoke(hostId, 'skills.popular')
      .then(setPopular, (reason: unknown) => setError(messageOf(reason)))
    const searcher = directorySearch(
      (text) => latest.current.invoke(hostId, 'skills.search', text),
      (next) => {
        setResults(next)
        setSearching(false)
        setError('')
      },
      (reason) => {
        setSearching(false)
        setError(messageOf(reason))
      },
    )
    search.current = searcher
    return () => searcher.stop()
  }, [hostId])
  const type = (text: string) => {
    setQuery(text)
    setSearching(text.trim().length >= 2)
    search.current?.change(text)
  }
  const stage = (entry: DirectorySkill) => {
    if (busy) return
    setBusy(entry.id)
    setInstallError('')
    void store
      .invoke(hostId, 'skills.stage', { source: entry.source, skill: entry.skill, projectId: null })
      .then(setPreview, (reason: unknown) => setError(messageOf(reason)))
      .finally(() => setBusy(null))
  }
  const cancel = () => {
    if (preview) void store.invoke(hostId, 'skills.cancel', preview.id).catch(() => {})
    setPreview(null)
  }
  const confirm = () => {
    if (!preview) return
    setBusy('confirm')
    setInstallError('')
    void store
      .invoke(hostId, 'skills.confirm', preview.id, { projectId: null, providers: [...AGENT_PROVIDERS] })
      .then(
        (skill) => {
          setPreview(null)
          showToast(say('{0} installed', { 0: skill.name }), undefined, { success: true })
          onInstalled()
        },
        (reason: unknown) => setInstallError(messageOf(reason)),
      )
      .finally(() => setBusy(null))
  }
  const rows = directoryRows(results, popular, have)
  const installs = (count: number) =>
    say('{0} installs', { 0: new Intl.NumberFormat(undefined, { notation: 'compact' }).format(count) })
  const scripts = preview?.files.filter((file) => file.script).length ?? 0
  return (
    <View>
      <SectionLabel>{results ? say('On skills.sh') : say('Popular on skills.sh')}</SectionLabel>
      <BottomSearch inputOnly value={query} onChangeText={type} placeholder={say('Search skills.sh')} />
      <Card style={{ marginHorizontal: space.l }}>
        {(popular === null && !error) || (searching && !results) ? <Spinner style={{ padding: space.m }} /> : null}
        {error && !rows.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={say('Could not reach skills.sh')} help={error} />
          </Row>
        ) : null}
        {results && !rows.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={say('No skill on skills.sh matches "{0}".', { 0: results.query })} />
          </Row>
        ) : null}
        {rows.slice(0, 50).map((entry, index) => (
          <View key={entry.id}>
            {index ? <Divider inset={space.l} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <RowLabel title={entry.name} help={`${entry.source} · ${installs(entry.installs)}`} />
              {writable ? (
                <RowAction label={busy === entry.id ? say('Reading…') : say('Install')} onPress={() => stage(entry)} />
              ) : null}
            </Row>
          </View>
        ))}
      </Card>
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>
        {say('Install shows what a skill tells agents and the files it brings before anything is added.')}
      </T>
      <Sheet open={!!preview} onClose={cancel} title={preview ? say('Install {name}', { name: preview.name }) : ''}>
        {preview ? (
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
            {preview.description ? <T tone="text2">{preview.description}</T> : null}
            <T size={font.caption} tone="text2" mono numberOfLines={2}>
              {preview.source}
            </T>
            <SectionLabel>{say('What it tells agents')}</SectionLabel>
            <Card style={{ padding: space.m }}>
              <T size={font.caption} mono numberOfLines={30} copyable={preview.markdown}>
                {preview.markdown}
              </T>
            </Card>
            {preview.files.length ? (
              <Card>
                {preview.files.slice(0, 50).map((file, index) => (
                  <View key={file.path}>
                    {index ? <Divider inset={space.l} /> : null}
                    <Row style={{ paddingVertical: space.s }}>
                      <RowLabel title={file.path} help={file.script ? say('Script') : undefined} />
                    </Row>
                  </View>
                ))}
              </Card>
            ) : null}
            {scripts ? (
              <T size={font.caption} tone="text2">
                {scripts === 1
                  ? say('It comes with 1 script its instructions call. Ramu never runs it itself.')
                  : say('It comes with {0} scripts its instructions call. Ramu never runs them itself.', {
                      0: scripts,
                    })}
              </T>
            ) : null}
            {installError ? (
              <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
                {installError}
              </T>
            ) : null}
            <Button
              size="lg"
              title={busy === 'confirm' ? say('Installing…') : say('Install')}
              busy={busy === 'confirm'}
              onPress={confirm}
            />
            <T size={font.caption} tone="text2">
              {say('Every agent gets it in every project. Change that on the host.')}
            </T>
          </View>
        ) : null}
      </Sheet>
    </View>
  )
}
