import { Redirect } from 'expo-router'

/** Hosts are managed under Settings › Paired computers; an older link to this page lands there. */
export default function Computers() {
  return <Redirect href={{ pathname: '/settings/[section]', params: { section: 'remote' } }} />
}
