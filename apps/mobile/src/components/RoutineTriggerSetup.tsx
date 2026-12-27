import { useCallback, useEffect, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import type { Routine, RoutineFailoverStatus } from '@ramu/shared/types'
import { ArrowRightLeft, Copy, Eye, EyeOff, KeyRound, RefreshCw, Server } from '../icons'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { copyText } from '../runtime/feedback'
import { optimistic } from '../runtime/optimistic'
import {
  WEBHOOK_SECRET,
  maskedSecret,
  moveTargets,
  movedNotice,
  webhookSecretProblem,
  webhookSetup,
} from '../runtime/routineTriggers'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import { font, space } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, IconButton, Notice, SectionLabel, SelectValue, Sheet, T, TextField, tap } from './ui'
import { afterDismissals } from '../runtime/presentation'
import { PickSheet } from './PickSheet'

type Address = { path: string; urls: { url: string; via: string }[]; secret: string | null }
type GithubRepo = { repoId: string; name: string; slug: string }

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Whether this phone may change the routine's host: online, with full access. */
function useWritable(computer: string) {
  const store = useStore()
  return store.isOnline(computer) && store.computers.find((x) => x.id === computer)?.access !== 'viewer'
}

/**
 * A webhook routine's trigger, as the desktop's routine card sets it: the address to give the sender through each
 * route the host has, with Copy and New address; the secret, masked until shown, or one the sender chose; and the
 * webhook Ramu can create on one of the project's GitHub repositories.
 */
