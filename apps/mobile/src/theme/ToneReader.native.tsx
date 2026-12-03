import { useRef, useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { WebView } from 'react-native-webview'
import { finishTones, pendingTones, subscribeTones } from './toneSampler'

// Draws the picture small and blurred on a canvas and returns its pixels. A picture drawn as an image runs no script.
const PAGE = `<!doctype html><html><body><script>
window.sample = function (data, blur) {
  var image = new Image()
  image.onload = function () {
    try {
      var scale = 48 / Math.max(image.width, image.height, 1)
      var canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      var context = canvas.getContext('2d')
      context.filter = 'blur(' + blur * scale + 'px)'
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      var pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      window.ReactNativeWebView.postMessage(JSON.stringify(Array.prototype.slice.call(pixels)))
    } catch (error) {
      window.ReactNativeWebView.postMessage('[]')
    }
  }
  image.onerror = function () { window.ReactNativeWebView.postMessage('[]') }
  image.src = data
}
</script></body></html>`

/** Mounted once at the root; shows nothing, and exists only while a picture is waiting to be read. */
export function ToneReader() {
  const request = useSyncExternalStore(subscribeTones, pendingTones)
  const view = useRef<WebView<object>>(null)
  if (!request) return null
  return (
    <View style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} pointerEvents="none">
      <WebView<object>
        key={request.data.length + request.data.slice(-32)}
        ref={view}
        source={{ html: PAGE }}
        originWhitelist={['about:blank']}
        onLoadEnd={() =>
          view.current?.injectJavaScript(`window.sample(${JSON.stringify(request.data)}, ${request.blur});true;`)
        }
        onMessage={(event) => {
          try {
            finishTones(JSON.parse(event.nativeEvent.data) as number[])
          } catch {
            finishTones(null)
          }
        }}
        onError={() => finishTones(null)}
      />
    </View>
  )
}
