/**
 * Report + block (App Store Guideline 1.2). Reports land in the `reports`
 * table; review them in the Supabase dashboard within 24 hours.
 */
import { Alert, Platform } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/lib/auth'
import {
  blockUser, unblockUser, fetchBlockedIds, reportContent, type ReportTargetType,
} from '@/lib/supabaseQueries'

const REASONS = ['Spam', 'Harassment or hate', 'Nudity or sexual content', 'Violence or dangerous acts', 'Other']

const EMPTY = new Set<string>()

/** Users the signed-in user has blocked. Cached; refreshed after block/unblock. */
export function useBlockedIds(): Set<string> {
  const { user } = useAuth()
  const { data } = useQuery({
    queryKey: ['blockedIds', user?.id],
    queryFn: () => fetchBlockedIds(user!.id),
    enabled: !!user?.id,
    staleTime: 5 * 60_000,
  })
  return data ?? EMPTY
}

function confirmWeb(message: string): boolean {
  return typeof window !== 'undefined' && window.confirm(message)
}

export function useModeration() {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  async function submitReport(type: ReportTargetType, id: string, reason: string) {
    if (!user) return
    try {
      await reportContent(user.id, type, id, reason)
      Alert.alert('Report sent', 'Thanks. Our team reviews reports within 24 hours.')
      if (Platform.OS === 'web') window.alert('Report sent. Our team reviews reports within 24 hours.')
    } catch {
      Alert.alert('Could not send report', 'Check your connection and try again.')
    }
  }

  function report(type: ReportTargetType, id: string) {
    if (!user) return
    if (Platform.OS === 'web') {
      if (confirmWeb(`Report this ${type} for breaking the community rules?`)) submitReport(type, id, 'Other')
      return
    }
    Alert.alert(`Report ${type}`, 'Why are you reporting this?', [
      ...REASONS.map(r => ({ text: r, onPress: () => submitReport(type, id, r) })),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  }

  async function doBlock(targetUserId: string, onDone?: () => void) {
    if (!user) return
    try {
      await blockUser(user.id, targetUserId)
      await queryClient.invalidateQueries({ queryKey: ['blockedIds', user.id] })
      onDone?.()
    } catch {
      Alert.alert('Could not block', 'Check your connection and try again.')
    }
  }

  function block(targetUserId: string, username?: string, onDone?: () => void) {
    if (!user || targetUserId === user.id) return
    const name = username ? `@${username}` : 'this user'
    const body = `You won't see their posts, comments or messages, and they can't message you.`
    if (Platform.OS === 'web') {
      if (confirmWeb(`Block ${name}? ${body}`)) doBlock(targetUserId, onDone)
      return
    }
    Alert.alert(`Block ${name}?`, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: () => doBlock(targetUserId, onDone) },
    ])
  }

  async function unblock(targetUserId: string) {
    if (!user) return
    await unblockUser(user.id, targetUserId)
    await queryClient.invalidateQueries({ queryKey: ['blockedIds', user.id] })
  }

  /** "…" menu: report the content and/or block its author. */
  function openMenu(opts: { type: ReportTargetType; id: string; authorId?: string; authorUsername?: string; onBlocked?: () => void }) {
    if (!user) return
    const canBlock = !!opts.authorId && opts.authorId !== user.id
    if (Platform.OS === 'web') {
      report(opts.type, opts.id)
      return
    }
    Alert.alert('Options', undefined, [
      { text: `Report ${opts.type}`, onPress: () => report(opts.type, opts.id) },
      ...(canBlock
        ? [{ text: `Block @${opts.authorUsername ?? 'user'}`, style: 'destructive' as const, onPress: () => block(opts.authorId!, opts.authorUsername, opts.onBlocked) }]
        : []),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  }

  return { report, block, unblock, openMenu }
}

/** Shape used by PostCard / CommentSheet. */
export function useModerationMenu() {
  const { openMenu } = useModeration()
  return (o: { targetType: ReportTargetType; targetId: string; targetUserId?: string; targetUsername?: string; onBlocked?: () => void }) =>
    openMenu({ type: o.targetType, id: o.targetId, authorId: o.targetUserId, authorUsername: o.targetUsername, onBlocked: o.onBlocked })
}