export function WebhookSetup({ computer, routine }: { computer: string; routine: Routine }) {
  const say = useSay()
  const { invoke } = useStore()
  const auto = useBackgroundWork()
  const writable = useWritable(computer)
  const setup = webhookSetup(routine)
  const [address, setAddress] = useState<Address | null>(null)
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [secretOpen, setSecretOpen] = useState(false)
  const [secret, setSecret] = useState('')
  const [repos, setRepos] = useState<GithubRepo[]>([])
  const [repoId, setRepoId] = useState<string | null>(null)
  const [repoSheet, setRepoSheet] = useState(false)
  const [github, setGithub] = useState<string | null>(routine.webhook?.github ?? null)
  useEffect(() => setGithub(routine.webhook?.github ?? null), [routine.webhook?.github])
  const load = useCallback(() => {
    void invoke(computer, 'routines.webhook', routine.id).then(setAddress, () => {})
  }, [invoke, computer, routine.id])
  useEffect(() => {
    if (writable && setup) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `setup` is derived from the routine, whose id keys `load`
  }, [writable, load])
  const wantsGithub = writable && !!setup?.github
  useEffect(() => {
    if (!wantsGithub) return
    let current = true
    invoke(computer, 'routines.githubRepos', routine.id).then(
      (found) => {
        if (!current) return
        setRepos(found)
        setRepoId((chosen) => chosen ?? found[0]?.repoId ?? null)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [invoke, computer, routine.id, wantsGithub])
  if (!setup) return null
  if (!writable)
    return (
      <View>
        <SectionLabel>{say('Webhook')}</SectionLabel>
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Its address is shown only on devices with full access.')}
        </T>
      </View>
    )
  const copy = (text: string) => {
    tap()
    void copyText(text)
  }
  const rotate = () =>
    Alert.alert(
      say('Make a new address and secret?'),
      say('The sender stops reaching this routine until you update it.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('New address'),
          style: 'destructive',
          onPress: () => {
            setBusy(true)
            setShown(false)
            invoke(computer, 'routines.rotateWebhook', routine.id)
              .then(() => {
                load()
                void auto.reload(computer)
                showToast(say('New address made. Give it to the sender.'), undefined, { success: true })
              })
              .catch((error: unknown) => showError(message(error), { again: true }))
              .finally(() => setBusy(false))
          },
        },
      ],
    )
  const secretProblem = webhookSecretProblem(secret, say)
  const saveSecret = () => {
    if (secretProblem || busy || !address) return
    const value = secret.trim()
    tap()
    setBusy(true)
    setSecretOpen(false)
    void optimistic<Address>({
      set: setAddress,
      previous: address,
      next: { ...address, secret: value },
      call: async () => {
        await invoke(computer, 'routines.setWebhookSecret', routine.id, value)
      },
      fail: (reason) => {
        showError(reason, { again: true })
        setSecretOpen(true)
      },
    })
      .then((held) => {
        if (!held) return
        setSecret('')
        void auto.reload(computer)
      })
      .finally(() => setBusy(false))
  }
  const chosen = repos.find((repo) => repo.repoId === repoId)
  const connect = () => {
    if (!chosen || busy) return
    tap()
    setBusy(true)
    void optimistic<string | null>({
      set: setGithub,
      previous: github,
      next: chosen.slug,
      call: async () => {
        await invoke(computer, 'routines.connectGithub', routine.id, chosen.repoId)
      },
      fail: (reason) => showError(reason, { again: true }),
    })
      .then((held) => held && void auto.reload(computer))
      .finally(() => setBusy(false))
  }
  return (
    <View>
      <SectionLabel>{say('Webhook')}</SectionLabel>
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {address && address.urls.length ? (
          address.urls.map((entry) => (
            <View key={entry.url} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T size={font.caption} tone="text2">
                  {entry.via}
                </T>
                <T mono size={font.caption} selectable numberOfLines={2}>
                  {entry.url}
                </T>
              </View>
              <IconButton
                icon={Copy}
                size={44}
                label={say('Copy address from {0}', { 0: entry.via })}
                onPress={() => copy(entry.url)}
              />
            </View>
          ))
        ) : (
          <T size={font.caption} tone="text2">
            {say(
              'Nothing outside this computer can reach it yet. Choose Anywhere under Reachable from in Settings → Hosts and phones, and the address appears here.',
            )}
            {address ? ` ${address.path}` : ''}
          </T>
        )}
        {setup.signed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T size={font.caption} tone="text2">
                {say('Secret')}
              </T>
              <T
                mono
                size={font.caption}
                selectable={shown}
                numberOfLines={2}
                accessibilityLabel={address?.secret ? (shown ? address.secret : say('Hidden secret')) : say('Not set')}
              >
                {maskedSecret(address?.secret ?? null, shown, say)}
              </T>
            </View>
            {address?.secret ? (
              <>
                <IconButton
                  icon={shown ? EyeOff : Eye}
                  size={44}
                  label={shown ? say('Hide secret') : say('Show secret')}
                  onPress={() => setShown(!shown)}
                />
                <IconButton icon={Copy} size={44} label={say('Copy secret')} onPress={() => copy(address.secret!)} />
              </>
            ) : null}
          </View>
        ) : null}
        {setup.github ? (
          <View style={{ gap: space.s }}>
            <T size={font.caption} tone="text2">
              {github
                ? say('Set up on GitHub for {0}', { 0: github })
                : repos.length
                  ? say('Ramu can create the webhook on GitHub for you.')
                  : say(
                      'Add the address and secret to the repository’s webhooks on GitHub, or choose a repository on GitHub.',
                    )}
            </T>
            {repos.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('Repository: {0}', { 0: chosen?.slug ?? '' })}
                accessibilityHint={say('Choose another repository')}
                onPress={() => setRepoSheet(true)}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <SelectValue label={chosen?.slug ?? say('Repository')} />
              </Pressable>
            ) : null}
            {repos.length ? (
              <Button
                title={github ? say('Create again') : say('Create on {0}', { 0: chosen?.slug ?? 'GitHub' })}
                kind={github ? 'ghost' : 'secondary'}
                busy={busy}
                disabled={!chosen}
                onPress={connect}
                style={{ alignSelf: 'flex-start' }}
              />
            ) : null}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          <Button
            title={setup.senderSecret ? say('Client secret from Sentry') : say('Set a secret…')}
            icon={KeyRound}
            kind="secondary"
            disabled={busy || !address}
            onPress={() => setSecretOpen(true)}
          />
          <Button title={say('New address')} icon={RefreshCw} kind="ghost" disabled={busy} onPress={rotate} />
        </View>
      </View>
      <Sheet
        open={secretOpen}
        onClose={() => {
          setSecretOpen(false)
          setSecret('')
        }}
        title={setup.senderSecret ? say('Client secret from Sentry') : say('Webhook secret')}
      >
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.m }}>
          <TextField
            label={say('Secret')}
            help={say('The sender signs each request with it. It replaces the one saved now.')}
            error={secret ? secretProblem : null}
            value={secret}
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoFocus
            maxLength={WEBHOOK_SECRET.max}
            returnKeyType="done"
            onChangeText={setSecret}
            onSubmitEditing={saveSecret}
          />
          <Button title={say('Save')} size="lg" busy={busy} disabled={!!secretProblem} onPress={saveSecret} />
        </View>
      </Sheet>
      <PickSheet open={repoSheet} onClose={() => setRepoSheet(false)} title={say('Repository')}>
        <SheetGroup>
          {repos.map((repo) => (
            <SheetOption
              key={repo.repoId}
              title={repo.slug}
              selected={repo.repoId === repoId}
              onPress={() => {
                setRepoId(repo.repoId)
                setRepoSheet(false)
              }}
            />
          ))}
        </SheetGroup>
      </PickSheet>
    </View>
  )
}

