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

type Offer = PairInput & { code: string; key: string }

function readPairLink(link: string): PairInput | 'expired' | 'invalid' {
  try {
    return parsePairInput(link)
  } catch (error) {
    return error instanceof Error && /expired/i.test(error.message) ? 'expired' : 'invalid'
  }
}

/**
 * Pairing in a browser. A link from the host fills it in and one tap pairs: never without the tap, since any page could
 * open a link to someone else's host. The link has to carry the host's key, which the page can trust from nowhere else:
 * a host's bare address only says which host to get a link from.
 */
export default function PairInBrowser() {
  const { pair, computers, select, ready } = useStore()
  const router = useRouter()
  const t = useT()
  const say = useSay()
  const [offer, setOffer] = useState<Offer | null>(null)
  /** The host whose bare address was opened. */
  const [host, setHost] = useState('')
  const [text, setText] = useState('')
  const [pairing, setPairing] = useState(false)
  const [problem, setProblem] = useState<PairProblem | null>(null)

  const open = useCallback(
    (id: string) => {
      select(id)
      router.replace('/')
    },
    [router, select],
  )
  const readLink = useCallback(
    (link: string) => {
      const next = readPairLink(link)
      if (typeof next === 'string') {
        setOffer(null)
        return setProblem({ kind: next })
      }
      const saved = savedHostFor(next, computers)
      if (saved) return open(saved.id)
      if (!browserReaches(next.url, location.protocol))
        return setProblem({
          kind: 'other',
          detail: say('A browser needs an address that starts with https://. Turn on Ramu Link on the computer.'),
        })
      const { code, key } = next
      setProblem(null)
      setOffer(code && key ? { ...next, code, key } : null)
      setHost(code && key ? '' : pairedName(next))
      setText('')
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
    else if (waiting.current && !pairing && !offer) router.replace('/')
  }, [ready, computers.length, pairing, offer, router])

  const accept = async (from: Offer) => {
    setProblem(null)
    setPairing(true)
    const failed = await pairAtFirstReachable(
      [from.url, ...(from.alternates ?? []).filter((url) => browserReaches(url, location.protocol))],
      (url) => pair(from.name?.trim() ?? '', url, from.code, from.key),
      unreachable,
    ).then(
      () => null,
      (error: unknown) => pairProblem(error),
    )
    setPairing(false)
    if (failed) return setProblem(failed)
    showToast(fill(t.pairedWith, pairedName(from)))
    router.replace('/')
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
          {offer && pairing ? (
            <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: space.m, padding: space.xl }}>
              <Spinner />
              <T weight="600">{fill(t.pairPairingWith, pairedName(offer))}</T>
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
                {say('Pair only if this is your computer. This browser then stays paired until you remove it.')}
              </T>
              <GlassButton primary title={t.pairAction} onPress={() => void accept(offer)} />
              <GlassButton title={say('Use another link')} onPress={() => setOffer(null)} />
            </Card>
          ) : (
            <>
              {host ? <T weight="600">{say('This browser is not paired with {0} yet.', { 0: host })}</T> : null}
              <T tone="text2">
                {say(
                  'On the computer, open Connect a device in Ramu. Copy the browser link and open it here, or scan the code with a phone and choose Use Ramu in this browser.',
                )}
              </T>
              <TextField
                value={text}
                label={say('Browser link')}
                accessibilityLabel={say('Browser link')}
                onChangeText={setText}
                onSubmitEditing={() => text.trim() && readLink(text.trim())}
                placeholder="https://"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <T size={font.caption} tone="text3">
                {say('Paste a link only while the address bar shows exactly {0}.', { 0: location.host })}
              </T>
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
