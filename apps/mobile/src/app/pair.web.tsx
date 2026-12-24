import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { pairAtFirstReachable, parsePairInput, type PairInput } from '@ramu/contracts'
import { CircleAlert, Monitor } from '../icons'
import { font, space } from '../theme'
import { useStore } from '../runtime/store'
import { GlassButton, Header, Screen, PageScrollView as ScrollView } from '../components/Screen'
import { ReadableColumn } from '../components/ReadableColumn'
import { Card, Notice, T, TextField } from '../components/ui'
import { Spinner } from '../components/Spinner'
import { showToast } from '../runtime/toast'
import { fill, useSay, useT } from '../i18n'
import { onPairLink, takePairLink } from '../runtime/pairLink'
import { browserReaches, savedHostFor } from '../runtime/browserPairing'
import { pairProblem, pairedName, unreachable, type PairProblem } from '../runtime/pairingModel'

type Step =
  { kind: 'idle' } | { kind: 'pairing'; host: string } | { kind: 'asking'; host: string; number: string | null }

/**
 * Pairing in a browser. A link from the host fills it in and one tap pairs: never without the tap, since any page could
 * open a link to someone else's host. A link with no code, or a typed address, asks the host instead, where a person
 * allows it once both screens show the same number. Only then is the host's key known without trusting the tunnel.
 */
