import { Text, StyleSheet } from 'react-native'
import { colors } from '@/constants/throttlist'

/** FTC + Amazon Associates disclosure; render wherever tagged product links are listed. */
export function AffiliateDisclosure() {
  return (
    <Text style={styles.text}>
      Affiliate links: Throttlist may earn a commission on purchases, at no extra cost to you.
      As an Amazon Associate, Throttlist earns from qualifying purchases.
    </Text>
  )
}

const styles = StyleSheet.create({
  text: { fontSize: 11, lineHeight: 15, color: colors.textTertiary, marginBottom: 8 },
})
