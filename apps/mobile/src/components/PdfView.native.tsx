import { Platform, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { FileText } from '../icons'
import { useSay } from '../i18n'
import { space, useTheme } from '../theme'
import { Button, T } from './ui'
import type { PdfViewProps } from './pdfViewProps'

/**
 * A PDF on iPhone is drawn by the system's own PDF viewer inside a web view, reading the phone's copy. Android has no
 * built-in PDF viewer in a web view, so it hands the file to the viewer the person has installed.
 */
export default function PdfView({ uri, name, onShare }: PdfViewProps) {
  const say = useSay()
  const { c } = useTheme()
  if (Platform.OS === 'android')
    return (
      <View style={{ alignItems: 'center', gap: space.m, padding: space.l }}>
        <FileText size={40} color={c.text2} />
        <T weight="600" style={{ textAlign: 'center' }}>
          {name}
        </T>
        <T tone="text2" style={{ textAlign: 'center' }}>
          {say('Open this PDF in a PDF viewer on your phone.')}
        </T>
        <Button title={say('Open in another app')} onPress={onShare} />
      </View>
    )
  return (
    <WebView
      source={{ uri }}
      originWhitelist={['file://*']}
      allowingReadAccessToFileURLs
      allowFileAccess
      accessibilityLabel={name}
      style={{ flex: 1, backgroundColor: c.surface }}
    />
  )
}
