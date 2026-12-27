import { Platform, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { FileText } from '../icons'
import { useSay } from '../i18n'
import { space, useTheme } from '../theme'
import { Button, T } from './ui'
import type { PdfViewProps } from './pdfViewProps'

/**
 * A PDF, Word or Excel file on iPhone is drawn by the system's own viewer inside a web view, reading the phone's copy.
 * Android's web view has none, so it hands the file to an app the person has installed.
 */
export default function PdfView({ kind, uri, name, bottomRoom = 0, sharing, onShare }: PdfViewProps) {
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
          {kind === 'pdf'
            ? say('Open this PDF in a PDF viewer on your phone.')
            : say('Open this file in an app on your phone.')}
        </T>
        <Button title={sharing ?? say('Open in another app')} busy={!!sharing} disabled={!!sharing} onPress={onShare} />
      </View>
    )
  return (
    <WebView
      source={{ uri }}
      originWhitelist={['file://*']}
      allowingReadAccessToFileURLs
      allowFileAccess
      accessibilityLabel={name}
      contentInset={{ bottom: bottomRoom }}
      style={{ flex: 1, backgroundColor: c.surface }}
    />
  )
}
