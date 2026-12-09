import { Platform } from 'react-native'
import { Stack } from 'expo-router'
import { useTheme } from '../../../theme'
import { tabRootHeaderOptions } from '../../../components/Screen'

// iOS's search tab: the search page on its own stack, whose header search bar the tab bar's search field drives.
export default function SearchLayout() {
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