export default function PairInBrowser() {
  const { pair, pairByRequest, computers, select, ready } = useStore()
  const router = useRouter()
  const t = useT()
  const say = useSay()
  const [offer, setOffer] = useState<PairInput | null>(null)
  const [text, setText] = useState('')
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [problem, setProblem] = useState<PairProblem | null>(null)
  const asking = useRef<AbortController | null>(null)
  useEffect(() => () => asking.current?.abort(), [])

  const open = useCallback(
    (id: string) => {
      select(id)
      router.replace('/')
    },
    [router, select],
  )
  const readLink = useCallback(
    (link: string) => {
      setProblem(null)
      try {
        const next = parsePairInput(link)
        const saved = savedHostFor(next, computers)
        if (saved) return open(saved.id)
        if (!browserReaches(next.url, location.protocol)) {
          return setProblem({
            kind: 'other',
            detail: say('A browser needs an address that starts with https://. Turn on Ramu Link on the computer.'),
          })
        }
        setOffer(next)
      } catch (error) {
        setOffer(null)
        setProblem({ kind: error instanceof Error && /expired/i.test(error.message) ? 'expired' : 'invalid' })
      }
    },
    [computers, open, say],
  )
  useEffect(() => {
    if (!ready) return
    const take = () => {
      const link = takePairLink()
      if (link) readLink(link)
    }
    take()
    return onPairLink(take)
  }, [ready, readLink])

  // Another tab paired this browser while this one waited for a link.
  const waiting = useRef(false)
  useEffect(() => {
    if (!ready) return
    if (!computers.length) waiting.current = true
    else if (waiting.current && step.kind === 'idle' && !offer) router.replace('/')
  }, [ready, computers.length, step.kind, offer, router])

  const attempt = async (work: () => Promise<unknown>, host: string) => {
    setProblem(null)
    const controller = asking.current
    const failed = await work().then(
      () => null,
      (error: unknown) => pairProblem(error),
    )
    if (controller?.signal.aborted) return
    setStep({ kind: 'idle' })
    if (failed) return setProblem(failed)
    showToast(fill(t.pairedWith, host))
    router.replace('/')
  }
  const pairWithCode = (from: PairInput & { code: string; key: string }) => {
    const host = pairedName(from)
    asking.current = null
    setStep({ kind: 'pairing', host })
    void attempt(
      () =>
        pairAtFirstReachable(
          [from.url, ...(from.alternates ?? []).filter((url) => browserReaches(url, location.protocol))],
          (url) => pair(from.name?.trim() ?? '', url, from.code, from.key),
          unreachable,
        ),
      host,
    )
  }
  const ask = (from: PairInput) => {
    const host = pairedName(from)
    const controller = new AbortController()
    asking.current = controller
    setStep({ kind: 'asking', host, number: null })
    void attempt(
      () =>
        pairByRequest(
          from.name?.trim() ?? '',
          from.url,
          (number) => setStep({ kind: 'asking', host, number }),
          controller.signal,
        ),
      host,
    )
  }
  const words: Record<PairProblem['kind'], [string, string]> = {
    expired: [t.pairProblemExpired, say('Copy a new browser link on the computer and open it here.')],
    'too-many': [t.pairProblemTooMany, t.pairProblemTooManyNext],
    unreachable: [
      t.pairProblemUnreachable,
      say('Check that the computer is on, runs the newest Ramu and has Ramu Link on.'),
    ],
    invalid: [t.pairProblemInvalid, say('Copy the browser link on the computer again and open it here.')],
    other: [t.pairProblemOther, say('Copy a new browser link on the computer and open it here.')],
  }

  return (
    <Screen bg="canvas">
      <Header title={t.pair} back={computers.length > 0} />
      <ScrollView contentContainerStyle={{ paddingVertical: space.l }} keyboardShouldPersistTaps="handled">
        <ReadableColumn style={{ paddingHorizontal: space.l, gap: space.l }}>
          {problem ? (
            <Notice tone="bad" icon={CircleAlert} title={words[problem.kind][0]}>
              {problem.kind === 'other' && problem.detail ? problem.detail : words[problem.kind][1]}
            </Notice>
          ) : null}
          {step.kind === 'asking' ? (
            <Card style={{ padding: space.l, gap: space.m, alignItems: 'center' }}>
              {step.number ? (
                <>
                  <T tone="text2" style={{ textAlign: 'center' }}>
                    {say('Allow this browser on {0} if it shows this number', { 0: step.host })}
                  </T>
                  <T
                    accessibilityLiveRegion="polite"
                    weight="600"
                    style={{ fontSize: font.largeTitle, letterSpacing: 4, fontVariant: ['tabular-nums'] }}
                  >
                    {step.number}
                  </T>
                </>
              ) : (
                <T tone="text2">{fill(t.pairAsking, step.host)}</T>
              )}
              <GlassButton
                title={t.cancel}
                onPress={() => {
                  asking.current?.abort()
                  setStep({ kind: 'idle' })
                }}
              />
            </Card>
          ) : step.kind === 'pairing' ? (
            <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: space.m, padding: space.xl }}>
              <Spinner />
              <T weight="600">{fill(t.pairPairingWith, step.host)}</T>
            </View>
          ) : offer ? (
            <Card style={{ padding: space.l, gap: space.m }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                <Monitor size={20} />
                <View style={{ flex: 1 }}>
                  <T weight="600">{pairedName(offer)}</T>
                  <T size={font.caption} tone="text2" numberOfLines={2}>
                    {offer.url}
                  </T>
                </View>
              </View>
              <T size={font.control} tone="text2">
                {offer.code && offer.key
                  ? say('Pair only if this is your computer. This browser then stays paired until you remove it.')
                  : say(
                      'On the computer, open Connect a device in Ramu and keep it open. It asks you to allow this browser.',
                    )}
              </T>
              <GlassButton
                primary
                title={offer.code && offer.key ? t.pairAction : say('Ask {0}', { 0: pairedName(offer) })}
                onPress={() =>
                  offer.code && offer.key ? pairWithCode({ ...offer, code: offer.code, key: offer.key }) : ask(offer)
                }
              />
              <GlassButton title={say('Use another link')} onPress={() => setOffer(null)} />
            </Card>
          ) : (
            <>
              <T tone="text2">
                {say('On the computer, open Connect a device in Ramu, copy the browser link and open it here.')}
              </T>
              <TextField
                value={text}
                label={say('Browser link or address')}
                accessibilityLabel={say('Browser link or address')}
                onChangeText={setText}
                onSubmitEditing={() => text.trim() && readLink(text.trim())}
                placeholder="https://"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <GlassButton
                primary
                title={say('Continue')}
                disabled={!text.trim()}
                onPress={() => readLink(text.trim())}
              />
            </>
          )}
          <T size={font.caption} tone="text3">
            {say(
              'Encrypted end to end between this browser and your computer. On a computer you share, use a private window or remove this browser afterwards.',
            )}
          </T>
        </ReadableColumn>
      </ScrollView>
    </Screen>
  )
}
