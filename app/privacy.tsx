import React, { useState, useRef, useEffect } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
} from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { X } from '@/components/Icons'
import { colors } from '@/constants/throttlist'
import { UPDATED, TERMS_SECTIONS, PRIVACY_SECTIONS, COOKIES_SECTIONS } from '@/constants/legal'

type Section = 'terms' | 'privacy' | 'cookies'

const TABS: { id: Section; label: string }[] = [
  { id: 'terms', label: 'Terms' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'cookies', label: 'Cookies' },
]


function PolicySection({ heading, body }: { heading: string; body: string }) {
  return (
    <View style={styles.policySection}>
      <Text style={styles.policySectionHeading}>{heading}</Text>
      <Text style={styles.policySectionBody}>{body}</Text>
    </View>
  )
}

export default function PrivacyScreen() {
  const params = useLocalSearchParams<{ section?: string }>()
  const initialSection: Section =
    params.section === 'terms' ? 'terms'
    : params.section === 'cookies' ? 'cookies'
    : 'privacy'

  const [activeTab, setActiveTab] = useState<Section>(initialSection)
  const scrollRef = useRef<ScrollView>(null)

  // Scroll to top whenever tab changes
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false })
  }, [activeTab])

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Legal</Text>
        <Pressable onPress={() => router.back()} style={styles.closeBtn}>
          <X size={20} color={colors.textSecondary} />
        </Pressable>
      </View>

      {/* Tab bar */}
      <View style={styles.tabBar}>
        {TABS.map(tab => (
          <Pressable
            key={tab.id}
            style={styles.tabItem}
            onPress={() => setActiveTab(tab.id)}
          >
            <Text style={[styles.tabLabel, activeTab === tab.id && styles.tabLabelActive]}>
              {tab.label}
            </Text>
            {activeTab === tab.id && <View style={styles.tabUnderline} />}
          </Pressable>
        ))}
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.updated}>{UPDATED}</Text>

        {activeTab === 'terms' && (
          <>
            <Text style={styles.sectionTitle}>Terms of Service</Text>
            <Text style={styles.intro}>
              These Terms of Service govern your use of Throttlist, the social platform for motorcycle builders and riders. Please read them — they're written to be clear.
            </Text>
            {TERMS_SECTIONS.map(s => <PolicySection key={s.heading} heading={s.heading} body={s.body} />)}
          </>
        )}

        {activeTab === 'privacy' && (
          <>
            <Text style={styles.sectionTitle}>Privacy Policy</Text>
            <Text style={styles.intro}>
              This policy explains what data Throttlist collects, how we use it, and the choices you have. We'll keep it straightforward.
            </Text>
            {PRIVACY_SECTIONS.map(s => <PolicySection key={s.heading} heading={s.heading} body={s.body} />)}
          </>
        )}

        {activeTab === 'cookies' && (
          <>
            <Text style={styles.sectionTitle}>Cookies Policy</Text>
            <Text style={styles.intro}>
              Throttlist uses cookies and similar technologies to keep you logged in and help us improve the app. Here's what we use and why.
            </Text>
            {COOKIES_SECTIONS.map(s => <PolicySection key={s.heading} heading={s.heading} body={s.body} />)}
          </>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 54 : 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  closeBtn: {
    position: 'absolute',
    right: 16,
    top: Platform.OS === 'ios' ? 54 : 16,
    padding: 4,
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
  },
  tabLabel: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: colors.textPrimary,
  },
  tabUnderline: {
    position: 'absolute',
    bottom: 0,
    left: 12,
    right: 12,
    height: 2,
    backgroundColor: colors.accent,
    borderRadius: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 24,
  },
  updated: {
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: 6,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 10,
  },
  intro: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 24,
  },
  policySection: {
    marginBottom: 24,
  },
  policySectionHeading: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  policySectionBody: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 22,
  },
})