/**
 * Where the routine runs: Move to another linked host with its state, and, for one taken over here while its own host
 * was offline, Move back or Dismiss. `onMoved` runs once the routine has left this host.
 */
export function RoutineHosting({
  computer,
  routine,
  onMoved,
}: {
  computer: string
  routine: Routine
  onMoved: () => void
}) {
  const say = useSay()
  const { invoke } = useStore()
  const auto = useBackgroundWork()
  const writable = useWritable(computer)
  const [failover, setFailover] = useState<RoutineFailoverStatus | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  useEffect(() => {
    if (!writable) return
    let current = true
    invoke(computer, 'routines.failover').then(
      (status) => current && setFailover(status),
      () => {},
    )
    return () => {
      current = false
    }
  }, [invoke, computer, writable])
  if (!writable) return null
  const targets = moveTargets(routine, failover)
  const notice = dismissed ? null : movedNotice(routine, failover, say)
  if (!targets.length && !notice) return null
  const leave = (work: () => Promise<unknown>) => {
    setBusy(true)
    work()
      .then(() => {
        void auto.reload(computer)
        onMoved()
      })
      .catch((error: unknown) => showError(message(error), { again: true }))
      .finally(() => setBusy(false))
  }
  const move = (link: RoutineFailoverStatus['links'][number]) => {
    setPicking(false)
    // The question waits for the sheet to leave: iOS shows nothing presented while a sheet is still closing.
    afterDismissals(() => confirmMove(link))
  }
  const confirmMove = (link: RoutineFailoverStatus['links'][number]) =>
    Alert.alert(
      say('Move {0} to {1}?', { 0: routine.name, 1: link.name }),
      say('It moves with its state and runs there from now on. It is removed from this host.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Move'), onPress: () => leave(() => invoke(computer, 'routines.move', routine.id, link.id)) },
      ],
    )
  const moveBack = () =>
    Alert.alert(
      say('Move {0} back to {1}?', { 0: routine.name, 1: routine.movedFrom?.hostName ?? '' }),
      say('It runs there again from now on, and is removed from this host.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Move back'), onPress: () => leave(() => invoke(computer, 'routines.moveBack', routine.id)) },
      ],
    )
  const dismiss = () => {
    tap()
    void optimistic<boolean>({
      set: setDismissed,
      previous: false,
      next: true,
      call: async () => {
        await invoke(computer, 'routines.dismissMoved', routine.id)
        void auto.reload(computer)
      },
      fail: (reason) => showError(reason, { again: true }),
    })
  }
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.s }}>
      {notice ? (
        <Notice
          tone="need"
          icon={ArrowRightLeft}
          actions={
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Button title={say('Move back')} kind="secondary" disabled={busy} onPress={moveBack} />
              <Button title={say('Dismiss')} kind="ghost" disabled={busy} onPress={dismiss} />
            </View>
          }
        >
          {notice}
        </Notice>
      ) : null}
      {targets.length ? (
        <Button
          title={say('Move to another host…')}
          icon={ArrowRightLeft}
          kind="secondary"
          busy={busy}
          onPress={() => setPicking(true)}
        />
      ) : null}
      <PickSheet open={picking} onClose={() => setPicking(false)} title={say('Move to')}>
        <SheetGroup footer={say('A linked host runs it with its own sign-ins.')}>
          {targets.map((link) => (
            <SheetOption
              key={link.id}
              icon={Server}
              title={link.name}
              help={link.keepsWorking ? say('Stays awake to run routines') : undefined}
              onPress={() => move(link)}
            />
          ))}
        </SheetGroup>
      </PickSheet>
    </View>
  )
}
