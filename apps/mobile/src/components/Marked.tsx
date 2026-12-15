import { Text } from 'react-native'
import { highlight } from '@ramu/shared/fuzzy'
import { useTheme } from '../theme'

/** Text with what a search matched marked, inside a text element that sets its size and colour. */
export function Marked({ text, hits }: { text: string; hits: number[] }) {
  const { c } = useTheme()
  return highlight(text, hits).map((part, i) =>
    part.hit ? (
      <Text key={i} style={{ backgroundColor: c.accentWash }}>
        {part.text}
      </Text>
    ) : (
      part.text
    ),
  )
}
