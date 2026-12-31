import { Spinner } from './Spinner'
import { useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { WebView } from 'react-native-webview'
import { frameSoundScript } from '../runtime/frameSound'
import type { InteractiveFrameProps } from './InteractiveFrame'

const ORIGIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
/** Separate from the terminal renderer: this bridge accepts only document state and size. */
export default function InteractiveFrame({
  html,
  snapshot,
  height,
  instance,
  theme,
  onMessage,
  onStop,
  onPainted,
  messages,
  maxMessage = 40_000,
  origin,
}: InteractiveFrameProps) {
  // An artifact's own origin keeps its localStorage, IndexedDB and other browser storage on this phone; anything else
  // opens on the shared, storage-less one.
  const host = origin && ORIGIN.test(origin.toLowerCase()) ? origin.toLowerCase() : null
  const baseUrl = host ? `https://${host}.ramu-content.invalid/` : 'https://ramu-content.invalid/'
  const source = useMemo(() => ({ html, baseUrl }), [html, baseUrl])
  const view = useRef<WebView<object>>(null)
  const [painted, setPainted] = useState<string | null>(null)
  const backgroundColor = theme['--background'] ?? 'transparent'
  const loadedScript = useMemo(() => {
    const payload = JSON.stringify(JSON.stringify({ ramuInteractive: 1, instance, type: 'painted' }))
    return `requestAnimationFrame(()=>requestAnimationFrame(()=>window.ReactNativeWebView.postMessage(${payload})));${frameSoundScript(instance)}true;`
  }, [instance])
  const sendTheme = () =>
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify({ ramuInteractive: 1, instance, type: 'theme', value: theme })}}));true;`,
    )
  useEffect(() => {
    if (!snapshot?.startsWith(instance + ':')) return
    const data = JSON.stringify({ ramuInteractive: 1, instance, type: 'snapshot', requestId: snapshot })
    view.current?.injectJavaScript(`window.dispatchEvent(new MessageEvent('message',{data:${data}}));true;`)
  }, [snapshot, instance])
  useEffect(sendTheme, [theme, instance])
  const delivered = useRef(0)
  useEffect(() => {
    for (const message of messages ?? []) {
      if (message.id <= delivered.current) continue
      delivered.current = message.id
      const data = JSON.stringify({ ramuInteractive: 1, instance, ...message.data })
      view.current?.injectJavaScript(`window.dispatchEvent(new MessageEvent('message',{data:${data}}));true;`)
    }
  }, [messages, instance])
  return (
    <View style={{ height, backgroundColor }}>
      <WebView<object>
        // Private mode only takes effect when the view is made, so a page of another origin gets a new view.
        key={baseUrl}
        ref={view}
        onLoadStart={() => setPainted(null)}
        onLoadEnd={sendTheme}
        injectedJavaScript={loadedScript}
        source={source}
        containerStyle={{ backgroundColor }}
        style={{ height, flex: 0, backgroundColor, opacity: painted === instance ? 1 : 0 }}
        // Let our navigation policy inspect every scheme. The WebView's whitelist fallback
        // otherwise hands rejected URLs to Linking.openURL before consulting our blocker.
        originWhitelist={['*']}
        incognito={!host}
        sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        onOpenWindow={() => {}}
        // A video plays where it stands in the page, and nothing plays before a tap.
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction
        domStorageEnabled={!!host}
        geolocationEnabled={false}
        onShouldStartLoadWithRequest={(request) =>
          request.isTopFrame !== false && (request.url === 'about:blank' || request.url === baseUrl)
        }
        onMessage={(event) => {
          if (event.nativeEvent.data.length > maxMessage) return
          try {
            const message = JSON.parse(event.nativeEvent.data)
            if (message?.ramuInteractive === 1 && message.instance === instance && message.type === 'painted') {
              setPainted(instance)
              onPainted?.()
              return
            }
            onMessage(message)
          } catch {}
        }}
        onContentProcessDidTerminate={onStop}
        onRenderProcessGone={() => {
          onStop()
        }}
        onError={onStop}
      />
      {painted !== instance ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Spinner color={theme['--muted']} />
        </View>
      ) : null}
    </View>
  )
}
