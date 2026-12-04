import { Platform } from 'react-native'
import { Stack } from 'expo-router'
import { useTheme } from '../../../theme'
import { tabRootHeaderOptions } from '../../../components/Screen'

export default function TabStack() {
  const { c } = useTheme()
  return (
    <Stack
      screenOptions={{
        title: '',
        headerBackButtonDisplayMode: 'minimal',
        headerShown: Platform.OS !== 'web',
        headerStyle: { backgroundColor: c.page },
        contentStyle: { backgroundColor: c.stage },
      }}
    >
      <Stack.Screen name="index" options={tabRootHeaderOptions(c.page)} />
    </Stack>
  )
}
