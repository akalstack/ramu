import { Stack } from 'expo-router'
import { useTheme } from '../../../theme'
import { AppStack } from '../../../components/AppStack'
import { tabRootHeaderOptions } from '../../../components/Screen'

// More's list and the pages it opens (Routines, Artifacts) on one stack, so Back returns to More.
export default function MoreLayout() {
  const { c } = useTheme()
  return (
    <AppStack>
      <Stack.Screen name="index" options={tabRootHeaderOptions(c.page)} />
    </AppStack>
  )
}
