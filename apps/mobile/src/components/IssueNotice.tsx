import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { FoundCheckout } from '@ramu/shared/workspace/hostFolders'
import type { IssueHome, IssueRepository, ProjectIssue } from '@ramu/shared/issueStart'
import { useSay } from '../i18n'
import { FolderOpen, RepositoryGlyph } from '../icons'
import { pickFolder } from '../runtime/folderPick'
import { afterDismissals } from '../runtime/presentation'
import { useStore } from '../runtime/store'
import type { MobileProject } from '../runtime/types'
import { font, space } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Chip, T } from './ui'
import { PickSheet } from './PickSheet'

/**
 * Where the issue's repository is, when the new project cannot just work in it, as on the desktop: on another host, on
 * none, or named by no one. The project can start either way; nothing is cloned or picked without a tap.
 */
export function IssueNotice({
  issue,
  home,
  host,
  onPlace,
  onStartThere,
}: {
  issue: ProjectIssue
  home: IssueHome<MobileProject>
  host: string
  /** Its repository is on this host now. */
  onPlace: (projectId: string) => void
  onStartThere: (host: string, projectId: string) => void
}) {
  const say = useSay()
  const store = useStore()
  const nameOf = (id: string) => store.computers.find((computer) => computer.id === id)?.name ?? say('the host')
  if (home.kind === 'here') return null
  const text =
    home.kind === 'unknown'
      ? say('{0} names no repository. Add one as context, or go on without.', { 0: issue.row.issue.key })
      : home.kind === 'elsewhere'
        ? say('{0} is on {1}.', { 0: home.repository.name, 1: nameOf(home.host) })
        : say('{0} is not on {1}. You can plan now and add it later.', { 0: home.repository.name, 1: nameOf(host) })
  return (
    <View style={{ gap: space.s, paddingHorizontal: space.l, paddingBottom: space.s }}>
      <T size={font.control} tone="text2" accessibilityLiveRegion="polite">
        {text}
      </T>
      {home.kind === 'elsewhere' ? (
        <View style={{ flexDirection: 'row' }}>
          <Chip label={say('Start it there')} onPress={() => onStartThere(home.host, home.project.id)} />
        </View>
      ) : null}
      {home.kind === 'missing' ? <GetRepository repository={home.repository} host={host} onPlace={onPlace} /> : null}
    </View>
  )
}

/** Clones the repository, or connects a clone already on the host; the host checks that one is this repository. */
function GetRepository({
  repository: { name, origin, cloneUrl },
  host,
  onPlace,
}: {
  repository: IssueRepository
  host: string
  onPlace: (projectId: string) => void
}) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const { invoke } = store
  const online = store.isOnline(host)
  // A host that cannot look for clones cannot connect one chosen by hand either, so that is not offered there.
  const [checkouts, setCheckouts] = useState<FoundCheckout[] | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setCheckouts(null)
    if (!online) return
    let live = true
    void invoke(host, 'folders.findCheckouts', name, origin).then(
      (found) => live && setCheckouts(found),
      () => {},
    )
    return () => {
      live = false
    }
  }, [invoke, host, online, name, origin])
  const connect = async (path: string | null) => {
    if (!path || busy) return
    setBusy(true)
    try {
      const connected = await invoke(host, 'folders.connectCheckout', path, name, origin)
      await store.refresh(host)
      onPlace(connected.project.id)
    } catch (error) {
      Alert.alert(say('Use an existing clone'), error instanceof Error ? error.message : String(error))
    }
    setBusy(false)
  }
  const later = (run: () => void) => {
    setChoosing(false)
    afterDismissals(run)
  }
  if (!online) return null
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        <Chip
          label={say('Clone repository')}
          onPress={() =>
            router.push({
              pathname: '/folders',
              params: { computer: host, clone: name, forge: origin, ...(cloneUrl ? { cloneUrl } : {}) },
            })
          }
        />
        {checkouts ? <Chip label={say('Use an existing clone')} onPress={() => setChoosing(true)} /> : null}
      </View>
      <PickSheet open={choosing} onClose={() => setChoosing(false)} title={say('Use an existing clone')}>
        <SheetGroup>
          {(checkouts ?? []).map((checkout) => (
            <SheetOption
              key={checkout.path}
              icon={RepositoryGlyph}
              title={checkout.path}
              {...(checkout.project ? { help: checkout.project } : {})}
              onPress={() => later(() => void connect(checkout.path))}
            />
          ))}
          <SheetOption
            icon={FolderOpen}
            title={say('Choose its folder…')}
            onPress={() =>
              later(
                () =>
                  void pickFolder(() =>
                    router.push({ pathname: '/folders', params: { purpose: 'checkout', computer: host } }),
                  ).then(connect),
              )
            }
          />
        </SheetGroup>
      </PickSheet>
    </>
  )
}
