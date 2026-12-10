import { useEffect, useState } from 'react'
import { View } from 'react-native'
import {
  ANTIGRAVITY_SIGN_IN_METHODS,
  antigravityKeyName,
  antigravitySignInProblem,
  type AntigravitySignInMethod,
} from '@ramu/shared/providers/environment'
import type { AgentProvider } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { openLink } from '../runtime/feedback'
import { apiKeyInput, keyChoices, signInCode, startAntigravity } from '../runtime/providerSignIn'
import { looseInvoke } from '../runtime/settingsModel'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Sheet, T, TextField } from './ui'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Signs one login in with an API key instead of its plan, as the desktop's dialog does. The key goes straight to the
 * host's credential store in a secure field and is never shown back; a login that has one can drop it to return to
 * its subscription.
 */
export function ApiKeySheet({
  hostId,
  provider,
  accountId,
  account,
  saved,
  onDone,
  onClose,
}: {
  hostId: string
  provider: AgentProvider
  accountId: string
  /** The login's name, so it is clear which one gets the key. */
  account: string
  /** The login already runs on a key. */
  saved: boolean
  /** Told once the host has the key, or has dropped it, so the list reads the login again. */
  onDone(): void
  onClose(): void
}) {
  const say = useSay()
  const store = useStore()
  const choices = keyChoices(provider)
  const [variable, setVariable] = useState(choices[0]?.variable ?? '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const issuer = choices.find((choice) => choice.variable === variable)?.issuer ?? ''
  const input = apiKeyInput(key)
  const run = (value: string | null) => {
    setBusy(true)
    setError(null)
    looseInvoke(store.invoke)(hostId, 'providers.setApiKey', provider, accountId, variable, value).then(
      () => {
        onDone()
        onClose()
      },
      (reason) => {
        setBusy(false)
        setError(say(message(reason)))
      },
    )
  }
  const save = () => {
    if (!busy && 'key' in input) run(input.key)
  }
  return (
    <Sheet open onClose={() => !busy && onClose()} title={say('Use an API key for {0}', { 0: account })}>
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
        {say(
          'Usage is billed to the key instead of your plan. The key stays on this computer and is used only by this login.',
        )}
      </T>
      {choices.length > 1 ? (
        <SheetGroup title={say('Model provider')}>
          {choices.map((choice) => (
            <SheetOption
              key={choice.variable}
              title={choice.issuer}
              selected={choice.variable === variable}
              disabled={busy}
              onPress={() => setVariable(choice.variable)}
            />
          ))}
        </SheetGroup>
      ) : null}
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        <TextField
          label={say('{0} API key', { 0: issuer })}
          value={key}
          onChangeText={setKey}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          textContentType="none"
          maxLength={512}
          autoFocus
          disabled={busy}
          placeholder={saved ? say('Saved on this host. Enter a new one to replace it.') : undefined}
          error={error}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.m }}>
          {saved ? (
            <Button kind="destructive" title={say('Remove key')} disabled={busy} onPress={() => run(null)} />
          ) : null}
          <Button kind="secondary" title={say('Cancel')} disabled={busy} onPress={onClose} />
          <Button title={busy ? say('Saving…') : say('Save key')} disabled={busy || !('key' in input)} onPress={save} />
        </View>
      </View>
    </Sheet>
  )
}

const METHODS: { id: AntigravitySignInMethod; title: string; help: string; note?: string }[] = [
  {
    id: 'oauth-personal',
    title: 'Google account',
    help: 'Sign in with Google in your browser.',
    note: 'Google may limit personal plans used outside its own apps. A Gemini API key avoids that.',
  },
  {
    id: 'oauth-business',
    title: 'Gemini Enterprise',
    help: 'Sign in with your work account in your browser, billed to a Google Cloud project.',
  },
  { id: 'gemini-api-key', title: 'Gemini API key', help: 'Use a key from Google AI Studio.' },
  {
    id: 'agent-platform',
    title: 'Agent Platform',
    help: 'Gemini Enterprise Agent Platform (formerly Vertex AI), with an API key or Google Cloud credentials.',
  },
]

/**
 * Chooses how an Antigravity login signs in, as the desktop does. A browser method opens Google's page in the phone's
 * browser; the code it shows is pasted here to finish. A key goes to the host's credential store and is never shown.
 */
