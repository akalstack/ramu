import { Stack } from 'expo-router'
import { useTheme } from '../../../theme'
import { AppStack } from '../../../components/AppStack'
import { tabRootHeaderOptions } from '../../../components/Screen'

export default function TabStack() {
  const { c } = useTheme()
  return (
    <AppStack>
      <Stack.Screen name="index" options={tabRootHeaderOptions(c.page)} />
    </AppStack>
  )
}
