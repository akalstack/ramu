import { Spinner } from './Spinner'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { forgeStatusText } from '@ramu/shared/forgeStatus'
import { translate } from '@ramu/shared/i18n'
import type { ForgeConnectionSummary, GitlabSummary } from '@ramu/shared/types'
import { useSetupCommand } from '../runtime/setupCommand'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { Button, Card, Divider, SectionLabel, T } from './ui'
import { BrandIcon } from './Logos'
import { useHostChanges } from '../runtime/useHostChanges'

/** Last answer per host, so an unreachable host still shows what was known, marked as stale. */
const lastKnown = new Map<string, ForgeConnectionSummary>()

/**
 * GitHub's device sign-in: it shows a code and github.com/login/device, which the phone's browser can open, so nothing
 * needs a browser on the host.
 */
const GITHUB_SIGN_IN = 'gh auth login --hostname github.com --git-protocol https --web'

/**
 * GitHub on the selected host: whether it is connected, in words, with Sign in through the host's GitHub CLI (and
 * GitLab's, when it is installed) in a terminal the phone opens. Each account and its token are managed under Hosting
 * accounts (`ForgeAccounts`); the phone never keeps a token.
 */
export function HostingStatus({ hostId }: { hostId: string }) {
  const store = useStore()
  const t = (key: string, values?: Record<string, string>) => translate(store.language, key, values)
  const words = forgeStatusText(t)
  const online = store.isOnline(hostId)
  const [summary, setSummary] = useState<ForgeConnectionSummary | null>(() => lastKnown.get(hostId) ?? null)
  const [gitlab, setGitlab] = useState<GitlabSummary | null>(null)
  const setup = useSetupCommand()
  const signing = useRef(false)
  const [failed, setFailed] = useState(false)
  const [stale, setStale] = useState(!online)
  const generation = useRef(0)
  const runtime = useRef(store)
  runtime.current = store

  const load = useCallback(async () => {
    const mine = ++generation.current
    setFailed(false)
    try {
      const [result, lab] = await Promise.all([
        runtime.current.invoke(hostId, 'forge.connections'),
        Promise.resolve(runtime.current.invoke(hostId, 'forge.gitlab', false)).catch(() => null),
      ])
      // A late answer for another host selection or an older request is dropped.
      if (mine !== generation.current) return
      setGitlab(lab)
      lastKnown.set(hostId, result)
      setSummary(result)
      setStale(false)
    } catch {
      if (mine !== generation.current) return
      setFailed(true)
      setStale(true)
    }
  }, [hostId])
  useEffect(() => {
    setSummary(lastKnown.get(hostId) ?? null)
    setStale(!online)
    if (online) void load()
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter that invalidates in-flight work; it is not a DOM ref
      ++generation.current
    }
  }, [hostId, online, load])

  // A sign-in runs in the host's terminal; coming back from it reads the accounts again.
  useHostChanges(hostId, ['forge:changed'], () => void load())
  useFocusEffect(
    useCallback(() => {
      if (!signing.current) return
      signing.current = false
      void load()
    }, [load]),
  )
  const signIn = (command: string) => {
    signing.current = true
    void setup(hostId, command)
  }
  const canSignIn = online && store.computers.find((computer) => computer.id === hostId)?.access !== 'viewer'

  const guidance =
    summary?.credentialStore === 'unavailable'
      ? t(
          'The credential store on the host is locked or missing, so tokens cannot be saved there. Sign-ins from the GitHub CLI still work.',
        )
      : summary?.canAdminister === false &&
          summary.cli === 'no-cli' &&
          !summary.saved?.some((connection) => connection.state === 'connected')
        ? t(
            'Connect GitHub in Ramu on the host computer (Settings → Git → Hosting accounts). The phone never stores a GitHub token.',
          )
        : null
  // Nothing was ever read from a host that is down: the page says so once.
  if (!online && !summary) return null
  return (
    <>
      <SectionLabel>{t('GitHub on this host')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {!summary && online && !failed ? (
          <View style={{ padding: space.m }}>
            <Spinner />
          </View>
        ) : (
          <View style={{ padding: space.m, gap: space.s }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <BrandIcon brand="github" size={16} />
              <T style={{ flex: 1 }} accessibilityLiveRegion="polite" accessibilityRole={failed ? 'alert' : undefined}>
                {words.connectionHeadline(summary, failed)}
              </T>
            </View>
            {stale && summary ? (
              <T size={font.caption} tone="text2">
                {t('Showing the last result; the host is not reachable.')}
              </T>
            ) : null}
          </View>
        )}
        {summary?.accounts.map((account) => (
          <View key={`${account.host}:${account.login}`}>
            <Divider inset={space.m} />
            <View style={{ padding: space.m, gap: space.xs }}>
              <T size={font.cardTitle} weight="600">{`${account.login} · ${account.host}`}</T>
              <T size={font.caption} tone="text2">
                {words.accountDetail(account)}
              </T>
            </View>
          </View>
        ))}
        {canSignIn && summary && summary.cli !== 'no-cli' ? (
          <>
            <Divider inset={space.m} />
            <View style={{ padding: space.m, flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              <Button
                kind={summary.cli === 'signed-in' ? 'ghost' : 'secondary'}
                title={summary.cli === 'signed-in' ? t('Add account') : t('Sign in to GitHub')}
                onPress={() => signIn(GITHUB_SIGN_IN)}
              />
              {gitlab?.cli === 'installed' ? (
                <Button kind="ghost" title={t('Sign in to GitLab')} onPress={() => signIn('glab auth login')} />
              ) : null}
            </View>
          </>
        ) : null}
        {guidance ? (
          <>
            <Divider inset={space.m} />
            <View style={{ padding: space.m }}>
              <T size={font.caption} tone="text2">
                {guidance}
              </T>
            </View>
          </>
        ) : null}
      </Card>
    </>
  )
}