export function AntigravitySheet({
  hostId,
  accountId,
  current,
  onDone,
  onClose,
}: {
  hostId: string
  accountId: string
  /** The method this login used last, chosen again so signing in after it expired is one step. */
  current?: string
  onDone(): void
  onClose(): void
}) {
  const say = useSay()
  const store = useStore()
  const storeInvoke = store.invoke
  const invoke = looseInvoke(storeInvoke)
  const [method, setMethod] = useState<AntigravitySignInMethod>(
    ANTIGRAVITY_SIGN_IN_METHODS.find((entry) => entry === current) ?? 'oauth-personal',
  )
  const [apiKey, setApiKey] = useState('')
  const [gcpProject, setProject] = useState('')
  const [gcpLocation, setLocation] = useState('')
  const [savedKeys, setSavedKeys] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Google's page, while the sign-in waits for the code it shows. */
  const [page, setPage] = useState<string | null>(null)
  const [code, setCode] = useState('')
  useEffect(() => {
    let live = true
    // Which keys the host already has, so a saved one need not be typed again; their values never leave the host.
    looseInvoke(storeInvoke)(hostId, 'providers.environment').then(
      (environment) => {
        const keys = (environment as { keys?: { antigravity?: string[] } } | null)?.keys?.antigravity
        if (live && Array.isArray(keys)) setSavedKeys(keys)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [hostId, storeInvoke])
  const hasKey = savedKeys.includes(antigravityKeyName(method))
  const input = { method, apiKey, gcpProject, gcpLocation }
  const problem = antigravitySignInProblem(input, hasKey)
  const browser = method === 'oauth-personal' || method === 'oauth-business'
  const keyed = method === 'gemini-api-key' || method === 'agent-platform'
  const cloud = method === 'oauth-business' || method === 'agent-platform'
  const fail = (reason: unknown) => {
    setBusy(false)
    setError(say(message(reason)))
  }
  const submit = () => {
    if (busy || problem) return
    setBusy(true)
    setError(null)
    startAntigravity(invoke, hostId, accountId, input).then((started) => {
      setBusy(false)
      if (started.kind === 'done') {
        onDone()
        return onClose()
      }
      setPage(started.url)
      void openLink(started.url)
    }, fail)
  }
  const finished = signInCode(code)
  const finish = () => {
    if (busy || !finished) return
    setBusy(true)
    setError(null)
    invoke(hostId, 'providers.completeSignIn', 'antigravity', accountId, finished).then(() => {
      onDone()
      onClose()
    }, fail)
  }
  const close = () => {
    if (busy) return
    // An open browser sign-in is abandoned on the host, rather than left waiting for a code.
    if (page) void invoke(hostId, 'providers.completeSignIn', 'antigravity', accountId, null).catch(() => {})
    onClose()
  }
  if (page)
    return (
      <Sheet open onClose={close} title={say('Sign in to Antigravity')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <T size={font.caption} tone="text2">
            {say('Allow access on the Google page, then paste the code it shows here.')}
          </T>
          <TextField
            label={say('Code from Google')}
            value={code}
            onChangeText={setCode}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            maxLength={16_384}
            disabled={busy}
            error={error}
            returnKeyType="done"
            onSubmitEditing={finish}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.m }}>
            <Button
              kind="ghost"
              title={say('Open the page again')}
              disabled={busy}
              onPress={() => void openLink(page)}
            />
            <Button kind="secondary" title={say('Cancel')} disabled={busy} onPress={close} />
            <Button title={busy ? say('Signing in…') : say('Sign in')} disabled={busy || !finished} onPress={finish} />
          </View>
        </View>
      </Sheet>
    )
  return (
    <Sheet open onClose={close} title={say('Sign in to Antigravity')}>
      <SheetGroup title={say('Sign-in method')} footer={say('Choose how this account signs in.')}>
        {METHODS.map((entry) => (
          <SheetOption
            key={entry.id}
            title={say(entry.title)}
            help={entry.note && method === entry.id ? `${say(entry.help)} ${say(entry.note)}` : say(entry.help)}
            selected={method === entry.id}
            disabled={busy}
            onPress={() => setMethod(entry.id)}
          />
        ))}
      </SheetGroup>
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        {keyed ? (
          <TextField
            label={say('API key')}
            value={apiKey}
            onChangeText={setApiKey}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            maxLength={512}
            disabled={busy}
            placeholder={hasKey ? say('Saved on this host. Enter a new one to replace it.') : undefined}
          />
        ) : null}
        {cloud ? (
          <>
            <TextField
              label={say('Google Cloud project')}
              value={gcpProject}
              onChangeText={setProject}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={128}
              disabled={busy}
            />
            <TextField
              label={say('Location')}
              value={gcpLocation}
              onChangeText={setLocation}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={128}
              placeholder="us-central1"
              disabled={busy}
            />
          </>
        ) : null}
        {error ? (
          <T size={font.caption} tone="bad" accessibilityRole="alert">
            {error}
          </T>
        ) : problem ? (
          <T size={font.caption} tone="text2">
            {say(problem)}
          </T>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.m }}>
          <Button kind="secondary" title={say('Cancel')} disabled={busy} onPress={close} />
          <Button
            title={busy ? say('Signing in…') : browser ? say('Continue in browser') : say('Sign in')}
            disabled={busy || !!problem}
            onPress={submit}
          />
        </View>
      </View>
    </Sheet>
  )
}
