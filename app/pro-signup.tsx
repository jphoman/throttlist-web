import { Redirect } from 'expo-router'

/** Pro isn't open yet: old links land on the "coming soon" waitlist. */
export default function ProRedirect() {
  return <Redirect href="/pro-waitlist" />
}
