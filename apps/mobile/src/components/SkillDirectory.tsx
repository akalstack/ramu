import { Spinner } from './Spinner'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import type { DirectorySkill, ManagedSkill, SkillInstallPreview } from '@ramu/shared/types'
import { installsText } from '@ramu/shared/pluginOrigin'
import { useSay } from '../i18n'
import { directoryRows, directorySearch, messageOf } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { BottomSearch } from './BottomSearch'
import { RowLabel } from './SettingRows'
import { SkillInstallSheet } from './SkillInstallSheet'
import { Card, Divider, Row, RowAction, SectionLabel, T } from './ui'
import { usePaged } from './usePaged'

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
    void store
      .invoke(hostId, 'skills.stage', { source: entry.source, skill: entry.skill, projectId: null })
      .then(setPreview, (reason: unknown) => setError(messageOf(reason)))
      .finally(() => setBusy(null))
  }
  const rows = directoryRows(results, popular, have)
  const paged = usePaged(rows, 50, results?.query ?? '')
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
        {paged.shown.map((entry, index) => (
          <View key={entry.id}>
            {index ? <Divider inset={space.l} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <RowLabel
                title={entry.name}
                help={[entry.source, installsText(say, entry.installs)].filter(Boolean).join(' · ')}
              />
              {writable ? (
                <RowAction label={busy === entry.id ? say('Reading…') : say('Install')} onPress={() => stage(entry)} />
              ) : null}
            </Row>
          </View>
        ))}
      </Card>
      {paged.more}
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>
        {say('Install shows what a skill tells agents and the files it brings before anything is added.')}
      </T>
      <SkillInstallSheet hostId={hostId} preview={preview} onClose={() => setPreview(null)} onInstalled={onInstalled} />
    </View>
  )
}
